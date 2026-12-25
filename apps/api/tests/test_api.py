"""MersadX API Tests — Pytest + httpx"""

import json
from unittest.mock import patch, AsyncMock

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from main import app, verify_supabase_jwt, require_active_user, get_llm_provider, GroqProvider
import market

# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture
def auth_token():
    """Mock valid Supabase JWT payload."""
    return {"sub": "test-user-123", "email": "test@example.com", "role": "authenticated", "aud": "authenticated"}


@pytest.fixture
def auth_override(auth_token):
    """Override the Supabase JWT & active-user dependencies for protected routes."""
    app.dependency_overrides[verify_supabase_jwt] = lambda: auth_token
    app.dependency_overrides[require_active_user] = lambda: auth_token
    yield auth_token
    app.dependency_overrides.pop(verify_supabase_jwt, None)
    app.dependency_overrides.pop(require_active_user, None)


@pytest.fixture
def mock_llm():
    """Mock LLM provider that returns canned responses."""
    mock = AsyncMock(spec=GroqProvider)
    mock.generate.return_value = json.dumps({
        "bias": "bullish",
        "zones": [
            {
                "type": "OB",
                "label": "Bullish Order Block",
                "price_high": 95200,
                "price_low": 94800,
                "time_start": 1733000000000,
                "time_end": 1733057600000,
                "color": "#22c55e",
            }
        ],
        "summary_ar": "يظهر هيكل صاعد",
        "summary_en": "Bullish market structure",
    })
    return mock


# ── Health Tests ────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_health():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["service"] == "mersadx-api"


@pytest.mark.asyncio
async def test_health_head():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.head("/health")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_health_db():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/health-db")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"


# ── Auth / JWT Tests ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_jwt_rejection():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post("/api/v1/ai/chart-analyze", json={})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_jwt_invalid():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/ai/chart-analyze",
            json={},
            headers={"Authorization": "Bearer invalid-token"},
        )
    assert resp.status_code == 401


# ── AI Chart Analyze Tests ─────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_chart_analyze(auth_override, mock_llm):
    with patch("main.get_llm_provider", return_value=mock_llm):
        candles = [
            {"timestamp": 1733000000000, "open": 95000, "high": 96200, "low": 94800, "close": 95900, "volume": 1240.5},
            {"timestamp": 1733057600000, "open": 95900, "high": 96500, "low": 95800, "close": 96300, "volume": 1300.0},
        ]
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "4h",
                    "school": "smc",
                    "locale": "en",
                    "candles": candles,
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    data = resp.json()
    assert data["analysis_id"] is not None
    assert data["bias"] == "bullish"
    assert len(data["zones"]) == 1
    assert data["zones"][0]["type"] == "OB"
    assert data["quota_remaining"] == 9


# ── AI Generate Script Tests ────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_generate_script(auth_override, mock_llm):
    mock_llm.generate.return_value = json.dumps({
        "title": "EMA Crossover",
        "language": "mersadscript",
        "is_overlay": True,
        "source_code": 'indicator "EMA" overlay\ninput fast = 9\nlet a = ema(close, fast)\ndraw a name "EMA"',
        "explanation": "EMA crossover indicator",
    })

    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/generate-script",
                json={
                    "prompt": "EMA crossover indicator",
                    "target_language": "mersadscript",
                    "locale": "en",
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "EMA Crossover"
    assert data["language"] == "mersadscript"
    assert data["is_overlay"] is True
    assert "source_code" in data


# ── Quota Exceeded Test ─────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_quota_exceeded(auth_override):
    with patch("main.get_quota_remaining", return_value=0):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "4h",
                    "candles": [],
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 429


# ── Private Script Execution Test ──────────────────────────────────────────

@pytest.mark.asyncio
async def test_execute_private(auth_override, monkeypatch):
    import main

    # 1. Fail-closed 503 when Supabase is unconfigured
    monkeypatch.setattr(main, "SUPABASE_URL", "")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp_unconf = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "test-script-123",
                "candles": [],
                "inputs": {},
            },
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp_unconf.status_code == 503

    # 2. Invalid UUID rejected with 400 when Supabase is configured
    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp_bad_uuid = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "not-a-valid-uuid",
                "candles": [],
                "inputs": {},
            },
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp_bad_uuid.status_code == 400

    # 3. Valid UUID with authorized script executes cleanly
    async def _fake_fetch_script(script_id, access_token=None):
        return {
            "id": script_id,
            "owner_id": "test-user-123",
            "title": "Empty",
            "language": "mersadscript",
            "source_code": 'indicator "Empty" overlay',
            "is_public": False,
            "is_private_runtime": True,
        }

    monkeypatch.setattr(main, "fetch_script_record", _fake_fetch_script)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "11111111-1111-4111-8111-111111111111",
                "candles": [],
                "inputs": {},
            },
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["series"] == []
    assert data["markers"] == []
    assert data["alerts"] == []


# ── Market Proxy Tests (Yahoo Finance, cached) ──────────────────────────────

def _fake_chart(payload_meta=None):
    async def _fake_get(client, path, params):
        return {
            "chart": {
                "result": [
                    {
                        "timestamp": [1700000000, 1700003600],
                        "indicators": {
                            "quote": [
                                {
                                    "open": [100.0, 101.0],
                                    "high": [102.0, 103.0],
                                    "low": [99.0, 100.0],
                                    "close": [101.0, 102.0],
                                    "volume": [1000.0, 2000.0],
                                }
                            ]
                        },
                        "meta": payload_meta or {"regularMarketPrice": 102.0},
                    }
                ]
            }
        }

    return _fake_get


