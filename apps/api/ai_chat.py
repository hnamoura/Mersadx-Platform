"""MersadX Phase F2 — $0 Unified AI Chat Endpoint (`POST /api/v1/ai/chat`).

Features:
- Reuses `build_free_llm_router()` (Groq -> Gemini Flash -> OpenRouter Free) and `parse_llm_json()`.
- Reuses `check_sliding_window` (20 req/min) and atomic `reserve_ai_quota` / `_refund_reserved_quota`
  with automatic quota refund on LLM failure or unparseable JSON output.
- Supports `mode="script_repair"` (1 <= repair_attempt <= 2) without deducting extra daily quota.
- Supports optional in-memory BYOK headers (`X-MersadX-BYOK-Provider`, `X-MersadX-BYOK-Key`)
  without ever logging or persisting user keys; skips platform daily quota deduction.
- Server-side Site News & Macro grounding via cached `fetch_aggregated_news()` and `market_calendar()`
  with strict date-cited anti-hallucination guardrails.
- Educational non-advice enforcement (2 balanced Bullish/Bearish scenarios + bilingual disclaimer)
  whenever `chart_snapshot` is provided or chart analysis is requested.
- Compact MersadScript & Pro JS (WASM) syntax rules so generated scripts compile on first try.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

import main as _main_mod
from auth_core import enforce_platform_access
from llm import (
    build_free_llm_router,
    get_llm_telemetry,
    parse_llm_json,
)
from market import market_calendar
from news_feeds import fetch_aggregated_news

logger = logging.getLogger("mersadx.ai_chat")

router = APIRouter(prefix="/api/v1/ai", tags=["ai-chat"])

DEFAULT_DISCLAIMER_AR = "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول."
DEFAULT_DISCLAIMER_EN = "Educational analysis only — not financial advice."

VALID_BYOK_PROVIDERS = ("groq", "gemini", "openrouter")
MAX_GROUNDED_NEWS = 5
MAX_GROUNDED_MACRO = 3
MAX_GROUNDED_TOTAL = 8

_NEWS_INTENT_RE = re.compile(
    r"\b("
    r"news|headline|headlines|fed|fomc|powell|cpi|nfp|ppi|gdp|pce|rate|rates|"
    r"interest|inflation|central\s*bank|ecb|boe|boj|macro|calendar|release|"
    r"report|payroll|payrolls|tariff|tariffs|catalyst|breaking|latest|today|"
    r"this\s+week|why\s+did|what\s+happened"
    r")\b"
    r"|("
    r"أخبار|اخبار|خبر|عاجل|الفيدرالي|فيدرالي|الفدرالي|التضخم|تضخم|"
    r"الفائدة|فائدة|المركزي|باول|بيانات|أجندة|اجندة|تقويم|"
    r"اقتصادي|اقتصاد|الوظائف|تقرير|اليوم|الأسبوع|الاسبوع|ماذا\s+حدث|لماذا"
    r")",
    re.IGNORECASE,
)

_ANALYSIS_INTENT_RE = re.compile(
    r"\b("
    r"analyz\w*|analysis|chart|level|levels|support|resistance|scenario|scenarios|"
    r"setup|bias|trend|bullish|bearish|target|invalidation|auto[\s_-]?draw|"
    r"draw\s+levels|order\s*block|fvg|liquidity|elliott|harmonic|smc|ict"
    r")\b"
    r"|("
    r"حلل|تحليل|الشارت|شارت|مستوى|مستويات|دعم|مقاومة|سيناريو|سيناريوهات|"
    r"اتجاه|صعود|هبوط|صاعد|هابط|هدف|أهداف|ابطال|إبطال|ارسم|رسم|"
    r"سيولة|طلب|عرض|إليوت|هارمونيك"
    r")",
    re.IGNORECASE,
)

_SCRIPT_INTENT_RE = re.compile(
    r"\b("
    r"script|indicator|strategy|expert|mersadscript|pine|js_wasm|quickjs|"
    r"code|build\s+an?\s+indicator|write\s+an?\s+(?:indicator|strategy|script)"
    r")\b"
    r"|("
    r"سكربت|مؤشر\s+خاص|استراتيجية|خبير|كود|اكتب\s+مؤشر|برمج|انشئ\s+مؤشر|أنشئ\s+مؤشر"
    r")",
    re.IGNORECASE,
)

_URL_RE = re.compile(r"^https?://[^\s<>\"']+$", re.IGNORECASE)


# ── Strict Pydantic Contracts (Spec Section 3.5) ────────────────────────────


class ChatHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=600)


class AIChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1200)
    locale: Literal["ar", "en"] = "ar"
    route: str = Field("/chart", max_length=64)
    symbol: Optional[str] = Field(None, max_length=32)
    timeframe: Optional[str] = Field(None, max_length=8)
    history: List[ChatHistoryTurn] = Field(default_factory=list, max_length=6)
    chart_snapshot: Optional[Dict[str, Any]] = None
    journal_summary: Optional[Dict[str, Any]] = None
    mode: Literal["chat", "script_repair"] = "chat"
    repair_attempt: int = Field(0, ge=0, le=2)


class ChatCitation(BaseModel):
    title: str
    source: str
    published_at: str  # ISO-8601 UTC
    url: Optional[str] = None
    kind: Literal["news", "macro"] = "news"


class ChatAction(BaseModel):
    type: Literal[
        "navigate",
        "set_symbol",
        "set_timeframe",
        "set_theme",
        "set_locale",
        "toggle_indicator",
        "toggle_orderflow",
        "toggle_drawings_visibility",
        "open_panel",
        "auto_draw_analysis",
        "open_script_editor",
        "apply_screener_filter",
        "start_tour",
        "draft_alert",
        "draft_paper_order",
        "request_clear_drawings",
    ]
    target_anchor: Optional[str] = None  # data-testid for AgentGhostCursor
    label_ar: Optional[str] = None
    label_en: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)


class ScriptPayload(BaseModel):
    title: str
    language: Literal["mersadscript", "js_wasm"] = "mersadscript"
    code: str
    overlay: bool = True
    auto_run: bool = True
    auto_add_to_chart: bool = True


class ConfirmationPayload(BaseModel):
    kind: Literal["create_alert", "place_paper_order", "destructive"]
    title_ar: str
    title_en: str
    summary_ar: str
    summary_en: str
    action: ChatAction


class AIChatResponse(BaseModel):
    reply: str
    disclaimer: Optional[str] = None
    actions: List[ChatAction] = Field(default_factory=list, max_length=6)
    citations: List[ChatCitation] = Field(default_factory=list, max_length=8)
    script_payload: Optional[ScriptPayload] = None
    confirmation_required: Optional[ConfirmationPayload] = None
    quota_remaining: int
    provider: Optional[str] = None


# ── Helpers ─────────────────────────────────────────────────────────────────


def needs_news_grounding(message: str) -> bool:
    return bool(_NEWS_INTENT_RE.search(message or ""))


def needs_analysis_guardrails(req: AIChatRequest) -> bool:
    if req.mode == "script_repair":
        return False
    if req.chart_snapshot is not None:
        return True
    return bool(_ANALYSIS_INTENT_RE.search(req.message or ""))


def needs_script_rules(req: AIChatRequest) -> bool:
    if req.mode == "script_repair":
        return True
    return bool(_SCRIPT_INTENT_RE.search(req.message or ""))


def _normalize_iso_utc(raw_value: Any) -> str:
    """Normalize epoch ms or ISO timestamp string into strict ISO-8601 UTC."""
    if isinstance(raw_value, (int, float)) and raw_value > 0:
        ts_sec = raw_value / 1000.0 if raw_value > 1e11 else float(raw_value)
        try:
            return datetime.fromtimestamp(ts_sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (ValueError, OSError, OverflowError):
            return ""
    raw = str(raw_value or "").strip()
    if not raw:
        return ""
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return raw[:32]


def _safe_url(raw: Any) -> Optional[str]:
    text = str(raw or "").strip()
    if not text or not _URL_RE.match(text):
        return None
    return text[:500]


def _resolve_byok_provider(
    byok_provider: Optional[str],
    byok_key: Optional[str],
) -> Tuple[Optional[str], Optional[str]]:
    """Validate optional in-memory BYOK headers without logging or persisting keys."""
    p = (byok_provider or "").strip().lower()
    k = (byok_key or "").strip()
    if not p and not k:
        return None, None
    if not p or not k:
        raise HTTPException(
            status_code=400,
            detail="Both X-MersadX-BYOK-Provider and X-MersadX-BYOK-Key are required",
        )
    if p not in VALID_BYOK_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported BYOK provider; expected groq, gemini, or openrouter",
        )
    if len(k) < 8 or any(ch.isspace() for ch in k):
        raise HTTPException(status_code=400, detail="Invalid BYOK API key format")
    return p, k


def _build_byok_llm(provider_name: str, api_key: str):
    """Build a request-scoped LLM provider strictly using the caller's BYOK key."""
    return build_free_llm_router(
        groq_api_key=api_key if provider_name == "groq" else "",
        gemini_api_key=api_key if provider_name == "gemini" else "",
        openrouter_api_key=api_key if provider_name == "openrouter" else "",
    )


