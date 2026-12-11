"""MersadX Render FastAPI Backend — AI & Private Script Execution"""

import os
import re
import json
import math
import time
import uuid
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
from fastapi import FastAPI, HTTPException, Depends, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from dotenv import load_dotenv

from market import router as market_router
from migrator import run_startup_migrations
from script_runner import execute_mersadscript
from alerts_worker import run_due_alerts_cycle

logger = logging.getLogger("mersadx.api")
if not logger.handlers:
    _handler = logging.StreamHandler()
    logger.addHandler(_handler)
logger.setLevel(logging.INFO)

load_dotenv()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not os.getenv("PYTEST_CURRENT_TEST"):
        await run_startup_migrations()
    yield


app = FastAPI(title="MersadX API", version="0.1.0", lifespan=lifespan)

_BOOT_MONO = time.monotonic()
_MAX_METRIC_ROUTES = 200
_METRICS: Dict[str, Any] = {
    "requests_total": 0,
    "errors_5xx": 0,
    "last_latency_ms": 0.0,
    "routes": defaultdict(int),
}
_FALLBACK_QUOTA_USED: Dict[Tuple[str, str], int] = {}
_WEBHOOK_RATE_BUCKETS: Dict[str, deque] = defaultdict(deque)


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
        if status_code >= 500:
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

# ── Environment ─────────────────────────────────────────────────────────────
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
SUPABASE_JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET", "")
# Server-side only: bypasses RLS for admin data access. Never exposed to clients.
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")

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

# ── LLM Provider Interface ──────────────────────────────────────────────────

class LLMProvider:
    """Abstract LLM provider interface."""

    async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
        raise NotImplementedError


class GroqProvider(LLMProvider):
    """Groq API provider for LLM inference."""

    def __init__(self, api_key: str, model: str = "llama-3.3-70b-versatile"):
        self.api_key = api_key
        self.model = model
        self.base_url = "https://api.groq.com/openai/v1"

    async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
        if not self.api_key:
            raise HTTPException(status_code=500, detail="GROQ_API_KEY not configured")

        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{self.base_url}/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                    "max_tokens": 2000,
                },
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Groq API error: {resp.text}")
            data = resp.json()
            return data["choices"][0]["message"]["content"]


llm_provider: Optional[LLMProvider] = None

def get_llm_provider() -> LLMProvider:
    global llm_provider
    if llm_provider is None:
        if not GROQ_API_KEY:
            raise HTTPException(status_code=500, detail="GROQ_API_KEY not configured")
        llm_provider = GroqProvider(GROQ_API_KEY, GROQ_MODEL)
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
    """Ensure verified JWT belongs to an authenticated user, rejecting anon/service keys."""
    sub = str(payload.get("sub") or "").strip()
    role = payload.get("role")
    if not sub:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    if role is not None and role != "authenticated":
        raise HTTPException(status_code=401, detail="Invalid token role")
    aud = payload.get("aud")
    if aud is not None:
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
        except Exception:
            pass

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
        except Exception:
            pass

    raise HTTPException(status_code=401, detail="Invalid token")


# ── Health Endpoints (Public) ───────────────────────────────────────────────

@app.api_route("/health", methods=["GET", "HEAD"])
async def health():
    return {"status": "ok", "service": "mersadx-api"}


@app.get("/health-metrics")
async def health_metrics():
    """Structured runtime telemetry summary for uptime & latency monitoring."""
    return {
        "status": "ok",
        "uptime_sec": round(time.monotonic() - _BOOT_MONO, 1),
        "requests_total": _METRICS["requests_total"],
        "errors_5xx": _METRICS["errors_5xx"],
        "last_latency_ms": _METRICS["last_latency_ms"],
        "top_routes": dict(sorted(_METRICS["routes"].items(), key=lambda kv: -kv[1])[:12]),
    }


