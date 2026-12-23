"""Multi-source $0 public RSS news aggregator with asset-class routing and deduplication.

Strictly $0: uses only public RSS/Atom feeds with tight per-feed timeouts,
per-feed circuit-breaker cooldowns, capped XML reads, strict URL validation,
boilerplate sanitization, crypto equity-leakage filtering, and token Jaccard
deduplication.
"""
from __future__ import annotations

import asyncio
import html
import logging
import re
import time
import urllib.parse
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import httpx

from crypto_providers import split_base_quote, strip_tag_and_prefix

logger = logging.getLogger(__name__)

NEWS_CACHE_TTL = 300.0  # 5 minutes
EMPTY_CACHE_TTL = 30.0
MAX_NEWS_CACHE = 200
MAX_FEED_BYTES = 1_500_000  # 1.5 MB XML safety cap
FEED_TIMEOUT_SECONDS = 4.5
CIRCUIT_FAILURE_THRESHOLD = 2
CIRCUIT_COOLDOWN_SECONDS = 180.0
JACCARD_DEDUP_THRESHOLD = 0.72
MAX_ARTICLES_RETURNED = 18

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.2"
)

_ARABIC_RE = re.compile(r"[\u0600-\u06FF]")
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_DTD_ENTITY_RE = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_WS_RE = re.compile(r"\s+")
_TOKEN_RE = re.compile(r"[a-z0-9\u0600-\u06FF]+")

# Leading boilerplate prefixes often injected by RSS syndicators.
_LEADING_BOILERPLATE_RE = re.compile(
    r"^(?:\s*(?:show\s+story|watch|live(?:\s+updates?)?|breaking(?:\s+news)?|"
    r"exclusive|podcast|video|rpt|update\s*\d+|read\s+more|alert)(?:\s*[:\-–—|]+\s*|\s+))+",
    re.IGNORECASE,
)

# Trailing publisher/syndication tags.
_TRAILING_BOILERPLATE_RE = re.compile(
    r"(?:\s*(?:[\-|–—•]+)\s*(?:yahoo\s+finance|reuters|bloomberg|cnbc|wsj|"
    r"marketwatch|investing\.com|coindesk|cointelegraph|fxstreet|the\s+block|"
    r"decrypt|benzinga|motley\s+fool|barron's|forbes|seeking\s+alpha|"
    r"associated\s+press|financial\s+times)\s*$|"
    r"\s*(?:\.{3}|…)?\s*(?:show\s+story|read\s+more)\s*$)",
    re.IGNORECASE,
)

_TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "utm_id", "ref", "source", "ncid", "guccounter", "guce_referrer",
    "guce_referrer_sig", "fbclid", "gclid", "cmpid", "taid",
}

_STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "as", "is", "are", "was", "were", "be", "been", "from",
    "that", "this", "it", "its", "will", "would", "can", "could", "after",
    "before", "over", "into", "about", "amid", "says", "said", "new", "more",
    "up", "down", "out", "how", "why", "what", "who",
    "في", "من", "على", "إلى", "عن", "مع", "هذا", "هذه", "التي", "الذي", "بعد", "قبل", "مع",
}

_CRYPTO_INDEX_TOKENS = {
    "TOTAL", "TOTAL2", "TOTAL3", "BTC.D", "USDT.D", "OTHERS", "OTHERS.D",
}

_KNOWN_CRYPTO_BASE = {
    "BTC": ("bitcoin", "btc", "بيتكوين"),
    "ETH": ("ethereum", "ether", "eth", "إيثريوم", "ايثريوم"),
    "SOL": ("solana", "sol", "سولانا"),
    "BNB": ("bnb", "binance coin", "بينانس"),
    "XRP": ("xrp", "ripple", "ريبل"),
    "ADA": ("cardano", "ada", "كاردانو"),
    "DOGE": ("dogecoin", "doge", "دوجكوين"),
    "AVAX": ("avalanche", "avax"),
    "LINK": ("chainlink", "link"),
    "TRX": ("tron", "trx"),
    "DOT": ("polkadot", "dot"),
    "TON": ("toncoin", "ton"),
    "SUI": ("sui",),
    "PEPE": ("pepe",),
    "SHIB": ("shiba", "shib"),
    "ARB": ("arbitrum", "arb"),
    "OP": ("optimism",),
    "NEAR": ("near protocol", "near"),
    "APT": ("aptos", "apt"),
    "LTC": ("litecoin", "ltc"),
    "BCH": ("bitcoin cash", "bch"),
    "UNI": ("uniswap", "uni"),
    "AAVE": ("aave",),
    "ATOM": ("cosmos", "atom"),
    "ETC": ("ethereum classic", "etc"),
    "FIL": ("filecoin", "fil"),
    "MATIC": ("polygon", "matic", "pol"),
}

