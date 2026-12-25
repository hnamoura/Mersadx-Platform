"""Unit tests for TradingView CRYPTOCAP Top-125 ex-wrapped dominance parity."""
import math
import pytest

import market


def _build_top135_with_derivatives():
    rows = [
        {"id": "bitcoin", "symbol": "btc", "market_cap": 1_000_000_000_000, "market_cap_change_percentage_24h": 2.0},
        {"id": "ethereum", "symbol": "eth", "market_cap": 200_000_000_000, "market_cap_change_percentage_24h": -1.0},
        {"id": "tether", "symbol": "usdt", "market_cap": 150_000_000_000, "market_cap_change_percentage_24h": 0.0},
        # Excluded wrapped / liquid-staked / RWA tokens ranked high (MUST be excluded before Top 125)
        {"id": "staked-ether", "symbol": "steth", "market_cap": 30_000_000_000, "market_cap_change_percentage_24h": -1.0},
        {"id": "wrapped-steth", "symbol": "wsteth", "market_cap": 15_000_000_000, "market_cap_change_percentage_24h": -1.0},
        {"id": "wrapped-bitcoin", "symbol": "wbtc", "market_cap": 14_000_000_000, "market_cap_change_percentage_24h": 2.0},
        {"id": "weth", "symbol": "weth", "market_cap": 10_000_000_000, "market_cap_change_percentage_24h": -1.0},
        {"id": "ethena-staked-usde", "symbol": "susde", "market_cap": 6_000_000_000, "market_cap_change_percentage_24h": 0.1},
        {"id": "susds", "symbol": "susds", "market_cap": 3_000_000_000, "market_cap_change_percentage_24h": 0.0},
        {"id": "blackrock-usd-institutional-digital-liquidity-fund", "symbol": "buidl", "market_cap": 2_500_000_000, "market_cap_change_percentage_24h": 0.0},
        {"id": "figure-heloc", "symbol": "figr_heloc", "market_cap": 12_000_000_000, "market_cap_change_percentage_24h": 0.0},
        # Remaining native top-10 constituents
        {"id": "usd-coin", "symbol": "usdc", "market_cap": 60_000_000_000, "market_cap_change_percentage_24h": 0.0},
        {"id": "binancecoin", "symbol": "bnb", "market_cap": 55_000_000_000, "market_cap_change_percentage_24h": 1.0},
        {"id": "ripple", "symbol": "xrp", "market_cap": 50_000_000_000, "market_cap_change_percentage_24h": 3.0},
        {"id": "solana", "symbol": "sol", "market_cap": 40_000_000_000, "market_cap_change_percentage_24h": 4.0},
        {"id": "tron", "symbol": "trx", "market_cap": 25_000_000_000, "market_cap_change_percentage_24h": 1.5},
        {"id": "dogecoin", "symbol": "doge", "market_cap": 18_000_000_000, "market_cap_change_percentage_24h": -2.0},
        {"id": "cardano", "symbol": "ada", "market_cap": 13_000_000_000, "market_cap_change_percentage_24h": 0.5},
        # Native stablecoins (rank 11+) & gold token (excluded from stablecoins)
        {"id": "dai", "symbol": "dai", "market_cap": 5_000_000_000, "market_cap_change_percentage_24h": 0.0},
        {"id": "gho", "symbol": "gho", "market_cap": 1_500_000_000, "market_cap_change_percentage_24h": 0.0},
        {"id": "tether-gold", "symbol": "xaut", "market_cap": 2_000_000_000, "market_cap_change_percentage_24h": 0.4},
    ]
    # Add native alts up to >125 after exclusions
    for i in range(1, 121):
        rows.append({
            "id": f"native-alt-{i}",
            "symbol": f"na{i}",
            "market_cap": 1_000_000_000 - i * 1_000_000,
            "market_cap_change_percentage_24h": 0.5,
        })
    return rows