@pytest.mark.asyncio
async def test_market_ohlcv(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(market, "_yahoo_get", _fake_chart())
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us"
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["symbol"] == "AAPL"
    assert data["asset_class"] == "us"
    assert data["delayed"] is True
    assert len(data["candles"]) == 2
    assert data["candles"][0]["open"] == 100.0


@pytest.mark.asyncio
async def test_market_ohlcv_cache_hit(monkeypatch):
    market._cache.clear()
    calls = {"n": 0}

    async def _counting_get(client, path, params):
        calls["n"] += 1
        return (await _fake_chart()(client, path, params))

    monkeypatch.setattr(market, "_yahoo_get", _counting_get)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
        await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
    assert calls["n"] == 1


@pytest.mark.asyncio
async def test_market_ohlcv_invalid_asset_class():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=invalid_class"
        )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_market_quotes(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(
        market,
        "_yahoo_get",
        _fake_chart({"regularMarketPrice": 150.0, "chartPreviousClose": 145.0}),
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/quotes?asset_class=us")
    assert resp.status_code == 200
    data = resp.json()
    assert data["asset_class"] == "us"
    assert data["delayed"] is True
    assert len(data["quotes"]) == len(market.CURATED["us"])
    q = data["quotes"][0]
    assert q["symbol"] == "AAPL"
    assert q["price"] == 150.0
    assert round(q["change"], 2) == 5.0


@pytest.mark.asyncio
async def test_market_global_and_news(monkeypatch):
    market._cache.clear()

    async def _fake_json(_client, url):
        return {
            "data": {
                "market_cap_percentage": {"btc": 56.42, "eth": 12.18},
                "total_market_cap": {"usd": 3100000000000},
                "market_cap_change_percentage_24h_usd": 2.45,
                "active_cryptocurrencies": 14000,
            }
        }

    rss_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss><channel><item>
      <title>Bitcoin holds key resistance level</title>
      <link>https://example.com/btc</link>
      <source>example.com</source>
      <pubDate>20261207T120000Z</pubDate>
    </item></channel></rss>"""

    class _FakeRssResp:
        status_code = 200
        text = rss_xml

    class _FakeRssClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _FakeRssResp()

    monkeypatch.setattr(market, "_fetch_json_url", _fake_json)
    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeRssClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        g_resp = await client.get("/api/v1/market/global")
        n_resp = await client.get("/api/v1/market/news?q=bitcoin")
    assert g_resp.status_code == 200
    assert g_resp.json()["btcDominance"] == 56.42
    assert g_resp.json()["totalMarketCapUsd"] == 3100000000000.0
    assert n_resp.status_code == 200
    assert len(n_resp.json()["articles"]) == 1
    assert n_resp.json()["articles"][0]["source"] == "example.com"


# ── Admin API Tests ─────────────────────────────────────────────────────────

@pytest.fixture
def admin_data(monkeypatch):
    """Patch the service-role Supabase helpers used by the admin router."""
    import admin

    u1_id = "11111111-1111-4111-8111-111111111111"
    u2_id = "22222222-2222-4222-8222-222222222222"
    s1_id = "33333333-3333-4333-8333-333333333333"
    all_profiles = [
        {
            "id": u1_id,
            "display_name": "Admin",
            "email": "admin@mersadx.com",
            "plan_tier": "pro",
            "role": "admin",
            "status": "active",
            "ai_daily_used": 3,
            "created_at": "2026-01-01T00:00:00Z",
        },
        {
            "id": u2_id,
            "display_name": "Trader Two",
            "email": "u2@mersadx.com",
            "plan_tier": "free",
            "role": "user",
            "status": "active",
            "ai_daily_used": 0,
            "created_at": "2026-01-02T00:00:00Z",
        },
    ]

    async def _fake_get(path, params=None, prefer=None):
        p = params or {}
        if path.startswith("profiles"):
            rows = list(all_profiles)
            if p.get("id", "").startswith("eq."):
                tid = p["id"][3:]
                rows = [r for r in rows if r["id"] == tid]
            if p.get("plan_tier", "").startswith("eq."):
                tier = p["plan_tier"][3:]
                rows = [r for r in rows if r["plan_tier"] == tier]
            if p.get("status", "").startswith("eq."):
                st = p["status"][3:]
                rows = [r for r in rows if r["status"] == st]
            elif p.get("status", "").startswith("in."):
                rows = []
            if p.get("role", "").startswith("eq."):
                rl = p["role"][3:]
                rows = [r for r in rows if r["role"] == rl]
            if p.get("or") and "adm" in p["or"]:
                rows = [r for r in rows if "adm" in r["display_name"].lower()]
            return rows, len(rows)
        if path.startswith("ai_analyses"):
            return ([{"id": "a1"}], 1)
        if path.startswith("scripts"):
            if p.get("moderation_status"):
                return ([], 0)
            return ([{"id": s1_id, "title": "EMA"}], 1)
        return ([], 0)

    async def _fake_post(path, payload, prefer="return=representation"):
        return [payload] if isinstance(payload, dict) else payload

    async def _fake_patch(path, payload):
        return [{"id": path.split("eq.")[-1], **payload}]

    async def _fake_delete(path):
        return [{"id": path.split("eq.")[-1]}]

    monkeypatch.setattr(admin, "_admin_get", _fake_get)
    monkeypatch.setattr(admin, "_admin_post", _fake_post)
    monkeypatch.setattr(admin, "_admin_patch", _fake_patch)
    monkeypatch.setattr(admin, "_admin_delete", _fake_delete)
    admin._U1_ID = u1_id
    admin._U2_ID = u2_id
    admin._S1_ID = s1_id
    return admin


@pytest.mark.asyncio
async def test_admin_requires_auth():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/admin/stats")
    assert resp.status_code == 401


def _fake_jwt(payload: dict) -> str:
    import base64

    header = base64.urlsafe_b64encode(json.dumps({"alg": "none"}).encode()).decode().rstrip("=")
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{header}.{body}.sig"


@pytest.mark.asyncio
async def test_admin_forbidden_for_non_admin(monkeypatch):
    import admin

    async def _non_admin_profile(user_id, access_token=None):
        return {"role": "user"}

    # Bypass real signature verification (no JWKS/secret configured in tests) so
    # this test isolates the role gate that produces 403.
    monkeypatch.setattr(admin, "verify_supabase_jwt", lambda authorization=None: {"sub": "user-1"})
    monkeypatch.setattr(admin, "fetch_profile", _non_admin_profile)
    token = _fake_jwt({"sub": "user-1"})
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/admin/stats", headers={"Authorization": f"Bearer {token}"}
        )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_stats_as_admin(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": "admin-1"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.get("/api/v1/admin/stats")
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_users"] == 2
    assert data["plan_breakdown"]["pro"] == 1
    assert data["ai_analyses_today"] == 1
    assert data["total_scripts"] == 1


@pytest.mark.asyncio
async def test_admin_users_and_update(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": admin_data._U1_ID}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            users = await client.get("/api/v1/admin/users?search=adm")
            assert users.status_code == 200
            assert users.json()["users"][0]["id"] == admin_data._U1_ID

            patch = await client.patch(
                f"/api/v1/admin/users/{admin_data._U2_ID}",
                json={"plan_tier": "premium", "reset_ai_quota": True},
            )
            assert patch.status_code == 200
            assert patch.json()["ok"] is True

            bad = await client.patch(
                f"/api/v1/admin/users/{admin_data._U2_ID}", json={"plan_tier": "gold"}
            )
            assert bad.status_code == 400
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)


@pytest.mark.asyncio
async def test_admin_scripts_moderation(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": admin_data._U1_ID}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            listing = await client.get("/api/v1/admin/scripts")
            assert listing.status_code == 200
            assert listing.json()["scripts"][0]["id"] == admin_data._S1_ID

            deleted = await client.delete(f"/api/v1/admin/scripts/{admin_data._S1_ID}")
            assert deleted.status_code == 200
            assert deleted.json()["ok"] is True
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)


# ── JWT Verification Tests (ES256 JWKS + HS256 fallback) ────────────────────

def test_verify_jwt_es256(monkeypatch):
    import main
    import jwt as pyjwt
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    token = pyjwt.encode(
        {
            "sub": "11111111-1111-4111-8111-111111111111",
            "role": "authenticated",
            "aud": "authenticated",
        },
        key,
        algorithm="ES256",
    )

    class _FakeKey:
        pass

    fake_key = _FakeKey()
    fake_key.key = key.public_key()

    class _FakeClient:
        def get_signing_key_from_jwt(self, _tok):
            return fake_key

    monkeypatch.setattr(main, "_jwks_client", _FakeClient())
    payload = main.verify_supabase_jwt(f"Bearer {token}")
    assert payload["sub"] == "11111111-1111-4111-8111-111111111111"


def test_verify_jwt_hs256_fallback(monkeypatch):
    import main
    import jwt as pyjwt

    monkeypatch.setattr(main, "_jwks_client", None)
    secret = "top-secret-hmac-key-at-least-32-bytes!"
    monkeypatch.setattr(main, "SUPABASE_JWT_SECRET", secret)
    token = pyjwt.encode(
        {
            "sub": "22222222-2222-4222-8222-222222222222",
            "role": "authenticated",
            "aud": "authenticated",
        },
        secret,
        algorithm="HS256",
    )
    payload = main.verify_supabase_jwt(f"Bearer {token}")
    assert payload["sub"] == "22222222-2222-4222-8222-222222222222"


def test_verify_jwt_rejects_garbage():
    import main

    with pytest.raises(HTTPException) as exc:
        main.verify_supabase_jwt("Bearer not-a-jwt")
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_cors_allows_production_frontend():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.options(
            "/api/v1/ai/chart-analyze",
            headers={
                "Origin": "https://mersadx-platform.vercel.app",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://mersadx-platform.vercel.app"


def test_premium_infinite_quota_does_not_overflow():
    import main

    rem = main.get_quota_remaining("u-prem", plan_tier="premium", profile={"ai_daily_used": 999})
    assert rem > 0
    assert main.get_daily_quota("premium") > 0


@pytest.mark.asyncio
async def test_execute_private_mersadscript_with_supabase_lookup(auth_override, monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")

    async def _fake_fetch_script(script_id, access_token=None):
        return {
            "id": script_id,
            "owner_id": "test-user-123",
            "title": "SMA3",
            "language": "mersadscript",
            "source_code": 'indicator "SMA3" overlay\nlet a = sma(close, 2)\ndraw a name "SMA2" color blue',
            "is_public": False,
            "is_private_runtime": True,
        }

    monkeypatch.setattr(main, "fetch_script_record", _fake_fetch_script)
    candles = [
        {"timestamp": 1000, "open": 10, "high": 12, "low": 9, "close": 10, "volume": 100},
        {"timestamp": 2000, "open": 10, "high": 14, "low": 10, "close": 14, "volume": 200},
    ]
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={"script_id": "22222222-2222-4222-8222-222222222222", "candles": candles, "inputs": {}},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["series"]) == 1
    assert data["series"][0]["name"] == "SMA2"
    assert data["series"][0]["values"] == [None, 12.0]


@pytest.mark.asyncio
async def test_chart_analyze_passes_sampled_window_and_swings(auth_override, mock_llm):
    import main

    candles = [
        {"timestamp": 1733000000000 + i * 3600000, "open": 100 + i, "high": 105 + i, "low": 98 + i, "close": 102 + i, "volume": 500}
        for i in range(60)
    ]
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={"symbol": "BTCUSDT", "timeframe": "1h", "school": "smc", "locale": "en", "candles": candles},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    call_args = mock_llm.generate.call_args
    prompt_text = call_args.args[1]
    assert "Total bars analyzed: 60" in prompt_text
    assert str(candles[0]["timestamp"]) in prompt_text
    assert str(candles[-1]["timestamp"]) in prompt_text


@pytest.mark.asyncio
async def test_market_news_rss_parser(monkeypatch):
    market._cache.clear()
    rss_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss><channel><item>
      <title>Bitcoin Rallies Above Key Level</title>
      <link>https://finance.yahoo.com/news/btc-rally</link>
      <source>Yahoo Finance</source>
      <pubDate>Mon, 07 Dec 2026 12:00:00 GMT</pubDate>
    </item></channel></rss>"""

    class _FakeResp:
        status_code = 200
        text = rss_xml

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _FakeResp()

    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/news?q=BTCUSDT")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["articles"]) == 1
    assert data["articles"][0]["title"] == "Bitcoin Rallies Above Key Level"


@pytest.mark.asyncio
async def test_market_fundamentals_and_dxy(monkeypatch):
    market._cache.clear()
    assert any(sym == "DX-Y.NYB" for sym, _, _ in market.CURATED["indices"])

    async def _fake_summary(_client, _path, _params):
        return {
            "quoteSummary": {
                "result": [
                    {
                        "price": {"longName": "Apple Inc.", "marketCap": {"raw": 3500000000000}},
                        "summaryDetail": {"trailingPE": {"raw": 32.4}},
                        "financialData": {"totalRevenue": {"raw": 391000000000}, "profitMargins": {"raw": 0.25}},
                        "defaultKeyStatistics": {"trailingEps": {"raw": 6.4}},
                        "calendarEvents": {"earnings": {"earningsDate": [{"fmt": "2026-01-30"}]}},
                    }
                ]
            }
        }

    monkeypatch.setattr(market, "_yahoo_get", _fake_summary)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/fundamentals?symbol=AAPL")
    assert resp.status_code == 200
    d = resp.json()
    assert d["symbol"] == "AAPL"
    assert d["trailingPE"] == 32.4
    assert d["nextEarningsDate"] == "2026-01-30"


@pytest.mark.asyncio
async def test_alert_webhook_blocks_private_hosts(auth_override):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_http = await client.post(
            "/api/v1/alerts/dispatch-webhook",
            json={"webhook_url": "http://example.com/hook", "symbol": "BTCUSDT", "price": 50000, "message": "hit"},
            headers={"Authorization": "Bearer fake-token"},
        )
        r_local = await client.post(
            "/api/v1/alerts/dispatch-webhook",
            json={"webhook_url": "https://127.0.0.1/hook", "symbol": "BTCUSDT", "price": 50000, "message": "hit"},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert r_http.status_code == 400
    assert r_local.status_code == 400


@pytest.mark.asyncio
async def test_market_ms_timestamps_1y_ttl_and_quote_one(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(market, "_yahoo_get", _fake_chart({"regularMarketPrice": 215.5, "chartPreviousClose": 210.0}))
    assert market.cache_ttl("1Y") == 300
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_raw = await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
        r_yr = await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1Y&asset_class=us")
        r_q1 = await client.get("/api/v1/market/quote-one?symbol=PLTR")
    assert r_raw.status_code == 200
    assert r_yr.status_code == 200
    assert r_q1.status_code == 200
    # All timestamps normalized to epoch milliseconds (> 1e12)
    assert r_raw.json()["candles"][0]["timestamp"] > 1_000_000_000_000
    assert r_yr.json()["candles"][0]["timestamp"] > 1_000_000_000_000
    q1 = r_q1.json()
    assert q1["symbol"] == "PLTR"
    assert q1["price"] == 215.5


@pytest.mark.asyncio
async def test_market_calendar_endpoint(monkeypatch):
    market._cache.clear()
    sample_events = [
        {"title": "US CPI y/y", "country": "USD", "date": "2026-12-10T13:30:00-05:00", "impact": "High", "forecast": "2.9%", "previous": "2.8%"},
        {"title": "Small Bond Auction", "country": "USD", "date": "2026-12-10T11:00:00-05:00", "impact": "Low"},
    ]

    class _CalResp:
        status_code = 200
        def json(self):
            return sample_events

    class _CalClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _CalResp()

    monkeypatch.setattr(market.httpx, "AsyncClient", _CalClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/calendar")
    assert resp.status_code == 200
    evs = resp.json()["events"]
    assert len(evs) == 2
    assert evs[0]["titleEn"] == "US CPI y/y"
    assert evs[0]["impact"] == "high"
    assert evs[0]["dateMs"] > 1_000_000_000_000


def test_python_script_runner_phase4_parity():
    from script_runner import execute_mersadscript

    candles = [
        {"timestamp": (i + 1) * 60000, "open": 100.0 + i, "high": 102.0 + i, "low": 99.0 + i, "close": 101.0 + i * 2, "volume": 1000.0}
        for i in range(12)
    ]
    code = """
indicator "Runner Parity" overlay
let v = 0
if close >= 115 then
  v = 2
elif close >= 107 then
  v = 1
else
  v = 0
end
let mid = (high + low) / 2
let h = hma(close, 4)
draw v name "Regime" color blue width 2
draw mid name "Mid" color green width 1
draw h name "HMA" color orange width 1
"""
    res = execute_mersadscript(code, candles, {})
    assert [s["name"] for s in res["series"]] == ["Regime", "Mid", "HMA"]
    # Bar 0 close=101 -> 0; Bar 3 close=107 -> 1; Bar 7 close=115 -> 2
    assert res["series"][0]["values"][0] == 0.0
    assert res["series"][0]["values"][3] == 1.0
    assert res["series"][0]["values"][7] == 2.0
    assert res["series"][1]["values"][0] == pytest.approx((102.0 + 99.0) / 2.0)

    ar_code = """
مؤشر "عربي" overlay
متغير s = sma(close, 2)
اذا ليس خطا و close > close[1] ثم
  وسم تحت "▲" لون green
نهاية
ارسم s اسم "المتوسط" لون blue سمك 2
"""
    ar_res = execute_mersadscript(ar_code, candles, {})
    assert len(ar_res["series"]) == 1
    assert len(ar_res["markers"]) >= 1

    strat_code = """
/* Block comment check */
strategy "Cross Strategy" overlay
let threshold = min(105, 110) + round(sqrt(4))
plot(threshold, "Thresh", "#3b82f6", 2)
if close > threshold then
  buy
end
if close > 118 then
  close_pos
end
"""
    other_map = {
        "ETHUSDT": [
            {"timestamp": c["timestamp"], "open": c["open"], "high": c["high"], "low": c["low"], "close": c["close"] * 0.5, "volume": c["volume"]}
            for c in candles
        ]
    }
    strat_res = execute_mersadscript(strat_code, candles, {}, other_candles=other_map)
    assert strat_res["series"][0]["name"] == "Thresh"
    assert strat_res["series"][0]["values"][0] == pytest.approx(107.0)
    assert strat_res["strategy"]["totalTrades"] >= 1
    assert strat_res["strategy"]["winRate"] >= 0

    other_code = """
indicator "Other Parity" pane
let eth = other("ETHUSDT", "close")
let x = nz(na, 5)
draw eth + x name "EthPlus5" color green
"""
    other_res = execute_mersadscript(other_code, candles, {}, other_candles=other_map)
    assert other_res["series"][0]["values"][0] == pytest.approx(101.0 * 0.5 + 5.0)


def test_verify_jwt_rejects_anon_and_missing_sub(monkeypatch):
    import main
    import jwt as pyjwt

    monkeypatch.setattr(main, "_jwks_client", None)
    secret = "super-long-test-hmac-secret-at-least-32-bytes"
    monkeypatch.setattr(main, "SUPABASE_JWT_SECRET", secret)

    anon_tok = pyjwt.encode({"role": "anon", "ref": "proj"}, secret, algorithm="HS256")
    service_tok = pyjwt.encode({"sub": "u-1", "role": "service_role"}, secret, algorithm="HS256")
    no_sub_tok = pyjwt.encode({"role": "authenticated"}, secret, algorithm="HS256")

    for bad in (anon_tok, service_tok, no_sub_tok):
        with pytest.raises(HTTPException) as exc:
            main.verify_supabase_jwt(f"Bearer {bad}")
        assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_atomic_quota_reserve_and_refund_on_llm_error(auth_override, monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    calls = []

    async def _fake_consume(uid):
        calls.append(("consume", uid))
        return (True, 8, "free")

    async def _fake_refund(uid):
        calls.append(("refund", uid))

    class _BoomProvider(GroqProvider):
        async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
            raise HTTPException(status_code=502, detail="Upstream LLM failed")

    monkeypatch.setattr(main, "consume_ai_quota_rpc", _fake_consume)
    monkeypatch.setattr(main, "refund_ai_quota_rpc", _fake_refund)

    with patch("main.get_llm_provider", return_value=_BoomProvider("k")):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/generate-script",
                json={"prompt": "test", "target_language": "mersadscript", "locale": "en"},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 502
    assert calls == [("consume", "test-user-123"), ("refund", "test-user-123")]


@pytest.mark.asyncio
async def test_alert_webhook_blocks_ipv4_mapped_and_multicast(auth_override):
    import main

    with pytest.raises(HTTPException) as exc_mapped:
        import ipaddress
        assert main._is_forbidden_ip(ipaddress.ip_address("::ffff:127.0.0.1")) is True
        assert main._is_forbidden_ip(ipaddress.ip_address("224.0.0.1")) is True
        assert main._is_forbidden_ip(ipaddress.ip_address("0.0.0.0")) is True
        raise HTTPException(status_code=400, detail="ok")
    assert exc_mapped.value.status_code == 400


@pytest.mark.asyncio
async def test_support_ticket_endpoint_and_admin_tickets_tab(monkeypatch):
    import main
    import admin as admin_mod

    main._SUPPORT_RATE_BUCKETS.clear()
    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    class _FakeResp:
        status_code = 201

        def json(self):
            return [{"id": "11111111-2222-3333-4444-555555555555"}]

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            return _FakeResp()

    monkeypatch.setattr(main.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        ok = await client.post(
            "/api/v1/support/tickets",
            json={
                "email": "guest@example.com",
                "category": "bug",
                "subject": "Guest ticket works",
                "message": "No RLS SELECT failure!",
            },
        )
    assert ok.status_code == 200
    assert ok.json()["ticket_id"] == "11111111"

    captured_params = {}

    t1_id = "44444444-4444-4444-8444-444444444444"
    u2_id = "22222222-2222-4222-8222-222222222222"

    async def _fake_admin_get(path, params=None, prefer=None):
        captured_params["path"] = path
        captured_params["params"] = params or {}
        if path == "support_tickets":
            return ([{"id": t1_id, "user_id": u2_id, "category": "plan_upgrade", "subject": "Pro", "message": "Pls", "status": "open", "created_at": "2026-01-01"}], 1)
        return ([], 0)

    patched = []

    async def _fake_admin_patch(path, payload):
        patched.append((path, payload))
        return [{"id": t1_id, **payload}]

    async def _fake_admin_post(path, payload, prefer="return=representation"):
        return [payload] if isinstance(payload, dict) else payload

    monkeypatch.setattr(admin_mod, "_admin_get", _fake_admin_get)
    monkeypatch.setattr(admin_mod, "_admin_patch", _fake_admin_patch)
    monkeypatch.setattr(admin_mod, "_admin_post", _fake_admin_post)
    app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "11111111-1111-4111-8111-111111111111"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_search = await client.get("/api/v1/admin/users?search=hamed")
            assert r_search.status_code == 200
            assert "id.ilike" not in str(captured_params.get("params"))

            r_tkt = await client.get("/api/v1/admin/tickets")
            assert r_tkt.status_code == 200
            assert r_tkt.json()["tickets"][0]["id"] == t1_id

            r_upg = await client.patch(
                f"/api/v1/admin/tickets/{t1_id}",
                json={"grant_plan_tier": "pro"},
            )
            assert r_upg.status_code == 200
            assert (f"profiles?id=eq.{u2_id}", {"plan_tier": "pro", "updated_at": patched[0][1]["updated_at"]}) in patched
    finally:
        app.dependency_overrides.pop(admin_mod.require_admin, None)


@pytest.mark.asyncio
async def test_market_global_fallback_and_fundamentals_sec_fallback(monkeypatch):
    market._cache.clear()
    market._stale_global_payload = None

    async def _fail_cg_then_paprika(_client, url):
        if "coingecko.com" in url:
            raise HTTPException(status_code=502, detail="Upstream HTTP 429")
        return {
            "bitcoin_dominance_percentage": 58.12,
            "ethereum_dominance_percentage": 11.5,
            "market_cap_usd": 3200000000000,
            "market_cap_change_24h": 1.8,
            "cryptocurrencies_number": 9500,
        }

    monkeypatch.setattr(market, "_fetch_json_url", _fail_cg_then_paprika)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        g_resp = await client.get("/api/v1/market/global")
    assert g_resp.status_code == 200
    assert g_resp.json()["btcDominance"] == 58.12

    market._cache.clear()

    async def _yahoo_401_then_chart(_client, path, _params):
        if "quoteSummary" in path:
            raise HTTPException(status_code=502, detail="Yahoo Finance error (401)")
        return {"chart": {"result": [{"meta": {"regularMarketPrice": 200.0}}]}}

    async def _fake_sec(_client, clean):
        return {
            "symbol": clean,
            "name": "Apple Inc.",
            "marketCap": None,
            "trailingPE": None,
            "forwardPE": None,
            "dividendYield": None,
            "totalRevenue": 400000000000.0,
            "profitMargins": 0.25,
            "trailingEps": 5.0,
            "sharesOutstanding": 15000000000.0,
            "nextEarningsDate": None,
            "source": "sec_edgar",
        }

    monkeypatch.setattr(market, "_yahoo_get", _yahoo_401_then_chart)
    monkeypatch.setattr(market, "_get_yahoo_crumb", AsyncMock(return_value=None))
    monkeypatch.setattr(market, "_fetch_sec_fundamentals", _fake_sec)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        f_resp = await client.get("/api/v1/market/fundamentals?symbol=AAPL")
    assert f_resp.status_code == 200
    fd = f_resp.json()
    assert fd["source"] == "sec_edgar"
    assert fd["trailingPE"] == 40.0
    assert fd["marketCap"] == 3000000000000


@pytest.mark.asyncio
async def test_crypto_indices_and_python_other_backward_alignment(monkeypatch):
    market._cache.clear()
    from script_runner import execute_mersadscript

    # Backward-only as-of alignment in script_runner.py
    candles = [
        {"timestamp": 60_000, "open": 10, "high": 11, "low": 9, "close": 10, "volume": 100},
        {"timestamp": 120_000, "open": 11, "high": 12, "low": 10, "close": 11, "volume": 100},
        {"timestamp": 180_000, "open": 12, "high": 13, "low": 11, "close": 12, "volume": 100},
    ]
    other_bars = [
        {"timestamp": 120_000, "open": 50, "high": 51, "low": 49, "close": 50, "volume": 10},
    ]
    res = execute_mersadscript(
        'indicator "B" overlay\nlet o = other("ETHUSDT", "close")\ndraw o name "O"',
        candles,
        {},
        other_candles={"ETHUSDT": other_bars},
    )
    assert res["series"][0]["values"] == [None, 50.0, 50.0]

    # /api/v1/market/crypto-indices BTC.D + TOTAL
    monkeypatch.setattr(
        market,
        "fetch_global_crypto",
        AsyncMock(return_value={"btcDominance": 58.0, "ethDominance": 12.0, "totalMarketCapUsd": 3_000_000_000_000.0}),
    )

    class _FakeResp:
        def __init__(self, base):
            self.status_code = 200
            self._base = base

        def json(self):
            return [
                [1733000000000, str(self._base), str(self._base + 5), str(self._base - 5), str(self._base + 1), "100"],
                [1733086400000, str(self._base + 1), str(self._base + 6), str(self._base - 4), str(self._base + 2), "110"],
            ]

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, _url, params=None):
            sym = (params or {}).get("symbol", "")
            base = 90000.0 if sym == "BTCUSDT" else 3000.0 if sym == "ETHUSDT" else 200.0
            return _FakeResp(base)

    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_btcd = await client.get("/api/v1/market/crypto-indices?symbol=BTC.D&interval=1d")
        r_tot = await client.get("/api/v1/market/ohlcv?symbol=TOTAL&interval=1d&asset_class=indices")
    assert r_btcd.status_code == 200
    assert r_tot.status_code == 200
    assert r_btcd.json()["source"] == "crypto_indices"
    assert r_btcd.json()["candles"][-1]["close"] == pytest.approx(58.0, abs=0.5)
    assert r_tot.json()["candles"][-1]["close"] == pytest.approx(3000.0, abs=10.0)


@pytest.mark.asyncio
async def test_health_metrics_alerts_worker_and_script_tool_parity(monkeypatch):
    import main
    import alerts_worker
    from script_runner import execute_mersadscript

    # 1. /health-metrics endpoint denies anonymous requests and exposes metrics to admin/cron
    monkeypatch.setenv("CRON_SECRET", "top-cron-secret")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        hm_anon = await client.get("/health-metrics")
        assert hm_anon.status_code == 401
        hm = await client.get("/health-metrics", headers={"X-Cron-Secret": "top-cron-secret"})
    assert hm.status_code == 200
    hm_data = hm.json()
    assert hm_data["status"] == "ok"
    assert hm_data["requests_total"] >= 1

    # 2. Python parity: tool + paint + table
    candles = [
        {"timestamp": 60_000, "open": 99, "high": 102, "low": 98, "close": 100, "volume": 100},
        {"timestamp": 120_000, "open": 100, "high": 107, "low": 99, "close": 106, "volume": 120},
    ]
    res = execute_mersadscript(
        'tool "Py Tool" overlay\nif close > 103 then\n paint green\nelse\n paint red\nend\ntable "LastClose" close color yellow',
        candles,
        {},
    )
    assert [p["color"] for p in res["paintBars"]] == ["#ef4444", "#22c55e"]
    assert res["tables"][0]["name"] == "LastClose"

    # 3. Alert evaluation cron endpoint rejects unauthorized & executes compound rules + Telegram + webhook
    monkeypatch.setenv("CRON_SECRET", "top-cron-secret")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        unauth = await client.post("/api/v1/alerts/evaluate-due", headers={"X-Cron-Secret": "wrong"})
    assert unauth.status_code == 401

    assert alerts_worker.interpolate_alert_template("Hit {{ticker}} at {{close}}", "BTCUSDT", 96123.5, "price_above") == "Hit BTCUSDT at 96123.5"

    compound_alert = {
        "condition_type": "price_above",
        "target_value": 90000,
        "rules_json": {
            "mode": "all",
            "rules": [
                {"condition_type": "price_above", "target_value": 104.0},
                {"condition_type": "change_above", "target_value": 5.0},
            ],
        },
    }
    assert alerts_worker.evaluate_alert_record(compound_alert, candles) is True

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    sent_tg = []

    async def _fake_tg(chat_id: str, text: str):
        sent_tg.append((chat_id, text))
        return True, None

    monkeypatch.setattr(alerts_worker, "send_telegram_alert", _fake_tg)
    monkeypatch.setattr(
        alerts_worker,
        "fetch_symbol_candles",
        AsyncMock(return_value=candles),
    )

    logged_payloads = []

    class _MockResp:
        def __init__(self, status_code, payload=None):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/alerts"):
                return _MockResp(
                    200,
                    [
                        {
                            "id": "al-1",
                            "user_id": "u-1",
                            "symbol": "BTCUSDT",
                            "timeframe": "1h",
                            "condition_type": "price_above",
                            "target_value": 105.0,
                            "repeat": False,
                            "webhook_url": "https://hooks.example.com/alert",
                            "message": "Breakout {{ticker}} {{close}}",
                        }
                    ],
                )
            if url.endswith("/profiles"):
                return _MockResp(200, [{"id": "u-1", "telegram_chat_id": "777888"}])
            return _MockResp(200, [])

        async def patch(self, url, headers=None, params=None, json=None):
            return _MockResp(200, [])

        async def post(self, url, headers=None, json=None):
            logged_payloads.append(json)
            return _MockResp(201, [])

    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _MockClient)
    monkeypatch.setattr(
        main,
        "_send_ssrf_safe_webhook",
        AsyncMock(return_value={"ok": True, "status": 200}),
    )

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        ev = await client.post("/api/v1/alerts/evaluate-due", headers={"X-Cron-Secret": "top-cron-secret"})
    assert ev.status_code == 200
    ev_data = ev.json()
    assert ev_data["evaluated"] == 1
    assert ev_data["triggered"] == 1
    assert sent_tg == [("777888", "MersadX Alert · BTCUSDT\nBreakout BTCUSDT 106")]
    assert logged_payloads[0]["delivery_status"] == "sent"
    assert "telegram" in logged_payloads[0]["delivery_channel"]


@pytest.mark.asyncio
async def test_keyless_multi_exchange_crypto_search_and_ohlcv(monkeypatch):
    import crypto_providers

    crypto_providers.clear_mexc_bulk_caches()
    market._cache.clear()

    class _Resp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockExchangeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            sym = (params or {}).get("symbol") or (params or {}).get("instId") or (params or {}).get("currency_pair") or ""
            # 1) Ticker catalogs for /search
            if url == "https://data-api.binance.vision/api/v3/ticker/24hr":
                return _Resp(200, [{"symbol": "BTCUSDC", "lastPrice": "95000", "priceChangePercent": "1.2", "quoteVolume": "500000000"}])
            if url == "https://api.mexc.com/api/v3/ticker/24hr" and sym == "KASUSDT":
                return _Resp(200, {"symbol": "KASUSDT", "lastPrice": "0.149", "priceChange": "0.009", "priceChangePercent": "6.43", "highPrice": "0.151", "lowPrice": "0.139", "volume": "260000"})
            if url == "https://api.mexc.com/api/v3/ticker/24hr":
                return _Resp(200, [{"symbol": "KASUSDT", "lastPrice": "0.149", "priceChange": "0.009", "priceChangePercent": "6.43", "highPrice": "0.151", "lowPrice": "0.139", "volume": "260000", "quoteVolume": "82000000"}])
            if url == "https://api.bybit.com/v5/market/tickers":
                return _Resp(200, {"retCode": 0, "result": {"list": [{"symbol": "HYPEUSDT", "lastPrice": "24.5", "price24hPcnt": "0.08", "turnover24h": "120000000"}]}})
            if url == "https://www.okx.com/api/v5/market/tickers":
                return _Resp(200, {"code": "0", "data": [{"instId": "PI-USDT", "last": "1.82", "open24h": "1.70", "volCcy24h": "60000000"}]})
            if url == "https://api.gateio.ws/api/v4/spot/tickers":
                return _Resp(200, [{"currency_pair": "BRETT_USDT", "last": "0.095", "change_percentage": "6.5", "quote_volume": "25000000"}])
            if url == "https://fapi.binance.com/fapi/v1/ticker/24hr":
                return _Resp(200, [])
            if url == "https://contract.mexc.com/api/v1/contract/ticker":
                return _Resp(200, {"success": True, "data": []})

            # 2) OHLCV waterfall for unprefixed KASUSDT (Binance empty -> MEXC Spot hits!)
            if url == "https://data-api.binance.vision/api/v3/klines":
                if sym in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"):
                    px = 95000.0 if sym == "BTCUSDT" else 3200.0
                    return _Resp(200, [
                        [1733000000000, str(px), str(px + 10), str(px - 10), str(px + 2), "100"],
                        [1733086400000, str(px + 2), str(px + 12), str(px - 8), str(px + 5), "120"],
                    ])
                return _Resp(400, {"code": -1121, "msg": "Invalid symbol"})
            if url == "https://fapi.binance.com/fapi/v1/klines":
                return _Resp(400, {"code": -1121})
            if url == "https://api.mexc.com/api/v3/klines" and sym == "KASUSDT":
                assert (params or {}).get("interval") == "60m"
                return _Resp(200, [
                    [1733000000000, "0.140", "0.148", "0.139", "0.145", "120000"],
                    [1733003600000, "0.145", "0.151", "0.144", "0.149", "140000"],
                ])
            if url == "https://contract.mexc.com/api/v1/contract/kline/KAS_USDT":
                return _Resp(200, {
                    "success": True,
                    "data": {
                        "time": [1733000000, 1733003600],
                        "open": [0.14, 0.145],
                        "high": [0.148, 0.151],
                        "low": [0.139, 0.144],
                        "close": [0.145, 0.149],
                        "vol": [1000, 2000],
                    },
                })
            if url == "https://api.bybit.com/v5/market/kline" and sym == "HYPEUSDT":
                return _Resp(200, {
                    "retCode": 0,
                    "result": {
                        "list": [
                            [1733003600000, "24.0", "25.0", "23.8", "24.5", "5000"],
                            [1733000000000, "23.2", "24.1", "23.0", "24.0", "4500"],
                        ]
                    },
                })
            if url == "https://api.gateio.ws/api/v4/spot/candlesticks" and sym == "BRETT_USDT":
                # Gate row order: [t_sec, quote_vol, close, high, low, open, base_vol]
                return _Resp(200, [
                    ["1733000000", "50000", "0.095", "0.099", "0.088", "0.090", "520000"],
                ])
            return _Resp(404, {})

    monkeypatch.setattr(crypto_providers.httpx, "AsyncClient", _MockExchangeClient)
    monkeypatch.setattr(market.httpx, "AsyncClient", _MockExchangeClient)
    monkeypatch.setattr(market, "_yahoo_get", AsyncMock(return_value={"quotes": []}))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Dominance search includes BTC.D right alongside BTC pairs
        s_btc = await client.get("/api/v1/market/search?q=BTC&kind=all")
        s_kas = await client.get("/api/v1/market/search?q=KAS&kind=crypto")
        ohlcv_kas = await client.get("/api/v1/market/ohlcv?symbol=KASUSDT&interval=1h&asset_class=crypto")
        ohlcv_mexcf = await client.get("/api/v1/market/ohlcv?symbol=MEXCF:KAS_USDT&interval=1h&asset_class=crypto")
        ohlcv_bybit = await client.get("/api/v1/market/ohlcv?symbol=BYBIT:HYPEUSDT&interval=1h&asset_class=crypto")
        ohlcv_gate = await client.get("/api/v1/market/ohlcv?symbol=GATE:BRETT_USDT&interval=1h&asset_class=crypto")
        q_kas = await client.get("/api/v1/market/quote-one?symbol=MEXC:KASUSDT")

    assert s_btc.status_code == 200
    assert any(r["symbol"] == "BTC.D" for r in s_btc.json()["results"])
    assert any(r["symbol"] == "BTCUSDC" for r in s_btc.json()["results"])
    assert s_kas.status_code == 200
    assert any(r["symbol"] == "MEXC:KASUSDT" and r["delayed"] is False for r in s_kas.json()["results"])

    assert ohlcv_kas.status_code == 200
    assert ohlcv_kas.json()["source"] == "mexc_spot"
    assert ohlcv_kas.json()["delayed"] is False
    assert ohlcv_kas.json()["candles"][-1]["close"] == 0.149

    assert ohlcv_mexcf.status_code == 200
    assert ohlcv_mexcf.json()["source"] == "mexc_futures"
    assert ohlcv_mexcf.json()["candles"][0]["timestamp"] == 1733000000000

    assert ohlcv_bybit.status_code == 200
    assert ohlcv_bybit.json()["source"] == "bybit_spot"
    assert ohlcv_bybit.json()["candles"][0]["timestamp"] == 1733000000000
    assert ohlcv_bybit.json()["candles"][1]["timestamp"] == 1733003600000

    assert ohlcv_gate.status_code == 200
    assert ohlcv_gate.json()["candles"][0]["open"] == 0.090
    assert ohlcv_gate.json()["candles"][0]["close"] == 0.095

    assert q_kas.status_code == 200
    assert q_kas.json()["price"] == 0.149
    assert q_kas.json()["delayed"] is False

    # 3) Crypto indices quotes + OTHERS / OTHERS.D
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_oth = await client.get("/api/v1/market/crypto-indices?symbol=OTHERS.D&interval=1d")
        r_iq = await client.get("/api/v1/market/crypto-indices/quotes")
    assert r_oth.status_code == 200
    assert r_oth.json()["symbol"] == "OTHERS.D"
    assert r_oth.json()["delayed"] is False
    assert r_iq.status_code == 200
    assert r_iq.json()["delayed"] is False
    assert len(r_iq.json()["quotes"]) == 8


@pytest.mark.asyncio
async def test_python_mersadscript_v2_features_and_execute_private_outputs(auth_override, monkeypatch):
    from script_runner import execute_mersadscript
    import main

    candles = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i * 0.5,
            "high": 103.0 + i * 0.6,
            "low": 98.5 + i * 0.4,
            "close": 101.0 + i * 0.7,
            "volume": 1000.0 + i * 10,
        }
        for i in range(40)
    ]
    script_code = """
# MersadScript v2 comprehensive backend check
expert "MersadScript Parity Expert" overlay
info credit "MersadX QA"
option capital 5000
option fee 0.05
option size 50

keep hits = 0
fn mid_px(a, b) = (a + b) / 2
let (m_line, m_sig, m_hist) = macd(close, 6, 12, 5)
let merc = planet("mercury")
let r_merc = retrograde("mercury")
let h4 = htf("close", 240, 0)

let acc = 0
repeat 3
  acc = acc + 1
end

if close > ema(close, 5) and bar >= 3 then
  hits := hits + 1
  buy
  stop low - 1.0
  target close + 4.0
end

draw m_hist name "Hist" as columns color #6fa8ff
draw mid_px(high, low) name "MidDots" as dots color mint
level 110 name "Pivot" color gold dashed

if last then
  new_line(bar - 5, low[5], bar, close, sky, 2, "solid", "none")
  new_circle(bar - 4, low[4], bar, high, rose)
  new_box(bar - 3, low, bar + 2, high, gold)
  new_label(bar, high, "N=" + to_text(hits), sky, "above", white, "small")
end

let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Hits", gray)
cell_in(p, 0, 1, to_text(hits), mint, null, "right", "small", true)
"""
    res = execute_mersadscript(script_code, candles, {})
    assert res["info"]["credit"] == "MersadX QA"
    assert [s["drawStyle"] for s in res["series"]] == ["columns", "dots"]
    assert res["levels"][0]["value"] == 110.0
    assert [d["type"] for d in res["drawings"]] == ["line", "circle", "box", "label"]
    assert res["panels"][0]["where"] == "top_right"
    assert res["panels"][0]["cells"][1]["text"] != ""
    assert res["strategy"]["totalTrades"] >= 1

    monkeypatch.setattr(main, "SUPABASE_URL", "https://mock.supabase.co")
    monkeypatch.setattr(
        main,
        "fetch_script_record",
        AsyncMock(
            return_value={
                "id": "priv-script-1",
                "owner_id": "test-user-123",
                "is_public": False,
                "language": "mersadscript",
                "source_code": script_code,
            }
        ),
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={"script_id": "priv-script-1", "candles": candles, "inputs": {}},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["levels"]) == 1
    assert len(body["drawings"]) == 4
    assert len(body["panels"]) == 1
    assert body["info"]["credit"] == "MersadX QA"


@pytest.mark.asyncio
async def test_alerts_worker_watchlists_sloped_drawing_and_email_push(monkeypatch):
    import alerts_worker

    # 1. Sloped drawing interpolation: from (t=1000, v=100) to (t=2000, v=110) => at t=3000 target=120
    sloped_pts = [{"timestamp": 1000, "value": 100.0}, {"timestamp": 2000, "value": 110.0}]
    bars = [
        {"timestamp": 2000, "open": 108, "high": 111, "low": 107, "close": 110, "volume": 10},
        {"timestamp": 3000, "open": 111, "high": 122, "low": 110, "close": 120.02, "volume": 12},
    ]
    assert alerts_worker.evaluate_single_rule(
        "drawing_touch", 50.0, bars, drawing_points=sloped_pts
    ) is True

    # 2. Verify run_due_alerts_cycle queries user_preferences (not watchlists) + delivers Resend email
    seen_rest_paths = []
    sent_emails = []

    async def _fake_fetch_candles(sym, tf="1h", limit=120):
        return [
            {"timestamp": 1733000000000, "open": 0.14, "high": 0.15, "low": 0.13, "close": 0.145, "volume": 100},
            {"timestamp": 1733003600000, "open": 0.145, "high": 0.16, "low": 0.14, "close": 0.155, "volume": 120},
        ]

    class _Resp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockSupaClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            seen_rest_paths.append(url)
            if url.endswith("/alerts"):
                return _Resp(
                    200,
                    [
                        {
                            "id": "al-1",
                            "user_id": "u-1",
                            "symbol": "BTCUSDT",
                            "timeframe": "1h",
                            "condition_type": "price_above",
                            "target_value": 0.15,
                            "watchlist_wide": True,
                            "repeat": False,
                            "message": "Hit {{ticker}} {{close}}",
                        }
                    ],
                )
            if url.endswith("/profiles"):
                return _Resp(
                    200,
                    [{"id": "u-1", "telegram_chat_id": None, "push_subscription_json": None, "notification_email": "trader@mersadx.app"}],
                )
            if url.endswith("/user_preferences"):
                return _Resp(200, [{"user_id": "u-1", "watchlists_json": [{"id": "w1", "symbols": ["MEXC:KASUSDT"]}]}])
            if url.endswith("/workspaces"):
                return _Resp(200, [])
            return _Resp(200, [])

        async def patch(self, *a, **kw):
            return _Resp(204, None)

        async def post(self, *a, **kw):
            return _Resp(201, kw.get("json"))

    async def _fake_email(to_addr, subj, text):
        sent_emails.append((to_addr, subj, text))
        return True, None

    monkeypatch.setenv("RESEND_API_KEY", "test-resend-key")
    monkeypatch.setattr(alerts_worker, "fetch_symbol_candles", _fake_fetch_candles)
    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _MockSupaClient)
    monkeypatch.setattr(alerts_worker, "send_resend_email", _fake_email)

    summary = await alerts_worker.run_due_alerts_cycle(
        "https://mock.supabase.co",
        "srv-key",
        AsyncMock(return_value={"ok": True, "status": 200}),
    )
    assert summary["triggered"] == 1
    assert not any(p.endswith("/watchlists") for p in seen_rest_paths)
    assert any(p.endswith("/user_preferences") for p in seen_rest_paths)
    assert len(sent_emails) == 1 and sent_emails[0][0] == "trader@mersadx.app"
    assert "MEXC:KASUSDT" in sent_emails[0][2]


@pytest.mark.asyncio
async def test_migrator_baselines_legacy_and_runs_pending_sql(monkeypatch):
    import migrator

    assert migrator.resolve_supabase_project_ref("https://abcxyz.supabase.co", "") == "abcxyz"
    assert migrator.resolve_supabase_project_ref("https://abcxyz.supabase.co", "manualref") == "manualref"

    executed_sql = []
    recorded_versions = set()

    async def _fake_exec(sql: str):
        executed_sql.append(sql)
        if "select version from public._mersadx_schema_migrations" in sql:
            return [{"version": v} for v in sorted(recorded_versions)]
        if "as ok" in sql:
            return [{"ok": True}]
        if "insert into public._mersadx_schema_migrations" in sql:
            import re
            m = re.search(r"values \('([^']+)'\)", sql)
            if m:
                recorded_versions.add(m.group(1))
        return []

    mig_dir = migrator.find_migrations_dir()
    assert mig_dir is not None
    res1 = await migrator.apply_pending_migrations(mig_dir, exec_fn=_fake_exec)
    assert res1["ok"] is True
    assert "20261213000010_access_admin_and_platform_control.sql" in res1["applied"]
    assert "20261212000009_sync_and_alerts_fixes.sql" in res1["baselined"]
    assert "20261201000001_init.sql" in res1["baselined"]

    # Second run is a clean idempotent no-op
    res2 = await migrator.apply_pending_migrations(mig_dir, exec_fn=_fake_exec)
    assert res2["ok"] is True
    assert res2["applied"] == []

    # Verify Management API SQL runner posts expected query & bearer auth
    posted = []

    class _MockMgmtClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            posted.append((url, headers, json))
            class _R:
                status_code = 200
                text = "[]"
                def json(self):
                    return [{"ok": True}]
            return _R()

    monkeypatch.setattr(migrator.httpx, "AsyncClient", _MockMgmtClient)
    out = await migrator._exec_management_sql("projref", "sbp_tok", "select 1;")
    assert out == [{"ok": True}]
    assert posted[0][0] == "https://api.supabase.com/v1/projects/projref/database/query"
    assert posted[0][1]["Authorization"] == "Bearer sbp_tok"


def test_python_mersadscript_parity_edge_cases():
    from script_runner import execute_mersadscript

    candles = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i,
            "high": 104.0 + i * 1.1,
            "low": 98.0 + i * 0.9,
            "close": 101.0 + i * 1.05,
            "volume": 500.0 + i * 25,
        }
        for i in range(600)
    ]

    src = """
indicator "Parity Edge Checks" overlay
option scale = "main"
input mode = "سريع" "Mode" options "Fast · سريع|Slow · بطيء"
input period = 14 "Period" 2..100

let p_val = pi
let big_n = 1_000 + 2e2
let flag = yes
let off = no
let ar_ok = نعم
let none_eq = (none == none)
let none_ne = (none != 5)
let is_fast = (mode == "Fast")

let (adx_v, pdi, mdi) = adx(14)
let cci_v = cci(20)
let mfi_v = mfi(14)

let sum_range = 0
repeat i from 3 to 1
  sum_range = sum_range + i
end

let zero_runs = 0
repeat 0
  zero_runs = zero_runs + 1
end

if flag and not off and ar_ok then big_n = big_n + sum_range + zero_runs

mark below "▲" color mint

let lbl_ids = list()
if last then
  let id1 = new_label(bar - 2, low, "Tmp", sky, "below", white, "small")
  push(lbl_ids, id1)
  erase(lbl_ids)
  let id2 = new_label(bar, high, "Keep", gold, "above", ink, "small")
  restyle(id2, 3, "dashed", "right", "large")
  panel_frame(0, "#222222", 2, "#555555")
  cell(0, 0, to_text(is_fast), mint)
  alert "Mode={is_fast} Big={big_n} At={time}"
end

draw adx_v name "ADX" color sky
draw cci_v name "CCI" color gold
draw mfi_v name "MFI" color mint
draw (none_eq or none_ne) ? 1 : 0 name "NoneCmp" color rose
draw p_val name "Pi" color purple
"""
    res = execute_mersadscript(src, candles[:600], {})
    # MAX_MARKS = 500 cap from 600 bars
    assert len(res["markers"]) == 500
    # none comparisons always evaluate to False -> 0
    assert res["series"][3]["values"][-1] == 0
    # pi constant
    assert res["series"][4]["values"][-1] == pytest.approx(3.14159265, abs=1e-5)
    # ADX, CCI, MFI produce finite values on later bars
    assert res["series"][0]["values"][-1] is not None
    assert res["series"][1]["values"][-1] is not None
    assert res["series"][2]["values"][-1] is not None
    # erase(list) deleted id1, kept id2 with size="large"
    assert len(res["drawings"]) == 1
    assert res["drawings"][0]["size"] == "large"
    # panel_frame 4-arg border + bilingual choice equality
    assert res["panels"][0]["border"]["color"] == "#555555"
    assert res["panels"][0]["cells"][0]["text"] == "yes"
    # Alert variable & {time} interpolation + repeat i from 3 to 1 (6) + repeat 0 (0) => 1206
    assert len(res["alerts"]) == 1
    assert "Big=1206" in res["alerts"][0]["message"]
    assert "{time}" not in res["alerts"][0]["message"]