_CRYPTO_KEYWORDS = (
    "crypto", "cryptocurrency", "bitcoin", "btc", "ethereum", "eth", "ether",
    "altcoin", "altcoins", "defi", "stablecoin", "stablecoins", "blockchain",
    "web3", "nft", "token", "tokens", "coinbase", "binance", "bybit", "okx",
    "kraken", "tether", "usdt", "usdc", "on-chain", "onchain", "halving",
    "satoshi", "staking", "whale", "whales", "memecoin", "meme coin",
    "layer 2", "layer-2", "l2", "airdrop", "validator", "mining", "miner",
    "miners", "hashrate", "wallet", "wallets", "dex", "cex", "solana", "xrp",
    "ripple", "cardano", "dogecoin", "avalanche", "chainlink", "uniswap",
    "aave", "arbitrum", "optimism", "toncoin", "litecoin", "polkadot",
    "bitcoin etf", "ether etf", "spot etf", "crypto etf", "microstrategy",
    "بيتكوين", "إيثريوم", "ايثريوم", "سولانا", "كريبتو", "عملات رقمية",
    "العملات الرقمية", "عملة رقمية", "بلوكشين", "بلوكتشين", "تشفير",
    "التمويل اللامركزي", "بينانس", "تيثر", "ريبل", "كاردانو", "دوجكوين",
)

_EQUITY_LEAKAGE_KEYWORDS = (
    "earnings", "quarterly results", "q1 ", "q2 ", "q3 ", "q4 ", "eps ",
    "dividend", "price target", "guidance", "stock split", "ipo filing",
    "sector update", "wall street", "s&p 500", "dow jones", "nasdaq 100",
    "nvidia", "apple ", "microsoft", "amazon", "alphabet", "meta platforms",
    "tesla", "netflix", "palantir", "boeing", "ford ", "gm ", "walmart",
    "target corp", "jpmorgan", "goldman sachs", "bank of america",
    "wells fargo", "citigroup", "pfizer", "eli lilly", "exxon", "chevron",
    "analyst rating", "upgrades ", "downgrades ", "buy rating", "sell rating",
)

_BULL_WORDS = (
    "surge", "rally", "soar", "breakout", "etf inflow", "record high", "gain",
    "bull", "upgrade", "approval", "jump", "rebound", "climb", "all-time high",
    "ارتفاع", "صعود", "قفزة", "اختراق", "تدفقات", "مكاسب", "انتعاش",
)
_BEAR_WORDS = (
    "crash", "plunge", "drop", "hack", "lawsuit", "sec charges", "ban",
    "liquidation", "bear", "downgrade", "slump", "fall", "tumble", "selloff",
    "انهيار", "هبوط", "تراجع", "انخفاض", "اختراق أمني", "تصفية", "دعوى",
)


@dataclass(frozen=True)
class FeedSpec:
    id: str
    name: str
    url: str
    asset_classes: Tuple[str, ...]
    lang: str = "en"  # "en" | "ar"
    priority: int = 10  # higher = preferred on deduplication
    is_crypto_native: bool = False
    is_yahoo: bool = False


_CRYPTO_EN_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="coindesk",
        name="CoinDesk",
        url="https://www.coindesk.com/arc/outboundfeeds/rss/",
        asset_classes=("crypto",),
        lang="en",
        priority=100,
        is_crypto_native=True,
    ),
    FeedSpec(
        id="cointelegraph",
        name="Cointelegraph",
        url="https://cointelegraph.com/rss",
        asset_classes=("crypto",),
        lang="en",
        priority=95,
        is_crypto_native=True,
    ),
    FeedSpec(
        id="decrypt",
        name="Decrypt",
        url="https://decrypt.co/feed",
        asset_classes=("crypto",),
        lang="en",
        priority=90,
        is_crypto_native=True,
    ),
    FeedSpec(
        id="theblock",
        name="The Block",
        url="https://www.theblock.co/rss.xml",
        asset_classes=("crypto",),
        lang="en",
        priority=92,
        is_crypto_native=True,
    ),
)