@app.get("/health-db")
async def health_db():
    """Runs a lightweight Supabase query to keep the free tier active."""
    if not SUPABASE_URL:
        return {"status": "ok", "db": "not_configured"}
    api_key = SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY
    if not api_key:
        return {"status": "ok", "db": "not_configured"}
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
                return {"status": "ok", "db": "connected"}
            raise HTTPException(
                status_code=503,
                detail=f"Database health check failed ({resp.status_code})",
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unreachable: {exc}")

# ── Pydantic Schemas ────────────────────────────────────────────────────────

class CandlePoint(BaseModel):
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: float


class ChartAnalyzeRequest(BaseModel):
    symbol: str
    timeframe: str
    school: str = Field(default="general", pattern="^(smc|ict|sr|fibonacci|general)$")
    locale: str = Field(default="en", pattern="^(ar|en)$")
    candles: List[CandlePoint]


class Zone(BaseModel):
    type: str  # OB | FVG | OTE | SR
    label: str
    price_high: float
    price_low: float
    time_start: int
    time_end: int
    color: str


class ChartAnalyzeResponse(BaseModel):
    analysis_id: str
    quota_remaining: int
    bias: str
    zones: List[Zone]
    summary_ar: str
    summary_en: str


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
        if plan_tier == "premium":
            return UNLIMITED_QUOTA, True, None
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
) -> None:
    """Persist AI chart analysis to Supabase ai_analyses under caller RLS."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY or not access_token:
        return
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            await client.post(
                f"{SUPABASE_URL}/rest/v1/ai_analyses",
                headers=get_supabase_headers(access_token),
                json={
                    "id": analysis_id,
                    "user_id": user_id,
                    "symbol": req.symbol,
                    "timeframe": req.timeframe,
                    "school": req.school,
                    "zones_json": [z.model_dump() for z in zones],
                    "summary_ar": summary_ar,
                    "summary_en": summary_en,
                },
            )
    except Exception:
        pass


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
                "select": "id,owner_id,title,language,source_code,is_public,is_private_runtime",
            },
        )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=502, detail=f"Supabase error ({resp.status_code})"
            )
        rows = resp.json()
        return rows[0] if rows else None


# ── AI Endpoints ────────────────────────────────────────────────────────────

@app.post("/api/v1/ai/chart-analyze", response_model=ChartAnalyzeResponse)
async def chart_analyze(
    req: ChartAnalyzeRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    # Build candle summary for the LLM
    candles = req.candles
    if not candles:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise HTTPException(status_code=400, detail="No candles provided")

    closes = [c.close for c in candles]
    highs = [c.high for c in candles]
    lows = [c.low for c in candles]

    price_change = ((closes[-1] - closes[0]) / closes[0]) * 100
    bias = "bullish" if price_change > 0 else "bearish" if price_change < 0 else "neutral"

    # Sample up to 40 uniformly spaced candles so Groq/Gemini receives full-window structure + timestamps
    step = max(1, len(candles) // 40)
    sampled = [
        [c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6)]
        for c in candles[::step]
    ]
    if candles[-1].timestamp != sampled[-1][0]:
        c = candles[-1]
        sampled.append([c.timestamp, round(c.open, 6), round(c.high, 6), round(c.low, 6), round(c.close, 6)])

    swing_high_candle = max(candles, key=lambda c: c.high)
    swing_low_candle = min(candles, key=lambda c: c.low)

    system_prompt = f"""You are an expert technical analyst specializing in {req.school.upper()} analysis.