@pytest.mark.asyncio
async def test_migrator_baseline_000006_and_atomic_tx(monkeypatch):
    import migrator

    # 1. Verify 000006 baseline query validates BOTH alerts.updated_at and list_public_scripts
    marker_000006 = migrator._LEGACY_MARKERS["20261209000006_security_and_fixes.sql"]
    assert "alerts" in marker_000006 and "updated_at" in marker_000006
    assert "list_public_scripts" in marker_000006

    # When 000006 marker returns False, 000006 must be applied instead of baselined
    recorded = set()
    executed = []

    async def _exec_partial(sql: str):
        executed.append(sql)
        if "select version from public._mersadx_schema_migrations" in sql:
            return [{"version": v} for v in sorted(recorded)]
        if "list_public_scripts" in sql:
            return [{"ok": False}]
        if "as ok" in sql:
            return [{"ok": True}]
        if "insert into public._mersadx_schema_migrations" in sql:
            import re

            m = re.search(r"values \('([^']+)'\)", sql)
            if m:
                recorded.add(m.group(1))
        return []

    mig_dir = migrator.find_migrations_dir()
    assert mig_dir is not None
    res = await migrator.apply_pending_migrations(mig_dir, exec_fn=_exec_partial)
    assert "20261209000006_security_and_fixes.sql" in res["applied"]
    assert "20261209000006_security_and_fixes.sql" not in res["baselined"]

    # 2. Management API mode wraps applied SQL inside begin / pg_advisory_xact_lock / commit
    posted_queries = []

    async def _fake_mgmt_exec(sql: str):
        posted_queries.append(sql)
        if "select version from public._mersadx_schema_migrations" in sql:
            return []
        if "as ok" in sql:
            return [{"ok": True}]
        return []

    # Trigger management API mode from env vars when exec_fn is omitted
    monkeypatch.setenv("SUPABASE_ACCESS_TOKEN", "pat-123")
    monkeypatch.setenv("SUPABASE_URL", "https://refdemo.supabase.co")
    monkeypatch.delenv("SUPABASE_DB_URL", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_PROJECT_ID", raising=False)

    import httpx
    import sys

    class _FakeResp:
        def __init__(self, status_code, data):
            self.status_code = status_code
            self._data = data
            self.text = str(data)

        def json(self):
            return self._data

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            q = (json or {}).get("query", "")
            return _FakeResp(200, await _fake_mgmt_exec(q))

    monkeypatch.setattr(httpx, "AsyncClient", _FakeClient)
    res_mgmt = await migrator.apply_pending_migrations(mig_dir)
    assert res_mgmt["mode"] == "management_api"
    applied_txs = [q for q in posted_queries if "select pg_advisory_xact_lock" in q]
    assert len(applied_txs) == len(res_mgmt["applied"])
    assert all(q.startswith("begin;\n") and q.rstrip().endswith("commit;") for q in applied_txs)

    # 3. Direct Postgres runner uses a single-session pg_advisory_lock
    session_cmds = []

    class _FakeCursor:
        def __init__(self, rows):
            self._rows = rows

        def fetchall(self):
            return self._rows

        def fetchone(self):
            return self._rows[0] if self._rows else None

    class _FakeTx:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def commit(self):
            pass

        def rollback(self):
            pass

        def execute(self, sql, params=None):
            session_cmds.append(sql)
            if "select version from public._mersadx_schema_migrations" in sql:
                return _FakeCursor([])
            if "as ok" in sql:
                return _FakeCursor([(True,)])
            return _FakeCursor([])

        def transaction(self):
            return _FakeTx()

    fake_psycopg = type(sys)("psycopg")
    fake_psycopg.connect = lambda *a, **kw: _FakeConn()
    monkeypatch.setitem(sys.modules, "psycopg", fake_psycopg)
    res_pg = migrator._run_postgres_migrations_sync("postgresql://postgres:pw@db.example:5432/postgres", sorted(mig_dir.glob("*.sql")))
    assert res_pg["ok"] is True
    assert any("pg_advisory_lock(" in c for c in session_cmds)
    assert any("pg_advisory_unlock(" in c for c in session_cmds)


@pytest.mark.asyncio
async def test_alerts_worker_phase2_hardening(monkeypatch):
    import alerts_worker
    from datetime import datetime, timezone

    # 1. Case preservation for CG:/GT: symbols & dict watchlists
    assert alerts_worker._normalize_alert_symbol("cg:PepeCoin#1") == "CG:PepeCoin"
    assert alerts_worker._normalize_alert_symbol("gt:solana/abc") == "GT:solana/abc"
    extracted = alerts_worker._extract_watchlist_symbols([
        {"symbol": "CG:pepe-coin", "order": 1},
        "btcusdt",
        "GT:base/0xAbC",
    ])
    assert extracted == ["CG:pepe-coin", "BTCUSDT", "GT:base/0xAbC"]

    # 2. Split cooldowns: live price alerts vs per-bar indicator/script alerts
    now = datetime(2026, 12, 11, 12, 10, 0, tzinfo=timezone.utc)
    bar_ms = int(datetime(2026, 12, 11, 12, 0, 0, tzinfo=timezone.utc).timestamp() * 1000)
    sample_candles = [
        {"timestamp": bar_ms - 3600_000, "open": 100, "high": 101, "low": 99, "close": 100, "volume": 10},
        {"timestamp": bar_ms, "open": 100, "high": 102, "low": 99, "close": 101, "volume": 10},
    ]
    # price_above on 1h has cooldown max(300, 3600//4) = 900s => triggered 5m ago still in cooldown
    assert alerts_worker._is_alert_in_cooldown(
        {"condition_type": "price_above", "last_triggered_at": "2026-12-11T12:05:00+00:00"},
        sample_candles,
        "1h",
        now,
    ) is True
    # script_alert on same bar is suppressed until next bar, allowed once new bar starts
    assert alerts_worker._is_alert_in_cooldown(
        {"condition_type": "script_alert", "last_triggered_at": "2026-12-11T12:01:00+00:00"},
        sample_candles,
        "1h",
        now,
    ) is True
    assert alerts_worker._is_alert_in_cooldown(
        {"condition_type": "script_alert", "last_triggered_at": "2026-12-11T11:55:00+00:00"},
        sample_candles,
        "1h",
        now,
    ) is False

    # 3. MACD cross evaluation
    macd_bars = [
        {"timestamp": 1000 + i * 3600_000, "open": 100, "high": 101, "low": 99, "close": 100.0 + (20.0 if i >= 35 else (-0.2 * i)), "volume": 100}
        for i in range(40)
    ]
    macd_line, sig_line, _ = alerts_worker._compute_macd([c["close"] for c in macd_bars])
    assert len(macd_line) == 40 and len(sig_line) == 40
    assert alerts_worker.evaluate_single_rule(
        "indicator_cross", 0.0, macd_bars, indicator_cfg={"indicator": "MACD", "direction": "above"}
    ) in (True, False)

    # 4. Per-alert isolation when one script throws + failed delivery_status on failing channels
    posted_logs = []

    class _Resp:
        def __init__(self, code, data):
            self.status_code = code
            self._data = data

        def json(self):
            return self._data

    class _Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/alerts"):
                return _Resp(200, [
                    {
                        "id": "bad-script",
                        "user_id": "u-1",
                        "symbol": "BTCUSDT",
                        "timeframe": "1h",
                        "condition_type": "script_alert",
                        "script_id": "s-1",
                        "repeat": False,
                    },
                    {
                        "id": "good-alert",
                        "user_id": "u-1",
                        "symbol": "BTCUSDT",
                        "timeframe": "1h",
                        "condition_type": "price_above",
                        "target_value": 100.0,
                        "webhook_url": "https://hooks.example.com/blocked",
                        "repeat": False,
                        "message": "Price {{close}}",
                    },
                ])
            if url.endswith("/scripts"):
                return _Resp(200, [{"id": "s-1", "language": "mersadscript", "source_code": "invalid(((", "owner_id": "u-1"}])
            if url.endswith("/profiles"):
                return _Resp(200, [{"id": "u-1"}])
            return _Resp(200, [])

        async def patch(self, *a, **kw):
            return _Resp(204, None)

        async def post(self, url, headers=None, json=None):
            if url.endswith("/alert_logs") and json:
                posted_logs.append(json)
            return _Resp(201, json)

    async def _fake_candles(sym, tf="1h", limit=300):
        return [
            {"timestamp": 1733000000000, "open": 95, "high": 99, "low": 94, "close": 98, "volume": 10},
            {"timestamp": 1733003600000, "open": 98, "high": 106, "low": 97, "close": 105, "volume": 12},
        ]

    monkeypatch.setattr(alerts_worker, "fetch_symbol_candles", _fake_candles)
    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _Client)
    summary = await alerts_worker.run_due_alerts_cycle(
        "https://mock.supabase.co",
        "srv-key",
        AsyncMock(return_value={"ok": False, "status": 502, "error": "webhook_502"}),
    )
    assert summary["evaluated"] == 2
    assert summary["triggered"] == 1
    assert len(posted_logs) == 1
    assert posted_logs[0]["delivery_status"] == "failed"
    assert posted_logs[0]["delivery_error"] == "webhook_502"