_NEWS_TOPIC_MAP = (
    (re.compile(r"\b(gold|xau|xauusd)\b|ذهب", re.IGNORECASE), "XAUUSD"),
    (re.compile(r"\b(silver|xag|xagusd)\b|فضة|فضه", re.IGNORECASE), "XAGUSD"),
    (re.compile(r"\b(oil|wti|usoil|crude)\b|نفط|بترول", re.IGNORECASE), "USOIL"),
    (re.compile(r"\b(eth|ethereum|ethusdt)\b|ايثريوم|إيثريوم", re.IGNORECASE), "ETHUSDT"),
    (re.compile(r"\b(sol|solana|solusdt)\b|سولانا", re.IGNORECASE), "SOLUSDT"),
    (re.compile(r"\b(btc|bitcoin|btcusdt)\b|بيتكوين|بتكوين", re.IGNORECASE), "BTCUSDT"),
    (re.compile(r"\b(fed|fomc|powell|cpi|nfp|inflation|rates?)\b|فيدرالي|تضخم|فائدة|فائده|باول", re.IGNORECASE), "macro"),
)


def _resolve_news_query(req: AIChatRequest) -> str:
    msg = req.message or ""
    for pattern, mapped in _NEWS_TOPIC_MAP:
        if pattern.search(msg):
            return mapped
    return (req.symbol or msg[:48] or "BTCUSDT").strip()


