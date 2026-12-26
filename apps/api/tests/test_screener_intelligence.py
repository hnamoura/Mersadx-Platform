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
        assert enriched["positioning_tier"] == "partial_ls"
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


# ── Part 5: Phase G Polish — Anti-Flap State Machine, Stablecoins, KNN Fix ───


def test_anti_flap_state_machine_hold_cooldown_isolation_and_entry_tracking():
    from screener_intelligence import TIMEFRAME_SECONDS

    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    # Build positive resolved analogues so ev_lcb > 0 cleanly
    rng = np.random.default_rng(123)
    snaps = []
    now_iso = datetime.now(timezone.utc).isoformat()
    for i in range(60):
        z = {
            "atr_pct": 0.6 + float(rng.normal(0, 0.05)),
            "kaufman_efficiency": 0.7 + float(rng.normal(0, 0.05)),
            "ema20_stretch_atr": 0.5 + float(rng.normal(0, 0.05)),
            "return_autocorr": 0.4 + float(rng.normal(0, 0.05)),
        }
        snaps.append(
            {
                "symbol": "BTCUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": z,
                "regime_probs": {"coil": 0.1, "trend": 0.7, "chop": 0.1, "squeeze_stress": 0.1},
                "y_4h": 1.4 + float(rng.normal(0, 0.15)),
                "mfe_4h": 1.9,
                "mae_4h": -0.2,
                "created_at": now_iso,
            }
        )
    # Realistic neutral/flat historical cluster for peer coins
    for i in range(60):
        z_flat = {
            "atr_pct": 0.5 + float(rng.normal(0, 0.05)),
            "kaufman_efficiency": -0.6 + float(rng.normal(0, 0.05)),
            "ema20_stretch_atr": 0.4 + float(rng.normal(0, 0.05)),
            "return_autocorr": -0.5 + float(rng.normal(0, 0.05)),
        }
        snaps.append(
            {
                "symbol": "ETHUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": z_flat,
                "regime_probs": {"coil": 0.2, "trend": 0.1, "chop": 0.6, "squeeze_stress": 0.1},
                "y_4h": float(rng.normal(0.0, 0.15)),
                "mfe_4h": 0.4,
                "mae_4h": -0.4,
                "created_at": now_iso,
            }
        )

    def _make_cands(bull_price: float, peer_offset: float = 0.0):
        cands = [
            {
                "symbol": "HOMEUSDT",
                "price": bull_price,
                "atr": 1.0,
                "price_change_pct": 3.0,
                "raw_features": {"atr_pct": 2.0, "kaufman_efficiency": 0.8, "ema20_stretch_atr": 1.0, "return_autocorr": 0.5},
                "z_self": {"atr_pct": 0.6, "kaufman_efficiency": 0.7, "ema20_stretch_atr": 0.5, "return_autocorr": 0.4},
                "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
            }
        ]
        # Add 8 peer coins; peer_offset pushes peers above HOMEUSDT to simulate rank jitter
        for k in range(8):
            cands.append(
                {
                    "symbol": f"PEER{k}USDT",
                    "price": 10.0,
                    "atr": 0.5,
                    "price_change_pct": 0.0,
                    "raw_features": {"atr_pct": 1.0, "kaufman_efficiency": 0.1, "ema20_stretch_atr": 0.0, "return_autocorr": -0.2},
                    "z_self": (
                        {"atr_pct": 0.6, "kaufman_efficiency": 0.7, "ema20_stretch_atr": 0.5, "return_autocorr": 0.4}
                        if peer_offset > 0
                        else {"atr_pct": 0.5, "kaufman_efficiency": -0.6, "ema20_stretch_atr": 0.4, "return_autocorr": -0.5}
                    ),
                    "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
                }
            )
        return cands

    t0 = 1_766_628_000.0
    # Scan 1 (cold boot): HOMEUSDT is top tail with LCB > 0 => active long, transition=steady
    s1, _ = engine.score_cross_section(_make_cands(100.0, peer_offset=0.0), snaps, timeframe="1h", market="crypto", now_epoch=t0)
    home1 = next(c for c in s1 if c["symbol"] == "HOMEUSDT")
    assert home1["signal_state"]["direction"] == "long"
    assert home1["signal_state"]["is_actionable"] is True
    assert home1["signal_state"]["transition"] == "steady"
    assert home1["signal_state"]["entry_price"] == pytest.approx(100.0)
    assert home1["signal_state"]["entered_at"] is not None

    # Scan 2 (rank jitter: peers temporarily rank higher while HOMEUSDT price rises to 102 and LCB > 0)
    # Must HOLD steady (NEVER emit EXIT · Neutral while smoothed_ev_lcb > 0!)
    s2, _ = engine.score_cross_section(_make_cands(102.0, peer_offset=1.0), snaps, timeframe="1h", market="crypto", now_epoch=t0 + 180.0)
    home2 = next(c for c in s2 if c["symbol"] == "HOMEUSDT")
    assert home2["signal_state"]["direction"] == "long"
    assert home2["signal_state"]["transition"] == "steady"
    assert home2["signal_state"]["entry_price"] == pytest.approx(100.0)
    assert home2["signal_state"]["return_since_entry_pct"] == pytest.approx(2.0, rel=1e-4)
    assert home2["signal_state"]["active_age_seconds"] == 180

    # Isolated state check: 4h call and read-only /intelligence/{symbol} (update_state=False)
    # MUST NOT overwrite 1h state!
    snap_before = dict(engine._prev_state[("crypto", "1h", "HOMEUSDT")])
    engine.score_cross_section(
        [_make_cands(50.0)[0]],
        [],
        timeframe="1h",
        market="crypto",
        update_state=False,
        now_epoch=t0 + 240.0,
    )
    engine.score_cross_section(
        [_make_cands(200.0)[0]],
        [],
        timeframe="4h",
        market="crypto",
        update_state=True,
        now_epoch=t0 + 240.0,
    )
    assert engine._prev_state[("crypto", "1h", "HOMEUSDT")] == snap_before

    # Cooldown test: force HOMEUSDT into neutral via negative smoothed EV, then verify
    # immediate re-entry chatter is suppressed while inside cooldown window.
    state_entry = engine._prev_state[("crypto", "1h", "HOMEUSDT")]
    state_entry["direction"] = "long"
    state_entry["smoothed_ev_long"] = -0.3
    state_entry["smoothed_lcb_long"] = -0.8
    s_exit, _ = engine.score_cross_section(
        [
            {
                "symbol": "HOMEUSDT",
                "price": 99.0,
                "atr": 1.0,
                "price_change_pct": -1.0,
                "raw_features": {"atr_pct": 1.0, "kaufman_efficiency": 0.1, "ema20_stretch_atr": -1.0, "return_autocorr": -0.5},
                "z_self": {"atr_pct": -0.8, "kaufman_efficiency": -0.8, "ema20_stretch_atr": -0.8, "return_autocorr": -0.8},
                "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
            }
        ],
        [],
        timeframe="1h",
        market="crypto",
        now_epoch=t0 + 300.0,
    )
    assert s_exit[0]["signal_state"]["transition"] == "exited"
    assert s_exit[0]["signal_state"]["direction"] == "neutral"
    assert engine._prev_state[("crypto", "1h", "HOMEUSDT")]["cooldown_scans_remaining"] == 3
    # Immediately next scan with mild positive LCB (<= 1.5 * ev_std_err) must stay neutral (cooldown active)
    mild_snaps = [
        {**s, "y_4h": (0.28 if s["symbol"] == "BTCUSDT" else s["y_4h"])}
        for s in snaps
    ]
    state_after_exit = engine._prev_state[("crypto", "1h", "HOMEUSDT")]
    state_after_exit["smoothed_ev_long"] = 0.05
    state_after_exit["smoothed_lcb_long"] = 0.02
    s_cd, _ = engine.score_cross_section(_make_cands(100.0, peer_offset=0.0), mild_snaps, timeframe="1h", market="crypto", now_epoch=t0 + 330.0)
    home_cd = next(c for c in s_cd if c["symbol"] == "HOMEUSDT")
    assert home_cd["signal_state"]["direction"] == "neutral"
    assert home_cd["signal_state"]["transition"] == "steady"
    assert engine._prev_state[("crypto", "1h", "HOMEUSDT")]["cooldown_scans_remaining"] == 2

    # Genuine structural shock (smoothed_ev_lcb > 1.5 * ev_std_err) bypasses cooldown cleanly
    s_shock, _ = engine.score_cross_section(_make_cands(101.0, peer_offset=0.0), snaps, timeframe="1h", market="crypto", now_epoch=t0 + 360.0)
    home_shock = next(c for c in s_shock if c["symbol"] == "HOMEUSDT")
    assert home_shock["signal_state"]["direction"] == "long"
    assert home_shock["signal_state"]["transition"] == "entered"
    assert home_shock["signal_state"]["entry_price"] == pytest.approx(101.0)
    assert TIMEFRAME_SECONDS["1h"] == 3600


def test_stablecoin_peg_exclusion():
    from screener_derivatives import is_stablecoin_peg_pair

    for peg in (
        "USDCUSDT",
        "FDUSDUSDT",
        "TUSDUSDT",
        "USDEUSDT",
        "USDPUSDT",
        "DAIUSDT",
        "BUSDUSDT",
        "PYUSDUSDT",
        "RLUSDUSDT",
        "USD1USDT",
        "UUSDT",
        "BFUSDUSDT",
        "EURUSDT",
        "AEURUSDT",
        "EURIUSDT",
        "MEXC:USDCUSDT",
    ):
        assert is_stablecoin_peg_pair(peg) is True, f"Expected peg excluded: {peg}"

    for real in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "UNIUSDT", "EULUSDT", "SUIUSDT"):
        assert is_stablecoin_peg_pair(real) is False, f"Expected real coin kept: {real}"