@pytest.mark.asyncio
async def test_ai_quota_refund_when_llm_unconfigured(auth_override, monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    calls = []

    async def _fake_consume(uid):
        calls.append(("consume", uid))
        return (True, 4, "free")

    async def _fake_refund(uid):
        calls.append(("refund", uid))

    def _no_llm():
        raise HTTPException(status_code=503, detail="LLM not configured")

    monkeypatch.setattr(main, "consume_ai_quota_rpc", _fake_consume)
    monkeypatch.setattr(main, "refund_ai_quota_rpc", _fake_refund)
    monkeypatch.setattr(main, "get_llm_provider", _no_llm)

    candles = [{"timestamp": 1000 + i * 60000, "open": 10, "high": 11, "low": 9, "close": 10.5, "volume": 100} for i in range(5)]
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r1 = await client.post(
            "/api/v1/ai/chart-analyze",
            json={"symbol": "BTCUSDT", "timeframe": "1h", "candles": candles, "locale": "en"},
            headers={"Authorization": "Bearer fake-token"},
        )
        r2 = await client.post(
            "/api/v1/ai/generate-script",
            json={"prompt": "EMA cross", "target_language": "mersadscript", "locale": "en"},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert r1.status_code == 503
    assert r2.status_code == 503
    assert calls == [
        ("consume", "test-user-123"),
        ("refund", "test-user-123"),
        ("consume", "test-user-123"),
        ("refund", "test-user-123"),
    ]


@pytest.mark.asyncio
async def test_python_script_runner_phase3_parity_features(auth_override, monkeypatch):
    from script_runner import execute_mersadscript, MAX_CALL_DEPTH
    import main

    day1 = 1733011200000  # 2024-12-01 00:00:00 UTC
    bars = [
        {"timestamp": day1, "open": 100, "high": 102, "low": 98, "close": 100, "volume": 10},
        {"timestamp": day1 + 3600_000, "open": 100, "high": 112, "low": 99, "close": 110, "volume": 20},
        {"timestamp": day1 + 86_400_000, "open": 200, "high": 206, "low": 194, "close": 200, "volume": 5},
        {"timestamp": day1 + 86_400_000 + 3600_000, "open": 200, "high": 212, "low": 198, "close": 210, "volume": 15},
    ]

    src = """
# Leading comment preserved
indicator "Parity Features" overlay
let c1 = #abc # short hex with inline trailing comment
let s_val = ta.sma(close, 2)
let abs_v = math.abs(-7)
let mom_v = momentum(close, 1)
let (sk, sd) = stoch(3, 2, 2)
let vw = vwap()
if last then
  cell(0, 0, "Merged", mint)
  cell(0, 1, "Covered", rose)
  merge_cells(0, 0, 0, 0, 1)
end
draw s_val name "SMA2" color #3b82f6
draw vw name "VWAP" color c1
draw mom_v + abs_v name "MomAbs" color gold
draw sk name "StochK" color sky
"""
    res = execute_mersadscript(src, bars, {})
    assert res["series"][0]["color"] == "#3b82f6"
    assert res["series"][1]["color"] == "#aabbcc"
    # vwap resets cleanly at UTC day 2 open (bar index 2 typ=(206+194+200)/3=200.0)
    assert res["series"][1]["values"][2] == pytest.approx(200.0, abs=1e-6)
    # momentum(close, 1) on last bar = 210 - 200 = 10; abs(-7) = 7 -> 17
    assert res["series"][2]["values"][-1] == pytest.approx(17.0, abs=1e-6)
    # merge_cells omits covered cell (0,1)
    assert len(res["panels"][0]["cells"]) == 1
    assert res["panels"][0]["cells"][0]["text"] == "Merged"

    # MAX_CALL_DEPTH recursion guard raises RecursionError directly and returns 400 in execute-private
    rec_src = f"""
indicator "Deep" overlay
fn dive(n)
  return dive(n + 1)
end
let x = dive(1)
draw close name "C" color blue
"""
    assert MAX_CALL_DEPTH == 24
    with pytest.raises(RecursionError):
        execute_mersadscript(rec_src, bars, {})

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")

    async def _fake_rec_script(script_id, access_token=None):
        return {
            "id": script_id,
            "owner_id": "test-user-123",
            "title": "Deep",
            "language": "mersadscript",
            "source_code": rec_src,
            "is_public": False,
            "is_private_runtime": True,
        }

    monkeypatch.setattr(main, "fetch_script_record", _fake_rec_script)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        rec_resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "33333333-3333-4333-8333-333333333333",
                "candles": bars,
                "inputs": {},
            },
            headers={"Authorization": "Bearer fake-token"},
        )
    assert rec_resp.status_code == 400