async def _gather_grounded_items(req: AIChatRequest) -> List[Dict[str, Any]]:
    """Concurrently query cached site news & macro calendar feeds and cap to 8 compact items."""
    query = _resolve_news_query(req)
    news_res, cal_res = await asyncio.gather(
        fetch_aggregated_news(query=query, lang=req.locale),
        market_calendar(),
        return_exceptions=True,
    )

    news_items: List[Dict[str, Any]] = []
    if isinstance(news_res, dict):
        articles = news_res.get("articles") or []
        for art in articles[:MAX_GROUNDED_NEWS]:
            if not isinstance(art, dict):
                continue
            title = str(art.get("title") or "").strip()[:160]
            if not title:
                continue
            published_at = _normalize_iso_utc(art.get("publishedAt") or art.get("published_at"))
            if not published_at:
                published_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            summary = re.sub(r"\s+", " ", str(art.get("summary") or "")).strip()[:180]
            news_items.append(
                {
                    "title": title,
                    "source": str(art.get("source") or "MersadX News").strip()[:64],
                    "published_at": published_at,
                    "summary": summary,
                    "url": _safe_url(art.get("url")),
                    "kind": "news",
                }
            )

    macro_items: List[Dict[str, Any]] = []
    if isinstance(cal_res, dict):
        events = cal_res.get("events") or []
        ranked = sorted(
            [e for e in events if isinstance(e, dict)],
            key=lambda e: (
                0 if str(e.get("impact") or "").lower() == "high" else 1 if str(e.get("impact") or "").lower() == "medium" else 2,
                int(e.get("dateMs") or 0),
            ),
        )
        for ev in ranked[:MAX_GROUNDED_MACRO]:
            title = str(
                (ev.get("titleAr") if req.locale == "ar" else ev.get("titleEn"))
                or ev.get("titleEn")
                or ev.get("titleAr")
                or ""
            ).strip()[:160]
            if not title:
                continue
            published_at = _normalize_iso_utc(ev.get("dateMs"))
            if not published_at:
                continue
            ccy = str(ev.get("currency") or "USD").strip()[:8]
            impact = str(ev.get("impact") or "low").strip()[:12]
            parts = [f"{ccy} ({impact})"]
            if ev.get("actual"):
                parts.append(f"actual={ev['actual']}")
            if ev.get("forecast"):
                parts.append(f"forecast={ev['forecast']}")
            if ev.get("previous"):
                parts.append(f"prev={ev['previous']}")
            macro_items.append(
                {
                    "title": title,
                    "source": f"MersadX Calendar ({ccy})",
                    "published_at": published_at,
                    "summary": " | ".join(parts)[:180],
                    "url": None,
                    "kind": "macro",
                }
            )

    return (news_items + macro_items)[:MAX_GROUNDED_TOTAL]