def test_masked_knn_bulk_only_negative_similarity_and_zero_neff_null_mfe():
    # History has 4 technical features only (all derivatives NaN)
    n_hist = 40
    rng = np.random.default_rng(77)
    hz = np.full((n_hist, N_FEATURES), np.nan, dtype=np.float64)
    hz[:, :4] = 0.6 + rng.normal(0.0, 0.08, size=(n_hist, 4))
    hy = rng.normal(0.3, 0.5, size=n_hist)
    hmfe = np.maximum(hy, 0.8)
    hmae = np.minimum(hy, -0.3)

    # Query has L/S = None (NaN on derivatives) AND opposite sign on technical features
    # (negative cosine similarity). Must STILL match on >= 3 shared finite dims!
    q = np.full(N_FEATURES, np.nan, dtype=np.float64)
    q[:4] = -0.6
    # Inject 2 non-overlapping junk rows with NaN in all columns to ensure -2.0 sentinel works
    hz_with_junk = np.vstack([hz, np.full((25, N_FEATURES), np.nan, dtype=np.float64)])
    hy_with_junk = np.concatenate([hy, np.ones(25)])
    hmfe_with_junk = np.concatenate([hmfe, np.ones(25)])
    hmae_with_junk = np.concatenate([hmae, -np.ones(25)])

    res = evaluate_knn_analogue(q, hz_with_junk, hy_with_junk, hmfe_with_junk, hmae_with_junk, np.zeros(n_hist + 25))
    assert res["effective_neighbors"] > 1.0
    assert res["expected_mfe_atr"] is not None and res["expected_mfe_atr"] != 0.0
    assert res["expected_mae_atr"] is not None and res["expected_mae_atr"] != 0.0

    # Zero overlap => N_eff == 0 => expected_mfe_atr / expected_mae_atr MUST be None (never 0.0!)
    q_disjoint = np.full(N_FEATURES, np.nan, dtype=np.float64)
    q_disjoint[10:15] = 0.9
    res_none = evaluate_knn_analogue(q_disjoint, hz, hy, hmfe, hmae, np.zeros(n_hist))
    assert res_none["effective_neighbors"] == 0.0
    assert res_none["expected_mfe_atr"] is None
    assert res_none["expected_mae_atr"] is None

    # Fallback top_drivers: even with zero IC weights, scored coin populates up to 3 drivers by |z_score|
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    scored, _ = engine.score_cross_section(
        candidates=[
            {
                "symbol": "POWRUSDT",
                "price": 0.25,
                "atr": 0.01,
                "price_change_pct": 1.2,
                "raw_features": {"atr_pct": 4.0, "kaufman_efficiency": 0.65, "ema20_stretch_atr": 1.5, "return_autocorr": 0.3},
                "z_self": {"atr_pct": 0.9, "kaufman_efficiency": 0.7, "ema20_stretch_atr": -0.8, "return_autocorr": 0.2},
                "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
            }
        ],
        resolved_snapshots=[],
        timeframe="1h",
        market="crypto",
    )
    assert len(scored[0]["top_drivers"]) == 3
    assert scored[0]["quant"]["expected_mfe_atr"] is None
    assert scored[0]["quant"]["expected_mae_atr"] is None


# ── Part 6: Phase G Full-Universe Pre-Move Engine ────────────────────────────


def test_cross_pair_symbol_normalization_excludes_ethbtcusdt():
    from screener_derivatives import (
        _from_okx_inst_id,
        is_malformed_cross_pair,
        is_valid_usdt_perp_symbol,
    )

    for bad in (
        "ETHBTCUSDT",
        "SOLBTCUSDT",
        "BNBBTCUSDT",
        "XRPBTCUSDT",
        "ADABTCUSDT",
        "SOLETHUSDT",
        "BNBETHUSDT",
        "ETHBNBUSDT",
        "BTCUSDT_260327",
        "BTC-USDT",
        "USDCUSDT",
    ):
        assert is_valid_usdt_perp_symbol(bad) is False, f"Expected rejected: {bad}"

    assert is_malformed_cross_pair("ETHBTCUSDT") is True
    assert is_malformed_cross_pair("SOLBTCUSDT") is True
    assert _from_okx_inst_id("ETHBTC-USDT-SWAP") is None

    for good in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "CHIPUSDT", "WBTCUSDT", "1000PEPEUSDT", "STETHUSDT"):
        assert is_valid_usdt_perp_symbol(good) is True, f"Expected valid: {good}"


@pytest.mark.asyncio
async def test_anomaly_fast_track_prioritizes_rank_250_midcap_and_promotes_tier2():
    bars = _make_synthetic_bars(n=120, drift=0.002, seed=21)
    now_s = time.time()

    class _FakeCollector:
        def __init__(self):
            self.bulk: Dict[str, Dict[str, Any]] = {}
            self.ring_deltas: Dict[str, Dict[str, Optional[float]]] = {}
            self.enriched: List[str] = []
            self._tier2_cache: Dict[str, Any] = {}
            # Build 260 symbols; CHIPUSDT sits at rank ~250 by volume
            for i in range(260):
                sym = "CHIPUSDT" if i == 250 else f"TK{i:03d}USDT"
                vol = float(1_000_000_000 - i * 1_000_000)
                is_chip = sym == "CHIPUSDT"
                self.bulk[sym] = {
                    "symbol": sym,
                    "perp_volume_24h_usd": vol,
                    "mark_price": 1.0,
                    "open_interest_usd": 5_000_000.0,
                    "oi_change_1h_pct": 18.0 if is_chip else 0.1,
                    "oi_accel_15m": 9.5 if is_chip else 0.05,
                    "price_change_1h_pct": 0.1 if is_chip else 0.5,
                    "funding_annualized_pct": 10.0,
                    "basis_pct": 0.05,
                    "exchange_source": "bybit",
                    "positioning_tier": "bulk_only",
                }
                self.ring_deltas[sym] = {
                    "oi_accel_15m": 9.5 if is_chip else 0.05,
                    "price_change_15m_pct": 0.08 if is_chip else 0.2,
                    "price_change_1h_pct": 0.1 if is_chip else 0.5,
                    "funding_shift": 0.0008 if is_chip else 0.0,
                    "basis_shift": 0.45 if is_chip else 0.01,
                    "vol_accel": 65.0 if is_chip else 0.5,
                }

        def get_bulk_snapshot_deltas(self, symbol: str, now_ts: Optional[float] = None):
            return self.ring_deltas.get(symbol, {})

        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            return self.bulk, "bybit"

        async def fetch_historical_klines(self, symbol: str, interval: str = "1h", limit: int = 120, rotate: bool = False):
            return bars

        async def enrich_batch_tier2(self, symbols, bulk_map, max_symbols=80):
            self.enriched.extend(symbols)
            return bulk_map

        def get_exchange_health(self):
            return {"bybit": {"status": "ok"}}

    col = _FakeCollector()
    engine = AdaptiveScreenerEngine(
        collector=col,  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )

    promoted = engine.refresh_anomaly_fast_track(col.bulk, now_ts=now_s)
    assert promoted[0] == "CHIPUSDT"

    fetched = await engine.harvest_step(batch_size=20)
    assert fetched == 20
    assert "CHIPUSDT" in engine._kline_cache
    assert "CHIPUSDT" in col.enriched
    cov = engine.get_universe_coverage()
    assert cov["universe_total"] == 260
    assert cov["universe_studied"] == 20
    assert cov["fast_tracked_count"] == 30


def test_pre_move_features_and_building_vs_actionable_vs_neutral():
    from screener_intelligence import compute_oi_absorption, extract_derivatives_raw

    # Safe absorption formula & None guards
    assert compute_oi_absorption(10.0, 0.5, 1.5) == pytest.approx(5.0, rel=1e-6)
    assert compute_oi_absorption(None, 0.5, 1.5) is None
    assert compute_oi_absorption(5.0, None, 1.5) is None
    assert compute_oi_absorption(5.0, 0.5, None) is None

    raw_d = extract_derivatives_raw(
        {"oi_change_1h_pct": 8.0, "oi_accel_15m": 4.2, "price_change_1h_pct": 0.2},
        atr_pct=1.8,
    )
    assert raw_d["oi_absorption"] == pytest.approx(4.0, rel=1e-6)
    assert raw_d["oi_accel_15m"] == pytest.approx(4.2, rel=1e-6)
    assert "oi_absorption" in FEATURE_NAMES
    assert "oi_accel_15m" in FEATURE_NAMES

    # Verify pre_move_stage: "building" vs "actionable" vs "neutral"
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    rng = np.random.default_rng(321)

    # Mildly positive analogues in a COIL regime -> ev > 0, ev_lcb slightly negative (> -1*se), N_eff >= 1 => "building"
    building_snaps = [
        {
            "symbol": "CHIPUSDT",
            "timeframe": "1h",
            "market": "crypto",
            "z_vector": {
                "atr_pct": -0.7 + float(rng.normal(0, 0.03)),
                "atr_percentile": -0.7 + float(rng.normal(0, 0.03)),
                "oi_change_1h_pct": 0.8 + float(rng.normal(0, 0.03)),
                "rvol_log": 0.7 + float(rng.normal(0, 0.03)),
            },
            "regime_probs": {"coil": 0.7, "trend": 0.1, "chop": 0.1, "squeeze_stress": 0.1},
            "y_4h": 0.25 + float(rng.normal(0, 0.5)),
            "mfe_4h": 0.9,
            "mae_4h": -0.4,
            "created_at": now_iso,
        }
        for _ in range(40)
    ]
    # Strong positive cluster -> ev_lcb > 0 => "actionable"
    actionable_snaps = [
        {
            "symbol": "BTCUSDT",
            "timeframe": "1h",
            "market": "crypto",
            "z_vector": {
                "atr_pct": 0.8 + float(rng.normal(0, 0.02)),
                "kaufman_efficiency": 0.85 + float(rng.normal(0, 0.02)),
                "return_autocorr": 0.7 + float(rng.normal(0, 0.02)),
                "mtf_alignment": 0.8 + float(rng.normal(0, 0.02)),
            },
            "regime_probs": {"coil": 0.1, "trend": 0.7, "chop": 0.1, "squeeze_stress": 0.1},
            "y_4h": 1.6 + float(rng.normal(0, 0.1)),
            "mfe_4h": 2.1,
            "mae_4h": -0.1,
            "created_at": now_iso,
        }
        for _ in range(60)
    ]

    # Flat/choppy neutral cluster -> ev ~ 0, ev_lcb well below 0 => "neutral"
    neutral_snaps = [
        {
            "symbol": "QUIETUSDT",
            "timeframe": "1h",
            "market": "crypto",
            "z_vector": {
                "atr_pct": 0.0 + float(rng.normal(0, 0.03)),
                "kaufman_efficiency": -0.8 + float(rng.normal(0, 0.03)),
                "return_autocorr": -0.9 + float(rng.normal(0, 0.03)),
                "mtf_alignment": 0.0 + float(rng.normal(0, 0.03)),
            },
            "regime_probs": {"coil": 0.1, "trend": 0.1, "chop": 0.7, "squeeze_stress": 0.1},
            "y_4h": float(rng.normal(0.0, 0.7)),
            "mfe_4h": 0.5,
            "mae_4h": -0.5,
            "created_at": now_iso,
        }
        for _ in range(60)
    ]

    # Add a neutral peer with high EV dispersion to check QUIETUSDT stays neutral
    cands = [
        {
            "symbol": "CHIPUSDT",
            "price": 1.0,
            "atr": 0.02,
            "price_change_pct": 0.5,
            "raw_features": {"atr_pct": 1.2, "atr_percentile": 0.1, "oi_change_1h_pct": 8.0, "rvol_log": 0.8},
            "z_self": {"atr_pct": -0.7, "atr_percentile": -0.7, "oi_change_1h_pct": 0.8, "rvol_log": 0.7},
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
        },
        {
            "symbol": "BTCUSDT",
            "price": 90000.0,
            "atr": 1000.0,
            "price_change_pct": 4.0,
            "raw_features": {"atr_pct": 2.5, "kaufman_efficiency": 0.9, "return_autocorr": 0.7, "mtf_alignment": 0.8},
            "z_self": {"atr_pct": 0.8, "kaufman_efficiency": 0.85, "return_autocorr": 0.7, "mtf_alignment": 0.8},
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "full"},
        },
        {
            "symbol": "QUIETUSDT",
            "price": 5.0,
            "atr": 0.1,
            "price_change_pct": -1.0,
            "raw_features": {"atr_pct": 2.0, "kaufman_efficiency": -0.8, "return_autocorr": -0.9, "mtf_alignment": 0.0},
            "z_self": {"atr_pct": 0.0, "kaufman_efficiency": -0.8, "return_autocorr": -0.9, "mtf_alignment": 0.0},
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
        },
    ]

    scored, summary = engine.score_cross_section(
        cands, building_snaps + actionable_snaps + neutral_snaps, timeframe="1h", market="crypto"
    )
    by_sym = {r["symbol"]: r for r in scored}
    assert by_sym["BTCUSDT"]["signal_state"]["pre_move_stage"] == "actionable"
    assert by_sym["CHIPUSDT"]["signal_state"]["pre_move_stage"] == "building"
    assert by_sym["QUIETUSDT"]["signal_state"]["pre_move_stage"] == "neutral"
    assert summary["building_count"] >= 1