_CRYPTO_AR_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="cointelegraph_ar",
        name="كوينتيليغراف",
        url="https://ar.cointelegraph.com/rss",
        asset_classes=("crypto",),
        lang="ar",
        priority=110,
        is_crypto_native=True,
    ),
    FeedSpec(
        id="investing_ar_crypto",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/news_301.rss",
        asset_classes=("crypto",),
        lang="ar",
        priority=105,
        is_crypto_native=True,
    ),
)

_FOREX_EN_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="fxstreet_fx",
        name="FXStreet",
        url="https://www.fxstreet.com/rss/news",
        asset_classes=("forex", "metals"),
        lang="en",
        priority=95,
    ),
    FeedSpec(
        id="investing_fx",
        name="Investing.com",
        url="https://www.investing.com/rss/news_1.rss",
        asset_classes=("forex",),
        lang="en",
        priority=90,
    ),
    FeedSpec(
        id="marketwatch_top",
        name="MarketWatch",
        url="https://feeds.content.dowjones.io/public/rss/mw_topstories",
        asset_classes=("forex", "metals"),
        lang="en",
        priority=85,
    ),
)

_METALS_EN_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="investing_commodities",
        name="Investing.com Commodities",
        url="https://www.investing.com/rss/news_11.rss",
        asset_classes=("metals",),
        lang="en",
        priority=96,
    ),
    FeedSpec(
        id="fxstreet_metals",
        name="FXStreet",
        url="https://www.fxstreet.com/rss/news",
        asset_classes=("metals",),
        lang="en",
        priority=92,
    ),
    FeedSpec(
        id="marketwatch_metals",
        name="MarketWatch",
        url="https://feeds.content.dowjones.io/public/rss/mw_topstories",
        asset_classes=("metals",),
        lang="en",
        priority=84,
    ),
)

_FX_METALS_AR_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="investing_ar_fx",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/news_1.rss",
        asset_classes=("forex",),
        lang="ar",
        priority=108,
    ),
    FeedSpec(
        id="investing_ar_commodities",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/news_11.rss",
        asset_classes=("metals",),
        lang="ar",
        priority=108,
    ),
    FeedSpec(
        id="investing_ar_news",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/news_25.rss",
        asset_classes=("forex", "metals", "us", "sa", "eg", "index"),
        lang="ar",
        priority=100,
    ),
)

_MENA_AR_FEEDS: Tuple[FeedSpec, ...] = (
    FeedSpec(
        id="investing_ar_stocks",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/stock_Market_News.rss",
        asset_classes=("sa", "eg"),
        lang="ar",
        priority=108,
    ),
    FeedSpec(
        id="investing_ar_mena",
        name="Investing.com العربية",
        url="https://sa.investing.com/rss/news_25.rss",
        asset_classes=("sa", "eg"),
        lang="ar",
        priority=102,
    ),
)

# Process-local cache & circuit breaker state.
_news_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_circuit_state: Dict[str, Tuple[int, float]] = {}  # feed_id -> (consecutive_failures, open_until_ts)


def reset_feed_state() -> None:
    """Clear cache and circuit breakers (used in unit tests)."""
    _news_cache.clear()
    _circuit_state.clear()


def _is_circuit_open(feed_id: str, now: Optional[float] = None) -> bool:
    state = _circuit_state.get(feed_id)
    if not state:
        return False
    _, open_until = state
    return (now if now is not None else time.time()) < open_until


def _record_feed_success(feed_id: str) -> None:
    _circuit_state.pop(feed_id, None)


def _record_feed_failure(feed_id: str, immediate: bool = False) -> None:
    now = time.time()
    failures, _ = _circuit_state.get(feed_id, (0, 0.0))
    failures += 1
    if immediate or failures >= CIRCUIT_FAILURE_THRESHOLD:
        _circuit_state[feed_id] = (failures, now + CIRCUIT_COOLDOWN_SECONDS)
    else:
        _circuit_state[feed_id] = (failures, 0.0)