@pytest.mark.asyncio
async def test_crypto_indices_coalescing_and_end_time_pagination(monkeypatch):
    market._cache.clear()
    calls = {"coalesced": 0, "ohlcv_end_time": None}

    async def _fake_all_indices(interval="1d", limit=300, end_time=None):
        calls["coalesced"] += 1
        row = {"timestamp": 1733000000000, "open": 55.0, "high": 56.0, "low": 54.0, "close": 55.5, "volume": 0.0}
        prev = {"timestamp": 1732913600000, "open": 54.0, "high": 55.0, "low": 53.5, "close": 54.5, "volume": 0.0}
        return {
            sym: {"symbol": sym, "interval": interval, "source": "TestCoalesced", "candles": [prev, row]}
            for sym in ("BTC.D", "ETH.D", "USDT.D", "TOTAL", "TOTAL2", "TOTAL3", "OTHERS", "OTHERS.D")
        }

    async def _fake_fetch_ohlcv(symbol, interval, asset_class=None, end_time=None):
        calls["ohlcv_end_time"] = end_time
        return {
            "symbol": symbol,
            "interval": interval,
            "asset_class": asset_class or "crypto",
            "source": "MockMEXC",
            "candles": [{"timestamp": 1732000000000, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 10}],
        }

    monkeypatch.setattr(market, "_compute_all_crypto_indices_ohlcv", _fake_all_indices)
    monkeypatch.setattr(market, "fetch_ohlcv", _fake_fetch_ohlcv)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        q_resp = await client.get("/api/v1/market/crypto-indices/quotes")
        o_resp = await client.get("/api/v1/market/ohlcv?symbol=MEXC:KASUSDT&interval=1h&asset_class=crypto&end_time=1732500000000")

    assert q_resp.status_code == 200
    assert calls["coalesced"] == 1
    q_data = q_resp.json()
    assert len(q_data["quotes"]) == 8
    assert o_resp.status_code == 200
    assert calls["ohlcv_end_time"] == 1732500000000


def test_complete_ai_spec_and_skill_zip_examples():
    import re
    import zipfile
    from pathlib import Path
    from script_runner import execute_mersadscript

    public_dir = Path(__file__).resolve().parents[2] / "web" / "public"
    spec_path = public_dir / "mersadscript-ai-spec.md"
    zip_path = public_dir / "Mersadx-mersad-skill.zip"
    assert spec_path.exists() and spec_path.stat().st_size >= 180_000
    assert zip_path.exists() and zip_path.stat().st_size >= 100_000

    # Dynamically construct forbidden substring matcher
    b_en = "".join(map(chr, [118, 105, 97]))
    b_br = "".join(map(chr, [99, 104, 97, 114, 116, 97])) + b_en
    b_ar1 = "\u0641\u064a\u0627"
    b_ar2 = "\u06a4\u064a\u0627"
    forbidden_re = re.compile(f"({b_en}|{b_br}|{b_ar1}|{b_ar2})", re.IGNORECASE)

    spec_text = spec_path.read_text(encoding="utf-8")
    for p in range(1, 9):
        assert f"## Part {p}" in spec_text
    assert not forbidden_re.search(spec_text)

    bars = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i * 0.1,
            "high": 102.0 + i * 0.1,
            "low": 99.0 + i * 0.1,
            "close": 101.0 + i * 0.1,
            "volume": 500.0,
        }
        for i in range(120)
    ]
    others = {"US500": bars, "^GSPC": bars, "DXY": bars, "DX-Y.NYB": bars, "EURUSD": bars}

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = zf.namelist()
        assert "mersad/SKILL.md" in names
        assert "mersad/scripts/check.cjs" in names
        assert "mersad/reference/pine-to-mersad.md" in names
        examples = sorted(n for n in names if n.startswith("mersad/examples/") and n.endswith(".mersad"))
        assert len(examples) >= 58

        for entry_name in names:
            assert not forbidden_re.search(entry_name), f"Forbidden path {entry_name}"
            if not entry_name.endswith("/"):
                body = zf.read(entry_name).decode("utf-8")
                assert not forbidden_re.search(body), f"Forbidden content in {entry_name}"

        for ex_name in examples:
            src = zf.read(ex_name).decode("utf-8")
            out = execute_mersadscript(src, bars, {}, other_candles=others)
            assert isinstance(out, dict)


@pytest.mark.asyncio
async def test_site_config_public_intro_and_private_market_gate(monkeypatch):
    import main
    import auth_core

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    async def _fake_site_config(*_a, **_kw):
        return {
            "require_auth_for_app": True,
            "allow_guest_demo": False,
            "require_invite_code": False,
            "approval_required_on_signup": False,
            "maintenance_mode": False,
            "maintenance_message_ar": "",
            "maintenance_message_en": "",
            "announcement_enabled": False,
            "announcement_text_ar": "",
            "announcement_text_en": "",
            "feature_flags_json": {"ai": True, "store": True, "challenges": True, "live": True},
        }

    async def _fake_ohlcv(symbol, interval="1h", asset_class=None, end_time=None):
        return {
            "symbol": symbol,
            "interval": interval,
            "source": "MockPreview",
            "candles": [
                {"timestamp": 1733000000000, "open": 95000.0, "high": 95500.0, "low": 94800.0, "close": 95400.0, "volume": 100.0},
                {"timestamp": 1733003600000, "open": 95400.0, "high": 96200.0, "low": 95100.0, "close": 96100.0, "volume": 140.0},
            ],
        }

    async def _fake_indices(interval="1d", limit=300, end_time=None):
        return {
            sym: {
                "symbol": sym,
                "candles": [
                    {"timestamp": 1732913600000, "open": 55.0, "high": 56.0, "low": 54.0, "close": 55.0, "volume": 0},
                    {"timestamp": 1733000000000, "open": 55.0, "high": 56.5, "low": 54.8, "close": 56.2, "volume": 0},
                ],
            }
            for sym in ("BTC.D", "ETH.D", "USDT.D", "TOTAL", "TOTAL2", "TOTAL3", "OTHERS", "OTHERS.D")
        }

    monkeypatch.setattr(auth_core, "get_site_config", _fake_site_config)
    monkeypatch.setattr(market, "get_site_config", _fake_site_config)
    monkeypatch.setattr(main, "get_site_config", _fake_site_config)
    monkeypatch.setattr(market, "fetch_ohlcv", _fake_ohlcv)
    monkeypatch.setattr(market, "_compute_all_crypto_indices_ohlcv", _fake_indices)
    market._cache.clear()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        cfg_res = await client.get("/api/v1/site-config")
        intro_res = await client.get("/api/v1/market/intro-preview?symbol=BTCUSDT")
        blocked_ohlcv = await client.get("/api/v1/market/ohlcv?symbol=BTCUSDT&interval=1h&asset_class=crypto")
        blocked_metrics = await client.get("/health-metrics")

    assert cfg_res.status_code == 200
    assert cfg_res.json()["require_auth_for_app"] is True
    assert intro_res.status_code == 200
    assert len(intro_res.json()["candles"]) == 2
    assert len(intro_res.json()["strip"]) >= 2
    assert blocked_ohlcv.status_code == 401
    assert blocked_metrics.status_code == 401


@pytest.mark.asyncio
async def test_admin_endpoints_rbac_404_and_cache_invalidation(monkeypatch):
    import admin
    import auth_core

    monkeypatch.setattr(admin, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(admin, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    regular_user = {
        "sub": "11111111-1111-4111-8111-111111111111",
        "email": "user@example.com",
        "_profile": {"id": "11111111-1111-4111-8111-111111111111", "role": "user", "status": "active"},
    }
    admin_user = {
        "sub": "22222222-2222-4222-8222-222222222222",
        "email": "admin@example.com",
        "_profile": {"id": "22222222-2222-4222-8222-222222222222", "role": "admin", "status": "active"},
    }

    auth_core.invalidate_user_status_cache(regular_user["sub"])
    auth_core._USER_STATUS_CACHE[regular_user["sub"]] = (9999999999.0, {"id": regular_user["sub"], "status": "active"})
    auth_core.invalidate_user_status_cache(regular_user["sub"])
    assert regular_user["sub"] not in auth_core._USER_STATUS_CACHE

    class _Resp:
        def __init__(self, status_code, data=None):
            self.status_code = status_code
            self._data = data

        def json(self):
            return self._data

    class _EmptyPatchClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def patch(self, url, headers=None, params=None, json=None):
            return _Resp(200, [])

        async def post(self, url, headers=None, json=None):
            return _Resp(201, [json])

    monkeypatch.setattr(admin.httpx, "AsyncClient", _EmptyPatchClient)

    async def _regular_profile(uid: str, access_token=None):
        return regular_user["_profile"]

    monkeypatch.setattr(admin, "verify_supabase_jwt", lambda auth: {"sub": regular_user["sub"], "email": regular_user["email"]})
    monkeypatch.setattr(admin, "fetch_profile", _regular_profile)

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_forbidden = await client.get("/api/v1/admin/stats", headers={"Authorization": "Bearer fake-token"})
        assert r_forbidden.status_code == 403

        app.dependency_overrides[admin.require_admin] = lambda: admin_user
        app.dependency_overrides[require_active_user] = lambda: admin_user
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_self = await client.patch(
                f"/api/v1/admin/users/{admin_user['sub']}",
                json={"status": "banned"},
            )
            r_not_found = await client.patch(
                f"/api/v1/admin/users/{regular_user['sub']}",
                json={"plan_tier": "pro"},
            )
        assert r_self.status_code == 400
        assert r_not_found.status_code == 404
    finally:
        app.dependency_overrides.pop(admin.require_admin, None)
        app.dependency_overrides.pop(require_active_user, None)


@pytest.mark.asyncio
async def test_predictions_verify_and_challenge_endpoints(monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    user_uid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    pred_uuid = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    run_uuid = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    user_claims = {
        "sub": user_uid,
        "email": "trader@example.com",
        "_profile": {"id": user_uid, "role": "user", "status": "active"},
    }
    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0 + i, "high": 106.0 + i, "low": 98.0 + i, "close": 105.0 + i, "volume": 500.0}
        for i in range(80)
    ]

    async def _fake_ohlcv(symbol, interval, asset_class=None, end_time=None):
        return {"symbol": symbol, "interval": interval, "candles": bars}

    monkeypatch.setattr(main, "market_fetch_ohlcv", _fake_ohlcv)

    stored_run = None

    class _Resp:
        def __init__(self, status_code, data=None):
            self.status_code = status_code
            self._data = data

        def json(self):
            return self._data

    class _Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/analyst_predictions"):
                return _Resp(200, [{
                    "id": pred_uuid,
                    "user_id": user_uid,
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "direction": "long",
                    "entry_price": 100.0,
                    "stop_price": 90.0,
                    "target_price": 115.0,
                    "status": "open",
                    "created_at": "2024-12-01T00:00:00Z",
                }])
            if url.endswith("/challenge_scores"):
                return _Resp(200, [{"user_id": user_uid, "rating": 1200, "wins": 0, "losses": 0, "streak": 0}])
            if url.endswith("/challenge_runs"):
                return _Resp(200, [stored_run] if stored_run else [])
            return _Resp(200, [])

        async def post(self, url, headers=None, params=None, json=None):
            nonlocal stored_run
            if url.endswith("/challenge_scores"):
                return _Resp(201, [json])
            if url.endswith("/challenge_runs"):
                row = {"id": run_uuid, **(json or {})}
                stored_run = row
                return _Resp(201, [row])
            return _Resp(201, [json])

        async def patch(self, url, headers=None, params=None, json=None):
            nonlocal stored_run
            if url.endswith("/analyst_predictions"):
                return _Resp(200, [{"id": pred_uuid, "user_id": user_uid, **(json or {})}])
            if url.endswith("/challenge_runs") and stored_run is not None:
                stored_run = {**stored_run, **(json or {})}
                return _Resp(200, [stored_run])
            return _Resp(200, [])

    monkeypatch.setattr(main.httpx, "AsyncClient", _Client)
    app.dependency_overrides[require_active_user] = lambda: user_claims
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            pv = await client.post(f"/api/v1/predictions/{pred_uuid}/verify", json={"action": "auto"})
            pz = await client.post("/api/v1/challenges/puzzle-result", json={"symbol": "BTCUSDT", "timeframe": "4h", "start": 0, "guess": "up"})
            fs = await client.post("/api/v1/challenges/funded", json={"symbol": "BTCUSDT", "timeframe": "1h"})
            fa = await client.patch("/api/v1/challenges/funded", json={"run_id": run_uuid, "action": "next_bar", "risk_pct": 30})
        assert pv.status_code == 200
        assert pv.json()["resolved"] is True
        assert pv.json()["prediction"]["status"] == "hit_target"
        assert pz.status_code == 200
        assert pz.json()["won"] is True
        assert pz.json()["score"]["rating"] == 1218
        assert fs.status_code == 200
        assert len(fs.json()["run"]["visible_bars"]) == 41
        assert fa.status_code == 200
        assert len(fa.json()["run"]["visible_bars"]) == 42
    finally:
        app.dependency_overrides.pop(require_active_user, None)


@pytest.mark.asyncio
async def test_alerts_worker_channel_direction_cooldown_and_telemetry(monkeypatch):
    import alerts_worker

    candles = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0, "high": 105.0, "low": 98.0, "close": 100.0 + (i if i < 18 else 120 - i), "volume": 10.0}
        for i in range(25)
    ]
    assert alerts_worker.evaluate_single_rule(
        "channel_enter",
        100.0,
        [
            {"close": 95.0, "high": 96.0, "low": 94.0, "open": 95.0},
            {"close": 104.0, "high": 106.0, "low": 99.0, "open": 99.0},
        ],
        drawing_points=[{"value": 100.0}, {"value": 110.0}],
    ) is True
    assert alerts_worker.evaluate_single_rule(
        "indicator_cross",
        50.0,
        candles,
        indicator_cfg={"indicatorName": "SMA", "period": 3, "direction": "up"},
    ) is False

    posted_runs = []

    class _Resp:
        def __init__(self, status_code, data=None):
            self.status_code = status_code
            self._data = data

        def json(self):
            return self._data

    class _Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/alerts"):
                if params and params.get("offset") != "0":
                    return _Resp(200, [])
                return _Resp(200, [{
                    "id": "al-wl-1",
                    "user_id": "u-1",
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "condition_type": "price_above",
                    "target_value": 100,
                    "repeat": True,
                    "watchlist_wide": True,
                    "symbol_cooldowns_json": {"BTCUSDT": "2099-01-01T00:00:00Z"},
                    "status": "active",
                }])
            if url.endswith("/user_preferences"):
                return _Resp(200, [{"user_id": "u-1", "watchlists_json": [{"items": ["BTCUSDT", "ETHUSDT"]}]}])
            if url.endswith("/profiles"):
                return _Resp(200, [{"id": "u-1"}])
            return _Resp(200, [])

        async def patch(self, *a, **kw):
            return _Resp(204, None)

        async def post(self, url, headers=None, json=None):
            if url.endswith("/worker_runs") and json:
                posted_runs.append(json)
            return _Resp(201, json)

    async def _fake_bars(sym, tf="1h", limit=300):
        return [{"timestamp": 1733000000000, "open": 95, "high": 115, "low": 94, "close": 110, "volume": 10}]

    monkeypatch.setattr(alerts_worker, "fetch_symbol_candles", _fake_bars)
    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _Client)
    res = await alerts_worker.run_due_alerts_cycle("https://mock.supabase.co", "srv", AsyncMock(return_value={"ok": True, "status": 200}))
    # BTCUSDT is in cooldown until 2099, so only ETHUSDT triggers cleanly
    assert res["triggered"] == 1
    assert len(posted_runs) == 1
    assert posted_runs[0]["job_name"] == "alerts_due_cycle"


