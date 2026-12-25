"""Tests for Phase G Slice G1: multi-exchange derivatives, Supabase fallback & adaptive quant engine."""

from __future__ import annotations

import json
import math
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

import main as api_main
import screener_router
from screener_derivatives import (
    DerivativesCollector,
    compute_basis_pct,
    compute_funding_annualized_pct,
    compute_oi_to_mcap_pct,
    compute_spot_perp_vol_ratio,
    compute_whale_retail_divergence,
)
from screener_intelligence import (
    FEATURE_INDEX,
    FEATURE_NAMES,
    N_FEATURES,
    REGIME_NAMES,
    AdaptiveScreenerEngine,
    build_bootstrap_snapshots_from_bars,
    compute_technical_features_from_bars,
    evaluate_knn_analogue,
    fit_regime_ic_weights,
    infer_soft_regimes,
    precision_blend_ev,
)
from screener_storage import ScreenerStorage


def _make_synthetic_bars(n: int = 160, drift: float = 0.001, seed: int = 42) -> List[Dict[str, float]]:
    rng = np.random.default_rng(seed)
    price = 100.0
    now_ms = int(time.time() * 1000)
    bars: List[Dict[str, float]] = []
    for i in range(n):
        ret = drift + float(rng.normal(0, 0.012))
        open_p = price
        close_p = max(1.0, open_p * math.exp(ret))
        span = abs(close_p - open_p) + open_p * abs(float(rng.normal(0, 0.006)))
        high_p = max(open_p, close_p) + span * 0.6
        low_p = max(0.5, min(open_p, close_p) - span * 0.6)
        vol = max(100.0, float(rng.lognormal(mean=8.0, sigma=0.4)))
        bars.append(
            {
                "timestamp": float(now_ms - (n - i) * 3600 * 1000),
                "open": open_p,
                "high": high_p,
                "low": low_p,
                "close": close_p,
                "volume": vol,
            }
        )
        price = close_p
    return bars


# ── Part 1: Multi-Exchange Derivatives Collector & Exact Formulas ────────────


def test_derivatives_exact_formulas_and_guards():
    assert compute_basis_pct(100.5, 100.0) == pytest.approx(0.5, rel=1e-6)
    assert compute_basis_pct(100.0, 0.0) is None
    assert compute_funding_annualized_pct(0.0001, 8.0) == pytest.approx(10.95, rel=1e-6)
    assert compute_funding_annualized_pct(0.0001, 4.0) == pytest.approx(21.9, rel=1e-6)
    assert compute_oi_to_mcap_pct(500_000_000.0, 10_000_000_000.0) == pytest.approx(5.0, rel=1e-6)
    assert compute_oi_to_mcap_pct(500.0, 0.0) is None
    assert compute_spot_perp_vol_ratio(250.0, 1000.0) == pytest.approx(0.25, rel=1e-6)
    assert compute_spot_perp_vol_ratio(250.0, 0.0) == pytest.approx(250.0, rel=1e-6)
    assert compute_whale_retail_divergence(2.0, 1.0) == pytest.approx(math.log(2.0), rel=1e-6)
    # Never fabricate 0 or 1.0 for missing / non-positive values
    assert compute_whale_retail_divergence(None, 1.2) is None
    assert compute_whale_retail_divergence(1.2, None) is None
    assert compute_whale_retail_divergence(0.0, 1.2) is None
    assert compute_whale_retail_divergence(1.2, -0.5) is None


