import asyncio
import json

import pytest
from httpx import ASGITransport, AsyncClient

import market
import news_translate
from main import app


def test_derivatives_symbols_expanded_unique():
    syms = market._DERIVATIVES_SYMBOLS
    assert len(syms) >= 36
    assert len(set(syms)) == len(syms)
    assert all(s.endswith("USDT") for s in syms)


def test_parse_derivatives_history_oi_ls_funding():
    oi = market.parse_derivatives_history(
        "oi", [{"timestamp": 2, "sumOpenInterestValue": "20"}, {"timestamp": 1, "sumOpenInterestValue": "10"}]
    )
    assert oi == [{"time": 1, "value": 10.0}, {"time": 2, "value": 20.0}]
    ls = market.parse_derivatives_history("ls", [{"timestamp": 5, "longShortRatio": "1.25"}, {"bad": 1}])
    assert ls == [{"time": 5, "value": 1.25}]
    fr = market.parse_derivatives_history("funding", [{"fundingTime": 9, "fundingRate": "0.0001"}])
    assert fr == [{"time": 9, "value": 0.0001}]
    assert market.parse_derivatives_history("nope", []) == []
    assert market.parse_derivatives_history("oi", None) == []


def test_build_macro_gauges_handles_missing_sources():
    full = market.build_macro_gauges(
        {"price": 104.2, "changePercent": -0.3},
        {"btcDominance": 57.1, "totalMarketCapUsd": 3.2e12, "marketCapChange24h": 1.5},
    )
    assert full["gauges"]["DXY"]["value"] == 104.2
    assert full["gauges"]["BTC.D"]["value"] == 57.1
    assert full["gauges"]["TOTAL"]["changePct"] == 1.5
    empty = market.build_macro_gauges(None, None)
    assert empty["gauges"] == {"DXY": None, "BTC.D": None, "TOTAL": None}


@pytest.mark.asyncio
async def test_derivatives_history_validation():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        bad_sym = await client.get("/api/v1/market/derivatives/history?symbol=AAPL&metric=oi")
        bad_metric = await client.get("/api/v1/market/derivatives/history?symbol=BTCUSDT&metric=zzz")
        bad_period = await client.get("/api/v1/market/derivatives/history?symbol=BTCUSDT&period=9y")
    assert bad_sym.status_code == 400
    assert bad_metric.status_code == 400
    assert bad_period.status_code == 400


class _FakeProvider:
    def __init__(self, reply):
        self.reply = reply
        self.calls = 0

    async def generate(self, system_prompt, user_prompt, temperature=0.3):
        self.calls += 1
        return self.reply


def test_parse_translation_json_tolerant():
    raw = '<think>x</think>Here: [{"i":0,"title":"عنوان"}] done'
    assert news_translate.parse_translation_json(raw) == [{"i": 0, "title": "عنوان"}]
    assert news_translate.parse_translation_json("garbage") == []
    assert news_translate.parse_translation_json("") == []


def test_translation_fallback_when_unconfigured():
    news_translate._cache.clear()
    arts = [{"title": "Bitcoin rallies", "url": "u"}]

    def boom():
        raise RuntimeError("no keys")

    res = asyncio.run(news_translate.translate_articles_ar(arts, boom))
    assert res["translated"] is False
    assert res["reason"] == "unconfigured"
    assert res["articles"][0]["title"] == "Bitcoin rallies"
    assert "titleAr" not in res["articles"][0]


def test_translation_caches_and_skips_arabic():
    news_translate._cache.clear()
    prov = _FakeProvider(json.dumps([{"i": 0, "title": "البيتكوين يرتفع", "summary": ""}], ensure_ascii=False))
    arts = [{"title": "Bitcoin rallies"}, {"title": "الذهب مستقر"}]
    first = asyncio.run(news_translate.translate_articles_ar(arts, lambda: prov))
    assert first["translated"] is True
    assert first["articles"][0]["titleAr"] == "البيتكوين يرتفع"
    assert "titleAr" not in first["articles"][1]
    second = asyncio.run(news_translate.translate_articles_ar(arts, lambda: prov))
    assert second["articles"][0]["titleAr"] == "البيتكوين يرتفع"
    assert prov.calls == 1


def test_translation_provider_failure_is_graceful():
    news_translate._cache.clear()

    class Bad:
        async def generate(self, *a, **k):
            raise RuntimeError("429")

    res = asyncio.run(news_translate.translate_articles_ar([{"title": "Gold dips"}], lambda: Bad()))
    assert res["translated"] is False and res["reason"] == "provider_failed"