def is_arabic_text(text: str) -> bool:
    return bool(_ARABIC_RE.search(text or ""))


def is_safe_http_url(url: str) -> bool:
    """Allow only well-formed http/https URLs with a valid host."""
    raw = (url or "").strip()
    if not raw or any(ch in raw for ch in ("\r", "\n", "\x00")):
        return False
    try:
        parsed = urllib.parse.urlparse(raw)
    except Exception:
        return False
    if parsed.scheme.lower() not in ("http", "https"):
        return False
    if not parsed.netloc or "." not in parsed.netloc:
        return False
    return True


def canonicalize_url(url: str) -> str:
    """Normalize article URL for duplicate matching."""
    raw = (url or "").strip()
    try:
        parsed = urllib.parse.urlparse(raw)
    except Exception:
        return raw.lower()
    scheme = parsed.scheme.lower()
    netloc = parsed.netloc.lower()
    if netloc.startswith("www."):
        netloc = netloc[4:]
    path = parsed.path.rstrip("/")
    query_pairs = [
        (k, v)
        for k, v in urllib.parse.parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in _TRACKING_PARAMS
    ]
    query_pairs.sort()
    query = urllib.parse.urlencode(query_pairs)
    return urllib.parse.urlunparse((scheme, netloc, path, "", query, ""))


def sanitize_headline(title: str) -> str:
    """Strip HTML entities and RSS syndication boilerplate from a headline."""
    if not title:
        return ""
    cleaned = html.unescape(title)
    cleaned = _HTML_TAG_RE.sub(" ", cleaned)
    cleaned = _WS_RE.sub(" ", cleaned).strip()
    # Apply stripping passes in case of nested prefixes/suffixes (e.g. "WATCH: Show Story ...")
    for _ in range(3):
        updated = _LEADING_BOILERPLATE_RE.sub("", cleaned)
        updated = _TRAILING_BOILERPLATE_RE.sub("", updated)
        updated = updated.strip(" -–—|:•\t\r\n")
        if updated == cleaned:
            break
        cleaned = updated
    return _WS_RE.sub(" ", cleaned).strip()


def strip_html_summary(raw: str, max_len: int = 240) -> str:
    """Convert RSS description/summary HTML into a clean plain-text excerpt."""
    if not raw:
        return ""
    txt = html.unescape(raw)
    txt = _HTML_TAG_RE.sub(" ", txt)
    txt = _LEADING_BOILERPLATE_RE.sub("", txt)
    txt = _TRAILING_BOILERPLATE_RE.sub("", txt)
    txt = _WS_RE.sub(" ", txt).strip()
    txt = re.sub(r"\s+([.,;:!?])", r"\1", txt)
    if len(txt) > max_len:
        cut = txt[:max_len].rsplit(" ", 1)[0].strip()
        return (cut or txt[:max_len]).rstrip(".,;:") + "…"
    return txt


def headline_sentiment(title: str) -> str:
    low = (title or "").lower()
    b_score = sum(1 for w in _BULL_WORDS if w in low)
    s_score = sum(1 for w in _BEAR_WORDS if w in low)
    if b_score > s_score:
        return "bullish"
    if s_score > b_score:
        return "bearish"
    return "neutral"


def _normalize_tokens(text: str) -> Set[str]:
    clean = sanitize_headline(text).lower()
    tokens = _TOKEN_RE.findall(clean)
    filtered = {t for t in tokens if len(t) > 1 and t not in _STOPWORDS}
    return filtered if filtered else set(tokens)


def token_jaccard(a: str, b: str) -> float:
    ta = _normalize_tokens(a)
    tb = _normalize_tokens(b)
    if not ta or not tb:
        return 0.0
    union = ta | tb
    if not union:
        return 0.0
    return len(ta & tb) / len(union)


