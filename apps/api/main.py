"""MersadX Render FastAPI Backend — AI & Private Script Execution"""

import os
import re
import json
import math
import time
import uuid
import hashlib
import socket
import asyncio
import secrets
import logging
import ipaddress
from contextlib import asynccontextmanager
from collections import defaultdict, deque
from typing import Any, Dict, List, Optional, Tuple
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx
import httpcore
from fastapi import FastAPI, HTTPException, Depends, Header, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator
from dotenv import load_dotenv

from llm import (
    DEFAULT_GROQ_MODELS,
    FallbackRouterProvider,
    GeminiFlashProvider,
    GroqProvider,
    LLMProvider,
    OpenRouterFreeProvider,
    build_free_llm_router,
    clean_reasoning_tags,
    extract_balanced_json_object,
    get_llm_telemetry,
    parse_llm_json,
)

from market import router as market_router, fetch_ohlcv as market_fetch_ohlcv
from logo_manifest import router as logo_manifest_router
from migrator import run_startup_migrations, get_migration_status
from script_runner import execute_mersadscript, validate_mersadscript_strict
from alerts_worker import run_due_alerts_cycle
from auth_core import (
    AI_RATE_BUCKETS,
    AUTH_RATE_BUCKETS,
    CHALLENGE_RATE_BUCKETS,
    MARKET_RATE_BUCKETS,
    PRIVATE_EXEC_RATE_BUCKETS,
    SUPPORT_RATE_BUCKETS,
    WEBHOOK_RATE_BUCKETS,
    check_sliding_window,
    check_token_not_force_logged_out,
    enforce_active_user,
    enforce_platform_access,
    ensure_and_bootstrap_profile,
    extract_client_ip,
    get_site_config,
    invalidate_user_status_cache,
    is_valid_uuid,
    parse_admin_emails,
)

logger = logging.getLogger("mersadx.api")
if not logger.handlers:
    _handler = logging.StreamHandler()
    logger.addHandler(_handler)
logger.setLevel(logging.INFO)

load_dotenv()