def test_excluded_derivatives_filtered_before_top125():
    raw = _build_top135_with_derivatives()
    # Add duplicate BTC entry that must be deduplicated
    raw.append({"id": "bitcoin", "symbol": "btc", "market_cap": 1_000_000_000_000, "market_cap_change_percentage_24h": 2.0})

    snap = market.compute_top125_dominance(raw, source="coingecko_top125")
    assert snap is not None
    assert snap["basis"] == "tv-top-125"
    assert snap["coinCount"] == 125
    assert snap["excludedCount"] == 8

    # Manually filter expected Top 125
    expected_native = [
        r for r in raw[:-1]
        if r["id"] not in {
            "staked-ether", "wrapped-steth", "wrapped-bitcoin", "weth",
            "ethena-staked-usde", "susds",
            "blackrock-usd-institutional-digital-liquidity-fund", "figure-heloc",
        }
    ]
    expected_native.sort(key=lambda r: r["market_cap"], reverse=True)
    top125 = expected_native[:125]
    expected_total = sum(r["market_cap"] for r in top125)
    btc_cap = 1_000_000_000_000
    eth_cap = 200_000_000_000
    expected_others = sum(r["market_cap"] for r in top125[10:])
    expected_stable = 150_000_000_000 + 60_000_000_000 + 5_000_000_000 + 1_500_000_000

    assert snap["totalMarketCapUsd"] == expected_total
    assert snap["total2Usd"] == expected_total - btc_cap
    assert snap["total3Usd"] == expected_total - btc_cap - eth_cap
    assert snap["othersUsd"] == expected_others
    assert snap["stableCapUsd"] == expected_stable

    # BTC.D + ETH.D + ... + OTHERS.D sums to ~100% using filtered TOTAL denominator
    dom_map = snap["dominanceMap"]
    sum_top10_and_others = sum(
        dom_map[k]["value"]
        for k in ("BTC.D", "ETH.D", "SOL.D", "USDT.D", "USDC.D", "BNB.D", "XRP.D", "DOGE.D", "ADA.D", "TRX.D", "OTHERS.D")
    )
    assert math.isclose(sum_top10_and_others, 100.0, abs_tol=0.15)


def test_tradingview_relative_24h_change_formula_and_guard():
    raw = [
        {"id": "bitcoin", "symbol": "btc", "market_cap": 600.0, "market_cap_change_percentage_24h": 20.0},  # prev = 500
        {"id": "ethereum", "symbol": "eth", "market_cap": 400.0, "market_cap_change_percentage_24h": 0.0},  # prev = 400
        {"id": "dead-coin", "symbol": "dead", "market_cap": 1.0, "market_cap_change_percentage_24h": -99.5},  # guarded
    ]
    snap = market.compute_top125_dominance(raw)
    assert snap is not None
    # total_now = 1001, covered_now = 1000 (99.9% coverage), prev_total_scaled = 900 / (1000/1001) = 900.9
    prev_btc_pct = (500.0 / (900.0 / (1000.0 / 1001.0))) * 100.0
    curr_btc_pct = (600.0 / 1001.0) * 100.0
    expected_rel = round(((curr_btc_pct - prev_btc_pct) / prev_btc_pct) * 100.0, 2)
    assert snap["btcDominanceChange24hPct"] == expected_rel
    assert snap["dominanceMap"]["BTC.D"]["change24hRelPct"] == expected_rel


def test_build_macro_gauges_includes_btc_d_change():
    gauges = market.build_macro_gauges(
        {"price": 104.25, "changePercent": -0.35},
        {"btcDominance": 59.12, "btcDominanceChange24hPct": 0.42, "totalMarketCapUsd": 3.01e12, "marketCapChange24h": 1.25},
    )["gauges"]
    assert gauges["DXY"] == {"value": 104.25, "changePct": -0.35}
    assert gauges["BTC.D"] == {"value": 59.12, "changePct": 0.42}
    assert gauges["TOTAL"] == {"value": 3.01e12, "changePct": 1.25}


@pytest.mark.asyncio
async def test_fetch_quote_uses_bar_prev_close_when_chart_prev_equals_price(monkeypatch):
    async def _fake_yahoo_get(_client, _path, _params):
        return {
            "chart": {
                "result": [{
                    "meta": {
                        "regularMarketPrice": 104.5,
                        "chartPreviousClose": 104.5,
                    },
                    "indicators": {"quote": [{"close": [103.9, 104.5]}]},
                }]
            }
        }

    monkeypatch.setattr(market, "_yahoo_get", _fake_yahoo_get)
    q = await market._fetch_quote(None, "DX-Y.NYB", "US Dollar Index (DXY)", "مؤشر الدولار DXY")
    assert q is not None
    assert q["price"] == 104.5
    assert math.isclose(q["change"], 0.6, abs_tol=1e-6)
    assert q["changePercent"] != 0.0