def _extract_target_coin(query: str) -> str:
    raw = (query or "").replace(",", " ").strip()
    for token in raw.split():
        prefix, body = strip_tag_and_prefix(token)
        clean = body.strip().upper()
        if not clean or clean in ("OR", "AND", "CRYPTO", "BITCOIN") or clean in _CRYPTO_INDEX_TOKENS:
            continue
        if clean.endswith(".P"):
            clean = clean[:-2]
        base, quote = split_base_quote(clean)
        cand = base if (quote and base) else clean
        cand = re.sub(r"^(1000000|10000|1000|1M)", "", cand)
        if prefix in ("CG", "GT"):
            return cand
        if cand in _KNOWN_CRYPTO_BASE or (quote and len(cand) >= 2):
            return cand
    return ""


def normalize_asset_class(asset_class: Optional[str], query: str = "") -> str:
    """Normalize explicit asset_class or infer from query symbols."""
    if asset_class:
        raw = asset_class.strip().lower()
        mapping = {
            "crypto": "crypto",
            "forex": "forex",
            "fx": "forex",
            "metals": "metals",
            "metal": "metals",
            "commodities": "metals",
            "commodity": "metals",
            "us": "us",
            "stocks": "us",
            "equities": "us",
            "equity": "us",
            "sa": "sa",
            "tadawul": "sa",
            "ksa": "sa",
            "eg": "eg",
            "egx": "eg",
            "egypt": "eg",
            "index": "index",
            "indices": "index",
        }
        if raw in mapping:
            return mapping[raw]

    q_clean = (query or "").strip()
    q_up = q_clean.upper()
    if not q_clean:
        return "crypto"

    tokens = [t.strip() for t in q_clean.replace(",", " ").split() if t.strip()]
    first_prefix, first_body = strip_tag_and_prefix(tokens[0]) if tokens else (None, "")
    first_up = first_body.upper()

    if " OR " in q_up and ("FOREX" in q_up or "GOLD" in q_up):
        return "all"
    if first_up.endswith(".SR"):
        return "sa"
    if first_up.endswith(".CA"):
        return "eg"
    if first_up.endswith("=X") or first_up in ("EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD"):
        return "forex"
    if first_up.endswith("=F") or first_up in ("XAUUSD", "XAGUSD", "USOIL", "UKOIL", "GOLD", "SILVER"):
        return "metals"
    if first_up.startswith("^") or first_up in _CRYPTO_INDEX_TOKENS:
        return "index"
    if first_prefix in ("BINANCE", "BYBIT", "OKX", "MEXC", "GATE", "CG", "GT"):
        return "crypto"
    if first_up in _KNOWN_CRYPTO_BASE or first_up.endswith(("USDT", "USDC", "FDUSD", "BUSD")):
        return "crypto"
    if "CRYPTO" in q_up or "BITCOIN" in q_up:
        return "crypto"
    return "us"


def _coin_match_terms(target_coin: str) -> Tuple[str, ...]:
    coin = (target_coin or "").strip().upper()
    if not coin:
        return ()
    if coin in _KNOWN_CRYPTO_BASE:
        return _KNOWN_CRYPTO_BASE[coin]
    if len(coin) >= 3:
        return (coin.lower(),)
    return ()


def is_crypto_relevant(
    title: str,
    summary: str = "",
    target_coin: str = "",
    from_crypto_feed: bool = False,
) -> bool:
    """Reject unrelated equity/earnings/sector-update stories from crypto news."""
    combined = f"{title or ''} {summary or ''}".lower()
    if not combined.strip():
        return False

    coin_terms = _coin_match_terms(target_coin)
    mentions_target = any(
        (re.search(rf"\b{re.escape(t)}\b", combined) if t.isascii() and len(t) <= 4 else t in combined)
        for t in coin_terms
    )
    mentions_crypto = any(
        (re.search(rf"\b{re.escape(kw)}\b", combined) if kw.isascii() and len(kw) <= 3 else kw in combined)
        for kw in _CRYPTO_KEYWORDS
    )
    has_equity_leak = any(kw in combined for kw in _EQUITY_LEAKAGE_KEYWORDS)

    # Always keep if the story explicitly matches the queried coin.
    if mentions_target:
        return True
    # Reject obvious US equity / earnings / analyst headlines unless crypto is explicitly referenced.
    if has_equity_leak and not mentions_crypto:
        return False
    # Keep if it explicitly mentions crypto terms.
    if mentions_crypto:
        return True
    # Otherwise, only trust crypto-native feeds if there is zero equity leakage.
    return bool(from_crypto_feed and not has_equity_leak)


