"""Unit tests for the daily server-cached logo manifest & crypto_providers enrichment."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

import crypto_providers
import logo_manifest
from main import app


@pytest.fixture(autouse=True)
def _clean_manifest_cache():
    logo_manifest.reset_logo_manifest_cache()
    yield
    logo_manifest.reset_logo_manifest_cache()


def _make_response(status_code: int, json_body, headers=None) -> httpx.Response:
    return httpx.Response(status_code=status_code, json=json_body, headers=headers or {})


def test_is_safe_https_image_url_sanitization():
    assert logo_manifest.is_safe_https_image_url("https://coin-images.coingecko.com/coins/images/1/large/btc.png")
    assert logo_manifest.is_safe_https_image_url("https://static.coinpaprika.com/coin/btc-bitcoin/logo.png")

    assert not logo_manifest.is_safe_https_image_url("http://insecure.example.com/logo.png")
    assert not logo_manifest.is_safe_https_image_url("javascript:alert(1)")
    assert not logo_manifest.is_safe_https_image_url("data:image/png;base64,abc")
    assert not logo_manifest.is_safe_https_image_url("https://user:pass@example.com/logo.png")
    assert not logo_manifest.is_safe_https_image_url("https://example.com/bad url.png")
    assert not logo_manifest.is_safe_https_image_url("")
    assert not logo_manifest.is_safe_https_image_url(None)
    assert not logo_manifest.is_safe_https_image_url(123)


def test_normalize_logo_ticker_strips_perp_and_multiplier():
    assert logo_manifest.normalize_logo_ticker("1000PEPE") == "PEPE"
    assert logo_manifest.normalize_logo_ticker("1000SHIB") == "SHIB"
    assert logo_manifest.normalize_logo_ticker("1MBABYDOGE") == "BABYDOGE"
    assert logo_manifest.normalize_logo_ticker("1000000MOG") == "MOG"
    assert logo_manifest.normalize_logo_ticker("SOL.P") == "SOL"
    assert logo_manifest.normalize_logo_ticker("BTC-SWAP") == "BTC"
    assert logo_manifest.normalize_logo_ticker("1INCH") == "1INCH"
    assert logo_manifest.normalize_logo_ticker("CG:pepe") == ""
    assert logo_manifest.normalize_logo_ticker("GT:solana/abc") == ""


@pytest.mark.asyncio
async def test_coingecko_pagination_and_url_sanitization():
    calls = []

    class FakeClient:
        async def get(self, url, params=None):
            calls.append((url, dict(params or {})))
            page = int((params or {}).get("page", "1"))
            if page == 1:
                return _make_response(
                    200,
                    [
                        {"id": "bitcoin", "symbol": "btc", "image": "https://coin-images.coingecko.com/btc.png"},
                        {"id": "fake-btc", "symbol": "btc", "image": "https://coin-images.coingecko.com/fake-btc.png"},
                        {"id": "insecure", "symbol": "bad", "image": "http://evil.example/bad.png"},
                        {"id": "js-xss", "symbol": "xss", "image": "javascript:alert(1)"},
                    ]
                    + [
                        {"id": f"coin-{i}", "symbol": f"c{i}", "image": f"https://coin-images.coingecko.com/c{i}.png"}
                        for i in range(246)
                    ],
                )
            if page == 2:
                return _make_response(
                    200,
                    [
                        {"id": "pepe", "symbol": "pepe", "image": "https://coin-images.coingecko.com/pepe.png"},
                        {"id": "sui", "symbol": "sui", "image": "https://coin-images.coingecko.com/sui.png"},
                    ],
                )
            return _make_response(200, [])

    tickers, ids = await logo_manifest._fetch_coingecko_manifest(FakeClient(), pages=4, page_delay=0.0)
    assert len(calls) == 2
    assert tickers["BTC"] == "https://coin-images.coingecko.com/btc.png"
    assert ids["bitcoin"] == "https://coin-images.coingecko.com/btc.png"
    assert ids["fake-btc"] == "https://coin-images.coingecko.com/fake-btc.png"
    assert "BAD" not in tickers
    assert "XSS" not in tickers
    assert tickers["PEPE"] == "https://coin-images.coingecko.com/pepe.png"
    assert tickers["SUI"] == "https://coin-images.coingecko.com/sui.png"


@pytest.mark.asyncio
async def test_coinpaprika_fallback_when_coingecko_fails():
    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, params=None):
            if "coingecko.com" in url:
                return _make_response(429, {"error": "rate limited"}, headers={"retry-after": "0"})
            if "coinpaprika.com" in url:
                return _make_response(
                    200,
                    [
                        {"id": "btc-bitcoin", "symbol": "BTC", "rank": 1, "is_active": True, "type": "coin"},
                        {"id": "sol-solana", "symbol": "SOL", "rank": 5, "is_active": True, "type": "coin"},
                        {"id": "dead-coin", "symbol": "DEAD", "rank": 500, "is_active": False, "type": "coin"},
                    ],
                )
            return _make_response(404, {})

    with patch.object(logo_manifest.httpx, "AsyncClient", FakeAsyncClient), patch.object(
        logo_manifest, "_COINGECKO_429_BACKOFF_SEC", 0.0
    ):
        payload = await logo_manifest.get_logo_manifest()

    assert payload["updatedAt"] > 0
    assert payload["tickers"]["BTC"] == "https://static.coinpaprika.com/coin/btc-bitcoin/logo.png"
    assert payload["tickers"]["SOL"] == "https://static.coinpaprika.com/coin/sol-solana/logo.png"
    assert payload["ids"]["bitcoin"] == "https://static.coinpaprika.com/coin/btc-bitcoin/logo.png"
    assert "DEAD" not in payload["tickers"]


@pytest.mark.asyncio
async def test_partial_coingecko_429_preserves_fetched_pages():
    class FakeClient:
        async def get(self, url, params=None):
            page = int((params or {}).get("page", "1"))
            if page == 1:
                return _make_response(
                    200,
                    [
                        {"id": f"c{i}", "symbol": f"s{i}", "image": f"https://coin-images.coingecko.com/{i}.png"}
                        for i in range(250)
                    ],
                )
            return _make_response(429, {}, headers={"retry-after": "0"})

    tickers, ids = await logo_manifest._fetch_coingecko_manifest(FakeClient(), pages=4, page_delay=0.0)
    assert len(tickers) == 250
    assert len(ids) == 250
    assert tickers["S0"] == "https://coin-images.coingecko.com/0.png"


@pytest.mark.asyncio
async def test_cache_24h_and_stale_while_revalidate_on_failure():
    fetch_count = 0

    async def fake_build_ok():
        nonlocal fetch_count
        fetch_count += 1
        return {
            "updatedAt": 1_700_000_000_000,
            "tickers": {"BTC": "https://coin-images.coingecko.com/btc.png"},
            "ids": {"bitcoin": "https://coin-images.coingecko.com/btc.png"},
        }

    with patch.object(logo_manifest, "_build_manifest", side_effect=fake_build_ok):
        first = await logo_manifest.get_logo_manifest()
        second = await logo_manifest.get_logo_manifest()
    assert fetch_count == 1
    assert first == second

    # Expire cache and simulate upstream failure -> stale cache is preserved.
    logo_manifest._cache_expires_at = 0.0
    logo_manifest._next_retry_at = 0.0

    async def fake_build_fail():
        nonlocal fetch_count
        fetch_count += 1
        return None

    with patch.object(logo_manifest, "_build_manifest", side_effect=fake_build_fail):
        stale = await logo_manifest.get_logo_manifest()

    assert fetch_count == 2
    assert stale["tickers"]["BTC"] == "https://coin-images.coingecko.com/btc.png"


@pytest.mark.asyncio
async def test_single_flight_lock_deduplicates_concurrent_cold_fetches():
    fetch_count = 0

    async def slow_build():
        nonlocal fetch_count
        fetch_count += 1
        await asyncio.sleep(0.03)
        return {
            "updatedAt": 1_700_000_000_000,
            "tickers": {"ETH": "https://coin-images.coingecko.com/eth.png"},
            "ids": {"ethereum": "https://coin-images.coingecko.com/eth.png"},
        }

    with patch.object(logo_manifest, "_build_manifest", side_effect=slow_build):
        results = await asyncio.gather(
            logo_manifest.get_logo_manifest(),
            logo_manifest.get_logo_manifest(),
            logo_manifest.get_logo_manifest(),
        )

    assert fetch_count == 1
    assert all(r["tickers"]["ETH"] == "https://coin-images.coingecko.com/eth.png" for r in results)


@pytest.mark.asyncio
async def test_endpoint_returns_manifest_and_cache_control_header():
    logo_manifest.set_cached_manifest_for_tests(
        tickers={"BTC": "https://coin-images.coingecko.com/btc.png", "PEPE": "https://coin-images.coingecko.com/pepe.png"},
        ids={"bitcoin": "https://coin-images.coingecko.com/btc.png"},
        updated_at=1_735_000_000_000,
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/v1/market/logo-manifest")

    assert resp.status_code == 200
    assert resp.headers.get("cache-control") == "public, max-age=3600, stale-while-revalidate=86400"
    data = resp.json()
    assert data["updatedAt"] == 1_735_000_000_000
    assert data["tickers"]["PEPE"] == "https://coin-images.coingecko.com/pepe.png"
    assert data["ids"]["bitcoin"] == "https://coin-images.coingecko.com/btc.png"


@pytest.mark.asyncio
async def test_crypto_providers_perp_strip_and_logo_enrichment():
    assert crypto_providers.strip_tag_and_prefix("BINANCE:BTCUSDT.P#scalp") == ("BINANCE", "BTCUSDT")
    assert crypto_providers.strip_tag_and_prefix("OKX:BTC-USDT-SWAP") == ("OKX", "BTC-USDT")
    assert crypto_providers.strip_tag_and_prefix("CG:bitcoin") == ("CG", "bitcoin")
    assert crypto_providers.split_base_quote("BTCUSDT.P") == ("BTC", "USDT")
    assert crypto_providers.split_base_quote("OKX:BTC-USDT-SWAP") == ("OKX:BTC", "USDT")
    assert crypto_providers.split_base_quote("BTC-USDT-SWAP") == ("BTC", "USDT")
    assert crypto_providers.split_base_quote("SOL_PERP") == ("SOL", "")

    logo_manifest.set_cached_manifest_for_tests(
        tickers={"PEPE": "https://coin-images.coingecko.com/pepe.png"},
        ids={"pepe": "https://coin-images.coingecko.com/pepe.png"},
    )

    async def fake_binance(*args, **kwargs):
        return [
            {
                "symbol": "1000PEPEUSDT",
                "displaySymbol": "1000PEPE/USDT",
                "base": "1000PEPE",
                "quote": "USDT",
                "exchange": "BINANCE",
                "source": "binance_spot",
                "price": 0.012,
                "changePercent": 5.0,
                "quoteVolume": 1_000_000.0,
            }
        ]

    async def fake_empty(*args, **kwargs):
        return []

    async def fake_gt(*args, **kwargs):
        return [
            {
                "symbol": "GT:solana/pool123",
                "displaySymbol": "PEPE/SOL (solana)",
                "base": "PEPE",
                "quote": "USD",
                "exchange": "GT",
                "source": "geckoterminal",
                "logoUrl": "https://assets.geckoterminal.com/pepe-dex.png",
                "price": 0.001,
                "changePercent": 2.0,
                "quoteVolume": 50_000.0,
            }
        ]

    with patch.object(crypto_providers, "_fetch_binance_spot_catalog", fake_binance), patch.object(
        crypto_providers, "_fetch_mexc_spot_catalog", fake_empty
    ), patch.object(crypto_providers, "_fetch_bybit_spot_catalog", fake_empty), patch.object(
        crypto_providers, "_fetch_okx_spot_catalog", fake_empty
    ), patch.object(crypto_providers, "_fetch_gate_spot_catalog", fake_empty), patch.object(
        crypto_providers, "_fetch_binance_futures_catalog", fake_empty
    ), patch.object(crypto_providers, "_fetch_mexc_futures_catalog", fake_empty), patch.object(
        crypto_providers, "_search_coingecko_and_paprika", fake_empty
    ), patch.object(crypto_providers, "_search_geckoterminal", fake_gt):
        rows = await crypto_providers.search_keyless_crypto(
            "PEPE", limit=10, cache_get=lambda _k: None, cache_set=lambda _k, _v, _t: None
        )

    by_sym = {r["symbol"]: r for r in rows}
    assert by_sym["1000PEPEUSDT"]["logoUrl"] == "https://coin-images.coingecko.com/pepe.png"
    assert by_sym["GT:solana/pool123"]["logoUrl"] == "https://assets.geckoterminal.com/pepe-dex.png"
