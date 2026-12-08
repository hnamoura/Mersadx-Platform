"""MersadX Render FastAPI Backend — AI & Private Script Execution"""

import os
import json
import math
import time
import uuid
from typing import Any, Dict, List, Optional
from datetime import datetime, timezone

import httpx
from fastapi import FastAPI, HTTPException, Depends, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from dotenv import load_dotenv

from market import router as market_router
from script_runner import execute_mersadscript

load_dotenv()

app = FastAPI(title="MersadX API", version="0.1.0")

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
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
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
        "split_panes": 4,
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


def verify_supabase_jwt(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    """Verify a Supabase Bearer JWT.

    Prefers Supabase's rotating ECC (P-256 / ES256) signing keys via the JWKS
    endpoint, and falls back to the legacy shared ``SUPABASE_JWT_SECRET`` (HS256).
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")

    token = authorization[7:]

    if _jwt is None:
        raise HTTPException(status_code=500, detail="PyJWT not installed")

    # 1) ES256 via Supabase JWKS (current default signing algorithm).
    client = _get_jwks_client()
    if client is not None:
        try:
            signing_key = client.get_signing_key_from_jwt(token)
            return _jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                options={"verify_aud": False},
            )
        except Exception:
            pass

    # 2) HS256 fallback using the legacy JWT secret.
    if SUPABASE_JWT_SECRET:
        try:
            return _jwt.decode(
                token,
                SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
        except Exception:
            pass

    raise HTTPException(status_code=401, detail="Invalid token")


# ── Health Endpoints (Public) ───────────────────────────────────────────────

@app.api_route("/health", methods=["GET", "HEAD"])
async def health():
    return {"status": "ok", "service": "mersadx-api"}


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
    other_candles: Dict[str, List[CandlePoint]] = {}


class ExecutePrivateResponse(BaseModel):
    series: List[Dict[str, Any]]
    markers: List[Dict[str, Any]]
    alerts: List[Dict[str, Any]]
    strategy: Optional[Dict[str, Any]] = None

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
    used = reset_daily_quota_if_needed(profile) if profile else 0
    return max(0, daily_limit - used)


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


async def fetch_profile(user_id: str, access_token: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Fetch user profile from Supabase to check plan tier and quota."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}&select=*",
                headers=get_supabase_headers(access_token),
            )
            if resp.status_code == 200:
                data = resp.json()
                return data[0] if data else None
    except Exception:
        pass
    return None


async def increment_ai_quota(
    user_id: str,
    access_token: Optional[str] = None,
    profile: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Increment ai_daily_used (with daily reset support) and return updated profile."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY or not access_token:
        return None
    now_iso = datetime.now(timezone.utc).isoformat()
    current_used = reset_daily_quota_if_needed(profile) if profile else 0
    payload: Dict[str, Any] = {
        "ai_daily_used": current_used + 1,
        "updated_at": now_iso,
    }
    if not profile or _needs_daily_reset(profile) or not profile.get("ai_quota_reset_at"):
        payload["ai_quota_reset_at"] = now_iso
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.patch(
                f"{SUPABASE_URL}/rest/v1/profiles?id=eq.{user_id}",
                headers=get_supabase_headers(access_token),
                json=payload,
            )
            if resp.status_code in (200, 204):
                return await fetch_profile(user_id, access_token)
    except Exception:
        pass
    return None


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
            f"{SUPABASE_URL}/rest/v1/scripts?id=eq.{script_id}&select=id,owner_id,title,language,source_code,is_public,is_private_runtime",
            headers=headers,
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
    user_id = token.get("sub", "anonymous")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    # Fetch profile for plan tier and quota
    profile = await fetch_profile(user_id, access_token)
    plan_tier = (profile or {}).get("plan_tier", "free")

    quota_remaining = get_quota_remaining(user_id, plan_tier, access_token, profile)

    if quota_remaining <= 0:
        raise HTTPException(status_code=429, detail="Daily AI quota exceeded")

    provider = get_llm_provider()

    # Build candle summary for the LLM
    candles = req.candles
    if not candles:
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

        # Increment AI quota usage and store analysis history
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
            quota_remaining=max(0, quota_remaining - 1),
            bias=parsed.get("bias", bias),
            zones=zones,
            summary_ar=summary_ar,
            summary_en=summary_en,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/ai/generate-script", response_model=GenerateScriptResponse)
async def generate_script(
    req: GenerateScriptRequest,
    authorization: Optional[str] = Header(None),
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    user_id = token.get("sub", "anonymous")
    access_token = authorization[7:] if authorization and authorization.startswith("Bearer ") else None

    # Fetch profile for plan tier and quota
    profile = await fetch_profile(user_id, access_token)
    plan_tier = (profile or {}).get("plan_tier", "free")

    quota_remaining = get_quota_remaining(user_id, plan_tier, access_token, profile)

    if quota_remaining <= 0:
        raise HTTPException(status_code=429, detail="Daily AI quota exceeded")

    provider = get_llm_provider()

    if req.target_language == "mersadscript":
        system_prompt = f"""You are an expert MersadScript (Via 0.5 compatible bilingual) developer. Generate a MersadScript DSL indicator or strategy based on the user's prompt.

Grammar:
- indicator "<title>" [overlay | pane] OR strategy "<title>" [overlay | pane]
- input <var> = <default> "<label>" [<min>..<max>]
- let <var> = <expression> (also supports x = expr or x := expr reassignment, ternary cond ? a : b, and series[1] history offset)
- fn <name>(p1, p2) ... return <expr> end
- draw <expr> name "<label>" [color <hex|named>] [width <1..4>] [style <solid|dashed|histogram>]
- mark <above|below> "<symbol>" [color <hex|named>]
- alert "<template with {{close}}, {{high}}, {{low}}>"
- buy | sell | close_pos (when writing strategies)
- if <condition> then ... [elif <condition> then ...] [else ...] end
- while <condition> do ... [break | continue] ... end OR for i = 1 to 10 do ... end
- Built-ins: close, open, high, low, volume, hl2, hlc3, ohlc4, sma, ema, wma, hma, rsi, atr, stdev, highest, lowest, change, roc, crossup, crossdown, other("BTCUSDT", "close"), symbol(), symbol_has("BTC"), moon_phase(), abs, min, max, sqrt, nz, na, and, or, not
- Arabic keywords also supported: مؤشر، استراتيجية، مدخل، متغير، ارسم، دالة، ارجع، شراء، بيع، اغلاق، اذا، ثم، والا، طالما، نهاية، و، او، ليس.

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

        # Increment AI quota usage
        await increment_ai_quota(user_id, access_token, profile)

        return GenerateScriptResponse(
            title=parsed.get("title", "Generated Script"),
            language=req.target_language,
            is_overlay=parsed.get("is_overlay", True),
            source_code=parsed.get("source_code", ""),
            explanation=parsed.get("explanation", ""),
            quota_remaining=max(0, quota_remaining - 1),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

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
        if not req.candles:
            return ExecutePrivateResponse(series=[], markers=[], alerts=[])
        raise HTTPException(
            status_code=503, detail="Supabase is not configured for private scripts"
        )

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
    try:
        out = execute_mersadscript(
            script["source_code"],
            candle_dicts,
            req.inputs,
            timeout_ms=2000,
            symbol=req.symbol or "BTCUSDT",
            other_candles=other_dicts or None,
        )
    except TimeoutError as exc:
        raise HTTPException(status_code=408, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return ExecutePrivateResponse(
        series=out["series"],
        markers=out["markers"],
        alerts=out["alerts"],
        strategy=out.get("strategy"),
    )


class WebhookAlertRequest(BaseModel):
    webhook_url: str
    symbol: str
    price: float
    message: str
    alert_id: Optional[str] = None


@app.post("/api/v1/alerts/dispatch-webhook")
async def dispatch_alert_webhook(
    req: WebhookAlertRequest,
    token: Dict[str, Any] = Depends(verify_supabase_jwt),
):
    """Dispatch a public HTTPS alert webhook with SSRF host validation."""
    import ipaddress
    import socket
    from urllib.parse import urlparse

    url = req.webhook_url.strip()
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Webhook URL must use valid HTTPS")

    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        raise HTTPException(status_code=400, detail="Private/loopback webhook hosts are forbidden")

    try:
        resolved = socket.getaddrinfo(host, None)
        for entry in resolved:
            ip = ipaddress.ip_address(entry[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise HTTPException(status_code=400, detail="Resolved private IP forbidden")
    except HTTPException:
        raise
    except socket.gaierror:
        raise HTTPException(status_code=400, detail="Unresolvable webhook hostname")

    payload = {
        "source": "mersadx",
        "user_id": token.get("sub"),
        "alert_id": req.alert_id,
        "symbol": req.symbol,
        "price": req.price,
        "message": req.message,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(url, json=payload)
        return {"ok": resp.status_code < 400, "status": resp.status_code}
    except Exception as exc:
        return {"ok": False, "status": 0, "error": str(exc)}

# ── Admin Router (imported last to avoid circular import with main helpers) ──
from admin import router as admin_router  # noqa: E402

app.include_router(admin_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
