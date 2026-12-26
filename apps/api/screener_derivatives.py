"""Multi-exchange $0 derivatives & positioning collector (Binance primary + Bybit v5 + OKX fallback).

Designed for Render US deployment safety:
- Detects Binance HTTP 451/403 geo-blocks and puts Binance on cooldown so Bybit v5 serves
  ALL linear perps in a single bulk request globally without wasted latency.
- Never fabricates missing positioning values (returns None when unavailable).
- Maintains rolling in-memory ring buffers for OI & price velocity from bulk polls.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

import httpx

from interactive_priority import yield_to_interactive_chart

logger = logging.getLogger("mersadx.screener.derivatives")

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.1"
)

BINANCE_FAPI = "https://fapi.binance.com"
BINANCE_SPOT_VISION = "https://data-api.binance.vision"
BYBIT_API = "https://api.bybit.com"
OKX_API = "https://www.okx.com"

BULK_TTL_SEC = 45.0
SPOT_TTL_SEC = 90.0
MCAP_TTL_SEC = 600.0
TIER2_TTL_SEC = 600.0  # 10 minutes (Priority A default)
TIER2_TTL_PRIORITY_A_SEC = 600.0  # 10 minutes
TIER2_TTL_PRIORITY_B_SEC = 1500.0  # 25 minutes
GEO_BLOCK_COOLDOWN_SEC = 900.0  # 15 minutes strictly on HTTP 451 / 403
RATE_LIMIT_COOLDOWN_SEC = 120.0
BINANCE_429_COOLDOWN_SEC = 20.0  # Brief isolated 429 backoff (never conflated with 451 geo-block)
TIER2_BACKOFF_BASE_SEC = 20.0
TIER2_BACKOFF_MAX_SEC = 120.0
BINANCE_TIER2_STAGGER_SEC = 0.12  # ~120ms gentle stagger for Binance futures/data/*
ERROR_COOLDOWN_SEC = 60.0
MAX_RING_POINTS = 1600  # ~20h at 45s polls, capped safely for Render 512MB
MAX_TIER2_CACHE = 600

EXCLUDED_STABLE_BASES = frozenset({
    "USDT",
    "USDC",
    "FDUSD",
    "TUSD",
    "USDE",
    "USDP",
    "DAI",
    "BUSD",
    "PYUSD",
    "RLUSD",
    "USD1",
    "U",
    "BFUSD",
    "USDD",
    "EUR",
    "AEUR",
    "EURI",
})

EXCLUDED_STABLECOIN_PAIRS = frozenset({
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
})

_STABLE_BASES = EXCLUDED_STABLE_BASES

# Crypto-cross ratio perpetuals / synthetic pairs (e.g. Bybit linear ETHBTCUSDT)
EXCLUDED_CROSS_PAIRS = frozenset({
    "ETHBTCUSDT",
    "SOLBTCUSDT",
    "BNBBTCUSDT",
    "XRPBTCUSDT",
    "ADABTCUSDT",
    "LTCBTCUSDT",
    "DOGEBTCUSDT",
    "AVAXBTCUSDT",
    "LINKBTCUSDT",
    "DOTBTCUSDT",
    "SUIBTCUSDT",
    "TRXBTCUSDT",
    "XMRBTCUSDT",
    "BCHBTCUSDT",
    "TONBTCUSDT",
    "NEARBTCUSDT",
    "ATOMBTCUSDT",
    "UNIBTCUSDT",
    "OPBTCUSDT",
    "ARBBTCUSDT",
    "AAVEBTCUSDT",
    "SOLETHUSDT",
    "BNBETHUSDT",
    "XRPETHUSDT",
    "ADAETHUSDT",
    "ETHBNBUSDT",
    "SOLBNBUSDT",
    "BTCBNBUSDT",
    "ETHSOLUSDT",
    "BTCSOLUSDT",
})

ALLOWED_WRAPPED_BASES = frozenset({
    "BTC", "WBTC", "TBTC", "CBTC", "FBTC",
    "ETH", "WETH", "STETH", "WSTETH", "RETH", "WBETH", "CBETH", "EETH", "METH",
    "BNB", "WBNB", "SLISBNB",
    "SOL", "WSOL", "JSOL", "MSOL", "BSOL", "JITOSOL", "BNSOL",
})

_MAJOR_CROSS_PREFIXES = frozenset({
    "BTC", "ETH", "BNB", "SOL", "XRP", "ADA", "LTC", "DOGE", "AVAX", "LINK",
    "DOT", "SUI", "TRX", "XMR", "BCH", "TON", "NEAR", "ATOM", "UNI", "OP",
    "ARB", "AAVE", "MATIC", "POL", "SHIB", "PEPE", "APT", "FIL", "ICP", "HBAR",
    "FTM", "INJ", "SEI", "TIA", "ORDI", "WLD", "FET", "RENDER", "TAO", "RUNE",
    "ALGO", "VET", "ETC", "XLM", "MANA", "SAND", "AXS", "GALA", "CRV", "MKR",
    "LDO", "SNX", "COMP", "ENS", "PENDLE", "JUP", "WIF", "BONK", "FLOKI",
})


def _strip_symbol_wrappers(symbol: str) -> str:
    raw = (symbol or "").split("#", 1)[0].strip().upper()
    if ":" in raw:
        raw = raw.split(":", 1)[1]
    return raw.replace("-", "").replace("_", "").replace("/", "")


def is_malformed_cross_pair(symbol: str) -> bool:
    """Return True if symbol is a crypto-vs-crypto ratio pair (e.g. ETHBTCUSDT)."""
    clean = _strip_symbol_wrappers(symbol)
    if not clean:
        return True
    if clean in EXCLUDED_CROSS_PAIRS:
        return True
    if clean.endswith("USDT"):
        base = clean[:-4]
        if not base or base in ALLOWED_WRAPPED_BASES:
            return False
        if base.endswith(("BTC", "ETH")) and len(base) >= 5:
            return True
        if base.endswith(("BNB", "SOL")) and base[:-3] in _MAJOR_CROSS_PREFIXES:
            return True
    return False


# Tokenized equity / ETF / index / forex / commodity perpetuals listed on Bybit/OKX
# that must NOT pollute the Crypto perpetual screener universe.
EXCLUDED_EQUITY_TRADFI_BASES = frozenset({
    # Single-stock & ETF tokenized perps
    "SAMSUNG", "DUOL", "TSLA", "NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "GOOG",
    "META", "NFLX", "COIN", "MSTR", "QQQ", "SPY", "AMD", "INTC", "PLTR", "CRCL",
    "HOOD", "BABA", "TSM", "ASML", "AVGO", "SMCI", "ARM", "ORCL", "ADBE", "CRM",
    "IBM", "PYPL", "DIS", "UBER", "SHOP", "SNOW", "MARA", "RIOT", "GME", "AMC",
    "RIVN", "LCID", "NIO", "IWM", "DIA", "TLT", "GLD", "SLV", "SOXL", "TQQQ",
    "SQQQ", "HYUNDAI", "SKHYNIX", "SONY", "NOK", "QCOM", "TXN", "CSCO", "WMT",
    "COST", "JNJ", "LLY", "JPM", "BAC", "NET", "MU",
    # Precious metals / commodities / indices / forex perps
    "XAU", "XAG", "PAXG", "XAUT", "XPT", "XPD", "WTI", "BRENT", "NGAS",
    "SPX500", "NAS100", "US30", "US500", "USTEC", "DJ30", "NDX",
    "EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD",
})

_NON_CRYPTO_METADATA_TYPES = frozenset({
    "stock", "equity", "equities", "tradfi", "commodity", "commodities",
    "forex", "fx", "index", "indices", "etf", "metal", "metals",
})


def is_equity_or_tradfi_perp(symbol: str, metadata: Optional[Dict[str, Any]] = None) -> bool:
    """Return True if symbol or exchange metadata indicates an equity/TradFi/commodity/index perp."""
    if metadata:
        for field in ("symbolType", "assetClass", "category", "instFamily", "ctType", "underlyingType"):
            val = str(metadata.get(field) or "").strip().lower()
            if val in _NON_CRYPTO_METADATA_TYPES:
                return True
        if metadata.get("isTradFi") is True or str(metadata.get("isTradFi") or "").lower() == "true":
            return True

    clean = _strip_symbol_wrappers(symbol)
    if not clean:
        return False
    if clean.endswith(("USDT", "USDC")):
        base = clean[:-4]
    else:
        base = clean
    return base in EXCLUDED_EQUITY_TRADFI_BASES


def is_valid_usdt_perp_symbol(symbol: str) -> bool:
    """Validate strictly against genuine crypto USDT-quoted linear/spot instruments."""
    raw = (symbol or "").strip().upper()
    if not raw or not raw.endswith("USDT"):
        return False
    # Reject delivery futures, hyphens, dots, slashes, spaces, or non-ASCII
    if not raw.isascii() or not raw.isalnum():
        return False
    base = raw[:-4]
    if not base or len(base) > 16:
        return False
    if is_stablecoin_peg_pair(raw):
        return False
    if is_malformed_cross_pair(raw):
        return False
    if is_equity_or_tradfi_perp(raw):
        return False
    return True


def is_stablecoin_peg_pair(symbol: str) -> bool:
    """Return True if symbol is a fiat/USD stablecoin-vs-stablecoin peg pair."""
    raw = (symbol or "").split("#", 1)[0].strip().upper()
    if ":" in raw:
        raw = raw.split(":", 1)[1]
    clean = raw.replace("-", "").replace("_", "").replace("/", "")
    if clean in EXCLUDED_STABLECOIN_PAIRS:
        return True
    if clean.endswith("USDT"):
        base = clean[:-4]
        return bool(base and base in EXCLUDED_STABLE_BASES)
    if clean.endswith("USDC"):
        base = clean[:-4]
        return bool(base and base in EXCLUDED_STABLE_BASES)
    return False


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


def _safe_pos_float(val: Any) -> Optional[float]:
    num = _safe_float(val)
    return num if num is not None and num > 0.0 else None


def _base_from_usdt_symbol(symbol: str) -> str:
    sym = (symbol or "").strip().upper()
    if sym.endswith("USDT"):
        return sym[:-4]
    return sym


def _to_okx_inst_id(symbol: str) -> str:
    base = _base_from_usdt_symbol(symbol)
    return f"{base}-USDT-SWAP"


def _from_okx_inst_id(inst_id: str) -> Optional[str]:
    clean = (inst_id or "").strip().upper()
    if clean.endswith("-USDT-SWAP"):
        base = clean[: -len("-USDT-SWAP")]
        cand = f"{base}USDT"
        if base and base not in _STABLE_BASES and is_valid_usdt_perp_symbol(cand):
            return cand
    return None


def compute_basis_pct(mark_price: Optional[float], index_price: Optional[float]) -> Optional[float]:
    if mark_price is None or index_price is None or index_price <= 0:
        return None
    return ((mark_price - index_price) / index_price) * 100.0


def compute_funding_annualized_pct(
    funding_rate: Optional[float], funding_interval_hours: Optional[float] = 8.0
) -> Optional[float]:
    if funding_rate is None:
        return None
    interval = funding_interval_hours if (funding_interval_hours and funding_interval_hours > 0) else 8.0
    return funding_rate * (24.0 / interval) * 365.0 * 100.0


def compute_whale_retail_divergence(
    top_positions_ls_ratio: Optional[float],
    global_ls_ratio: Optional[float],
) -> Optional[float]:
    """ln(top_positions_ls / global_ls), strictly guarded; never fabricates 0 or 1.0."""
    if (
        top_positions_ls_ratio is None
        or global_ls_ratio is None
        or not math.isfinite(top_positions_ls_ratio)
        or not math.isfinite(global_ls_ratio)
        or top_positions_ls_ratio <= 0.0
        or global_ls_ratio <= 0.0
    ):
        return None
    return math.log(top_positions_ls_ratio / global_ls_ratio)


def compute_spot_perp_vol_ratio(
    spot_volume_24h_usd: Optional[float],
    perp_volume_24h_usd: Optional[float],
) -> Optional[float]:
    if spot_volume_24h_usd is None or perp_volume_24h_usd is None:
        return None
    if spot_volume_24h_usd < 0 or perp_volume_24h_usd < 0:
        return None
    return spot_volume_24h_usd / max(perp_volume_24h_usd, 1.0)


def compute_oi_to_mcap_pct(
    open_interest_usd: Optional[float],
    market_cap_usd: Optional[float],
) -> Optional[float]:
    if open_interest_usd is None or market_cap_usd is None or market_cap_usd <= 0:
        return None
    return (open_interest_usd / market_cap_usd) * 100.0


def _pct_change(now_val: Optional[float], past_val: Optional[float]) -> Optional[float]:
    if now_val is None or past_val is None or past_val <= 0:
        return None
    return ((now_val - past_val) / past_val) * 100.0


class _ExchangeHealth:
    def __init__(self, name: str) -> None:
        self.name = name
        self.status: str = "unknown"
        self.last_status_code: Optional[int] = None
        self.last_ok_at: Optional[str] = None
        self.last_error: Optional[str] = None
        self.cooldown_until: float = 0.0
        self.geo_block_until: float = 0.0
        self.rate_limit_until: float = 0.0

    def in_cooldown(self, now_mono: Optional[float] = None) -> bool:
        now = time.monotonic() if now_mono is None else now_mono
        return now < max(self.cooldown_until, self.geo_block_until)

    def in_geo_block(self, now_mono: Optional[float] = None) -> bool:
        now = time.monotonic() if now_mono is None else now_mono
        return now < self.geo_block_until

    def in_rate_limit(self, now_mono: Optional[float] = None) -> bool:
        now = time.monotonic() if now_mono is None else now_mono
        return now < self.rate_limit_until

    def mark_ok(self, status_code: int = 200) -> None:
        self.status = "ok"
        self.last_status_code = status_code
        self.last_ok_at = datetime.now(timezone.utc).isoformat()
        self.last_error = None
        self.cooldown_until = 0.0
        self.geo_block_until = 0.0
        self.rate_limit_until = 0.0

    def mark_failure(self, status_code: Optional[int], error: str, rate_limit_sec: Optional[float] = None) -> None:
        now = time.monotonic()
        self.last_status_code = status_code
        self.last_error = (error or "")[:200]
        if status_code in (451, 403):
            self.status = "geo_blocked"
            self.geo_block_until = max(self.geo_block_until, now + GEO_BLOCK_COOLDOWN_SEC)
            self.cooldown_until = max(self.cooldown_until, self.geo_block_until)
        elif status_code == 429:
            delay = BINANCE_429_COOLDOWN_SEC if (rate_limit_sec is None and self.name == "binance") else (
                rate_limit_sec if rate_limit_sec is not None else RATE_LIMIT_COOLDOWN_SEC
            )
            self.rate_limit_until = max(self.rate_limit_until, now + delay)
            # Keep 429 isolated from 451 geo-block cooldown; never shorten an active geo-block.
            if not self.in_geo_block(now):
                self.status = "rate_limited"
                # Only apply short bulk cooldown for non-tier2 callers when explicitly requested
                if self.name != "binance":
                    self.cooldown_until = max(self.cooldown_until, now + delay)
        else:
            if not self.in_geo_block(now):
                self.status = "error"
            self.cooldown_until = max(self.cooldown_until, now + ERROR_COOLDOWN_SEC)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "status": self.status,
            "last_status_code": self.last_status_code,
            "last_ok_at": self.last_ok_at,
            "last_error": self.last_error,
            "in_cooldown": self.in_cooldown(),
            "in_geo_block": self.in_geo_block(),
            "in_rate_limit": self.in_rate_limit(),
        }


class DerivativesCollector:
    """Async multi-exchange derivatives collector with geo-block fallback and ring buffers."""

    def __init__(self, http_client: Optional[httpx.AsyncClient] = None) -> None:
        self._injected_client = http_client
        self._own_client: Optional[httpx.AsyncClient] = None
        self._health: Dict[str, _ExchangeHealth] = {
            "binance": _ExchangeHealth("binance"),
            "bybit": _ExchangeHealth("bybit"),
            "okx": _ExchangeHealth("okx"),
        }
        self._bulk_cache: Tuple[float, Dict[str, Dict[str, Any]], str] = (0.0, {}, "none")
        self._spot_cache: Tuple[float, Dict[str, float]] = (0.0, {})
        self._mcap_cache: Tuple[float, Dict[str, float]] = (0.0, {})
        self._funding_interval_cache: Tuple[float, Dict[str, float]] = (0.0, {})
        self._tier2_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._tier2_fetched_at: Dict[str, float] = {}
        self._exchange_tier2_backoff_until: Dict[str, float] = {
            "binance": 0.0,
            "bybit": 0.0,
            "okx": 0.0,
        }
        self._exchange_tier2_backoff_streak: Dict[str, int] = {
            "binance": 0,
            "bybit": 0,
            "okx": 0,
        }
        self._tier2_backoff_until: float = 0.0
        self._tier2_backoff_streak: int = 0
        # symbol -> deque of (epoch_sec, oi_usd, mark_price)
        self._ring: Dict[str, Deque[Tuple[float, float, float]]] = {}
        # symbol -> deque of (epoch_sec, funding_rate, basis_pct, perp_vol_24h, spot_vol_24h)
        self._meta_ring: Dict[
            str,
            Deque[Tuple[float, Optional[float], Optional[float], Optional[float], Optional[float]]],
        ] = {}
        self._kline_provider_idx: int = 0
        self._kline_cooldown: Dict[str, float] = {"bybit": 0.0, "binance_vision": 0.0, "okx": 0.0}
        self._bulk_lock = asyncio.Lock()
        self._sem = asyncio.Semaphore(4)
        self._binance_tier2_sem = asyncio.Semaphore(3)
        self._binance_tier2_last_ts: float = 0.0
        self._binance_tier2_pace_lock = asyncio.Lock()

    async def _get_client(self) -> httpx.AsyncClient:
        if self._injected_client is not None:
            return self._injected_client
        if self._own_client is None or self._own_client.is_closed:
            self._own_client = httpx.AsyncClient(
                timeout=12.0,
                headers={"User-Agent": USER_AGENT},
                limits=httpx.Limits(max_connections=24, max_keepalive_connections=10),
            )
        return self._own_client

    async def close(self) -> None:
        if self._own_client is not None and not self._own_client.is_closed:
            await self._own_client.aclose()
        self._own_client = None

    def get_exchange_health(self) -> Dict[str, Dict[str, Any]]:
        return {name: h.to_dict() for name, h in self._health.items()}

    def is_tier2_backed_off(self, now_mono: Optional[float] = None, source: Optional[str] = None) -> bool:
        now = time.monotonic() if now_mono is None else now_mono
        if source is not None:
            return now < self._exchange_tier2_backoff_until.get(source, 0.0)
        # Global backoff is True only when every non-geo-blocked Tier-2 exchange is backed off
        # (so a single Binance 429 never stops Bybit / OKX from populating Tier-2!).
        available = [
            ex for ex in ("binance", "bybit", "okx")
            if not self._health[ex].in_geo_block(now) and now >= self._exchange_tier2_backoff_until.get(ex, 0.0)
        ]
        return len(available) == 0

    def _record_tier2_429(self, source: str, error: str = "HTTP 429 rate limited") -> None:
        now = time.monotonic()
        streak = self._exchange_tier2_backoff_streak.get(source, 0)
        base = BINANCE_429_COOLDOWN_SEC if source == "binance" else TIER2_BACKOFF_BASE_SEC
        delay = min(TIER2_BACKOFF_MAX_SEC, base * (2 ** min(streak, 3)))
        self._exchange_tier2_backoff_streak[source] = min(streak + 1, 6)
        self._exchange_tier2_backoff_until[source] = max(self._exchange_tier2_backoff_until.get(source, 0.0), now + delay)
        self._tier2_backoff_until = min(self._exchange_tier2_backoff_until.values())
        self._tier2_backoff_streak = max(self._exchange_tier2_backoff_streak.values())
        if source in self._health:
            self._health[source].mark_failure(429, error, rate_limit_sec=delay)
        logger.warning("Tier-2 L/S sweeper hit 429 on %s; backing off %s for %.0fs", source, source, delay)

    def _record_tier2_ok(self, source: str) -> None:
        if source in self._health:
            self._health[source].mark_ok(200)
        if not self.is_tier2_backed_off(source=source):
            self._exchange_tier2_backoff_streak[source] = 0
        self._tier2_backoff_streak = max(self._exchange_tier2_backoff_streak.values())

    @staticmethod
    def classify_positioning_tier(row: Optional[Dict[str, Any]]) -> str:
        if not isinstance(row, dict):
            return "bulk_only"
        has_global = _safe_pos_float(row.get("global_ls_ratio")) is not None
        has_top = (
            _safe_pos_float(row.get("top_positions_ls_ratio")) is not None
            or _safe_pos_float(row.get("top_accounts_ls_ratio")) is not None
        )
        if has_global and has_top:
            return "full"
        if has_global:
            return "partial_ls"
        return "bulk_only"

    def has_fresh_tier2_attempt(
        self, symbol: str, max_age_sec: float, now_mono: Optional[float] = None
    ) -> bool:
        """Return True if symbol completed a Tier-2 fetch attempt within max_age_sec (regardless of tier)."""
        sym = (symbol or "").strip().upper()
        now = time.monotonic() if now_mono is None else now_mono
        fetched_at = self._tier2_fetched_at.get(sym)
        if fetched_at is not None and (now - fetched_at) < max_age_sec:
            return True
        entry = self._tier2_cache.get(sym)
        if entry is not None:
            expires_at, data = entry
            if isinstance(data, dict):
                data_fetched_at = _safe_float(data.get("tier2_fetched_at"))
                if data_fetched_at is not None and (now - data_fetched_at) < max_age_sec:
                    return True
            if now < expires_at:
                return True
        return False

    def has_recent_oi_history(self, symbol: str, base_row: Optional[Dict[str, Any]] = None) -> bool:
        """Return True if >= 1h of bulk OI ring-buffer history or cached oi_change_1h_pct exists."""
        if base_row and _safe_float(base_row.get("oi_change_1h_pct")) is not None:
            return True
        buf = self._ring.get((symbol or "").strip().upper())
        if buf and len(buf) >= 2 and (buf[-1][0] - buf[0][0]) >= 3600.0:
            return True
        return False

    def get_cached_tier2_fresh(
        self, symbol: str, now_mono: Optional[float] = None
    ) -> Optional[Dict[str, Any]]:
        sym = (symbol or "").strip().upper()
        entry = self._tier2_cache.get(sym)
        if entry is None:
            return None
        now = time.monotonic() if now_mono is None else now_mono
        if now >= entry[0]:
            return None
        return entry[1]

    def has_fresh_full_ls(self, symbol: str, now_mono: Optional[float] = None) -> bool:
        data = self.get_cached_tier2_fresh(symbol, now_mono=now_mono)
        return bool(data and data.get("positioning_tier") == "full")

    def has_fresh_ls(self, symbol: str, now_mono: Optional[float] = None) -> bool:
        data = self.get_cached_tier2_fresh(symbol, now_mono=now_mono)
        return bool(
            data
            and (
                data.get("positioning_tier") in ("full", "partial_ls")
                or _safe_pos_float(data.get("global_ls_ratio")) is not None
            )
        )

    def count_fresh_full_ls(
        self,
        symbols: Optional[List[str]] = None,
        now_mono: Optional[float] = None,
    ) -> int:
        now = time.monotonic() if now_mono is None else now_mono
        if symbols is not None:
            return sum(1 for s in symbols if self.has_fresh_full_ls(s, now_mono=now))
        return sum(
            1
            for expires_at, data in self._tier2_cache.values()
            if now < expires_at and isinstance(data, dict) and data.get("positioning_tier") == "full"
        )

    def count_fresh_ls(
        self,
        symbols: Optional[List[str]] = None,
        now_mono: Optional[float] = None,
    ) -> int:
        now = time.monotonic() if now_mono is None else now_mono
        if symbols is not None:
            return sum(1 for s in symbols if self.has_fresh_ls(s, now_mono=now))
        return sum(
            1
            for expires_at, data in self._tier2_cache.values()
            if now < expires_at
            and isinstance(data, dict)
            and (
                data.get("positioning_tier") in ("full", "partial_ls")
                or _safe_pos_float(data.get("global_ls_ratio")) is not None
            )
        )

    def merge_cached_tier2(
        self,
        symbol: str,
        base_row: Dict[str, Any],
        now_mono: Optional[float] = None,
    ) -> Dict[str, Any]:
        cached = self.get_cached_tier2_fresh(symbol, now_mono=now_mono)
        if cached is None:
            return base_row
        merged = dict(base_row)
        for k, v in cached.items():
            if v is not None or k not in merged:
                merged[k] = v
        div = compute_whale_retail_divergence(
            merged.get("top_positions_ls_ratio"),
            merged.get("global_ls_ratio"),
        )
        if div is not None:
            merged["whale_retail_divergence"] = div
        if merged.get("open_interest_usd") is not None and merged.get("market_cap_usd"):
            merged["oi_to_mcap_pct"] = compute_oi_to_mcap_pct(
                merged["open_interest_usd"], merged["market_cap_usd"]
            )
        merged["positioning_tier"] = cached.get("positioning_tier", merged.get("positioning_tier", "bulk_only"))
        return merged

    def _record_ring_snapshot(self, symbol: str, ts: float, oi_usd: Optional[float], mark: Optional[float]) -> None:
        if oi_usd is None or oi_usd <= 0 or mark is None or mark <= 0:
            return
        buf = self._ring.get(symbol)
        if buf is None:
            buf = deque(maxlen=MAX_RING_POINTS)
            self._ring[symbol] = buf
        if buf and ts - buf[-1][0] < 30.0:
            return
        buf.append((ts, oi_usd, mark))

    def _record_meta_snapshot(
        self,
        symbol: str,
        ts: float,
        funding_rate: Optional[float],
        basis_pct: Optional[float],
        perp_vol_24h: Optional[float],
        spot_vol_24h: Optional[float],
    ) -> None:
        buf = self._meta_ring.get(symbol)
        if buf is None:
            buf = deque(maxlen=120)  # ~90m at 45s polls, tiny memory footprint
            self._meta_ring[symbol] = buf
        if buf and ts - buf[-1][0] < 30.0:
            return
        buf.append((ts, funding_rate, basis_pct, perp_vol_24h, spot_vol_24h))

    def get_bulk_snapshot_deltas(
        self, symbol: str, now_ts: Optional[float] = None
    ) -> Dict[str, Optional[float]]:
        """Return short-horizon in-memory bulk deltas for 45s anomaly fast-track (0 API calls)."""
        out: Dict[str, Optional[float]] = {
            "oi_accel_15m": None,
            "price_change_15m_pct": None,
            "price_change_1h_pct": None,
            "funding_shift": None,
            "basis_shift": None,
            "vol_accel": None,
        }
        now_s = time.time() if now_ts is None else now_ts
        buf = self._ring.get(symbol)
        if buf and len(buf) >= 2:
            span = now_s - buf[0][0]
            now_oi = buf[-1][1]
            now_px = buf[-1][2]
            if span >= 600.0:
                best_dt = float("inf")
                ref: Optional[Tuple[float, float, float]] = None
                for pt in buf:
                    age = now_s - pt[0]
                    if 600.0 <= age <= 1500.0:
                        dt = abs(age - 900.0)
                        if dt < best_dt:
                            best_dt = dt
                            ref = pt
                if ref is not None:
                    age_s = max(now_s - ref[0], 600.0)
                    oi_pct = _pct_change(now_oi, ref[1])
                    px_pct = _pct_change(now_px, ref[2])
                    if oi_pct is not None:
                        out["oi_accel_15m"] = oi_pct * (900.0 / age_s)
                    out["price_change_15m_pct"] = px_pct
            if span >= 2340.0:
                best_dt_1h = float("inf")
                ref_1h: Optional[Tuple[float, float, float]] = None
                for pt in buf:
                    dt = abs((now_s - pt[0]) - 3600.0)
                    if dt < best_dt_1h and dt <= 1260.0:
                        best_dt_1h = dt
                        ref_1h = pt
                if ref_1h is not None:
                    out["price_change_1h_pct"] = _pct_change(now_px, ref_1h[2])

        mbuf = self._meta_ring.get(symbol)
        if mbuf and len(mbuf) >= 2:
            cur_ts, cur_fr, cur_bs, cur_pv, cur_sv = mbuf[-1]
            # Compare against oldest point within [10m, 60m]
            ref_m = None
            for pt in mbuf:
                age = cur_ts - pt[0]
                if 600.0 <= age <= 3600.0:
                    ref_m = pt
                    break
            if ref_m is not None:
                _, ref_fr, ref_bs, ref_pv, ref_sv = ref_m
                if cur_fr is not None and ref_fr is not None:
                    out["funding_shift"] = cur_fr - ref_fr
                if cur_bs is not None and ref_bs is not None:
                    out["basis_shift"] = cur_bs - ref_bs
                cur_ratio = compute_spot_perp_vol_ratio(cur_sv, cur_pv)
                ref_ratio = compute_spot_perp_vol_ratio(ref_sv, ref_pv)
                if cur_ratio is not None and ref_ratio is not None and ref_ratio > 0:
                    out["vol_accel"] = ((cur_ratio - ref_ratio) / ref_ratio) * 100.0
                elif cur_pv is not None and ref_pv is not None and ref_pv > 0:
                    out["vol_accel"] = ((cur_pv - ref_pv) / ref_pv) * 100.0
        return out

    def _velocity_from_ring(
        self, symbol: str, now_ts: float, now_oi: Optional[float], now_mark: Optional[float] = None
    ) -> Dict[str, Optional[float]]:
        out: Dict[str, Optional[float]] = {
            "oi_accel_15m": None,
            "price_change_15m_pct": None,
            "price_change_1h_pct": None,
            "oi_change_1h_pct": None,
            "oi_change_4h_pct": None,
            "oi_change_24h_pct": None,
        }
        if now_oi is None or now_oi <= 0:
            return out
        buf = self._ring.get(symbol)
        if not buf or len(buf) < 2:
            return out

        def _closest_point(target_age_sec: float, tolerance_ratio: float = 0.35) -> Optional[Tuple[float, float, float]]:
            target_ts = now_ts - target_age_sec
            best_dt = float("inf")
            best_pt: Optional[Tuple[float, float, float]] = None
            max_dt = target_age_sec * tolerance_ratio
            for pt in buf:
                dt = abs(pt[0] - target_ts)
                if dt < best_dt and dt <= max_dt:
                    best_dt = dt
                    best_pt = pt
            return best_pt

        # 15m short-horizon OI velocity (requires >= 10m span in ring buffer)
        span = now_ts - buf[0][0]
        if span >= 600.0:
            best_dt_15 = float("inf")
            ref_15: Optional[Tuple[float, float, float]] = None
            for pt in buf:
                age = now_ts - pt[0]
                if 600.0 <= age <= 1500.0:
                    dt = abs(age - 900.0)
                    if dt < best_dt_15:
                        best_dt_15 = dt
                        ref_15 = pt
            if ref_15 is not None:
                age_s = max(now_ts - ref_15[0], 600.0)
                oi_pct = _pct_change(now_oi, ref_15[1])
                if oi_pct is not None:
                    out["oi_accel_15m"] = oi_pct * (900.0 / age_s)
                if now_mark is not None and now_mark > 0:
                    out["price_change_15m_pct"] = _pct_change(now_mark, ref_15[2])

        for key, age in (
            ("oi_change_1h_pct", 3600.0),
            ("oi_change_4h_pct", 14400.0),
            ("oi_change_24h_pct", 86400.0),
        ):
            pt = _closest_point(age)
            if pt is not None:
                out[key] = _pct_change(now_oi, pt[1])
                if key == "oi_change_1h_pct" and now_mark is not None and now_mark > 0:
                    out["price_change_1h_pct"] = _pct_change(now_mark, pt[2])
        return out

    async def _fetch_spot_volumes(self, client: httpx.AsyncClient) -> Dict[str, float]:
        now = time.monotonic()
        if self._spot_cache[1] and now < self._spot_cache[0]:
            return self._spot_cache[1]
        vols: Dict[str, float] = {}

        # 1) Binance Vision spot (globally accessible, no geo-block)
        try:
            resp = await client.get(f"{BINANCE_SPOT_VISION}/api/v3/ticker/24hr")
            if resp.status_code == 200:
                rows = resp.json()
                if isinstance(rows, list):
                    for r in rows:
                        sym = str(r.get("symbol") or "").upper()
                        if not is_valid_usdt_perp_symbol(sym):
                            continue
                        qv = _safe_float(r.get("quoteVolume"))
                        if qv is not None and qv >= 0:
                            vols[sym] = qv
        except Exception as exc:
            logger.debug("Binance Vision spot volumes failed: %s", exc)

        # 2) Bybit spot fallback
        if not vols:
            try:
                resp = await client.get(f"{BYBIT_API}/v5/market/tickers", params={"category": "spot"})
                if resp.status_code == 200:
                    blist = ((resp.json() or {}).get("result") or {}).get("list") or []
                    for r in blist:
                        sym = str(r.get("symbol") or "").upper()
                        if not is_valid_usdt_perp_symbol(sym):
                            continue
                        qv = _safe_float(r.get("turnover24h"))
                        if qv is not None and qv >= 0:
                            vols[sym] = qv
            except Exception as exc:
                logger.debug("Bybit spot volumes failed: %s", exc)

        if vols:
            self._spot_cache = (now + SPOT_TTL_SEC, vols)
        return vols or self._spot_cache[1]

    async def _fetch_market_caps(self, client: httpx.AsyncClient) -> Dict[str, float]:
        """Reuse existing cached market caps from market.py when available, else CoinGecko/CoinPaprika."""
        now = time.monotonic()
        if self._mcap_cache[1] and now < self._mcap_cache[0]:
            return self._mcap_cache[1]

        caps: Dict[str, float] = {}
        try:
            from market import _cache_get as mkt_cache_get

            for key in ("market:heatmap:24h:100", "market:heatmap:24h:60", "market:heatmap:1h:60"):
                cached = mkt_cache_get(key)
                if isinstance(cached, dict):
                    for item in cached.get("items") or []:
                        sym = str(item.get("symbol") or "").upper()
                        mc = _safe_pos_float(item.get("marketCap"))
                        if sym and mc:
                            caps[sym] = mc
        except Exception:
            pass

        if len(caps) < 30:
            try:
                resp = await client.get(
                    "https://api.coingecko.com/api/v3/coins/markets",
                    params={
                        "vs_currency": "usd",
                        "order": "market_cap_desc",
                        "per_page": "250",
                        "page": "1",
                        "sparkline": "false",
                    },
                )
                if resp.status_code == 200 and isinstance(resp.json(), list):
                    for row in resp.json():
                        base = str(row.get("symbol") or "").upper()
                        mc = _safe_pos_float(row.get("market_cap"))
                        if base and mc and base not in _STABLE_BASES:
                            caps.setdefault(f"{base}USDT", mc)
            except Exception as exc:
                logger.debug("CoinGecko mcap fetch failed: %s", exc)

        if len(caps) < 30:
            try:
                resp = await client.get("https://api.coinpaprika.com/v1/tickers?limit=250")
                if resp.status_code == 200 and isinstance(resp.json(), list):
                    for row in resp.json():
                        base = str(row.get("symbol") or "").upper()
                        mc = _safe_pos_float((((row.get("quotes") or {}).get("USD")) or {}).get("market_cap"))
                        if base and mc and base not in _STABLE_BASES:
                            caps.setdefault(f"{base}USDT", mc)
            except Exception as exc:
                logger.debug("CoinPaprika mcap fetch failed: %s", exc)

        if caps:
            self._mcap_cache = (now + MCAP_TTL_SEC, caps)
        return caps or self._mcap_cache[1]

    async def _fetch_binance_funding_intervals(self, client: httpx.AsyncClient) -> Dict[str, float]:
        now = time.monotonic()
        if self._funding_interval_cache[1] and now < self._funding_interval_cache[0]:
            return self._funding_interval_cache[1]
        intervals: Dict[str, float] = {}
        try:
            resp = await client.get(f"{BINANCE_FAPI}/fapi/v1/fundingInfo")
            if resp.status_code == 200 and isinstance(resp.json(), list):
                for item in resp.json():
                    sym = str(item.get("symbol") or "").upper()
                    hrs = _safe_pos_float(item.get("fundingIntervalHours"))
                    if sym and hrs:
                        intervals[sym] = hrs
                self._funding_interval_cache = (now + 3600.0, intervals)
        except Exception:
            pass
        return intervals or self._funding_interval_cache[1]

    async def _fetch_bulk_binance(self, client: httpx.AsyncClient) -> Dict[str, Dict[str, Any]]:
        if self._health["binance"].in_cooldown():
            return {}
        try:
            prem_r = await client.get(f"{BINANCE_FAPI}/fapi/v1/premiumIndex")
            if prem_r.status_code != 200:
                self._health["binance"].mark_failure(prem_r.status_code, prem_r.text)
                return {}
            prem_data = prem_r.json()
            if not isinstance(prem_data, list) or not prem_data:
                self._health["binance"].mark_failure(prem_r.status_code, "empty premiumIndex")
                return {}

            tick_r, info_map = await asyncio.gather(
                client.get(f"{BINANCE_FAPI}/fapi/v1/ticker/24hr"),
                self._fetch_binance_funding_intervals(client),
                return_exceptions=True,
            )
            tickers: Dict[str, Dict[str, Any]] = {}
            if isinstance(tick_r, httpx.Response) and tick_r.status_code == 200 and isinstance(tick_r.json(), list):
                for t in tick_r.json():
                    s = str(t.get("symbol") or "").upper()
                    if s:
                        tickers[s] = t
            intervals = info_map if isinstance(info_map, dict) else {}

            out: Dict[str, Dict[str, Any]] = {}
            now_iso = datetime.now(timezone.utc).isoformat()
            for item in prem_data:
                sym = str(item.get("symbol") or "").upper()
                if not is_valid_usdt_perp_symbol(sym):
                    continue
                base = _base_from_usdt_symbol(sym)
                if not base or base in _STABLE_BASES:
                    continue
                mark = _safe_pos_float(item.get("markPrice"))
                index = _safe_pos_float(item.get("indexPrice"))
                fr = _safe_float(item.get("lastFundingRate"))
                interval_h = intervals.get(sym, 8.0)
                tk = tickers.get(sym) or {}
                last_px = _safe_pos_float(tk.get("lastPrice")) or mark
                chg_24h = _safe_float(tk.get("priceChangePercent"))
                perp_vol = _safe_float(tk.get("quoteVolume"))
                out[sym] = {
                    "symbol": sym,
                    "mark_price": mark,
                    "index_price": index,
                    "last_price": last_px,
                    "price_change_24h_pct": chg_24h,
                    "funding_rate": fr,
                    "funding_interval_hours": interval_h,
                    "funding_annualized_pct": compute_funding_annualized_pct(fr, interval_h),
                    "basis_pct": compute_basis_pct(mark, index),
                    "open_interest_usd": None,  # Binance bulk lacks OI; filled in Tier 2 or Bybit complement
                    "perp_volume_24h_usd": perp_vol,
                    "exchange_source": "binance",
                    "price_source": "binance_perp",
                    "derivatives_updated_at": now_iso,
                    "positioning_tier": "bulk_only",
                }
            if out:
                self._health["binance"].mark_ok(prem_r.status_code)
            return out
        except Exception as exc:
            self._health["binance"].mark_failure(None, str(exc))
            return {}

    async def _fetch_bulk_bybit(self, client: httpx.AsyncClient) -> Dict[str, Dict[str, Any]]:
        if self._health["bybit"].in_cooldown():
            return {}
        try:
            resp = await client.get(f"{BYBIT_API}/v5/market/tickers", params={"category": "linear"})
            if resp.status_code != 200:
                self._health["bybit"].mark_failure(resp.status_code, resp.text)
                return {}
            blist = ((resp.json() or {}).get("result") or {}).get("list") or []
            if not isinstance(blist, list) or not blist:
                self._health["bybit"].mark_failure(resp.status_code, "empty bybit linear tickers")
                return {}
            out: Dict[str, Dict[str, Any]] = {}
            now_iso = datetime.now(timezone.utc).isoformat()
            for item in blist:
                sym = str(item.get("symbol") or "").upper()
                if not is_valid_usdt_perp_symbol(sym) or is_equity_or_tradfi_perp(sym, item):
                    continue
                base = _base_from_usdt_symbol(sym)
                if not base or base in _STABLE_BASES:
                    continue
                mark = _safe_pos_float(item.get("markPrice"))
                index = _safe_pos_float(item.get("indexPrice"))
                last_px = _safe_pos_float(item.get("lastPrice")) or mark
                pcnt = _safe_float(item.get("price24hPcnt"))
                chg_24h = pcnt * 100.0 if pcnt is not None else None
                fr = _safe_float(item.get("fundingRate"))
                interval_h = _safe_pos_float(item.get("fundingIntervalHour")) or 8.0
                oi_usd = _safe_pos_float(item.get("openInterestValue"))
                if oi_usd is None:
                    oi_qty = _safe_pos_float(item.get("openInterest"))
                    if oi_qty is not None and mark is not None:
                        oi_usd = oi_qty * mark
                perp_vol = _safe_float(item.get("turnover24h"))
                out[sym] = {
                    "symbol": sym,
                    "mark_price": mark,
                    "index_price": index,
                    "last_price": last_px,
                    "price_change_24h_pct": chg_24h,
                    "funding_rate": fr,
                    "funding_interval_hours": interval_h,
                    "funding_annualized_pct": compute_funding_annualized_pct(fr, interval_h),
                    "basis_pct": compute_basis_pct(mark, index),
                    "open_interest_usd": oi_usd,
                    "perp_volume_24h_usd": perp_vol,
                    "exchange_source": "bybit",
                    "price_source": "bybit_perp",
                    "derivatives_updated_at": now_iso,
                    "positioning_tier": "bulk_only",
                }
            if out:
                self._health["bybit"].mark_ok(resp.status_code)
            return out
        except Exception as exc:
            self._health["bybit"].mark_failure(None, str(exc))
            return {}

    async def _fetch_bulk_okx(self, client: httpx.AsyncClient) -> Dict[str, Dict[str, Any]]:
        if self._health["okx"].in_cooldown():
            return {}
        try:
            tk_r, oi_r, mk_r = await asyncio.gather(
                client.get(f"{OKX_API}/api/v5/market/tickers", params={"instType": "SWAP"}),
                client.get(f"{OKX_API}/api/v5/public/open-interest", params={"instType": "SWAP"}),
                client.get(f"{OKX_API}/api/v5/public/mark-price", params={"instType": "SWAP"}),
                return_exceptions=True,
            )
            if not isinstance(tk_r, httpx.Response) or tk_r.status_code != 200:
                code = tk_r.status_code if isinstance(tk_r, httpx.Response) else None
                err = tk_r.text if isinstance(tk_r, httpx.Response) else str(tk_r)
                self._health["okx"].mark_failure(code, err)
                return {}
            tk_data = (tk_r.json() or {}).get("data") or []
            oi_map: Dict[str, float] = {}
            if isinstance(oi_r, httpx.Response) and oi_r.status_code == 200:
                for row in (oi_r.json() or {}).get("data") or []:
                    sym = _from_okx_inst_id(str(row.get("instId") or ""))
                    oi_usd = _safe_pos_float(row.get("oiUsd"))
                    if sym and oi_usd:
                        oi_map[sym] = oi_usd
            mk_map: Dict[str, float] = {}
            if isinstance(mk_r, httpx.Response) and mk_r.status_code == 200:
                for row in (mk_r.json() or {}).get("data") or []:
                    sym = _from_okx_inst_id(str(row.get("instId") or ""))
                    mp = _safe_pos_float(row.get("markPx"))
                    if sym and mp:
                        mk_map[sym] = mp
            idx_r = await client.get(f"{OKX_API}/api/v5/market/index-tickers", params={"quoteCcy": "USDT"})
            idx_map: Dict[str, float] = {}
            if idx_r.status_code == 200:
                for row in (idx_r.json() or {}).get("data") or []:
                    inst = str(row.get("instId") or "").upper()
                    if inst.endswith("-USDT"):
                        sym = f"{inst[:-5]}USDT"
                        if not is_valid_usdt_perp_symbol(sym):
                            continue
                        ip = _safe_pos_float(row.get("idxPx"))
                        if ip:
                            idx_map[sym] = ip

            out: Dict[str, Dict[str, Any]] = {}
            now_iso = datetime.now(timezone.utc).isoformat()
            for item in tk_data:
                sym = _from_okx_inst_id(str(item.get("instId") or ""))
                if not sym or is_equity_or_tradfi_perp(sym, item):
                    continue
                last_px = _safe_pos_float(item.get("last"))
                open_24h = _safe_pos_float(item.get("open24h"))
                mark = mk_map.get(sym) or last_px
                index = idx_map.get(sym)
                chg_24h = _pct_change(last_px, open_24h)
                perp_vol = _safe_float(item.get("volCcy24h"))
                if perp_vol is not None and last_px is not None:
                    perp_vol = perp_vol * last_px
                out[sym] = {
                    "symbol": sym,
                    "mark_price": mark,
                    "index_price": index,
                    "last_price": last_px,
                    "price_change_24h_pct": chg_24h,
                    "funding_rate": None,
                    "funding_interval_hours": 8.0,
                    "funding_annualized_pct": None,
                    "basis_pct": compute_basis_pct(mark, index),
                    "open_interest_usd": oi_map.get(sym),
                    "perp_volume_24h_usd": perp_vol,
                    "exchange_source": "okx",
                    "price_source": "okx_perp",
                    "derivatives_updated_at": now_iso,
                    "positioning_tier": "bulk_only",
                }
            if out:
                self._health["okx"].mark_ok(tk_r.status_code)
            return out
        except Exception as exc:
            self._health["okx"].mark_failure(None, str(exc))
            return {}

    async def fetch_tier1_bulk(self, force_refresh: bool = False) -> Tuple[Dict[str, Dict[str, Any]], str]:
        """Fetch Tier 1 bulk derivatives metrics across all liquid USDT perps (cached ~45s)."""
        now_mono = time.monotonic()
        if not force_refresh and self._bulk_cache[1] and now_mono < self._bulk_cache[0]:
            return self._bulk_cache[1], self._bulk_cache[2]

        async with self._bulk_lock:
            now_mono = time.monotonic()
            if not force_refresh and self._bulk_cache[1] and now_mono < self._bulk_cache[0]:
                return self._bulk_cache[1], self._bulk_cache[2]

            client = await self._get_client()
            spot_task = self._fetch_spot_volumes(client)
            mcap_task = self._fetch_market_caps(client)

            primary_rows = await self._fetch_bulk_binance(client)
            source = "binance"
            rows: Dict[str, Dict[str, Any]] = dict(primary_rows)

            # Complement or full fallback via Bybit v5 (single bulk call globally, no HTTP 451)
            bybit_rows: Dict[str, Dict[str, Any]] = {}
            if not rows:
                bybit_rows = await self._fetch_bulk_bybit(client)
                rows = dict(bybit_rows)
                source = "bybit"
            else:
                # Complement Binance bulk with Bybit OI values so all coins get bulk OI immediately
                bybit_rows = await self._fetch_bulk_bybit(client)
                if bybit_rows:
                    source = "hybrid"
                    for sym, row in rows.items():
                        b_row = bybit_rows.get(sym)
                        if b_row and row.get("open_interest_usd") is None and b_row.get("open_interest_usd") is not None:
                            row["open_interest_usd"] = b_row["open_interest_usd"]
                    for sym, b_row in bybit_rows.items():
                        if sym not in rows:
                            rows[sym] = dict(b_row)

            # Final fallback to OKX if both Binance and Bybit failed
            if not rows:
                rows = await self._fetch_bulk_okx(client)
                source = "okx"

            spot_vols, mcaps = await asyncio.gather(spot_task, mcap_task, return_exceptions=True)
            spot_map = spot_vols if isinstance(spot_vols, dict) else {}
            mcap_map = mcaps if isinstance(mcaps, dict) else {}

            now_epoch = time.time()
            for sym, row in rows.items():
                spot_v = spot_map.get(sym)
                perp_v = row.get("perp_volume_24h_usd")
                oi_usd = row.get("open_interest_usd")
                mc_usd = mcap_map.get(sym)
                row["spot_volume_24h_usd"] = spot_v
                row["spot_perp_vol_ratio"] = compute_spot_perp_vol_ratio(spot_v, perp_v)
                row["market_cap_usd"] = mc_usd
                row["oi_to_mcap_pct"] = compute_oi_to_mcap_pct(oi_usd, mc_usd)

                self._record_ring_snapshot(sym, now_epoch, oi_usd, row.get("mark_price"))
                self._record_meta_snapshot(
                    sym,
                    now_epoch,
                    row.get("funding_rate"),
                    row.get("basis_pct"),
                    perp_v,
                    spot_v,
                )
                vel = self._velocity_from_ring(sym, now_epoch, oi_usd, row.get("mark_price"))
                row["oi_accel_15m"] = vel["oi_accel_15m"]
                row["price_change_15m_pct"] = vel["price_change_15m_pct"]
                row["price_change_1h_pct"] = vel["price_change_1h_pct"]
                row["oi_change_1h_pct"] = vel["oi_change_1h_pct"]
                row["oi_change_4h_pct"] = vel["oi_change_4h_pct"]
                row["oi_change_24h_pct"] = vel["oi_change_24h_pct"]

                row.setdefault("global_ls_ratio", None)
                row.setdefault("top_accounts_ls_ratio", None)
                row.setdefault("top_positions_ls_ratio", None)
                row.setdefault("whale_retail_divergence", None)
                row.setdefault("taker_buy_sell_ratio", None)
                row.setdefault("taker_buy_sell_ratio_1h", None)
                row.setdefault("taker_buy_sell_ratio_4h", None)
                row["positioning_tier"] = "bulk_only"

            if rows:
                self._bulk_cache = (time.monotonic() + BULK_TTL_SEC, rows, source)
                return rows, source
            # Keep stale cache if upstream blipped
            return self._bulk_cache[1], self._bulk_cache[2]

    async def _fetch_tier2_binance(
        self, client: httpx.AsyncClient, symbol: str, skip_oi_hist: bool = False
    ) -> Dict[str, Any]:
        if self._health["binance"].in_geo_block() or self.is_tier2_backed_off(source="binance"):
            return {}
        data: Dict[str, Any] = {}
        try:
            async with self._binance_tier2_sem:
                if self._health["binance"].in_geo_block() or self.is_tier2_backed_off(source="binance"):
                    return {}
                async with self._binance_tier2_pace_lock:
                    now_p = time.monotonic()
                    wait_s = BINANCE_TIER2_STAGGER_SEC - (now_p - self._binance_tier2_last_ts)
                    if wait_s > 0:
                        await asyncio.sleep(wait_s)
                    self._binance_tier2_last_ts = time.monotonic()

                coros: List[Any] = [
                    client.get(
                        f"{BINANCE_FAPI}/futures/data/globalLongShortAccountRatio",
                        params={"symbol": symbol, "period": "1h", "limit": "1"},
                    ),
                    client.get(
                        f"{BINANCE_FAPI}/futures/data/topLongShortAccountRatio",
                        params={"symbol": symbol, "period": "1h", "limit": "1"},
                    ),
                    client.get(
                        f"{BINANCE_FAPI}/futures/data/topLongShortPositionRatio",
                        params={"symbol": symbol, "period": "1h", "limit": "1"},
                    ),
                    client.get(
                        f"{BINANCE_FAPI}/futures/data/takerlongshortRatio",
                        params={"symbol": symbol, "period": "1h", "limit": "1"},
                    ),
                    client.get(
                        f"{BINANCE_FAPI}/futures/data/takerlongshortRatio",
                        params={"symbol": symbol, "period": "4h", "limit": "1"},
                    ),
                ]
                if not skip_oi_hist:
                    coros.append(
                        client.get(
                            f"{BINANCE_FAPI}/futures/data/openInterestHist",
                            params={"symbol": symbol, "period": "1h", "limit": "25"},
                        )
                    )

                responses = await asyncio.gather(*coros, return_exceptions=True)

            g_r, ta_r, tp_r, tk1_r, tk4_r = responses[:5]
            oi_r = responses[5] if not skip_oi_hist else None

            for r in responses:
                if isinstance(r, httpx.Response) and r.status_code in (451, 403):
                    self._health["binance"].mark_failure(r.status_code, r.text)
                    return {}
                if isinstance(r, httpx.Response) and r.status_code == 429:
                    self._record_tier2_429("binance", r.text)
                    return {}

            if isinstance(g_r, httpx.Response) and g_r.status_code == 200 and isinstance(g_r.json(), list) and g_r.json():
                data["global_ls_ratio"] = _safe_pos_float(g_r.json()[-1].get("longShortRatio"))
            if isinstance(ta_r, httpx.Response) and ta_r.status_code == 200 and isinstance(ta_r.json(), list) and ta_r.json():
                data["top_accounts_ls_ratio"] = _safe_pos_float(ta_r.json()[-1].get("longShortRatio"))
            if isinstance(tp_r, httpx.Response) and tp_r.status_code == 200 and isinstance(tp_r.json(), list) and tp_r.json():
                data["top_positions_ls_ratio"] = _safe_pos_float(tp_r.json()[-1].get("longShortRatio"))
            if isinstance(tk1_r, httpx.Response) and tk1_r.status_code == 200 and isinstance(tk1_r.json(), list) and tk1_r.json():
                t1 = _safe_pos_float(tk1_r.json()[-1].get("buySellRatio"))
                data["taker_buy_sell_ratio_1h"] = t1
                data["taker_buy_sell_ratio"] = t1
            if isinstance(tk4_r, httpx.Response) and tk4_r.status_code == 200 and isinstance(tk4_r.json(), list) and tk4_r.json():
                data["taker_buy_sell_ratio_4h"] = _safe_pos_float(tk4_r.json()[-1].get("buySellRatio"))

            if isinstance(oi_r, httpx.Response) and oi_r.status_code == 200 and isinstance(oi_r.json(), list):
                oi_rows = oi_r.json()
                pts = [
                    _safe_pos_float(row.get("sumOpenInterestValue")) or _safe_pos_float(row.get("sumOpenInterest"))
                    for row in oi_rows
                ]
                pts_clean = [p for p in pts if p is not None]
                if len(pts_clean) >= 2:
                    now_oi = pts_clean[-1]
                    if _safe_pos_float(oi_rows[-1].get("sumOpenInterestValue")):
                        data["open_interest_usd"] = now_oi
                    data["oi_change_1h_pct"] = _pct_change(now_oi, pts_clean[-2])
                if len(pts_clean) >= 5:
                    data["oi_change_4h_pct"] = _pct_change(pts_clean[-1], pts_clean[-5])
                if len(pts_clean) >= 24:
                    data["oi_change_24h_pct"] = _pct_change(pts_clean[-1], pts_clean[0])

            if any(v is not None for v in data.values()):
                data["exchange_source"] = "binance"
                self._record_tier2_ok("binance")
        except Exception as exc:
            logger.debug("Binance Tier2 failed for %s: %s", symbol, exc)
        return data

    async def _fetch_tier2_bybit(
        self, client: httpx.AsyncClient, symbol: str, skip_oi_hist: bool = False
    ) -> Dict[str, Any]:
        if self._health["bybit"].in_geo_block() or self.is_tier2_backed_off(source="bybit"):
            return {}
        data: Dict[str, Any] = {}
        try:
            coros: List[Any] = [
                client.get(
                    f"{BYBIT_API}/v5/market/account-ratio",
                    params={"category": "linear", "symbol": symbol, "period": "1h", "limit": "2"},
                )
            ]
            if not skip_oi_hist:
                coros.append(
                    client.get(
                        f"{BYBIT_API}/v5/market/open-interest",
                        params={"category": "linear", "symbol": symbol, "intervalTime": "1h", "limit": "25"},
                    )
                )
            responses = await asyncio.gather(*coros, return_exceptions=True)
            ls_r = responses[0]
            oi_r = responses[1] if not skip_oi_hist else None

            for r in responses:
                if isinstance(r, httpx.Response) and r.status_code == 429:
                    self._record_tier2_429("bybit", r.text)
                    return {}

            if isinstance(ls_r, httpx.Response) and ls_r.status_code == 200:
                ls_payload = ls_r.json() or {}
                if ls_payload.get("retCode", 0) == 0:
                    rows = (ls_payload.get("result") or {}).get("list") or []
                    if isinstance(rows, list) and rows:
                        # Sort safely descending by timestamp so index 0 is always newest
                        rows_sorted = sorted(
                            (r for r in rows if isinstance(r, dict)),
                            key=lambda r: _safe_float(r.get("timestamp")) or 0.0,
                            reverse=True,
                        )
                        if rows_sorted:
                            buy_r = _safe_pos_float(rows_sorted[0].get("buyRatio"))
                            sell_r = _safe_pos_float(rows_sorted[0].get("sellRatio"))
                            if buy_r is not None and sell_r is not None and sell_r > 0:
                                data["global_ls_ratio"] = buy_r / sell_r
            if isinstance(oi_r, httpx.Response) and oi_r.status_code == 200:
                oi_payload = oi_r.json() or {}
                if oi_payload.get("retCode", 0) == 0:
                    rows = (oi_payload.get("result") or {}).get("list") or []
                    if isinstance(rows, list) and rows:
                        # Sort safely descending by timestamp (immune to ascending vs descending ordering)
                        ts_oi: List[Tuple[float, float]] = []
                        for r in rows:
                            if not isinstance(r, dict):
                                continue
                            oi_val = _safe_pos_float(r.get("openInterest"))
                            if oi_val is None:
                                continue
                            ts_val = _safe_float(r.get("timestamp")) or 0.0
                            ts_oi.append((ts_val, oi_val))
                        ts_oi.sort(key=lambda pair: pair[0], reverse=True)
                        pts_clean = [oi for _, oi in ts_oi]
                        if len(pts_clean) >= 2:
                            data["oi_change_1h_pct"] = _pct_change(pts_clean[0], pts_clean[1])
                        if len(pts_clean) >= 5:
                            data["oi_change_4h_pct"] = _pct_change(pts_clean[0], pts_clean[4])
                        if len(pts_clean) >= 24:
                            data["oi_change_24h_pct"] = _pct_change(pts_clean[0], pts_clean[-1])
            if any(v is not None for v in data.values()):
                data["exchange_source"] = "bybit"
                self._record_tier2_ok("bybit")
        except Exception as exc:
            logger.debug("Bybit Tier2 failed for %s: %s", symbol, exc)
        return data

    async def _fetch_tier2_okx(self, client: httpx.AsyncClient, symbol: str) -> Dict[str, Any]:
        if self._health["okx"].in_geo_block() or self.is_tier2_backed_off(source="okx"):
            return {}
        base = _base_from_usdt_symbol(symbol)
        inst_id = _to_okx_inst_id(symbol)
        data: Dict[str, Any] = {}
        try:
            ls_r, top_acc_r, top_pos_r, tk_contract_r, fr_r = await asyncio.gather(
                client.get(
                    f"{OKX_API}/api/v5/rubik/stat/contracts/long-short-account-ratio",
                    params={"ccy": base, "period": "1H"},
                ),
                client.get(
                    f"{OKX_API}/api/v5/rubik/stat/contracts/long-short-account-ratio-contract-top-trader",
                    params={"instId": inst_id, "period": "1H"},
                ),
                client.get(
                    f"{OKX_API}/api/v5/rubik/stat/contracts/long-short-position-ratio-contract-top-trader",
                    params={"instId": inst_id, "period": "1H"},
                ),
                client.get(
                    f"{OKX_API}/api/v5/rubik/stat/taker-volume-contract",
                    params={"instId": inst_id, "period": "1H"},
                ),
                client.get(
                    f"{OKX_API}/api/v5/public/funding-rate",
                    params={"instId": inst_id},
                ),
                return_exceptions=True,
            )
            for r in (ls_r, top_acc_r, top_pos_r, tk_contract_r, fr_r):
                if isinstance(r, httpx.Response) and r.status_code == 429:
                    self._record_tier2_429("okx", r.text)
                    return {}

            def _latest_okx_row(resp: Any) -> Optional[List[Any]]:
                if not isinstance(resp, httpx.Response) or resp.status_code != 200:
                    return None
                payload = resp.json() or {}
                if str(payload.get("code", "0")) != "0":
                    return None
                rows = payload.get("data") or []
                if not isinstance(rows, list) or not rows:
                    return None
                valid = [row for row in rows if isinstance(row, list) and len(row) >= 2]
                if not valid:
                    return None
                valid.sort(key=lambda row: _safe_float(row[0]) or 0.0, reverse=True)
                return valid[0]

            ls_row = _latest_okx_row(ls_r)
            if ls_row is not None:
                data["global_ls_ratio"] = _safe_pos_float(ls_row[1])
            top_acc_row = _latest_okx_row(top_acc_r)
            if top_acc_row is not None:
                data["top_accounts_ls_ratio"] = _safe_pos_float(top_acc_row[1])
            top_pos_row = _latest_okx_row(top_pos_r)
            if top_pos_row is not None:
                data["top_positions_ls_ratio"] = _safe_pos_float(top_pos_row[1])

            tk_row = _latest_okx_row(tk_contract_r)
            if tk_row is not None and len(tk_row) >= 3:
                sell_v = _safe_pos_float(tk_row[1])
                buy_v = _safe_pos_float(tk_row[2])
                if buy_v is not None and sell_v is not None and sell_v > 0:
                    ratio = buy_v / sell_v
                    data["taker_buy_sell_ratio_1h"] = ratio
                    data["taker_buy_sell_ratio"] = ratio

            # Fallback to currency-level OKX taker-volume if contract endpoint had no data
            if data.get("taker_buy_sell_ratio") is None and not self.is_tier2_backed_off(source="okx"):
                tk_fallback_r = await client.get(
                    f"{OKX_API}/api/v5/rubik/stat/taker-volume",
                    params={"ccy": base, "instType": "CONTRACTS", "period": "1H"},
                )
                if tk_fallback_r.status_code == 429:
                    self._record_tier2_429("okx", tk_fallback_r.text)
                    return {}
                tk_fb_row = _latest_okx_row(tk_fallback_r)
                if tk_fb_row is not None and len(tk_fb_row) >= 3:
                    sell_v = _safe_pos_float(tk_fb_row[1])
                    buy_v = _safe_pos_float(tk_fb_row[2])
                    if buy_v is not None and sell_v is not None and sell_v > 0:
                        ratio = buy_v / sell_v
                        data["taker_buy_sell_ratio_1h"] = ratio
                        data["taker_buy_sell_ratio"] = ratio

            if isinstance(fr_r, httpx.Response) and fr_r.status_code == 200:
                rows = (fr_r.json() or {}).get("data") or []
                if rows:
                    fr = _safe_float(rows[0].get("fundingRate"))
                    ft = _safe_float(rows[0].get("fundingTime"))
                    nft = _safe_float(rows[0].get("nextFundingTime"))
                    interval_h = 8.0
                    if ft is not None and nft is not None and nft > ft:
                        est_h = (nft - ft) / 3600000.0
                        if 0.5 <= est_h <= 24.0:
                            interval_h = est_h
                    if fr is not None:
                        data["funding_rate"] = fr
                        data["funding_interval_hours"] = interval_h
                        data["funding_annualized_pct"] = compute_funding_annualized_pct(fr, interval_h)
            if any(v is not None for v in data.values()):
                data["exchange_source"] = "okx"
                self._record_tier2_ok("okx")
        except Exception as exc:
            logger.debug("OKX Tier2 failed for %s: %s", symbol, exc)
        return data

    async def enrich_symbol_tier2(
        self,
        symbol: str,
        base_row: Optional[Dict[str, Any]] = None,
        force_refresh: bool = False,
        skip_oi_hist: bool = False,
        ttl_sec: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Fetch deep Tier-2 positioning for a single symbol with TTL cache & 429 backoff safety."""
        sym = (symbol or "").strip().upper()
        now_mono = time.monotonic()
        cached = self._tier2_cache.get(sym)
        if not force_refresh and cached is not None and now_mono < cached[0]:
            merged = dict(base_row or {})
            merged.update({k: v for k, v in cached[1].items() if v is not None or k not in merged})
            merged["positioning_tier"] = cached[1].get("positioning_tier", merged.get("positioning_tier", "bulk_only"))
            return merged

        if self.is_tier2_backed_off(now_mono):
            return dict(base_row or {"symbol": sym, "positioning_tier": "bulk_only"})

        effective_ttl = TIER2_TTL_SEC if ttl_sec is None else max(30.0, float(ttl_sec))
        async with self._sem:
            if self.is_tier2_backed_off():
                return dict(base_row or {"symbol": sym, "positioning_tier": "bulk_only"})
            client = await self._get_client()
            t2: Dict[str, Any] = {}
            sources_used: List[str] = []
            if base_row and base_row.get("exchange_source"):
                sources_used.append(str(base_row["exchange_source"]))

            bin_data = await self._fetch_tier2_binance(client, sym, skip_oi_hist=skip_oi_hist)
            if bin_data:
                sources_used.append("binance")
                t2.update(bin_data)

            # Stop early ONLY if all Tier-2 exchanges are backed off (a Binance-only 429 falls through to Bybit & OKX!)
            if self.is_tier2_backed_off():
                return dict(base_row or {"symbol": sym, "positioning_tier": "bulk_only"})

            # Fallback/complement via Bybit if missing global L/S or (when not skipping) OI velocity
            need_bybit = t2.get("global_ls_ratio") is None or (
                not skip_oi_hist
                and (
                    t2.get("oi_change_1h_pct") is None
                    or t2.get("oi_change_4h_pct") is None
                    or t2.get("oi_change_24h_pct") is None
                )
            )
            if need_bybit:
                byb_data = await self._fetch_tier2_bybit(client, sym, skip_oi_hist=skip_oi_hist)
                if byb_data:
                    sources_used.append("bybit")
                    for k, v in byb_data.items():
                        if k == "exchange_source":
                            continue
                        if t2.get(k) is None and v is not None:
                            t2[k] = v

            if self.is_tier2_backed_off():
                return dict(base_row or {"symbol": sym, "positioning_tier": "bulk_only"})

            # Fallback/complement via OKX for global L/S, top accounts, top positions, taker B/S, funding
            need_okx = (
                t2.get("global_ls_ratio") is None
                or t2.get("top_accounts_ls_ratio") is None
                or t2.get("top_positions_ls_ratio") is None
                or t2.get("taker_buy_sell_ratio") is None
                or (base_row is not None and base_row.get("funding_rate") is None)
            )
            if need_okx:
                okx_data = await self._fetch_tier2_okx(client, sym)
                if okx_data:
                    sources_used.append("okx")
                    for k, v in okx_data.items():
                        if k == "exchange_source":
                            continue
                        if t2.get(k) is None and v is not None:
                            t2[k] = v

            if self.is_tier2_backed_off():
                return dict(base_row or {"symbol": sym, "positioning_tier": "bulk_only"})

            merged = dict(base_row or {"symbol": sym})
            for k, v in t2.items():
                if k == "exchange_source":
                    continue
                if v is not None:
                    merged[k] = v

            merged.setdefault("global_ls_ratio", None)
            merged.setdefault("top_accounts_ls_ratio", None)
            merged.setdefault("top_positions_ls_ratio", None)
            merged.setdefault("taker_buy_sell_ratio", None)
            merged.setdefault("oi_change_1h_pct", None)
            merged.setdefault("oi_change_4h_pct", None)
            merged.setdefault("oi_change_24h_pct", None)

            # Always compute whale-retail divergence strictly from positive ratios (never fabricated)
            div = compute_whale_retail_divergence(
                merged.get("top_positions_ls_ratio"),
                merged.get("global_ls_ratio"),
            )
            merged["whale_retail_divergence"] = div

            # Refresh oi_to_mcap_pct if Tier-2 updated open_interest_usd
            if merged.get("open_interest_usd") is not None and merged.get("market_cap_usd"):
                merged["oi_to_mcap_pct"] = compute_oi_to_mcap_pct(
                    merged["open_interest_usd"], merged["market_cap_usd"]
                )

            uniq_sources = sorted(set(s for s in sources_used if s and s != "none"))
            if len(uniq_sources) > 1:
                merged["exchange_source"] = "hybrid"
            elif uniq_sources:
                merged["exchange_source"] = uniq_sources[0]
            else:
                merged["exchange_source"] = merged.get("exchange_source") or "none"

            merged["positioning_tier"] = self.classify_positioning_tier(merged)
            merged["derivatives_updated_at"] = datetime.now(timezone.utc).isoformat()
            fetched_mono = time.monotonic()
            self._tier2_fetched_at[sym] = fetched_mono

            # Cache Tier-2 payload (bounded) — including partial_ls / bulk_only attempt timestamp
            # so Priority A never re-fetches Bybit-only or unavailable symbols in a tight loop.
            if sym not in self._tier2_cache and len(self._tier2_cache) >= MAX_TIER2_CACHE:
                oldest_key = min(self._tier2_cache, key=lambda k: self._tier2_cache[k][0])
                self._tier2_cache.pop(oldest_key, None)
            cache_fields = {
                k: merged.get(k)
                for k in (
                    "global_ls_ratio",
                    "top_accounts_ls_ratio",
                    "top_positions_ls_ratio",
                    "whale_retail_divergence",
                    "oi_change_1h_pct",
                    "oi_change_4h_pct",
                    "oi_change_24h_pct",
                    "taker_buy_sell_ratio",
                    "taker_buy_sell_ratio_1h",
                    "taker_buy_sell_ratio_4h",
                    "exchange_source",
                    "positioning_tier",
                    "derivatives_updated_at",
                )
            }
            cache_fields["tier2_fetched_at"] = fetched_mono
            self._tier2_cache[sym] = (fetched_mono + effective_ttl, cache_fields)
            return merged

    async def enrich_batch_tier2(
        self,
        symbols: List[str],
        bulk_map: Dict[str, Dict[str, Any]],
        max_symbols: int = 80,
        concurrency: int = 4,
        skip_oi_hist: bool = False,
        ttl_sec: Optional[float] = None,
    ) -> Dict[str, Dict[str, Any]]:
        if self.is_tier2_backed_off():
            return dict(bulk_map)
        targets = [s.upper() for s in symbols[:max_symbols] if s]
        batch_sem = asyncio.Semaphore(max(1, min(concurrency, 6)))
        pacing_delay = 0.06 if len(targets) > 1 else 0.0

        async def _one(sym: str) -> Dict[str, Any]:
            if self.is_tier2_backed_off():
                return bulk_map.get(sym) or {"symbol": sym}
            skip_oi = skip_oi_hist and self.has_recent_oi_history(sym, bulk_map.get(sym))
            await yield_to_interactive_chart(max_wait_sec=3.0)
            async with batch_sem:
                if pacing_delay > 0.0:
                    await asyncio.sleep(pacing_delay)
                return await self.enrich_symbol_tier2(
                    sym,
                    bulk_map.get(sym),
                    skip_oi_hist=skip_oi,
                    ttl_sec=ttl_sec,
                )

        results = await asyncio.gather(*(_one(s) for s in targets), return_exceptions=True)
        out = dict(bulk_map)
        for sym, res in zip(targets, results):
            if isinstance(res, dict):
                out[sym] = res
        return out

    async def _fetch_klines_from_provider(
        self, client: httpx.AsyncClient, provider: str, sym: str, interval: str, limit: int
    ) -> List[Dict[str, float]]:
        now_mono = time.monotonic()
        if now_mono < self._kline_cooldown.get(provider, 0.0):
            return []
        try:
            if provider == "binance_vision":
                r = await client.get(
                    f"{BINANCE_SPOT_VISION}/api/v3/klines",
                    params={"symbol": sym, "interval": interval, "limit": str(min(1000, limit))},
                )
                if r.status_code == 429:
                    self._kline_cooldown[provider] = now_mono + RATE_LIMIT_COOLDOWN_SEC
                    return []
                if r.status_code == 200 and isinstance(r.json(), list):
                    bars: List[Dict[str, float]] = []
                    for row in r.json():
                        if not isinstance(row, list) or len(row) < 6:
                            continue
                        bars.append(
                            {
                                "timestamp": float(row[0]),
                                "open": float(row[1]),
                                "high": float(row[2]),
                                "low": float(row[3]),
                                "close": float(row[4]),
                                "volume": float(row[5]),
                            }
                        )
                    return bars
            elif provider == "bybit":
                bybit_map = {"15m": "15", "1h": "60", "4h": "240", "1d": "D"}
                b_int = bybit_map.get(interval, "60")
                r = await client.get(
                    f"{BYBIT_API}/v5/market/kline",
                    params={"category": "linear", "symbol": sym, "interval": b_int, "limit": str(min(1000, limit))},
                )
                if r.status_code == 429:
                    self._kline_cooldown[provider] = now_mono + RATE_LIMIT_COOLDOWN_SEC
                    return []
                if r.status_code == 200:
                    rows = ((r.json() or {}).get("result") or {}).get("list") or []
                    bars = []
                    for row in reversed(rows):
                        if not isinstance(row, list) or len(row) < 6:
                            continue
                        bars.append(
                            {
                                "timestamp": float(row[0]),
                                "open": float(row[1]),
                                "high": float(row[2]),
                                "low": float(row[3]),
                                "close": float(row[4]),
                                "volume": float(row[5]),
                            }
                        )
                    return bars
            elif provider == "okx":
                okx_map = {"15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D"}
                o_int = okx_map.get(interval, "1H")
                r = await client.get(
                    f"{OKX_API}/api/v5/market/candles",
                    params={"instId": _to_okx_inst_id(sym), "bar": o_int, "limit": str(min(300, limit))},
                )
                if r.status_code == 429:
                    self._kline_cooldown[provider] = now_mono + RATE_LIMIT_COOLDOWN_SEC
                    return []
                if r.status_code == 200:
                    rows = (r.json() or {}).get("data") or []
                    bars = []
                    for row in reversed(rows):
                        if not isinstance(row, list) or len(row) < 6:
                            continue
                        bars.append(
                            {
                                "timestamp": float(row[0]),
                                "open": float(row[1]),
                                "high": float(row[2]),
                                "low": float(row[3]),
                                "close": float(row[4]),
                                "volume": float(row[5]),
                            }
                        )
                    return bars
        except Exception:
            pass
        return []

    async def fetch_historical_klines(
        self, symbol: str, interval: str = "1h", limit: int = 500, rotate: bool = False
    ) -> List[Dict[str, float]]:
        """Keyless historical klines rotating cleanly across Bybit v5, Binance Vision & OKX."""
        sym = symbol.upper()
        client = await self._get_client()
        providers = ("bybit", "binance_vision", "okx")
        if rotate:
            start = self._kline_provider_idx % len(providers)
            self._kline_provider_idx = (self._kline_provider_idx + 1) % len(providers)
            order = providers[start:] + providers[:start]
        else:
            order = ("binance_vision", "bybit", "okx")

        for provider in order:
            await yield_to_interactive_chart(max_wait_sec=3.0)
            bars = await self._fetch_klines_from_provider(client, provider, sym, interval, limit)
            if bars:
                return bars
        return []

    async def fetch_historical_funding(self, symbol: str, limit: int = 200) -> Dict[int, float]:
        """Map hour-bucket epoch seconds -> hourly funding rate (Binance primary, Bybit fallback)."""
        sym = symbol.upper()
        client = await self._get_client()
        out: Dict[int, float] = {}
        if not self._health["binance"].in_cooldown():
            try:
                r = await client.get(
                    f"{BINANCE_FAPI}/fapi/v1/fundingRate",
                    params={"symbol": sym, "limit": str(min(1000, limit))},
                )
                if r.status_code in (451, 403):
                    self._health["binance"].mark_failure(r.status_code, r.text)
                elif r.status_code == 200 and isinstance(r.json(), list):
                    for row in r.json():
                        ts_ms = _safe_float(row.get("fundingTime"))
                        fr = _safe_float(row.get("fundingRate"))
                        if ts_ms is not None and fr is not None:
                            out[int(ts_ms // 3600000) * 3600] = fr / 8.0
                    if out:
                        return out
            except Exception:
                pass
        if not self._health["bybit"].in_cooldown():
            try:
                r = await client.get(
                    f"{BYBIT_API}/v5/market/funding/history",
                    params={"category": "linear", "symbol": sym, "limit": str(min(200, limit))},
                )
                if r.status_code == 200:
                    rows = ((r.json() or {}).get("result") or {}).get("list") or []
                    for row in rows:
                        ts_ms = _safe_float(row.get("fundingRateTimestamp"))
                        fr = _safe_float(row.get("fundingRate"))
                        if ts_ms is not None and fr is not None:
                            out[int(ts_ms // 3600000) * 3600] = fr / 8.0
            except Exception:
                pass
        return out


_default_collector: Optional[DerivativesCollector] = None


def get_derivatives_collector() -> DerivativesCollector:
    global _default_collector
    if _default_collector is None:
        _default_collector = DerivativesCollector()
    return _default_collector
