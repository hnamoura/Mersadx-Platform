"""MersadX API Tests — Pytest + httpx"""

import json
from unittest.mock import patch, AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from main import app, verify_supabase_jwt, get_llm_provider, GroqProvider

# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture
def auth_token():
    """Mock valid Supabase JWT payload."""
    return {"sub": "test-user-123", "email": "test@example.com"}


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
async def test_chart_analyze(auth_token, mock_llm):
    with patch("main.get_llm_provider", return_value=mock_llm), patch(
        "main.verify_supabase_jwt", return_value=auth_token
    ):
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
async def test_generate_script(auth_token, mock_llm):
    mock_llm.generate.return_value = json.dumps({
        "title": "EMA Crossover",
        "language": "mersadscript",
        "is_overlay": True,
        "source_code": 'indicator "EMA" overlay\ninput fast = 9\nlet a = ema(close, fast)\ndraw a name "EMA"',
        "explanation": "EMA crossover indicator",
    })

    with patch("main.get_llm_provider", return_value=mock_llm), patch(
        "main.verify_supabase_jwt", return_value=auth_token
    ):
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
async def test_quota_exceeded(auth_token):
    with patch("main.get_quota_remaining", return_value=0), patch(
        "main.verify_supabase_jwt", return_value=auth_token
    ):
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
async def test_execute_private(auth_token):
    with patch("main.verify_supabase_jwt", return_value=auth_token):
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