async def _safe_dispatch_hook(url: str, body: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return await _send_ssrf_safe_webhook(url, body)
    except HTTPException as exc:
        return {"ok": False, "status": exc.status_code, "error": str(exc.detail)}


async def _in_process_alerts_scheduler(interval_sec: int) -> None:
    while True:
        await asyncio.sleep(interval_sec)
        try:
            await run_due_alerts_cycle(
                SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, _safe_dispatch_hook
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("In-process alerts scheduler tick failed: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    alerts_task: Optional[asyncio.Task] = None
    if not os.getenv("PYTEST_CURRENT_TEST"):
        if SUPABASE_URL and not SUPABASE_SERVICE_ROLE_KEY:
            logger.warning(
                "SUPABASE_URL is configured without SUPABASE_SERVICE_ROLE_KEY; server admin/quota/auth status checks require the service role key."
            )
        await run_startup_migrations()
        if (os.getenv("ENABLE_IN_PROCESS_ALERTS_LOOP") or "").strip().lower() in ("1", "true", "yes"):
            interval = max(30, int((os.getenv("ALERTS_LOOP_INTERVAL_SEC") or "60").strip() or "60"))
            alerts_task = asyncio.create_task(_in_process_alerts_scheduler(interval))
        try:
            from screener_telegram import get_telegram_dispatcher

            get_telegram_dispatcher().attach_loop(asyncio.get_running_loop())
        except Exception as exc:
            logger.warning("Telegram dispatcher loop attach skipped: %s", exc)
        try:
            from screener_intelligence import get_screener_engine

            get_screener_engine().start_background_harvester()
        except Exception as exc:
            logger.warning("Screener harvester launch skipped: %s", exc)
        try:
            from screener_bg_scanner import get_bg_scanner

            get_bg_scanner().start()
        except Exception as exc:
            logger.warning("Background screener scanner launch skipped: %s", exc)
    try:
        yield
    finally:
        if alerts_task is not None:
            alerts_task.cancel()
            try:
                await alerts_task
            except asyncio.CancelledError:
                pass
        try:
            from screener_bg_scanner import get_bg_scanner

            await get_bg_scanner().stop()
        except Exception:
            pass
        try:
            from screener_intelligence import get_screener_engine

            await get_screener_engine().stop_background_harvester()
        except Exception:
            pass
        try:
            from screener_derivatives import get_derivatives_collector
            from screener_storage import get_screener_storage
            from screener_telegram import get_telegram_dispatcher

            await get_telegram_dispatcher().close()
            await get_derivatives_collector().close()
            await get_screener_storage().close()
        except Exception:
            pass
        try:
            from market import close_shared_http_client

            await close_shared_http_client()
        except Exception:
            pass


app = FastAPI(title="MersadX API", version="0.1.0", lifespan=lifespan)

_BOOT_MONO = time.monotonic()
_MAX_METRIC_ROUTES = 200
_MAX_FALLBACK_QUOTA_KEYS = 5_000
_METRICS: Dict[str, Any] = {
    "requests_total": 0,
    "errors_4xx": 0,
    "errors_5xx": 0,
    "last_latency_ms": 0.0,
    "routes": defaultdict(int),
}
_FALLBACK_QUOTA_USED: Dict[Tuple[str, str], int] = {}
_SUPPORT_RATE_BUCKETS = SUPPORT_RATE_BUCKETS
_WEBHOOK_RATE_BUCKETS = WEBHOOK_RATE_BUCKETS
_HEALTH_DB_CACHE: Optional[Tuple[float, str, Dict[str, Any]]] = None


@app.middleware("http")
async def structured_json_logging_middleware(request: Request, call_next):
    req_id = uuid.uuid4().hex[:12]
    start = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        response.headers["X-Request-ID"] = req_id
        return response
    finally:
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
        _METRICS["requests_total"] += 1
        _METRICS["last_latency_ms"] = elapsed_ms
        route_key = (
            request.url.path
            if (request.url.path in _METRICS["routes"] or len(_METRICS["routes"]) < _MAX_METRIC_ROUTES)
            else "__other__"
        )
        _METRICS["routes"][route_key] += 1
        if 400 <= status_code < 500:
            _METRICS["errors_4xx"] += 1
        elif status_code >= 500:
            _METRICS["errors_5xx"] += 1
        logger.info(
            json.dumps(
                {
                    "event": "http_request",
                    "request_id": req_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": status_code,
                    "latency_ms": elapsed_ms,
                }
            )
        )

# ── CORS ────────────────────────────────────────────────────────────────────
_raw_cors_origins = os.getenv(
    "CORS_ORIGINS",
    "https://mersadx-platform.vercel.app,http://localhost:3000",
)
CORS_ORIGINS = [
    origin.strip() for origin in _raw_cors_origins.split(",") if origin.strip()
] or ["https://mersadx-platform.vercel.app", "http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Market Data Proxy (Yahoo Finance, multi-market) ─────────────────────────
app.include_router(market_router)
app.include_router(logo_manifest_router)

# ── Environment ─────────────────────────────────────────────────────────────
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = (os.getenv("GROQ_MODEL") or DEFAULT_GROQ_MODELS[0]).strip() or DEFAULT_GROQ_MODELS[0]
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
SUPABASE_JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET", "")
# Server-side only: bypasses RLS for admin data access. Never exposed to clients.
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
ADMIN_EMAILS_ENV = os.getenv("ADMIN_EMAILS", "")


def get_admin_emails() -> set[str]:
    return parse_admin_emails(os.getenv("ADMIN_EMAILS", "") or ADMIN_EMAILS_ENV)

# ── Plan Entitlements (from docs/DATA_MODELS.md) ────────────────────────────

PLAN_ENTITLEMENTS = {
    "free": {
        "indicators_per_chart": 5,
        "split_panes": 1,
        "daily_ai_requests": 10,
        "saved_scripts": 2,
        "active_alerts": 20,
    },
    "pro": {
        "indicators_per_chart": 15,
        "split_panes": 2,
        "daily_ai_requests": 50,
        "saved_scripts": 10,
        "active_alerts": 200,
    },
    "premium": {
        "indicators_per_chart": 30,
        "split_panes": 8,
        "daily_ai_requests": float("inf"),
        "saved_scripts": float("inf"),
        "active_alerts": 1000,
    },
}


def get_plan_entitlement(plan_tier: str, key: str) -> Any:
    return PLAN_ENTITLEMENTS.get(plan_tier, PLAN_ENTITLEMENTS["free"]).get(key, 0)

# ── LLM Provider Router (re-exported cleanly from llm.py for backward compatibility) ──

_extract_balanced_json_object = extract_balanced_json_object
_parse_llm_json = parse_llm_json

llm_provider: Optional[LLMProvider] = None
_CHART_ANALYZE_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_AI_BRIEFING_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_MAX_AI_CACHE = 200


def get_llm_provider() -> LLMProvider:
    global llm_provider
    if llm_provider is None:
        llm_provider = build_free_llm_router(
            groq_api_key=GROQ_API_KEY or os.getenv("GROQ_API_KEY", ""),
            groq_model=GROQ_MODEL,
            gemini_api_key=GEMINI_API_KEY or os.getenv("GEMINI_API_KEY", ""),
            openrouter_api_key=OPENROUTER_API_KEY or os.getenv("OPENROUTER_API_KEY", ""),
        )
    return llm_provider

# ── Supabase JWT Verification ───────────────────────────────────────────────

# PyJWT is optional at import time so the module still loads if it is missing;
# when absent, verification falls back to a 401 (fail closed).
try:
    import jwt as _jwt
    from jwt import PyJWKClient as _PyJWKClient
except Exception:  # pragma: no cover - exercised only without PyJWT installed
    _jwt = None
    _PyJWKClient = None

_jwks_client: Optional[Any] = None


def _get_jwks_client() -> Optional[Any]:
    """Lazily build a PyJWKClient for Supabase's ECC (ES256) JWKS endpoint."""
    global _jwks_client
    if _jwks_client is None and SUPABASE_URL and _PyJWKClient is not None:
        _jwks_client = _PyJWKClient(f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json")
    return _jwks_client


def _validate_supabase_claims(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure verified JWT belongs to an authenticated user with valid UUID, role, and audience."""
    sub = str(payload.get("sub") or "").strip()
    if not is_valid_uuid(sub):
        raise HTTPException(status_code=401, detail="Invalid token subject")
    if payload.get("role") != "authenticated":
        raise HTTPException(status_code=401, detail="Invalid token role")
    aud = payload.get("aud")
    valid_aud = (
        aud == "authenticated"
        if isinstance(aud, str)
        else (isinstance(aud, list) and "authenticated" in aud)
    )
    if not valid_aud:
        raise HTTPException(status_code=401, detail="Invalid token audience")
    return payload


def verify_supabase_jwt(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    """Verify a Supabase Bearer JWT.

    Prefers Supabase's rotating ECC (P-256 / ES256) signing keys from the JWKS
    endpoint, and falls back to the legacy shared ``SUPABASE_JWT_SECRET`` (HS256).
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")

    token = authorization[7:]

    if _jwt is None:
        raise HTTPException(status_code=500, detail="PyJWT not installed")

    # 1) ES256 using Supabase JWKS (current default signing algorithm).
    client = _get_jwks_client()
    if client is not None:
        try:
            signing_key = client.get_signing_key_from_jwt(token)
            claims = _jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                options={"verify_aud": False},
            )
            return _validate_supabase_claims(claims)
        except HTTPException:
            raise
        except Exception as exc:
            logger.debug("JWKS ES256 decode failed, falling back if secret configured: %s", exc)

    # 2) HS256 fallback using the legacy JWT secret.
    if SUPABASE_JWT_SECRET:
        try:
            claims = _jwt.decode(
                token,
                SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            return _validate_supabase_claims(claims)
        except HTTPException:
            raise
        except Exception as exc:
            logger.debug("JWKS ES256 decode failed, falling back if secret configured: %s", exc)

    raise HTTPException(status_code=401, detail="Invalid token")


# ── Health Endpoints (Public) ───────────────────────────────────────────────

@app.api_route("/health", methods=["GET", "HEAD"])
async def health():
    return {"status": "ok", "service": "mersadx-api"}


@app.get("/health-metrics")
async def health_metrics(
    authorization: Optional[str] = Header(None),
    x_cron_secret: Optional[str] = Header(None, alias="X-Cron-Secret"),
):
    """Structured runtime telemetry summary restricted to admins or valid cron secret."""
    expected_cron = (os.getenv("CRON_SECRET") or "").strip()
    cron_ok = bool(
        expected_cron
        and x_cron_secret
        and secrets.compare_digest(x_cron_secret.strip(), expected_cron)
    )
    if not cron_ok:
        from admin import require_admin as _require_admin

        override_admin = app.dependency_overrides.get(_require_admin)
        if override_admin is not None:
            res_admin = override_admin()
            if asyncio.iscoroutine(res_admin):
                await res_admin
        else:
            await _require_admin(authorization=authorization)

    return {
        "status": "ok",
        "uptime_sec": round(time.monotonic() - _BOOT_MONO, 1),
        "requests_total": _METRICS["requests_total"],
        "errors_4xx": _METRICS["errors_4xx"],
        "errors_5xx": _METRICS["errors_5xx"],
        "last_latency_ms": _METRICS["last_latency_ms"],
        "migrations": get_migration_status(),
        "llm": get_llm_telemetry(),
        "top_routes": dict(sorted(_METRICS["routes"].items(), key=lambda kv: -kv[1])[:12]),
    }


@app.get("/health-db")
async def health_db(request: Request):
    """Runs a 30s-cached lightweight Supabase query to verify database reachability."""
    global _HEALTH_DB_CACHE
    ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(
        MARKET_RATE_BUCKETS,
        f"healthdb:{ip}",
        60,
        60.0,
        "Too many health check requests",
    )
    if not SUPABASE_URL:
        return {"status": "ok", "db": "not_configured"}
    api_key = SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY
    if not api_key:
        return {"status": "ok", "db": "not_configured"}
    cache_key = f"{SUPABASE_URL}:{api_key[:8]}"
    now = time.monotonic()
    if _HEALTH_DB_CACHE is not None and _HEALTH_DB_CACHE[1] == cache_key and now < _HEALTH_DB_CACHE[0]:
        return _HEALTH_DB_CACHE[2]
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/profiles?select=id&limit=1",
                headers={
                    "apikey": api_key,
                    "Authorization": f"Bearer {api_key}",
                },
            )
            if resp.status_code in (200, 206):
                payload = {"status": "ok", "db": "connected"}
                _HEALTH_DB_CACHE = (now + 30.0, cache_key, payload)
                return payload
            raise HTTPException(
                status_code=503,
                detail="Database health check failed",
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("health-db unreachable: %s", exc)
        raise HTTPException(status_code=503, detail="Database temporarily unavailable")

# ── Pydantic Schemas ────────────────────────────────────────────────────────

class CandlePoint(BaseModel):
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: float


ALLOWED_SCHOOLS = (
    "elliott", "harmonic", "wyckoff", "patterns", "price_action", "liquidity",
    "divergence", "volume_profile", "mtf", "regime", "gann_cycles",
    "smc", "ict", "fibonacci", "sr",
)
SCHOOL_PATTERN = "^(" + "|".join(ALLOWED_SCHOOLS) + "|confluence|general)$"


def _clean_selected_schools(values: Optional[List[str]]) -> List[str]:
    """Keep only known schools, de-duplicated, preserving order."""
    out: List[str] = []
    for v in values or []:
        k = str(v).lower()
        if k in ALLOWED_SCHOOLS and k not in out:
            out.append(k)
    return out


def _schools_suffix(req: Any) -> str:
    active = _clean_selected_schools(getattr(req, "selected_schools", None))
    return f" restricted to schools: {', '.join(active)}" if active else ""


class ChartAnalyzeRequest(BaseModel):
    symbol: str
    timeframe: str
    school: str = Field(default="confluence", pattern=SCHOOL_PATTERN)
    selected_schools: Optional[List[str]] = Field(default=None, max_length=15)
    locale: str = Field(default="en", pattern="^(ar|en)$")
    candles: List[CandlePoint] = Field(..., max_length=2000)
    structural_context: Optional[Dict[str, Any]] = None


class Zone(BaseModel):
    id: Optional[str] = None
    type: str  # OB | FVG | OTE | SR | SUPPLY | DEMAND | LIQ
    label: str
    price_high: float
    price_low: float
    time_start: int
    time_end: int
    color: str
    status: Optional[str] = None
    confidence: Optional[int] = None
    rationale: Optional[str] = None


class ChartAnalyzeResponse(BaseModel):
    analysis_id: str
    quota_remaining: int
    bias: str
    confidence: Optional[int] = None
    invalidation_price: Optional[float] = None
    zones: List[Zone]
    summary_ar: str
    summary_en: str
    trade_setup: Optional[Dict[str, Any]] = None
    primary_wave: Optional[Dict[str, Any]] = None
    bull_scenario: Optional[Dict[str, Any]] = None
    bear_scenario: Optional[Dict[str, Any]] = None
    key_levels: Optional[List[float]] = None
    risk_score: Optional[int] = None


class CopilotRequest(BaseModel):
    symbol: str
    timeframe: str
    school: str = Field(default="confluence", pattern=SCHOOL_PATTERN)
    selected_schools: Optional[List[str]] = Field(default=None, max_length=15)
    locale: str = Field(default="en", pattern="^(ar|en)$")
    question: str = Field(..., min_length=1, max_length=800)
    candles: List[CandlePoint] = Field(default_factory=list, max_length=250)
    structural_context: Optional[Dict[str, Any]] = None
    history: List[Dict[str, str]] = Field(default_factory=list, max_length=12)


class CopilotResponse(BaseModel):
    answer_ar: str
    answer_en: str
    suggested_bias: str = "neutral"
    quota_remaining: int


def _strip_js_comments_and_strings(src: str) -> str:
    """Strip JS comments and quoted literals before syntax delimiter & identifier validation."""
    out: List[str] = []
    i = 0
    n = len(src)
    in_line_comment = False
    in_block_comment = False
    quote_ch: Optional[str] = None
    esc = False
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if in_line_comment:
            if ch == "\n":
                in_line_comment = False
                out.append(ch)
            i += 1
            continue
        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if quote_ch:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == quote_ch:
                quote_ch = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            in_line_comment = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch in ("'", '"', "`"):
            quote_ch = ch
            out.append(" ")
            i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def validate_js_wasm_script(source_code: str) -> str:
    """Validate Pro JS indicator/strategy scripts for calculate() entry, delimiters, and sandbox safety."""
    src = (source_code or "").strip()
    if len(src) < 16:
        raise ValueError("Generated JS script is empty or too short")
    stripped = _strip_js_comments_and_strings(src)
    if not re.search(
        r"\bfunction\s+calculate\s*\(|\b(?:const|let|var)\s+calculate\s*=|\bexport\s+function\s+calculate\s*\(",
        stripped,
    ):
        raise ValueError("Missing required `calculate(ctx)` entry point")
    forbidden = re.search(
        r"\b(eval|Function|window|document|globalThis|fetch|XMLHttpRequest|WebSocket|importScripts|localStorage|sessionStorage|postMessage)\b",
        stripped,
    )
    if forbidden:
        raise ValueError(f"Forbidden browser/host API identifier `{forbidden.group(1)}`")
    pairs = {"(": ")", "{": "}", "[": "]"}
    closing = {")": "(", "}": "{", "]": "["}
    stack: List[str] = []
    for ch in stripped:
        if ch in pairs:
            stack.append(ch)
        elif ch in closing:
            if not stack or stack[-1] != closing[ch]:
                raise ValueError(f"Unbalanced delimiter `{ch}`")
            stack.pop()
    if stack:
        raise ValueError(f"Unclosed delimiter `{stack[-1]}`")
    return src


def _build_compact_structural_summary(ctx: Optional[Dict[str, Any]], max_chars: int = 3800) -> str:
    """Serialize structural context safely without slicing mid-JSON."""
    if not ctx:
        return ""
    compact = dict(ctx)
    list_caps = {
        "zones": 5,
        "structureBreaks": 6,
        "fibLevels": 8,
        "chartPatterns": 3,
        "candleConfirmations": 3,
        "keyLevels": 6,
    }
    for key, cap in list_caps.items():
        if isinstance(compact.get(key), list):
            compact[key] = compact[key][:cap]
    serialized = json.dumps(compact, ensure_ascii=False)
    if len(serialized) <= max_chars:
        return serialized
    for key in ("fibLevels", "structureBreaks", "zones", "chartPatterns", "candleConfirmations"):
        if key in compact:
            compact.pop(key, None)
            serialized = json.dumps(compact, ensure_ascii=False)
            if len(serialized) <= max_chars:
                return serialized
    minimal = {
        k: compact[k]
        for k in ("confidence", "invalidationPrice", "tradeSetup", "bullScenario", "bearScenario", "riskScore")
        if k in compact
    }
    return json.dumps(minimal, ensure_ascii=False)


class GenerateScriptRequest(BaseModel):
    prompt: str
    target_language: str = Field(default="mersadscript", pattern="^(mersadscript|js_wasm)$")
    locale: str = Field(default="en", pattern="^(ar|en)$")
    existing_code: str = ""


class GenerateScriptResponse(BaseModel):
    title: str
    language: str
    is_overlay: bool
    source_code: str
    explanation: str
    quota_remaining: int


class ExecutePrivateRequest(BaseModel):
    script_id: str
    candles: List[CandlePoint]
    inputs: Dict[str, Any] = {}
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    other_candles: Dict[str, List[CandlePoint]] = {}


class ExecutePrivateResponse(BaseModel):
    series: List[Dict[str, Any]]
    markers: List[Dict[str, Any]]
    alerts: List[Dict[str, Any]]
    strategy: Optional[Dict[str, Any]] = None
    paintBars: Optional[List[Dict[str, Any]]] = None
    tables: Optional[List[Dict[str, Any]]] = None
    levels: Optional[List[Dict[str, Any]]] = None
    drawings: Optional[List[Dict[str, Any]]] = None
    panels: Optional[List[Dict[str, Any]]] = None
    info: Optional[Dict[str, str]] = None
    otherNeeds: Optional[List[str]] = None

# ── Quota Helper ────────────────────────────────────────────────────────────

UNLIMITED_QUOTA = 1_000_000


def get_daily_quota(plan_tier: str = "free") -> int:
    limit = get_plan_entitlement(plan_tier, "daily_ai_requests")
    if isinstance(limit, float) and math.isinf(limit):
        return UNLIMITED_QUOTA
    return int(limit)


def _needs_daily_reset(profile: Dict[str, Any]) -> bool:
    now = datetime.now(timezone.utc)
    reset_at = profile.get("ai_quota_reset_at")
    if not reset_at:
        return False
    try:
        reset_dt = datetime.fromisoformat(reset_at.replace("Z", "+00:00"))
        today_midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        return reset_dt < today_midnight
    except Exception:
        return False


def _today_quota_key() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _cleanup_old_fallback_quotas(today_key: str) -> None:
    stale = [k for k in _FALLBACK_QUOTA_USED if k[0] != today_key]
    for k in stale:
        _FALLBACK_QUOTA_USED.pop(k, None)
    while len(_FALLBACK_QUOTA_USED) >= _MAX_FALLBACK_QUOTA_KEYS:
        _FALLBACK_QUOTA_USED.pop(next(iter(_FALLBACK_QUOTA_USED)), None)


def _refund_fallback_quota(user_id: str) -> None:
    key = (_today_quota_key(), user_id)
    cur = _FALLBACK_QUOTA_USED.get(key, 0)
    if cur > 1:
        _FALLBACK_QUOTA_USED[key] = cur - 1
    else:
        _FALLBACK_QUOTA_USED.pop(key, None)


def get_quota_remaining(
    user_id: str,
    plan_tier: str = "free",
    access_token: Optional[str] = None,
    profile: Optional[Dict[str, Any]] = None,
) -> int:
    """Calculate remaining AI quota for the user."""
    raw_limit = get_plan_entitlement(plan_tier, "daily_ai_requests")
    if isinstance(raw_limit, float) and math.isinf(raw_limit):
        return UNLIMITED_QUOTA

    daily_limit = int(raw_limit)
    today_key = _today_quota_key()
    _cleanup_old_fallback_quotas(today_key)
    db_used = reset_daily_quota_if_needed(profile) if profile else 0
    mem_used = _FALLBACK_QUOTA_USED.get((today_key, user_id), 0)
    return max(0, daily_limit - (db_used + mem_used))


def reset_daily_quota_if_needed(profile: Dict[str, Any]) -> int:
    """Returns ai_daily_used after checking if daily reset is needed."""
    used = int(profile.get("ai_daily_used", 0) or 0)
    if _needs_daily_reset(profile):
        return 0
    return used


def get_supabase_headers(access_token: Optional[str] = None) -> Dict[str, str]:
    """Build Supabase REST headers. Uses the anon key + caller JWT so RLS applies."""
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
    }
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    return headers


def get_service_role_headers(prefer: Optional[str] = None) -> Dict[str, str]:
    """Build privileged server-only Supabase headers using the service role key."""
    headers = {
        "apikey": SUPABASE_SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


async def fetch_profile(user_id: str, access_token: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Fetch user profile from Supabase to check plan tier and quota."""
    if not SUPABASE_URL:
        return None
    headers = (
        get_service_role_headers()
        if SUPABASE_SERVICE_ROLE_KEY
        else get_supabase_headers(access_token)
    )
    if not headers.get("apikey"):
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/profiles",
                headers=headers,
                params={"id": f"eq.{user_id}", "select": "*"},
            )
            if resp.status_code == 200:
                data = resp.json()
                return data[0] if data else None
    except Exception:
        pass
    return None


async def fetch_profile_strict(user_id: str, access_token: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Fail-closed profile fetch when Supabase is configured."""
    if not SUPABASE_URL:
        return None
    headers = (
        get_service_role_headers()
        if SUPABASE_SERVICE_ROLE_KEY
        else get_supabase_headers(access_token)
    )
    if not headers.get("apikey"):
        raise HTTPException(status_code=503, detail="Quota backend misconfigured")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/profiles",
                headers=headers,
                params={"id": f"eq.{user_id}", "select": "*"},
            )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Profile lookup failed: {exc}")
    if resp.status_code != 200:
        raise HTTPException(status_code=503, detail=f"Profile lookup failed ({resp.status_code})")
    data = resp.json()
    return data[0] if data else None


async def consume_ai_quota_rpc(user_id: str) -> Tuple[bool, int, str]:
    """Atomically reserve one AI quota slot through Postgres service-role RPC."""
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/rpc/consume_ai_quota",
                headers=get_service_role_headers(),
                json={"p_user_id": user_id},
            )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Quota check failed: {exc}")
    if resp.status_code != 200:
        raise HTTPException(status_code=503, detail=f"Quota check failed ({resp.status_code})")
    rows = resp.json() or []
    row = rows[0] if isinstance(rows, list) and rows else rows
    if not isinstance(row, dict):
        raise HTTPException(status_code=503, detail="Invalid quota response")
    return bool(row.get("allowed")), int(row.get("remaining") or 0), str(row.get("plan_tier") or "free")


async def refund_ai_quota_rpc(user_id: str) -> None:
    """Refund a pre-consumed AI quota slot when upstream LLM generation fails."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            await client.post(
                f"{SUPABASE_URL}/rest/v1/rpc/refund_ai_quota",
                headers=get_service_role_headers(),
                json={"p_user_id": user_id},
            )
    except Exception:
        pass


async def _refund_reserved_quota(user_id: str, used_atomic_rpc: bool) -> None:
    if used_atomic_rpc:
        await refund_ai_quota_rpc(user_id)
    else:
        _refund_fallback_quota(user_id)


async def reserve_ai_quota(
    user_id: str, access_token: Optional[str]
) -> Tuple[int, bool, Optional[Dict[str, Any]]]:
    """Check and reserve one AI request slot before calling an LLM provider.

    Returns ``(remaining_after_consume, used_atomic_rpc, profile)``.
    """
    if SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY:
        allowed, remaining, plan_tier = await consume_ai_quota_rpc(user_id)
        if not allowed:
            raise HTTPException(status_code=429, detail="Daily AI quota exceeded")
        return max(0, remaining), True, None

    today_key = _today_quota_key()
    _cleanup_old_fallback_quotas(today_key)
    if SUPABASE_URL and SUPABASE_ANON_KEY:
        profile = await fetch_profile_strict(user_id, access_token)
        plan_tier = (profile or {}).get("plan_tier", "free")
        rem = get_quota_remaining(user_id, plan_tier, access_token, profile)
        if rem <= 0:
            raise HTTPException(status_code=429, detail="Daily AI quota exceeded")
        _FALLBACK_QUOTA_USED[(today_key, user_id)] = _FALLBACK_QUOTA_USED.get((today_key, user_id), 0) + 1
        return max(0, rem - 1), False, profile

    rem = get_quota_remaining(user_id, "free", access_token, None)
    if rem <= 0:
        raise HTTPException(status_code=429, detail="Daily AI quota exceeded")
    _FALLBACK_QUOTA_USED[(today_key, user_id)] = _FALLBACK_QUOTA_USED.get((today_key, user_id), 0) + 1
    return max(0, rem - 1), False, None


async def increment_ai_quota(
    user_id: str,
    access_token: Optional[str] = None,
    profile: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Return profile without attempting RLS-blocked client PATCH writes."""
    if not SUPABASE_URL:
        return None
    return profile


async def save_ai_analysis(
    analysis_id: str,
    user_id: str,
    req: ChartAnalyzeRequest,
    zones: List[Zone],
    summary_ar: str,
    summary_en: str,
    access_token: Optional[str] = None,
    bias: str = "neutral",
    extra_meta: Optional[Dict[str, Any]] = None,
) -> None:
    """Persist AI chart analysis (including bias & Elliott/setup metadata) to Supabase ai_analyses under caller RLS."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY or not access_token:
        return
    try:
        stored_zones = {
            "zones": [z.model_dump() for z in zones],
            "bias": bias,
            **(extra_meta or {}),
        }
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/ai_analyses",
                headers=get_supabase_headers(access_token),
                json={
                    "id": analysis_id,
                    "user_id": user_id,
                    "symbol": req.symbol,
                    "timeframe": req.timeframe,
                    "school": req.school,
                    "zones_json": stored_zones,
                    "summary_ar": summary_ar,
                    "summary_en": summary_en,
                },
            )
            if resp.status_code not in (200, 201):
                logger.warning("save_ai_analysis failed status=%s", resp.status_code)
    except Exception as exc:
        logger.warning("save_ai_analysis exception: %s", exc)


async def fetch_script_record(
    script_id: str, access_token: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Fetch a script row from Supabase using service role (preferred) or caller JWT."""
    if not SUPABASE_URL:
        return None
    try:
        script_uuid = str(uuid.UUID(script_id))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid script identifier")
    if SUPABASE_SERVICE_ROLE_KEY:
        headers = {
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
            "Content-Type": "application/json",
        }
    elif SUPABASE_ANON_KEY and access_token:
        headers = get_supabase_headers(access_token)
    else:
        return None

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/scripts",
            headers=headers,
            params={
                "id": f"eq.{script_uuid}",
                "select": "id,owner_id,title,language,source_code,is_public,is_private_runtime,moderation_status,inputs_json",
            },
        )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=502, detail=f"Supabase error ({resp.status_code})"
            )
        rows = resp.json()
        return rows[0] if rows else None


async def require_active_user(
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
) -> Dict[str, Any]:
    """Validate token and enforce 30s-cached active user status, suspension/ban & force_logout_at."""
    return await enforce_active_user(
        token,
        authorization,
        supabase_url=SUPABASE_URL,
        service_role_key=SUPABASE_SERVICE_ROLE_KEY,
        anon_key=SUPABASE_ANON_KEY,
        fetch_profile_fn=fetch_profile,
        admin_emails=get_admin_emails(),
    )


class RedeemInviteRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=64)


@app.get("/api/v1/site-config")
async def site_config():
    """Publicly cached site access and feature-flag configuration (15s TTL)."""
    return await get_site_config(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY)


@app.get("/api/v1/auth/me")
async def auth_me(
    request: Request,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    """Return caller profile across all moderation states and auto-promote ADMIN_EMAILS."""
    user_id = str(token.get("sub") or "").strip()
    check_sliding_window(
        AUTH_RATE_BUCKETS,
        f"me:{user_id or extract_client_ip(request.headers, request.client.host if request.client else None)}",
        60,
        60.0,
        "Too many auth status requests; slow down",
    )
    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )
    if not SUPABASE_URL:
        return {"profile": None, "server_time": datetime.now(timezone.utc).isoformat()}
    profile = await ensure_and_bootstrap_profile(
        user_id,
        token,
        access_token,
        SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY,
        SUPABASE_ANON_KEY,
        fetch_profile,
        get_admin_emails(),
    )
    check_token_not_force_logged_out(profile, token)
    return {
        "profile": profile,
        "server_time": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/v1/auth/redeem-invite")
async def auth_redeem_invite(
    req: RedeemInviteRequest,
    request: Request,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    """Redeem an invite code for an authenticated user stuck in pending_invite (OAuth flow)."""
    user_id = str(token.get("sub") or "").strip()
    ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(
        AUTH_RATE_BUCKETS,
        f"invite:{user_id or ip}",
        10,
        300.0,
        "Too many invite attempts; please try again later",
    )
    if not is_valid_uuid(user_id):
        raise HTTPException(status_code=400, detail="Invalid user id")
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Invite service is not configured")

    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )
    profile = await fetch_profile(user_id, access_token)
    check_token_not_force_logged_out(profile, token)
    if profile and str(profile.get("status") or "") in ("banned", "suspended"):
        raise HTTPException(status_code=403, detail="Account is restricted")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/rpc/redeem_user_invite_code",
                headers=get_service_role_headers(),
                json={"p_user_id": user_id, "p_code": req.code.strip().upper()},
            )
    except Exception as exc:
        logger.warning("redeem-invite RPC error: %s", exc)
        raise HTTPException(status_code=503, detail="Invite validation service unavailable")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Invite service error")
    rows = resp.json() or []
    row = rows[0] if isinstance(rows, list) and rows else rows
    if not isinstance(row, dict) or not row.get("ok"):
        reason = (row or {}).get("reason", "invalid") if isinstance(row, dict) else "invalid"
        raise HTTPException(status_code=400, detail=f"Invite code rejected ({reason})")

    invalidate_user_status_cache(user_id)
    updated_profile = await fetch_profile(user_id, access_token)
    return {
        "ok": True,
        "status": row.get("new_status"),
        "invite_code": row.get("invite_code"),
        "profile": updated_profile,
    }


# ── AI Endpoints ────────────────────────────────────────────────────────────

def _format_sse_event(event_name: str, payload: Dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _prune_ai_cache(cache: Dict[str, Tuple[float, Dict[str, Any]]]) -> None:
    now = time.monotonic()
    for k in [ck for ck, (exp, _) in cache.items() if now >= exp]:
        cache.pop(k, None)
    while len(cache) >= _MAX_AI_CACHE:
        cache.pop(next(iter(cache)), None)


def _compute_chart_analyze_cache_key(req: ChartAnalyzeRequest, ctx_snippet: str) -> str:
    c0 = req.candles[0]
    c1 = req.candles[-1]
    sig = f"{req.symbol}|{req.timeframe}|{req.school}|{req.locale}|{len(req.candles)}|{c0.timestamp}|{c1.timestamp}|{round(c1.close, 6)}|{round(c1.volume, 2)}|{ctx_snippet}"
    return hashlib.sha256(sig.encode("utf-8")).hexdigest()


def _format_copilot_history(history: List[Dict[str, str]]) -> str:
    clean_lines: List[str] = []
    for item in (history or [])[-8:]:
        if not isinstance(item, dict):
            continue
        role = "User" if str(item.get("role") or "").lower() == "user" else "Assistant"
        text = str(item.get("content") or "").strip()[:300]
        if text:
            clean_lines.append(f"{role}: {text}")
    return "\n".join(clean_lines)


def _compute_briefing_metrics(candles: List[Dict[str, Any]]) -> Dict[str, Any]:
    closes = [float(c["close"]) for c in candles if c.get("close")]
    highs = [float(c["high"]) for c in candles if c.get("high")]
    lows = [float(c["low"]) for c in candles if c.get("low")]
    if len(closes) < 5:
        return {"bias": "neutral", "change_pct": 0.0, "rsi14": 50.0, "last_close": closes[-1] if closes else 0.0}
    last = closes[-1]
    prev = closes[max(0, len(closes) - 7)]
    change_pct = ((last - prev) / prev) * 100.0 if prev > 0 else 0.0
    # Simple 14-bar RSI
    gains, losses = 0.0, 0.0
    start_idx = max(1, len(closes) - 14)
    for i in range(start_idx, len(closes)):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses += -diff
    avg_g = gains / max(1, len(closes) - start_idx)
    avg_l = losses / max(1, len(closes) - start_idx)
    rsi = 100.0 if avg_l == 0 and avg_g > 0 else (50.0 if avg_l == 0 else 100.0 - 100.0 / (1.0 + avg_g / avg_l))
    ema20 = sum(closes[-20:]) / min(20, len(closes))
    bias = "bullish" if last > ema20 and change_pct >= 0 else ("bearish" if last < ema20 and change_pct <= 0 else "neutral")
    return {
        "bias": bias,
        "last_close": round(last, 6),
        "change_pct": round(change_pct, 2),
        "rsi14": round(rsi, 1),
        "high_20": round(max(highs[-20:]), 6) if highs else last,
        "low_20": round(min(lows[-20:]), 6) if lows else last,
    }


async def _execute_chart_analyze(
    req: ChartAnalyzeRequest,
    user_id: str,
    access_token: Optional[str],
) -> ChartAnalyzeResponse:
    candles = req.candles

    school_key = (req.school or "confluence").lower()
    active_schools = _clean_selected_schools(req.selected_schools)
    SCHOOL_SPECS: Dict[str, Dict[str, Any]] = {
        "elliott": {
            "focus": "strictly Elliott Wave impulse/corrective wave count, cardinal rules, invalidation, and next wave target",
            "negative": "Do NOT mention Order Blocks (OB), Fair Value Gaps (FVG), or Smart Money concepts. Return zones: [].",
            "allowed_zones": set(),
            "ctx_keys": ("confidence", "invalidationPrice", "primaryWave", "alternateWave", "tradeSetup"),
        },
        "ict": {
            "focus": "strictly ICT methodology: Fair Value Gaps (FVG), Optimal Trade Entry (OTE), displacement, and BOS/CHoCH",
            "negative": "Do NOT mention Elliott Wave counts, wave numbers, or A-B-C waves.",
            "allowed_zones": {"FVG", "OTE", "OB", "LIQ"},
            "ctx_keys": ("confidence", "invalidationPrice", "structureBreaks", "fibLevels", "tradeSetup"),
        },
        "smc": {
            "focus": "strictly Smart Money Concepts (SMC): Order Blocks (OB), Supply/Demand, and BOS/CHoCH structural shifts",
            "negative": "Do NOT mention Elliott Wave counts, wave numbers, ABC waves, or Fibonacci retracements.",
            "allowed_zones": {"OB", "SUPPLY", "DEMAND"},
            "ctx_keys": ("confidence", "invalidationPrice", "structureBreaks", "tradeSetup"),
        },
        "fibonacci": {
            "focus": "strictly Fibonacci retracement and Golden Pocket (61.8%–78.6%) levels and extension targets",
            "negative": "Do NOT mention Elliott Wave counts, Order Blocks (OB), or BOS/CHoCH. Return zones containing only OTE or [].",
            "allowed_zones": {"OTE"},
            "ctx_keys": ("confidence", "invalidationPrice", "fibLevels", "tradeSetup"),
        },
        "sr": {
            "focus": "strictly classical horizontal Support and Resistance levels and swing liquidity zones",
            "negative": "Do NOT mention Elliott Wave counts, Order Blocks (OB), FVG, or BOS/CHoCH. Return only SR zones.",
            "allowed_zones": {"SR"},
            "ctx_keys": ("confidence", "invalidationPrice", "tradeSetup"),
        },
    }
    spec = SCHOOL_SPECS.get(
        school_key,
        {
            "focus": "unified Confluence synthesis combining Elliott Wave, SMC/ICT structure, and key zones",
            "negative": "Synthesize cleanly without inventing conflicting levels.",
            "allowed_zones": {"OB", "FVG", "OTE", "SR", "SUPPLY", "DEMAND", "LIQ"},
            "ctx_keys": (
                "confidence",
                "invalidationPrice",
                "primaryWave",
                "alternateWave",
                "tradeSetup",
                "structureBreaks",
                "fibLevels",
                "bullScenario",
                "bearScenario",
                "keyLevels",
                "riskScore",
                "chartPatterns",
                "candleConfirmations",
            ),
        },
    )

    raw_ctx = req.structural_context if isinstance(req.structural_context, dict) else None
    ctx = (
        {k: raw_ctx[k] for k in spec["ctx_keys"] if k in raw_ctx and raw_ctx[k] is not None}
        if raw_ctx
        else None
    )
    ctx_snippet = _build_compact_structural_summary(ctx)

    # Check bounded analysis cache before reserving quota when candles exist
    is_mocked = bool(getattr(get_llm_provider, "_is_coroutine", None) is not None or type(get_llm_provider).__name__ != "function")
    cache_key = _compute_chart_analyze_cache_key(req, ctx_snippet) if candles else ""
    if candles and not is_mocked and not os.getenv("PYTEST_CURRENT_TEST"):
        _prune_ai_cache(_CHART_ANALYZE_CACHE)
        cached = _CHART_ANALYZE_CACHE.get(cache_key)
        if cached and time.monotonic() < cached[0]:
            return ChartAnalyzeResponse(**dict(cached[1]))

    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    if not candles:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise HTTPException(status_code=400, detail="No candles provided")

    closes = [c.close for c in candles]
    if closes[0] <= 0:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise HTTPException(status_code=400, detail="Invalid zero starting close")

    price_change = ((closes[-1] - closes[0]) / closes[0]) * 100
    bias = "bullish" if price_change > 0 else "bearish" if price_change < 0 else "neutral"

    step = max(1, len(candles) // 40)
    sampled = [
        [c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6), round(c.volume, 2)]
        for c in candles[::step]
    ]
    if candles[-1].timestamp != sampled[-1][0]:
        c = candles[-1]
        sampled.append(
            [c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6), round(c.volume, 2)]
        )

    swing_high_candle = max(candles, key=lambda c: c.high)
    swing_low_candle = min(candles, key=lambda c: c.low)

    allowed_zone_str = ", ".join(sorted(spec["allowed_zones"])) if spec["allowed_zones"] else "NONE (return zones: [])"
    system_prompt = f"""You are an institutional market analyst specializing in {spec["focus"]}.
{spec["negative"]}
Return ONLY valid JSON with keys: bias ("bullish"|"bearish"|"neutral"), confidence (0..100), invalidation_price (number|null), zones (array of {{type, label, price_high, price_low, time_start, time_end, color, status, rationale}}), summary_ar, summary_en, bull_scenario ({{probability, condition_ar, condition_en, target_price, invalidation_price}}), bear_scenario ({{probability, condition_ar, condition_en, target_price, invalidation_price}}), key_levels (array of numbers), risk_score (0..100).
Allowed zone types for this school: {allowed_zone_str}.
Use UNIX ms timestamps within [{candles[0].timestamp}, {candles[-1].timestamp}] for time_start and time_end.
If structural_context is provided, anchor your thesis, invalidation, and zones cleanly to those exact computed prices/timestamps and stay consistent with the same bias direction.
Provide concise, actionable bilingual explanation in BOTH summary_ar and summary_en strictly matching the requested {req.school.upper()} methodology.
Colors: #22c55e (bullish), #ef4444 (bearish), #f59e0b (neutral), #a855f7 (OTE)."""

    user_prompt = f"""Analyze {req.symbol} on {req.timeframe} timeframe using strictly {req.school.upper()} methodology.{(' Restrict reasoning strictly to these active schools: ' + ', '.join(active_schools) + '.') if active_schools else ''}
Locale: {req.locale}. Total bars analyzed: {len(candles)}.
Window range ms: {candles[0].timestamp} to {candles[-1].timestamp}.
Swing High: {swing_high_candle.high} @ {swing_high_candle.timestamp}, Swing Low: {swing_low_candle.low} @ {swing_low_candle.timestamp}.
Price change over window: {price_change:.2f}%.
Computed {req.school.upper()} telemetry: {ctx_snippet or "(none provided)"}
Sampled OHLCV [ts, o, h, l, c, vol]: {sampled}
Provide methodology-pure zones aligned to the real timestamps and bilingual summaries."""

    try:
        provider = get_llm_provider()
        llm_response = await provider.generate(system_prompt, user_prompt)
        try:
            parsed = _parse_llm_json(llm_response)
        except HTTPException as parse_exc:
            if parse_exc.status_code != 502:
                raise
            logger.info("chart_analyze JSON repair triggered for %s", req.symbol)
            repair_prompt = (
                "The previous response was malformed JSON. Repair it and return ONLY a single valid JSON object "
                "with keys: bias, confidence, invalidation_price, zones, summary_ar, summary_en, "
                f"bull_scenario, bear_scenario, key_levels, risk_score.\n\nBroken output:\n{llm_response[:3500]}"
            )
            repaired_resp = await provider.generate(system_prompt, repair_prompt, temperature=0.1)
            parsed = _parse_llm_json(repaired_resp)

        t_min = candles[0].timestamp
        t_max = candles[-1].timestamp
        allowed_z = spec["allowed_zones"]
        zones = []
        for idx, z in enumerate(parsed.get("zones") or []):
            if not isinstance(z, dict):
                continue
            z_type = str(z.get("type") or "SR").upper()
            if allowed_z and z_type not in allowed_z:
                continue
            if not allowed_z:
                continue
            try:
                raw_hi = float(z.get("price_high") if z.get("price_high") is not None else closes[-1])
                raw_lo = float(z.get("price_low") if z.get("price_low") is not None else closes[-1])
                raw_ts = int(z.get("time_start") if z.get("time_start") is not None else t_min)
                raw_te = int(z.get("time_end") if z.get("time_end") is not None else t_max)
            except (TypeError, ValueError):
                continue
            p_hi = max(raw_hi, raw_lo)
            p_lo = min(raw_hi, raw_lo)
            ts_clamped = max(t_min, min(t_max, min(raw_ts, raw_te)))
            te_clamped = max(t_min, min(t_max, max(raw_ts, raw_te)))
            raw_conf = z.get("confidence")
            raw_rat = z.get("rationale")
            zones.append(
                Zone(
                    id=str(z.get("id") or f"z-ai-{idx}"),
                    type=z_type,
                    label=str(z.get("label") or "Zone"),
                    price_high=p_hi,
                    price_low=p_lo,
                    time_start=ts_clamped,
                    time_end=te_clamped,
                    color=str(z.get("color") or "#f59e0b"),
                    status=str(z.get("status") or "fresh"),
                    confidence=int(raw_conf) if isinstance(raw_conf, (int, float)) else None,
                    rationale=str(raw_rat) if raw_rat is not None else None,
                )
            )

        analysis_id = str(uuid.uuid4())
        resolved_bias = str(parsed.get("bias") or bias).lower()
        if resolved_bias not in ("bullish", "bearish", "neutral"):
            resolved_bias = bias
        summary_ar = parsed.get("summary_ar", "تحليل فني")
        summary_en = parsed.get("summary_en", "Technical analysis")
        inv_px = parsed.get("invalidation_price")
        if inv_px is None and ctx:
            inv_px = ctx.get("invalidationPrice")
        conf_val = parsed.get("confidence") or (ctx.get("confidence") if ctx else None)

        extra_meta = {}
        if ctx:
            for k in spec["ctx_keys"]:
                if k not in ("confidence", "invalidationPrice") and ctx.get(k) is not None:
                    extra_meta[k] = ctx[k]
        if inv_px is not None:
            extra_meta["invalidationPrice"] = inv_px
        if conf_val is not None:
            extra_meta["confidence"] = conf_val

        bull_scen = parsed.get("bull_scenario") if isinstance(parsed.get("bull_scenario"), dict) else (ctx.get("bullScenario") if ctx else None)
        bear_scen = parsed.get("bear_scenario") if isinstance(parsed.get("bear_scenario"), dict) else (ctx.get("bearScenario") if ctx else None)
        raw_levels = parsed.get("key_levels") if isinstance(parsed.get("key_levels"), list) else (ctx.get("keyLevels") if ctx else None)
        key_levels = [float(x) for x in raw_levels if isinstance(x, (int, float))][:8] if raw_levels else None
        raw_risk = parsed.get("risk_score") if isinstance(parsed.get("risk_score"), (int, float)) else (ctx.get("riskScore") if ctx else None)
        risk_score = int(raw_risk) if isinstance(raw_risk, (int, float)) else None
        if bull_scen is not None:
            extra_meta["bullScenario"] = bull_scen
        if bear_scen is not None:
            extra_meta["bearScenario"] = bear_scen
        if key_levels is not None:
            extra_meta["keyLevels"] = key_levels
        if risk_score is not None:
            extra_meta["riskScore"] = risk_score

        if not used_atomic_rpc:
            await increment_ai_quota(user_id, access_token, profile)
        await save_ai_analysis(
            analysis_id,
            user_id,
            req,
            zones,
            summary_ar,
            summary_en,
            access_token,
            bias=resolved_bias,
            extra_meta=extra_meta or None,
        )

        result_obj = ChartAnalyzeResponse(
            analysis_id=analysis_id,
            quota_remaining=next_remaining,
            bias=resolved_bias,
            confidence=int(conf_val) if isinstance(conf_val, (int, float)) else None,
            invalidation_price=float(inv_px) if isinstance(inv_px, (int, float)) else None,
            zones=zones,
            summary_ar=summary_ar,
            summary_en=summary_en,
            trade_setup=ctx.get("tradeSetup") if ctx else None,
            primary_wave=ctx.get("primaryWave") if (ctx and school_key in ("elliott", "confluence", "general")) else None,
            bull_scenario=bull_scen,
            bear_scenario=bear_scen,
            key_levels=key_levels,
            risk_score=risk_score,
        )
        if not os.getenv("PYTEST_CURRENT_TEST"):
            _prune_ai_cache(_CHART_ANALYZE_CACHE)
            _CHART_ANALYZE_CACHE[cache_key] = (time.monotonic() + 300.0, result_obj.model_dump())
        return result_obj
    except HTTPException:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as e:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        logger.warning("chart_analyze unexpected failure: %s", e)
        raise HTTPException(status_code=500, detail="AI analysis failed")


@app.post("/api/v1/ai/chart-analyze", response_model=ChartAnalyzeResponse)
async def chart_analyze(
    req: ChartAnalyzeRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="ai", user=token)
    check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, "Too many AI requests; slow down")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None
    return await _execute_chart_analyze(req, user_id, access_token)


@app.post("/api/v1/ai/chart-analyze/stream")
async def chart_analyze_stream(
    req: ChartAnalyzeRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """SSE stream wrapper emitting progress status + final structured ChartAnalyzeResponse."""
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="ai", user=token)
    check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, "Too many AI requests; slow down")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    async def _gen():
        yield _format_sse_event("status", {"step": "analyzing", "symbol": req.symbol, "school": req.school})
        try:
            res = await _execute_chart_analyze(req, user_id, access_token)
            yield _format_sse_event("structured", res.model_dump())
            yield _format_sse_event("done", {"ok": True})
        except HTTPException as exc:
            yield _format_sse_event("error", {"status": exc.status_code, "detail": str(exc.detail)})
        except Exception:
            yield _format_sse_event("error", {"status": 500, "detail": "Stream analysis failed"})

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/v1/ai/generate-script", response_model=GenerateScriptResponse)
async def generate_script(
    req: GenerateScriptRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="ai", user=token)
    check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, "Too many AI requests; slow down")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    if req.target_language == "mersadscript":
        system_prompt = f"""You are an expert MersadScript (bilingual English/Arabic) developer. Generate valid, runnable MersadScript v2 code with ZERO syntax errors.

STRICT SYNTAX RULES (CRITICAL):
- NO semicolons (;), NO curly braces ({{ }}) for blocks, NO 'var'/'const'/'let' JS arrays/objects, NO Python 'def'/'function'.
- One statement per line. Every block ('if', 'for', 'repeat', 'while', 'fn') MUST close with 'end' on its own line.
- Inside multi-line 'if ... else ... end', ALWAYS put 'then' at the end of 'if' and 'elif' lines (`if a > b then`).
- NEVER use JavaScript '&&' or '||' or 'null' — ALWAYS use 'and', 'or', 'not', 'none'.
- NEVER use reserved keywords as variable names: `stop`, `target`, `level`, `color`, `name`, `width`, `style`, `as`, `mark`, `from`, `to`, `buy`, `sell`, `exit`, `input`, `option`, `info`, `draw`, `paint`, `table`, `keep`, `end`, `return`. (Use `sl`, `tp`, `lvl`, `col`, `dir` instead!)
- `draw` and `level` statements MUST be at top level (NEVER inside `if` / loops).
- Stateful TA calls (`ema`, `rsi`, `macd`, `bands`, `stoch`, `adx`, `crossup`, `crossdown`, `smooth`, `htf`) MUST run at top level or `if` body unconditionally on every bar — prefer computing them in top-level `let` variables BEFORE `if` blocks.
- Check missing values with `na(x)`, never `x == none`. Use `nz(x, 0)` to guard `na`.
- Header MUST be line 1: `indicator "<Title>" overlay|pane` OR `expert "<Title>" overlay` OR `tool "<Title>" overlay`.

EXACT SIGNATURES (DO NOT GUESS ARITIES):
- Inputs: `input len = 14 "Period" (2..200)` | `input show = true "Show Signals"` | `input c = color "Color" = sky` | `input a = point "Anchor"` | `let mode = input ("EMA","SMA") = "EMA"`
- Backtest options (expert/strategy only): `option capital 10000`, `option fee 0.05`, `option size 50`, `option shorts true`
- Variables & State: `let x = expr`, `keep cnt = 0` + `cnt := cnt + 1`, `cond ? a : b`, `close[1]`
- Series: `open`, `high`, `low`, `close`, `volume`, `time`, `bar`, `last`, `hl2`, `hlc3`, `hlcc4`, `ohlc4`
- TA Built-ins: `sma(src, n)`, `ema(src, n)`, `smooth(src, n)`, `wma(src, n)`, `hma(src, n)`, `rsi(src, n)`, `atr(n)`, `true_range()`, `stdev(src, n)`, `highest(src, n)`, `lowest(src, n)`, `sum(src, n)`, `change(src, n)`, `roc(src, n)`, `pct(src, n)`, `crossup(a, b)`, `crossdown(a, b)`, `rising(src, n)`, `falling(src, n)`, `bars_since(cond)`, `prev(src, k)`
- Tuple TA Built-ins (must unpack with `let (a, b, c) = ...`):
  `let (m, sig, hist) = macd(close, 12, 26, 9)`
  `let (upper, mid, lower) = bands(close, 20, 2)`
  `let (k_val, d_val) = stoch(14, 3, 3)`
  `let (adx_val, pdi, mdi) = adx(14)`
- Plots & Visuals:
  `draw val name "Label" as line color sky width 2` (`as`: `line|columns|dots|area|steps`, `style`: `solid|dashed|histogram`)
  `level 70 name "OB" color rose dashed`
  `if cond then\n  mark below "▲" color mint\n  alert "Bullish on {{{{ticker}}}} @ {{{{close}}}}"\nend`
  `let p = new_panel("top_right", "small")` + `cell_in(p, 0, 0, "RSI", gray)` + `cell_in(p, 0, 1, to_text(r, 1), mint)`
  Drawings: `new_line(b1, p1, b2, p2, sky, 1, "solid", "none")`, `new_box(b1, hi, b2, lo, sky, fade(sky, 0.14), "")`, `new_label(b, p, "Txt", sky, "above", white, "small")`, `hline(p, "Lvl", gold, "dashed", 1, b1)`, `vline(b, "Time", gray, "dashed", 1)`
- Orders (`expert`/`strategy` only): `buy [size%]`, `sell [size%]`, `exit`, `close_pos`, `stop <price>`, `target <price>`
- Colors: `blue`, `white`, `ink`, `gray`, `sky`, `gold`, `sand`, `rose`, `mint`, `violet`, `red`, `green`, `yellow`, `orange`, `purple`, `cyan`, `#rrggbb`

VERIFIED EXAMPLES:
Example 1 (Indicator):
indicator "RSI & EMA Bias" pane
input len = 14 "RSI Period" (5..50)
input emaLen = 21 "EMA Filter" (5..200)
let r = rsi(close, len)
let e = ema(close, emaLen)
let col = nz(r, 50) >= 50 ? mint : rose
draw r name "RSI" color col width 2
level 70 name "OB" color rose dashed
level 30 name "OS" color mint dashed
let hud = new_panel("top_right", "small")
cell_in(hud, 0, 0, "RSI", gray)
cell_in(hud, 0, 1, to_text(r, 1), col)

Example 2 (Expert):
expert "ATR Trend Rider" overlay
option capital 10000
option fee 0.05
option size 50
input fast = 9 "Fast EMA" (2..100)
input slow = 21 "Slow EMA" (5..200)
let f = ema(close, fast)
let s = ema(close, slow)
let vol = atr(14)
draw f name "Fast" color sky width 2
draw s name "Slow" color gold width 2
if crossup(f, s) and not na(vol) then
  stop low - vol * 1.5
  target close + vol * 3
  buy
end
if crossdown(f, s) then
  sell
end

Return ONLY valid JSON with keys: title, language, is_overlay, source_code, explanation.
Locale: {req.locale}"""
    else:
        system_prompt = f"""You are an expert JavaScript trading-indicator developer. Generate a Pro JS (QuickJS-WASM) indicator or strategy.

Contract:
- function calculate(ctx) {{ ... }}
- ctx.candles: Array of {{ time, open, high, low, close, volume }}
- ctx.inputs: User parameters; ctx.symbol: current ticker string; ctx.other(symbol, field): aligned cross-symbol series
- ctx.log(msg): push debug line to console
- ctx.ta: {{ ema, sma, wma, hma, rsi, atr, stdev, change, roc, highest, lowest, crossup, crossdown }}
- Return {{ series: [{{ name, color, width, style, values }}], markers: [], alerts: [] }}

Resource limits: 16MB heap, 512KB stack, 1500ms execution.
Return ONLY valid JSON with keys: title, language, is_overlay, source_code, explanation.
Locale: {req.locale}"""

    user_prompt = f"""Prompt: {req.prompt}
Existing code: {req.existing_code or "(none)"}
Target language: {req.target_language}"""

    try:
        provider = get_llm_provider()
        llm_response = await provider.generate(system_prompt, user_prompt)
        parsed = _parse_llm_json(llm_response)
        source_out = str(parsed.get("source_code") or "")

        if req.target_language == "mersadscript":
            try:
                source_out = validate_mersadscript_strict(source_out)
            except Exception as first_err:
                logger.info("MersadScript AI validation repair triggered: %s", first_err)
                repair_prompt = (
                    f"Your generated MersadScript failed compilation/execution with this exact error:\n"
                    f"ERROR: {first_err}\n\n"
                    f"Broken source_code:\n```mersadscript\n{source_out}\n```\n\n"
                    f"Original user request: {req.prompt}\n\n"
                    f"Fix the error completely obeying ALL MersadScript syntax rules (no semicolons, `end` closes blocks, avoid reserved words as variables, correct TA signatures). Return ONLY valid JSON with keys: title, language, is_overlay, source_code, explanation."
                )
                repair_resp = await provider.generate(system_prompt, repair_prompt, temperature=0.15)
                repaired_parsed = _parse_llm_json(repair_resp)
                repaired_src = str(repaired_parsed.get("source_code") or "")
                try:
                    source_out = validate_mersadscript_strict(repaired_src)
                    parsed = repaired_parsed
                except Exception as repair_err:
                    logger.warning("MersadScript AI repair still failed validation: %s", repair_err)
                    raise HTTPException(
                        status_code=502,
                        detail=f"AI generated invalid MersadScript syntax: {repair_err}",
                    )
        elif req.target_language == "js_wasm":
            try:
                source_out = validate_js_wasm_script(source_out)
            except Exception as first_err:
                logger.info("JS/WASM AI validation repair triggered: %s", first_err)
                repair_prompt = (
                    f"Your generated Pro JS script failed safety/syntax validation:\nERROR: {first_err}\n\n"
                    f"Broken source_code:\n```javascript\n{source_out}\n```\n\n"
                    f"Original request: {req.prompt}\n\n"
                    "Ensure `function calculate(ctx)` is valid pure JS with balanced delimiters and ZERO DOM/network globals "
                    "(no window/document/fetch/eval/WebSocket). Return ONLY valid JSON with keys: title, language, is_overlay, source_code, explanation."
                )
                repair_resp = await provider.generate(system_prompt, repair_prompt, temperature=0.15)
                repaired_parsed = _parse_llm_json(repair_resp)
                repaired_src = str(repaired_parsed.get("source_code") or "")
                try:
                    source_out = validate_js_wasm_script(repaired_src)
                    parsed = repaired_parsed
                except Exception as repair_err:
                    logger.warning("JS/WASM AI repair still failed validation: %s", repair_err)
                    raise HTTPException(
                        status_code=502,
                        detail=f"AI generated invalid Pro JS script: {repair_err}",
                    )

        if not used_atomic_rpc:
            await increment_ai_quota(user_id, access_token, profile)

        return GenerateScriptResponse(
            title=parsed.get("title", "Generated Script"),
            language=req.target_language,
            is_overlay=parsed.get("is_overlay", True),
            source_code=source_out,
            explanation=parsed.get("explanation", ""),
            quota_remaining=next_remaining,
        )
    except HTTPException:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as e:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        logger.warning("generate_script unexpected failure: %s", e)
        raise HTTPException(status_code=500, detail="Script generation failed")