def _sanitize_citations(
    raw_citations: Any,
    grounded_items: List[Dict[str, Any]],
) -> List[ChatCitation]:
    """Keep ONLY citations that correspond to verified grounded MersadX items.

    Always restores authoritative `source`, `published_at`, `url`, and `kind` from
    the ground-truth feed record so the model cannot fabricate dates, headlines, or links.
    """
    if not grounded_items or not isinstance(raw_citations, list):
        return []

    by_title = {item["title"].strip().lower(): item for item in grounded_items}
    by_url = {item["url"].strip().lower(): item for item in grounded_items if item.get("url")}

    out: List[ChatCitation] = []
    seen: set[str] = set()
    for raw in raw_citations[:MAX_GROUNDED_TOTAL]:
        if not isinstance(raw, dict):
            continue
        r_title = str(raw.get("title") or "").strip().lower()
        r_url = str(raw.get("url") or "").strip().lower()
        match: Optional[Dict[str, Any]] = None
        if r_url and r_url in by_url:
            match = by_url[r_url]
        elif r_title and r_title in by_title:
            match = by_title[r_title]
        elif r_title and len(r_title) >= 8:
            for gt_title, gt_item in by_title.items():
                if r_title in gt_title or gt_title in r_title:
                    match = gt_item
                    break
        if match is None:
            continue
        dedup_key = f"{match['kind']}:{match['title'].lower()}:{match['published_at']}"
        if dedup_key in seen:
            continue
        seen.add(dedup_key)
        out.append(
            ChatCitation(
                title=match["title"],
                source=match["source"],
                published_at=match["published_at"],
                url=match.get("url"),
                kind=match["kind"],
            )
        )
    return out


def _sanitize_actions(raw_actions: Any) -> List[ChatAction]:
    if not isinstance(raw_actions, list):
        return []
    out: List[ChatAction] = []
    for item in raw_actions[:6]:
        if not isinstance(item, dict):
            continue
        try:
            out.append(ChatAction.model_validate(item))
        except Exception:
            continue
    return out


def _sanitize_script_payload(raw_script: Any) -> Optional[ScriptPayload]:
    if not isinstance(raw_script, dict):
        return None
    try:
        payload = ScriptPayload.model_validate(raw_script)
        if not payload.code.strip():
            return None
        return payload
    except Exception:
        return None


def _sanitize_confirmation(raw_conf: Any) -> Optional[ConfirmationPayload]:
    if not isinstance(raw_conf, dict):
        return None
    try:
        return ConfirmationPayload.model_validate(raw_conf)
    except Exception:
        return None


def _format_history(history: List[ChatHistoryTurn]) -> str:
    turns = history[-6:]
    lines = []
    for t in turns:
        content = (t.content or "").strip()[:400]
        if content:
            lines.append(f"{t.role.upper()}: {content}")
    return "\n".join(lines)


def _compact_json(obj: Optional[Dict[str, Any]], max_chars: int = 2000) -> str:
    if not obj:
        return ""
    try:
        serialized = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        return serialized[:max_chars]
    except Exception:
        return ""


_MERSADSCRIPT_RULES = (
    "SCRIPTING SYNTAX RULES:\n"
    "- MersadScript (`language: \"mersadscript\"`): Line 1 header `indicator \"Title\" overlay|pane` or `expert \"Title\" overlay`. "
    "Use `let x = expr`, `keep x = 0` + `x := x + 1` (NEVER change `:=` to `=`), `#` comments (NO `//`), "
    "`if cond then ... end` (NO `{}` or `;`), `and`/`or`/`not`/`none` (NO `&&`/`||`/`null`). "
    "Top-level `draw val name \"Label\" as line|columns|dots|area|steps color sky width 2` and `level 70 name \"OB\" color rose dashed`. "
    "Built-ins: `ema(src, n)`, `sma(src, n)`, `rsi(src, n)`, `atr(n)`, `crossup(a, b)`, `crossdown(a, b)`, `highest(src, n)`, `lowest(src, n)`, "
    "`let (m, s, h) = macd(close, 12, 26, 9)`, `let (u, mid, lo) = bands(close, 20, 2)`, `nz(x, 0)`, `na(x)`. "
    "NEVER name variables `stop`, `target`, `level`, `color`, `name`, `width`, `style`, `buy`, `sell`, `draw`, `input`, `keep`, `end`.\n"
    "- Pro JS WASM (`language: \"js_wasm\"`): QuickJS sandboxed JS receiving `candles` (`{time, open, high, low, close, volume}[]`) "
    "and `inputs`, returning `{ series: [{ name, values, color, type }], markers: [], alerts: [] }`."
)


