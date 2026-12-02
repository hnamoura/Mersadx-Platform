"""MersadX API Tests — Pytest + httpx"""

import json
from unittest.mock import patch, AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from main import app, verify_supabase_jwt, get_llm_provider, GroqProvider
import market

# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture
def auth_token():
    """Mock valid Supabase JWT payload."""
    return {"sub": "test-user-123", "email": "test@example.com"}


@pytest.fixture
def auth_override(auth_token):
    """Override the Supabase JWT dependency for protected routes."""
    app.dependency_overrides[verify_supabase_jwt] = lambda: auth_token
    yield auth_token
    app.dependency_overrides.pop(verify_supabase_jwt, None)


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
async def test_execute_private(auth_override):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "test-script-123",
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
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=crypto"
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
