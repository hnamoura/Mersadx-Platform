"""Optional cached Arabic translation of news headlines/summaries via the free LLM router.

Strictly $0: uses only already-configured free providers (Groq / Gemini free / OpenRouter free).
When no provider is configured, or a call fails, articles are returned untouched.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional

TRANSLATION_TTL = 6 * 3600.0
MAX_CACHE = 2000
MAX_BATCH = 14

_cache: Dict[str, tuple] = {}

_ARABIC_RE = re.compile(r"[\u0600-\u06FF]")

_SYSTEM = (
    "You are a financial news translator for MersadX. Translate each English headline "
    "(and optional summary) into clear Modern Standard Arabic. Keep tickers, numbers and "
    "proper names intact. Reply with ONLY a JSON array of objects "
    '{"i": <index>, "title": "...", "summary": "..."} in the same order, no commentary.'
)


def _key(text: str) -> str:
    return hashlib.sha1(text.strip().encode("utf-8")).hexdigest()


def _cache_get(text: str) -> Optional[Dict[str, str]]:
    hit = _cache.get(_key(text))
    if hit and hit[0] > time.time():
        return hit[1]
    return None


def _cache_put(text: str, value: Dict[str, str]) -> None:
    if len(_cache) >= MAX_CACHE:
        for k in sorted(_cache, key=lambda x: _cache[x][0])[: MAX_CACHE // 4]:
            _cache.pop(k, None)
    _cache[_key(text)] = (time.time() + TRANSLATION_TTL, value)


def is_arabic(text: str) -> bool:
    return bool(_ARABIC_RE.search(text or ""))


def parse_translation_json(raw: str) -> List[Dict[str, Any]]:
    """Extract the first JSON array from an LLM reply; return [] on any failure."""
    if not raw:
        return []
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    start, end = raw.find("["), raw.rfind("]")
    if start < 0 or end <= start:
        return []
    try:
        data = json.loads(raw[start : end + 1])
    except Exception:
        return []
    return [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []


async def translate_articles_ar(
    articles: List[Dict[str, Any]],
    provider_factory: Callable[[], Any],
) -> Dict[str, Any]:
    """Return {articles, translated(bool), reason?}. Never raises."""
    out = [dict(a) for a in articles]
    pending: List[int] = []
    for idx, art in enumerate(out):
        title = str(art.get("title") or "")
        if not title or is_arabic(title):
            continue
        cached = _cache_get(title + "\n" + str(art.get("summary") or ""))
        if cached:
            art["titleAr"] = cached["title"]
            if cached.get("summary"):
                art["summaryAr"] = cached["summary"]
        else:
            pending.append(idx)

    if not pending:
        return {"articles": out, "translated": any("titleAr" in a for a in out)}

    try:
        provider = provider_factory()
    except Exception:
        return {"articles": out, "translated": any("titleAr" in a for a in out), "reason": "unconfigured"}

    batch = pending[:MAX_BATCH]
    payload = [
        {"i": n, "title": out[i].get("title", ""), "summary": out[i].get("summary", "")}
        for n, i in enumerate(batch)
    ]
    try:
        raw = await provider.generate(_SYSTEM, json.dumps(payload, ensure_ascii=False), temperature=0.1)
    except Exception:
        return {"articles": out, "translated": any("titleAr" in a for a in out), "reason": "provider_failed"}

    for row in parse_translation_json(raw):
        try:
            n = int(row.get("i"))
        except Exception:
            continue
        if not 0 <= n < len(batch):
            continue
        t_ar = str(row.get("title") or "").strip()
        if not t_ar:
            continue
        s_ar = str(row.get("summary") or "").strip()
        art = out[batch[n]]
        art["titleAr"] = t_ar
        if s_ar:
            art["summaryAr"] = s_ar
        _cache_put(str(art.get("title") or "") + "\n" + str(art.get("summary") or ""), {"title": t_ar, "summary": s_ar})

    translated = any("titleAr" in a for a in out)
    result: Dict[str, Any] = {"articles": out, "translated": translated}
    if not translated and batch:
        result["reason"] = "parse_failed"
    return result