@app.post("/api/v1/ai/copilot", response_model=CopilotResponse)
async def ai_copilot_ask(
    req: CopilotRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """Answer free-form chart questions with grounded structural context and OHLCV snapshot."""
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="ai", user=token)
    check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, "Too many AI requests; slow down")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None
    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    ctx_summary = _build_compact_structural_summary(req.structural_context, max_chars=2600)
    tail = req.candles[-24:]
    compact_bars = [[c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6), round(c.volume, 2)] for c in tail]
    hist_txt = _format_copilot_history(req.history)
    sys_prompt = (
        f"You are an institutional market copilot on MersadX analyzing {req.symbol} ({req.timeframe}, {req.school.upper()}{_schools_suffix(req)}). "
        "Anchor every level strictly to the supplied structural context and candles; never invent prices. "
        'Return ONLY valid JSON with keys: answer_ar, answer_en, suggested_bias ("bullish"|"bearish"|"neutral").'
    )
    usr_prompt = (
        f"User question: {req.question.strip()}\n"
        + (f"Prior turns:\n{hist_txt}\n" if hist_txt else "")
        + f"Structural context: {ctx_summary or '(none)'}\n"
        + f"Recent OHLCV: {compact_bars}"
    )
    try:
        provider = get_llm_provider()
        llm_resp = await provider.generate(sys_prompt, usr_prompt, temperature=0.25)
        try:
            parsed = _parse_llm_json(llm_resp)
        except HTTPException as parse_exc:
            if parse_exc.status_code != 502:
                raise
            repair_resp = await provider.generate(
                sys_prompt,
                f"Repair to valid JSON with keys answer_ar, answer_en, suggested_bias:\n{llm_resp[:2500]}",
                temperature=0.1,
            )
            parsed = _parse_llm_json(repair_resp)
        if not used_atomic_rpc:
            await increment_ai_quota(user_id, access_token, profile)
        bias_raw = str(parsed.get("suggested_bias") or "neutral").lower()
        suggested_bias = bias_raw if bias_raw in ("bullish", "bearish", "neutral") else "neutral"
        ans_ar = str(parsed.get("answer_ar") or parsed.get("answer_en") or "").strip()
        ans_en = str(parsed.get("answer_en") or parsed.get("answer_ar") or "").strip()
        return CopilotResponse(
            answer_ar=ans_ar or "تعذر استخراج إجابة واضحة.",
            answer_en=ans_en or "Unable to extract a concise answer.",
            suggested_bias=suggested_bias,
            quota_remaining=next_remaining,
        )
    except HTTPException:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as exc:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        logger.warning("ai_copilot_ask failure: %s", exc)
        raise HTTPException(status_code=500, detail="AI copilot query failed")