Return ONLY valid JSON with keys: bias, zones (array of {{type, label, price_high, price_low, time_start, time_end, color}}), summary_ar, summary_en.
Zone types: OB (Order Block), FVG (Fair Value Gap), OTE (Optimal Trade Entry), SR (Support/Resistance).
Use UNIX ms timestamps within [{candles[0].timestamp}, {candles[-1].timestamp}] for time_start and time_end.
Colors: #22c55e (bullish/green), #ef4444 (bearish/red), #f59e0b (neutral)."""

    user_prompt = f"""Analyze {req.symbol} on {req.timeframe} timeframe using {req.school.upper()} methodology.
Locale: {req.locale}. Total bars analyzed: {len(candles)}.
Window range ms: {candles[0].timestamp} to {candles[-1].timestamp}.
Swing High: {swing_high_candle.high} @ {swing_high_candle.timestamp}, Swing Low: {swing_low_candle.low} @ {swing_low_candle.timestamp}.
Price change over window: {price_change:.2f}%.
Sampled OHLC [ts, o, h, l, c]: {sampled}
Provide structured zones aligned to the real timestamps and a summary in {req.locale}."""

    try:
        provider = get_llm_provider()
        llm_response = await provider.generate(system_prompt, user_prompt)
        # Parse LLM JSON response
        try:
            parsed = json.loads(llm_response)
        except json.JSONDecodeError:
            # Fallback: extract JSON from text
            start = llm_response.find("{")
            end = llm_response.rfind("}") + 1
            if start >= 0 and end > start:
                parsed = json.loads(llm_response[start:end])
            else:
                raise HTTPException(status_code=502, detail="Invalid LLM response")

        zones = [
            Zone(
                type=z.get("type", "SR"),
                label=z.get("label", "Zone"),
                price_high=z.get("price_high", closes[-1]),
                price_low=z.get("price_low", closes[-1]),
                time_start=z.get("time_start", candles[0].timestamp),
                time_end=z.get("time_end", candles[-1].timestamp),
                color=z.get("color", "#f59e0b"),
            )
            for z in parsed.get("zones", [])
        ]

        analysis_id = str(uuid.uuid4())
        summary_ar = parsed.get("summary_ar", "تحليل فني")
        summary_en = parsed.get("summary_en", "Technical analysis")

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
        )

        return ChartAnalyzeResponse(
            analysis_id=analysis_id,
            quota_remaining=next_remaining,
            bias=parsed.get("bias", bias),
            zones=zones,
            summary_ar=summary_ar,
            summary_en=summary_en,
        )
    except HTTPException:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as e:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/ai/generate-script", response_model=GenerateScriptResponse)