def _build_system_prompt(
    req: AIChatRequest,
    grounded_items: List[Dict[str, Any]],
    *,
    is_analysis: bool,
    include_script_rules: bool,
) -> str:
    lang = "Arabic" if req.locale == "ar" else "English"
    max_tokens_hint = 600 if req.mode == "script_repair" else (1400 if include_script_rules else 900)

    parts = [
        f"You are MersadX AI Chat Copilot. Reply concisely in {lang} (target <= {max_tokens_hint} output tokens).",
        "Return ONLY valid JSON with keys: "
        "reply (string), disclaimer (string|null), actions (array max 6), citations (array max 8), "
        "script_payload (object|null), confirmation_required (object|null).",
        "Allowed action.type values: navigate, set_symbol, set_timeframe, set_theme, set_locale, "
        "toggle_indicator, toggle_orderflow, toggle_drawings_visibility, open_panel, auto_draw_analysis, "
        "open_script_editor, apply_screener_filter, start_tour, draft_alert, draft_paper_order, request_clear_drawings.",
        "SAFETY: Never auto-execute alerts, paper orders, or clearing drawings — always wrap them in `confirmation_required`.",
    ]

    if req.mode == "script_repair":
        parts.append(
            f"MODE=script_repair (attempt {req.repair_attempt}/2): Fix the supplied broken script with minimal edits "
            "so it compiles cleanly with zero errors. Return the corrected code in `script_payload`."
        )

    if include_script_rules:
        parts.append(_MERSADSCRIPT_RULES)

    if is_analysis:
        disc = DEFAULT_DISCLAIMER_AR if req.locale == "ar" else DEFAULT_DISCLAIMER_EN
        parts.append(
            "EDUCATIONAL ANALYSIS GUARDRAIL: Present EXACTLY 2 balanced educational scenarios: "
            "(1) Bullish Scenario (trigger, target, invalidation) and (2) Bearish Scenario (trigger, target, invalidation), "
            "strictly anchored to numbers inside `CHART_SNAPSHOT`. Never invent prices and never give financial advice. "
            f"Set `disclaimer` to: \"{disc}\"."
        )

    if grounded_items:
        parts.append(
            "STRICT NEWS & MACRO GROUNDING: Ground every news or macro claim ONLY in the provided `GROUNDED_ITEMS`. "
            "Cite exact `[title — source, YYYY-MM-DD]` dates and populate `citations[]` using exact titles/URLs from `GROUNDED_ITEMS`. "
            "If no provided item answers the user's question, explicitly state that no matching release was found on MersadX feeds — "
            "NEVER fabricate headlines, dates, or figures."
        )

    return "\n".join(parts)


def _build_user_prompt(
    req: AIChatRequest,
    grounded_items: List[Dict[str, Any]],
) -> str:
    sections = [
        f"ROUTE: {req.route} | SYMBOL: {req.symbol or 'N/A'} | TIMEFRAME: {req.timeframe or 'N/A'}",
        f"USER_MESSAGE: {req.message.strip()}",
    ]
    hist = _format_history(req.history)
    if hist:
        sections.append(f"RECENT_HISTORY:\n{hist}")

    snap_json = _compact_json(req.chart_snapshot, max_chars=2200)
    if snap_json:
        sections.append(f"CHART_SNAPSHOT: {snap_json}")

    journal_json = _compact_json(req.journal_summary, max_chars=1200)
    if journal_json:
        sections.append(f"JOURNAL_SUMMARY: {journal_json}")

    if grounded_items:
        sections.append(f"GROUNDED_ITEMS: {json.dumps(grounded_items, ensure_ascii=False, separators=(',', ':'))}")

    return "\n\n".join(sections)


async def _get_remaining_quota_non_consuming(user_id: str, access_token: Optional[str]) -> int:
    """Best-effort read of current remaining daily quota without deducting a slot."""
    try:
        profile = None
        if _main_mod.SUPABASE_URL and _main_mod.SUPABASE_ANON_KEY and access_token:
            profile = await _main_mod.fetch_profile_strict(user_id, access_token)
        plan_tier = (profile or {}).get("plan_tier", "free") if profile else "free"
        rem = _main_mod.get_quota_remaining(user_id, plan_tier, access_token, profile)
        return max(0, int(rem))
    except Exception:
        return 0