@app.post("/api/v1/ai/copilot/stream")
async def ai_copilot_stream(
    req: CopilotRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """Stream Copilot tokens live over SSE while reserving & refunding quota safely."""
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="ai", user=token)
    check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, "Too many AI requests; slow down")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None
    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    ctx_summary = _build_compact_structural_summary(req.structural_context, max_chars=2600)
    tail = req.candles[-24:]
    compact_bars = [[c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6), round(c.volume, 2)] for c in tail]
    hist_txt = _format_copilot_history(req.history)
    lang_label = "Arabic" if req.locale == "ar" else "English"
    sys_prompt = (
        f"You are an institutional market copilot on MersadX analyzing {req.symbol} ({req.timeframe}, {req.school.upper()}{_schools_suffix(req)}). "
        f"Respond concisely in {lang_label}. Anchor every price strictly to supplied telemetry; never invent levels. "
        "At the very end on a new line append `BIAS: bullish`, `BIAS: bearish`, or `BIAS: neutral`."
    )
    usr_prompt = (
        f"Question: {req.question.strip()}\n"
        + (f"Conversation history:\n{hist_txt}\n" if hist_txt else "")
        + f"Structural telemetry: {ctx_summary or '(none)'}\n"
        + f"Recent OHLCV: {compact_bars}"
    )

    async def _gen():
        buf: List[str] = []
        try:
            provider = get_llm_provider()
            async for chunk in provider.stream(sys_prompt, usr_prompt, temperature=0.25):
                if chunk:
                    buf.append(chunk)
                    yield _format_sse_event("delta", {"text": chunk})
            full = clean_reasoning_tags("".join(buf))
            suggested_bias = "neutral"
            bias_match = re.search(r"(?:^|\n)BIAS:\s*(bullish|bearish|neutral)\s*$", full, flags=re.IGNORECASE)
            if bias_match:
                suggested_bias = bias_match.group(1).lower()
                full = full[: bias_match.start()].strip()
            if not used_atomic_rpc:
                await increment_ai_quota(user_id, access_token, profile)
            yield _format_sse_event(
                "done",
                {
                    "answer": full,
                    "answer_ar": full if req.locale == "ar" else full,
                    "answer_en": full if req.locale == "en" else full,
                    "suggested_bias": suggested_bias,
                    "quota_remaining": next_remaining,
                },
            )
        except HTTPException as exc:
            await _refund_reserved_quota(user_id, used_atomic_rpc)
            yield _format_sse_event("error", {"status": exc.status_code, "detail": str(exc.detail)})
        except Exception as exc:
            await _refund_reserved_quota(user_id, used_atomic_rpc)
            logger.warning("ai_copilot_stream failure: %s", exc)
            yield _format_sse_event("error", {"status": 500, "detail": "AI copilot stream failed"})

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/v1/ai/briefing")
async def ai_market_briefing(
    request: Request,
    symbol: str = Query("BTCUSDT", min_length=1, max_length=32),
    locale: str = Query("en", pattern="^(ar|en)$"),
):
    """4-hour globally cached daily market briefing digest ($0 quota cost for individual readers)."""
    ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(MARKET_RATE_BUCKETS, f"brief:{ip}", 60, 60.0, "Too many briefing requests")
    clean_sym = symbol.strip().upper()
    cache_key = f"{clean_sym}:{locale}"
    now = time.monotonic()
    if not os.getenv("PYTEST_CURRENT_TEST"):
        _prune_ai_cache(_AI_BRIEFING_CACHE)
        cached = _AI_BRIEFING_CACHE.get(cache_key)
        if cached and now < cached[0]:
            return cached[1]

    candles: List[Dict[str, Any]] = []
    try:
        ohlcv = await market_fetch_ohlcv(clean_sym, "4h")
        candles = list(ohlcv.get("candles") or [])
    except Exception:
        candles = []

    metrics = _compute_briefing_metrics(candles)
    bias = metrics["bias"]
    last_px = metrics["last_close"]
    chg = metrics["change_pct"]
    rsi14 = metrics["rsi14"]

    brief_ar = (
        f"يتداول {clean_sym} قرب {last_px} ({chg:+.2f}% خلال 24 ساعة) بميل {('صاعد' if bias == 'bullish' else 'هابط' if bias == 'bearish' else 'محايد')} ومؤشر RSI(14) عند {rsi14}."
    )
    brief_en = (
        f"{clean_sym} trades near {last_px} ({chg:+.2f}% 24h) with a {bias} EMA-20 structure and RSI(14) at {rsi14}."
    )
    source = "quant_fallback"

    try:
        provider = get_llm_provider()
        sys_p = (
            "Write a concise 2-sentence institutional market session briefing grounded strictly in the provided stats. "
            'Return ONLY valid JSON: {"brief_ar": "...", "brief_en": "..."}.'
        )
        usr_p = f"Symbol: {clean_sym}, Metrics: {json.dumps(metrics)}"
        raw = await provider.generate(sys_p, usr_p, temperature=0.2)
        parsed = _parse_llm_json(raw)
        if isinstance(parsed.get("brief_ar"), str) and parsed["brief_ar"].strip():
            brief_ar = parsed["brief_ar"].strip()
        if isinstance(parsed.get("brief_en"), str) and parsed["brief_en"].strip():
            brief_en = parsed["brief_en"].strip()
        source = "llm_cached"
    except Exception:
        pass

    payload = {
        "symbol": clean_sym,
        "bias": bias,
        "metrics": metrics,
        "brief_ar": brief_ar,
        "brief_en": brief_en,
        "brief": brief_ar if locale == "ar" else brief_en,
        "source": source,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "ttl_seconds": 14400,
    }
    if not os.getenv("PYTEST_CURRENT_TEST"):
        _prune_ai_cache(_AI_BRIEFING_CACHE)
        _AI_BRIEFING_CACHE[cache_key] = (now + 14400.0, payload)
    return payload