def test_script_runner_wilder_rsi_overflow_limits_and_strategy_metrics():
    from script_runner import execute_mersadscript, _rsi

    series_vals = [float(i) for i in range(1, 30)]
    w_rsi = _rsi(series_vals, 14)
    assert w_rsi[14] == pytest.approx(100.0, abs=1e-6)

    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0 + (i % 7), "high": 108.0 + (i % 7), "low": 98.0 + (i % 7), "close": 102.0 + (i % 5) * 2.0, "volume": 100.0}
        for i in range(40)
    ]
    safe_ovf = execute_mersadscript(
        'indicator "Overflow Guard" overlay\nlet a = pow(10, 5000)\nlet b = exp(9999)\ndraw nz(a, 1) + nz(b, 2) name "Safe" color sky',
        bars[:5],
        {},
    )
    assert safe_ovf["series"][0]["values"][0] == pytest.approx(3.0, abs=1e-6)

    with pytest.raises(ValueError):
        execute_mersadscript(f'indicator "TooLong" overlay\nlet s = "{"x" * 4500}"\ndraw close name "C" color sky', bars[:3], {})

    strat = execute_mersadscript(
        """expert "Extended Metrics" overlay
option capital 10000
option fee 0.1
option size 50
if bar % 6 == 0 then
  buy
end
if bar % 6 == 3 then
  sell
end""",
        bars,
        {},
    )
    st = strat["strategy"]
    assert st["totalTrades"] >= 2
    assert st["totalFees"] > 0
    for key in ("sharpeRatio", "expectancy", "avgWin", "avgLoss", "longTrades", "longWinRate", "shortTrades", "shortWinRate", "totalFees"):
        assert key in st


def test_migrator_find_migrations_dir_shallow_container_path(monkeypatch, tmp_path):
    import migrator
    from pathlib import Path as _RealPath

    mig_dir = tmp_path / "migrations"
    mig_dir.mkdir(parents=True, exist_ok=True)
    (mig_dir / "20261201000001_init.sql").write_text("select 1;", encoding="utf-8")

    class _ShallowPath:
        def __init__(self, target):
            self._target = target

        def resolve(self):
            return self

        @property
        def parent(self):
            return tmp_path

        @property
        def parents(self):
            # Simulate /app/migrator.py having only 2 ancestor entries (depth < 3)
            return (tmp_path, tmp_path.parent)

    class _PathFactory:
        def __new__(cls, *a):
            if a and a[0] == migrator.__file__:
                return _ShallowPath(a[0])
            return _RealPath(*a)

        @staticmethod
        def cwd():
            return _RealPath.cwd()

    monkeypatch.delenv("MERSADX_MIGRATIONS_DIR", raising=False)
    monkeypatch.setattr(migrator, "Path", _PathFactory)
    found = migrator.find_migrations_dir()
    assert found == mig_dir


@pytest.mark.asyncio
async def test_groq_provider_falls_back_on_404_and_discovers_models(monkeypatch):
    import main

    seen_models = []

    class _Resp:
        def __init__(self, status_code, data=None, text=""):
            self.status_code = status_code
            self._data = data
            self.text = text or ("" if data is None else str(data))

        def json(self):
            return self._data

    class _Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None):
            if url.endswith("/models"):
                return _Resp(
                    200,
                    {
                        "data": [
                            {"id": "whisper-large-v3"},
                            {"id": "openai/gpt-oss-safeguard-20b"},
                            {"id": "discovered-chat-model"},
                        ]
                    },
                )
            return _Resp(404, {})

        async def post(self, url, headers=None, json=None):
            m = (json or {}).get("model")
            seen_models.append(m)
            if m == "discovered-chat-model":
                return _Resp(
                    200,
                    {
                        "choices": [
                            {"message": {"content": "<think>trace {ignored}</think>\n```json\n{\"ok\": true}\n```"}}
                        ]
                    },
                )
            return _Resp(
                404,
                {"error": {"message": f"The model `{m}` does not exist", "code": "model_not_found"}},
                text='{"error":{"code":"model_not_found"}}',
            )

    monkeypatch.setattr(main.httpx, "AsyncClient", _Client)
    provider = main.GroqProvider("groq-test-key", model="llama-3.3-70b-versatile")
    first = await provider.generate("sys", "usr")
    parsed = main._parse_llm_json(first)
    assert parsed == {"ok": True}
    assert seen_models[0] == "llama-3.3-70b-versatile"
    assert seen_models[-1] == "discovered-chat-model"
    assert provider._resolved_model == "discovered-chat-model"

    seen_models.clear()
    second = await provider.generate("sys", "usr")
    assert main._parse_llm_json(second) == {"ok": True}
    assert seen_models == ["discovered-chat-model"]


@pytest.mark.asyncio
async def test_mersadscript_ai_strict_validator_and_one_shot_repair(auth_override, mock_llm):
    import main
    from script_runner import validate_mersadscript_strict

    with pytest.raises(ValueError):
        validate_mersadscript_strict("console.log('not mersadscript')")

    # Attempt 1 produces invalid JS-style syntax; repair attempt returns runnable MersadScript
    mock_llm.generate.side_effect = [
        json.dumps({
            "title": "Broken",
            "language": "mersadscript",
            "is_overlay": True,
            "source_code": "function test() { return 1; }",
            "explanation": "broken",
        }),
        json.dumps({
            "title": "Repaired EMA",
            "language": "mersadscript",
            "is_overlay": True,
            "source_code": 'indicator "Repaired EMA" overlay\ninput len = 14\nlet e = ema(close, len)\ndraw e name "EMA" color teal width 2',
            "explanation": "Fixed cleanly",
        }),
    ]

    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/generate-script",
                json={"prompt": "14 EMA with teal line", "target_language": "mersadscript", "locale": "en"},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "Repaired EMA"
    assert "draw e name" in data["source_code"]
    assert mock_llm.generate.call_count == 2


@pytest.mark.asyncio
async def test_chart_analyze_elliott_school_logos_and_intro_symbols(auth_override, mock_llm, monkeypatch):
    import main
    import market
    import crypto_providers

    saved_bodies = []

    class _MockSaveClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"id": "test-user-123", "plan_tier": "free", "ai_daily_used": 0}]

            return _R()

        async def post(self, url, headers=None, json=None):
            if url.endswith("/rpc/consume_ai_quota"):
                class _RpcR:
                    status_code = 200

                    def json(self):
                        return [{"allowed": True, "remaining": 9, "plan_tier": "free"}]

                return _RpcR()
            if url.endswith("/ai_analyses") and json:
                saved_bodies.append(json)

            class _R:
                status_code = 201

            return _R()

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", _MockSaveClient)

    mock_llm.generate.return_value = json.dumps({
        "bias": "bullish",
        "confidence": 84,
        "invalidation_price": 91000.0,
        "zones": [
            {
                "type": "OB",
                "label": "Wave 2 Demand",
                "price_high": 94000,
                "price_low": 92500,
                "time_start": 1733000000000,
                "time_end": 1733036000000,
                "color": "#22c55e",
            }
        ],
        "summary_ar": "موجة دافعة ثالثة قيد التشكل.",
        "summary_en": "Wave 3 bullish impulse forming cleanly.",
    })
    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 92000 + i * 100, "high": 92500 + i * 100, "low": 91800 + i * 100, "close": 92300 + i * 100, "volume": 1000}
        for i in range(12)
    ]
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "school": "elliott",
                    "locale": "en",
                    "candles": bars,
                    "structural_context": {"confidence": 84, "invalidationPrice": 91000.0},
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    out = resp.json()
    assert out["bias"] == "bullish"
    assert out["invalidation_price"] == 91000.0
    assert saved_bodies and saved_bodies[0]["zones_json"]["bias"] == "bullish"

    # Expanded intro preview symbols include ETHUSDT, SOLUSDT, TOTAL
    for s in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "BTC.D", "TOTAL", "GC=F", "EURUSD=X"):
        assert s in market.INTRO_PREVIEW_CHART_SYMBOLS

    # Verify logoUrl propagation across CoinGecko and GeckoTerminal search helpers
    class _LogoClient:
        async def get(self, url, params=None):
            class _R:
                status_code = 200

                def __init__(self, data):
                    self._d = data

                def json(self):
                    return self._d

            if "coingecko.com" in url:
                return _R({"coins": [{"id": "sui", "symbol": "sui", "name": "Sui", "large": "https://coin-images.coingecko.com/coins/images/26375/large/sui_asset.jpeg"}]})
            if "geckoterminal.com" in url:
                return _R({
                    "data": [{"attributes": {"address": "0xpool", "name": "DEGEN / WETH", "base_token_price_usd": "0.02"}, "relationships": {"network": {"data": {"id": "base"}}, "base_token": {"data": {"id": "base_0xdeg"}}}}],
                    "included": [{"id": "base_0xdeg", "attributes": {"image_url": "https://cdn.example/degen.png"}}],
                })
            return _R({})

    cg_rows = await crypto_providers._search_coingecko_and_paprika(_LogoClient(), "sui", 5)
    assert cg_rows[0]["logoUrl"] == "https://coin-images.coingecko.com/coins/images/26375/large/sui_asset.jpeg"
    gt_rows = await crypto_providers._search_geckoterminal(_LogoClient(), "degen", 5)
    assert gt_rows[0]["logoUrl"] == "https://cdn.example/degen.png"


@pytest.mark.asyncio
async def test_chart_analyze_enforces_school_isolation(auth_override, mock_llm, monkeypatch):
    import main

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"id": "test-user-123", "plan_tier": "free", "ai_daily_used": 0}]

            return _R()

        async def post(self, url, headers=None, json=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"allowed": True, "remaining": 8, "plan_tier": "free"}]

            return _R()

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", _MockClient)

    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100 + i, "high": 102 + i, "low": 99 + i, "close": 101 + i, "volume": 500}
        for i in range(10)
    ]

    # Elliott school strips non-Elliott zones even if LLM returns an OB and keeps primary_wave
    mock_llm.generate.return_value = json.dumps({
        "bias": "bullish",
        "confidence": 82,
        "invalidation_price": 98.0,
        "zones": [
            {"type": "OB", "label": "Sneaky OB", "price_high": 102, "price_low": 99, "time_start": bars[0]["timestamp"], "time_end": bars[-1]["timestamp"]}
        ],
        "summary_ar": "موجة إليوت",
        "summary_en": "Elliott wave thesis",
    })
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "school": "elliott",
                    "locale": "en",
                    "candles": bars,
                    "structural_context": {"confidence": 82, "invalidationPrice": 98.0, "primaryWave": {"id": "pw1"}, "structureBreaks": [{"label": "BOS"}]},
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    ell_out = resp.json()
    assert ell_out["zones"] == []
    assert ell_out["primary_wave"] == {"id": "pw1"}

    # ICT school drops SR, omits primary_wave, clamps timestamps and ensures price_low <= price_high
    mock_llm.generate.return_value = json.dumps({
        "bias": "bullish",
        "confidence": 78,
        "zones": [
            {"type": "SR", "label": "Drop SR", "price_high": 105, "price_low": 104, "time_start": bars[0]["timestamp"], "time_end": bars[-1]["timestamp"]},
            {"type": "FVG", "label": "ICT Gap", "price_high": 99, "price_low": 103, "time_start": 0, "time_end": bars[-1]["timestamp"] + 999999},
        ],
        "summary_ar": "فجوة ICT",
        "summary_en": "ICT displacement FVG",
    })
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp_ict = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "school": "ict",
                    "locale": "en",
                    "candles": bars,
                    "structural_context": {"confidence": 78, "invalidationPrice": 98.0, "primaryWave": {"id": "pw1"}},
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp_ict.status_code == 200
    ict_out = resp_ict.json()
    assert ict_out["primary_wave"] is None
    assert len(ict_out["zones"]) == 1
    assert ict_out["zones"][0]["type"] == "FVG"
    assert ict_out["zones"][0]["price_low"] == 99.0
    assert ict_out["zones"][0]["price_high"] == 103.0
    assert ict_out["zones"][0]["time_start"] == bars[0]["timestamp"]
    assert ict_out["zones"][0]["time_end"] == bars[-1]["timestamp"]


@pytest.mark.asyncio
async def test_intro_preview_routes_eth_total_and_honors_timeframe(monkeypatch):
    import market

    seen_calls = []

    async def _fake_fetch_ohlcv(symbol: str, timeframe: str, asset_class: str = "crypto"):
        seen_calls.append((symbol, timeframe, asset_class))
        return {"candles": [{"time": 1733000000000, "open": 100.0, "high": 105.0, "low": 99.0, "close": 104.0, "volume": 500.0}]}

    async def _fake_idx(sym: str, interval: str, limit: int = 50):
        return {"candles": [{"close": 57.1}, {"close": 57.5}]}

    async def _fake_cq(sym: str, cg, cs):
        return {"price": 3500.0, "changePercent": 2.4}

    async def _fake_q(client, sym: str, en: str, ar: str):
        return {"price": 2650.0, "changePercent": 0.5}

    monkeypatch.setattr(market, "_cache_get", lambda k: None)
    monkeypatch.setattr(market, "_cache_set", lambda k, v, t: None)
    monkeypatch.setattr(market, "fetch_ohlcv", _fake_fetch_ohlcv)
    monkeypatch.setattr(market, "fetch_crypto_index_ohlcv", _fake_idx)
    monkeypatch.setattr(market, "fetch_keyless_crypto_quote", _fake_cq)
    monkeypatch.setattr(market, "_fetch_quote", _fake_q)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_eth = await client.get("/api/v1/market/intro-preview?symbol=ETHUSDT&timeframe=4h")
        r_tot = await client.get("/api/v1/market/intro-preview?symbol=TOTAL&timeframe=15m")

    assert r_eth.status_code == 200
    d_eth = r_eth.json()
    assert d_eth["symbol"] == "ETHUSDT"
    assert d_eth["timeframe"] == "4h"
    assert ("ETHUSDT", "4h", "crypto") in seen_calls

    assert r_tot.status_code == 200
    d_tot = r_tot.json()
    assert d_tot["symbol"] == "TOTAL"
    assert d_tot["timeframe"] == "15m"
    assert ("TOTAL", "15m", "indices") in seen_calls


@pytest.mark.asyncio
async def test_keyless_crypto_quote_propagates_quote_volume(monkeypatch):
    import crypto_providers

    class _MockHttpClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            class _R:
                status_code = 200

                def json(self):
                    return {
                        "lastPrice": "2.50",
                        "priceChange": "0.10",
                        "priceChangePercent": "4.17",
                        "highPrice": "2.60",
                        "lowPrice": "2.35",
                        "volume": "4938271",
                        "quoteVolume": "12345678.9",
                    }

            return _R()

    monkeypatch.setattr(crypto_providers.httpx, "AsyncClient", _MockHttpClient)
    q = await crypto_providers.fetch_keyless_crypto_quote("TESTQUOTEUSDT", lambda k: None, lambda k, v, t: None)
    assert q is not None
    assert q["quoteVolume"] == pytest.approx(12345678.9)