# ── Endpoint ────────────────────────────────────────────────────────────────


@router.post("/chat", response_model=AIChatResponse)
async def ai_chat(
    req: AIChatRequest,
    authorization: Optional[str] = Header(None),
    x_mersadx_byok_provider: Optional[str] = Header(None, alias="X-MersadX-BYOK-Provider"),
    x_mersadx_byok_key: Optional[str] = Header(None, alias="X-MersadX-BYOK-Key"),
    token: Dict[str, Any] = Depends(_main_mod.require_active_user),
):
    """Unified $0 AI Chat endpoint with news/macro grounding, chart scenarios, script repair, quotas & BYOK."""
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")

    if req.mode == "script_repair" and not (1 <= req.repair_attempt <= 2):
        raise HTTPException(
            status_code=400,
            detail="repair_attempt must be between 1 and 2 when mode is script_repair",
        )

    await enforce_platform_access(
        _main_mod.SUPABASE_URL,
        _main_mod.SUPABASE_SERVICE_ROLE_KEY,
        _main_mod.SUPABASE_ANON_KEY,
        feature_key="ai",
        user=token,
    )
    _main_mod.check_sliding_window(
        _main_mod.AI_RATE_BUCKETS,
        f"ai:{user_id}",
        20,
        60.0,
        "Too many AI requests; slow down",
    )

    byok_provider_name, byok_key = _resolve_byok_provider(x_mersadx_byok_provider, x_mersadx_byok_key)
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    skip_quota = bool(byok_provider_name) or req.mode == "script_repair"
    reserved_quota = False
    used_atomic_rpc = False
    profile: Optional[Dict[str, Any]] = None
    next_remaining = 0

    if skip_quota:
        next_remaining = await _get_remaining_quota_non_consuming(user_id, access_token)
    else:
        next_remaining, used_atomic_rpc, profile = await _main_mod.reserve_ai_quota(user_id, access_token)
        reserved_quota = True

    grounded_items: List[Dict[str, Any]] = []
    if req.mode != "script_repair" and needs_news_grounding(req.message):
        grounded_items = await _gather_grounded_items(req)

    is_analysis = needs_analysis_guardrails(req)
    include_script_rules = needs_script_rules(req)
    sys_prompt = _build_system_prompt(
        req,
        grounded_items,
        is_analysis=is_analysis,
        include_script_rules=include_script_rules,
    )
    usr_prompt = _build_user_prompt(req, grounded_items)

    try:
        if byok_provider_name and byok_key:
            provider = _build_byok_llm(byok_provider_name, byok_key)
        else:
            provider = _main_mod.get_llm_provider()

        raw_output = await provider.generate(
            sys_prompt,
            usr_prompt,
            temperature=0.1 if req.mode == "script_repair" else 0.25,
        )
        parsed = parse_llm_json(raw_output)

        if reserved_quota and not used_atomic_rpc:
            await _main_mod.increment_ai_quota(user_id, access_token, profile)

        reply = str(parsed.get("reply") or "").strip()
        if not reply:
            reply = (
                "تم تجهيز الرد بناءً على البيانات المتاحة."
                if req.locale == "ar"
                else "Response prepared from the available data."
            )

        raw_disclaimer = parsed.get("disclaimer")
        disclaimer: Optional[str] = str(raw_disclaimer).strip() if raw_disclaimer else None
        if is_analysis and not disclaimer:
            disclaimer = DEFAULT_DISCLAIMER_AR if req.locale == "ar" else DEFAULT_DISCLAIMER_EN

        telemetry = get_llm_telemetry()
        resolved_provider = byok_provider_name or telemetry.get("last_provider") or getattr(provider, "name", None)

        return AIChatResponse(
            reply=reply,
            disclaimer=disclaimer,
            actions=_sanitize_actions(parsed.get("actions")),
            citations=_sanitize_citations(parsed.get("citations"), grounded_items),
            script_payload=_sanitize_script_payload(parsed.get("script_payload")),
            confirmation_required=_sanitize_confirmation(parsed.get("confirmation_required")),
            quota_remaining=max(0, int(next_remaining)),
            provider=str(resolved_provider) if resolved_provider else None,
        )
    except HTTPException:
        if reserved_quota:
            await _main_mod._refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as exc:
        if reserved_quota:
            await _main_mod._refund_reserved_quota(user_id, used_atomic_rpc)
        logger.warning("ai_chat failure: %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="AI chat request failed")