@app.delete("/api/v1/ai/history/{analysis_id}")
async def delete_ai_history_item(
    analysis_id: str,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """Delete one saved AI chart analysis belonging to the authenticated caller."""
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    if not is_valid_uuid(analysis_id):
        raise HTTPException(status_code=400, detail="Invalid analysis ID")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None
    if not SUPABASE_URL or not SUPABASE_ANON_KEY or not access_token:
        return {"ok": True, "deleted_id": analysis_id, "persisted": False}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.delete(
                f"{SUPABASE_URL}/rest/v1/ai_analyses",
                headers=get_supabase_headers(access_token),
                params={"id": f"eq.{analysis_id}", "user_id": f"eq.{user_id}"},
            )
            if resp.status_code not in (200, 204):
                raise HTTPException(status_code=502, detail=f"Supabase delete error ({resp.status_code})")
        return {"ok": True, "deleted_id": analysis_id, "persisted": True}
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("delete_ai_history_item error: %s", exc)
        raise HTTPException(status_code=502, detail="Failed to delete analysis record")

async def _fetch_missing_other_candles(
    source_code: str,
    existing: Dict[str, List[Dict[str, Any]]],
    timeframe: str,
    inputs: Optional[Dict[str, Any]] = None,
) -> Dict[str, List[Dict[str, Any]]]:
    """Fetch cross-symbol bars server-side across all keyless crypto, index, & Yahoo feeds."""
    from market import fetch_ohlcv as market_fetch_ohlcv
    from script_runner import _normalize_other_sym, extract_other_needs

    refs = extract_other_needs(source_code or "", inputs)
    missing = [s for s in refs if s not in existing and _normalize_other_sym(s) not in existing][:6]
    if not missing:
        return existing

    tf = timeframe if timeframe in ("1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M") else "1h"

    async def _load_one(sym: str) -> Tuple[str, List[Dict[str, Any]]]:
        resolved = _normalize_other_sym(sym)
        try:
            res = await market_fetch_ohlcv(resolved, tf)
            raw_candles = res.get("candles") or []
            norm_bars = [
                {
                    "timestamp": int(c.get("timestamp", c.get("time", 0))),
                    "open": float(c["open"]),
                    "high": float(c["high"]),
                    "low": float(c["low"]),
                    "close": float(c["close"]),
                    "volume": float(c.get("volume", 0.0)),
                }
                for c in raw_candles
                if "open" in c and "close" in c
            ]
            return (sym, norm_bars)
        except Exception:
            pass
        return (sym, [])

    fetched = await asyncio.gather(*[_load_one(s) for s in missing])
    merged = dict(existing)
    for sym, bars in fetched:
        if bars:
            merged[sym] = bars
            merged[_normalize_other_sym(sym)] = bars
    return merged


@app.post("/api/v1/scripts/execute-private", response_model=ExecutePrivateResponse)
async def execute_private(
    req: ExecutePrivateRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """Execute a private/store script server-side with 2000ms timeout."""
    user_id = token.get("sub", "")
    check_sliding_window(
        PRIVATE_EXEC_RATE_BUCKETS,
        f"exec:{user_id}",
        60,
        60.0,
        "Too many private script executions; slow down",
    )
    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )

    if not SUPABASE_URL:
        raise HTTPException(
            status_code=503, detail="Supabase is not configured for private scripts"
        )

    if len(req.candles) > 25000:
        raise HTTPException(status_code=400, detail="Too many candles (max 25000)")
    if len(req.other_candles) > 6 or any(len(v) > 25000 for v in req.other_candles.values()):
        raise HTTPException(status_code=400, detail="Too many other_candles series (max 6 x 25000)")

    script = await fetch_script_record(req.script_id, access_token)
    if not script:
        raise HTTPException(status_code=404, detail="Script not found")

    if script.get("owner_id") != user_id and (
        not script.get("is_public") or script.get("moderation_status") == "rejected"
    ):
        raise HTTPException(status_code=403, detail="Not authorized to run this script")

    if script.get("language") != "mersadscript":
        raise HTTPException(
            status_code=400,
            detail="Server-side execution supports MersadScript indicators",
        )

    from script_runner import extract_other_needs

    raw_saved_inputs = script.get("inputs_json") if isinstance(script.get("inputs_json"), dict) else {}
    saved_inputs = {k: v for k, v in raw_saved_inputs.items() if k != "__otherNeeds"}
    merged_inputs = {**saved_inputs, **(req.inputs or {})}
    other_needs = extract_other_needs(script.get("source_code", ""), merged_inputs)
    if not other_needs and isinstance(raw_saved_inputs.get("__otherNeeds"), list):
        other_needs = [str(x).strip().upper() for x in raw_saved_inputs["__otherNeeds"] if str(x).strip()][:6]

    candle_dicts = [c.model_dump() for c in req.candles]
    other_dicts = {
        k.upper(): [c.model_dump() for c in v]
        for k, v in (req.other_candles or {}).items()
    }
    other_dicts = await _fetch_missing_other_candles(
        script.get("source_code", ""), other_dicts, req.timeframe, merged_inputs
    )
    try:
        out = await asyncio.to_thread(
            execute_mersadscript,
            script["source_code"],
            candle_dicts,
            merged_inputs,
            timeout_ms=2000,
            symbol=req.symbol or "BTCUSDT",
            other_candles=other_dicts or None,
        )
    except TimeoutError as exc:
        raise HTTPException(status_code=408, detail=str(exc))
    except (ValueError, RecursionError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return ExecutePrivateResponse(
        series=out["series"],
        markers=out["markers"],
        alerts=out["alerts"],
        strategy=out.get("strategy"),
        paintBars=out.get("paintBars"),
        tables=out.get("tables"),
        levels=out.get("levels"),
        drawings=out.get("drawings"),
        panels=out.get("panels"),
        info=out.get("info"),
        otherNeeds=other_needs or None,
    )


MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES = 8192


class WebhookAlertRequest(BaseModel):
    webhook_url: str
    symbol: str
    price: float
    message: str
    alert_id: Optional[str] = None
    custom_payload: Optional[Dict[str, Any]] = None

    @field_validator("custom_payload")
    @classmethod
    def validate_custom_payload_size(cls, v: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if v is None:
            return None
        try:
            serialized = json.dumps(v, ensure_ascii=False, allow_nan=False).encode("utf-8")
        except (TypeError, ValueError) as exc:
            raise ValueError(f"custom_payload must be valid strict JSON: {exc}") from exc
        if len(serialized) > MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES:
            raise ValueError(
                f"custom_payload exceeds maximum serialized size of {MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES} bytes"
            )
        return v


class _PinnedIPBackend(httpcore.AsyncNetworkBackend):
    """Connects TCP directly to a validated IP while letting TLS verify origin SNI."""

    def __init__(self, pinned_ip: str):
        self._pinned_ip = pinned_ip
        self._inner = httpcore._backends.auto.AutoBackend()

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: Optional[float] = None,
        local_address: Optional[str] = None,
        socket_options: Optional[Any] = None,
    ) -> httpcore.AsyncNetworkStream:
        return await self._inner.connect_tcp(
            self._pinned_ip,
            port,
            timeout=timeout,
            local_address=local_address,
            socket_options=socket_options,
        )

    async def connect_unix_socket(
        self, path: str, timeout: Optional[float] = None, socket_options: Optional[Any] = None
    ) -> httpcore.AsyncNetworkStream:
        raise HTTPException(status_code=400, detail="Unix sockets forbidden")

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


def _is_forbidden_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Return True for private, loopback, unspecified, multicast, or mapped non-global IPs."""
    candidates: List[ipaddress.IPv4Address | ipaddress.IPv6Address] = [ip_obj]
    mapped = getattr(ip_obj, "ipv4_mapped", None)
    if mapped is not None:
        candidates.append(mapped)
    for addr in candidates:
        if (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_reserved
            or addr.is_unspecified
            or addr.is_multicast
            or not addr.is_global
        ):
            return True
    return False


async def _resolve_and_pin_public_ips(host: str, port: int) -> List[str]:
    """Resolve host asynchronously, validate every IP against SSRF rules, IPv4-first."""
    loop = asyncio.get_running_loop()
    try:
        resolved = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise HTTPException(status_code=400, detail="Unresolvable webhook hostname")
    if not resolved:
        raise HTTPException(status_code=400, detail="Unresolvable webhook hostname")

    valid_ips: List[ipaddress.IPv4Address | ipaddress.IPv6Address] = []
    seen: set[str] = set()
    for entry in resolved:
        raw_ip = str(entry[4][0]).split("%", 1)[0]
        ip_obj = ipaddress.ip_address(raw_ip)
        if _is_forbidden_ip(ip_obj):
            raise HTTPException(status_code=400, detail="Resolved private IP forbidden")
        ip_str = str(ip_obj)
        if ip_str not in seen:
            seen.add(ip_str)
            valid_ips.append(ip_obj)
    if not valid_ips:
        raise HTTPException(status_code=400, detail="Unresolvable webhook hostname")
    valid_ips.sort(key=lambda ip: 0 if ip.version == 4 else 1)
    return [str(ip) for ip in valid_ips]


async def _resolve_and_pin_public_ip(host: str, port: int) -> str:
    """Resolve host and return primary validated public IP (IPv4-preferred)."""
    return (await _resolve_and_pin_public_ips(host, port))[0]


def _check_webhook_rate_limit(user_key: str, limit: int = 20, window_sec: float = 60.0) -> None:
    check_sliding_window(
        WEBHOOK_RATE_BUCKETS,
        user_key,
        limit,
        window_sec,
        "Too many webhook dispatches; please slow down",
    )


async def _verify_alert_ownership(
    alert_id: str, user_id: str, access_token: Optional[str] = None
) -> None:
    if not SUPABASE_URL:
        return
    try:
        alert_uuid = str(uuid.UUID(alert_id))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid alert identifier")
    headers = (
        get_service_role_headers()
        if SUPABASE_SERVICE_ROLE_KEY
        else get_supabase_headers(access_token)
    )
    if not headers.get("apikey"):
        raise HTTPException(status_code=503, detail="Alert verification backend misconfigured")
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/alerts",
                headers=headers,
                params={"id": f"eq.{alert_uuid}", "select": "id,user_id"},
            )
    except Exception as exc:
        logger.warning("Alert ownership check unreachable: %s", exc)
        raise HTTPException(status_code=503, detail="Unable to verify alert ownership")
    if resp.status_code != 200:
        raise HTTPException(status_code=503, detail="Unable to verify alert ownership")
    rows = resp.json() or []
    if not rows:
        raise HTTPException(status_code=404, detail="Alert not found")
    if str(rows[0].get("user_id") or "") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized for this alert")


async def _send_ssrf_safe_webhook(url: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Validate URL + public DNS IPs + SNI-pinned TLS and POST webhook JSON without redirects."""
    clean_url = url.strip()
    parsed = urlparse(clean_url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="Webhook URL must use valid HTTPS")

    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        raise HTTPException(status_code=400, detail="Private/loopback webhook hosts are forbidden")

    port = parsed.port or 443
    pinned_ips = await _resolve_and_pin_public_ips(host, port)
    for pinned_ip in pinned_ips:
        try:
            transport = httpx.AsyncHTTPTransport()
            transport._pool._network_backend = _PinnedIPBackend(pinned_ip)
            async with httpx.AsyncClient(
                timeout=6.0, transport=transport, follow_redirects=False
            ) as client:
                resp = await client.post(clean_url, json=payload)
            return {"ok": resp.status_code < 400, "status": resp.status_code}
        except Exception:
            continue
    return {"ok": False, "status": 0, "error": "Webhook delivery failed"}


@app.post("/api/v1/alerts/dispatch-webhook")
async def dispatch_alert_webhook(
    req: WebhookAlertRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(require_active_user),
):
    """Dispatch a public HTTPS alert webhook with async SNI-safe SSRF IP pinning."""
    user_id = str(token.get("sub") or "")
    _check_webhook_rate_limit(user_id or "anon")
    if not req.alert_id or not req.alert_id.strip():
        raise HTTPException(status_code=400, detail="alert_id is required")
    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )
    await _verify_alert_ownership(req.alert_id.strip(), user_id, access_token)
    base_payload: Dict[str, Any] = {
        "source": "mersadx",
        "user_id": user_id,
        "alert_id": req.alert_id,
        "symbol": req.symbol,
        "price": req.price,
        "message": req.message,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if req.custom_payload is not None:
        try:
            serialized_custom = json.dumps(
                req.custom_payload, ensure_ascii=False, allow_nan=False
            ).encode("utf-8")
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="custom_payload must be valid strict JSON")
        if len(serialized_custom) > MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"custom_payload exceeds {MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES} bytes",
            )
        payload: Dict[str, Any] = {**req.custom_payload, **base_payload}
    else:
        payload = base_payload
    return await _send_ssrf_safe_webhook(req.webhook_url, payload)