@pytest.mark.asyncio
async def test_supabase_snapshot_deduplication_per_candle_bucket():
    store = ScreenerStorage(supabase_url="", service_role_key="")
    ts_same_hour_1 = "2026-12-25T14:05:00+00:00"
    ts_same_hour_2 = "2026-12-25T14:42:00+00:00"
    ts_next_hour = "2026-12-25T15:05:00+00:00"

    saved1 = await store.insert_snapshots(
        [
            {"symbol": "CHIPUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 1.0, "entry_atr": 0.05, "created_at": ts_same_hour_1},
            {"symbol": "CHIPUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 1.01, "entry_atr": 0.05, "created_at": ts_same_hour_2},
        ]
    )
    assert len(saved1) == 1

    saved2 = await store.insert_snapshots(
        [{"symbol": "CHIPUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 1.02, "entry_atr": 0.05, "created_at": ts_same_hour_2}]
    )
    assert len(saved2) == 0

    saved3 = await store.insert_snapshots(
        [{"symbol": "CHIPUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 1.05, "entry_atr": 0.05, "created_at": ts_next_hour}]
    )
    assert len(saved3) == 1


@pytest.mark.asyncio
async def test_analyze_symbol_perp_vs_spot_only(monkeypatch):
    bars = _make_synthetic_bars(n=120, drift=0.001, seed=55)

    class _FakeCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            return (
                {
                    "CHIPUSDT": {
                        "symbol": "CHIPUSDT",
                        "mark_price": 0.5,
                        "index_price": 0.499,
                        "funding_rate": -0.0001,
                        "funding_interval_hours": 8.0,
                        "funding_annualized_pct": -10.95,
                        "basis_pct": 0.2,
                        "open_interest_usd": 12_000_000.0,
                        "perp_volume_24h_usd": 20_000_000.0,
                        "exchange_source": "bybit",
                        "positioning_tier": "bulk_only",
                    }
                },
                "bybit",
            )

        async def enrich_symbol_tier2(self, symbol, base_row=None, force_refresh=False):
            return {
                **(base_row or {"symbol": symbol}),
                "global_ls_ratio": 1.15,
                "positioning_tier": "full",
                "exchange_source": "bybit",
            }

        def get_exchange_health(self):
            return {"bybit": {"status": "ok"}}

    engine = AdaptiveScreenerEngine(
        collector=_FakeCollector(),  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )

    async def _fake_bars(sym: str, tf: str, mkt: str):
        return bars

    monkeypatch.setattr(engine, "_fetch_bars_for_symbol", _fake_bars)

    res_perp = await engine.analyze_symbol("CHIPUSDT", timeframe="1h", market="crypto")
    assert res_perp["market_coverage"] in ("perp_full", "perp_bulk")
    assert res_perp["coin"]["derivatives"] is not None
    assert res_perp["coin"]["derivatives"]["open_interest_usd"] == pytest.approx(12_000_000.0)

    res_spot = await engine.analyze_symbol("SPOTONLYUSDT", timeframe="1h", market="crypto")
    assert res_spot["market_coverage"] == "spot_only"
    assert res_spot["coin"]["derivatives"] is None


def test_equity_tradfi_perps_excluded_and_universe_stable():
    from screener_derivatives import is_equity_or_tradfi_perp, is_valid_usdt_perp_symbol

    for equity in (
        "SAMSUNGUSDT",
        "DUOLUSDT",
        "TSLAUSDT",
        "NVDAUSDT",
        "AAPLUSDT",
        "MSFTUSDT",
        "AMZNUSDT",
        "GOOGLUSDT",
        "METAUSDT",
        "NFLXUSDT",
        "COINUSDT",
        "MSTRUSDT",
        "QQQUSDT",
        "SPYUSDT",
        "XAUUSDT",
        "XAGUSDT",
        "PAXGUSDT",
        "XAUTUSDT",
        "SPX500USDT",
        "NAS100USDT",
    ):
        assert is_equity_or_tradfi_perp(equity) is True, f"Expected equity/TradFi excluded: {equity}"
        assert is_valid_usdt_perp_symbol(equity) is False, f"Expected rejected from crypto perp pool: {equity}"

    # Metadata-driven rejection catches unlisted tokenized equities dynamically
    assert is_equity_or_tradfi_perp("NEWSTOCKUSDT", {"symbolType": "stock"}) is True
    assert is_equity_or_tradfi_perp("NEWTFIUSDT", {"isTradFi": True}) is True
    assert is_valid_usdt_perp_symbol("SPXUSDT") is True  # crypto memecoin SPX6900 must remain valid
    assert is_valid_usdt_perp_symbol("BTCUSDT") is True

    # Universe registry stability across transient HYB -> BY drop + zero-vol / zero-OI filtering
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    t0 = 1_766_628_000.0
    hyb_bulk = {
        "BTCUSDT": {"perp_volume_24h_usd": 1e9, "open_interest_usd": 5e8, "exchange_source": "hybrid"},
        "ETHUSDT": {"perp_volume_24h_usd": 8e8, "open_interest_usd": 3e8, "exchange_source": "hybrid"},
        "SOLUSDT": {"perp_volume_24h_usd": 5e8, "open_interest_usd": 2e8, "exchange_source": "hybrid"},
        "SAMSUNGUSDT": {"perp_volume_24h_usd": 9e8, "open_interest_usd": 4e8, "exchange_source": "bybit"},
        "DUOLUSDT": {"perp_volume_24h_usd": 7e8, "open_interest_usd": 1e8, "exchange_source": "bybit"},
        "DEADVOLUSDT": {"perp_volume_24h_usd": 0.0, "open_interest_usd": 1e6, "exchange_source": "bybit"},
        "DEADOIUSDT": {"perp_volume_24h_usd": 1e6, "open_interest_usd": 0.0, "exchange_source": "bybit"},
    }
    ordered1 = engine._update_active_universe(hyb_bulk, now_ts=t0)
    assert ordered1 == ["BTCUSDT", "ETHUSDT", "SOLUSDT"]

    # Transient single-exchange refresh drops SOLUSDT briefly; universe_total stays stable at 3
    by_bulk = {
        "BTCUSDT": {"perp_volume_24h_usd": 1e9, "open_interest_usd": 5e8, "exchange_source": "bybit"},
        "ETHUSDT": {"perp_volume_24h_usd": 8e8, "open_interest_usd": 3e8, "exchange_source": "bybit"},
    }
    ordered2 = engine._update_active_universe(by_bulk, now_ts=t0 + 60.0)
    assert len(ordered2) == 3
    assert set(ordered2) == {"BTCUSDT", "ETHUSDT", "SOLUSDT"}


def test_building_stage_rejects_chop_and_mae_gt_mfe_and_sets_building_direction():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    rng = np.random.default_rng(2026)

    def _cluster(sym: str, z_base: Dict[str, float], reg: Dict[str, float], y_mean: float, y_std: float, mfe: float, mae: float, n: int = 45):
        return [
            {
                "symbol": sym,
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": {k: v + float(rng.normal(0, 0.02)) for k, v in z_base.items()},
                "regime_probs": reg,
                "y_4h": y_mean + float(rng.normal(0, y_std)),
                "mfe_4h": mfe,
                "mae_4h": mae,
                "created_at": now_iso,
            }
            for _ in range(n)
        ]

    # 1) Valid LONG coil launchpad (MFE > |MAE|, non-chop) -> building, building_direction="long"
    z_long = {"atr_pct": -0.8, "atr_percentile": -0.8, "oi_change_1h_pct": 0.9, "rvol_log": 0.8}
    snaps = _cluster("COILLONGUSDT", z_long, {"coil": 0.7, "trend": 0.1, "chop": 0.1, "squeeze_stress": 0.1}, 0.04, 0.55, 1.35, -0.42, n=80)

    # 2) Valid SHORT squeeze launchpad (|MAE| > MFE for short, non-chop) -> building, building_direction="short"
    z_short = {"funding_annualized_pct": 0.9, "basis_pct": 0.9, "whale_retail_divergence": -0.9, "taker_bs_log": -0.6}
    snaps += _cluster("SQSHORTUSDT", z_short, {"coil": 0.15, "trend": 0.15, "chop": 0.1, "squeeze_stress": 0.6}, -0.27, 0.55, 0.38, -1.42, n=80)

    # 3) MNTUSDT-like setup with MAE > MFE (+0.62 / -0.94) on long candidate -> MUST be rejected (neutral)
    z_bad_ex = {"atr_pct": -0.5, "atr_percentile": -0.6, "oi_change_1h_pct": -0.2, "rvol_log": 0.4}
    snaps += _cluster("MNTUSDT", z_bad_ex, {"coil": 0.6, "trend": 0.15, "chop": 0.15, "squeeze_stress": 0.1}, 0.14, 0.55, 0.62, -0.94, n=80)

    # 4) Chop-dominant setup even with MFE > |MAE| -> MUST be rejected (neutral)
    z_chop = {"atr_pct": 0.0, "kaufman_efficiency": -0.9, "return_autocorr": -0.9, "mtf_alignment": 0.0}
    snaps += _cluster("CHOPUSDT", z_chop, {"coil": 0.1, "trend": 0.05, "chop": 0.75, "squeeze_stress": 0.1}, 0.14, 0.55, 1.2, -0.4, n=80)

    # 5) Anchor actionable peer so top tail contains only strong actionable anchors
    z_act = {"atr_pct": 0.9, "kaufman_efficiency": 0.9, "return_autocorr": 0.9, "mtf_alignment": 0.9}
    snaps += _cluster("ANCHORUSDT", z_act, {"coil": 0.1, "trend": 0.7, "chop": 0.1, "squeeze_stress": 0.1}, 1.8, 0.1, 2.3, -0.1, n=80)

    cands = [
        {"symbol": "COILLONGUSDT", "price": 1.0, "atr": 0.02, "price_change_pct": 0.5, "raw_features": {"atr_pct": 1.1, "atr_percentile": 0.1, "oi_change_1h_pct": 7.0, "rvol_log": 0.8}, "z_self": z_long, "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"}},
        {"symbol": "SQSHORTUSDT", "price": 2.0, "atr": 0.05, "price_change_pct": -0.5, "raw_features": {"funding_annualized_pct": 80.0, "basis_pct": 0.5, "whale_retail_divergence": -0.5, "taker_bs_log": -0.4}, "z_self": z_short, "derivatives": {"exchange_source": "bybit", "positioning_tier": "full"}},
        {"symbol": "MNTUSDT", "price": 0.8, "atr": 0.02, "price_change_pct": 0.2, "raw_features": {"atr_pct": 1.5, "atr_percentile": 0.2, "oi_change_1h_pct": -1.0, "rvol_log": 0.4}, "z_self": z_bad_ex, "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"}},
        {"symbol": "CHOPUSDT", "price": 3.0, "atr": 0.06, "price_change_pct": 0.0, "raw_features": {"atr_pct": 2.0, "kaufman_efficiency": 0.05, "return_autocorr": -0.4, "mtf_alignment": 0.0}, "z_self": z_chop, "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"}},
        {"symbol": "ANCHORUSDT", "price": 100.0, "atr": 1.5, "price_change_pct": 5.0, "raw_features": {"atr_pct": 2.5, "kaufman_efficiency": 0.9, "return_autocorr": 0.8, "mtf_alignment": 0.9}, "z_self": z_act, "derivatives": {"exchange_source": "bybit", "positioning_tier": "full"}},
    ]

    # Pass neutral IC weights so KNN analogue EV, excursion asymmetry & regime structure govern cleanly
    zero_ic = {
        "ic_weights": {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES},
        "effective_n": {m: 0.0 for m in (*REGIME_NAMES, "global")},
        "sample_count": 0,
        "target_std_atr": 1.0,
    }
    scored, _ = engine.score_cross_section(
        cands, snaps, timeframe="1h", market="crypto", ic_state=zero_ic
    )
    by_sym = {r["symbol"]: r for r in scored}

    assert by_sym["ANCHORUSDT"]["signal_state"]["pre_move_stage"] == "actionable"
    assert by_sym["ANCHORUSDT"]["signal_state"]["building_direction"] is None

    assert by_sym["COILLONGUSDT"]["signal_state"]["pre_move_stage"] == "building"
    assert by_sym["COILLONGUSDT"]["signal_state"]["building_direction"] == "long"

    assert by_sym["SQSHORTUSDT"]["signal_state"]["pre_move_stage"] == "building"
    assert by_sym["SQSHORTUSDT"]["signal_state"]["building_direction"] == "short"

    # Rejected: MAE > MFE and Chop-dominant
    assert by_sym["MNTUSDT"]["signal_state"]["pre_move_stage"] == "neutral"
    assert by_sym["MNTUSDT"]["signal_state"]["building_direction"] is None

    assert by_sym["CHOPUSDT"]["signal_state"]["pre_move_stage"] == "neutral"
    assert by_sym["CHOPUSDT"]["signal_state"]["building_direction"] is None


# ── Part 7: Phase G Upgrade — Anti-Flap Building, Priority B Tier-2 Sweeper, 429 Backoff ──


def test_building_anti_flap_hysteresis_sticky_timestamp_and_cooldown():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    now_iso = datetime.now(timezone.utc).isoformat()

    def _cluster(z_base: Dict[str, float], reg: Dict[str, float], y_mean: float, y_spread: float, mfe: float, mae: float, n: int = 80):
        return [
            {
                "symbol": "SUPERUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": dict(z_base),
                "regime_probs": reg,
                "y_4h": y_mean + (y_spread if i % 2 == 0 else -y_spread),
                "mfe_4h": mfe,
                "mae_4h": mae,
                "created_at": now_iso,
            }
            for i in range(n)
        ]

    z_super = {"atr_pct": -0.7, "atr_percentile": -0.7, "oi_change_1h_pct": 0.9, "rvol_log": 0.8}
    z_chop = {"atr_pct": 0.0, "kaufman_efficiency": -0.95, "return_autocorr": -0.95, "mtf_alignment": 0.0}
    z_act = {"atr_pct": 0.9, "kaufman_efficiency": 0.9, "return_autocorr": 0.9, "mtf_alignment": 0.9}
    zero_ic = {
        "ic_weights": {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES},
        "effective_n": {m: 0.0 for m in (*REGIME_NAMES, "global")},
        "sample_count": 0,
        "target_std_atr": 1.0,
    }

    snaps_enter = (
        _cluster(z_super, {"coil": 0.72, "trend": 0.1, "chop": 0.1, "squeeze_stress": 0.08}, 0.24, 0.45, 1.3, -0.45)
        + _cluster(z_act, {"coil": 0.1, "trend": 0.7, "chop": 0.1, "squeeze_stress": 0.1}, 1.8, 0.1, 2.3, -0.1)
    )
    cands_super = [
        {
            "symbol": "SUPERUSDT",
            "price": 1.25,
            "atr": 0.05,
            "price_change_pct": 1.5,
            "raw_features": {"atr_pct": 1.3, "atr_percentile": 0.12, "oi_change_1h_pct": 6.0, "rvol_log": 0.8},
            "z_self": z_super,
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
        },
        {
            "symbol": "ANCHORUSDT",
            "price": 100.0,
            "atr": 1.5,
            "price_change_pct": 4.0,
            "raw_features": {"atr_pct": 2.5, "kaufman_efficiency": 0.9, "return_autocorr": 0.8, "mtf_alignment": 0.9},
            "z_self": z_act,
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "full"},
        },
    ]

    t0 = 1_766_628_000.0
    # Scan 1 (cold boot): SUPERUSDT enters building with sticky building_entered_at
    s1, _ = engine.score_cross_section(cands_super, snaps_enter, timeframe="1h", market="crypto", ic_state=zero_ic, now_epoch=t0)
    sup1 = next(r for r in s1 if r["symbol"] == "SUPERUSDT")
    assert sup1["signal_state"]["pre_move_stage"] == "building"
    assert sup1["signal_state"]["building_direction"] == "long"
    sticky_ts = sup1["signal_state"]["building_entered_at"]
    assert sticky_ts is not None
    assert sup1["signal_state"]["entry_price"] == pytest.approx(1.25)

    # Scan 2 (minor tick jitter: raw LCB dips slightly to ~ -0.60*se, raw regime wobbles slightly toward chop)
    # MUST STAY HELD in building with EXACT same sticky building_entered_at (NO blink-out!)
    snaps_jitter = (
        _cluster(z_super, {"coil": 0.45, "trend": 0.1, "chop": 0.38, "squeeze_stress": 0.07}, 0.08, 0.50, 0.95, -0.55)
        + _cluster(z_act, {"coil": 0.1, "trend": 0.7, "chop": 0.1, "squeeze_stress": 0.1}, 1.8, 0.1, 2.3, -0.1)
    )
    cands_jitter = [
        {**cands_super[0], "price": 1.28, "z_self": z_super},
        cands_super[1],
    ]
    # Simulate a minor smoothed LCB tick around -0.55 * ev_std_err inside the hold band [-1.0*se, -0.5*se]
    st = engine._prev_state[("crypto", "1h", "SUPERUSDT")]
    st["smoothed_ev_long"] = 0.08
    st["smoothed_lcb_long"] = -0.045
    s2, _ = engine.score_cross_section(cands_jitter, snaps_jitter, timeframe="1h", market="crypto", ic_state=zero_ic, now_epoch=t0 + 420.0)
    sup2 = next(r for r in s2 if r["symbol"] == "SUPERUSDT")
    assert sup2["signal_state"]["pre_move_stage"] == "building"
    assert sup2["signal_state"]["building_entered_at"] == sticky_ts
    assert sup2["signal_state"]["transition"] == "steady"
    assert sup2["signal_state"]["active_age_seconds"] == 420
    # Verify smoothed_ev_lcb really sat inside the anti-flap hold band (-1.0*se < sm_lcb <= -0.5*se)
    assert sup2["signal_state"]["smoothed_ev_lcb"] > -1.0 * sup2["quant"]["ev_std_err"]
    assert sup2["signal_state"]["smoothed_ev_lcb"] < 0.0

    # Read-only call (update_state=False) must NOT mutate or overwrite building state
    snap_before = dict(engine._prev_state[("crypto", "1h", "SUPERUSDT")])
    ro, _ = engine.score_cross_section([cands_super[0]], [], timeframe="1h", market="crypto", ic_state=zero_ic, update_state=False, now_epoch=t0 + 450.0)
    assert ro[0]["signal_state"]["pre_move_stage"] == "building"
    assert ro[0]["signal_state"]["building_entered_at"] == sticky_ts
    assert engine._prev_state[("crypto", "1h", "SUPERUSDT")] == snap_before

    # Genuine invalidation (strong chop dominance + negative smoothed EV/LCB) -> drops cleanly & sets cooldown=3
    st["smoothed_ev_long"] = -0.4
    st["smoothed_lcb_long"] = -1.2
    st["smoothed_ev_short"] = -0.4
    st["smoothed_lcb_short"] = -1.2
    st["smoothed_regime_probs"] = {"coil": 0.1, "trend": 0.1, "chop": 0.72, "squeeze_stress": 0.08}
    cands_chop = [
        {
            "symbol": "SUPERUSDT",
            "price": 1.18,
            "atr": 0.05,
            "price_change_pct": -3.0,
            "raw_features": {"atr_pct": 2.0, "kaufman_efficiency": 0.05, "return_autocorr": -0.5, "mtf_alignment": 0.0},
            "z_self": z_chop,
            "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
        },
        cands_super[1],
    ]
    s3, _ = engine.score_cross_section(cands_chop, [], timeframe="1h", market="crypto", ic_state=zero_ic, now_epoch=t0 + 480.0)
    sup3 = next(r for r in s3 if r["symbol"] == "SUPERUSDT")
    assert sup3["signal_state"]["pre_move_stage"] == "neutral"
    assert sup3["signal_state"]["building_entered_at"] is None
    assert engine._prev_state[("crypto", "1h", "SUPERUSDT")]["building_cooldown_scans"] == 3

    # Cooldown prevents immediate re-entry chatter when mild qualifying scan occurs right after drop
    st_cd = engine._prev_state[("crypto", "1h", "SUPERUSDT")]
    st_cd["smoothed_ev_long"] = 0.08
    st_cd["smoothed_lcb_long"] = -0.05
    st_cd["smoothed_ev_short"] = -0.2
    st_cd["smoothed_lcb_short"] = -0.5
    st_cd["smoothed_regime_probs"] = {"coil": 0.7, "trend": 0.1, "chop": 0.1, "squeeze_stress": 0.1}
    st_cd["smoothed_excursion_margin"] = 0.6
    s4, _ = engine.score_cross_section(cands_super, snaps_jitter, timeframe="1h", market="crypto", ic_state=zero_ic, now_epoch=t0 + 510.0)
    sup4 = next(r for r in s4 if r["symbol"] == "SUPERUSDT")
    assert sup4["signal_state"]["pre_move_stage"] == "neutral"
    assert engine._prev_state[("crypto", "1h", "SUPERUSDT")]["building_cooldown_scans"] == 2


@pytest.mark.asyncio
async def test_priority_b_tier2_ls_sweeper_enriches_midcap_and_feeds_scan_market(monkeypatch):
    bars = _make_synthetic_bars(n=100, drift=0.001, seed=404)

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        sym = request.url.params.get("symbol", "")
        if "/futures/data/globalLongShortAccountRatio" in url:
            ratio = "0.78" if sym == "CHIPUSDT" else "1.10"
            return httpx.Response(200, json=[{"longShortRatio": ratio}])
        if "/futures/data/topLongShortAccountRatio" in url:
            ratio = "1.22" if sym == "CHIPUSDT" else "1.15"
            return httpx.Response(200, json=[{"longShortRatio": ratio}])
        if "/futures/data/topLongShortPositionRatio" in url:
            ratio = "1.48" if sym == "CHIPUSDT" else "1.18"
            return httpx.Response(200, json=[{"longShortRatio": ratio}])
        if "/futures/data/takerlongshortRatio" in url:
            return httpx.Response(200, json=[{"buySellRatio": "1.32"}])
        if "/futures/data/openInterestHist" in url:
            pytest.fail("Priority B sweeper must skip openInterestHist when >=1h OI history exists")
        return httpx.Response(404, json={})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        collector = DerivativesCollector(http_client=client)
        # Build 260 active perps with CHIPUSDT at rank #250
        bulk: Dict[str, Dict[str, Any]] = {}
        now_ep = time.time()
        for i in range(260):
            sym = "CHIPUSDT" if i == 250 else f"M{i:03d}USDT"
            bulk[sym] = {
                "symbol": sym,
                "mark_price": 0.42 if sym == "CHIPUSDT" else 1.0,
                "index_price": 0.419 if sym == "CHIPUSDT" else 1.0,
                "funding_rate": -0.0001,
                "funding_interval_hours": 8.0,
                "funding_annualized_pct": -10.95,
                "basis_pct": 0.24,
                "open_interest_usd": 12_000_000.0,
                "oi_change_1h_pct": 4.2,
                "perp_volume_24h_usd": float(1_000_000_000 - i * 1_000_000),
                "exchange_source": "binance",
                "positioning_tier": "bulk_only",
            }
            # Simulate >=1h of ring history so Priority B skips openInterestHist
            collector._record_ring_snapshot(sym, now_ep - 3900.0, 11_500_000.0, 0.40)
            collector._record_ring_snapshot(sym, now_ep, 12_000_000.0, 0.42)
        collector._bulk_cache = (time.monotonic() + 300.0, bulk, "binance")

        engine = AdaptiveScreenerEngine(
            collector=collector,
            storage=ScreenerStorage(supabase_url="", service_role_key=""),
        )
        ordered = engine._update_active_universe(bulk)
        assert len(ordered) == 260
        assert ordered.index("CHIPUSDT") == 250

        # Pre-populate warm kline cache for CHIPUSDT and top symbols (NO manual analyze_symbol!)
        for s in (*ordered[:30], "CHIPUSDT"):
            engine.store_bars_in_cache(s, bars)

        # Force Priority B turn and position cursor directly at CHIPUSDT
        pool_a, pool_b = engine._tier2_priority_pools(bulk)
        assert "CHIPUSDT" in pool_b
        engine._tier2_prefer_b = True
        engine._tier2_sweep_cursor_b = pool_b.index("CHIPUSDT")

        enriched = await engine.tier2_sweep_step(batch_size=4)
        assert enriched == 4
        assert collector.has_fresh_full_ls("CHIPUSDT") is True

        # scan_market MUST merge Priority B cached Tier-2 L/S data and expose full_ls_studied
        payload = await engine.scan_market(timeframe="1h", limit=500, market="crypto")
        chip_row = next(c for c in payload["coins"] if c["symbol"] == "CHIPUSDT")
        assert chip_row["derivatives"]["positioning_tier"] == "full"
        assert chip_row["derivatives"]["global_ls_ratio"] == pytest.approx(0.78, rel=1e-6)
        assert chip_row["derivatives"]["top_positions_ls_ratio"] == pytest.approx(1.48, rel=1e-6)
        assert chip_row["derivatives"]["whale_retail_divergence"] == pytest.approx(math.log(1.48 / 0.78), rel=1e-5)
        assert payload["market_summary"]["full_ls_studied"] == 4
        assert payload["engine_health"]["full_ls_studied"] == 4


@pytest.mark.asyncio
async def test_tier2_sweeper_429_backoff_pauses_cleanly_without_fabricating():
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(429, text="Too many requests")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        collector = DerivativesCollector(http_client=client)
        bulk = {
            "CHIPUSDT": {
                "symbol": "CHIPUSDT",
                "perp_volume_24h_usd": 5_000_000.0,
                "open_interest_usd": 1_000_000.0,
                "exchange_source": "binance",
                "positioning_tier": "bulk_only",
            }
        }
        collector._bulk_cache = (time.monotonic() + 300.0, bulk, "binance")

        engine = AdaptiveScreenerEngine(
            collector=collector,
            storage=ScreenerStorage(supabase_url="", service_role_key=""),
        )
        engine._update_active_universe(bulk)

        # First sweep hits 429 -> engages backoff without fabricating 0 or 1.0 L/S values
        res1 = await engine.tier2_sweep_step(batch_size=4)
        assert res1 == 0
        assert collector.is_tier2_backed_off() is True
        assert collector.get_exchange_health()["binance"]["status"] == "rate_limited"
        assert collector.has_fresh_full_ls("CHIPUSDT") is False
        assert collector.count_fresh_full_ls(["CHIPUSDT"]) == 0
        calls_after_first = call_count
        assert calls_after_first > 0

        # Second sweep immediately skips cleanly without sending any HTTP requests
        res2 = await engine.tier2_sweep_step(batch_size=4)
        assert res2 == 0
        assert call_count == calls_after_first


@pytest.mark.asyncio
async def test_bybit_only_lightusdt_partial_ls_oi_history_sorting_and_no_priority_a_starvation():
    """When Binance is on 451 geo-block cooldown:
    - Bybit v5 populates real global_ls_ratio (limit=2 sorted by ts) & oi_change_1h/4h/24h (sorted safely by ts!).
    - Positioning tier is 'partial_ls' (never fabricating top_acc / top_pos / whale_retail_divergence).
    - tier2_fetched_at TTL prevents Priority A starvation so Priority B advances past 105 coins cleanly.
    """
    base_ts = 1_766_700_000_000
    # Provide 25 hourly OI points in ASCENDING order deliberately to prove timestamp sorting prevents inverted signs!
    # Oldest = 100.0 -> 4h ago = 110.0 -> 1h ago = 120.0 -> newest = 132.0
    oi_asc = []
    for h in range(25):
        if h == 0:
            val = 100.0
        elif h == 20:
            val = 110.0
        elif h == 23:
            val = 120.0
        elif h == 24:
            val = 132.0
        else:
            val = 105.0
        oi_asc.append({"timestamp": str(base_ts + h * 3_600_000), "openInterest": f"{val:.2f}"})

    bybit_calls: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        sym = request.url.params.get("symbol", "")
        if "fapi.binance.com" in url:
            return httpx.Response(451, text="Service unavailable from a restricted location")
        if "api.bybit.com/v5/market/account-ratio" in url:
            bybit_calls.append(f"ls:{sym}")
            assert request.url.params.get("limit") == "2"
            # Intentionally return older row first so timestamp sorting picks newest (0.60 / 0.40 = 1.50)
            return httpx.Response(
                200,
                json={
                    "retCode": 0,
                    "result": {
                        "list": [
                            {"timestamp": str(base_ts), "buyRatio": "0.45", "sellRatio": "0.55"},
                            {"timestamp": str(base_ts + 3_600_000), "buyRatio": "0.60", "sellRatio": "0.40"},
                        ]
                    },
                },
            )
        if "api.bybit.com/v5/market/open-interest" in url:
            bybit_calls.append(f"oi:{sym}")
            return httpx.Response(200, json={"retCode": 0, "result": {"list": oi_asc}})
        if "www.okx.com" in url:
            return httpx.Response(200, json={"code": "0", "data": []})
        return httpx.Response(404, json={})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        collector = DerivativesCollector(http_client=client)
        # Put Binance into 451 geo-block cooldown
        collector._health["binance"].mark_failure(451, "geo blocked")

        # 200-coin universe with LIGHTUSDT in Priority A (top 50)
        bulk: Dict[str, Dict[str, Any]] = {}
        for i in range(200):
            sym = "LIGHTUSDT" if i == 10 else f"C{i:03d}USDT"
            bulk[sym] = {
                "symbol": sym,
                "perp_volume_24h_usd": float(1_000_000_000 - i * 1_000_000),
                "open_interest_usd": 5_000_000.0,
                "exchange_source": "bybit",
                "positioning_tier": "bulk_only",
            }
        collector._bulk_cache = (time.monotonic() + 600.0, bulk, "bybit")

        # Enrich LIGHTUSDT directly
        enriched_light = await collector.enrich_symbol_tier2("LIGHTUSDT", bulk["LIGHTUSDT"])
        assert enriched_light["positioning_tier"] == "partial_ls"
        assert enriched_light["global_ls_ratio"] == pytest.approx(1.50, rel=1e-6)
        assert enriched_light["top_accounts_ls_ratio"] is None
        assert enriched_light["top_positions_ls_ratio"] is None
        assert enriched_light["whale_retail_divergence"] is None
        assert enriched_light["oi_change_1h_pct"] == pytest.approx(((132.0 - 120.0) / 120.0) * 100.0, rel=1e-5)
        assert enriched_light["oi_change_4h_pct"] == pytest.approx(((132.0 - 110.0) / 110.0) * 100.0, rel=1e-5)
        assert enriched_light["oi_change_24h_pct"] == pytest.approx(((132.0 - 100.0) / 100.0) * 100.0, rel=1e-5)
        assert collector.has_fresh_full_ls("LIGHTUSDT") is False
        assert collector.has_fresh_ls("LIGHTUSDT") is True
        assert collector.has_fresh_tier2_attempt("LIGHTUSDT", 600.0) is True

        # Now verify 1:3 A/B turn schedule marches steadily past 105 coins WITHOUT re-fetching partial_ls LIGHTUSDT
        engine = AdaptiveScreenerEngine(
            collector=collector,
            storage=ScreenerStorage(supabase_url="", service_role_key=""),
        )
        engine._update_active_universe(bulk)
        pool_a, pool_b = engine._tier2_priority_pools(bulk)
        assert len(pool_a) == 50
        assert len(pool_b) == 150

        # Pre-seed ALL Priority A coins as fresh partial_ls (tier2_fetched_at = now)
        now_m = time.monotonic()
        for s in pool_a:
            collector._tier2_fetched_at[s] = now_m
            collector._tier2_cache[s] = (
                now_m + 600.0,
                {"global_ls_ratio": 1.25, "positioning_tier": "partial_ls", "tier2_fetched_at": now_m},
            )

        # Simulate 25 batches of size 6 (150 Priority B slots) — MUST visit all 150 Priority B coins without touching Priority A!
        visited_b = set()
        for _ in range(25):
            pa, pb = engine.pick_next_tier2_batch(bulk, batch_size=6, now_mono=now_m + 10.0)
            assert pa == [], f"Priority A should yield while within 10m TTL, got {pa}"
            visited_b.update(pb)
            for s in pb:
                collector._tier2_fetched_at[s] = now_m + 10.0
                collector._tier2_cache[s] = (
                    now_m + 1510.0,
                    {"global_ls_ratio": 1.1, "positioning_tier": "partial_ls", "tier2_fetched_at": now_m + 10.0},
                )
        assert len(visited_b) == 150
        assert collector.count_fresh_ls(list(bulk.keys()), now_mono=now_m + 10.0) == 200
        assert collector.count_fresh_full_ls(list(bulk.keys()), now_mono=now_m + 10.0) == 0


@pytest.mark.asyncio
async def test_1_to_3_priority_ab_schedule_advances_past_105_coins_and_okx_top_traders():
    """Verify exact 1:3 A/B turn ratio (1 A batch, 3 B batches) and OKX top-trader fallback."""
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "fapi.binance.com" in url:
            return httpx.Response(429, text="rate limited")
        if "api.bybit.com/v5/market/account-ratio" in url:
            return httpx.Response(200, json={"retCode": 0, "result": {"list": [{"timestamp": "1000", "buyRatio": "0.52", "sellRatio": "0.48"}]}})
        if "api.bybit.com/v5/market/open-interest" in url:
            return httpx.Response(200, json={"retCode": 0, "result": {"list": []}})
        if "long-short-account-ratio-contract-top-trader" in url:
            return httpx.Response(200, json={"code": "0", "data": [["1000", "1.30"]]})
        if "long-short-position-ratio-contract-top-trader" in url:
            return httpx.Response(200, json={"code": "0", "data": [["1000", "1.55"]]})
        if "taker-volume-contract" in url:
            return httpx.Response(200, json={"code": "0", "data": [["1000", "100", "140"]]})
        if "long-short-account-ratio" in url:
            return httpx.Response(200, json={"code": "0", "data": [["1000", "1.05"]]})
        return httpx.Response(200, json={"code": "0", "data": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        collector = DerivativesCollector(http_client=client)
        # Binance 429 must NOT put Binance into 451 geo-block cooldown or block Bybit/OKX fallback!
        enriched = await collector.enrich_symbol_tier2("BTCUSDT", {"symbol": "BTCUSDT", "funding_rate": 0.0001})
        assert collector._health["binance"].in_geo_block() is False
        assert collector._health["binance"].in_rate_limit() is True
        assert collector.is_tier2_backed_off(source="binance") is True
        assert collector.is_tier2_backed_off() is False  # Bybit & OKX remain healthy!
        assert enriched["positioning_tier"] == "full"
        assert enriched["top_accounts_ls_ratio"] == pytest.approx(1.30, rel=1e-6)
        assert enriched["top_positions_ls_ratio"] == pytest.approx(1.55, rel=1e-6)
        assert enriched["taker_buy_sell_ratio"] == pytest.approx(1.40, rel=1e-6)
        assert enriched["whale_retail_divergence"] == pytest.approx(math.log(1.55 / (0.52 / 0.48)), rel=1e-5)

        # Verify 1:3 A/B turn schedule across 40 turns on a 250-coin universe
        bulk = {
            f"U{i:03d}USDT": {
                "symbol": f"U{i:03d}USDT",
                "perp_volume_24h_usd": float(1_000_000_000 - i * 1_000_000),
                "open_interest_usd": 5_000_000.0,
                "exchange_source": "bybit",
                "positioning_tier": "bulk_only",
            }
            for i in range(250)
        }
        engine = AdaptiveScreenerEngine(
            collector=DerivativesCollector(),
            storage=ScreenerStorage(supabase_url="", service_role_key=""),
        )
        engine._update_active_universe(bulk)
        now_m = time.monotonic()
        a_turns = 0
        b_turns = 0
        seen_all = set()
        for _ in range(40):
            pa, pb = engine.pick_next_tier2_batch(bulk, batch_size=6, now_mono=now_m)
            if pa:
                a_turns += 1
            if pb:
                b_turns += 1
            for s in (*pa, *pb):
                seen_all.add(s)
                engine.collector._tier2_fetched_at[s] = now_m
                engine.collector._tier2_cache[s] = (
                    now_m + 600.0,
                    {"global_ls_ratio": 1.1, "positioning_tier": "partial_ls", "tier2_fetched_at": now_m},
                )
        # First 50 in A take 9 batches (54/6 = 9 A-turns); B gets 3x as many turns -> easily sweeps past 105 (all 240+ coins!)
        assert len(seen_all) > 105
        assert len(seen_all) == 240  # 40 batches * 6 symbols = 240 unique symbols with zero wasted re-fetches!
        assert b_turns >= 3 * a_turns


# ── Part 7: Phase G Final Decision Layer — 5-Pillar Ranking & Anti-Flap ──────


def _make_positive_snaps(count: int = 50, y_val: float = 1.4, seed: int = 123) -> List[Dict[str, Any]]:
    rng = np.random.default_rng(seed)
    now_iso = datetime.now(timezone.utc).isoformat()
    snaps: List[Dict[str, Any]] = []
    for _ in range(count):
        z = {
            "atr_pct": 0.6 + float(rng.normal(0, 0.05)),
            "kaufman_efficiency": 0.7 + float(rng.normal(0, 0.05)),
            "return_autocorr": 0.4 + float(rng.normal(0, 0.05)),
        }
        snaps.append(
            {
                "symbol": "ANCHOR",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": z,
                "regime_probs": {"coil": 0.5, "trend": 0.2, "chop": 0.1, "squeeze_stress": 0.2},
                "y_4h": y_val + float(rng.normal(0, 0.12)),
                "mfe_4h": max(y_val + 0.5, 0.4),
                "mae_4h": min(y_val - 1.6, -0.25),
                "created_at": now_iso,
            }
        )
    return snaps


def test_five_pillar_dip_beats_chased_long_and_falling_knife():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    snaps = _make_positive_snaps(count=55, y_val=1.5)

    dip_cand = {
        "symbol": "DIPUSDT",
        "price": 100.0,
        "atr": 2.0,
        "price_change_pct": 0.8,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.2,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -1.2,
            "ema20_stretch_atr": -1.0,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "whale_retail_divergence": 0.65,
            "oi_absorption": 1.2,
            "oi_accel_15m": 2.0,
            "funding_annualized_pct": -15.0,
            "spot_perp_vol_ratio": 0.8,
            "taker_bs_log": 0.55,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.7,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -1.2,
            "ema20_stretch_atr": -1.0,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "whale_retail_divergence": 1.4,
            "oi_absorption": 1.1,
            "oi_accel_15m": 1.3,
            "funding_annualized_pct": -0.9,
            "spot_perp_vol_ratio": 0.7,
            "taker_bs_log": 0.9,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }
    chased_cand = {
        "symbol": "CHASEDUSDT",
        "price": 120.0,
        "atr": 2.0,
        "price_change_pct": 18.0,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.8,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 2.4,
            "ema20_stretch_atr": 2.2,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "whale_retail_divergence": -0.2,
            "oi_absorption": -0.3,
            "oi_accel_15m": 0.1,
            "funding_annualized_pct": 35.0,
            "spot_perp_vol_ratio": 0.2,
            "taker_bs_log": 0.2,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": 0.7,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 2.4,
            "ema20_stretch_atr": 2.2,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "whale_retail_divergence": -0.5,
            "oi_absorption": -0.4,
            "oi_accel_15m": 0.1,
            "funding_annualized_pct": 1.2,
            "spot_perp_vol_ratio": -0.3,
            "taker_bs_log": 0.2,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }
    knife_cand = {
        "symbol": "KNIFEUSDT",
        "price": 70.0,
        "atr": 3.0,
        "price_change_pct": -22.0,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.3,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -3.6,
            "ema20_stretch_atr": -3.4,
            "rvol_log": 0.8,
            "mtf_alignment": 0.5,
            "whale_retail_divergence": 0.5,
            "oi_absorption": 0.8,
            "oi_accel_15m": 1.5,
            "funding_annualized_pct": -10.0,
            "spot_perp_vol_ratio": 0.5,
            "taker_bs_log": 0.4,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.5,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -3.6,
            "ema20_stretch_atr": -3.4,
            "rvol_log": 0.8,
            "mtf_alignment": 0.5,
            "whale_retail_divergence": 1.1,
            "oi_absorption": 0.7,
            "oi_accel_15m": 1.0,
            "funding_annualized_pct": -0.7,
            "spot_perp_vol_ratio": 0.4,
            "taker_bs_log": 0.7,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }

    scored, _ = engine.score_cross_section(
        [dip_cand, chased_cand, knife_cand],
        snaps,
        timeframe="1h",
        market="crypto",
        now_epoch=1_766_628_000.0,
    )
    by_sym = {c["symbol"]: c for c in scored}
    dip = by_sym["DIPUSDT"]
    chased = by_sym["CHASEDUSDT"]
    knife = by_sym["KNIFEUSDT"]

    assert dip["setup_ranking"]["setup_rank"] == 1
    assert dip["setup_ranking"]["direction"] == "long"
    assert dip["setup_ranking"]["setup_archetype"] == "dip_accumulation"
    assert dip["setup_ranking"]["ignition_status"] == "igniting"
    assert dip["setup_ranking"]["confluence_tier"] == "full_confluence"

    # Already-pumped long MUST be marked extended and ranked behind DIPUSDT
    assert chased["setup_ranking"]["ignition_status"] == "extended"
    assert chased["setup_ranking"]["setup_archetype"] == "extended_late"
    assert chased["setup_ranking"]["setup_rank"] > dip["setup_ranking"]["setup_rank"]

    # Falling-knife guard: smoothed_s > 2.5 MUST block full_confluence and damp location score
    assert knife["setup_ranking"]["confluence_tier"] != "full_confluence"
    assert knife["setup_ranking"]["pillars"]["location"] < dip["setup_ranking"]["pillars"]["location"]
    assert knife["setup_ranking"]["setup_score"] < dip["setup_ranking"]["setup_score"]


def test_five_pillar_rip_beats_dumped_short():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    snaps = _make_positive_snaps(count=55, y_val=-1.5, seed=77)

    rip_short = {
        "symbol": "RIPUSDT",
        "price": 120.0,
        "atr": 2.0,
        "price_change_pct": 12.0,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.25,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 1.3,
            "ema20_stretch_atr": 1.1,
            "rvol_log": 0.85,
            "mtf_alignment": -0.7,
            "whale_retail_divergence": -0.75,
            "oi_absorption": 1.0,
            "oi_accel_15m": 1.8,
            "funding_annualized_pct": 32.0,
            "taker_bs_log": -0.6,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.6,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 1.3,
            "ema20_stretch_atr": 1.1,
            "rvol_log": 0.85,
            "mtf_alignment": -0.7,
            "whale_retail_divergence": -1.3,
            "oi_absorption": 0.9,
            "oi_accel_15m": 1.1,
            "funding_annualized_pct": 1.1,
            "taker_bs_log": -1.0,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }
    dumped_short = {
        "symbol": "DUMPEDUSDT",
        "price": 80.0,
        "atr": 2.0,
        "price_change_pct": -18.0,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.8,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -2.2,
            "ema20_stretch_atr": -2.0,
            "rvol_log": 0.5,
            "mtf_alignment": -0.6,
            "whale_retail_divergence": 0.3,
            "oi_absorption": -0.2,
            "oi_accel_15m": 0.0,
            "funding_annualized_pct": -20.0,
            "taker_bs_log": 0.2,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": 0.6,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -2.2,
            "ema20_stretch_atr": -2.0,
            "rvol_log": 0.5,
            "mtf_alignment": -0.6,
            "whale_retail_divergence": 0.6,
            "oi_absorption": -0.2,
            "oi_accel_15m": 0.0,
            "funding_annualized_pct": -0.8,
            "taker_bs_log": 0.2,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }

    scored, _ = engine.score_cross_section(
        [rip_short, dumped_short],
        snaps,
        timeframe="1h",
        market="crypto",
        now_epoch=1_766_628_000.0,
    )
    by_sym = {c["symbol"]: c for c in scored}
    assert by_sym["RIPUSDT"]["setup_ranking"]["direction"] == "short"
    assert by_sym["RIPUSDT"]["setup_ranking"]["setup_rank"] == 1
    assert by_sym["RIPUSDT"]["setup_ranking"]["setup_archetype"] == "rip_distribution"
    assert by_sym["DUMPEDUSDT"]["setup_ranking"]["ignition_status"] == "extended"
    assert by_sym["DUMPEDUSDT"]["setup_ranking"]["setup_rank"] > 1


def test_anti_flap_hysteresis_ignition_extended_and_readonly_isolation():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    snaps = _make_positive_snaps(count=55, y_val=1.4)

    def _cand(vwap_z: float, taker_z: float, oi15_z: float, rvol_z: float, mtf_z: float):
        return {
            "symbol": "HYSTUSDT",
            "price": 100.0,
            "atr": 1.0,
            "price_change_pct": 1.0,
            "raw_features": {
                "atr_pct": 2.0,
                "kaufman_efficiency": 0.7,
                "return_autocorr": 0.4,
                "vwap_stretch_atr": vwap_z,
                "ema20_stretch_atr": vwap_z,
                "taker_bs_log": taker_z,
                "oi_accel_15m": oi15_z,
                "rvol_log": rvol_z,
                "mtf_alignment": mtf_z,
            },
            "z_self": {
                "atr_pct": 0.6,
                "kaufman_efficiency": 0.7,
                "return_autocorr": 0.4,
                "vwap_stretch_atr": vwap_z,
                "ema20_stretch_atr": vwap_z,
                "taker_bs_log": taker_z,
                "oi_accel_15m": oi15_z,
                "rvol_log": rvol_z,
                "mtf_alignment": mtf_z,
            },
            "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
        }

    t0 = 1_766_628_000.0
    # 1) Enter igniting cleanly (> 0.15 with >= 2 positive sub-signals)
    s1, _ = engine.score_cross_section([_cand(-0.5, 0.8, 0.8, 0.8, 0.6)], snaps, now_epoch=t0)
    assert s1[0]["setup_ranking"]["ignition_status"] == "igniting"

    # 2) Dip smoothed_ignition into hysteresis band [0.05, 0.15] -> MUST HOLD "igniting"
    st = engine._prev_state[("crypto", "1h", "HYSTUSDT")]
    st["smoothed_ignition"] = 0.08
    # Read-only update_state=False must NOT mutate state!
    snap_state = dict(st)
    ro, _ = engine.score_cross_section(
        [_cand(-0.5, -1.5, -1.5, -1.5, -1.5)], snaps, update_state=False, now_epoch=t0 + 30
    )
    assert engine._prev_state[("crypto", "1h", "HYSTUSDT")] == snap_state
    assert ro[0]["setup_ranking"]["setup_rank"] == 1  # pulled from _last_rank_cache

    # Slight neutral tick keeping smoothed_ignition ~0.08 -> holds "igniting"
    s2, _ = engine.score_cross_section([_cand(-0.5, 0.10, 0.10, 0.10, 0.10)], snaps, now_epoch=t0 + 60)
    assert s2[0]["setup_ranking"]["ignition_status"] == "igniting"

    # 3) Drop clearly below 0.05 -> exits "igniting" to "coiling"
    st["smoothed_ignition"] = 0.02
    s3, _ = engine.score_cross_section([_cand(-0.5, -0.5, -0.5, -0.5, -0.5)], snaps, now_epoch=t0 + 120)
    assert s3[0]["setup_ranking"]["ignition_status"] == "coiling"

    # 4) Extended Schmitt band: enter extended once EWMA-smoothed_s crosses < -1.05
    s4, _ = engine.score_cross_section([_cand(2.0, 0.1, 0.1, 0.1, 0.1)], snaps, now_epoch=t0 + 180)
    s4, _ = engine.score_cross_section([_cand(2.2, 0.1, 0.1, 0.1, 0.1)], snaps, now_epoch=t0 + 210)
    s4, _ = engine.score_cross_section([_cand(2.4, 0.1, 0.1, 0.1, 0.1)], snaps, now_epoch=t0 + 240)
    assert s4[0]["setup_ranking"]["ignition_status"] == "extended"

    # Tick back to smoothed_s = -0.90 (still <= -0.75) -> MUST HOLD "extended"
    st = engine._prev_state[("crypto", "1h", "HYSTUSDT")]
    st["smoothed_s"] = -0.90
    s5, _ = engine.score_cross_section([_cand(0.90, 0.5, 0.5, 0.5, 0.5)], snaps, now_epoch=t0 + 300)
    assert s5[0]["setup_ranking"]["ignition_status"] == "extended"

    # Cross back past -0.75 (e.g. smoothed_s = -0.50) -> releases "extended"
    st["smoothed_s"] = -0.40
    s6, _ = engine.score_cross_section([_cand(0.20, 0.5, 0.5, 0.5, 0.5)], snaps, now_epoch=t0 + 360)
    assert s6[0]["setup_ranking"]["ignition_status"] != "extended"


def test_strict_stage_ordering_and_zero_fabrication_missing_ls():
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    snaps = _make_positive_snaps(count=55, y_val=1.2)

    # Pre-seed ACTUSDT as confirmed actionable (moderate score) and BLDUSDT as building (high raw technicals)
    act_cand = {
        "symbol": "ACTUSDT",
        "price": 100.0,
        "atr": 1.0,
        "price_change_pct": 1.0,
        "raw_features": {
            "atr_pct": 2.0,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 0.0,
            "ema20_stretch_atr": 0.0,
            "rvol_log": 0.1,
            "mtf_alignment": 0.1,
        },
        "z_self": {
            "atr_pct": 0.6,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": 0.0,
            "ema20_stretch_atr": 0.0,
            "rvol_log": 0.1,
            "mtf_alignment": 0.1,
        },
        "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
    }
    # BLDUSDT has milder technical edge so it stays in watch-only building (not auto-promoted to actionable)
    bld_cand = {
        "symbol": "BLDUSDT",
        "price": 50.0,
        "atr": 1.0,
        "price_change_pct": 0.5,
        "raw_features": {
            "atr_pct": 1.5,
            "kaufman_efficiency": 0.25,
            "return_autocorr": 0.1,
            "vwap_stretch_atr": -1.2,
            "ema20_stretch_atr": -1.2,
            "rvol_log": 0.9,
            "mtf_alignment": 0.8,
        },
        "z_self": {
            "atr_pct": 0.1,
            "kaufman_efficiency": 0.1,
            "return_autocorr": 0.05,
            "vwap_stretch_atr": -1.2,
            "ema20_stretch_atr": -1.2,
            "rvol_log": 0.9,
            "mtf_alignment": 0.8,
        },
        "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
    }
    # Pre-seed states cleanly: ACTUSDT confirmed actionable, BLDUSDT watch-only building
    engine._prev_state[("crypto", "1h", "ACTUSDT")] = {
        "direction": "long",
        "pre_move_stage": "actionable",
        "smoothed_ev_long": 0.6,
        "smoothed_ev_short": -0.6,
        "smoothed_lcb_long": 0.25,
        "smoothed_lcb_short": -1.0,
        "qualify_streak_dir": "long",
        "qualify_streak_count": 3,
    }
    engine._prev_state[("crypto", "1h", "BLDUSDT")] = {
        "direction": "neutral",
        "pre_move_stage": "building",
        "building_direction": "long",
        "smoothed_ev_long": 0.15,
        "smoothed_ev_short": -0.15,
        "smoothed_lcb_long": -0.15,
        "smoothed_lcb_short": -0.9,
        "smoothed_excursion_margin": 0.5,
        "smoothed_regime_probs": {"coil": 0.5, "trend": 0.2, "chop": 0.1, "squeeze_stress": 0.2},
    }
    # Mildly positive snaps so BLDUSDT stays building (positive EV, negative LCB) while ACTUSDT holds actionable
    mild_snaps = _make_positive_snaps(count=55, y_val=0.35)

    scored, _ = engine.score_cross_section([bld_cand, act_cand], mild_snaps, now_epoch=1_766_628_000.0)
    by_sym = {c["symbol"]: c for c in scored}
    act = by_sym["ACTUSDT"]
    bld = by_sym["BLDUSDT"]

    # Strict stage ordering: confirmed actionable ALWAYS beats building!
    assert act["signal_state"]["is_actionable"] is True
    assert bld["signal_state"]["pre_move_stage"] == "building"
    assert act["setup_ranking"]["setup_rank"] == 1
    assert bld["setup_ranking"]["setup_rank"] == 2

    # Zero fabrication check on bulk_only coin with NO derivatives Z-scores
    assert bld["setup_ranking"]["pillars"]["smart_money"] is None
    assert bld["setup_ranking"]["confluence_tier"] == "tech_only"
    assert math.isfinite(bld["setup_ranking"]["setup_score"])
    assert bld["setup_ranking"]["pillars"]["ignition"] is not None
    assert bld["setup_ranking"]["pillars"]["ignition"] > 0.15


def test_igniting_non_chop_outranks_chop_and_dead_volume_and_blocks_igniting():
    """A non-Chop ⚡ Igniting setup must outrank Chop-dominant & dead-volume (z_rvol_log < -1.5)
    setups within the same stage tier, and z_rvol_log < -1.5 must block 'igniting' activation."""
    engine = AdaptiveScreenerEngine(
        collector=DerivativesCollector(),
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    snaps = _make_positive_snaps(count=55, y_val=1.4, seed=99)

    def _base_state(ev_long: float, lcb_long: float, dom_regime: str):
        rp = {
            "coil": 0.55 if dom_regime == "coil" else 0.15,
            "trend": 0.25 if dom_regime != "chop" else 0.15,
            "squeeze_stress": 0.12 if dom_regime != "chop" else 0.10,
            "chop": 0.08 if dom_regime != "chop" else 0.60,
        }
        return {
            "direction": "long",
            "pre_move_stage": "actionable",
            "dominant_regime": dom_regime,
            "smoothed_regime_probs": rp,
            "smoothed_ev_long": ev_long,
            "smoothed_ev_short": -ev_long,
            "smoothed_lcb_long": lcb_long,
            "smoothed_lcb_short": -0.8,
            "qualify_streak_dir": "long",
            "qualify_streak_count": 3,
        }

    # 1) Real non-Chop igniting dip setup
    igniting_cand = {
        "symbol": "IGNITEUSDT",
        "price": 100.0,
        "atr": 2.0,
        "price_change_pct": 1.5,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.25,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -0.8,
            "ema20_stretch_atr": -0.7,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "taker_bs_log": 0.7,
            "oi_accel_15m": 1.5,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.6,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -0.8,
            "ema20_stretch_atr": -0.7,
            "rvol_log": 0.9,
            "mtf_alignment": 0.6,
            "taker_bs_log": 0.8,
            "oi_accel_15m": 0.9,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }

    # 2) Chop-dominant setup with strong raw edge and ignition inputs
    chop_cand = {
        "symbol": "CHOPUSDT",
        "price": 50.0,
        "atr": 1.0,
        "price_change_pct": 2.0,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.25,
            "kaufman_efficiency": -0.8,
            "return_autocorr": -0.9,
            "vwap_stretch_atr": -0.9,
            "ema20_stretch_atr": -0.8,
            "rvol_log": 0.8,
            "mtf_alignment": 0.6,
            "taker_bs_log": 0.8,
            "oi_accel_15m": 1.6,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.6,
            "kaufman_efficiency": -0.95,
            "return_autocorr": -0.95,
            "vwap_stretch_atr": -0.9,
            "ema20_stretch_atr": -0.8,
            "rvol_log": 0.8,
            "mtf_alignment": 0.6,
            "taker_bs_log": 0.9,
            "oi_accel_15m": 1.0,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }

    # 3) Dead-volume setup (z_rvol_log < -1.5) with strong taker/OI/mtf signals
    #    Must NEVER activate 'igniting' AND must be penalized & ranked behind IGNITEUSDT
    dead_vol_cand = {
        "symbol": "DEADVOLUSDT",
        "price": 20.0,
        "atr": 0.5,
        "price_change_pct": 0.2,
        "raw_features": {
            "atr_pct": 2.0,
            "atr_percentile": 0.2,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -0.8,
            "ema20_stretch_atr": -0.7,
            "rvol_log": -2.5,
            "mtf_alignment": 0.8,
            "taker_bs_log": 0.9,
            "oi_accel_15m": 1.8,
        },
        "z_self": {
            "atr_pct": 0.6,
            "atr_percentile": -0.7,
            "kaufman_efficiency": 0.7,
            "return_autocorr": 0.4,
            "vwap_stretch_atr": -0.8,
            "ema20_stretch_atr": -0.7,
            "rvol_log": -2.0,
            "mtf_alignment": 0.8,
            "taker_bs_log": 0.9,
            "oi_accel_15m": 1.0,
        },
        "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
    }

    # 4) Neutral filler peers so the cross-sectional median sits near 0.0 (realistic market)
    fillers = [
        {
            "symbol": f"FILLER{i}USDT",
            "price": 10.0 + i,
            "atr": 0.4,
            "price_change_pct": 0.0,
            "raw_features": {
                "atr_pct": 2.0,
                "atr_percentile": 0.5 + (i - 2) * 0.05,
                "kaufman_efficiency": 0.2 + (i - 2) * 0.05,
                "return_autocorr": 0.1 + (i - 2) * 0.03,
                "vwap_stretch_atr": 0.0 + (i - 2) * 0.1,
                "ema20_stretch_atr": 0.0 + (i - 2) * 0.1,
                "rvol_log": 0.0 + (i - 2) * 0.1,
                "mtf_alignment": 0.0 + (i - 2) * 0.05,
                "taker_bs_log": 0.0 + (i - 2) * 0.05,
                "oi_accel_15m": 0.0 + (i - 2) * 0.1,
            },
            "z_self": {
                "atr_pct": 0.0,
                "atr_percentile": 0.0,
                "kaufman_efficiency": 0.1,
                "return_autocorr": 0.05,
                "vwap_stretch_atr": 0.0,
                "ema20_stretch_atr": 0.0,
                "rvol_log": 0.0,
                "mtf_alignment": 0.0,
                "taker_bs_log": 0.0,
                "oi_accel_15m": 0.0,
            },
            "derivatives": {"exchange_source": "binance", "positioning_tier": "full"},
        }
        for i in range(5)
    ]

    # Seed all 3 contenders in the exact same confirmed 'actionable' stage tier
    engine._prev_state[("crypto", "1h", "IGNITEUSDT")] = _base_state(0.7, 0.35, "coil")
    engine._prev_state[("crypto", "1h", "CHOPUSDT")] = _base_state(0.85, 0.45, "chop")
    engine._prev_state[("crypto", "1h", "DEADVOLUSDT")] = _base_state(0.8, 0.40, "coil")

    scored, _ = engine.score_cross_section(
        [chop_cand, dead_vol_cand, *fillers, igniting_cand],
        snaps,
        timeframe="1h",
        market="crypto",
        now_epoch=1_766_628_000.0,
    )
    by_sym = {c["symbol"]: c for c in scored}
    ign = by_sym["IGNITEUSDT"]
    chop = by_sym["CHOPUSDT"]
    dead = by_sym["DEADVOLUSDT"]

    # Same actionable tier for all three
    assert ign["signal_state"]["pre_move_stage"] == "actionable"
    assert chop["signal_state"]["pre_move_stage"] == "actionable"
    assert dead["signal_state"]["pre_move_stage"] == "actionable"

    # Non-Chop igniting MUST claim #1 ahead of both dead-volume and Chop-dominant
    assert ign["setup_ranking"]["chop_tier"] == 0
    assert ign["setup_ranking"]["ignition_status"] == "igniting"
    assert ign["setup_ranking"]["setup_rank"] == 1

    # Dead-volume guard MUST block 'igniting' activation and penalize setup_score
    assert dead["setup_ranking"]["ignition_status"] != "igniting"
    assert dead["setup_ranking"]["setup_rank"] > ign["setup_ranking"]["setup_rank"]
    assert dead["setup_ranking"]["setup_score"] < ign["setup_ranking"]["setup_score"]

    # Chop-dominant MUST be marked chop_tier == 1 and demoted behind non-Chop setups
    assert chop["signal_state"]["dominant_regime"] == "chop"
    assert chop["setup_ranking"]["chop_tier"] == 1
    assert chop["setup_ranking"]["setup_rank"] > dead["setup_ranking"]["setup_rank"]
    assert chop["setup_ranking"]["setup_rank"] > ign["setup_ranking"]["setup_rank"]


@pytest.mark.asyncio
async def test_cold_start_zero_sample_ic_weights_and_admin_reset_engine_state():
    store = ScreenerStorage(supabase_url="", service_role_key="")
    await store.insert_snapshots(
        [
            {
                "symbol": "BTCUSDT",
                "timeframe": "1h",
                "market": "crypto",
                "z_vector": {"atr_pct": 0.4},
                "regime_probs": {"coil": 0.5, "trend": 0.2, "chop": 0.2, "squeeze_stress": 0.1},
                "entry_price": 90000.0,
                "entry_atr": 1200.0,
                "y_4h": 1.1,
                "resolved_at": datetime.now(timezone.utc).isoformat(),
            }
        ]
    )
    engine = AdaptiveScreenerEngine(collector=DerivativesCollector(), storage=store)
    engine._prev_state[("crypto", "1h", "BTCUSDT")] = {"direction": "long"}

    res = await engine.reset_engine_state(reset_ic_weights=True, reset_transitions=True)
    assert res["oos_rows_deleted"] == 1
    assert res["ic_weights_reset"] is True
    assert engine._prev_state == {}

    health = await engine.get_engine_health("crypto", "1h")
    assert health["sample_count"] == 0
    assert health["oos_hit_rate"] is None
    assert health["mean_realized_ev_atr"] is None
    for reg_weights in health["learned_ic_weights"].values():
        assert all(w == 0.0 for w in reg_weights.values())

    # Scoring with 0 resolved snapshots yields finite outputs and zero errors
    scored, _ = engine.score_cross_section(
        candidates=[
            {
                "symbol": "SOLUSDT",
                "price": 180.0,
                "atr": 4.0,
                "price_change_pct": 1.5,
                "raw_features": {"atr_pct": 2.2, "kaufman_efficiency": 0.4},
                "z_self": {"atr_pct": 0.1, "kaufman_efficiency": 0.2},
                "derivatives": {"exchange_source": "bybit", "positioning_tier": "bulk_only"},
            }
        ],
        resolved_snapshots=[],
        timeframe="1h",
        market="crypto",
    )
    assert len(scored) == 1
    assert math.isfinite(scored[0]["quant"]["expected_value_atr"])
    assert math.isfinite(scored[0]["quant"]["ev_lcb"])