def _to_yahoo_scoped_tickers(query: str, asset_class: str) -> str:
    raw = (query or "").replace(",", " ").strip()
    out: List[str] = []
    seen: Set[str] = set()
    for token in raw.split()[:5]:
        _, body = strip_tag_and_prefix(token)
        clean = body.strip().upper()
        if not clean or clean in ("OR", "AND", "CRYPTO", "FOREX", "GOLD") or clean in _CRYPTO_INDEX_TOKENS:
            continue
        if clean not in seen:
            seen.add(clean)
            out.append(clean)
    if out:
        return ",".join(out)
    defaults = {
        "sa": "^TASI.SR",
        "eg": "^CASE30",
        "index": "^GSPC,^IXIC,^DJI",
        "forex": "EURUSD=X,GBPUSD=X,USDJPY=X",
        "metals": "GC=F,SI=F,CL=F",
        "us": "^GSPC,^IXIC",
    }
    return defaults.get(asset_class, "^GSPC")


def get_feeds_for_request(asset_class: str, query: str = "", lang: str = "en") -> List[FeedSpec]:
    """Select curated RSS feeds for the requested asset class and language."""
    norm_lang = (lang or "en").strip().lower()
    want_ar = norm_lang == "ar"
    feeds: List[FeedSpec] = []

    if asset_class == "crypto":
        if want_ar:
            feeds.extend(_CRYPTO_AR_FEEDS)
        feeds.extend(_CRYPTO_EN_FEEDS)
    elif asset_class == "forex":
        if want_ar:
            feeds.extend(f for f in _FX_METALS_AR_FEEDS if "forex" in f.asset_classes)
        feeds.extend(_FOREX_EN_FEEDS)
    elif asset_class == "metals":
        if want_ar:
            feeds.extend(f for f in _FX_METALS_AR_FEEDS if "metals" in f.asset_classes)
        feeds.extend(_METALS_EN_FEEDS)
    elif asset_class == "all":
        if want_ar:
            feeds.extend(_CRYPTO_AR_FEEDS[:1])
            feeds.extend(_FX_METALS_AR_FEEDS[:1])
        feeds.extend(_CRYPTO_EN_FEEDS[:2])
        feeds.extend(_FOREX_EN_FEEDS[:1])
        feeds.extend(_METALS_EN_FEEDS[:1])
    else:
        # us | sa | eg | index -> Yahoo RSS strictly scoped to ticker/market + AR MENA feeds
        if want_ar and asset_class in ("sa", "eg"):
            feeds.extend(_MENA_AR_FEEDS)
        elif want_ar:
            feeds.extend(f for f in _FX_METALS_AR_FEEDS if f.id == "investing_ar_news")
        yahoo_syms = _to_yahoo_scoped_tickers(query, asset_class)
        yahoo_url = (
            "https://feeds.finance.yahoo.com/rss/2.0/headline"
            f"?s={urllib.parse.quote(yahoo_syms)}&region=US&lang=en-US"
        )
        feeds.append(
            FeedSpec(
                id=f"yahoo_{asset_class}",
                name="Yahoo Finance",
                url=yahoo_url,
                asset_classes=(asset_class,),
                lang="en",
                priority=80,
                is_yahoo=True,
            )
        )
    return feeds


def _parse_pubdate_ts(raw: str) -> float:
    if not raw:
        return 0.0
    txt = raw.strip()
    try:
        dt = parsedate_to_datetime(txt)
        return dt.timestamp()
    except Exception:
        pass
    try:
        iso = txt.replace("Z", "+00:00")
        from datetime import datetime
        return datetime.fromisoformat(iso).timestamp()
    except Exception:
        return 0.0


def _local_tag(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1].lower()
    return tag.lower()