@app.post("/api/v1/alerts/evaluate-due")
async def evaluate_due_alerts(
    x_cron_secret: Optional[str] = Header(None, alias="X-Cron-Secret"),
    authorization: Optional[str] = Header(None),
):
    """External cron entrypoint evaluating 24/7 active alerts (price, indicator, script, Telegram, webhook)."""
    expected_cron = (os.getenv("CRON_SECRET") or "").strip()
    bearer = (authorization or "").removeprefix("Bearer ").strip()
    cron_ok = bool(expected_cron and x_cron_secret and secrets.compare_digest(x_cron_secret.strip(), expected_cron))
    srv_ok = bool(SUPABASE_SERVICE_ROLE_KEY and bearer and secrets.compare_digest(bearer, SUPABASE_SERVICE_ROLE_KEY))
    if not cron_ok and not srv_ok:
        raise HTTPException(status_code=401, detail="Valid X-Cron-Secret or service key required")

    return await run_due_alerts_cycle(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, _safe_dispatch_hook)


# ── Support Tickets (Rate-Limited Guest + Authenticated Submission) ─────────
VALID_TICKET_CATEGORIES = ("support", "bug", "feature", "plan_upgrade")


def _check_support_rate_limit(client_key: str, limit: int = 5, window_sec: float = 300.0) -> None:
    check_sliding_window(
        SUPPORT_RATE_BUCKETS,
        client_key,
        limit,
        window_sec,
        "Too many support requests; please try later",
    )


class SupportTicketRequest(BaseModel):
    email: Optional[str] = Field(None, max_length=254)
    category: str = "support"
    subject: str = Field(..., min_length=1, max_length=200)
    message: str = Field(..., min_length=1, max_length=4000)
    website: Optional[str] = None  # Honeypot field


@app.post("/api/v1/support/tickets")
async def submit_support_ticket(
    req: SupportTicketRequest,
    request: Request,
    authorization: Optional[str] = Header(None),
):
    """Persist guest or user support tickets without relying on anonymous SELECT RLS."""
    if req.website and req.website.strip():
        return {"ok": True, "ticket_id": "ACCEPTED"}

    xff = (request.headers.get("x-forwarded-for") or "").strip()
    client_ip = (
        (xff.split(",")[-1].strip() if xff else "")
        or (request.client.host if request.client else "unknown")
    )
    _check_support_rate_limit(client_ip)

    category = req.category.strip().lower()
    if category not in VALID_TICKET_CATEGORIES:
        raise HTTPException(status_code=400, detail="Invalid ticket category")

    user_id: Optional[str] = None
    if authorization and authorization.startswith("Bearer "):
        try:
            claims = await asyncio.to_thread(verify_supabase_jwt, authorization)
            user_id = claims.get("sub")
        except HTTPException:
            user_id = None

    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Support storage is not configured")

    email_clean = (req.email or "").strip() or None
    if email_clean and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email_clean):
        raise HTTPException(status_code=400, detail="Invalid email address")

    payload = {
        "user_id": user_id,
        "email": email_clean,
        "category": category,
        "subject": req.subject.strip(),
        "message": req.message.strip(),
        "status": "open",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/support_tickets",
                headers=get_service_role_headers("return=representation"),
                json=payload,
            )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Support storage error: {exc}")

    if resp.status_code not in (200, 201):
        raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
    rows = resp.json() or []
    ticket_id = str(rows[0].get("id") or "OK")[:8] if rows else "OK"
    return {"ok": True, "ticket_id": ticket_id}