async def generate_script(
    req: GenerateScriptRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    user_id = token.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token subject")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    next_remaining, used_atomic_rpc, profile = await reserve_ai_quota(user_id, access_token)

    if req.target_language == "mersadscript":
        system_prompt = f"""You are an expert MersadScript (bilingual English/Arabic) developer. Generate a MersadScript indicator, expert strategy, or drawing tool based on the user's prompt.

Grammar:
- Comments: # comment (or // and /* ... */); hex colors #rrggbb / #rrggbbaa supported as unquoted literals
- Header: indicator "<title>" [overlay | pane], expert "<title>" [overlay | pane], strategy "<title>" overlay, OR tool "<title>" overlay
- Metadata & Backtest Options: info credit "<author>", option capital 10000, option fee 0.05, option size 50, option shorts true
- Rich Inputs: input len = 14 "Period" (2..200), input a = point "Anchor", let col = input color "Color" = sky, let mode = input ("EMA","SMA") = "EMA", input bool/symbol/time
- Variables & State: let x = expr, tuple let (m, sig, hist) = macd(close, 12, 26, 9), persistent keep x = 0 and x := x + 1, ternary cond ? a : b, series[1] history offset
- Functions: fn name(p1, p2) = expr  OR  fn name(p1, p2) ... return expr end
- Plots & Levels: draw expr name "<label>" [as line|columns|dots|area|steps] [color <hex|named|cond>] [width <1..4>] [style solid|dashed|histogram]; level 50 name "Mid" color gray dashed
- Signals, Paint & Drawings: mark <above|below> "<symbol>" [color <col>]; paint <col>; alert "<template with {{close}}>"; new_line, new_box, new_label, vline, hline, new_circle
- Corner HUD Panels (0-indexed up to 8 panels, 9 anchors): let p = new_panel("top_right", "small"); cell_in(p, 0, 0, "Label", gray); cell_in(p, 0, 1, val, mint)
- Orders (expert / strategy only, next-bar-open fill): buy [size%] | sell [size%] | exit | close_pos | stop price | target price
- Control Flow: if ... then ... [elif ... then ...] [else ...] end; repeat N ... end; while cond ... [break | continue] ... end; for i = 1 to 10 [step s] ... end
- Built-ins: open, high, low, close, volume, time, bar, last, hl2/median, hlc3/typical, ohlc4, sma, avg, ema, smooth, wma, hma/hull, rsi, atr, true_range, macd, bands, stoch, adx, cci, mfi, obv, willr, momentum, stdev, highest, lowest, sum, change, roc, pct, crossup, crossdown, rising, falling, bars_since, htf("close", 240, 1), other("GOLD", "close", 0), symbol(), symbol_has("BTC"), timeframe(), bar_minutes(), bar_time, time_bar, bar_date, high_between, low_between, planet("mercury"), retrograde("venus"), moon_phase(), next_moon(), list/push/pop/get/len, fade(col, 0.2), to_text, abs, min, max, sqrt, round, clamp, nz/either, na (use na(x), never x == none)
- Calm Palette: blue, white, ink, gray, sky, gold, sand, rose, mint, violet (Arabic keywords/functions also supported cleanly).

Return ONLY valid JSON with keys: title, language, is_overlay, source_code, explanation.
Locale: {req.locale}"""
    else:
        system_prompt = f"""You are an expert Pine Script / JavaScript developer. Generate a Pro JS (QuickJS-WASM) indicator or strategy.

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
        try:
            parsed = json.loads(llm_response)
        except json.JSONDecodeError:
            start = llm_response.find("{")
            end = llm_response.rfind("}") + 1
            if start >= 0 and end > start:
                parsed = json.loads(llm_response[start:end])
            else:
                raise HTTPException(status_code=502, detail="Invalid LLM response")

        if not used_atomic_rpc:
            await increment_ai_quota(user_id, access_token, profile)

        return GenerateScriptResponse(
            title=parsed.get("title", "Generated Script"),
            language=req.target_language,
            is_overlay=parsed.get("is_overlay", True),
            source_code=parsed.get("source_code", ""),
            explanation=parsed.get("explanation", ""),
            quota_remaining=next_remaining,
        )
    except HTTPException:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise
    except Exception as e:
        await _refund_reserved_quota(user_id, used_atomic_rpc)
        raise HTTPException(status_code=500, detail=str(e))

async def _fetch_missing_other_candles(
    source_code: str, existing: Dict[str, List[Dict[str, Any]]], timeframe: str
) -> Dict[str, List[Dict[str, Any]]]:
    """Fetch cross-symbol bars server-side across all keyless crypto, index, & Yahoo feeds."""
    from market import fetch_ohlcv as market_fetch_ohlcv
    from script_runner import _normalize_other_sym

    refs = set(
        s.strip().upper()
        for s in re.findall(r"""(?:other|رمز_آخر)\(\s*["']([^"']+)["']""", source_code or "")
        if s.strip()
    )
    missing = [s for s in refs if s not in existing and _normalize_other_sym(s) not in existing][:4]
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
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    """Execute a private/store script server-side with 2000ms timeout."""
    user_id = token.get("sub", "")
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

    script = await fetch_script_record(req.script_id, access_token)
    if not script:
        raise HTTPException(status_code=404, detail="Script not found")

    if script.get("owner_id") != user_id and not script.get("is_public"):
        raise HTTPException(status_code=403, detail="Not authorized to run this script")

    if script.get("language") != "mersadscript":
        raise HTTPException(
            status_code=400,
            detail="Server-side execution supports MersadScript indicators",
        )

    candle_dicts = [c.model_dump() for c in req.candles]
    other_dicts = {
        k.upper(): [c.model_dump() for c in v]
        for k, v in (req.other_candles or {}).items()
    }
    other_dicts = await _fetch_missing_other_candles(
        script.get("source_code", ""), other_dicts, req.timeframe
    )
    try:
        out = await asyncio.to_thread(
            execute_mersadscript,
            script["source_code"],
            candle_dicts,
            req.inputs,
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
    )


class WebhookAlertRequest(BaseModel):
    webhook_url: str
    symbol: str
    price: float
    message: str
    alert_id: Optional[str] = None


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
    now = time.monotonic()
    for k in list(_WEBHOOK_RATE_BUCKETS.keys()):
        b = _WEBHOOK_RATE_BUCKETS[k]
        while b and (now - b[0]) > window_sec:
            b.popleft()
        if not b and k != user_key:
            _WEBHOOK_RATE_BUCKETS.pop(k, None)
    if user_key not in _WEBHOOK_RATE_BUCKETS and len(_WEBHOOK_RATE_BUCKETS) >= 5000:
        _WEBHOOK_RATE_BUCKETS.pop(next(iter(_WEBHOOK_RATE_BUCKETS)), None)
    bucket = _WEBHOOK_RATE_BUCKETS[user_key]
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail="Too many webhook dispatches; please slow down")
    bucket.append(now)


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
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/alerts",
                headers=headers,
                params={"id": f"eq.{alert_uuid}", "select": "id,user_id"},
            )
    except Exception:
        return
    if resp.status_code != 200:
        return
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
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    """Dispatch a public HTTPS alert webhook with async SNI-safe SSRF IP pinning."""
    user_id = str(token.get("sub") or "")
    _check_webhook_rate_limit(user_id or "anon")
    access_token = (
        authorization[7:]
        if authorization and authorization.startswith("Bearer ")
        else None
    )
    if req.alert_id:
        await _verify_alert_ownership(req.alert_id, user_id, access_token)
    payload = {
        "source": "mersadx",
        "user_id": user_id,
        "alert_id": req.alert_id,
        "symbol": req.symbol,
        "price": req.price,
        "message": req.message,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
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

    async def _safe_dispatch_hook(url: str, body: Dict[str, Any]) -> Dict[str, Any]:
        try:
            return await _send_ssrf_safe_webhook(url, body)
        except HTTPException as exc:
            return {"ok": False, "status": exc.status_code, "error": str(exc.detail)}

    return await run_due_alerts_cycle(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, _safe_dispatch_hook)


# ── Support Tickets (Rate-Limited Guest + Authenticated Submission) ─────────
_SUPPORT_RATE_BUCKETS: Dict[str, deque] = defaultdict(deque)
VALID_TICKET_CATEGORIES = ("support", "bug", "feature", "plan_upgrade")


def _check_support_rate_limit(client_key: str, limit: int = 5, window_sec: float = 300.0) -> None:
    now = time.monotonic()
    for k in list(_SUPPORT_RATE_BUCKETS.keys()):
        b = _SUPPORT_RATE_BUCKETS[k]
        while b and (now - b[0]) > window_sec:
            b.popleft()
        if not b and k != client_key:
            _SUPPORT_RATE_BUCKETS.pop(k, None)
    if client_key not in _SUPPORT_RATE_BUCKETS and len(_SUPPORT_RATE_BUCKETS) >= 5000:
        _SUPPORT_RATE_BUCKETS.pop(next(iter(_SUPPORT_RATE_BUCKETS)), None)
    bucket = _SUPPORT_RATE_BUCKETS[client_key]
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail="Too many support requests; please try later")
    bucket.append(now)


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

# ── Admin Router (imported last to avoid circular import with main helpers) ──
from admin import router as admin_router  # noqa: E402

app.include_router(admin_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