def parse_rss_xml(xml_text: str, spec: FeedSpec, limit: int = 16) -> List[Dict[str, Any]]:
    """Safely parse RSS 2.0 or Atom XML into normalized article dicts."""
    if not xml_text:
        return []
    raw_bytes = xml_text.encode("utf-8", errors="ignore")
    if len(raw_bytes) > MAX_FEED_BYTES:
        return []
    if _DTD_ENTITY_RE.search(xml_text[:4096]):
        return []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []

    articles: List[Dict[str, Any]] = []
    # Support both RSS <item> and Atom <entry>.
    entries = [el for el in root.iter() if _local_tag(el.tag) in ("item", "entry")]
    for node in entries:
        if len(articles) >= limit:
            break
        raw_title = ""
        raw_link = ""
        raw_pub = ""
        raw_desc = ""
        xml_source = ""
        for child in node:
            ctag = _local_tag(child.tag)
            if ctag == "title" and not raw_title:
                raw_title = child.text or ""
            elif ctag == "link" and not raw_link:
                href = child.attrib.get("href") or ""
                text = (child.text or "").strip()
                raw_link = href.strip() if href else text
            elif ctag in ("pubdate", "published", "updated") and not raw_pub:
                raw_pub = (child.text or "").strip()
            elif ctag in ("description", "summary", "content") and not raw_desc:
                raw_desc = child.text or ""
            elif ctag == "source" and not xml_source:
                xml_source = (child.text or "").strip()

        title = sanitize_headline(raw_title)
        link = raw_link.strip()
        if not title or not is_safe_http_url(link):
            continue

        # Preserve accurate publisher name; never force "Yahoo Finance" onto non-Yahoo feeds.
        source_name = xml_source if (xml_source and not spec.is_yahoo) else spec.name
        if spec.is_yahoo and xml_source:
            source_name = xml_source
        source_name = sanitize_headline(source_name) or spec.name

        summary = strip_html_summary(raw_desc)
        native_ar = spec.lang == "ar" or is_arabic_text(title)
        art: Dict[str, Any] = {
            "title": title,
            "url": link,
            "source": source_name,
            "seendate": raw_pub,
            "summary": summary,
            "sentiment": headline_sentiment(title),
            "_priority": spec.priority,
            "_ts": _parse_pubdate_ts(raw_pub),
            "_cryptoNative": spec.is_crypto_native,
            "_lang": spec.lang,
        }
        if native_ar:
            art["nativeAr"] = True
        articles.append(art)
    return articles


def deduplicate_articles(
    articles: List[Dict[str, Any]],
    threshold: float = JACCARD_DEDUP_THRESHOLD,
) -> List[Dict[str, Any]]:
    """Deduplicate by canonical URL and headline token Jaccard similarity."""
    ranked = sorted(
        articles,
        key=lambda a: (int(a.get("_priority", 0)), float(a.get("_ts", 0.0))),
        reverse=True,
    )
    kept: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    for art in ranked:
        canon = canonicalize_url(str(art.get("url") or ""))
        if canon and canon in seen_urls:
            continue
        title = str(art.get("title") or "")
        is_dup = False
        for existing in kept:
            if token_jaccard(title, str(existing.get("title") or "")) >= threshold:
                is_dup = True
                break
        if is_dup:
            continue
        if canon:
            seen_urls.add(canon)
        kept.append(art)
    return kept


def _clean_output_article(art: Dict[str, Any]) -> Dict[str, Any]:
    out = {
        "title": art["title"],
        "url": art["url"],
        "source": art["source"],
        "seendate": art["seendate"],
        "summary": art.get("summary", ""),
        "sentiment": art.get("sentiment", "neutral"),
    }
    if art.get("nativeAr"):
        out["nativeAr"] = True
    return out