def _parse_iso_epoch_ms(raw: Optional[str]) -> int:
    if not raw:
        return 0
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return int(dt.timestamp() * 1000)
    except Exception:
        return 0


def _timeframe_to_ms(tf: str) -> int:
    clean = (tf or "1h").strip()
    unit_map = {"s": 1000, "m": 60_000, "h": 3_600_000, "d": 86_400_000, "w": 604_800_000}
    if len(clean) >= 2 and clean[-1].lower() in unit_map and clean[:-1].isdigit():
        return int(clean[:-1]) * unit_map[clean[-1].lower()]
    return 3_600_000


def _compute_funded_equity(
    cash: float, pos: Optional[Dict[str, Any]], bar: Dict[str, Any]
) -> Tuple[float, float, Optional[str]]:
    """Compute mark-to-market equity and detect intrabar SL/TP hit (stop takes precedence on tie)."""
    close_px = float(bar.get("close") or 0.0)
    hi_px = float(bar.get("high") or close_px)
    lo_px = float(bar.get("low") or close_px)
    if not pos:
        return cash, cash, None
    side = str(pos.get("side") or "long")
    qty = float(pos.get("qty") or 0.0)
    entry = float(pos.get("entry") or close_px)
    sl = pos.get("sl")
    tp = pos.get("tp")

    hit_exit: Optional[Tuple[str, float]] = None
    if side == "long":
        if sl is not None and lo_px <= float(sl):
            hit_exit = ("stop_loss", float(sl))
        elif tp is not None and hi_px >= float(tp):
            hit_exit = ("take_profit", float(tp))
    else:
        if sl is not None and hi_px >= float(sl):
            hit_exit = ("stop_loss", float(sl))
        elif tp is not None and lo_px <= float(tp):
            hit_exit = ("take_profit", float(tp))

    if hit_exit is not None:
        reason, exit_px = hit_exit
        pnl = (exit_px - entry) * qty if side == "long" else (entry - exit_px) * qty
        next_cash = cash + pnl
        return next_cash, next_cash, reason

    unrealized = (close_px - entry) * qty if side == "long" else (entry - close_px) * qty
    return cash, cash + unrealized, None