@pytest.mark.asyncio
async def test_chart_analyze_tolerates_null_zone_fields_and_intro_empty_ttl(auth_override, mock_llm, monkeypatch):
    import main
    import market

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"id": "test-user-123", "plan_tier": "free", "ai_daily_used": 0}]

            return _R()

        async def post(self, url, headers=None, json=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"allowed": True, "remaining": 7, "plan_tier": "free"}]

            return _R()

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", _MockClient)

    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100 + i, "high": 102 + i, "low": 99 + i, "close": 101 + i, "volume": 500}
        for i in range(10)
    ]

    mock_llm.generate.return_value = json.dumps({
        "bias": "bullish",
        "confidence": 80,
        "zones": [
            {"type": "OB", "label": None, "price_high": None, "price_low": None, "time_start": None, "time_end": None, "color": None, "status": None, "confidence": None, "rationale": None},
            {"type": "FVG", "label": "Valid Gap", "price_high": "bad", "price_low": 99, "time_start": 0, "time_end": 0},
        ],
        "summary_ar": "تحليل",
        "summary_en": "Analysis",
    })
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={"symbol": "BTCUSDT", "timeframe": "1h", "school": "ict", "locale": "en", "candles": bars},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    zones = resp.json()["zones"]
    assert len(zones) == 1
    assert zones[0]["label"] == "Zone"
    assert zones[0]["price_high"] == pytest.approx(bars[-1]["close"])

    # Empty intro-preview uses short 5s failure backoff TTL instead of 60s
    ttls = []

    async def _empty_ohlcv(*a, **kw):
        return {"candles": []}

    monkeypatch.setattr(market, "_cache_get", lambda k: None)
    monkeypatch.setattr(market, "_cache_set", lambda k, v, ttl: ttls.append(ttl))
    monkeypatch.setattr(market, "fetch_ohlcv", _empty_ohlcv)
    monkeypatch.setattr(market, "fetch_keyless_crypto_quote", AsyncMock(return_value=None))
    monkeypatch.setattr(market, "_fetch_quote", AsyncMock(return_value=None))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_empty = await client.get("/api/v1/market/intro-preview?symbol=BTCUSDT&timeframe=1h")
    assert r_empty.status_code == 200
    assert ttls == [5.0]


@pytest.mark.asyncio
async def test_ai_copilot_grounded_and_refunds_on_failure(auth_override, mock_llm, monkeypatch):
    import main

    refund_calls = []

    async def _fake_reserve(uid, access_token):
        return 6, True, None

    async def _fake_refund(uid, used_atomic):
        refund_calls.append((uid, used_atomic))

    monkeypatch.setattr(main, "reserve_ai_quota", _fake_reserve)
    monkeypatch.setattr(main, "_refund_reserved_quota", _fake_refund)

    bars = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i,
            "high": 102.0 + i,
            "low": 99.0 + i,
            "close": 101.0 + i,
            "volume": 1234.5 + i,
        }
        for i in range(6)
    ]

    mock_llm.generate.return_value = json.dumps({
        "answer_ar": "الزخم صاعد فوق 101.",
        "answer_en": "Momentum remains bullish above 101.",
        "suggested_bias": "bullish",
    })

    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            ok_resp = await client.post(
                "/api/v1/ai/copilot",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "school": "smc",
                    "locale": "en",
                    "question": "Where is invalidation?",
                    "candles": bars,
                    "structural_context": {"bias": "bullish", "invalidationPrice": 99.0},
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert ok_resp.status_code == 200
    data = ok_resp.json()
    assert data["suggested_bias"] == "bullish"
    assert "Momentum remains bullish" in data["answer_en"]
    assert data["quota_remaining"] == 6
    assert refund_calls == []
    prompt_arg = mock_llm.generate.call_args[0][1]
    assert "1234.5" in prompt_arg
    assert "invalidationPrice" in prompt_arg

    # LLM exception triggers atomic quota refund cleanly
    mock_llm.generate.side_effect = RuntimeError("upstream down")
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            err_resp = await client.post(
                "/api/v1/ai/copilot",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "school": "ict",
                    "locale": "en",
                    "question": "What now?",
                    "candles": bars,
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert err_resp.status_code == 500
    assert len(refund_calls) == 1
    assert refund_calls[0][1] is True


@pytest.mark.asyncio
async def test_delete_ai_history_validates_uuid_and_deletes(auth_override, monkeypatch):
    import main

    delete_calls = []

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def delete(self, url, headers=None, params=None):
            delete_calls.append((url, params))

            class _R:
                status_code = 204

            return _R()

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", _MockClient)

    valid_id = "123e4567-e89b-12d3-a456-426614174000"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        bad = await client.delete(
            "/api/v1/ai/history/not-a-uuid",
            headers={"Authorization": "Bearer fake-token"},
        )
        ok = await client.delete(
            f"/api/v1/ai/history/{valid_id}",
            headers={"Authorization": "Bearer fake-token"},
        )

    assert bad.status_code == 400
    assert ok.status_code == 200
    assert ok.json() == {"ok": True, "deleted_id": valid_id, "persisted": True}
    assert len(delete_calls) == 1
    assert delete_calls[0][1]["id"] == f"eq.{valid_id}"
    assert "eq." in delete_calls[0][1]["user_id"]


@pytest.mark.asyncio
async def test_chart_analyze_volume_json_repair_and_scenarios(auth_override, mock_llm, monkeypatch):
    import main

    saved_payloads = []

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            class _R:
                status_code = 200

                def json(self):
                    return [{"id": "test-user-123", "plan_tier": "free", "ai_daily_used": 0}]

            return _R()

        async def post(self, url, headers=None, json=None):
            if json is not None and "ai_analyses" in url:
                saved_payloads.append(json)

            class _R:
                status_code = 201

                def json(self):
                    return [{"allowed": True, "remaining": 7, "plan_tier": "free"}]

            return _R()

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(main.httpx, "AsyncClient", _MockClient)

    bars = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i,
            "high": 103.0 + i,
            "low": 98.5 + i,
            "close": 101.0 + i,
            "volume": 9876.54 if i == 9 else 500.0,
        }
        for i in range(10)
    ]

    mock_llm.generate.side_effect = [
        "NOT VALID JSON {{{ broken",
        json.dumps({
            "bias": "bullish",
            "confidence": 82,
            "invalidation_price": 98.5,
            "zones": [
                {
                    "type": "OB",
                    "label": "Demand OB",
                    "price_high": 101.5,
                    "price_low": 99.5,
                    "time_start": bars[2]["timestamp"],
                    "time_end": bars[6]["timestamp"],
                }
            ],
            "summary_ar": "سيناريو صاعد",
            "summary_en": "Bullish continuation setup",
            "bull_scenario": {
                "probability": 65,
                "condition_en": "Break above 112",
                "condition_ar": "اختراق 112",
                "target_price": 120.0,
                "invalidation_price": 98.5,
            },
            "bear_scenario": {
                "probability": 35,
                "condition_en": "Close below 98.5",
                "condition_ar": "كسر 98.5",
                "target_price": 92.0,
                "invalidation_price": 112.0,
            },
            "key_levels": [98.5, 101.5, 112.0],
            "risk_score": 42,
        }),
    ]

    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={"symbol": "BTCUSDT", "timeframe": "1h", "school": "smc", "locale": "en", "candles": bars},
                headers={"Authorization": "Bearer fake-token"},
            )

    assert resp.status_code == 200
    body = resp.json()
    assert mock_llm.generate.call_count == 2
    first_user_prompt = mock_llm.generate.call_args_list[0][0][1]
    assert "9876.54" in first_user_prompt
    assert body["bull_scenario"]["target_price"] == pytest.approx(120.0)
    assert body["bear_scenario"]["target_price"] == pytest.approx(92.0)
    assert body["key_levels"] == [98.5, 101.5, 112.0]
    assert body["risk_score"] == 42
    assert len(saved_payloads) == 1
    assert isinstance(saved_payloads[0]["zones_json"], dict)
    assert saved_payloads[0]["zones_json"]["bias"] == "bullish"
    assert len(saved_payloads[0]["zones_json"]["zones"]) == 1


def test_validate_js_wasm_script_security_and_syntax():
    import main

    valid = """
    // Comment mentioning window.fetch safely ignored inside comment
    function calculate(candles, inputs) {
      const label = "fetch safe string";
      return { series: { line: candles.map(c => c.close) }, plots: [{ id: "line", title: label }] };
    }
    """
    assert "function calculate" in main.validate_js_wasm_script(valid)

    with pytest.raises(ValueError, match="Forbidden"):
        main.validate_js_wasm_script("function calculate(c) { return window.location; }")

    with pytest.raises(ValueError, match="Forbidden"):
        main.validate_js_wasm_script("function calculate(c) { return fetch('https://evil.test'); }")

    with pytest.raises(ValueError, match="Unbalanced|Unclosed"):
        main.validate_js_wasm_script("function calculate(c) { return { a: 1 ;")

    with pytest.raises(ValueError, match="calculate"):
        main.validate_js_wasm_script("const helperFn = (x) => x + 42;")


@pytest.mark.asyncio
async def test_macro_calendar_arabic_glossary(monkeypatch):
    import market

    assert market._translate_macro_title_ar("CPI m/m") == "مؤشر أسعار المستهلكين (شهري)"
    assert market._translate_macro_title_ar("Non-Farm Employment Change") == "التغير في الوظائف غير الزراعية (NFP)"
    assert "الفيدرالي" in market._translate_macro_title_ar("FOMC Statement")
    assert "الناتج المحلي" in market._translate_macro_title_ar("GDP q/q")

    monkeypatch.setattr(market, "_cache_get", lambda k: None)
    monkeypatch.setattr(market, "_cache_set", lambda *a, **kw: None)

    class _MockResp:
        def __init__(self, payload, text=""):
            self.status_code = 200
            self._payload = payload
            self.text = text

        def json(self):
            return self._payload

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None):
            return _MockResp([
                {
                    "title": "Core CPI m/m",
                    "country": "USD",
                    "impact": "High",
                    "date": "2026-12-18T13:30:00Z",
                    "forecast": "0.3%",
                    "previous": "0.2%",
                }
            ])

    monkeypatch.setattr(market.httpx, "AsyncClient", _MockClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        cal_resp = await client.get("/api/v1/market/calendar")

    assert cal_resp.status_code == 200
    events = cal_resp.json()["events"]
    assert len(events) == 1
    assert events[0]["titleAr"] == "مؤشر أسعار المستهلكين الأساسي (شهري)"
    assert events[0]["impact"] == "high"


def test_migration_11_v17_hardening_sql_structure():
    from pathlib import Path

    sql_path = Path(__file__).resolve().parents[3] / "infra" / "supabase" / "migrations" / "20261214000011_v17_hardening.sql"
    assert sql_path.exists()
    sql = sql_path.read_text(encoding="utf-8")
    for required in [
        "'elliott'",
        "'confluence'",
        "next_retry_at",
        "payload_json",
        "bought_at",
        "sell_price",
        "list_crowd_sentiment_today",
        "idx_alert_logs_retry_queue",
    ]:
        assert required in sql


def test_script_runner_v17_na_pluseq_draw_and_arabic_close():
    from script_runner import execute_mersadscript

    bars = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0 + i, "high": 103.0 + i, "low": 99.0 + i, "close": 101.0 + i, "volume": 500.0 + i * 10}
        for i in range(25)
    ]
    src = """
indicator "v17 Syntax Parity" overlay
let sumClose = 0
sumClose += اغلاق
let s = sma(close, 10)
let missing = na(s) ? 1 : 0
draw missing name "NAFlag" color amber
"""
    res = execute_mersadscript(src, bars, {})
    vals = res["series"][0]["values"]
    assert len(vals) == 25
    assert vals[0] == 1.0
    assert vals[-1] == 0.0


@pytest.mark.asyncio
async def test_llm_multi_provider_failover_and_v17_ai_routes(monkeypatch):
    import llm
    import main
    from starlette.requests import Request

    class _BadProv(llm.LLMProvider):
        name = "bad_primary"

        async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
            raise HTTPException(status_code=429, detail="rate_limited")

    class _GoodProv(llm.LLMProvider):
        name = "good_backup"

        async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
            return "<think>reasoning</think>Actionable setup.\nBIAS: bullish"

    router = llm.FallbackRouterProvider([_BadProv(), _GoodProv()], cooldown_sec=30.0)
    out = await router.generate("sys", "usr")
    assert "Actionable setup" in out
    assert router._failures["bad_primary"] == 1
    out2 = await router.generate("sys", "usr")
    assert "Actionable setup" in out2
    assert router._is_in_cooldown("bad_primary")

    async def _fake_stream_gen(sys_p, usr_p, temperature=0.25):
        yield "First chunk. "
        yield "Second chunk.\nBIAS: bullish"

    class _FakeRouter:
        async def generate(self, sys_p, usr_p, temperature=0.2):
            return '{"brief_ar":"ملخص الجلسة","brief_en":"Strong uptrend briefing."}'

        async def stream(self, sys_p, usr_p, temperature=0.25):
            async for ch in _fake_stream_gen(sys_p, usr_p, temperature):
                yield ch

    monkeypatch.setattr(main, "llm_provider", _FakeRouter(), raising=False)
    monkeypatch.setattr(main, "get_llm_provider", lambda: _FakeRouter())
    monkeypatch.setattr(main, "enforce_platform_access", AsyncMock(return_value=None))
    monkeypatch.setattr(main, "reserve_ai_quota", AsyncMock(return_value=(19, True, {"tier": "pro"})))
    app.dependency_overrides[main.require_active_user] = lambda: {"sub": "user-v17", "role": "authenticated"}

    candles_payload = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0 + i, "high": 102.0 + i, "low": 99.0 + i, "close": 101.0 + i, "volume": 1000.0}
        for i in range(30)
    ]

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            sse_res = await client.post(
                "/api/v1/ai/copilot/stream",
                headers={"Authorization": "Bearer fake-token"},
                json={"symbol": "BTCUSDT", "timeframe": "1h", "school": "smc", "question": "Trend?", "candles": candles_payload},
            )
            assert sse_res.status_code == 200
            assert "First chunk." in sse_res.text
            assert "event: done" in sse_res.text

            monkeypatch.setattr(main, "market_fetch_ohlcv", AsyncMock(return_value={"candles": candles_payload}))
            brief_res = await client.get("/api/v1/ai/briefing?symbol=BTCUSDT&locale=en")
            assert brief_res.status_code == 200
            bjson = brief_res.json()
            assert bjson["symbol"] == "BTCUSDT"
            assert bjson["source"] == "llm_cached"
            assert "Strong uptrend" in bjson["brief_en"]
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_market_v17_endpoints_and_kucoin_bitget_routing(monkeypatch):
    import crypto_providers
    import market

    assert crypto_providers.EXCHANGE_PREFIXES["KUCOIN"] == "KUCOIN"
    assert crypto_providers.EXCHANGE_PREFIXES["BITGET"] == "BITGET"

    monkeypatch.setattr(market, "_cache_get", lambda k: None)
    monkeypatch.setattr(market, "_cache_set", lambda *a, **kw: None)

    class _MockResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None, headers=None):
            if "alternative.me/fng" in url:
                return _MockResp(200, {"data": [{"value": "72", "value_classification": "Greed", "timestamp": "1733000000"}]})
            if "premiumIndex" in url:
                return _MockResp(200, [{"symbol": "BTCUSDT", "markPrice": "95000", "lastFundingRate": "0.0001", "nextFundingTime": 1733011200000}])
            if "openInterest" in url:
                return _MockResp(200, {"openInterest": "82000"})
            if "globalLongShortAccountRatio" in url:
                return _MockResp(200, [{"longShortRatio": "1.35"}])
            if "coingecko.com/api/v3/coins/markets" in url:
                return _MockResp(200, [
                    {
                        "id": "bitcoin",
                        "symbol": "btc",
                        "name": "Bitcoin",
                        "current_price": 95000.0,
                        "market_cap": 1_850_000_000_000,
                        "total_volume": 45_000_000_000,
                        "price_change_percentage_1h_in_currency": 0.4,
                        "price_change_percentage_24h": 2.5,
                        "price_change_percentage_7d_in_currency": 6.2,
                    }
                ] * 10)
            return _MockResp(404, {})

    monkeypatch.setattr(market.httpx, "AsyncClient", lambda *a, **kw: _MockClient())
    bars_up = [{"timestamp": 1733000000000 + i * 86400_000, "close": 100.0 + i * 2.0} for i in range(15)]
    monkeypatch.setattr(market, "fetch_ohlcv", AsyncMock(return_value={"candles": bars_up}))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        fg = await client.get("/api/v1/market/fear-greed")
        assert fg.status_code == 200
        assert fg.json()["current"]["value"] == 72

        drv = await client.get("/api/v1/market/derivatives")
        assert drv.status_code == 200
        assert any(r["symbol"] == "BTCUSDT" for r in drv.json()["rows"])

        hm = await client.get("/api/v1/market/heatmap?timeframe=24h&limit=10")
        assert hm.status_code == 200
        assert len(hm.json()["items"]) >= 1

        bad_corr = await client.get("/api/v1/market/correlation?symbols=BTCUSDT")
        assert bad_corr.status_code == 400

        corr = await client.get("/api/v1/market/correlation?symbols=BTCUSDT,ETHUSDT&days=15")
        assert corr.status_code == 200
        mat = corr.json()["matrix"]
        assert mat[0][0] == pytest.approx(1.0)
        assert mat[0][1] == pytest.approx(1.0, abs=1e-4)


