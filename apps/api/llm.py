"""Multi-provider $0 LLM router with 429/503 rotation, circuit breakers & SSE streaming."""

from __future__ import annotations

import json
import logging
import os
import re
import time
from typing import Any, AsyncIterator, Dict, List, Optional

import httpx
from fastapi import HTTPException

logger = logging.getLogger("mersadx.llm")

DEFAULT_GROQ_MODELS = (
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "llama-3.3-70b-versatile",
)

DEFAULT_OPENROUTER_FREE_MODELS = (
    "google/gemma-3-27b-it:free",
    "meta-llama/llama-3.3-70b-instruct:free",
    "qwen/qwen-2.5-72b-instruct:free",
)

_LLM_METRICS: Dict[str, Any] = {
    "calls_total": 0,
    "fallbacks_total": 0,
    "last_provider": None,
    "last_model": None,
    "last_latency_ms": 0.0,
}


def get_llm_telemetry() -> Dict[str, Any]:
    return dict(_LLM_METRICS)


def clean_reasoning_tags(raw: str) -> str:
    return re.sub(r"<think>.*?</think>", "", raw or "", flags=re.DOTALL | re.IGNORECASE).strip()


def extract_balanced_json_object(text: str) -> Optional[str]:
    """Scan balanced `{...}` object outside quoted strings so stray prose braces don't break parsing."""
    in_str = False
    esc = False
    depth = 0
    start_idx = -1
    for i, ch in enumerate(text):
        if esc:
            esc = False
            continue
        if ch == "\\" and in_str:
            esc = True
            continue
        if ch == '"':
            in_str = not in_str
            continue
        if in_str:
            continue
        if ch == "{":
            if depth == 0:
                start_idx = i
            depth += 1
        elif ch == "}":
            if depth > 0:
                depth -= 1
                if depth == 0 and start_idx >= 0:
                    candidate = text[start_idx : i + 1]
                    try:
                        val = json.loads(candidate)
                        if isinstance(val, dict):
                            return candidate
                    except json.JSONDecodeError:
                        start_idx = -1
    return None


def parse_llm_json(llm_response: str) -> Dict[str, Any]:
    """Parse JSON returned by an LLM, stripping reasoning tags, code fences, or surrounding prose."""
    cleaned = clean_reasoning_tags(llm_response)
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE).strip()
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        fenced = re.search(
            r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL | re.IGNORECASE
        )
        if fenced:
            try:
                parsed = json.loads(fenced.group(1))
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                pass
        bal = extract_balanced_json_object(cleaned)
        if bal:
            parsed = json.loads(bal)
        else:
            start = cleaned.find("{")
            end = cleaned.rfind("}") + 1
            if start >= 0 and end > start:
                try:
                    parsed = json.loads(cleaned[start:end])
                except json.JSONDecodeError:
                    raise HTTPException(status_code=502, detail="Invalid LLM response")
            else:
                raise HTTPException(status_code=502, detail="Invalid LLM response")
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=502, detail="Invalid LLM response shape")
    return parsed