async def _fetch_single_feed(
    spec: FeedSpec,
    client_factory: Callable[..., Any],
) -> List[Dict[str, Any]]:
    if _is_circuit_open(spec.id):
        logger.debug("news_feeds circuit open for %s; skipping", spec.id)
        return []
    try:
        async with client_factory(timeout=FEED_TIMEOUT_SECONDS) as client:
            resp = await asyncio.wait_for(
                client.get(spec.url, headers={"User-Agent": USER_AGENT}, follow_redirects=True),
                timeout=FEED_TIMEOUT_SECONDS + 0.5,
            )
        if resp.status_code in (403, 429):
            _record_feed_failure(spec.id, immediate=True)
            return []
        if resp.status_code != 200:
            _record_feed_failure(spec.id)
            return []
        headers = getattr(resp, "headers", None) or {}
        content_len = headers.get("content-length") if hasattr(headers, "get") else None
        if content_len and str(content_len).isdigit() and int(content_len) > MAX_FEED_BYTES:
            _record_feed_failure(spec.id)
            return []
        body_bytes = getattr(resp, "content", None)
        if isinstance(body_bytes, (bytes, bytearray)) and len(body_bytes) > MAX_FEED_BYTES:
            _record_feed_failure(spec.id)
            return []
        text = resp.text or ""
        parsed = parse_rss_xml(text, spec)
        if parsed:
            _record_feed_success(spec.id)
        else:
            _record_feed_failure(spec.id)
        return parsed
    except Exception as exc:
        logger.debug("news_feeds error fetching %s: %s", spec.id, exc)
        _record_feed_failure(spec.id)
        return []


def _default_client_factory(timeout: float = FEED_TIMEOUT_SECONDS):
    return httpx.AsyncClient(
        timeout=timeout,
        headers={"User-Agent": USER_AGENT},
        limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
    )


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    hit = _news_cache.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    return None


def _cache_set(key: str, payload: Dict[str, Any], ttl: float) -> None:
    if len(_news_cache) >= MAX_NEWS_CACHE:
        for k in sorted(_news_cache, key=lambda x: _news_cache[x][0])[: MAX_NEWS_CACHE // 4]:
            _news_cache.pop(k, None)
    _news_cache[key] = (time.time() + ttl, payload)


async def fetch_aggregated_news(
    query: str = "BTCUSDT",
    asset_class: Optional[str] = None,
    lang: str = "en",
    client_factory: Optional[Callable[..., Any]] = None,
) -> Dict[str, Any]:
    """Fetch, sanitize, filter, deduplicate and rank multi-source news."""
    norm_lang = (lang or "en").strip().lower()
    if norm_lang not in ("en", "ar"):
        norm_lang = "en"
    resolved_class = normalize_asset_class(asset_class, query)
    target_coin = _extract_target_coin(query) if resolved_class == "crypto" else ""

    cache_key = f"agg:{resolved_class}:{norm_lang}:{target_coin or (query or '')[:40].upper()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    feeds = get_feeds_for_request(resolved_class, query, norm_lang)
    factory = client_factory or _default_client_factory
    results = await asyncio.gather(
        *[_fetch_single_feed(spec, factory) for spec in feeds],
        return_exceptions=True,
    )

    combined: List[Dict[str, Any]] = []
    for res in results:
        if isinstance(res, list):
            combined.extend(res)

    if resolved_class == "crypto":
        combined = [
            art for art in combined
            if is_crypto_relevant(
                str(art.get("title") or ""),
                str(art.get("summary") or ""),
                target_coin=target_coin,
                from_crypto_feed=bool(art.get("_cryptoNative")),
            )
        ]

    deduped = deduplicate_articles(combined, threshold=JACCARD_DEDUP_THRESHOLD)

    # Sort: target-coin mentions first, then native AR (when in ar mode), then recency.
    coin_terms = _coin_match_terms(target_coin)

    def _sort_key(art: Dict[str, Any]) -> Tuple[int, int, float, int]:
        txt = f"{art.get('title', '')} {art.get('summary', '')}".lower()
        target_hit = (
            1
            if coin_terms and any(
                (re.search(rf"\b{re.escape(t)}\b", txt) if t.isascii() and len(t) <= 4 else t in txt)
                for t in coin_terms
            )
            else 0
        )
        ar_hit = 1 if (norm_lang == "ar" and art.get("nativeAr")) else 0
        return (target_hit, ar_hit, float(art.get("_ts", 0.0)), int(art.get("_priority", 0)))

    deduped.sort(key=_sort_key, reverse=True)
    final_articles = [_clean_output_article(a) for a in deduped[:MAX_ARTICLES_RETURNED]]

    payload: Dict[str, Any] = {
        "query": query or resolved_class,
        "assetClass": resolved_class,
        "sources": sorted({a["source"] for a in final_articles}),
        "articles": final_articles,
    }
    _cache_set(cache_key, payload, NEWS_CACHE_TTL if final_articles else EMPTY_CACHE_TTL)
    return payload
