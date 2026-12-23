"""Zero-network tests for the Phase E1 multi-source news pipeline & Arabic translation."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Dict, List
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

import news_feeds
import news_translate


def _rss_doc(items: List[Dict[str, str]], channel_title: str = "Feed") -> str:
    body = []
    for it in items:
        src_tag = f"<source>{it['source']}</source>" if it.get("source") else ""
        desc_tag = f"<description><![CDATA[{it['desc']}]]></description>" if it.get("desc") else ""
        pub_tag = f"<pubDate>{it['pub']}</pubDate>" if it.get("pub") else ""
        body.append(
            f"<item><title>{it['title']}</title><link>{it['link']}</link>{desc_tag}{pub_tag}{src_tag}</item>"
        )
    return f'<?xml version="1.0"?><rss version="2.0"><channel><title>{channel_title}</title>{"".join(body)}</channel></rss>'


class _FakeResponse:
    def __init__(self, text: str, status_code: int = 200, headers: Dict[str, str] | None = None):
        self.text = text
        self.status_code = status_code
        self.content = text.encode("utf-8")
        self.headers = headers or {"content-length": str(len(self.content))}


class _FakeClient:
    def __init__(self, routes: Dict[str, _FakeResponse], seen: List[str]):
        self._routes = routes
        self._seen = seen

    async def get(self, url: str, **kwargs):
        self._seen.append(url)
        for key, resp in self._routes.items():
            if key in url:
                return resp
        return _FakeResponse("", status_code=404)


def _make_factory(routes: Dict[str, _FakeResponse], seen: List[str]):
    @asynccontextmanager
    async def _factory(timeout: float = 4.5):
        yield _FakeClient(routes, seen)

    return _factory


def setup_function():
    news_feeds.reset_feed_state()
    news_translate.clear_translation_cache()


def test_feed_routing_by_asset_class_and_lang():
    crypto_en = news_feeds.get_feeds_for_request("crypto", "BTCUSDT", "en")
    assert any("coindesk.com" in f.url for f in crypto_en)
    assert any("cointelegraph.com" in f.url for f in crypto_en)
    assert any("decrypt.co" in f.url for f in crypto_en)
    assert any("theblock.co" in f.url for f in crypto_en)
    assert not any("yahoo.com" in f.url for f in crypto_en)

    crypto_ar = news_feeds.get_feeds_for_request("crypto", "BTCUSDT", "ar")
    assert any(f.lang == "ar" and "ar.cointelegraph.com" in f.url for f in crypto_ar)

    fx_en = news_feeds.get_feeds_for_request("forex", "EURUSD=X", "en")
    assert any("fxstreet.com" in f.url for f in fx_en)

    metals_en = news_feeds.get_feeds_for_request("metals", "GC=F", "en")
    assert any("news_11.rss" in f.url for f in metals_en)

    assert news_feeds.normalize_asset_class("tadawul") == "sa"
    assert news_feeds.normalize_asset_class("egx") == "eg"
    assert news_feeds.normalize_asset_class("indices") == "index"

    sa_ar = news_feeds.get_feeds_for_request("sa", "2222.SR", "ar")
    assert any(f.lang == "ar" for f in sa_ar)
    assert any("2222.SR" in f.url and f.is_yahoo for f in sa_ar)


def test_crypto_equity_leakage_rejection():
    assert not news_feeds.is_crypto_relevant(
        "NVIDIA Q3 Earnings Beat Wall Street Expectations",
        "Quarterly results and higher guidance lift semiconductor stocks.",
        target_coin="BTC",
        from_crypto_feed=False,
    )
    assert not news_feeds.is_crypto_relevant(
        "Sector Update: Dividend stocks rally as S&P 500 hits record",
        "Investors favor Apple and Microsoft.",
        target_coin="SOL",
        from_crypto_feed=True,
    )
    assert news_feeds.is_crypto_relevant(
        "Bitcoin spot ETF records strong inflows ahead of halving",
        "",
        target_coin="BTC",
        from_crypto_feed=True,
    )
    assert news_feeds.is_crypto_relevant(
        "NVIDIA earnings spark rally in Bitcoin miners",
        "BTC-focused equities climbed after quarterly results.",
        target_coin="BTC",
        from_crypto_feed=False,
    )


def test_headline_sanitization_summary_and_url_safety():
    assert (
        news_feeds.sanitize_headline("WATCH: Show Story Bitcoin surges past $100K - Yahoo Finance")
        == "Bitcoin surges past $100K"
    )
    assert (
        news_feeds.sanitize_headline("UPDATE 1-Gold climbs on weaker dollar | Reuters")
        == "Gold climbs on weaker dollar"
    )
    assert (
        news_feeds.strip_html_summary("<p>Bitcoin &amp; Ether climbed <b>5%</b> today.</p>")
        == "Bitcoin & Ether climbed 5% today."
    )
    assert news_feeds.is_safe_http_url("https://www.coindesk.com/markets/btc")
    assert not news_feeds.is_safe_http_url("javascript:alert(1)")
    assert not news_feeds.is_safe_http_url("data:text/html,<script>alert(1)</script>")
    assert not news_feeds.is_safe_http_url("not-a-url")


def test_jaccard_and_canonical_url_deduplication():
    articles = [
        {
            "title": "Bitcoin rallies past $95K after spot ETF inflows surge",
            "url": "https://www.coindesk.com/btc-rally?utm_source=rss",
            "source": "CoinDesk",
            "seendate": "Thu, 24 Dec 2026 00:00:00 GMT",
            "summary": "Strong inflows",
            "_priority": 100,
            "_ts": 1000.0,
        },
        {
            "title": "Bitcoin rallies past $95K after spot ETF inflows surge today",
            "url": "https://cointelegraph.com/news/btc-rally",
            "source": "Cointelegraph",
            "seendate": "Thu, 24 Dec 2026 00:01:00 GMT",
            "summary": "Dup by jaccard",
            "_priority": 95,
            "_ts": 1060.0,
        },
        {
            "title": "Ethereum developers schedule major upgrade for next month",
            "url": "https://coindesk.com/btc-rally/?utm_medium=social",
            "source": "Decrypt",
            "seendate": "Thu, 24 Dec 2026 00:02:00 GMT",
            "summary": "Dup by canonical url",
            "_priority": 90,
            "_ts": 1100.0,
        },
        {
            "title": "Solana decentralized exchange volume reaches new weekly peak",
            "url": "https://decrypt.co/solana-dex-volume",
            "source": "Decrypt",
            "seendate": "Thu, 24 Dec 2026 00:03:00 GMT",
            "summary": "Unique article",
            "_priority": 90,
            "_ts": 1200.0,
        },
    ]
    assert news_feeds.token_jaccard(articles[0]["title"], articles[1]["title"]) >= 0.72
    deduped = news_feeds.deduplicate_articles(articles)
    assert len(deduped) == 2
    assert deduped[0]["source"] == "CoinDesk"
    assert deduped[1]["source"] == "Decrypt"


def test_fetch_aggregated_news_filters_dedupes_and_caches():
    seen: List[str] = []
    coindesk_xml = _rss_doc(
        [
            {
                "title": "Show Story Bitcoin breaks resistance on strong spot ETF inflows - Yahoo Finance",
                "link": "https://www.coindesk.com/btc-etf?utm_source=rss",
                "desc": "<p>Spot ETF demand lifted <b>BTC</b>.</p>",
                "pub": "Thu, 24 Dec 2026 01:00:00 GMT",
            },
            {
                "title": "Malicious item",
                "link": "javascript:alert(1)",
                "desc": "bad link",
            },
        ]
    )
    cointelegraph_xml = _rss_doc(
        [
            {
                "title": "Bitcoin breaks resistance on strong spot ETF inflows today",
                "link": "https://cointelegraph.com/btc-etf-dup",
                "desc": "Duplicate story",
                "pub": "Thu, 24 Dec 2026 01:05:00 GMT",
            },
            {
                "title": "Apple Q4 earnings beat expectations as iPhone sales rise",
                "link": "https://cointelegraph.com/apple-leak",
                "desc": "Unrelated quarterly results.",
                "pub": "Thu, 24 Dec 2026 01:06:00 GMT",
            },
        ]
    )
    routes = {
        "coindesk.com": _FakeResponse(coindesk_xml),
        "cointelegraph.com": _FakeResponse(cointelegraph_xml),
    }

    payload = asyncio.run(
        news_feeds.fetch_aggregated_news(
            query="BINANCE:BTCUSDT#swing",
            asset_class="crypto",
            lang="en",
            client_factory=_make_factory(routes, seen),
        )
    )
    assert payload["assetClass"] == "crypto"
    assert len(payload["articles"]) == 1
    art = payload["articles"][0]
    assert art["source"] == "CoinDesk"
    assert art["title"] == "Bitcoin breaks resistance on strong spot ETF inflows"
    assert art["summary"] == "Spot ETF demand lifted BTC."

    # Second call served from TTL cache without extra network calls.
    calls_after_first = len(seen)
    cached = asyncio.run(
        news_feeds.fetch_aggregated_news(
            query="BTCUSDT",
            asset_class="crypto",
            lang="en",
            client_factory=_make_factory(routes, seen),
        )
    )
    assert len(seen) == calls_after_first
    assert cached["articles"][0]["url"] == art["url"]


def test_circuit_breaker_opens_on_429_and_dtd_rejected():
    xml_dtd = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "bad">]><rss><channel></channel></rss>'
    spec = news_feeds.get_feeds_for_request("crypto", "BTCUSDT", "en")[0]
    assert news_feeds.parse_rss_xml(xml_dtd, spec) == []

    seen: List[str] = []
    routes = {"coindesk.com": _FakeResponse("rate limited", status_code=429)}
    asyncio.run(
        news_feeds.fetch_aggregated_news(
            query="BTCUSDT",
            asset_class="crypto",
            lang="en",
            client_factory=_make_factory(routes, seen),
        )
    )
    assert news_feeds._is_circuit_open("coindesk")


def test_native_arabic_bypasses_llm_translation():
    called = {"count": 0}

    class _NeverCallProvider:
        async def generate(self, system, user, temperature=0.1):
            called["count"] += 1
            return "[]"

    articles = [
        {
            "title": "البيتكوين يرتفع مع تدفقات صناديق المؤشر الفورية",
            "summary": "شهدت الأسواق نشاطاً ملحوظاً.",
            "url": "https://ar.cointelegraph.com/news/1",
            "source": "كوينتيليغراف",
            "nativeAr": True,
        }
    ]
    res = asyncio.run(news_translate.translate_articles_ar(articles, lambda: _NeverCallProvider()))
    assert called["count"] == 0
    assert res["translated"] is True
    assert res["articles"][0]["titleAr"] == articles[0]["title"]
    assert res["articles"][0]["nativeAr"] is True


def test_financial_glossary_calque_guard_and_multi_batch_chunking():
    assert len(news_translate.FINANCIAL_GLOSSARY) >= 40
    assert "options expiry" in news_translate._SYSTEM
    assert "انتهاء صلاحية عقود الخيارات" in news_translate._SYSTEM
    assert "short squeeze" in news_translate._SYSTEM
    assert "funding rate" in news_translate._SYSTEM

    fixed = news_translate.apply_financial_calque_guard(
        "Show Story قصة إظهار حول انتهاء خيارات وعصر قصير - Yahoo Finance"
    )
    assert "قصة إظهار" not in fixed
    assert "Yahoo Finance" not in fixed
    assert "انتهاء صلاحية عقود الخيارات" in fixed
    assert "ضغط مراكز البيع على المكشوف" in fixed

    # 16 pending English items -> must split into 2 LLM batches (14 + 2).
    batch_sizes: List[int] = []

    class _ChunkSpyProvider:
        async def generate(self, system, user, temperature=0.1):
            import json
            rows = json.loads(user)
            batch_sizes.append(len(rows))
            return json.dumps(
                [{"i": r["i"], "title": f"ترجمة رقم {r['i']} انتهاء خيارات", "summary": ""} for r in rows],
                ensure_ascii=False,
            )

    articles = [
        {"title": f"Bitcoin headline {i}", "summary": "", "url": f"https://example.com/{i}", "source": "CoinDesk"}
        for i in range(16)
    ]
    res = asyncio.run(news_translate.translate_articles_ar(articles, lambda: _ChunkSpyProvider()))
    assert batch_sizes == [14, 2]
    assert res["translated"] is True
    assert all("انتهاء صلاحية عقود الخيارات" in a["titleAr"] for a in res["articles"])


def test_market_news_endpoint_accepts_asset_class_and_returns_native_ar():
    import main

    client = TestClient(main.app)
    fake_payload = {
        "query": "BTCUSDT",
        "assetClass": "crypto",
        "sources": ["كوينتيليغراف"],
        "articles": [
            {
                "title": "البيتكوين يختبر مقاومة جديدة",
                "url": "https://ar.cointelegraph.com/news/btc",
                "source": "كوينتيليغراف",
                "seendate": "Thu, 24 Dec 2026 01:00:00 GMT",
                "summary": "ملخص السوق.",
                "sentiment": "neutral",
                "nativeAr": True,
            }
        ],
    }
    with patch("market.fetch_market_news", return_value=fake_payload) as mock_fetch:
        resp = client.get("/api/v1/market/news?q=BTCUSDT&asset_class=crypto&lang=ar")
    assert resp.status_code == 200
    body = resp.json()
    assert body["assetClass"] == "crypto"
    assert body["translated"] is True
    assert body["articles"][0]["nativeAr"] is True
    mock_fetch.assert_called_once_with("BTCUSDT", asset_class="crypto", lang="ar")