@pytest.mark.asyncio
async def test_binance_451_falls_back_to_bybit_and_okx_cleanly():
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        host = request.url.host
        if host == "fapi.binance.com":
            return httpx.Response(451, text="Service unavailable from a restricted location")
        if host == "data-api.binance.vision":
            return httpx.Response(
                200,
                json=[{"symbol": "BTCUSDT", "quoteVolume": "2000000000"}],
            )
        if host == "api.coingecko.com":
            return httpx.Response(
                200,
                json=[{"symbol": "btc", "market_cap": 1_000_000_000_000}],
            )
        if host == "api.bybit.com" and "/v5/market/tickers" in url:
            if request.url.params.get("category") == "linear":
                return httpx.Response(
                    200,
                    json={
                        "result": {
                            "list": [
                                {
                                    "symbol": "BTCUSDT",
                                    "markPrice": "100500",
                                    "indexPrice": "100000",
                                    "lastPrice": "100480",
                                    "price24hPcnt": "0.025",
                                    "fundingRate": "0.0001",
                                    "fundingIntervalHour": "8",
                                    "openInterestValue": "5000000000",
                                    "turnover24h": "4000000000",
                                }
                            ]
                        }
                    },
                )
        if host == "api.bybit.com" and "/v5/market/account-ratio" in url:
            return httpx.Response(
                200,
                json={"result": {"list": [{"buyRatio": "0.6", "sellRatio": "0.4"}]}},
            )
        if host == "api.bybit.com" and "/v5/market/open-interest" in url:
            pts = [{"openInterest": str(1000 - i * 10)} for i in range(25)]
            return httpx.Response(200, json={"result": {"list": pts}})
        if host == "www.okx.com" and "taker-volume" in url:
            return httpx.Response(200, json={"data": [["1700000000000", "400", "600"]]})
        return httpx.Response(404, json={})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        collector = DerivativesCollector(http_client=client)
        bulk, source = await collector.fetch_tier1_bulk(force_refresh=True)
        assert source == "bybit"
        assert "BTCUSDT" in bulk
        btc = bulk["BTCUSDT"]
        assert btc["basis_pct"] == pytest.approx(0.5, rel=1e-6)
        assert btc["funding_annualized_pct"] == pytest.approx(10.95, rel=1e-6)
        assert btc["oi_to_mcap_pct"] == pytest.approx(0.5, rel=1e-6)
        assert btc["spot_perp_vol_ratio"] == pytest.approx(0.5, rel=1e-6)

        health = collector.get_exchange_health()
        assert health["binance"]["status"] == "geo_blocked"
        assert health["binance"]["in_cooldown"] is True
        assert health["bybit"]["status"] == "ok"

        # Tier-2 enrichment pulls Bybit L/S + OI velocity and OKX taker ratio;
        # top_positions_ls_ratio is absent => whale_retail_divergence MUST be None!
        enriched = await collector.enrich_symbol_tier2("BTCUSDT", btc, force_refresh=True)
        assert enriched["global_ls_ratio"] == pytest.approx(1.5, rel=1e-6)
        assert enriched["taker_buy_sell_ratio"] == pytest.approx(1.5, rel=1e-6)
        assert enriched["oi_change_1h_pct"] == pytest.approx(((1000 - 990) / 990) * 100.0, rel=1e-5)
        assert enriched["whale_retail_divergence"] is None
        assert enriched["positioning_tier"] == "full"
        assert enriched["exchange_source"] == "hybrid"


# ── Part 2: Supabase Persistence + Graceful Memory Fallback ──────────────────