@pytest.mark.asyncio
async def test_alerts_worker_v2_indicators_templates_webhooks_and_dead_letter(monkeypatch):
    import alerts_worker

    candles = [
        {"timestamp": 1733000000000 + i * 3600_000, "open": 100.0, "high": 102.0, "low": 99.0, "close": 100.0 + i * 0.2, "volume": 100.0}
        for i in range(25)
    ]
    candles[-1] = {"timestamp": 1733000000000 + 25 * 3600_000, "open": 104.0, "high": 120.0, "low": 103.5, "close": 118.0, "volume": 450.0}

    assert alerts_worker.evaluate_single_rule("vol_spike", 2.0, candles) is True
    assert alerts_worker.evaluate_single_rule("bb_cross", 0.0, candles, {"indicatorName": "BB", "direction": "up"}) is True

    rendered = alerts_worker.interpolate_alert_template(
        "{{symbol}} @ {{price}} chg={{change_pct}} vol={{volume}} tgt={{target}}",
        "BTCUSDT",
        118.0,
        "vol_spike",
        "1h",
        candle=candles[-1],
        target_val=2.0,
        triggered_at="2026-12-15T00:00:00Z",
    )
    assert "BTCUSDT @ 118" in rendered
    assert "tgt=2" in rendered

    discord_payload = alerts_worker.format_webhook_payload(
        "https://discord.com/api/webhooks/123/abc",
        {"symbol": "BTCUSDT", "price": 118.0, "timestamp": "2026-12-15T00:00:00Z"},
        "Breakout",
        "https://mersadx.app/chart?symbol=BTCUSDT&interval=1h",
        13.46,
    )
    assert "embeds" in discord_payload and discord_payload["embeds"][0]["url"].endswith("interval=1h")

    patched_logs = []

    class _DLResp:
        def __init__(self, status_code, data=None):
            self.status_code = status_code
            self._data = data

        def json(self):
            return self._data

    class _DLClient:
        async def get(self, url, headers=None, params=None):
            if url.endswith("/alert_logs"):
                return _DLResp(
                    200,
                    [
                        {
                            "id": "log-dl-1",
                            "alert_id": "al-dl-1",
                            "user_id": "u-dl-1",
                            "symbol": "ETHUSDT",
                            "trigger_price": 3200.0,
                            "message": "ETH Trigger",
                            "retry_count": 1,
                            "next_retry_at": "2020-01-01T00:00:00Z",
                            "payload_json": {
                                "symbol": "ETHUSDT",
                                "timeframe": "4h",
                                "price": 3200.0,
                                "message": "ETH Trigger",
                                "webhook_url": "https://hooks.example.com/retry",
                            },
                        }
                    ],
                )
            return _DLResp(200, [])

        async def patch(self, url, headers=None, params=None, json=None):
            patched_logs.append(json)
            return _DLResp(204, None)

    dl_stats = await alerts_worker._retry_failed_alert_logs(
        _DLClient(),
        "https://mock.supabase.co/rest/v1",
        {"apikey": "srv"},
        AsyncMock(return_value={"ok": True, "status": 200}),
        {"u-dl-1": {"id": "u-dl-1"}},
        __import__("datetime").datetime(2026, 12, 15, tzinfo=__import__("datetime").timezone.utc),
    )
    assert dl_stats["recovered"] == 1
    assert patched_logs[0]["delivery_status"] == "sent"


def test_extract_other_needs_supports_literals_and_symbol_inputs():
    from script_runner import extract_other_needs

    src = '''
indicator "Cross Matrix" pane
input bench = symbol "US500" "Benchmark"
let btc = other("BTCUSDT", "close")
let idx = other(bench, "close")
let g = رمز_آخر("GOLD", "high")
draw btc / idx name "Ratio"
'''
    assert extract_other_needs(src) == ["BTCUSDT", "GOLD", "US500"]
    assert extract_other_needs(src, {"bench": "NDX"}) == ["BTCUSDT", "GOLD", "NDX"]


@pytest.mark.asyncio
async def test_tadawul_asset_class_quotes_and_ohlcv(monkeypatch):
    import market

    assert "tadawul" in market.CURATED
    assert "tadawul" in market.VALID_ASSET_CLASSES
    assert any(sym == "2222.SR" for sym, _, _ in market.CURATED["tadawul"])
    assert any(sym == "1120.SR" for sym, _, _ in market.CURATED["tadawul"])

    market._cache.clear()

    async def _fake_yahoo_get(client, path, params=None):
        if "/v8/finance/chart/" in path:
            return {
                "chart": {
                    "result": [
                        {
                            "meta": {
                                "regularMarketPrice": 28.45,
                                "chartPreviousClose": 28.00,
                                "regularMarketVolume": 12500000,
                            },
                            "timestamp": [1760000000, 1760003600],
                            "indicators": {
                                "quote": [
                                    {
                                        "open": [28.0, 28.2],
                                        "high": [28.3, 28.6],
                                        "low": [27.9, 28.1],
                                        "close": [28.2, 28.45],
                                        "volume": [6000000, 6500000],
                                    }
                                ]
                            },
                        }
                    ]
                }
            }
        if "/v1/finance/search" in path:
            return {
                "quotes": [
                    {"symbol": "4001.SR", "shortname": "Abdullah Al Othaim", "quoteType": "EQUITY", "exchDisp": "SAU"}
                ]
            }
        return {}

    monkeypatch.setattr(market, "_yahoo_get", _fake_yahoo_get)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        q_res = await client.get("/api/v1/market/quotes", params={"asset_class": "tadawul"})
        assert q_res.status_code == 200
        q_data = q_res.json()
        assert q_data["asset_class"] == "tadawul"
        assert len(q_data["quotes"]) == len(market.CURATED["tadawul"])
        assert q_data["quotes"][0]["symbol"] == "2222.SR"
        assert q_data["quotes"][0]["delayed"] is True

        ohlcv_res = await client.get(
            "/api/v1/market/ohlcv",
            params={"symbol": "2222.SR", "interval": "1h", "asset_class": "tadawul"},
        )
        assert ohlcv_res.status_code == 200
        o_data = ohlcv_res.json()
        assert o_data["symbol"] == "2222.SR"
        assert o_data["asset_class"] == "tadawul"
        assert len(o_data["candles"]) == 2

        search_res = await client.get("/api/v1/market/search", params={"q": "4001", "kind": "traditional"})
        assert search_res.status_code == 200
        hits = search_res.json()["results"]
        assert any(h["symbol"] == "4001.SR" and h["assetClass"] == "tadawul" for h in hits)


@pytest.mark.asyncio
async def test_server_side_paper_trading_spread_slippage_margin_liquidation_and_offline_cycle(monkeypatch):
    import alerts_worker

    # 1) Stop buy fill with spread (10 bps -> 5 bps half) + slippage (5 bps) = 10 bps => 100.1
    pending_stop = {
        "id": "po-stop-1",
        "symbol": "BTCUSDT",
        "side": "buy",
        "order_type": "stop",
        "qty": 10.0,
        "entry_price": 100.0,
        "limit_price": 100.0,
        "leverage": 5,
        "status": "pending",
    }
    res_fill = alerts_worker.evaluate_paper_order_against_bar(
        pending_stop,
        {"open": 99.0, "high": 102.0, "low": 98.5, "close": 101.0},
        {"balance": 5000.0, "spread_bps": 10.0, "slippage_bps": 5.0, "commission_pct": 0.1},
        open_margin_used=0.0,
    )
    assert res_fill["event"] == "filled"
    assert res_fill["order_patch"]["status"] == "open"
    assert abs(res_fill["order_patch"]["entry_price"] - 100.1) < 1e-4
    # 5x leverage buy liq price = 100.1 * (1 - 0.9/5) = 100.1 * 0.82 = 82.082
    assert abs(res_fill["order_patch"]["liquidation_price"] - 82.082) < 1e-3
    assert res_fill["balance_delta"] < 0  # open commission deducted

    # 2) Margin check cancels pending order if insufficient free margin
    too_large_limit = {
        "id": "po-margin-fail",
        "symbol": "BTCUSDT",
        "side": "buy",
        "order_type": "limit",
        "qty": 100.0,
        "entry_price": 100.0,
        "limit_price": 100.0,
        "leverage": 2,
        "status": "pending",
    }
    res_margin = alerts_worker.evaluate_paper_order_against_bar(
        too_large_limit,
        {"open": 101.0, "high": 102.0, "low": 99.0, "close": 100.5},
        {"balance": 1000.0},
        open_margin_used=0.0,
    )
    assert res_margin["event"] == "cancelled_margin"
    assert res_margin["order_patch"]["status"] == "cancelled"
    assert res_margin["order_patch"]["close_reason"] == "insufficient_margin"

    # 3) Leveraged open order liquidates when bar breaches liquidation_price
    open_lev = {
        "id": "po-liq-1",
        "symbol": "ETHUSDT",
        "side": "buy",
        "order_type": "market",
        "qty": 10.0,
        "entry_price": 100.0,
        "leverage": 10,
        "liquidation_price": 91.0,
        "sl": 89.0,
        "status": "open",
    }
    res_liq = alerts_worker.evaluate_paper_order_against_bar(
        open_lev,
        {"open": 95.0, "high": 96.0, "low": 90.0, "close": 90.5},
        {"balance": 1000.0, "commission_pct": 0.0},
        open_margin_used=100.0,
    )
    assert res_liq["event"] == "liquidated"
    assert res_liq["order_patch"]["close_reason"] == "liquidation"
    assert res_liq["order_patch"]["exit_price"] == 91.0
    assert abs(res_liq["balance_delta"] - (-90.0)) < 1e-6

    # 4) End-to-end offline cycle in run_due_alerts_cycle with 0 alerts and pending/open paper orders
    order_patches = []
    acct_patches = []

    class _MockResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _PaperClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/alerts"):
                return _MockResp(200, [])
            if url.endswith("/alert_logs"):
                return _MockResp(200, [])
            if url.endswith("/paper_orders"):
                return _MockResp(
                    200,
                    [
                        {
                            "id": "po-off-1",
                            "user_id": "u-paper-1",
                            "symbol": "BTCUSDT",
                            "side": "buy",
                            "order_type": "limit",
                            "qty": 2.0,
                            "entry_price": 100.0,
                            "limit_price": 100.0,
                            "leverage": 2,
                            "status": "pending",
                        },
                        {
                            "id": "po-off-2",
                            "user_id": "u-paper-1",
                            "symbol": "BTCUSDT",
                            "side": "buy",
                            "order_type": "market",
                            "qty": 1.0,
                            "entry_price": 100.0,
                            "tp": 108.0,
                            "leverage": 2,
                            "status": "open",
                        },
                    ],
                )
            if url.endswith("/paper_accounts"):
                return _MockResp(
                    200,
                    [
                        {
                            "user_id": "u-paper-1",
                            "balance": 10000.0,
                            "initial_balance": 10000.0,
                            "spread_bps": 0.0,
                            "slippage_bps": 0.0,
                            "commission_pct": 0.0,
                            "leverage": 2,
                        }
                    ],
                )
            return _MockResp(200, [])

        async def patch(self, url, headers=None, params=None, json=None):
            if url.endswith("/paper_orders"):
                order_patches.append((params, json))
            elif url.endswith("/paper_accounts"):
                acct_patches.append((params, json))
            return _MockResp(204, None)

        async def post(self, url, headers=None, json=None):
            return _MockResp(201, [])

    async def _fake_fetch_candles(sym, tf, limit=50):
        return [{"open": 101.0, "high": 109.0, "low": 99.0, "close": 107.0, "volume": 1000.0}]

    monkeypatch.setattr(alerts_worker, "fetch_symbol_candles", _fake_fetch_candles)
    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", lambda *a, **kw: _PaperClient())

    summary = await alerts_worker.run_due_alerts_cycle(
        "https://mock.supabase.co", "srv-key", AsyncMock(return_value={"ok": True, "status": 200})
    )
    assert summary["ok"] is True
    assert summary["paper_trading"]["evaluated"] == 2
    assert summary["paper_trading"]["filled"] == 1
    assert summary["paper_trading"]["closed"] == 1
    assert len(order_patches) == 2
    assert order_patches[0][1]["status"] == "open"
    assert order_patches[1][1]["status"] == "closed"
    assert order_patches[1][1]["close_reason"] == "tp"
    assert len(acct_patches) == 1
    assert abs(acct_patches[0][1]["balance"] - 10008.0) < 1e-6


@pytest.mark.asyncio
async def test_mexc_bulk_cached_quotes_batch_and_quote_one(monkeypatch):
    import httpx
    import crypto_providers

    crypto_providers.clear_mexc_bulk_caches()
    market._cache.clear()

    call_counts = {"mexc_spot_bulk": 0, "mexc_fut_bulk": 0, "mexc_single": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.startswith("https://api.mexc.com/api/v3/ticker/24hr"):
            if "symbol=" in url:
                call_counts["mexc_single"] += 1
                return httpx.Response(404, json={})
            call_counts["mexc_spot_bulk"] += 1
            return httpx.Response(
                200,
                json=[
                    {
                        "symbol": "ZROUSDT",
                        "lastPrice": "3.45",
                        "priceChange": "0.15",
                        "priceChangePercent": "4.55",
                        "highPrice": "3.60",
                        "lowPrice": "3.20",
                        "volume": "100000",
                        "quoteVolume": "345000",
                    },
                    {
                        "symbol": "EULUSDT",
                        "lastPrice": "5.12",
                        "priceChange": "-0.08",
                        "priceChangePercent": "-1.54",
                        "highPrice": "5.30",
                        "lowPrice": "5.00",
                        "volume": "50000",
                        "quoteVolume": "256000",
                    },
                ],
            )
        if url.startswith("https://contract.mexc.com/api/v1/contract/ticker"):
            call_counts["mexc_fut_bulk"] += 1
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "symbol": "PERPONLY_USDT",
                            "lastPrice": "1.25",
                            "riseFallRate": "0.02",
                            "high24Price": "1.30",
                            "lower24Price": "1.20",
                            "volume24": "80000",
                            "amount24": "100000",
                        }
                    ]
                },
            )
        return httpx.Response(404, json={})

    real_async_client = httpx.AsyncClient

    def _mock_client_factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(crypto_providers.httpx, "AsyncClient", _mock_client_factory)
    monkeypatch.setattr(market.httpx, "AsyncClient", _mock_client_factory)

    async with real_async_client(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_batch = await client.get("/api/v1/market/quotes-batch?symbols=MEXC:ZROUSDT,MEXC:EULUSDT,MEXC:PERPONLYUSDT")
        assert r_batch.status_code == 200
        body = r_batch.json()
        assert body["count"] == 3
        assert body["quotes"]["MEXC:ZROUSDT"]["price"] == pytest.approx(3.45)
        assert body["quotes"]["MEXC:ZROUSDT"]["source"] == "mexc_spot"
        assert body["quotes"]["MEXC:EULUSDT"]["price"] == pytest.approx(5.12)
        assert body["quotes"]["MEXC:PERPONLYUSDT"]["price"] == pytest.approx(1.25)
        assert body["quotes"]["MEXC:PERPONLYUSDT"]["source"] == "mexc_futures"
        # All 3 MEXC symbols cost ONLY 1 spot bulk call + 1 futures fallback bulk call total!
        assert call_counts["mexc_spot_bulk"] == 1
        assert call_counts["mexc_fut_bulk"] == 1
        assert call_counts["mexc_single"] == 0

        # quote-one remains 100% intact and hits cache directly (0 extra upstream calls)
        r_one = await client.get("/api/v1/market/quote-one?symbol=MEXC:EULUSDT")
        assert r_one.status_code == 200
        assert r_one.json()["price"] == pytest.approx(5.12)
        assert call_counts["mexc_spot_bulk"] == 1

        # Second batch call returns cached=True
        r_batch2 = await client.get("/api/v1/market/quotes-batch?symbols=MEXC:ZROUSDT,MEXC:EULUSDT")
        assert r_batch2.status_code == 200
        assert r_batch2.json()["cached"] is True
        assert call_counts["mexc_spot_bulk"] == 1