async def _adjust_challenge_score(
    client: httpx.AsyncClient, user_id: str, delta: int, won: Optional[bool]
) -> Dict[str, Any]:
    headers = get_service_role_headers("return=representation")
    cur_resp = await client.get(
        f"{SUPABASE_URL}/rest/v1/challenge_scores",
        headers=headers,
        params={"user_id": f"eq.{user_id}", "select": "*"},
    )
    existing = (cur_resp.json() or [None])[0] if cur_resp.status_code == 200 else None
    cur_rating = int((existing or {}).get("rating") or 1200)
    cur_wins = int((existing or {}).get("wins") or 0)
    cur_losses = int((existing or {}).get("losses") or 0)
    cur_streak = int((existing or {}).get("streak") or 0)

    next_rating = max(800, cur_rating + delta)
    if won is True:
        next_wins = cur_wins + 1
        next_losses = cur_losses
        next_streak = cur_streak + 1
    elif won is False:
        next_wins = cur_wins
        next_losses = cur_losses + 1
        next_streak = 0
    else:
        next_wins = cur_wins
        next_losses = cur_losses
        next_streak = cur_streak

    payload = {
        "user_id": user_id,
        "rating": next_rating,
        "wins": next_wins,
        "losses": next_losses,
        "streak": next_streak,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    upsert_headers = {**headers, "Prefer": "resolution=merge-duplicates,return=representation"}
    up_resp = await client.post(
        f"{SUPABASE_URL}/rest/v1/challenge_scores",
        headers=upsert_headers,
        params={"on_conflict": "user_id"},
        json=payload,
    )
    if up_resp.status_code in (200, 201) and (up_resp.json() or []):
        return up_resp.json()[0]
    return payload


class PredictionVerifyRequest(BaseModel):
    action: str = Field("auto", pattern="^(auto|close)$")


@app.post("/api/v1/predictions/{prediction_id}/verify")
async def verify_analyst_prediction(
    prediction_id: str,
    req: PredictionVerifyRequest = PredictionVerifyRequest(),
    user: dict = Depends(require_active_user),
):
    """Server-authoritative analyst call verification against real OHLCV candles."""
    check_sliding_window(
        CHALLENGE_RATE_BUCKETS,
        f"pred_verify:{user['sub']}",
        25,
        60.0,
        "Too many verification requests; slow down",
    )
    if not is_valid_uuid(prediction_id):
        raise HTTPException(status_code=400, detail="Invalid prediction identifier")
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Prediction verification storage is not configured")

    headers = get_service_role_headers("return=representation")
    async with httpx.AsyncClient(timeout=12.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/analyst_predictions",
            headers=headers,
            params={"id": f"eq.{prediction_id}", "select": "*"},
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
        rows = resp.json() or []
        if not rows:
            raise HTTPException(status_code=404, detail="Prediction not found")
        row = rows[0]

        profile_role = str((user.get("_profile") or {}).get("role") or "")
        if str(row.get("user_id") or "") != user["sub"] and profile_role != "admin":
            raise HTTPException(status_code=403, detail="Only the prediction author or an admin can verify it")

        if str(row.get("status") or "") != "open":
            return {"ok": True, "resolved": True, "already_resolved": True, "prediction": row}

        symbol = str(row.get("symbol") or "BTCUSDT").strip()
        timeframe = str(row.get("timeframe") or "1h").strip()
        ohlcv = await market_fetch_ohlcv(symbol, timeframe)
        candles = ohlcv.get("candles") or []
        if not candles:
            raise HTTPException(status_code=503, detail=f"No live OHLCV data available for {symbol}")

        entry = float(row.get("entry_price") or 0.0)
        stop = float(row.get("stop_price") or 0.0)
        target = float(row.get("target_price") or 0.0)
        direction = str(row.get("direction") or "long").lower()
        if entry <= 0:
            raise HTTPException(status_code=422, detail="Invalid entry price on prediction")

        created_ms = _parse_iso_epoch_ms(row.get("created_at"))
        tf_ms = _timeframe_to_ms(timeframe)

        def _bar_ms(c: dict) -> int:
            raw_ts = int(c.get("timestamp") or c.get("time") or 0)
            return raw_ts * 1000 if 0 < raw_ts < 10_000_000_000 else raw_ts

        relevant = [c for c in candles if _bar_ms(c) >= max(0, created_ms - tf_ms)]
        if not relevant:
            relevant = candles[-1:]

        resolved_status: Optional[str] = None
        exit_px = float(candles[-1].get("close") or entry)
        for bar in relevant:
            hi = float(bar.get("high") or exit_px)
            lo = float(bar.get("low") or exit_px)
            if direction == "long":
                if lo <= stop:
                    resolved_status, exit_px = "stopped", stop
                    break
                if hi >= target:
                    resolved_status, exit_px = "hit_target", target
                    break
            else:
                if hi >= stop:
                    resolved_status, exit_px = "stopped", stop
                    break
                if lo <= target:
                    resolved_status, exit_px = "hit_target", target
                    break

        last_close = float(candles[-1].get("close") or exit_px)
        if resolved_status is None:
            if req.action == "close":
                resolved_status = "closed"
                exit_px = last_close
            else:
                live_pnl = (
                    ((last_close - entry) / entry) * 100.0
                    if direction == "long"
                    else ((entry - last_close) / entry) * 100.0
                )
                return {
                    "ok": True,
                    "resolved": False,
                    "last_price": last_close,
                    "unrealized_pnl_pct": round(live_pnl, 2),
                    "prediction": row,
                }

        pnl_pct = (
            ((exit_px - entry) / entry) * 100.0
            if direction == "long"
            else ((entry - exit_px) / entry) * 100.0
        )
        patch_payload = {
            "status": resolved_status,
            "pnl_pct": round(pnl_pct, 2),
            "resolved_at": datetime.now(timezone.utc).isoformat(),
        }
        upd = await client.patch(
            f"{SUPABASE_URL}/rest/v1/analyst_predictions",
            headers=headers,
            params={"id": f"eq.{prediction_id}"},
            json=patch_payload,
        )
        if upd.status_code not in (200, 204):
            raise HTTPException(status_code=502, detail=f"Supabase error ({upd.status_code})")
        updated_row = (upd.json() or [{**row, **patch_payload}])[0]
        return {
            "ok": True,
            "resolved": True,
            "last_price": exit_px,
            "prediction": updated_row,
        }


class PuzzleResultRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=32)
    timeframe: str = Field("4h", min_length=1, max_length=16)
    start: int = Field(..., ge=0, le=1000)
    guess: str = Field(..., pattern="^(up|down|flat)$")


@app.post("/api/v1/challenges/puzzle-result")
async def resolve_puzzle_challenge(
    req: PuzzleResultRequest,
    user: dict = Depends(require_active_user),
):
    """Server-authoritative blind puzzle scoring & ELO update."""
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="challenges", user=user)
    check_sliding_window(
        CHALLENGE_RATE_BUCKETS,
        f"puzzle:{user['sub']}",
        30,
        60.0,
        "Too many puzzle submissions; slow down",
    )
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Challenge storage is not configured")

    symbol = req.symbol.strip()
    timeframe = req.timeframe.strip()
    ohlcv = await market_fetch_ohlcv(symbol, timeframe)
    bars = (ohlcv.get("candles") or [])[-300:]
    if len(bars) < 52:
        raise HTTPException(status_code=422, detail=f"Insufficient OHLCV history for {symbol}")

    max_start = max(0, len(bars) - 52)
    start = max(0, min(max_start, req.start))
    cut_price = float(bars[start + 37]["close"])
    end_price = float(bars[start + 49]["close"])
    pct = ((end_price - cut_price) / cut_price) * 100.0 if cut_price > 0 else 0.0
    actual = "up" if pct > 1.2 else ("down" if pct < -1.2 else "flat")
    won = req.guess == actual
    delta = 18 if won else -14

    headers = get_service_role_headers("return=representation")
    async with httpx.AsyncClient(timeout=12.0) as client:
        dup_resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            params={
                "user_id": f"eq.{user['sub']}",
                "mode": "eq.puzzle",
                "symbol": f"eq.{symbol}",
                "timeframe": f"eq.{timeframe}",
                "select": "id,state_json",
                "order": "created_at.desc",
                "limit": "40",
            },
        )
        if dup_resp.status_code == 200:
            existing_puzzles = dup_resp.json() or []
            if any(isinstance(r, dict) and (r.get("state_json") or {}).get("start") == start for r in existing_puzzles):
                raise HTTPException(status_code=409, detail="Puzzle round already submitted")
        updated_score = await _adjust_challenge_score(client, user["sub"], delta, won)
        await client.post(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            json={
                "user_id": user["sub"],
                "mode": "puzzle",
                "symbol": symbol,
                "timeframe": timeframe,
                "status": "completed",
                "initial_balance": 100000,
                "equity": 100000,
                "peak_equity": 100000,
                "max_drawdown_pct": 0,
                "state_json": {
                    "start": start,
                    "guess": req.guess,
                    "actual": actual,
                    "won": won,
                    "pct": round(pct, 2),
                    "delta": delta,
                    "cut_price": cut_price,
                    "end_price": end_price,
                },
                "completed_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    return {
        "ok": True,
        "guess": req.guess,
        "actual": actual,
        "won": won,
        "delta": delta,
        "pct": round(pct, 2),
        "cut_price": cut_price,
        "end_price": end_price,
        "score": updated_score,
    }


def _utc_day_key(ts_ms: Any) -> str:
    try:
        val = float(ts_ms or 0)
        if val > 1e12:
            val = val / 1000.0
        if val <= 0:
            return datetime.now(timezone.utc).strftime("%Y-%m-%d")
        return datetime.fromtimestamp(val, tz=timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _normalize_funded_rules(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Safely normalize optional prop-challenge rules; legacy default when omitted."""
    if not isinstance(raw, dict):
        return {
            "initial_balance": 100000.0,
            "profit_target_pct": 8.0,
            "daily_dd_pct": 0.0,
            "max_dd_pct": 4.0,
            "drawdown_mode": "static",
            "lock_trailing_at_initial": True,
            "min_trading_days": 0,
        }

    def _clamp_float(key: str, default: float, lo: float, hi: float) -> float:
        try:
            v = float(raw.get(key, default))
        except Exception:
            v = default
        if not math.isfinite(v):
            v = default
        return max(lo, min(hi, round(v, 2)))

    def _clamp_int(key: str, default: int, lo: int, hi: int) -> int:
        try:
            v = int(raw.get(key, default))
        except Exception:
            v = default
        return max(lo, min(hi, v))

    mode_raw = str(raw.get("drawdown_mode") or raw.get("dd_mode") or "static").lower()
    dd_mode = "trailing" if mode_raw == "trailing" else "static"
    daily_raw = raw.get("daily_dd_pct")
    daily_dd = _clamp_float("daily_dd_pct", 0.0, 0.0, 25.0) if daily_raw is not None else 0.0

    return {
        "initial_balance": _clamp_float("initial_balance", 100000.0, 10000.0, 500000.0),
        "profit_target_pct": _clamp_float("profit_target_pct", 8.0, 1.0, 50.0),
        "daily_dd_pct": daily_dd,
        "max_dd_pct": _clamp_float("max_dd_pct", 4.0, 2.0, 50.0),
        "drawdown_mode": dd_mode,
        "lock_trailing_at_initial": bool(raw.get("lock_trailing_at_initial", True)),
        "min_trading_days": _clamp_int("min_trading_days", 0, 0, 30),
    }


def _compute_funded_floors(
    rules: Dict[str, Any], peak_equity: float, day_start_baseline: float
) -> Tuple[float, float, float]:
    init_bal = float(rules.get("initial_balance") or 100000.0)
    target_pct = float(rules.get("profit_target_pct") or 8.0)
    daily_pct = float(rules.get("daily_dd_pct") or 0.0)
    max_pct = float(rules.get("max_dd_pct") or 4.0)
    dd_mode = str(rules.get("drawdown_mode") or "static")
    lock_initial = bool(rules.get("lock_trailing_at_initial", True))

    profit_target = round(init_bal * (1.0 + target_pct / 100.0), 2)
    daily_floor = round(day_start_baseline * (1.0 - daily_pct / 100.0), 2) if daily_pct > 0 else 0.0
    if dd_mode == "trailing":
        raw_floor = peak_equity * (1.0 - max_pct / 100.0)
        max_floor = round(min(init_bal, raw_floor) if lock_initial else raw_floor, 2)
    else:
        max_floor = round(init_bal * (1.0 - max_pct / 100.0), 2)
    return profit_target, daily_floor, max_floor


def _sanitize_funded_run(row: Dict[str, Any]) -> Dict[str, Any]:
    state = dict(row.get("state_json") or {})
    series = list(state.get("series") or [])
    idx = max(0, min(len(series) - 1, int(state.get("idx") or 40))) if series else 0
    visible_bars = series[: idx + 1] if series else []
    rules = _normalize_funded_rules(state.get("rules"))
    init_bal = float(row.get("initial_balance") or rules["initial_balance"])
    rules["initial_balance"] = init_bal
    peak_eq = float(row.get("peak_equity") or init_bal)
    day_start = float(state.get("day_start_baseline") or init_bal)
    cur_day = str(state.get("current_utc_day") or _utc_day_key(visible_bars[-1]["time"] if visible_bars else 0))
    trading_days = list(state.get("trading_days_utc") or [])
    profit_target, daily_floor, max_floor = _compute_funded_floors(rules, peak_eq, day_start)
    return {
        "id": row.get("id"),
        "symbol": row.get("symbol"),
        "timeframe": row.get("timeframe"),
        "status": row.get("status"),
        "initial_balance": init_bal,
        "equity": float(row.get("equity") or init_bal),
        "peak_equity": peak_eq,
        "max_drawdown_pct": float(row.get("max_drawdown_pct") or 0.0),
        "idx": idx,
        "bars_total": len(series),
        "cash": float(state.get("cash") or init_bal),
        "pos": state.get("pos"),
        "last_event": state.get("last_event"),
        "visible_bars": visible_bars,
        "trades": list(state.get("trades") or []),
        "equity_history": list(state.get("equity_history") or [init_bal]),
        "rules": rules,
        "current_utc_day": cur_day,
        "day_start_baseline": day_start,
        "daily_loss_floor": daily_floor,
        "max_drawdown_floor": max_floor,
        "profit_target_level": profit_target,
        "trading_days_utc": trading_days,
        "created_at": row.get("created_at"),
        "updated_at": row.get("updated_at"),
    }


class FundedStartRequest(BaseModel):
    symbol: str = Field("BTCUSDT", min_length=1, max_length=32)
    timeframe: str = Field("1h", min_length=1, max_length=16)
    rules: Optional[Dict[str, Any]] = None


class FundedActionRequest(BaseModel):
    run_id: str
    action: str = Field(..., pattern="^(next_bar|buy|sell|close)$")
    risk_pct: float = Field(30.0, ge=5.0, le=95.0)
    stop_loss: Optional[float] = Field(None, gt=0)
    take_profit: Optional[float] = Field(None, gt=0)


@app.get("/api/v1/challenges/funded")
async def get_funded_challenge_state(user: dict = Depends(require_active_user)):
    """Load the user's active or latest server-persisted funded challenge run without lookahead bars."""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Challenge storage is not configured")

    headers = get_service_role_headers("return=representation")
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            params={
                "user_id": f"eq.{user['sub']}",
                "mode": "eq.funded",
                "order": "created_at.desc",
                "limit": "5",
            },
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
        rows = resp.json() or []
    active_row = next((r for r in rows if r.get("status") == "active"), None) or (rows[0] if rows else None)
    return {
        "ok": True,
        "run": _sanitize_funded_run(active_row) if active_row else None,
        "recent_count": len(rows),
    }


@app.post("/api/v1/challenges/funded")
async def start_funded_challenge(
    req: FundedStartRequest = FundedStartRequest(),
    user: dict = Depends(require_active_user),
):
    """Initialize a fresh $100K funded prop evaluation anchored to real market candles."""
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="challenges", user=user)
    check_sliding_window(
        CHALLENGE_RATE_BUCKETS,
        f"funded:{user['sub']}",
        40,
        60.0,
        "Too many challenge requests; slow down",
    )
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Challenge storage is not configured")

    symbol = req.symbol.strip()
    timeframe = req.timeframe.strip()
    ohlcv = await market_fetch_ohlcv(symbol, timeframe)
    series = [
        {
            "time": int(c.get("timestamp") or c.get("time") or 0),
            "open": float(c["open"]),
            "high": float(c["high"]),
            "low": float(c["low"]),
            "close": float(c["close"]),
            "volume": float(c.get("volume") or 0.0),
        }
        for c in (ohlcv.get("candles") or [])[-140:]
    ]
    if len(series) < 60:
        raise HTTPException(status_code=422, detail=f"Insufficient OHLCV bars for {symbol}")

    rules = _normalize_funded_rules(req.rules)
    init_bal = float(rules["initial_balance"])
    start_day = _utc_day_key(series[40].get("time"))

    headers = get_service_role_headers("return=representation")
    async with httpx.AsyncClient(timeout=12.0) as client:
        # Close out any prior unfinished funded challenge runs cleanly
        await client.patch(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            params={
                "user_id": f"eq.{user['sub']}",
                "mode": "eq.funded",
                "status": "eq.active",
            },
            json={
                "status": "completed",
                "completed_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        ins = await client.post(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            json={
                "user_id": user["sub"],
                "mode": "funded",
                "symbol": symbol,
                "timeframe": timeframe,
                "status": "active",
                "initial_balance": init_bal,
                "equity": init_bal,
                "peak_equity": init_bal,
                "max_drawdown_pct": 0,
                "state_json": {
                    "idx": 40,
                    "cash": init_bal,
                    "pos": None,
                    "last_event": None,
                    "rules": rules,
                    "current_utc_day": start_day,
                    "day_start_baseline": init_bal,
                    "trading_days_utc": [],
                    "series": series,
                },
            },
        )
        if ins.status_code not in (200, 201) or not (ins.json() or []):
            raise HTTPException(status_code=502, detail=f"Supabase error ({ins.status_code})")
        row = ins.json()[0]
    return {"ok": True, "run": _sanitize_funded_run(row)}


@app.patch("/api/v1/challenges/funded")
async def step_funded_challenge(
    req: FundedActionRequest,
    user: dict = Depends(require_active_user),
):
    """Execute one trade action or bar advance inside a funded prop challenge."""
    await enforce_platform_access(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, feature_key="challenges", user=user)
    check_sliding_window(
        CHALLENGE_RATE_BUCKETS,
        f"funded:{user['sub']}",
        90,
        60.0,
        "Too many challenge actions; slow down",
    )
    if not is_valid_uuid(req.run_id):
        raise HTTPException(status_code=400, detail="Invalid challenge run identifier")
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Challenge storage is not configured")

    headers = get_service_role_headers("return=representation")
    async with httpx.AsyncClient(timeout=12.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            params={"id": f"eq.{req.run_id}", "select": "*"},
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Supabase error ({resp.status_code})")
        rows = resp.json() or []
        if not rows:
            raise HTTPException(status_code=404, detail="Challenge run not found")
        row = rows[0]
        if str(row.get("user_id") or "") != user["sub"]:
            raise HTTPException(status_code=403, detail="Not authorized for this challenge run")
        if str(row.get("status") or "") != "active":
            return {"ok": True, "run": _sanitize_funded_run(row)}

        state = dict(row.get("state_json") or {})
        series = list(state.get("series") or [])
        if not series:
            raise HTTPException(status_code=422, detail="Challenge bar series missing")
        rules = _normalize_funded_rules(state.get("rules"))
        init_bal = float(row.get("initial_balance") or rules["initial_balance"])
        rules["initial_balance"] = init_bal
        idx = max(0, min(len(series) - 1, int(state.get("idx") or 40)))
        cash = float(state.get("cash") or init_bal)
        pos = dict(state["pos"]) if isinstance(state.get("pos"), dict) else None
        trades = list(state.get("trades") or [])
        eq_hist = list(state.get("equity_history") or [init_bal])
        cur_day = str(state.get("current_utc_day") or _utc_day_key(series[idx].get("time")))
        day_start_baseline = float(state.get("day_start_baseline") or init_bal)
        trading_days_utc = list(state.get("trading_days_utc") or [])
        last_event: Optional[str] = None
        cur_bar = series[idx]
        cur_px = float(cur_bar["close"])
        _, prev_equity, _ = _compute_funded_equity(cash, pos, cur_bar)

        def _record_closed_trade(closed_pos: Dict[str, Any], exit_px: float, pnl_val: float, reason: str) -> None:
            trades.append({
                "side": closed_pos["side"],
                "qty": closed_pos["qty"],
                "entry": round(float(closed_pos["entry"]), 6),
                "exit": round(float(exit_px), 6),
                "pnl": round(float(pnl_val), 2),
                "reason": reason,
                "bar_idx": idx,
            })

        def _mark_trading_day(day_key: str) -> None:
            if day_key and day_key not in trading_days_utc:
                trading_days_utc.append(day_key)
                trading_days_utc.sort()

        if req.action in ("buy", "sell"):
            if pos and pos.get("side") != ("long" if req.action == "buy" else "short"):
                # Close opposite position cleanly before reversing
                pnl = (
                    (cur_px - float(pos["entry"])) * float(pos["qty"])
                    if pos["side"] == "long"
                    else (float(pos["entry"]) - cur_px) * float(pos["qty"])
                )
                cash += pnl
                _record_closed_trade(pos, cur_px, pnl, "reversed")
                pos = None
            if not pos and cur_px > 0 and cash > 0:
                alloc = cash * (req.risk_pct / 100.0)
                pos = {
                    "side": "long" if req.action == "buy" else "short",
                    "qty": round(alloc / cur_px, 6),
                    "entry": cur_px,
                    "sl": req.stop_loss,
                    "tp": req.take_profit,
                }
                _mark_trading_day(cur_day)
                last_event = f"opened_{pos['side']}"
        elif req.action == "close":
            if pos:
                pnl = (
                    (cur_px - float(pos["entry"])) * float(pos["qty"])
                    if pos["side"] == "long"
                    else (float(pos["entry"]) - cur_px) * float(pos["qty"])
                )
                cash += pnl
                _record_closed_trade(pos, cur_px, pnl, "manual")
                pos = None
                _mark_trading_day(cur_day)
                last_event = "closed_manual"
        elif req.action == "next_bar":
            if idx < len(series) - 1:
                idx += 1
                cur_bar = series[idx]
                next_day = _utc_day_key(cur_bar.get("time"))
                if next_day != cur_day:
                    cur_day = next_day
                    day_start_baseline = round(max(cash, prev_equity), 2)
                prev_cash = cash
                cash, _, hit_reason = _compute_funded_equity(cash, pos, cur_bar)
                if hit_reason and pos:
                    exit_px = float(pos.get("tp") or cur_bar["close"]) if hit_reason == "hit_tp" else float(pos.get("sl") or cur_bar["close"])
                    _record_closed_trade(pos, exit_px, cash - prev_cash, hit_reason)
                    pos = None
                    _mark_trading_day(cur_day)
                    last_event = hit_reason
            else:
                last_event = "end_of_series"

        _, equity, _ = _compute_funded_equity(cash, pos, series[idx])
        equity = round(equity, 2)
        cash = round(cash, 2)
        if not eq_hist or req.action in ("next_bar", "close") or last_event:
            eq_hist.append(equity)
            if len(eq_hist) > 120:
                eq_hist = eq_hist[-120:]
        peak_equity = round(max(float(row.get("peak_equity") or init_bal), equity), 2)
        dd_from_peak = ((peak_equity - equity) / peak_equity) * 100.0 if peak_equity > 0 else 0.0
        max_dd = round(max(float(row.get("max_drawdown_pct") or 0.0), dd_from_peak), 2)

        profit_target_level, daily_loss_floor, max_drawdown_floor = _compute_funded_floors(
            rules, peak_equity, day_start_baseline
        )
        daily_dd_pct = float(rules.get("daily_dd_pct") or 0.0)
        min_trading_days = int(rules.get("min_trading_days") or 0)

        next_status = "active"
        if daily_dd_pct > 0 and equity <= daily_loss_floor:
            next_status = "breached"
            pos = None
            last_event = "breached_daily_dd"
        elif equity <= max_drawdown_floor:
            next_status = "breached"
            pos = None
            last_event = "breached_drawdown"
        elif equity >= profit_target_level:
            if len(trading_days_utc) >= min_trading_days:
                next_status = "passed"
                pos = None
                last_event = "passed_target"
            else:
                last_event = "target_reached_waiting_days"
        elif idx >= len(series) - 1 and req.action == "next_bar":
            next_status = "completed"

        patch_data: Dict[str, Any] = {
            "status": next_status,
            "equity": equity,
            "peak_equity": peak_equity,
            "max_drawdown_pct": max_dd,
            "state_json": {
                "idx": idx,
                "cash": cash,
                "pos": pos,
                "last_event": last_event,
                "trades": trades[-100:],
                "equity_history": eq_hist,
                "rules": rules,
                "current_utc_day": cur_day,
                "day_start_baseline": day_start_baseline,
                "trading_days_utc": trading_days_utc,
                "series": series,
            },
        }
        if next_status != "active":
            patch_data["completed_at"] = datetime.now(timezone.utc).isoformat()

        upd = await client.patch(
            f"{SUPABASE_URL}/rest/v1/challenge_runs",
            headers=headers,
            params={"id": f"eq.{req.run_id}"},
            json=patch_data,
        )
        if upd.status_code not in (200, 204):
            raise HTTPException(status_code=502, detail=f"Supabase error ({upd.status_code})")
        updated_row = (upd.json() or [{**row, **patch_data}])[0]
        if next_status == "passed":
            await _adjust_challenge_score(client, user["sub"], 35, True)
        elif next_status == "breached":
            await _adjust_challenge_score(client, user["sub"], -15, False)
    return {"ok": True, "run": _sanitize_funded_run(updated_row)}


# ── Admin Router (imported last to avoid circular import with main helpers) ──
from admin import router as admin_router  # noqa: E402
from ai_chat import router as ai_chat_router  # noqa: E402
from screener_router import (  # noqa: E402
    admin_screener_router as screener_admin_router,
    router as screener_router,
    telegram_router as screener_telegram_router,
)

app.include_router(admin_router)
app.include_router(ai_chat_router)
app.include_router(screener_router)
app.include_router(screener_telegram_router)
app.include_router(screener_admin_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