@pytest.mark.asyncio
async def test_storage_memory_fallback_when_unconfigured_or_unmigrated():
    store = ScreenerStorage(supabase_url="", service_role_key="")
    assert store.persistence_mode == "memory_fallback"

    old_ts = (datetime.now(timezone.utc) - timedelta(days=75)).isoformat()
    fresh_ts = datetime.now(timezone.utc).isoformat()
    await store.insert_snapshots(
        [
            {
                "symbol": "BTCUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": {"atr_pct": 0.2},
                "regime_probs": {"coil": 0.25, "trend": 0.25, "chop": 0.25, "squeeze_stress": 0.25},
                "entry_price": 50000.0,
                "entry_atr": 500.0,
                "y_4h": 1.2,
                "resolved_at": fresh_ts,
                "created_at": old_ts,
            },
            {
                "symbol": "ETHUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": {"atr_pct": -0.3},
                "regime_probs": {"coil": 0.4, "trend": 0.3, "chop": 0.2, "squeeze_stress": 0.1},
                "entry_price": 3000.0,
                "entry_atr": 40.0,
                "y_4h": -0.5,
                "resolved_at": fresh_ts,
                "created_at": fresh_ts,
            },
        ]
    )
    # Opportunistic auto-prune ran during the initial insert, removing the 75-day-old row
    rows = await store.fetch_snapshots("crypto", "1h")
    assert len(rows) == 1
    assert rows[0]["symbol"] == "ETHUSDT"

    # Explicit prune_expired removes newly inserted expired rows directly
    store._mem_add_snapshots(
        [
            {
                "symbol": "OLDUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "entry_price": 1.0,
                "entry_atr": 0.1,
                "created_at": old_ts,
            }
        ]
    )
    removed = await store.prune_expired(retention_days=60)
    assert removed == 1
    rows = await store.fetch_snapshots("crypto", "1h")
    assert len(rows) == 1
    assert rows[0]["symbol"] == "ETHUSDT"

    await store.upsert_ic_state("crypto", "1h", {"ic_weights": {"trend": {"atr_pct": 0.1}}, "sample_count": 10})
    ic = await store.fetch_ic_state("crypto", "1h")
    assert ic is not None and ic["sample_count"] == 10

    # Simulate unmigrated table (PGRST205 / 404) degrading cleanly without raising
    def missing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"code": "PGRST205", "message": "table not found in schema cache"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(missing_handler)) as client:
        store2 = ScreenerStorage(supabase_url="https://example.supabase.co", service_role_key="srv", http_client=client)
        assert store2.persistence_mode == "supabase"
        await store2.insert_snapshots(
            [{"symbol": "SOLUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 150.0, "entry_atr": 3.0}]
        )
        assert store2.persistence_mode == "memory_fallback"
        rows2 = await store2.fetch_snapshots("crypto", "1h")
        assert len(rows2) == 1


@pytest.mark.asyncio
async def test_storage_mocked_supabase_persists_and_prunes():
    db_rows: List[Dict[str, Any]] = []
    ic_rows: Dict[str, Dict[str, Any]] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/screener_shadow_snapshots"):
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                for item in body:
                    item.setdefault("id", f"id-{len(db_rows) + 1}")
                    db_rows.append(item)
                return httpx.Response(201, json=body)
            if request.method == "GET":
                return httpx.Response(200, json=list(reversed(db_rows)))
            if request.method == "DELETE":
                cutoff = request.url.params.get("created_at", "").replace("lt.", "")
                kept = [r for r in db_rows if str(r.get("created_at", "")) >= cutoff]
                deleted = [r for r in db_rows if str(r.get("created_at", "")) < cutoff]
                db_rows[:] = kept
                return httpx.Response(200, json=deleted)
        if path.endswith("/screener_ic_state"):
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                ic_rows[body["id"]] = body
                return httpx.Response(201, json=body)
            if request.method == "GET":
                key = request.url.params.get("id", "").replace("eq.", "")
                return httpx.Response(200, json=[ic_rows[key]] if key in ic_rows else [])
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        store = ScreenerStorage(
            supabase_url="https://mock.supabase.co",
            service_role_key="service-key",
            http_client=client,
        )
        old_ts = (datetime.now(timezone.utc) - timedelta(days=90)).isoformat()
        fresh_ts = datetime.now(timezone.utc).isoformat()
        await store.insert_snapshots(
            [
                {"symbol": "BTCUSDT", "entry_price": 100.0, "entry_atr": 2.0, "created_at": old_ts},
                {"symbol": "ETHUSDT", "entry_price": 50.0, "entry_atr": 1.0, "created_at": fresh_ts},
            ]
        )
        # Opportunistic prune removes old_ts row immediately
        assert store.persistence_mode == "supabase"
        assert len(db_rows) == 1
        assert db_rows[0]["symbol"] == "ETHUSDT"

        ok = await store.upsert_ic_state("crypto", "1h", {"ic_weights": {"coil": {"rvol_log": 0.25}}, "sample_count": 42})
        assert ok is True
        fetched = await store.fetch_ic_state("crypto", "1h")
        assert fetched is not None and fetched["sample_count"] == 42


# ── Part 3: Mathematical Invariants (Zero Hardcoded Thresholds) ──────────────


def test_soft_regime_simplex_invariant():
    for z_sample in (
        {},
        {"atr_pct": -0.9, "atr_percentile": -0.8, "oi_change_1h_pct": 0.9, "rvol_log": 0.8},
        {"kaufman_efficiency": 0.9, "return_autocorr": 0.85, "mtf_alignment": 0.9},
        {"funding_annualized_pct": 0.95, "basis_pct": -0.95, "whale_retail_divergence": 0.9},
    ):
        probs = infer_soft_regimes(z_sample)
        assert set(probs.keys()) == set(REGIME_NAMES)
        assert sum(probs.values()) == pytest.approx(1.0, abs=1e-9)
        for v in probs.values():
            assert 0.0 < v < 1.0


def test_sparse_data_shrinks_win_prob_and_keeps_ev_lcb_non_positive():
    q = np.full(N_FEATURES, 0.3, dtype=np.float64)
    # Zero history case
    empty = evaluate_knn_analogue(q, np.empty((0, N_FEATURES)), np.empty(0), np.empty(0), np.empty(0), np.empty(0))
    assert empty["win_prob_long"] == pytest.approx(0.5, abs=1e-6)
    assert empty["win_prob_short"] == pytest.approx(0.5, abs=1e-6)
    assert empty["ev_long_atr"] - 1.645 * empty["ev_std_err"] <= 0.0

    # Tiny sample (2 lucky wins) must shrink toward 0.50 and keep ev_lcb <= 0
    hz = np.vstack([q, q])
    hy = np.array([1.0, 1.0], dtype=np.float64)
    tiny = evaluate_knn_analogue(q, hz, hy, hy, np.zeros(2), np.zeros(2))
    assert 0.5 < tiny["win_prob_long"] < 0.65  # strongly shrunk toward 0.50
    assert tiny["ev_long_atr"] - 1.645 * tiny["ev_std_err"] <= 0.0


def test_online_ic_polarity_adaptation():
    rng = np.random.default_rng(7)
    n = 120
    z_mat = rng.normal(0.0, 0.5, size=(n, N_FEATURES))
    f_idx = FEATURE_INDEX["kaufman_efficiency"]
    # Positive synthetic predictor
    signal = z_mat[:, f_idx]
    y_pos = 2.0 * signal + rng.normal(0.0, 0.15, size=n)
    reg_mat = np.full((n, len(REGIME_NAMES)), 0.25, dtype=np.float64)
    ages = np.linspace(0.0, 48.0, n)

    fit_pos = fit_regime_ic_weights(z_mat, reg_mat, y_pos, ages)
    w_pos = fit_pos["ic_weights"]["trend"]["kaufman_efficiency"]
    assert w_pos > 0.2

    # Flip polarity -> learned IC weight flips negative automatically
    fit_neg = fit_regime_ic_weights(z_mat, reg_mat, -y_pos, ages)
    w_neg = fit_neg["ic_weights"]["trend"]["kaufman_efficiency"]
    assert w_neg < -0.2
    assert math.copysign(1.0, w_pos) == -math.copysign(1.0, w_neg)


def test_missing_derivatives_mask_cleanly_zero_nans():
    rng = np.random.default_rng(11)
    n_hist = 100
    hz = rng.normal(0.0, 0.4, size=(n_hist, N_FEATURES))
    # Inject NaNs into derivatives columns in both history and query
    hz[:, 8:] = np.nan
    hy = rng.normal(0.1, 0.8, size=n_hist)
    q = rng.normal(0.0, 0.4, size=N_FEATURES)
    q[8:] = np.nan
    res = evaluate_knn_analogue(q, hz, hy, np.maximum(hy, 0.0), np.minimum(hy, 0.0), np.zeros(n_hist))
    for k, v in res.items():
        if isinstance(v, float):
            assert math.isfinite(v), f"{k} was not finite: {v}"

    # Precision blend sanity
    ev, se = precision_blend_ev(1.0, 0.25, 0.0, 1.0)
    assert ev == pytest.approx(0.8, rel=1e-6)  # 4:1 precision weight
    assert se == pytest.approx(math.sqrt(0.2), rel=1e-6)


def test_vectorized_cross_section_200_coins_and_bootstrap():
    bars = _make_synthetic_bars(n=180, drift=0.002, seed=19)
    snaps = build_bootstrap_snapshots_from_bars("BTCUSDT", "1h", bars, step=3)
    assert len(snaps) >= 35
    assert snaps[0]["y_4h"] is not None

    feats = compute_technical_features_from_bars(bars)
    assert feats is not None
    candidates = [
        {
            "symbol": f"COIN{i}USDT",
            "price": 10.0 + i,
            "atr": 0.5,
            "price_change_pct": float(i % 7 - 3),
            "raw_features": dict(feats["raw"]),
            "z_self": dict(feats["z_self"]),
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
        }
        for i in range(205)
    ]
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    t0 = time.perf_counter()
    scored, summary = engine.score_cross_section(candidates, snaps, timeframe="1h", market="crypto")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert len(scored) == 205
    assert summary["coin_count"] == 205
    assert elapsed_ms < 500.0  # fast vectorized execution
    for item in scored[:5]:
        assert sum(item["regime_probs"].values()) == pytest.approx(1.0, abs=1e-4)
        assert math.isfinite(item["quant"]["expected_value_atr"])
        assert math.isfinite(item["quant"]["ev_lcb"])


# ── Part 4: FastAPI Endpoints ────────────────────────────────────────────────


def test_screener_endpoints_schemas_and_non_crypto(monkeypatch):
    bars = _make_synthetic_bars(n=120, drift=0.001, seed=99)

    class _FakeCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            return (
                {
                    "BTCUSDT": {
                        "symbol": "BTCUSDT",
                        "mark_price": 100000.0,
                        "index_price": 99900.0,
                        "funding_rate": 0.0001,
                        "funding_interval_hours": 8.0,
                        "funding_annualized_pct": 10.95,
                        "basis_pct": 0.1,
                        "open_interest_usd": 5_000_000_000.0,
                        "oi_to_mcap_pct": 0.25,
                        "perp_volume_24h_usd": 3_000_000_000.0,
                        "spot_volume_24h_usd": 1_500_000_000.0,
                        "spot_perp_vol_ratio": 0.5,
                        "exchange_source": "bybit",
                        "positioning_tier": "bulk_only",
                    },
                    "ETHUSDT": {
                        "symbol": "ETHUSDT",
                        "mark_price": 3200.0,
                        "index_price": 3198.0,
                        "funding_rate": -0.00005,
                        "funding_interval_hours": 8.0,
                        "funding_annualized_pct": -5.475,
                        "basis_pct": 0.0625,
                        "open_interest_usd": 2_000_000_000.0,
                        "perp_volume_24h_usd": 1_500_000_000.0,
                        "exchange_source": "bybit",
                        "positioning_tier": "bulk_only",
                    },
                },
                "bybit",
            )

        async def enrich_batch_tier2(self, symbols, bulk_map, max_symbols=24):
            out = dict(bulk_map)
            for s in symbols:
                if s in out:
                    out[s] = {**out[s], "global_ls_ratio": 1.2, "positioning_tier": "full"}
            return out

        async def enrich_symbol_tier2(self, symbol, base_row=None, force_refresh=False):
            return {
                **(base_row or {"symbol": symbol}),
                "global_ls_ratio": 1.2,
                "top_positions_ls_ratio": 1.8,
                "whale_retail_divergence": math.log(1.8 / 1.2),
                "positioning_tier": "full",
                "exchange_source": "bybit",
            }

        async def fetch_historical_klines(self, symbol, interval="1h", limit=140):
            return bars

        def get_exchange_health(self):
            return {"binance": {"status": "geo_blocked"}, "bybit": {"status": "ok"}, "okx": {"status": "unknown"}}

    fake_engine = AdaptiveScreenerEngine(
        collector=_FakeCollector(),  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )

    async def _fake_bars(sym: str, tf: str, mkt: str):
        return bars

    monkeypatch.setattr(fake_engine, "_fetch_bars_for_symbol", _fake_bars)
    monkeypatch.setattr(screener_router, "get_screener_engine", lambda: fake_engine)

    client = TestClient(api_main.app)

    r1 = client.get("/api/v1/screener/intelligence?timeframe=1h&limit=20&market=crypto")
    assert r1.status_code == 200
    d1 = r1.json()
    assert {"coins", "market_summary", "engine_health", "updated_at"}.issubset(d1.keys())
    assert len(d1["coins"]) == 2
    assert d1["engine_health"]["persistence_mode"] == "memory_fallback"
    assert d1["coins"][0]["derivatives"]["exchange_source"] == "bybit"

    r2 = client.get("/api/v1/screener/intelligence/BTCUSDT?timeframe=1h")
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["coin"]["symbol"] == "BTCUSDT"
    assert d2["coin"]["derivatives"]["whale_retail_divergence"] == pytest.approx(math.log(1.5), rel=1e-5)
    assert "model_transparency" in d2

    r3 = client.get("/api/v1/screener/engine-health")
    assert r3.status_code == 200
    d3 = r3.json()
    assert {"sample_count", "oos_hit_rate", "mean_realized_ev_atr", "learned_ic_weights", "persistence_mode", "exchange_health"}.issubset(d3.keys())

    r4 = client.get("/api/v1/screener/intelligence?timeframe=1h&limit=3&market=us")
    assert r4.status_code == 200
    d4 = r4.json()
    if d4["coins"]:
        assert d4["coins"][0]["derivatives"] is None

    r5 = client.get("/api/v1/screener/intelligence/BAD..SYM?timeframe=1h")
    assert r5.status_code == 400