class LLMProvider:
    """Abstract LLM provider interface supporting full completion and incremental SSE streaming."""

    name: str = "base"

    async def generate(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> str:
        raise NotImplementedError

    async def stream(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> AsyncIterator[str]:
        text = await self.generate(system_prompt, user_prompt, temperature=temperature)
        if text:
            yield text


class _ThinkFilter:
    """Incrementally strips `<think>...</think>` spans from streamed SSE token chunks."""

    def __init__(self) -> None:
        self._buf = ""
        self._in_think = False

    def feed(self, chunk: str) -> str:
        if not chunk:
            return ""
        self._buf += chunk
        out: List[str] = []
        while self._buf:
            if self._in_think:
                end_idx = self._buf.lower().find("</think>")
                if end_idx >= 0:
                    self._buf = self._buf[end_idx + 8 :]
                    self._in_think = False
                else:
                    if len(self._buf) > 16:
                        self._buf = self._buf[-8:]
                    break
            else:
                start_idx = self._buf.lower().find("<think>")
                if start_idx >= 0:
                    if start_idx > 0:
                        out.append(self._buf[:start_idx])
                    self._buf = self._buf[start_idx + 7 :]
                    self._in_think = True
                else:
                    # Retain trailing partial tag prefix `<th...` cleanly
                    lt_idx = self._buf.rfind("<")
                    if lt_idx >= 0 and len(self._buf) - lt_idx < 8:
                        out.append(self._buf[:lt_idx])
                        self._buf = self._buf[lt_idx:]
                        break
                    out.append(self._buf)
                    self._buf = ""
        return "".join(out)

    def flush(self) -> str:
        if self._in_think:
            self._buf = ""
            return ""
        rest = self._buf
        self._buf = ""
        return rest


class GroqProvider(LLMProvider):
    """Groq API provider with /models discovery, 404/429/503 model rotation & SSE streaming."""

    name = "groq"
    _NON_CHAT_TOKENS = (
        "whisper",
        "orpheus",
        "tts",
        "guard",
        "safeguard",
        "prompt-guard",
        "embed",
        "rerank",
        "moderation",
    )

    def __init__(self, api_key: str, model: str = DEFAULT_GROQ_MODELS[0]):
        self.api_key = api_key
        self.model = (model or DEFAULT_GROQ_MODELS[0]).strip() or DEFAULT_GROQ_MODELS[0]
        self.base_url = "https://api.groq.com/openai/v1"
        self._resolved_model: Optional[str] = None
        self._discovered_models: Optional[List[str]] = None

    @classmethod
    def _is_chat_model(cls, model_id: str) -> bool:
        low = (model_id or "").strip().lower()
        return bool(low) and not any(tok in low for tok in cls._NON_CHAT_TOKENS)

    @staticmethod
    def _is_model_unavailable(status_code: int, body: str) -> bool:
        if status_code in (404, 429, 500, 502, 503):
            return True
        if status_code == 400:
            low = (body or "").lower()
            return any(
                marker in low
                for marker in (
                    "model_not_found",
                    "model_decommissioned",
                    "decommissioned",
                    "does not exist",
                    "not supported",
                    "invalid model",
                    "rate_limit",
                )
            )
        return False

    @staticmethod
    def _clean_content(raw: str) -> str:
        return clean_reasoning_tags(raw)

    async def _discover_chat_models(self, client: httpx.AsyncClient) -> List[str]:
        if self._discovered_models is not None:
            return self._discovered_models
        try:
            resp = await client.get(
                f"{self.base_url}/models",
                headers={"Authorization": f"Bearer {self.api_key}"},
            )
            if resp.status_code != 200:
                return []
            items = (resp.json() or {}).get("data") or []
            raw_ids = [
                str(item.get("id") or "").strip()
                for item in items
                if isinstance(item, dict) and self._is_chat_model(str(item.get("id") or ""))
            ]
            priority = {m: idx for idx, m in enumerate(DEFAULT_GROQ_MODELS)}
            ordered = sorted(
                dict.fromkeys(raw_ids),
                key=lambda mid: (
                    priority.get(mid, 100),
                    0 if "120b" in mid or "maverick" in mid or "70b" in mid else 1,
                    mid,
                ),
            )
            self._discovered_models = ordered
            return ordered
        except Exception as exc:
            logger.debug("Groq /models discovery skipped: %s", exc)
            return []

    def _build_payload(
        self,
        model_id: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float,
        *,
        stream: bool = False,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": model_id,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_completion_tokens": 4096,
        }
        if stream:
            payload["stream"] = True
        elif "only valid json" in (system_prompt or "").lower():
            payload["response_format"] = {"type": "json_object"}
        return payload

    async def _post_completion(
        self,
        client: httpx.AsyncClient,
        model_id: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float,
    ) -> httpx.Response:
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = self._build_payload(model_id, system_prompt, user_prompt, temperature, stream=False)
        resp = await client.post(f"{self.base_url}/chat/completions", headers=headers, json=payload)
        if resp.status_code == 400:
            low_err = (resp.text or "").lower()
            retried_payload = dict(payload)
            changed = False
            if "response_format" in low_err and "response_format" in retried_payload:
                retried_payload.pop("response_format", None)
                changed = True
            if "max_completion_tokens" in low_err and "max_completion_tokens" in retried_payload:
                retried_payload.pop("max_completion_tokens", None)
                retried_payload["max_tokens"] = 2000
                changed = True
            if changed:
                resp = await client.post(
                    f"{self.base_url}/chat/completions", headers=headers, json=retried_payload
                )
        return resp

    async def generate(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> str:
        if not self.api_key:
            raise HTTPException(status_code=503, detail="GROQ_API_KEY not configured")

        queue: List[str] = list(
            dict.fromkeys(
                m for m in (self._resolved_model, self.model, *DEFAULT_GROQ_MODELS) if m
            )
        )
        tried: set[str] = set()
        discovered_once = False

        async with httpx.AsyncClient(timeout=30.0) as client:
            idx = 0
            while idx < len(queue):
                candidate = queue[idx]
                idx += 1
                if candidate in tried:
                    continue
                tried.add(candidate)

                try:
                    resp = await self._post_completion(
                        client, candidate, system_prompt, user_prompt, temperature
                    )
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    logger.warning("Groq network error model=%s: %s; trying next", candidate, exc)
                    continue

                if resp.status_code == 200:
                    data = resp.json() or {}
                    choices = data.get("choices") or []
                    msg = (choices[0].get("message") if choices and isinstance(choices[0], dict) else {}) or {}
                    content = self._clean_content(str(msg.get("content") or ""))
                    if content:
                        if candidate != self.model or self._resolved_model != candidate:
                            logger.info("Groq resolved active model=%s", candidate)
                        self._resolved_model = candidate
                        _LLM_METRICS["last_provider"] = "groq"
                        _LLM_METRICS["last_model"] = candidate
                        return content
                    logger.warning("Groq empty completion for model=%s; trying next candidate", candidate)
                    continue

                body_preview = (resp.text or "")[:300]
                logger.warning(
                    "Groq API error model=%s status=%s body=%s",
                    candidate,
                    resp.status_code,
                    body_preview,
                )
                if self._is_model_unavailable(resp.status_code, body_preview):
                    if not discovered_once and idx >= len(queue):
                        discovered_once = True
                        for live_id in await self._discover_chat_models(client):
                            if live_id not in tried and live_id not in queue:
                                queue.append(live_id)
                    continue
                raise HTTPException(status_code=502, detail="AI upstream service error")

        raise HTTPException(status_code=502, detail="AI upstream service error")

    async def stream(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> AsyncIterator[str]:
        if not self.api_key:
            raise HTTPException(status_code=503, detail="GROQ_API_KEY not configured")
        queue: List[str] = list(
            dict.fromkeys(
                m for m in (self._resolved_model, self.model, *DEFAULT_GROQ_MODELS) if m
            )
        )
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        async with httpx.AsyncClient(timeout=45.0) as client:
            for candidate in queue:
                payload = self._build_payload(
                    candidate, system_prompt, user_prompt, temperature, stream=True
                )
                think_filter = _ThinkFilter()
                emitted_any = False
                try:
                    async with client.stream(
                        "POST", f"{self.base_url}/chat/completions", headers=headers, json=payload
                    ) as resp:
                        if resp.status_code != 200:
                            body = (await resp.aread()).decode("utf-8", "ignore")[:200]
                            if self._is_model_unavailable(resp.status_code, body):
                                continue
                            raise HTTPException(status_code=502, detail="AI upstream stream error")
                        self._resolved_model = candidate
                        _LLM_METRICS["last_provider"] = "groq"
                        _LLM_METRICS["last_model"] = candidate
                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                            except json.JSONDecodeError:
                                continue
                            choices = chunk.get("choices") or []
                            delta = (choices[0].get("delta") if choices and isinstance(choices[0], dict) else {}) or {}
                            tok = str(delta.get("content") or "")
                            clean_tok = think_filter.feed(tok)
                            if clean_tok:
                                emitted_any = True
                                yield clean_tok
                        tail = think_filter.flush()
                        if tail:
                            emitted_any = True
                            yield tail
                        if emitted_any:
                            return
                except (httpx.TimeoutException, httpx.TransportError):
                    if emitted_any:
                        return
                    continue
        raise HTTPException(status_code=502, detail="AI upstream service error")


class GeminiFlashProvider(LLMProvider):
    """Google Gemini free-tier REST & SSE adapter (`GEMINI_API_KEY`)."""

    name = "gemini"

    def __init__(self, api_key: str, model: Optional[str] = None):
        self.api_key = (api_key or "").strip()
        self.model = (model or os.getenv("GEMINI_MODEL") or "gemini-2.5-flash").strip()
        self.base_url = "https://generativelanguage.googleapis.com/v1beta/models"

    def _build_body(self, system_prompt: str, user_prompt: str, temperature: float) -> Dict[str, Any]:
        gen_cfg: Dict[str, Any] = {"temperature": temperature, "maxOutputTokens": 4096}
        if "only valid json" in (system_prompt or "").lower():
            gen_cfg["responseMimeType"] = "application/json"
        return {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": gen_cfg,
        }

    async def generate(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> str:
        if not self.api_key:
            raise HTTPException(status_code=503, detail="GEMINI_API_KEY not configured")
        url = f"{self.base_url}/{self.model}:generateContent"
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                url,
                params={"key": self.api_key},
                json=self._build_body(system_prompt, user_prompt, temperature),
            )
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Gemini error ({resp.status_code})")
        data = resp.json() or {}
        cands = data.get("candidates") or []
        parts = ((cands[0].get("content") or {}).get("parts") if cands else None) or []
        text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
        if not text:
            raise HTTPException(status_code=502, detail="Empty Gemini response")
        _LLM_METRICS["last_provider"] = "gemini"
        _LLM_METRICS["last_model"] = self.model
        return text

    async def stream(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> AsyncIterator[str]:
        if not self.api_key:
            raise HTTPException(status_code=503, detail="GEMINI_API_KEY not configured")
        url = f"{self.base_url}/{self.model}:streamGenerateContent"
        async with httpx.AsyncClient(timeout=45.0) as client:
            async with client.stream(
                "POST",
                url,
                params={"alt": "sse", "key": self.api_key},
                json=self._build_body(system_prompt, user_prompt, temperature),
            ) as resp:
                if resp.status_code != 200:
                    raise HTTPException(status_code=502, detail=f"Gemini stream error ({resp.status_code})")
                _LLM_METRICS["last_provider"] = "gemini"
                _LLM_METRICS["last_model"] = self.model
                async for raw_line in resp.aiter_lines():
                    line = raw_line.strip()
                    if not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if not data_str or data_str == "[DONE]":
                        continue
                    try:
                        payload = json.loads(data_str)
                    except json.JSONDecodeError:
                        continue
                    cands = payload.get("candidates") or []
                    parts = ((cands[0].get("content") or {}).get("parts") if cands else None) or []
                    tok = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict))
                    if tok:
                        yield tok


class OpenRouterFreeProvider(LLMProvider):
    """OpenRouter `:free` models adapter (`OPENROUTER_API_KEY`)."""

    name = "openrouter"

    def __init__(self, api_key: str, model: Optional[str] = None):
        self.api_key = (api_key or "").strip()
        self.model = (model or os.getenv("OPENROUTER_MODEL") or DEFAULT_OPENROUTER_FREE_MODELS[0]).strip()
        self.base_url = "https://openrouter.ai/api/v1"

    async def generate(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> str:
        if not self.api_key:
            raise HTTPException(status_code=503, detail="OPENROUTER_API_KEY not configured")
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://mersadx-platform.vercel.app",
            "X-Title": "MersadX",
        }
        queue = list(dict.fromkeys((self.model, *DEFAULT_OPENROUTER_FREE_MODELS)))
        async with httpx.AsyncClient(timeout=30.0) as client:
            for candidate in queue:
                try:
                    resp = await client.post(
                        f"{self.base_url}/chat/completions",
                        headers=headers,
                        json={
                            "model": candidate,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": user_prompt},
                            ],
                            "temperature": temperature,
                            "max_tokens": 3000,
                        },
                    )
                except (httpx.TimeoutException, httpx.TransportError):
                    continue
                if resp.status_code == 200:
                    choices = (resp.json() or {}).get("choices") or []
                    content = clean_reasoning_tags(
                        str(((choices[0].get("message") or {}) if choices else {}).get("content") or "")
                    )
                    if content:
                        _LLM_METRICS["last_provider"] = "openrouter"
                        _LLM_METRICS["last_model"] = candidate
                        return content
        raise HTTPException(status_code=502, detail="OpenRouter free models unavailable")


class FallbackRouterProvider(LLMProvider):
    """Multi-provider free-tier router with per-provider cooldown circuit breakers."""

    name = "router"

    def __init__(self, providers: List[LLMProvider], cooldown_sec: float = 60.0):
        self.providers = providers
        self.cooldown_sec = cooldown_sec
        self._failures: Dict[str, int] = {}
        self._cooldown_until: Dict[str, float] = {}

    def _is_in_cooldown(self, pname: str) -> bool:
        return time.monotonic() < self._cooldown_until.get(pname, 0.0)

    def _mark_failure(self, pname: str) -> None:
        cnt = self._failures.get(pname, 0) + 1
        self._failures[pname] = cnt
        if cnt >= 2:
            self._cooldown_until[pname] = time.monotonic() + self.cooldown_sec

    def _mark_success(self, pname: str) -> None:
        self._failures[pname] = 0
        self._cooldown_until.pop(pname, None)

    async def generate(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> str:
        _LLM_METRICS["calls_total"] += 1
        ordered = [p for p in self.providers if not self._is_in_cooldown(p.name)]
        if not ordered:
            ordered = list(self.providers)
        last_exc: Optional[Exception] = None
        for idx, prov in enumerate(ordered):
            t0 = time.perf_counter()
            try:
                out = await prov.generate(system_prompt, user_prompt, temperature=temperature)
                self._mark_success(prov.name)
                _LLM_METRICS["last_latency_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
                if idx > 0:
                    _LLM_METRICS["fallbacks_total"] += 1
                return out
            except HTTPException as exc:
                self._mark_failure(prov.name)
                last_exc = exc
                logger.warning("Provider %s failed (%s), attempting next free provider", prov.name, exc.detail)
            except Exception as exc:
                self._mark_failure(prov.name)
                last_exc = exc
                logger.warning("Provider %s exception (%s), attempting next free provider", prov.name, exc)
        if isinstance(last_exc, HTTPException):
            raise last_exc
        raise HTTPException(status_code=502, detail="All free AI providers are temporarily unavailable")

    async def stream(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.3
    ) -> AsyncIterator[str]:
        _LLM_METRICS["calls_total"] += 1
        ordered = [p for p in self.providers if not self._is_in_cooldown(p.name)]
        if not ordered:
            ordered = list(self.providers)
        last_exc: Optional[Exception] = None
        for idx, prov in enumerate(ordered):
            emitted = False
            t0 = time.perf_counter()
            try:
                async for tok in prov.stream(system_prompt, user_prompt, temperature=temperature):
                    emitted = True
                    yield tok
                if emitted:
                    self._mark_success(prov.name)
                    _LLM_METRICS["last_latency_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
                    if idx > 0:
                        _LLM_METRICS["fallbacks_total"] += 1
                    return
            except Exception as exc:
                if emitted:
                    return
                self._mark_failure(prov.name)
                last_exc = exc
                logger.warning("Provider stream %s failed (%s), falling back", prov.name, exc)
        if isinstance(last_exc, HTTPException):
            raise last_exc
        raise HTTPException(status_code=502, detail="All free AI stream providers unavailable")


def build_free_llm_router(
    groq_api_key: Optional[str] = None,
    groq_model: Optional[str] = None,
    gemini_api_key: Optional[str] = None,
    openrouter_api_key: Optional[str] = None,
) -> LLMProvider:
    g_key = (groq_api_key if groq_api_key is not None else os.getenv("GROQ_API_KEY", "")).strip()
    gem_key = (gemini_api_key if gemini_api_key is not None else os.getenv("GEMINI_API_KEY", "")).strip()
    or_key = (openrouter_api_key if openrouter_api_key is not None else os.getenv("OPENROUTER_API_KEY", "")).strip()

    providers: List[LLMProvider] = []
    if g_key:
        providers.append(GroqProvider(g_key, groq_model or DEFAULT_GROQ_MODELS[0]))
    if gem_key:
        providers.append(GeminiFlashProvider(gem_key))
    if or_key:
        providers.append(OpenRouterFreeProvider(or_key))
    if not providers:
        raise HTTPException(status_code=503, detail="GROQ_API_KEY not configured")
    if len(providers) == 1:
        return providers[0]
    return FallbackRouterProvider(providers)
