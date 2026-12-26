"""$0 anti-spam Telegram Bot API signal dispatcher with decoupled ATR/structure lifecycle.

Hard guarantees:
- Zero paid dependencies: uses direct Telegram Bot API via httpx.AsyncClient.
- Graceful no-op when TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID are unset or disabled.
- Zero scan-latency impact: non-blocking background asyncio worker with 8s timeout.
- Completely skipped under PYTEST_CURRENT_TEST unless explicitly opted in via mocked transport.
- Zero secrets leaked in logs, status responses, or error messages.
- Zero fabricated metrics: None / non-finite fields are cleanly omitted.
- Decoupled position lifecycle: never fires exits on raw screener flickers or missing coins.
- Reply-to-original-entry threading: stores result.message_id per chat_id on entry/flip.
"""

from __future__ import annotations

import asyncio
import html
import logging
import math
import os
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Mapping, Optional, Sequence, Tuple
from urllib.parse import quote

import httpx

logger = logging.getLogger("mersadx.screener.telegram")

_DEFAULT_PUBLIC_URL = "https://mersadx.com"
_TELEGRAM_API_BASE = "https://api.telegram.org"
_MAX_COOLDOWN_ENTRIES = 2000
_MAX_SENT_HISTORY = 50
_TRACKED_TTL_SEC = 7 * 86400.0
_MAX_QUEUE_SIZE = 50
_DEFAULT_MAX_PER_SCAN = 5
_DEFAULT_MIN_INTERVAL_SEC = 1.5
_DEFAULT_TIMEOUT_SEC = 8.0
_MAX_RETRY_AFTER_SEC = 30.0
_DEFAULT_MIN_LCB = 0.02
_DEFAULT_MIN_STUDIED_RATIO = 0.80
_DEFAULT_MIN_HOLD_CANDLES = 2.0
_DEFAULT_MAX_STALE_CANDLES = 12.0
_DEFAULT_MAX_OPEN_POSITIONS = 5
_DEFAULT_MAX_ABS_FUNDING_PCT = 0.50
_DEFAULT_MAX_ABS_BASIS_PCT = 2.0
_DEFAULT_EXIT_CONFIRM_SCANS = 3
_DEFAULT_FRICTION_PCT = 0.30
_DEFAULT_MAX_CHASE_ATR = 1.5
_DEFAULT_MIN_FRICTION_MULT = 5.0
_DEFAULT_MIN_MFE_MAE_RATIO = 1.50
_DEFAULT_FREE_ROLL_ATR = 1.5
_DEFAULT_FREE_ROLL_FRICTION_MULT = 3.0
_DEFAULT_RUNNER_MIN_ATR = 2.2
_DEFAULT_RUNNER_EXH_SCORE = 0.45
_DEFAULT_CLIMAX_EXH_SCORE = 0.65
_DEFAULT_TRAIL_BASE_MULT = 1.80
_DEFAULT_TRAIL_EXH_SLOPE = 1.25
_DEFAULT_TRAIL_MIN_MULT = 0.55
_DEFAULT_ROTATE_MAX_RANK = 3
_DEFAULT_ROTATE_MIN_INCOMING_LCB = 0.08
_DEFAULT_ROTATE_MAX_SLOT_EV = 0.05
_DEFAULT_ROTATE_MIN_LCB_DELTA = 0.18
_DEFAULT_CROWDED_FUNDING_PCT = 0.15

_TIMEFRAME_SECONDS: Dict[str, float] = {
    "1m": 60.0,
    "5m": 300.0,
    "15m": 900.0,
    "30m": 1800.0,
    "1h": 3600.0,
    "2h": 7200.0,
    "4h": 14400.0,
    "6h": 21600.0,
    "12h": 43200.0,
    "1d": 86400.0,
}

_ARCHETYPE_LABELS: Dict[str, Tuple[str, str]] = {
    "dip_accumulation": ("Dip → Pump", "تجميع عند الهبوط"),
    "rip_distribution": ("Rip → Dump", "تصريف عند الصعود"),
    "squeeze_ignition": ("Squeeze", "انفجار ضغط"),
    "trend_continuation": ("Trend", "استمرار اتجاه"),
    "extended_late": ("Extended", "ممتد متأخر"),
}

_TIMING_LABELS: Dict[str, Tuple[str, str]] = {
    "igniting": ("⚡ Igniting Now", "⚡ شرارة فورية"),
    "coiling": ("⏳ Coiling", "⏳ قيد التشكّل"),
    "extended": ("⚠️ Extended", "⚠️ ممتد"),
}

_CONFLUENCE_LABELS: Dict[str, Tuple[str, str]] = {
    "full_confluence": ("Full Confluence", "توافق كامل"),
    "fuel_aligned": ("Fuel Aligned", "توافق الوقود"),
    "tech_only": ("Tech Only", "فني فقط"),
}

_REGIME_LABELS: Dict[str, Tuple[str, str]] = {
    "coil": ("Coil", "ضغط تقلب"),
    "trend": ("Trend", "اتجاه"),
    "chop": ("Chop", "تذبذب"),
    "squeeze_stress": ("Squeeze", "ضغط تصفية"),
}

_EXIT_REASON_LABELS: Dict[str, Tuple[str, str]] = {
    "flipped": ("🔄 Reversed (Flipped)", "انعكاس الإشارة"),
    "invalidated": ("⛔ STRUCTURAL STOP", "كسر الوقف الهيكلي"),
    "breakeven_shield": ("🛡️ BREAKEVEN SHIELD", "إغلاق عند التعادل"),
    "top_exhaustion": ("🎯 TOP EXHAUSTION", "جني أرباح عند القمة"),
    "bottom_exhaustion": ("🎯 BOTTOM EXHAUSTION", "جني أرباح عند القاع"),
    "thesis_decay": ("⏳ Thesis Expired", "انتهاء زخم الإشارة"),
    "rotated": ("♻️ SLOT ROTATED", "تبديل لفرصة أقوى"),
    "exited": ("Signal Exited", "انتهاء الإشارة"),
}

_NEW_TRANSITIONS = frozenset({"new", "entered"})
_FLIP_TRANSITIONS = frozenset({"flip", "flipped"})
_EXIT_TRANSITIONS = frozenset({"exit", "exited"})
_BUILDING_TRANSITIONS = frozenset({"building"})

_DROP_REASON_KEYS: Tuple[str, ...] = (
    "cold_boot",
    "timeframe",
    "transition",
    "direction",
    "chop",
    "extended",
    "chasing",
    "low_move_potential",
    "low_rr_skew",
    "no_flow_confirm",
    "crowded_trap",
    "rank",
    "confluence",
    "low_lcb",
    "extreme_funding",
    "already_open",
    "max_open",
    "warming",
    "not_actionable",
    "cooldown",
    "no_loop",
    "disabled",
)

_CONFLUENCE_RANK: Dict[str, int] = {
    "tech": 0,
    "tech_only": 0,
    "fuel": 1,
    "fuel_aligned": 1,
    "full": 2,
    "full_confluence": 2,
}

_VALID_MIN_CONFLUENCE: Dict[str, str] = {
    "tech": "tech",
    "tech_only": "tech",
    "fuel": "fuel",
    "fuel_aligned": "fuel",
    "full": "full",
    "full_confluence": "full",
}


def _candle_seconds(timeframe: str) -> float:
    return _TIMEFRAME_SECONDS.get((timeframe or "1h").strip().lower(), 3600.0)


def confluence_tier_rank(raw: Any) -> int:
    key = str(raw or "").strip().lower()
    return _CONFLUENCE_RANK.get(key, 0)


def _parse_min_confluence(raw: Optional[str], default: str = "fuel") -> str:
    if raw is None or not raw.strip():
        return default
    return _VALID_MIN_CONFLUENCE.get(raw.strip().lower(), default)


def normalize_transition(raw: Any) -> str:
    val = str(raw or "steady").strip().lower()
    if val in _NEW_TRANSITIONS:
        return "entered"
    if val in _FLIP_TRANSITIONS:
        return "flipped"
    if val in _EXIT_TRANSITIONS:
        return "exited"
    if val in _BUILDING_TRANSITIONS:
        return "building"
    return val or "steady"


def _finite(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


def _finite_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = int(val)
    except (TypeError, ValueError):
        return None
    return num


def _parse_bool(raw: Optional[str], default: bool) -> bool:
    if raw is None:
        return default
    val = raw.strip().lower()
    if not val:
        return default
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return default


def _parse_int(raw: Optional[str], default: int, minimum: int = 0) -> int:
    if raw is None or not raw.strip():
        return default
    try:
        return max(minimum, int(raw.strip()))
    except (TypeError, ValueError):
        return default


def _parse_optional_int(raw: Optional[str], minimum: int = 0) -> Optional[int]:
    if raw is None or not raw.strip():
        return None
    try:
        return max(minimum, int(raw.strip()))
    except (TypeError, ValueError):
        return None


def _parse_float(raw: Optional[str], default: float, minimum: Optional[float] = None, maximum: Optional[float] = None) -> float:
    if raw is None or not raw.strip():
        return default
    try:
        val = float(raw.strip())
    except (TypeError, ValueError):
        return default
    if not math.isfinite(val):
        return default
    if minimum is not None:
        val = max(minimum, val)
    if maximum is not None:
        val = min(maximum, val)
    return val


def _parse_optional_float(raw: Optional[str], minimum: Optional[float] = None) -> Optional[float]:
    if raw is None or not raw.strip():
        return None
    try:
        val = float(raw.strip())
    except (TypeError, ValueError):
        return None
    if not math.isfinite(val):
        return None
    if minimum is not None:
        val = max(minimum, val)
    return val


def _parse_csv(raw: Optional[str], default: Sequence[str], *, lower: bool = False) -> Tuple[str, ...]:
    if raw is None or not raw.strip():
        return tuple(default)
    items = []
    seen = set()
    for part in raw.split(","):
        s = part.strip()
        if lower:
            s = s.lower()
        if not s or s in seen:
            continue
        seen.add(s)
        items.append(s)
    return tuple(items) if items else tuple(default)


def _clamp(value: float, lo: float, hi: float) -> float:
    return lo if value < lo else hi if value > hi else value


def _dir_sign(direction: str) -> float:
    return -1.0 if str(direction or "").strip().lower() == "short" else 1.0


def _directional_excursions(fields: Mapping[str, Any], direction: str) -> Tuple[Optional[float], Optional[float]]:
    """Convert market-up/down KNN excursions to trade-relative (favorable_mfe_atr, adverse_mae_atr).

    In ``screener_intelligence.py``, ``expected_mfe_atr`` is upward excursion (>= 0)
    and ``expected_mae_atr`` is downward excursion (<= 0).
    - Long: favorable = max(0, mfe_raw), adverse = abs(mae_raw)
    - Short: favorable = max(0, -mae_raw), adverse = max(0, mfe_raw)
    """
    mfe_raw = _finite(fields.get("mfe_atr"))
    mae_raw = _finite(fields.get("mae_atr"))
    if _dir_sign(direction) > 0.0:
        fav = max(0.0, mfe_raw) if mfe_raw is not None else None
        adv = abs(mae_raw) if mae_raw is not None else None
    else:
        fav = max(0.0, -mae_raw) if mae_raw is not None else None
        adv = max(0.0, mfe_raw) if mfe_raw is not None else None
    return fav, adv


def _extract_coin_fields(coin: Mapping[str, Any]) -> Dict[str, Any]:
    """Normalize key paths across signal_state, setup_ranking, quant, derivatives, raw_features, and top-level."""
    sig = coin.get("signal_state") if isinstance(coin.get("signal_state"), Mapping) else {}
    sr = coin.get("setup_ranking") if isinstance(coin.get("setup_ranking"), Mapping) else {}
    q = coin.get("quant") if isinstance(coin.get("quant"), Mapping) else {}
    deriv = coin.get("derivatives") if isinstance(coin.get("derivatives"), Mapping) else {}
    raw_feat = coin.get("raw_features") if isinstance(coin.get("raw_features"), Mapping) else {}
    z_vec = coin.get("z_vector") if isinstance(coin.get("z_vector"), Mapping) else {}
    reg_probs = coin.get("regime_probs") if isinstance(coin.get("regime_probs"), Mapping) else {}

    raw_transition = sig.get("transition") if sig.get("transition") is not None else coin.get("transition")
    transition = normalize_transition(raw_transition)

    raw_actionable = sig.get("is_actionable") if "is_actionable" in sig else coin.get("is_actionable")
    is_actionable = bool(raw_actionable)

    dom_regime = str(
        sig.get("dominant_regime") or sr.get("dominant_regime") or coin.get("dominant_regime") or ""
    ).strip().lower()
    dom_regime_prob = _finite(reg_probs.get(dom_regime)) if dom_regime else None

    raw_chop = sr.get("chop_tier")
    if raw_chop is None:
        raw_chop = sig.get("chop_tier")
    if raw_chop is None:
        raw_chop = coin.get("chop_tier")
    chop_tier = _finite_int(raw_chop) if raw_chop is not None else (1 if dom_regime == "chop" else 0)

    ignition_status = str(
        sr.get("ignition_status") or sig.get("ignition_status") or coin.get("ignition_status") or ""
    ).strip().lower()
    confluence_tier = str(
        sr.get("confluence_tier") or sig.get("confluence_tier") or coin.get("confluence_tier") or ""
    ).strip().lower()
    setup_archetype = str(
        sr.get("setup_archetype") or sig.get("setup_archetype") or coin.get("setup_archetype") or ""
    ).strip().lower()

    rank = _finite_int(sr.get("setup_rank"))
    if rank is None:
        rank = _finite_int(sig.get("setup_rank"))
    if rank is None:
        rank = _finite_int(coin.get("setup_rank"))

    score = _finite(sr.get("setup_score"))
    if score is None:
        score = _finite(sig.get("setup_score"))
    if score is None:
        score = _finite(coin.get("setup_score"))

    direction = str(sig.get("direction") or coin.get("direction") or "").strip().lower()
    building_direction = str(
        sig.get("building_direction")
        or sig.get("candidate_direction")
        or sr.get("direction")
        or sig.get("direction")
        or coin.get("direction")
        or ""
    ).strip().lower()

    live_px = _finite(coin.get("price"))
    if live_px is not None and live_px <= 0.0:
        live_px = None

    price_source_raw = coin.get("price_source")
    if price_source_raw is None:
        price_source_raw = deriv.get("price_source")
    price_source = str(price_source_raw).strip().lower() if price_source_raw else None
    if price_source == "":
        price_source = None

    fr_raw = _finite(deriv.get("funding_rate"))
    if fr_raw is not None:
        funding_rate_pct: Optional[float] = fr_raw * 100.0
    else:
        funding_rate_pct = _finite(coin.get("funding_rate_pct"))

    basis_pct = _finite(deriv.get("basis_pct"))
    if basis_pct is None:
        basis_pct = _finite(raw_feat.get("basis_pct"))
    if basis_pct is None:
        basis_pct = _finite(coin.get("basis_pct"))

    entry_px = _finite(sig.get("entry_price"))
    if entry_px is None or entry_px <= 0.0:
        entry_px = _finite(coin.get("entry_price"))
    if entry_px is None or entry_px <= 0.0:
        entry_px = live_px
    if entry_px is not None and entry_px <= 0.0:
        entry_px = None

    ev_atr = _finite(sig.get("smoothed_ev"))
    if ev_atr is None:
        ev_atr = _finite(q.get("expected_value_atr"))
    if ev_atr is None:
        ev_atr = _finite(coin.get("ev_atr"))

    lcb_atr = _finite(sig.get("smoothed_ev_lcb"))
    if lcb_atr is None:
        lcb_atr = _finite(q.get("ev_lcb"))
    if lcb_atr is None:
        lcb_atr = _finite(coin.get("ev_lcb"))

    atr_val = _finite(coin.get("atr"))
    if atr_val is not None and atr_val <= 0.0:
        atr_val = None
    atr_pct = _finite(coin.get("atr_pct"))
    if atr_pct is None:
        atr_pct = _finite(raw_feat.get("atr_pct"))
    if atr_pct is not None and atr_pct <= 0.0:
        atr_pct = None
    if atr_val is None and atr_pct is not None and entry_px is not None and entry_px > 0.0:
        atr_val = entry_px * (atr_pct / 100.0)
    if atr_pct is None and atr_val is not None and entry_px is not None and entry_px > 0.0:
        atr_pct = (atr_val / entry_px) * 100.0

    swing_low = _finite(coin.get("swing_low"))
    if swing_low is not None and swing_low <= 0.0:
        swing_low = None
    swing_high = _finite(coin.get("swing_high"))
    if swing_high is not None and swing_high <= 0.0:
        swing_high = None

    mae_atr = _finite(q.get("expected_mae_atr"))
    if mae_atr is None:
        mae_atr = _finite(coin.get("mae_atr"))
    mfe_atr = _finite(q.get("expected_mfe_atr"))
    if mfe_atr is None:
        mfe_atr = _finite(coin.get("mfe_atr"))

    ema20_stretch_atr = _finite(raw_feat.get("ema20_stretch_atr"))
    if ema20_stretch_atr is None:
        ema20_stretch_atr = _finite(coin.get("ema20_stretch_atr"))
    if ema20_stretch_atr is None:
        ema20_stretch_atr = _finite(coin.get("ema20_stretch"))

    vwap_stretch_atr = _finite(raw_feat.get("vwap_stretch_atr"))
    if vwap_stretch_atr is None:
        vwap_stretch_atr = _finite(coin.get("vwap_stretch_atr"))
    if vwap_stretch_atr is None:
        vwap_stretch_atr = _finite(coin.get("vwap_stretch"))

    atr_self_percentile = _finite(raw_feat.get("atr_percentile"))
    if atr_self_percentile is None:
        atr_self_percentile = _finite(coin.get("atr_self_percentile"))
    if atr_self_percentile is None:
        atr_self_percentile = _finite(coin.get("atr_percentile"))

    whale_retail_div = _finite(deriv.get("whale_retail_divergence"))
    if whale_retail_div is None:
        whale_retail_div = _finite(raw_feat.get("whale_retail_divergence"))
    if whale_retail_div is None:
        whale_retail_div = _finite(coin.get("whale_retail_div"))

    taker_buy_sell = _finite(raw_feat.get("taker_bs_log"))
    if taker_buy_sell is None:
        raw_taker_ratio = _finite(deriv.get("taker_buy_sell_ratio"))
        if raw_taker_ratio is not None and raw_taker_ratio > 0.0:
            taker_buy_sell = math.log(raw_taker_ratio)
    if taker_buy_sell is None:
        taker_buy_sell = _finite(coin.get("taker_buy_sell"))

    # Use signed cross-sectional z-score for spot/perp flow (raw ratio is strictly >= 0)
    spot_perp_flow = _finite(coin.get("spot_perp_flow"))
    if spot_perp_flow is None:
        spot_perp_flow = _finite(z_vec.get("spot_perp_vol_ratio"))

    silent_oi_absorption = _finite(deriv.get("oi_absorption"))
    if silent_oi_absorption is None:
        silent_oi_absorption = _finite(raw_feat.get("oi_absorption"))
    if silent_oi_absorption is None:
        silent_oi_absorption = _finite(coin.get("silent_oi_absorption"))

    rvol = _finite(coin.get("rvol"))
    if rvol is not None and rvol <= 0.0:
        rvol = None
    if rvol is None:
        rvol_log = _finite(raw_feat.get("rvol_log"))
        if rvol_log is not None and -10.0 <= rvol_log <= 10.0:
            rvol_cand = math.exp(rvol_log)
            if math.isfinite(rvol_cand) and rvol_cand > 0.0:
                rvol = rvol_cand
    if rvol is None:
        rvol = _extract_rvol_ratio(coin)

    return {
        "transition": transition,
        "is_actionable": is_actionable,
        "dominant_regime": dom_regime,
        "dominant_regime_prob": dom_regime_prob,
        "chop_tier": chop_tier,
        "ignition_status": ignition_status,
        "confluence_tier": confluence_tier,
        "setup_archetype": setup_archetype,
        "setup_rank": rank,
        "setup_score": score,
        "direction": direction,
        "building_direction": building_direction,
        "entry_price": entry_px,
        "price": live_px,
        "price_source": price_source,
        "funding_rate_pct": funding_rate_pct,
        "basis_pct": basis_pct,
        "atr": atr_val,
        "atr_pct": atr_pct,
        "swing_low": swing_low,
        "swing_high": swing_high,
        "mae_atr": mae_atr,
        "mfe_atr": mfe_atr,
        "ev_atr": ev_atr,
        "lcb_atr": lcb_atr,
        "ema20_stretch_atr": ema20_stretch_atr,
        "vwap_stretch_atr": vwap_stretch_atr,
        "atr_self_percentile": atr_self_percentile,
        "whale_retail_div": whale_retail_div,
        "taker_buy_sell": taker_buy_sell,
        "spot_perp_flow": spot_perp_flow,
        "silent_oi_absorption": silent_oi_absorption,
        "rvol": rvol,
    }


def _sanitize_secret(text: str, token: str) -> str:
    if not text:
        return text
    cleaned = text
    if token:
        cleaned = cleaned.replace(f"bot{token}", "bot***").replace(token, "***")
    return cleaned[:300]


def _format_price(price: float) -> str:
    ap = abs(price)
    if ap >= 1000.0:
        return f"${price:,.2f}"
    if ap >= 10.0:
        return f"${price:,.3f}"
    if ap >= 1.0:
        return f"${price:.4f}"
    if ap >= 0.01:
        return f"${price:.5f}"
    return f"${price:.7f}".rstrip("0").rstrip(".")


def _format_duration(seconds: float) -> str:
    total_sec = max(0, int(round(seconds)))
    days, rem = divmod(total_sec, 86400)
    hours, rem = divmod(rem, 3600)
    mins, secs = divmod(rem, 60)
    if days > 0:
        return f"{days}d {hours}h {mins}m" if mins > 0 else f"{days}d {hours}h"
    if hours > 0:
        return f"{hours}h {mins}m"
    if mins > 0:
        return f"{mins}m"
    return f"{secs}s"


def _compute_directional_pct(entry_price: Optional[float], price: Optional[float], direction: str) -> Optional[float]:
    if entry_price is None or price is None or entry_price <= 0.0 or price <= 0.0:
        return None
    raw = (
        ((entry_price - price) / entry_price) * 100.0
        if direction == "short"
        else ((price - entry_price) / entry_price) * 100.0
    )
    return round(raw, 4) if math.isfinite(raw) else None


def _build_coin_reply_markup(symbol_raw: str, public_url: str) -> Dict[str, Any]:
    base = (public_url or _DEFAULT_PUBLIC_URL).strip().rstrip("/") or _DEFAULT_PUBLIC_URL
    quoted_sym = quote(symbol_raw, safe="")
    return {
        "inline_keyboard": [
            [
                {"text": "📈 Open Chart on MersadX", "url": f"{base}/chart?symbol={quoted_sym}"},
                {"text": "🔍 Open Screener", "url": f"{base}/screener"},
            ]
        ]
    }


def _parse_directions(raw: Optional[str]) -> Tuple[str, ...]:
    if raw is None or not raw.strip():
        return ("long", "short")
    parsed: List[str] = []
    for part in raw.split(","):
        tok = part.strip().lower()
        if tok == "both":
            return ("long", "short")
        if tok in ("long", "short") and tok not in parsed:
            parsed.append(tok)
    return tuple(parsed) if parsed else ("long", "short")


def _is_universe_warm(engine_health: Optional[Mapping[str, Any]], min_studied_ratio: float) -> bool:
    if not engine_health:
        return True
    total = _finite(engine_health.get("universe_total"))
    if total is None:
        total = _finite(engine_health.get("universe_size"))
    studied = _finite(engine_health.get("universe_studied"))
    if studied is None:
        studied = _finite(engine_health.get("studied_count"))
    if total is None or total <= 0.0 or studied is None:
        return True
    return (studied / total) >= min_studied_ratio


@dataclass(frozen=True)
class TelegramConfig:
    bot_token: str
    chat_ids: Tuple[str, ...]
    enabled_flag: bool
    timeframes: Tuple[str, ...]
    directions: Tuple[str, ...]
    max_rank: int
    max_open_positions: int
    min_confluence: str
    min_lcb: float
    max_abs_funding_pct: float
    max_abs_basis_pct: float
    min_studied_ratio: float
    stop_atr_mult: Optional[float]
    min_hold_candles: float
    max_stale_candles: float
    exit_confirm_scans: int
    post_exit_cooldown_sec: Optional[int]
    include_igniting_building: bool
    alert_exits: bool
    cooldown_sec: int
    lang: str
    public_url: str
    friction_pct: float = _DEFAULT_FRICTION_PCT
    max_chase_atr: float = _DEFAULT_MAX_CHASE_ATR
    min_friction_mult: float = _DEFAULT_MIN_FRICTION_MULT
    min_mfe_mae_ratio: float = _DEFAULT_MIN_MFE_MAE_RATIO

    @property
    def configured(self) -> bool:
        return bool(self.bot_token and self.chat_ids)

    @property
    def enabled(self) -> bool:
        return self.configured and self.enabled_flag


def load_telegram_config() -> TelegramConfig:
    bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_ids = _parse_csv(os.getenv("TELEGRAM_CHAT_ID"), (), lower=False)
    enabled_flag = _parse_bool(os.getenv("TELEGRAM_ALERTS_ENABLED"), True)
    timeframes = _parse_csv(os.getenv("TELEGRAM_ALERT_TIMEFRAMES"), ("1h", "4h"), lower=True)
    directions = _parse_directions(os.getenv("TELEGRAM_ALERT_DIRECTIONS"))
    max_rank = _parse_int(os.getenv("TELEGRAM_MAX_RANK"), 5, minimum=1)
    max_open_positions = _parse_int(
        os.getenv("TELEGRAM_MAX_OPEN_POSITIONS"),
        _DEFAULT_MAX_OPEN_POSITIONS,
        minimum=1,
    )
    min_confluence = _parse_min_confluence(os.getenv("TELEGRAM_MIN_CONFLUENCE"), "fuel")
    min_lcb = _parse_float(os.getenv("TELEGRAM_MIN_LCB"), _DEFAULT_MIN_LCB)
    max_abs_funding_pct = _parse_float(
        os.getenv("TELEGRAM_MAX_ABS_FUNDING_PCT"),
        _DEFAULT_MAX_ABS_FUNDING_PCT,
        minimum=0.0,
    )
    max_abs_basis_pct = _parse_float(
        os.getenv("TELEGRAM_MAX_ABS_BASIS_PCT"),
        _DEFAULT_MAX_ABS_BASIS_PCT,
        minimum=0.0,
    )
    min_studied_ratio = _parse_float(
        os.getenv("TELEGRAM_MIN_STUDIED_RATIO"),
        _DEFAULT_MIN_STUDIED_RATIO,
        minimum=0.0,
        maximum=1.0,
    )
    stop_atr_mult = _parse_optional_float(os.getenv("TELEGRAM_STOP_ATR_MULT"), minimum=0.1)
    min_hold_candles = _parse_float(
        os.getenv("TELEGRAM_MIN_HOLD_CANDLES"),
        _DEFAULT_MIN_HOLD_CANDLES,
        minimum=0.0,
    )
    max_stale_candles = _parse_float(
        os.getenv("TELEGRAM_MAX_STALE_CANDLES") or os.getenv("TELEGRAM_MAX_HOLD_CANDLES"),
        _DEFAULT_MAX_STALE_CANDLES,
        minimum=0.0,
    )
    exit_confirm_scans = _parse_int(
        os.getenv("TELEGRAM_EXIT_CONFIRM_SCANS"),
        _DEFAULT_EXIT_CONFIRM_SCANS,
        minimum=1,
    )
    post_exit_cooldown_sec = _parse_optional_int(os.getenv("TELEGRAM_POST_EXIT_COOLDOWN_SEC"), minimum=0)
    include_igniting_building = _parse_bool(os.getenv("TELEGRAM_INCLUDE_IGNITING_BUILDING"), False)
    alert_exits = _parse_bool(os.getenv("TELEGRAM_ALERT_EXITS"), True)
    cooldown_sec = _parse_int(os.getenv("TELEGRAM_COOLDOWN_SEC"), 2700, minimum=0)
    friction_pct = _parse_float(
        os.getenv("TELEGRAM_FRICTION_PCT"),
        _DEFAULT_FRICTION_PCT,
        minimum=0.0,
        maximum=5.0,
    )
    max_chase_atr = _parse_float(
        os.getenv("TELEGRAM_MAX_CHASE_ATR"),
        _DEFAULT_MAX_CHASE_ATR,
        minimum=0.0,
    )
    min_friction_mult = _parse_float(
        os.getenv("TELEGRAM_MIN_FRICTION_MULT"),
        _DEFAULT_MIN_FRICTION_MULT,
        minimum=0.0,
    )
    min_mfe_mae_ratio = _parse_float(
        os.getenv("TELEGRAM_MIN_MFE_MAE_RATIO"),
        _DEFAULT_MIN_MFE_MAE_RATIO,
        minimum=0.0,
    )
    raw_lang = (os.getenv("TELEGRAM_ALERT_LANG") or "both").strip().lower()
    lang = raw_lang if raw_lang in ("ar", "en", "both") else "both"
    public_url = (
        os.getenv("MERSADX_PUBLIC_URL")
        or os.getenv("FRONTEND_URL")
        or os.getenv("NEXT_PUBLIC_APP_URL")
        or _DEFAULT_PUBLIC_URL
    ).strip().rstrip("/") or _DEFAULT_PUBLIC_URL
    return TelegramConfig(
        bot_token=bot_token,
        chat_ids=chat_ids,
        enabled_flag=enabled_flag,
        timeframes=timeframes,
        directions=directions,
        max_rank=max_rank,
        max_open_positions=max_open_positions,
        min_confluence=min_confluence,
        min_lcb=min_lcb,
        max_abs_funding_pct=max_abs_funding_pct,
        max_abs_basis_pct=max_abs_basis_pct,
        min_studied_ratio=min_studied_ratio,
        stop_atr_mult=stop_atr_mult,
        min_hold_candles=min_hold_candles,
        max_stale_candles=max_stale_candles,
        exit_confirm_scans=exit_confirm_scans,
        post_exit_cooldown_sec=post_exit_cooldown_sec,
        include_igniting_building=include_igniting_building,
        alert_exits=alert_exits,
        cooldown_sec=cooldown_sec,
        lang=lang,
        public_url=public_url,
        friction_pct=friction_pct,
        max_chase_atr=max_chase_atr,
        min_friction_mult=min_friction_mult,
        min_mfe_mae_ratio=min_mfe_mae_ratio,
    )


def _compute_structural_stop_price(
    *,
    direction: str,
    entry_px: Optional[float],
    entry_atr: Optional[float],
    adv_mae_atr: Optional[float],
    swing_low: Optional[float],
    swing_high: Optional[float],
    stop_atr_mult_override: Optional[float] = None,
) -> Optional[float]:
    """Structural swing + MAE ATR-bounded stop loss (zero hardcoded fixed % levels)."""
    if entry_px is None or entry_px <= 0.0:
        return None
    d_sign = _dir_sign(direction)
    if entry_atr is None or entry_atr <= 0.0:
        # Clean fallback when ATR is missing: use valid structural swing level if available
        if d_sign > 0.0 and swing_low is not None and 0.0 < swing_low < entry_px:
            return swing_low
        if d_sign < 0.0 and swing_high is not None and swing_high > entry_px:
            return swing_high
        return None

    if stop_atr_mult_override is not None:
        stop_dist = stop_atr_mult_override * entry_atr
        return max(0.0, entry_px - d_sign * stop_dist)

    mae_base = max(abs(adv_mae_atr if adv_mae_atr is not None else 1.2), 1.0)
    min_stop_dist = 1.4 * entry_atr
    max_stop_dist = max(2.2, min(3.2, 1.8 * mae_base)) * entry_atr

    if d_sign > 0.0:
        if swing_low is not None and 0.0 < swing_low < entry_px:
            raw_dist = (entry_px - swing_low) + 0.35 * entry_atr
        else:
            raw_dist = max(1.6, 1.5 * mae_base) * entry_atr
        stop_dist = _clamp(raw_dist, min_stop_dist, max_stop_dist)
        return max(0.0, entry_px - stop_dist)
    else:
        if swing_high is not None and swing_high > entry_px:
            raw_dist = (swing_high - entry_px) + 0.35 * entry_atr
        else:
            raw_dist = max(1.6, 1.5 * mae_base) * entry_atr
        stop_dist = _clamp(raw_dist, min_stop_dist, max_stop_dist)
        return entry_px + stop_dist


@dataclass
class _TrackedPosition:
    alert_id: Optional[str]
    symbol: str
    timeframe: str
    direction: str
    entry_price: Optional[float]
    current_price: Optional[float]
    peak_price: Optional[float]
    delta_pct: Optional[float]
    peak_pct: Optional[float]
    entry_atr: Optional[float]
    live_atr: Optional[float]
    entry_mae_atr: Optional[float]
    entry_mfe_atr: Optional[float]
    entered_at: float
    sent_message_ids: Dict[str, int] = field(default_factory=dict)
    decay_scans: int = 0
    phase: str = "developing"
    exhaustion_score: float = 0.0
    exhaustion_drivers: List[str] = field(default_factory=list)
    trail_atr_mult: Optional[float] = None
    breakeven_price: Optional[float] = None
    active_stop_price: Optional[float] = None
    trailing_armed: bool = False
    stop_price: Optional[float] = None
    trail_stop_price: Optional[float] = None
    setup_rank: Optional[int] = None
    confluence_tier: Optional[str] = None
    setup_archetype: Optional[str] = None
    dominant_regime: Optional[str] = None
    last_regime_prob: Optional[float] = None
    ev_atr: Optional[float] = None
    lcb_atr: Optional[float] = None
    sent_at: Optional[str] = None
    entry_price_source: Optional[str] = None

    @classmethod
    def from_entry(
        cls,
        *,
        alert_id: Optional[str],
        symbol: str,
        timeframe: str,
        direction: str,
        fields: Mapping[str, Any],
        entered_at: float,
        config: TelegramConfig,
        rank: Optional[int],
    ) -> "_TrackedPosition":
        entry_px = _finite(fields.get("entry_price"))
        if entry_px is not None and entry_px <= 0.0:
            entry_px = None
        entry_atr = _finite(fields.get("atr"))
        if entry_atr is not None and entry_atr <= 0.0:
            entry_atr = None
        fav_mfe, adv_mae = _directional_excursions(fields, direction)
        d_sign = _dir_sign(direction)

        breakeven_price = (
            entry_px * (1.0 + d_sign * (config.friction_pct / 100.0))
            if entry_px is not None
            else None
        )
        stop_price = _compute_structural_stop_price(
            direction=direction,
            entry_px=entry_px,
            entry_atr=entry_atr,
            adv_mae_atr=adv_mae,
            swing_low=_finite(fields.get("swing_low")),
            swing_high=_finite(fields.get("swing_high")),
            stop_atr_mult_override=config.stop_atr_mult,
        )

        sent_at_iso = datetime.fromtimestamp(entered_at, tz=timezone.utc).isoformat()
        return cls(
            alert_id=alert_id,
            symbol=symbol,
            timeframe=timeframe,
            direction=direction,
            entry_price=entry_px,
            current_price=entry_px,
            peak_price=entry_px,
            delta_pct=0.0 if entry_px is not None else None,
            peak_pct=0.0 if entry_px is not None else None,
            entry_atr=entry_atr,
            live_atr=entry_atr,
            entry_mae_atr=adv_mae,
            entry_mfe_atr=fav_mfe,
            entered_at=entered_at,
            phase="developing",
            exhaustion_score=0.0,
            exhaustion_drivers=[],
            trail_atr_mult=None,
            breakeven_price=breakeven_price,
            active_stop_price=stop_price,
            trailing_armed=False,
            stop_price=stop_price,
            trail_stop_price=None,
            setup_rank=rank,
            confluence_tier=fields.get("confluence_tier") or None,
            setup_archetype=fields.get("setup_archetype") or None,
            dominant_regime=fields.get("dominant_regime") or None,
            last_regime_prob=_finite(fields.get("dominant_regime_prob")),
            ev_atr=_finite(fields.get("ev_atr")),
            lcb_atr=_finite(fields.get("lcb_atr")),
            sent_at=sent_at_iso,
            entry_price_source=str(fields["price_source"]).strip().lower() if fields.get("price_source") else None,
        )

    def has_price_source_mismatch(self, fields: Mapping[str, Any]) -> bool:
        cur_src = fields.get("price_source")
        if not self.entry_price_source or not cur_src:
            return False
        return str(cur_src).strip().lower() != self.entry_price_source

    def _effective_atr(self) -> Optional[float]:
        if self.live_atr is not None and self.live_atr > 0.0:
            return self.live_atr
        if self.entry_atr is not None and self.entry_atr > 0.0:
            return self.entry_atr
        return None

    def _peak_fav_atr(self) -> Optional[float]:
        eff_atr = self._effective_atr()
        if self.entry_price is None or self.entry_price <= 0.0 or self.peak_price is None or self.peak_price <= 0.0:
            return None
        if eff_atr is None or eff_atr <= 0.0:
            return None
        return _dir_sign(self.direction) * (self.peak_price - self.entry_price) / eff_atr

    def _ratchet_stop(self, candidate: Optional[float]) -> None:
        if candidate is None or not math.isfinite(candidate):
            return
        if self.active_stop_price is None:
            self.active_stop_price = candidate
        elif _dir_sign(self.direction) > 0.0:
            self.active_stop_price = max(self.active_stop_price, candidate)
        else:
            self.active_stop_price = min(self.active_stop_price, candidate)

    def compute_exhaustion(self, fields: Mapping[str, Any]) -> Tuple[float, List[str]]:
        """Continuous exhaustion score (0.0 -> 1.0) from 5 signed coin features."""
        d_sign = _dir_sign(self.direction)
        eff_atr = self._effective_atr()
        fav_atr = 0.0
        peak_fav_atr = 0.0
        if (
            self.entry_price is not None
            and self.entry_price > 0.0
            and eff_atr is not None
            and eff_atr > 0.0
        ):
            cur_px = self.current_price if self.current_price is not None else self.entry_price
            pk_px = self.peak_price if self.peak_price is not None else self.entry_price
            fav_atr = d_sign * (cur_px - self.entry_price) / eff_atr
            peak_fav_atr = d_sign * (pk_px - self.entry_price) / eff_atr

        drivers: List[str] = []

        # 1. Signed Stretch (weight 0.25)
        ema_s = _finite(fields.get("ema20_stretch_atr"))
        vwap_s = _finite(fields.get("vwap_stretch_atr"))
        if ema_s is not None and vwap_s is not None:
            stretch_val: Optional[float] = 0.5 * (ema_s + vwap_s)
        else:
            stretch_val = ema_s if ema_s is not None else vwap_s
        if stretch_val is not None:
            s_stretch = _clamp((d_sign * stretch_val - 1.2) / 2.3, 0.0, 1.0)
        else:
            s_stretch = 0.0
        if s_stretch >= 0.4:
            drivers.append("Stretch")

        # 2. Volatility Climax (weight 0.15) — only counted when in profit (fav_atr > 0)
        atr_p = _finite(fields.get("atr_self_percentile"))
        if atr_p is not None and fav_atr > 0.0:
            s_vol = _clamp((atr_p - 0.70) / 0.28, 0.0, 1.0)
        else:
            s_vol = 0.0
        if s_vol >= 0.4:
            drivers.append("VolClimax")

        # 3. KNN MFE Delivered & Edge Decay (weight 0.25)
        mfe_target = max(self.entry_mfe_atr if (self.entry_mfe_atr is not None and self.entry_mfe_atr > 0.0) else 1.5, 1.2)
        mfe_progress = _clamp(peak_fav_atr / mfe_target, 0.0, 1.5) / 1.5
        live_ev = _finite(fields.get("ev_atr"))
        if live_ev is None:
            ev_fade = 0.0
        elif live_ev <= 0.0:
            ev_fade = 1.0
        else:
            ev_fade = _clamp((0.20 - live_ev) / 0.20, 0.0, 1.0)
        s_mfe = 0.6 * mfe_progress + 0.4 * ev_fade
        if s_mfe >= 0.5:
            drivers.append("MFE/EV")

        # 4. Archetype / Direction Turn (weight 0.20)
        cur_dir = str(fields.get("direction") or "").strip().lower()
        arch = str(fields.get("setup_archetype") or "").strip().lower()
        opp_dir = cur_dir in ("long", "short") and cur_dir != self.direction
        opp_arch = (
            (self.direction == "long" and arch == "rip_distribution")
            or (self.direction == "short" and arch == "dip_accumulation")
        )
        if opp_dir or opp_arch:
            s_turn = 1.0
            drivers.append("Turn")
        elif arch == "extended_late" and (cur_dir == self.direction or not cur_dir):
            s_turn = 0.5
            drivers.append("Extended")
        else:
            s_turn = 0.0

        # 5. Orderflow Reversal (weight 0.15)
        flow_vals: List[float] = []
        for fk in ("whale_retail_div", "taker_buy_sell", "spot_perp_flow"):
            fv = _finite(fields.get(fk))
            if fv is not None:
                flow_vals.append(fv)
        if flow_vals:
            opposing = sum(1 for fv in flow_vals if d_sign * fv < 0.0)
            s_flow = opposing / len(flow_vals)
        else:
            s_flow = 0.0
        if s_flow >= 0.5:
            drivers.append("FlowRev")

        score = _clamp(
            0.25 * s_stretch + 0.15 * s_vol + 0.25 * s_mfe + 0.20 * s_turn + 0.15 * s_flow,
            0.0,
            1.0,
        )
        self.exhaustion_score = round(score, 4)
        self.exhaustion_drivers = drivers
        return self.exhaustion_score, drivers

    def advance_phase_and_ratchet(self, *, friction_pct: float = _DEFAULT_FRICTION_PCT) -> None:
        """4-state adaptive stop ratchet (runs on BOTH 180s full scans and 45s price ticks)."""
        if self.entry_price is None or self.entry_price <= 0.0:
            return
        if self.peak_price is None or self.peak_price <= 0.0:
            return
        d_sign = _dir_sign(self.direction)
        eff_atr = self._effective_atr()
        peak_fav_pct = d_sign * (self.peak_price - self.entry_price) / self.entry_price * 100.0
        peak_fav_atr = self._peak_fav_atr()
        min_fee_buffer_pct = _DEFAULT_FREE_ROLL_FRICTION_MULT * friction_pct

        # Phase 1 -> Phase 2 (free_roll): arm BE shield only after meaningful ATR + fee-cleared move
        if (
            peak_fav_atr is not None
            and peak_fav_atr >= _DEFAULT_FREE_ROLL_ATR
            and peak_fav_pct >= min_fee_buffer_pct
        ):
            if self.phase == "developing":
                self.phase = "free_roll"
            if self.breakeven_price is not None:
                self._ratchet_stop(self.breakeven_price)

        # Phase 2 -> Phase 3/4 (runner / climax): adaptive exhaustion-tightened trail
        runner_atr_gate = max(_DEFAULT_RUNNER_MIN_ATR, self.entry_mfe_atr or _DEFAULT_RUNNER_MIN_ATR)
        arm_runner = (
            peak_fav_pct >= min_fee_buffer_pct
            and (
                (peak_fav_atr is not None and peak_fav_atr >= runner_atr_gate)
                or self.exhaustion_score >= _DEFAULT_RUNNER_EXH_SCORE
            )
        )
        if arm_runner or self.phase in ("runner", "climax"):
            self.phase = "climax" if self.exhaustion_score >= _DEFAULT_CLIMAX_EXH_SCORE else "runner"
            self.trailing_armed = True
            mult = max(_DEFAULT_TRAIL_MIN_MULT, _DEFAULT_TRAIL_BASE_MULT - _DEFAULT_TRAIL_EXH_SLOPE * self.exhaustion_score)
            self.trail_atr_mult = round(mult, 4)
            if eff_atr is not None and eff_atr > 0.0:
                cand_trail = self.peak_price - d_sign * (mult * eff_atr)
                if self.breakeven_price is not None:
                    if d_sign > 0.0:
                        cand_trail = max(cand_trail, self.breakeven_price)
                    else:
                        cand_trail = min(cand_trail, self.breakeven_price)
                self._ratchet_stop(cand_trail)
            self.trail_stop_price = self.active_stop_price

    def evaluate_stop_trigger(self) -> Optional[str]:
        """Return exit_reason when current_price breaches active_stop_price, else None."""
        if (
            self.current_price is None
            or self.current_price <= 0.0
            or self.active_stop_price is None
            or self.active_stop_price <= 0.0
        ):
            return None
        d_sign = _dir_sign(self.direction)
        if d_sign * (self.current_price - self.active_stop_price) <= 0.0:
            if self.phase == "developing":
                return "invalidated"
            if self.phase == "free_roll":
                return "breakeven_shield"
            return "top_exhaustion" if d_sign > 0.0 else "bottom_exhaustion"
        return None

    def update_live(
        self,
        fields: Mapping[str, Any],
        *,
        is_full_scan: bool = True,
        friction_pct: float = _DEFAULT_FRICTION_PCT,
    ) -> None:
        feed_mismatch = self.has_price_source_mismatch(fields)
        live_px = None if feed_mismatch else _finite(fields.get("price"))
        if live_px is not None and live_px > 0.0:
            self.current_price = live_px
            if self.entry_price is not None and self.entry_price > 0.0:
                if self.peak_price is None or self.peak_price <= 0.0:
                    self.peak_price = live_px
                elif _dir_sign(self.direction) < 0.0:
                    self.peak_price = min(self.peak_price, live_px)
                else:
                    self.peak_price = max(self.peak_price, live_px)

                self.delta_pct = _compute_directional_pct(self.entry_price, self.current_price, self.direction)
                self.peak_pct = _compute_directional_pct(self.entry_price, self.peak_price, self.direction)

        if not feed_mismatch and is_full_scan:
            new_atr = _finite(fields.get("atr"))
            if new_atr is not None and new_atr > 0.0:
                self.live_atr = new_atr

        if fields.get("ev_atr") is not None:
            self.ev_atr = _finite(fields.get("ev_atr"))
        if fields.get("lcb_atr") is not None:
            self.lcb_atr = _finite(fields.get("lcb_atr"))
        if fields.get("dominant_regime"):
            self.dominant_regime = str(fields.get("dominant_regime"))
        if fields.get("dominant_regime_prob") is not None:
            self.last_regime_prob = _finite(fields.get("dominant_regime_prob"))
        if fields.get("setup_rank") is not None:
            self.setup_rank = _finite_int(fields.get("setup_rank"))

        if not feed_mismatch:
            if is_full_scan:
                self.compute_exhaustion(fields)
            self.advance_phase_and_ratchet(friction_pct=friction_pct)

    def to_active_dict(self, now_s: float) -> Dict[str, Any]:
        held_sec = max(0, int(round(now_s - self.entered_at)))
        entered_iso = datetime.fromtimestamp(self.entered_at, tz=timezone.utc).isoformat()
        return {
            "symbol": self.symbol,
            "timeframe": self.timeframe,
            "direction": self.direction,
            "entry_price": self.entry_price,
            "current_price": self.current_price,
            "peak_price": self.peak_price,
            "delta_pct": self.delta_pct,
            "peak_pct": self.peak_pct,
            "phase": self.phase,
            "exhaustion_score": self.exhaustion_score,
            "exhaustion_drivers": list(self.exhaustion_drivers),
            "trail_atr_mult": self.trail_atr_mult,
            "breakeven_price": self.breakeven_price,
            "active_stop_price": self.active_stop_price,
            "entry_mfe_atr": self.entry_mfe_atr,
            "trailing_armed": self.trailing_armed,
            "stop_price": self.stop_price,
            "trail_stop_price": self.trail_stop_price,
            "entered_at": entered_iso,
            "sent_at": self.sent_at or entered_iso,
            "held_sec": held_sec,
            "setup_rank": self.setup_rank,
            "confluence_tier": self.confluence_tier,
            "setup_archetype": self.setup_archetype,
            "dominant_regime": self.dominant_regime,
            "ev_atr": self.ev_atr,
            "lcb_atr": self.lcb_atr,
            "price_source": self.entry_price_source,
        }


@dataclass(frozen=True)
class _QueueItem:
    config: TelegramConfig
    text: str
    reply_markup: Optional[Dict[str, Any]]
    history_meta: Optional[Dict[str, Any]]
    reply_to_map: Optional[Dict[str, int]] = None


def _evaluate_coin_qualification(
    coin: Mapping[str, Any],
    config: TelegramConfig,
    *,
    allow_rank_climb: bool = False,
) -> Tuple[Optional[Tuple[int, int, str, str]], Optional[str]]:
    """Return ((stage_tier, setup_rank, direction, stage), None) or (None, drop_reason)."""
    f = _extract_coin_fields(coin)
    transition = f["transition"]
    is_actionable = f["is_actionable"]
    chop_tier = f["chop_tier"]
    ignition_status = f["ignition_status"]
    confluence_tier = f["confluence_tier"]
    rank = f["setup_rank"]
    lcb_atr = f["lcb_atr"]

    min_conf_rank = confluence_tier_rank(config.min_confluence)

    def _has_extreme_funding_or_basis() -> bool:
        fr_pct = f.get("funding_rate_pct")
        if (
            fr_pct is not None
            and config.max_abs_funding_pct > 0.0
            and abs(fr_pct) >= config.max_abs_funding_pct
        ):
            return True
        bs_pct = f.get("basis_pct")
        if (
            bs_pct is not None
            and config.max_abs_basis_pct > 0.0
            and abs(bs_pct) >= config.max_abs_basis_pct
        ):
            return True
        return False

    def _passes_adaptive_entry_gates(direction: str) -> Tuple[bool, Optional[str]]:
        d_sign = _dir_sign(direction)

        # 1. Anti-Chase Signed Stretch Gate (chasing)
        ema_stretch = f.get("ema20_stretch_atr")
        if ema_stretch is not None:
            chasing_stretch = d_sign * ema_stretch
            if chasing_stretch > config.max_chase_atr:
                return False, "chasing"
            if ignition_status == "extended" and chasing_stretch > 0.75:
                return False, "chasing"
        elif ignition_status == "extended":
            return False, "extended"

        # 2. Net-of-Cost Expected Move & Asymmetry Gate (low_move_potential / low_rr_skew)
        fav_mfe, adv_mae = _directional_excursions(f, direction)
        atr_pct = f.get("atr_pct")
        if fav_mfe is not None and atr_pct is not None and atr_pct > 0.0:
            expected_mfe_pct = fav_mfe * atr_pct
            if expected_mfe_pct < (config.min_friction_mult * config.friction_pct):
                return False, "low_move_potential"
        if fav_mfe is not None and adv_mae is not None:
            rr_skew = fav_mfe / max(adv_mae, 0.25)
            if rr_skew < config.min_mfe_mae_ratio:
                return False, "low_rr_skew"

        # 3. Direction-Aware Flow Confirmation (no_flow_confirm)
        wrd = f.get("whale_retail_div")
        taker = f.get("taker_buy_sell")
        spf = f.get("spot_perp_flow")
        oi_abs = f.get("silent_oi_absorption")
        rvol = f.get("rvol")
        has_flow_data = (
            wrd is not None
            or taker is not None
            or spf is not None
            or oi_abs is not None
            or (ignition_status == "igniting" and rvol is not None)
        )
        if has_flow_data:
            aligned = (
                (wrd is not None and d_sign * wrd > 0.0)
                or (taker is not None and d_sign * taker > 0.0)
                or (spf is not None and d_sign * spf > 0.0)
                or (d_sign > 0.0 and oi_abs is not None and oi_abs > 0.0)
                or (ignition_status == "igniting" and rvol is not None and rvol >= 1.0)
            )
            if not aligned:
                return False, "no_flow_confirm"

        # 4. Direction-Aware Squeeze / Crowded Trap Guard (crowded_trap)
        fr_pct = f.get("funding_rate_pct")
        dom_reg = f.get("dominant_regime") or ""
        if fr_pct is not None:
            if (
                d_sign < 0.0
                and fr_pct <= -_DEFAULT_CROWDED_FUNDING_PCT
                and ((wrd is not None and wrd > 0.0) or dom_reg in ("squeeze_stress", "squeeze"))
            ):
                return False, "crowded_trap"
            if (
                d_sign > 0.0
                and fr_pct >= _DEFAULT_CROWDED_FUNDING_PCT
                and (wrd is not None and wrd < 0.0)
            ):
                return False, "crowded_trap"

        return True, None

    if transition in ("entered", "flipped"):
        if not is_actionable:
            return None, "not_actionable"
        if chop_tier != 0:
            return None, "chop"
        if rank is None or rank < 1 or rank > config.max_rank:
            return None, "rank"
        direction = f["direction"]
        if direction not in ("long", "short") or direction not in config.directions:
            return None, "direction"
        if confluence_tier_rank(confluence_tier) < min_conf_rank:
            return None, "confluence"
        if lcb_atr is None or lcb_atr < config.min_lcb:
            return None, "low_lcb"
        if _has_extreme_funding_or_basis():
            return None, "extreme_funding"
        ok_adaptive, adaptive_reason = _passes_adaptive_entry_gates(direction)
        if not ok_adaptive:
            return None, adaptive_reason
        return (0, rank, direction, "confirmed"), None

    if transition == "building":
        if not config.include_igniting_building:
            return None, "transition"
        if is_actionable:
            return None, "not_actionable"
        if chop_tier != 0:
            return None, "chop"
        if ignition_status == "extended":
            return None, "extended"
        if rank is None or rank < 1 or rank > config.max_rank:
            return None, "rank"
        if ignition_status != "igniting" or confluence_tier != "full_confluence":
            return None, "not_actionable"
        direction = f["building_direction"]
        if direction not in ("long", "short") or direction not in config.directions:
            return None, "direction"
        if _has_extreme_funding_or_basis():
            return None, "extreme_funding"
        return (1, rank, direction, "building"), None

    if allow_rank_climb and transition == "steady" and is_actionable:
        if chop_tier != 0:
            return None, "chop"
        if rank is None or rank < 1 or rank > config.max_rank:
            return None, "rank"
        direction = f["direction"]
        if direction not in ("long", "short") or direction not in config.directions:
            return None, "direction"
        if confluence_tier_rank(confluence_tier) < min_conf_rank:
            return None, "confluence"
        if lcb_atr is None or lcb_atr < config.min_lcb:
            return None, "low_lcb"
        if _has_extreme_funding_or_basis():
            return None, "extreme_funding"
        ok_adaptive, adaptive_reason = _passes_adaptive_entry_gates(direction)
        if not ok_adaptive:
            return None, adaptive_reason
        return (0, rank, direction, "confirmed"), None

    return None, "transition"


def qualify_coin_for_alert(
    coin: Mapping[str, Any],
    config: TelegramConfig,
    *,
    allow_rank_climb: bool = False,
) -> Optional[Tuple[int, int, str, str]]:
    """Return (stage_tier, setup_rank, direction, stage) if coin passes strict alert gating."""
    qual, _ = _evaluate_coin_qualification(coin, config, allow_rank_climb=allow_rank_climb)
    return qual


def _extract_rvol_ratio(coin: Mapping[str, Any], rvol_override: Optional[float] = None) -> Optional[float]:
    rv = _finite(rvol_override)
    if rv is not None and rv > 0.0:
        return rv
    for drv in coin.get("top_drivers") or ():
        if isinstance(drv, Mapping) and drv.get("feature") == "rvol_log":
            raw_log = _finite(drv.get("raw_value"))
            if raw_log is not None and -10.0 <= raw_log <= 10.0:
                val = math.exp(raw_log)
                return val if math.isfinite(val) and val > 0.0 else None
    return None


def format_signal_message(
    coin: Mapping[str, Any],
    timeframe: str,
    stage: str,
    direction: str,
    *,
    engine_health: Optional[Mapping[str, Any]] = None,
    lang: str = "both",
    public_url: str = _DEFAULT_PUBLIC_URL,
    rvol_ratio: Optional[float] = None,
) -> Tuple[str, Dict[str, Any]]:
    """Build safe HTML Telegram message and inline keyboard without fabricated values."""
    sig = coin.get("signal_state") or {}
    sr = coin.get("setup_ranking") or {}
    q = coin.get("quant") or {}
    deriv = coin.get("derivatives") if isinstance(coin.get("derivatives"), Mapping) else {}
    reg_probs = coin.get("regime_probs") if isinstance(coin.get("regime_probs"), Mapping) else {}

    symbol_raw = str(coin.get("symbol") or "").upper()
    sym = html.escape(symbol_raw)
    tf = html.escape(str(timeframe or "").lower())
    fields = _extract_coin_fields(coin)
    transition = fields["transition"]

    rank = fields["setup_rank"]
    rank_tag = f"#{rank} " if rank is not None else ""

    if stage == "building":
        hdr_en = f"🟡 <b>WATCH · BUILDING | {rank_tag}{sym} ({tf})</b>"
        hdr_ar = f"🟡 <b>مراقبة · تشكّل مبكر | {rank_tag}{sym} ({tf})</b>"
    elif transition == "flipped":
        hdr_en = f"🔄 <b>FLIP | {rank_tag}{sym} ({tf})</b>"
        hdr_ar = f"🔄 <b>انقلاب اتجاه | {rank_tag}{sym} ({tf})</b>"
    else:
        hdr_en = f"🟢 <b>CONFIRMED · NEW | {rank_tag}{sym} ({tf})</b>"
        hdr_ar = f"🟢 <b>مؤكد · جديد | {rank_tag}{sym} ({tf})</b>"

    lines: List[str] = []
    if lang == "ar":
        lines.append(hdr_ar)
    elif lang == "en":
        lines.append(hdr_en)
    else:
        lines.append(hdr_en)
        lines.append(hdr_ar)

    use_ar_only = lang == "ar"
    dir_txt = ("▲ شراء" if use_ar_only else "▲ LONG") if direction == "long" else ("▼ بيع" if use_ar_only else "▼ SHORT")
    core_parts: List[str] = [f"<b>{dir_txt}</b>"]

    arch_key = str(sr.get("setup_archetype") or sig.get("setup_archetype") or "").lower()
    if arch_key in _ARCHETYPE_LABELS:
        en_l, ar_l = _ARCHETYPE_LABELS[arch_key]
        core_parts.append(html.escape(ar_l if use_ar_only else en_l))

    ign_key = str(sr.get("ignition_status") or sig.get("ignition_status") or "").lower()
    if ign_key in _TIMING_LABELS:
        en_l, ar_l = _TIMING_LABELS[ign_key]
        core_parts.append(html.escape(ar_l if use_ar_only else en_l))

    conf_key = str(sr.get("confluence_tier") or sig.get("confluence_tier") or "").lower()
    if conf_key in _CONFLUENCE_LABELS:
        en_l, ar_l = _CONFLUENCE_LABELS[conf_key]
        core_parts.append(html.escape(ar_l if use_ar_only else en_l))

    score = fields["setup_score"]
    if score is not None:
        core_parts.append(f"Score <b>{score:.0f}/100</b>" if not use_ar_only else f"الدرجة <b>{score:.0f}/100</b>")

    lines.append(" · ".join(core_parts))

    quant_parts: List[str] = []
    entry_px = fields["entry_price"]
    if entry_px is not None and entry_px > 0.0:
        lbl = "الدخول" if use_ar_only else "Entry"
        quant_parts.append(f"{lbl}: <code>{_format_price(entry_px)}</code>")

    fav_mfe, adv_mae = _directional_excursions(fields, direction)
    sl_px = _compute_structural_stop_price(
        direction=direction,
        entry_px=entry_px,
        entry_atr=fields.get("atr"),
        adv_mae_atr=adv_mae,
        swing_low=fields.get("swing_low"),
        swing_high=fields.get("swing_high"),
    )
    if sl_px is not None and sl_px > 0.0 and entry_px is not None and entry_px > 0.0:
        sl_pct = abs((sl_px - entry_px) / entry_px) * 100.0
        sl_lbl = "الوقف" if use_ar_only else "SL"
        quant_parts.append(f"{sl_lbl}: <code>{_format_price(sl_px)} ({sl_pct:.2f}%)</code>")

    ev_val = fields["ev_atr"]
    lcb_val = fields["lcb_atr"]
    if ev_val is not None:
        quant_parts.append(f"EV: <code>{ev_val:+.2f} ATR</code>")
    if lcb_val is not None:
        quant_parts.append(f"LCB: <code>{lcb_val:+.2f} ATR</code>")

    if quant_parts:
        lines.append(" | ".join(quant_parts))

    extra_quant_parts: List[str] = []
    if fav_mfe is not None:
        atr_pct_val = fields.get("atr_pct")
        if atr_pct_val is not None and atr_pct_val > 0.0:
            exp_mfe_pct = fav_mfe * atr_pct_val
            extra_quant_parts.append(f"Expected MFE: <code>+{fav_mfe:.2f} ATR (+{exp_mfe_pct:.2f}%)</code>")
        else:
            extra_quant_parts.append(f"Expected MFE: <code>+{fav_mfe:.2f} ATR</code>")
    if fav_mfe is not None and adv_mae is not None:
        rr_skew = fav_mfe / max(adv_mae, 0.25)
        extra_quant_parts.append(f"R:R Skew: <code>{rr_skew:.2f}x</code>")
    elif adv_mae is not None:
        extra_quant_parts.append(f"MAE: <code>-{adv_mae:.2f} ATR</code>")

    dom_reg = fields["dominant_regime"]
    if dom_reg in _REGIME_LABELS:
        en_r, ar_r = _REGIME_LABELS[dom_reg]
        reg_lbl = ar_r if use_ar_only else en_r
        reg_p = _finite(reg_probs.get(dom_reg))
        if reg_p is not None:
            extra_quant_parts.append(f"{html.escape(reg_lbl)} <code>{reg_p * 100.0:.0f}%</code>")
        else:
            extra_quant_parts.append(html.escape(reg_lbl))

    rvol = _extract_rvol_ratio(coin, rvol_override=rvol_ratio)
    if rvol is not None:
        extra_quant_parts.append(f"RVOL <code>{rvol:.2f}x</code>")

    if extra_quant_parts:
        lines.append(" | ".join(extra_quant_parts))

    if deriv:
        deriv_parts: List[str] = []
        fr = _finite(deriv.get("funding_rate"))
        if fr is not None:
            deriv_parts.append(f"Funding <code>{fr * 100.0:+.4f}%</code>")

        oi_4h = _finite(deriv.get("oi_change_4h_pct"))
        oi_15m = _finite(deriv.get("oi_accel_15m"))
        if oi_4h is not None:
            deriv_parts.append(f"OI Δ 4h <code>{oi_4h:+.2f}%</code>")
        elif oi_15m is not None:
            deriv_parts.append(f"OI Δ 15m <code>{oi_15m:+.2f}%</code>")

        wrd = _finite(deriv.get("whale_retail_divergence"))
        top_pos = _finite(deriv.get("top_positions_ls_ratio"))
        glob_ls = _finite(deriv.get("global_ls_ratio"))
        if wrd is not None:
            wr_txt = f"Whale–Retail (ln) <code>{wrd:+.2f}</code>"
            if top_pos is not None and glob_ls is not None:
                wr_txt += f" ({top_pos:.2f} vs {glob_ls:.2f})"
            deriv_parts.append(wr_txt)
        elif top_pos is not None and glob_ls is not None:
            deriv_parts.append(f"Top/Global L/S <code>{top_pos:.2f} / {glob_ls:.2f}</code>")

        if deriv_parts:
            lines.append(" | ".join(deriv_parts))

    health = engine_health or {}
    oos_hit = _finite(health.get("oos_hit_rate"))
    realized_ev = _finite(health.get("mean_realized_ev_atr"))
    if (oos_hit is not None and oos_hit < 0.50) or (realized_ev is not None and realized_ev <= 0.0):
        if lang == "ar":
            lines.append("⚠️ المعايرة الإحصائية (OOS) قيد النضج — تحقق من هيكل الشارت قبل الدخول.")
        else:
            lines.append("⚠️ OOS calibration maturing — verify chart structure before entry.")

    reply_markup = _build_coin_reply_markup(symbol_raw, public_url)
    return "\n".join(lines), reply_markup


def format_exit_alert(
    coin: Mapping[str, Any],
    timeframe: str,
    tracked: Mapping[str, Any],
    *,
    exit_kind: str = "exited",
    reason_en: Optional[str] = None,
    reason_ar: Optional[str] = None,
    lang: str = "both",
    public_url: str = _DEFAULT_PUBLIC_URL,
    now_epoch: Optional[float] = None,
) -> Tuple[str, Dict[str, Any]]:
    """Build safe HTML Telegram EXIT alert with bilingual reason, Peak Δ%, and hold time."""
    sig = coin.get("signal_state") or {}
    q = coin.get("quant") or {}
    reg_probs = coin.get("regime_probs") if isinstance(coin.get("regime_probs"), Mapping) else {}

    symbol_raw = str(coin.get("symbol") or "").upper()
    sym = html.escape(symbol_raw)
    tf = html.escape(str(timeframe or "").lower())

    default_en, default_ar = _EXIT_REASON_LABELS.get(exit_kind, _EXIT_REASON_LABELS["exited"])
    r_en = reason_en if reason_en is not None else default_en
    r_ar = reason_ar if reason_ar is not None else default_ar

    if exit_kind == "flipped":
        hdr_en = f"🔴 <b>EXIT · FLIPPED | {sym} ({tf})</b>"
        hdr_ar = f"🔴 <b>خروج · انقلاب الاتجاه | {sym} ({tf})</b>"
    elif exit_kind == "invalidated":
        hdr_en = f"⛔ <b>EXIT · STRUCTURAL STOP | {sym} ({tf})</b>"
        hdr_ar = f"⛔ <b>خروج · كسر الوقف الهيكلي | {sym} ({tf})</b>"
    elif exit_kind == "breakeven_shield":
        hdr_en = f"🛡️ <b>EXIT · BREAKEVEN SHIELD | {sym} ({tf})</b>"
        hdr_ar = f"🛡️ <b>خروج · إغلاق عند التعادل | {sym} ({tf})</b>"
    elif exit_kind == "top_exhaustion":
        hdr_en = f"🎯 <b>EXIT · TOP EXHAUSTION | {sym} ({tf})</b>"
        hdr_ar = f"🎯 <b>خروج · جني أرباح عند القمة | {sym} ({tf})</b>"
    elif exit_kind == "bottom_exhaustion":
        hdr_en = f"🎯 <b>EXIT · BOTTOM EXHAUSTION | {sym} ({tf})</b>"
        hdr_ar = f"🎯 <b>خروج · جني أرباح عند القاع | {sym} ({tf})</b>"
    elif exit_kind == "rotated":
        hdr_en = f"♻️ <b>EXIT · SLOT ROTATED | {sym} ({tf})</b>"
        hdr_ar = f"♻️ <b>خروج · تبديل لفرصة أقوى | {sym} ({tf})</b>"
    elif exit_kind == "thesis_decay":
        hdr_en = f"⏳ <b>EXIT · THESIS EXPIRED | {sym} ({tf})</b>"
        hdr_ar = f"⏳ <b>خروج · انتهاء الزخم | {sym} ({tf})</b>"
    else:
        hdr_en = f"⚪ <b>EXIT | {sym} ({tf})</b>"
        hdr_ar = f"⚪ <b>خروج من الإشارة | {sym} ({tf})</b>"

    lines: List[str] = []
    if lang == "ar":
        lines.append(hdr_ar)
    elif lang == "en":
        lines.append(hdr_en)
    else:
        lines.append(hdr_en)
        lines.append(hdr_ar)

    use_ar_only = lang == "ar"
    closed_dir = str(tracked.get("direction") or "").lower()
    if closed_dir == "short":
        dir_txt = "▼ بيع" if use_ar_only else "▼ SHORT"
    else:
        dir_txt = "▲ شراء" if use_ar_only else "▲ LONG"

    if lang == "ar":
        reason_txt = html.escape(r_ar)
    elif lang == "en":
        reason_txt = html.escape(r_en)
    else:
        reason_txt = f"{html.escape(r_en)} · {html.escape(r_ar)}"
    lines.append(f"<b>{dir_txt}</b> · {reason_txt}")

    perf_parts: List[str] = []
    entry_px = _finite(tracked.get("entry_price"))
    exit_px = _finite(coin.get("price"))
    if exit_px is None or exit_px <= 0.0:
        exit_px = _finite(tracked.get("current_price"))
    has_entry = entry_px is not None and entry_px > 0.0
    has_exit = exit_px is not None and exit_px > 0.0
    if has_entry and has_exit:
        pnl_pct = _compute_directional_pct(entry_px, exit_px, closed_dir)
        if pnl_pct is not None:
            perf_parts.append(
                f"<code>{_format_price(entry_px)} → {_format_price(exit_px)}</code> (<code>{pnl_pct:+.2f}%</code>)"
            )
        else:
            perf_parts.append(f"<code>{_format_price(entry_px)} → {_format_price(exit_px)}</code>")
    elif has_entry:
        lbl = "الدخول" if use_ar_only else "Entry"
        perf_parts.append(f"{lbl}: <code>{_format_price(entry_px)}</code>")
    elif has_exit:
        lbl = "الخروج" if use_ar_only else "Exit"
        perf_parts.append(f"{lbl}: <code>{_format_price(exit_px)}</code>")

    peak_pct = _finite(tracked.get("peak_pct"))
    if peak_pct is not None and peak_pct > 0.0:
        peak_lbl = "القمة" if use_ar_only else "Peak"
        perf_parts.append(f"{peak_lbl}: <code>+{peak_pct:.2f}%</code>")

    entered_at = _finite(tracked.get("entered_at"))
    if entered_at is not None:
        now_s = time.time() if now_epoch is None else float(now_epoch)
        hold_lbl = "المدة" if use_ar_only else "Held"
        perf_parts.append(f"{hold_lbl}: <code>{_format_duration(now_s - entered_at)}</code>")

    if perf_parts:
        lines.append(" | ".join(perf_parts))

    ctx_parts: List[str] = []
    ev_val = _finite(sig.get("smoothed_ev"))
    if ev_val is None:
        ev_val = _finite(q.get("expected_value_atr"))
    lcb_val = _finite(sig.get("smoothed_ev_lcb"))
    if lcb_val is None:
        lcb_val = _finite(q.get("ev_lcb"))
    if ev_val is not None:
        ctx_parts.append(f"EV: <code>{ev_val:+.2f} ATR</code>")
    if lcb_val is not None:
        ctx_parts.append(f"LCB: <code>{lcb_val:+.2f} ATR</code>")

    dom_reg = str(sig.get("dominant_regime") or tracked.get("dominant_regime") or "").lower()
    if dom_reg in _REGIME_LABELS:
        en_r, ar_r = _REGIME_LABELS[dom_reg]
        reg_lbl = ar_r if use_ar_only else en_r
        reg_p = _finite(reg_probs.get(dom_reg))
        if reg_p is None:
            reg_p = _finite(tracked.get("last_regime_prob"))
        if reg_p is not None:
            ctx_parts.append(f"{html.escape(reg_lbl)} <code>{reg_p * 100.0:.0f}%</code>")
        else:
            ctx_parts.append(html.escape(reg_lbl))

    if ctx_parts:
        lines.append(" | ".join(ctx_parts))

    reply_markup = _build_coin_reply_markup(symbol_raw, public_url)
    return "\n".join(lines), reply_markup


class TelegramDispatcher:
    """Non-blocking background Telegram dispatcher with structural exit lifecycle & replies."""

    def __init__(
        self,
        *,
        http_client: Optional[httpx.AsyncClient] = None,
        allow_in_pytest: bool = False,
        min_interval_sec: float = _DEFAULT_MIN_INTERVAL_SEC,
        timeout_sec: float = _DEFAULT_TIMEOUT_SEC,
        max_per_scan: int = _DEFAULT_MAX_PER_SCAN,
    ) -> None:
        self._external_client = http_client
        self._owned_client: Optional[httpx.AsyncClient] = None
        self._allow_in_pytest = allow_in_pytest
        self._min_interval_sec = max(0.0, float(min_interval_sec))
        self._timeout_sec = max(1.0, float(timeout_sec))
        self._max_per_scan = max(1, int(max_per_scan))

        self._lock = threading.Lock()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._scan_counts: Dict[Tuple[str, str], int] = {}
        self._cooldowns: Dict[Tuple[str, str, str, str], float] = {}
        self._post_exit_cooldowns: Dict[Tuple[str, str], float] = {}
        self._tracked_positions: Dict[Tuple[str, str], _TrackedPosition] = {}
        self._boot_active_top: set[Tuple[str, str, str]] = set()
        self._drop_reasons: Dict[str, int] = {k: 0 for k in _DROP_REASON_KEYS}
        self._candidates_seen: int = 0
        self._last_enqueued_symbols: Deque[Dict[str, Any]] = deque(maxlen=5)
        self._sent_history: Deque[Dict[str, Any]] = deque(maxlen=_MAX_SENT_HISTORY)
        self._history_seq: int = 0
        self._reset_epoch: str = datetime.now(timezone.utc).isoformat()
        self._queue: Optional[asyncio.Queue[_QueueItem]] = None
        self._worker_task: Optional[asyncio.Task[None]] = None

        self.sent_count: int = 0
        self.skipped_cooldown_count: int = 0
        self.last_sent_at: Optional[str] = None
        self.last_error: Optional[str] = None

    def _is_pytest_blocked(self) -> bool:
        return bool(os.getenv("PYTEST_CURRENT_TEST")) and not self._allow_in_pytest

    def _inc_drop(self, reason: str, count: int = 1) -> None:
        with self._lock:
            self._drop_reasons[reason] = self._drop_reasons.get(reason, 0) + count

    def _get_client(self) -> httpx.AsyncClient:
        if self._external_client is not None:
            return self._external_client
        if self._owned_client is None or self._owned_client.is_closed:
            self._owned_client = httpx.AsyncClient(timeout=self._timeout_sec)
        return self._owned_client

    def attach_loop(self, loop: Optional[asyncio.AbstractEventLoop] = None) -> None:
        """Capture the main FastAPI event loop and ensure the background worker task is running."""
        target_loop = loop
        if target_loop is None:
            try:
                target_loop = asyncio.get_running_loop()
            except RuntimeError:
                logger.warning("Telegram attach_loop called without a running event loop")
                return
        if target_loop.is_closed():
            logger.warning("Telegram attach_loop received a closed event loop")
            return
        self._loop = target_loop
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is target_loop:
            self._ensure_queue_and_worker_on_loop()
        else:
            target_loop.call_soon_threadsafe(self._ensure_queue_and_worker_on_loop)

    def _ensure_queue_and_worker_on_loop(self) -> Optional[asyncio.Queue[_QueueItem]]:
        if self._queue is None:
            self._queue = asyncio.Queue(maxsize=_MAX_QUEUE_SIZE)
        if self._worker_task is None or self._worker_task.done():
            try:
                loop = asyncio.get_running_loop()
            except RuntimeError:
                return None
            self._loop = loop
            self._worker_task = loop.create_task(self._worker_loop())
        return self._queue

    def _enqueue_item_on_loop(self, item: _QueueItem) -> bool:
        queue = self._ensure_queue_and_worker_on_loop()
        if queue is None:
            self._inc_drop("no_loop")
            logger.warning("Telegram alert dropped: worker loop unavailable")
            return False
        try:
            queue.put_nowait(item)
            return True
        except asyncio.QueueFull:
            logger.warning("Telegram alert queue full; dropping excess alert")
            return False

    def _dispatch_enqueue(self, item: _QueueItem) -> bool:
        """Thread-safe queue push: direct on the attached loop, call_soon_threadsafe from worker threads."""
        running: Optional[asyncio.AbstractEventLoop]
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None

        if running is not None and (self._loop is None or self._loop is running or self._loop.is_closed()):
            self._loop = running
            return self._enqueue_item_on_loop(item)

        loop = self._loop
        if loop is not None and not loop.is_closed():
            try:
                loop.call_soon_threadsafe(self._enqueue_item_on_loop, item)
                return True
            except RuntimeError as exc:
                self._inc_drop("no_loop")
                logger.warning("Telegram call_soon_threadsafe failed: %s", exc)
                return False

        self._inc_drop("no_loop")
        logger.warning("Telegram enqueue dropped: no attached running event loop")
        return False

    def _prune_cooldowns(self, now_s: float, cooldown_sec: int) -> None:
        if len(self._cooldowns) > _MAX_COOLDOWN_ENTRIES:
            ttl = max(60.0, float(cooldown_sec))
            expired = [k for k, ts in self._cooldowns.items() if (now_s - ts) >= ttl]
            for k in expired:
                self._cooldowns.pop(k, None)
            while len(self._cooldowns) > _MAX_COOLDOWN_ENTRIES:
                self._cooldowns.pop(next(iter(self._cooldowns)), None)

        if self._post_exit_cooldowns:
            expired_pe = [k for k, exp_ts in self._post_exit_cooldowns.items() if now_s >= exp_ts]
            for k in expired_pe:
                self._post_exit_cooldowns.pop(k, None)

    def _prune_tracked_positions(self, now_s: float) -> None:
        if not self._tracked_positions:
            return
        expired = [
            k
            for k, pos in self._tracked_positions.items()
            if (now_s - pos.entered_at) >= _TRACKED_TTL_SEC
        ]
        for k in expired:
            self._tracked_positions.pop(k, None)

    def has_active_positions(self, timeframe: Optional[str] = None) -> bool:
        """Return True if at least one tracked Telegram position is currently open."""
        with self._lock:
            if not self._tracked_positions:
                return False
            if timeframe is None:
                return True
            tf = timeframe.strip().lower()
            return any(pos_tf == tf for (_, pos_tf) in self._tracked_positions.keys())

    def get_active_position_symbols(self) -> List[str]:
        """Return deduplicated uppercase symbols for all currently open positions."""
        with self._lock:
            return sorted({sym for (sym, _) in self._tracked_positions.keys()})

    def evaluate_active_position_prices(
        self,
        prices_by_symbol: Mapping[str, Tuple[Optional[float], Optional[str]]],
        *,
        now_epoch: Optional[float] = None,
    ) -> int:
        """Lightweight price-only exit check for active positions (ATR stop & trailing profit lock).

        Strictly enforces ``entry_price_source`` consistency: ticks whose ``price_source``
        differs from ``pos.entry_price_source`` are ignored for both trailing updates and exits.
        """
        if self._is_pytest_blocked():
            return 0
        config = load_telegram_config()
        if not config.enabled:
            return 0
        if not prices_by_symbol:
            return 0

        now_s = time.time() if now_epoch is None else float(now_epoch)
        now_iso = datetime.fromtimestamp(now_s, tz=timezone.utc).isoformat()
        exit_candidates: List[
            Tuple[Tuple[str, str], str, Dict[str, Any], str, Dict[str, Any], Optional[Dict[str, int]]]
        ] = []

        with self._lock:
            if not self._tracked_positions:
                return 0
            self._prune_cooldowns(now_s, config.cooldown_sec)
            self._prune_tracked_positions(now_s)

            for pos_key in list(self._tracked_positions.keys()):
                pos = self._tracked_positions.get(pos_key)
                if pos is None:
                    continue
                sym, tf = pos_key
                pair = prices_by_symbol.get(sym)
                if pair is None:
                    continue
                raw_px, raw_src = pair
                live_px = _finite(raw_px)
                if live_px is None or live_px <= 0.0:
                    continue
                live_src = str(raw_src).strip().lower() if raw_src else None
                if live_src == "":
                    live_src = None

                tick_fields: Dict[str, Any] = {"price": live_px, "price_source": live_src}
                if pos.has_price_source_mismatch(tick_fields):
                    continue

                # Update peak, delta%, and 4-state adaptive stop ratchet on matching source (no exhaustion recompute on price-only tick)
                pos.update_live(tick_fields, is_full_scan=False, friction_pct=config.friction_pct)
                cur_px = pos.current_price
                old_dir = pos.direction
                exit_reason = pos.evaluate_stop_trigger()

                if exit_reason is None:
                    continue

                candle_sec = _candle_seconds(tf)
                post_exit_cd_sec = (
                    float(config.post_exit_cooldown_sec)
                    if config.post_exit_cooldown_sec is not None
                    else 2.0 * candle_sec
                )
                tracked_snap = {
                    "direction": pos.direction,
                    "entry_price": pos.entry_price,
                    "current_price": pos.current_price,
                    "peak_price": pos.peak_price,
                    "peak_pct": pos.peak_pct,
                    "entered_at": pos.entered_at,
                    "setup_rank": pos.setup_rank,
                    "confluence_tier": pos.confluence_tier,
                    "setup_archetype": pos.setup_archetype,
                    "dominant_regime": pos.dominant_regime,
                    "last_regime_prob": pos.last_regime_prob,
                    "entry_price_source": pos.entry_price_source,
                    "ev_atr": pos.ev_atr,
                    "lcb_atr": pos.lcb_atr,
                }
                reply_to_map = dict(pos.sent_message_ids) if pos.sent_message_ids else None

                self._tracked_positions.pop(pos_key, None)
                self._post_exit_cooldowns[pos_key] = now_s + post_exit_cd_sec

                if not config.alert_exits:
                    continue

                self._history_seq += 1
                seq = self._history_seq
                exit_coin: Dict[str, Any] = {
                    "symbol": sym,
                    "price": cur_px,
                    "price_source": live_src,
                    "signal_state": {
                        "dominant_regime": tracked_snap["dominant_regime"],
                        "smoothed_ev": tracked_snap["ev_atr"],
                        "smoothed_ev_lcb": tracked_snap["lcb_atr"],
                    },
                    "quant": {},
                }
                text, markup = format_exit_alert(
                    coin=exit_coin,
                    timeframe=tf,
                    tracked=tracked_snap,
                    exit_kind=exit_reason,
                    lang=config.lang,
                    public_url=config.public_url,
                    now_epoch=now_s,
                )
                tracked_entry_px = _finite(tracked_snap.get("entry_price"))
                if tracked_entry_px is not None and tracked_entry_px <= 0.0:
                    tracked_entry_px = None
                delta_pct = _compute_directional_pct(tracked_entry_px, cur_px, old_dir)
                hold_duration = _format_duration(now_s - float(tracked_snap["entered_at"]))
                exit_meta: Dict[str, Any] = {
                    "id": f"{sym}:{tf}:exit:{int(now_s * 1000)}:{seq}",
                    "event_type": "exit",
                    "exit_reason": exit_reason,
                    "symbol": sym,
                    "timeframe": tf,
                    "direction": old_dir or None,
                    "setup_rank": None,
                    "confluence_tier": tracked_snap.get("confluence_tier") or None,
                    "setup_archetype": tracked_snap.get("setup_archetype") or None,
                    "dominant_regime": tracked_snap.get("dominant_regime") or None,
                    "entry_price": tracked_entry_px,
                    "exit_price": cur_px,
                    "delta_pct": delta_pct,
                    "peak_pct": tracked_snap.get("peak_pct"),
                    "hold_duration": hold_duration,
                    "ev_atr": tracked_snap.get("ev_atr"),
                    "lcb_atr": tracked_snap.get("lcb_atr"),
                }
                exit_candidates.append(
                    (pos_key, text, markup, f"{sym} {exit_reason} (price_tick)", exit_meta, reply_to_map)
                )

        queued = 0
        tags: List[str] = []
        for pos_key, text, markup, tag, exit_meta, reply_to_map in exit_candidates:
            if not self._dispatch_enqueue(_QueueItem(config, text, markup, exit_meta, reply_to_map)):
                break
            queued += 1
            tags.append(tag)
            with self._lock:
                self._last_enqueued_symbols.appendleft(
                    {
                        "symbol": pos_key[0],
                        "tf": pos_key[1],
                        "stage": "exit",
                        "rank": None,
                        "at": now_iso,
                    }
                )
        if queued > 0:
            logger.info("Telegram price-tick enqueued %d exit alert(s): %s", queued, ", ".join(tags))
        return queued

    def enqueue_transitions(
        self,
        *,
        market: str,
        timeframe: str,
        coins: Sequence[Mapping[str, Any]],
        engine_health: Optional[Mapping[str, Any]] = None,
        rvol_map: Optional[Mapping[str, float]] = None,
        now_epoch: Optional[float] = None,
    ) -> int:
        """Filter, deduplicate, cap, update live positions, and evaluate structural exits."""
        if self._is_pytest_blocked():
            return 0
        mkt = (market or "").strip().lower()
        tf = (timeframe or "").strip().lower()
        if mkt != "crypto":
            return 0

        config = load_telegram_config()
        if not config.enabled:
            self._inc_drop("disabled")
            return 0
        if tf not in config.timeframes:
            self._inc_drop("timeframe")
            return 0

        now_s = time.time() if now_epoch is None else float(now_epoch)
        candle_sec = _candle_seconds(tf)
        min_hold_sec = candle_sec * config.min_hold_candles
        post_exit_cd_sec = (
            float(config.post_exit_cooldown_sec)
            if config.post_exit_cooldown_sec is not None
            else 2.0 * candle_sec
        )
        is_warm = _is_universe_warm(engine_health, config.min_studied_ratio)

        scan_key = (mkt, tf)
        with self._lock:
            scan_count = self._scan_counts.get(scan_key, 0) + 1
            self._scan_counts[scan_key] = scan_count

            # Cold-boot flood guard: suppress alerts on initial warmup scan after restart/reset
            if scan_count < 2:
                self._drop_reasons["cold_boot"] = self._drop_reasons.get("cold_boot", 0) + 1
                for coin in coins:
                    if not isinstance(coin, Mapping):
                        continue
                    sym = str(coin.get("symbol") or "").upper()
                    if not sym:
                        continue
                    fields = _extract_coin_fields(coin)
                    if (
                        fields["is_actionable"]
                        and fields["direction"] in ("long", "short")
                        and fields["setup_rank"] is not None
                        and 1 <= fields["setup_rank"] <= config.max_rank
                    ):
                        self._boot_active_top.add((sym, tf, fields["direction"]))
                return 0

            self._prune_cooldowns(now_s, config.cooldown_sec)
            self._prune_tracked_positions(now_s)

            # Build coin lookup for O(1) live position updates without dropping missing coins
            coin_map: Dict[str, Tuple[Mapping[str, Any], Dict[str, Any]]] = {}
            for coin in coins:
                if not isinstance(coin, Mapping):
                    continue
                sym = str(coin.get("symbol") or "").upper()
                if not sym:
                    continue
                coin_map[sym] = (coin, _extract_coin_fields(coin))

            # Step A: Always update live price/peak/exhaustion/adaptive stop state for tracked positions present in scan
            for (pos_sym, pos_tf), pos in self._tracked_positions.items():
                if pos_tf != tf:
                    continue
                entry_pair = coin_map.get(pos_sym)
                if entry_pair is not None:
                    pos.update_live(entry_pair[1], is_full_scan=True, friction_pct=config.friction_pct)

            # Step B: Entry candidates (blocked cleanly while universe is warming)
            candidates: List[Tuple[int, int, float, str, str, str, Mapping[str, Any], Dict[str, Any]]] = []
            if not is_warm:
                self._drop_reasons["warming"] = self._drop_reasons.get("warming", 0) + 1
            else:
                for sym, (coin, fields) in coin_map.items():
                    self._candidates_seen += 1
                    is_actionable = fields["is_actionable"]
                    cur_dir = fields["direction"]

                    if not is_actionable or cur_dir not in ("long", "short"):
                        for side in ("long", "short"):
                            self._boot_active_top.discard((sym, tf, side))
                    else:
                        opp = "short" if cur_dir == "long" else "long"
                        self._boot_active_top.discard((sym, tf, opp))

                    qual, drop_reason = _evaluate_coin_qualification(
                        coin,
                        config,
                        allow_rank_climb=True,
                    )
                    if qual is None:
                        if drop_reason:
                            self._drop_reasons[drop_reason] = self._drop_reasons.get(drop_reason, 0) + 1
                        continue

                    stage_tier, rank, direction, stage = qual

                    # Hard-block duplicate confirmed entries on already-open same-direction positions
                    # regardless of transition cycling back to "entered", elapsed time, or rank climb.
                    if stage == "confirmed":
                        tracked = self._tracked_positions.get((sym, tf))
                        if tracked is not None and tracked.direction == direction:
                            self._drop_reasons["already_open"] = self._drop_reasons.get("already_open", 0) + 1
                            continue
                        if fields["transition"] == "steady" and (sym, tf, direction) in self._boot_active_top:
                            self._drop_reasons["cold_boot"] = self._drop_reasons.get("cold_boot", 0) + 1
                            continue

                    score = fields["setup_score"] or 0.0
                    candidates.append((stage_tier, rank, -score, sym, direction, stage, coin, fields))

            selected_entries: List[
                Tuple[
                    str,
                    str,
                    str,
                    int,
                    Optional[float],
                    str,
                    Dict[str, Any],
                    Optional[Dict[str, Any]],
                    Dict[str, Any],
                ]
            ] = []
            rotation_exits: List[
                Tuple[Tuple[str, str], str, Dict[str, Any], str, Dict[str, Any], Optional[Dict[str, int]]]
            ] = []
            rotated_syms: set[str] = set()
            if candidates:
                candidates.sort(key=lambda item: (item[0], item[1], item[2], item[3]))
                active_for_tf = sum(1 for (_, p_tf) in self._tracked_positions.keys() if p_tf == tf)
                planned_new_slots: set[str] = set()
                for _, rank, _, sym, direction, stage, coin, fields in candidates:
                    if stage == "confirmed":
                        existing_pos = self._tracked_positions.get((sym, tf))
                        if existing_pos is not None and existing_pos.direction == direction:
                            self._drop_reasons["already_open"] = self._drop_reasons.get("already_open", 0) + 1
                            continue
                        is_flip_existing = existing_pos is not None and existing_pos.direction != direction
                        if (
                            not is_flip_existing
                            and (active_for_tf + len(planned_new_slots)) >= config.max_open_positions
                        ):
                            # Opportunity-cost slot rotation: only if incoming #1-#3 has ev_lcb >= 0.08
                            inc_lcb = _finite(fields.get("lcb_atr"))
                            rotated_key: Optional[Tuple[str, str]] = None
                            if (
                                len(selected_entries) < self._max_per_scan
                                and rank <= _DEFAULT_ROTATE_MAX_RANK
                                and inc_lcb is not None
                                and inc_lcb >= _DEFAULT_ROTATE_MIN_INCOMING_LCB
                            ):
                                weakest_sort: Optional[Tuple[float, float]] = None
                                for rk, rpos in self._tracked_positions.items():
                                    if rk[1] != tf or rk[0] in rotated_syms or rk[0] == sym:
                                        continue
                                    if rpos.phase != "developing":
                                        continue
                                    if (now_s - rpos.entered_at) < (2.0 * candle_sec):
                                        continue
                                    r_peak_atr = rpos._peak_fav_atr()
                                    if r_peak_atr is not None and r_peak_atr >= 1.0:
                                        continue
                                    r_ev = rpos.ev_atr
                                    r_lcb = rpos.lcb_atr
                                    ev_weak = r_ev is not None and r_ev <= _DEFAULT_ROTATE_MAX_SLOT_EV
                                    lcb_gap = r_lcb is not None and (inc_lcb - r_lcb) >= _DEFAULT_ROTATE_MIN_LCB_DELTA
                                    if not (ev_weak or lcb_gap):
                                        continue
                                    cand_sort = (
                                        r_lcb if r_lcb is not None else float("inf"),
                                        r_ev if r_ev is not None else float("inf"),
                                    )
                                    if weakest_sort is None or cand_sort < weakest_sort:
                                        weakest_sort = cand_sort
                                        rotated_key = rk

                            if rotated_key is not None:
                                rpos = self._tracked_positions.pop(rotated_key)
                                self._post_exit_cooldowns[rotated_key] = now_s + post_exit_cd_sec
                                active_for_tf -= 1
                                rotated_syms.add(rotated_key[0])
                                if config.alert_exits:
                                    r_snap = {
                                        "direction": rpos.direction,
                                        "entry_price": rpos.entry_price,
                                        "current_price": rpos.current_price,
                                        "peak_price": rpos.peak_price,
                                        "peak_pct": rpos.peak_pct,
                                        "entered_at": rpos.entered_at,
                                        "setup_rank": rpos.setup_rank,
                                        "confluence_tier": rpos.confluence_tier,
                                        "setup_archetype": rpos.setup_archetype,
                                        "dominant_regime": rpos.dominant_regime,
                                        "last_regime_prob": rpos.last_regime_prob,
                                        "entry_price_source": rpos.entry_price_source,
                                        "ev_atr": rpos.ev_atr,
                                        "lcb_atr": rpos.lcb_atr,
                                    }
                                    r_reply_map = dict(rpos.sent_message_ids) if rpos.sent_message_ids else None
                                    self._history_seq += 1
                                    r_seq = self._history_seq
                                    r_coin: Dict[str, Any] = {
                                        "symbol": rotated_key[0],
                                        "price": rpos.current_price,
                                        "signal_state": {
                                            "dominant_regime": rpos.dominant_regime,
                                            "smoothed_ev": rpos.ev_atr,
                                            "smoothed_ev_lcb": rpos.lcb_atr,
                                        },
                                        "quant": {},
                                    }
                                    r_text, r_markup = format_exit_alert(
                                        coin=r_coin,
                                        timeframe=tf,
                                        tracked=r_snap,
                                        exit_kind="rotated",
                                        lang=config.lang,
                                        public_url=config.public_url,
                                        now_epoch=now_s,
                                    )
                                    r_entry_px = _finite(r_snap.get("entry_price"))
                                    if r_entry_px is not None and r_entry_px <= 0.0:
                                        r_entry_px = None
                                    r_delta = _compute_directional_pct(r_entry_px, rpos.current_price, rpos.direction)
                                    r_meta: Dict[str, Any] = {
                                        "id": f"{rotated_key[0]}:{tf}:exit:{int(now_s * 1000)}:{r_seq}",
                                        "event_type": "exit",
                                        "exit_reason": "rotated",
                                        "symbol": rotated_key[0],
                                        "timeframe": tf,
                                        "direction": rpos.direction or None,
                                        "setup_rank": None,
                                        "confluence_tier": r_snap.get("confluence_tier") or None,
                                        "setup_archetype": r_snap.get("setup_archetype") or None,
                                        "dominant_regime": r_snap.get("dominant_regime") or None,
                                        "entry_price": r_entry_px,
                                        "exit_price": rpos.current_price,
                                        "delta_pct": r_delta,
                                        "peak_pct": r_snap.get("peak_pct"),
                                        "hold_duration": _format_duration(now_s - float(r_snap["entered_at"])),
                                        "ev_atr": r_snap.get("ev_atr"),
                                        "lcb_atr": r_snap.get("lcb_atr"),
                                    }
                                    rotation_exits.append(
                                        (rotated_key, r_text, r_markup, f"{rotated_key[0]} rotated", r_meta, r_reply_map)
                                    )
                            else:
                                self._drop_reasons["max_open"] = self._drop_reasons.get("max_open", 0) + 1
                                continue

                    if len(selected_entries) >= self._max_per_scan:
                        continue

                    pe_expiry = self._post_exit_cooldowns.get((sym, tf))
                    if pe_expiry is not None and now_s < pe_expiry:
                        self.skipped_cooldown_count += 1
                        self._drop_reasons["cooldown"] = self._drop_reasons.get("cooldown", 0) + 1
                        continue

                    cd_key = (sym, tf, direction, stage)
                    prev_ts = self._cooldowns.get(cd_key)
                    if prev_ts is not None and config.cooldown_sec > 0 and (now_s - prev_ts) < float(config.cooldown_sec):
                        self.skipped_cooldown_count += 1
                        self._drop_reasons["cooldown"] = self._drop_reasons.get("cooldown", 0) + 1
                        continue

                    if stage == "confirmed":
                        existing_pos = self._tracked_positions.get((sym, tf))
                        if not (existing_pos is not None and existing_pos.direction != direction):
                            planned_new_slots.add(sym)

                    entry_px = fields["entry_price"]
                    rvol_ratio = rvol_map.get(sym) if rvol_map else None
                    text, markup = format_signal_message(
                        coin=coin,
                        timeframe=tf,
                        stage=stage,
                        direction=direction,
                        engine_health=engine_health,
                        lang=config.lang,
                        public_url=config.public_url,
                        rvol_ratio=rvol_ratio,
                    )
                    history_meta: Optional[Dict[str, Any]] = None
                    if stage == "confirmed":
                        self._history_seq += 1
                        event_type = "flip" if fields["transition"] == "flipped" else "entry"
                        history_meta = {
                            "id": f"{sym}:{tf}:{event_type}:{int(now_s * 1000)}:{self._history_seq}",
                            "event_type": event_type,
                            "symbol": sym,
                            "timeframe": tf,
                            "direction": direction,
                            "setup_rank": rank,
                            "confluence_tier": fields["confluence_tier"] or None,
                            "setup_archetype": fields["setup_archetype"] or None,
                            "dominant_regime": fields["dominant_regime"] or None,
                            "entry_price": entry_px,
                            "exit_price": None,
                            "delta_pct": None,
                            "hold_duration": None,
                            "ev_atr": fields["ev_atr"],
                            "lcb_atr": fields["lcb_atr"],
                        }
                    selected_entries.append(
                        (sym, direction, stage, rank, entry_px, text, markup, history_meta, fields)
                    )

        queued = 0
        confirmed_enqueued_syms = set()
        enqueued_tags: List[str] = []
        now_iso = datetime.fromtimestamp(now_s, tz=timezone.utc).isoformat()
        for r_key, r_text, r_markup, r_tag, r_meta, r_reply_map in rotation_exits:
            if not self._dispatch_enqueue(_QueueItem(config, r_text, r_markup, r_meta, r_reply_map)):
                break
            queued += 1
            enqueued_tags.append(r_tag)
            with self._lock:
                self._last_enqueued_symbols.appendleft(
                    {
                        "symbol": r_key[0],
                        "tf": tf,
                        "stage": "exit",
                        "rank": None,
                        "at": now_iso,
                    }
                )
        if selected_entries:
            for sym, direction, stage, rank, _entry_px, text, markup, history_meta, fields in selected_entries:
                # If a qualifying FLIP reverses an existing tracked position, reply to the old entry message!
                reply_to_map: Optional[Dict[str, int]] = None
                if stage == "confirmed" and fields["transition"] == "flipped":
                    with self._lock:
                        prev_pos = self._tracked_positions.get((sym, tf))
                        if prev_pos is not None and prev_pos.direction != direction and prev_pos.sent_message_ids:
                            reply_to_map = dict(prev_pos.sent_message_ids)

                if not self._dispatch_enqueue(_QueueItem(config, text, markup, history_meta, reply_to_map)):
                    break
                queued += 1
                enqueued_tags.append(f"#{rank} {sym} {direction}/{stage}")
                with self._lock:
                    self._cooldowns[(sym, tf, direction, stage)] = now_s
                    self._last_enqueued_symbols.appendleft(
                        {
                            "symbol": sym,
                            "tf": tf,
                            "stage": stage,
                            "rank": rank,
                            "at": now_iso,
                        }
                    )
                    if stage == "confirmed":
                        existing_pos = self._tracked_positions.get((sym, tf))
                        if existing_pos is not None and existing_pos.direction == direction:
                            self._drop_reasons["already_open"] = self._drop_reasons.get("already_open", 0) + 1
                            continue
                        self._tracked_positions[(sym, tf)] = _TrackedPosition.from_entry(
                            alert_id=history_meta["id"] if history_meta is not None else None,
                            symbol=sym,
                            timeframe=tf,
                            direction=direction,
                            fields=fields,
                            entered_at=now_s,
                            config=config,
                            rank=rank,
                        )
                        self._boot_active_top.discard((sym, tf, direction))
                        confirmed_enqueued_syms.add(sym)

        # Step C: Decoupled structural exit evaluation (strict priority order)
        # Never exit a position that is transiently missing from a partial scan snapshot.
        exit_candidates: List[
            Tuple[Tuple[str, str], str, Dict[str, Any], str, Dict[str, Any], Optional[Dict[str, int]]]
        ] = []
        with self._lock:
            tracked_keys = [k for k in self._tracked_positions.keys() if k[1] == tf]

        for pos_key in tracked_keys:
            sym = pos_key[0]
            if sym in confirmed_enqueued_syms:
                continue
            entry_pair = coin_map.get(sym)
            if entry_pair is None:
                # Transiently missing from partial scan — hold safely!
                continue
            coin, fields = entry_pair

            with self._lock:
                pos = self._tracked_positions.get(pos_key)
                if pos is None:
                    continue

                old_dir = pos.direction
                cur_dir = fields["direction"]
                transition = fields["transition"]
                is_actionable = fields["is_actionable"]
                feed_mismatch = pos.has_price_source_mismatch(fields)
                ev_atr = fields["ev_atr"]
                lcb_atr = fields["lcb_atr"]
                dom_regime = fields["dominant_regime"] or pos.dominant_regime or ""
                peak_fav_atr = pos._peak_fav_atr()

                exit_reason: Optional[str] = None

                # 1. Confirmed Opposite Flip -> exit immediately
                if (
                    cur_dir in ("long", "short")
                    and cur_dir != old_dir
                    and (transition == "flipped" or is_actionable)
                ):
                    exit_reason = "flipped"

                # 2. Price Stop / Breakeven Shield / Exhaustion Trigger (skip on mismatched price_source tick)
                elif not feed_mismatch:
                    exit_reason = pos.evaluate_stop_trigger()

                # 3. Smart Anti-Stuck (developing phase ONLY — NEVER fires on free_roll / runner / climax)
                if exit_reason is None and pos.phase == "developing" and (peak_fav_atr is None or peak_fav_atr < 1.0):
                    elapsed_sec = now_s - pos.entered_at
                    # Safety Comatose Backstop (default 12 candles)
                    if (
                        config.max_stale_candles > 0.0
                        and elapsed_sec >= (config.max_stale_candles * candle_sec)
                        and ev_atr is not None
                        and ev_atr < 0.15
                    ):
                        exit_reason = "thesis_decay"
                    # Quant Thesis Dead: requires elapsed >= 2 candles, warm scan, 3 consecutive scans
                    elif elapsed_sec < max(min_hold_sec, 2.0 * candle_sec):
                        pos.decay_scans = 0
                    else:
                        is_thesis_dead = (
                            (ev_atr is not None and ev_atr <= 0.0)
                            or (dom_regime == "chop" and lcb_atr is not None and lcb_atr < -0.08)
                        )
                        if not is_warm:
                            if is_thesis_dead:
                                self._drop_reasons["warming"] = self._drop_reasons.get("warming", 0) + 1
                        elif is_thesis_dead:
                            pos.decay_scans += 1
                            if pos.decay_scans >= config.exit_confirm_scans:
                                exit_reason = "thesis_decay"
                        else:
                            pos.decay_scans = 0
                elif exit_reason is None and pos.phase != "developing":
                    pos.decay_scans = 0

                if exit_reason is None:
                    continue

                tracked_snap = {
                    "direction": pos.direction,
                    "entry_price": pos.entry_price,
                    "current_price": pos.current_price,
                    "peak_price": pos.peak_price,
                    "peak_pct": pos.peak_pct,
                    "entered_at": pos.entered_at,
                    "setup_rank": pos.setup_rank,
                    "confluence_tier": pos.confluence_tier,
                    "setup_archetype": pos.setup_archetype,
                    "dominant_regime": pos.dominant_regime,
                    "last_regime_prob": pos.last_regime_prob,
                    "entry_price_source": pos.entry_price_source,
                }
                reply_to_map = dict(pos.sent_message_ids) if pos.sent_message_ids else None

                # Remove immediately from active_positions and set timeframe-aware post-exit cooldown
                self._tracked_positions.pop(pos_key, None)
                self._post_exit_cooldowns[pos_key] = now_s + post_exit_cd_sec

                if not config.alert_exits:
                    continue

                self._history_seq += 1
                seq = self._history_seq

            exit_coin = (
                {**coin, "price": _finite(tracked_snap.get("current_price"))}
                if (
                    tracked_snap.get("entry_price_source")
                    and fields.get("price_source")
                    and str(fields["price_source"]).strip().lower()
                    != str(tracked_snap["entry_price_source"]).strip().lower()
                )
                else coin
            )
            text, markup = format_exit_alert(
                coin=exit_coin,
                timeframe=tf,
                tracked=tracked_snap,
                exit_kind=exit_reason,
                lang=config.lang,
                public_url=config.public_url,
                now_epoch=now_s,
            )

            tracked_entry_px = _finite(tracked_snap.get("entry_price"))
            if tracked_entry_px is not None and tracked_entry_px <= 0.0:
                tracked_entry_px = None
            exit_px = _finite(exit_coin.get("price")) if _finite(exit_coin.get("price")) is not None else _finite(tracked_snap.get("current_price"))
            delta_pct = _compute_directional_pct(tracked_entry_px, exit_px, old_dir)
            entered_at_s = _finite(tracked_snap.get("entered_at"))
            hold_duration = _format_duration(now_s - entered_at_s) if entered_at_s is not None else None
            exit_event_type = "exit_flipped" if exit_reason == "flipped" else "exit"

            exit_meta: Dict[str, Any] = {
                "id": f"{sym}:{tf}:{exit_event_type}:{int(now_s * 1000)}:{seq}",
                "event_type": exit_event_type,
                "exit_reason": exit_reason,
                "symbol": sym,
                "timeframe": tf,
                "direction": old_dir or None,
                "setup_rank": None,
                "confluence_tier": tracked_snap.get("confluence_tier") or fields["confluence_tier"] or None,
                "setup_archetype": tracked_snap.get("setup_archetype") or fields["setup_archetype"] or None,
                "dominant_regime": fields["dominant_regime"] or tracked_snap.get("dominant_regime") or None,
                "entry_price": tracked_entry_px,
                "exit_price": exit_px,
                "delta_pct": delta_pct,
                "peak_pct": tracked_snap.get("peak_pct"),
                "hold_duration": hold_duration,
                "ev_atr": fields["ev_atr"],
                "lcb_atr": fields["lcb_atr"],
            }
            exit_candidates.append((pos_key, text, markup, f"{sym} {exit_reason}", exit_meta, reply_to_map))

        for pos_key, text, markup, tag, exit_meta, reply_to_map in exit_candidates:
            if not self._dispatch_enqueue(_QueueItem(config, text, markup, exit_meta, reply_to_map)):
                break
            queued += 1
            enqueued_tags.append(tag)
            with self._lock:
                self._last_enqueued_symbols.appendleft(
                    {
                        "symbol": pos_key[0],
                        "tf": tf,
                        "stage": "exit",
                        "rank": None,
                        "at": now_iso,
                    }
                )

        if queued > 0:
            logger.info("Telegram enqueued %d alert(s) [tf=%s]: %s", queued, tf, ", ".join(enqueued_tags))
        return queued

    async def _send_to_chat(
        self,
        client: httpx.AsyncClient,
        config: TelegramConfig,
        chat_id: str,
        text: str,
        reply_markup: Optional[Dict[str, Any]] = None,
        reply_to_message_id: Optional[int] = None,
    ) -> Tuple[bool, Optional[int], Optional[str]]:
        url = f"{_TELEGRAM_API_BASE}/bot{config.bot_token}/sendMessage"
        payload: Dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if reply_markup is not None:
            payload["reply_markup"] = reply_markup
        if reply_to_message_id is not None and reply_to_message_id > 0:
            payload["reply_to_message_id"] = int(reply_to_message_id)
            payload["allow_sending_without_reply"] = True

        for attempt in range(2):
            try:
                resp = await client.post(url, json=payload, timeout=self._timeout_sec)
            except Exception as exc:
                err = _sanitize_secret(f"{type(exc).__name__}: {exc}", config.bot_token)
                return False, None, err

            if resp.status_code == 429 and attempt == 0:
                retry_after = 2.0
                try:
                    data = resp.json()
                    retry_after = float((data.get("parameters") or {}).get("retry_after") or retry_after)
                except Exception:
                    hdr = resp.headers.get("Retry-After")
                    if hdr:
                        try:
                            retry_after = float(hdr)
                        except ValueError:
                            pass
                await asyncio.sleep(min(max(retry_after, 0.2), _MAX_RETRY_AFTER_SEC))
                continue

            if resp.status_code == 200:
                try:
                    body = resp.json()
                    if isinstance(body, dict) and body.get("ok") is True:
                        msg_id: Optional[int] = None
                        res_obj = body.get("result")
                        if isinstance(res_obj, dict):
                            raw_id = _finite_int(res_obj.get("message_id"))
                            if raw_id is not None and raw_id > 0:
                                msg_id = raw_id
                        return True, msg_id, None
                    desc = str(body.get("description") or "Telegram API ok=false") if isinstance(body, dict) else "Invalid response"
                    return False, None, _sanitize_secret(desc, config.bot_token)
                except Exception:
                    return True, None, None

            detail = f"HTTP {resp.status_code}"
            try:
                body = resp.json()
                if isinstance(body, dict) and body.get("description"):
                    detail = f"HTTP {resp.status_code}: {body['description']}"
            except Exception:
                pass
            return False, None, _sanitize_secret(detail, config.bot_token)

        return False, None, "HTTP 429: retry exhausted"

    async def _deliver_message(
        self,
        config: TelegramConfig,
        text: str,
        reply_markup: Optional[Dict[str, Any]] = None,
        history_meta: Optional[Dict[str, Any]] = None,
        reply_to_map: Optional[Mapping[str, int]] = None,
    ) -> Tuple[int, Optional[str]]:
        if not config.configured:
            return 0, "Telegram credentials not configured"
        client = self._get_client()
        delivered = 0
        last_err: Optional[str] = None
        sent_ids: Dict[str, int] = {}
        for chat_id in config.chat_ids:
            reply_id = reply_to_map.get(str(chat_id)) if reply_to_map else None
            ok, msg_id, err = await self._send_to_chat(
                client,
                config,
                chat_id,
                text,
                reply_markup=reply_markup,
                reply_to_message_id=reply_id,
            )
            if ok:
                delivered += 1
                self.sent_count += 1
                self.last_sent_at = datetime.now(timezone.utc).isoformat()
                if msg_id is not None:
                    sent_ids[str(chat_id)] = int(msg_id)
            else:
                last_err = err
                self.last_error = err
                logger.warning("Telegram dispatch failed: %s", err)

        if delivered > 0:
            sent_ts = self.last_sent_at or datetime.now(timezone.utc).isoformat()
            if history_meta is not None:
                entry = dict(history_meta)
                entry["sent_at"] = sent_ts
                with self._lock:
                    self._sent_history.appendleft(entry)
                    if history_meta.get("event_type") in ("entry", "flip"):
                        pos_key = (
                            str(history_meta.get("symbol") or "").upper(),
                            str(history_meta.get("timeframe") or "").lower(),
                        )
                        existing = self._tracked_positions.get(pos_key)
                        if existing is not None and existing.alert_id == history_meta.get("id"):
                            existing.sent_at = sent_ts
                            if sent_ids:
                                existing.sent_message_ids.update(sent_ids)
            logger.info("Telegram delivered %d/%d message(s)", delivered, len(config.chat_ids))
        elif history_meta is not None and history_meta.get("event_type") in ("entry", "flip"):
            # Roll back tracked position cleanly if the entry alert itself failed delivery
            pos_key = (
                str(history_meta.get("symbol") or "").upper(),
                str(history_meta.get("timeframe") or "").lower(),
            )
            alert_id = history_meta.get("id")
            with self._lock:
                existing = self._tracked_positions.get(pos_key)
                if existing is not None and existing.alert_id == alert_id:
                    self._tracked_positions.pop(pos_key, None)
        return delivered, last_err

    async def _worker_loop(self) -> None:
        assert self._queue is not None
        last_dispatch_mono = 0.0
        while True:
            try:
                item = await self._queue.get()
            except asyncio.CancelledError:
                raise
            try:
                if last_dispatch_mono > 0.0 and self._min_interval_sec > 0.0:
                    elapsed = time.monotonic() - last_dispatch_mono
                    wait_s = self._min_interval_sec - elapsed
                    if wait_s > 0.0:
                        await asyncio.sleep(wait_s)
                await self._deliver_message(
                    item.config,
                    item.text,
                    reply_markup=item.reply_markup,
                    history_meta=item.history_meta,
                    reply_to_map=item.reply_to_map,
                )
                last_dispatch_mono = time.monotonic()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_error = _sanitize_secret(str(exc), item.config.bot_token)
                logger.warning("Telegram worker error: %s", self.last_error)
            finally:
                self._queue.task_done()

    async def send_test_message(self) -> Dict[str, Any]:
        """Send one live connectivity check message to configured Telegram chat IDs."""
        config = load_telegram_config()
        if not config.configured:
            return {
                "ok": False,
                "delivered_count": 0,
                "error": "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not configured",
            }
        now_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        text = (
            "✅ <b>MersadX Quant Screener — Telegram Test</b>\n"
            "✅ اختبار اتصال تنبيهات السكرينر الكمي ناجح.\n"
            f"Timeframes: <code>{html.escape(','.join(config.timeframes))}</code> | "
            f"Max Rank: <code>#{config.max_rank}</code> | "
            f"Min LCB: <code>{config.min_lcb:+.2f}</code> | "
            f"Cooldown: <code>{config.cooldown_sec}s</code>\n"
            f"<i>{html.escape(now_utc)}</i>"
        )
        base = config.public_url
        markup = {
            "inline_keyboard": [
                [{"text": "🔍 Open Screener", "url": f"{base}/screener"}]
            ]
        }
        delivered, err = await self._deliver_message(config, text, reply_markup=markup)
        return {
            "ok": delivered > 0,
            "delivered_count": delivered,
            "error": err if delivered == 0 else None,
        }

    async def send_reset_divider(self) -> bool:
        """Send one clean bilingual divider message when an admin resets the benchmark."""
        if self._is_pytest_blocked():
            return False
        config = load_telegram_config()
        if not config.enabled:
            return False
        text = (
            "🔄 <b>SYSTEM RESET · Clean Benchmark Started</b>\n"
            "🔄 <b>إعادة ضبط النظام · بداية تقييم نظيفة</b>\n"
            "Active signals, cooldowns, and Learned IC Weights reset to baseline. New v2 lifecycle tracking starts now."
        )
        delivered, _ = await self._deliver_message(config, text)
        return delivered > 0

    def reset_state(self) -> Dict[str, Any]:
        """Clear tracked positions, sent history, cooldowns, drop counters, and cold-boot state."""
        if self._queue is not None:
            while not self._queue.empty():
                try:
                    self._queue.get_nowait()
                    self._queue.task_done()
                except Exception:
                    break
        with self._lock:
            prev_positions = len(self._tracked_positions)
            self._tracked_positions.clear()
            self._sent_history.clear()
            self._cooldowns.clear()
            self._post_exit_cooldowns.clear()
            self._boot_active_top.clear()
            self._scan_counts.clear()
            self._last_enqueued_symbols.clear()
            self._drop_reasons = {k: 0 for k in _DROP_REASON_KEYS}
            self._candidates_seen = 0
            self.sent_count = 0
            self.skipped_cooldown_count = 0
            self.last_sent_at = None
            self.last_error = None
            self._reset_epoch = datetime.now(timezone.utc).isoformat()
            epoch = self._reset_epoch
        return {
            "telegram_positions": prev_positions,
            "reset_epoch": epoch,
        }

    def get_history(self, limit: int = _MAX_SENT_HISTORY) -> Dict[str, Any]:
        safe_limit = max(1, min(_MAX_SENT_HISTORY, int(limit or _MAX_SENT_HISTORY)))
        now_s = time.time()
        with self._lock:
            items = [dict(item) for item in list(self._sent_history)[:safe_limit]]
            active_positions = [
                pos.to_active_dict(now_s)
                for pos in self._tracked_positions.values()
            ]
            reset_epoch = self._reset_epoch
        return {
            "items": items,
            "active_positions": active_positions,
            "reset_epoch": reset_epoch,
        }

    def get_status(self) -> Dict[str, Any]:
        config = load_telegram_config()
        with self._lock:
            scans_seen = {f"{mkt}:{tf}": cnt for (mkt, tf), cnt in self._scan_counts.items()}
            drop_reasons = dict(self._drop_reasons)
            candidates_seen = self._candidates_seen
            last_enqueued = list(self._last_enqueued_symbols)
            tracked_count = len(self._tracked_positions)
            skipped_cd = self.skipped_cooldown_count
            reset_epoch = self._reset_epoch
        worker_running = bool(self._worker_task is not None and not self._worker_task.done())
        queue_size = int(self._queue.qsize() if self._queue is not None else 0)
        return {
            "enabled": config.enabled,
            "configured": config.configured,
            "chat_count": len(config.chat_ids),
            "timeframes": list(config.timeframes),
            "directions": list(config.directions),
            "max_rank": config.max_rank,
            "max_open_positions": config.max_open_positions,
            "min_confluence": config.min_confluence,
            "min_lcb": config.min_lcb,
            "max_abs_funding_pct": config.max_abs_funding_pct,
            "max_abs_basis_pct": config.max_abs_basis_pct,
            "min_studied_ratio": config.min_studied_ratio,
            "min_hold_candles": config.min_hold_candles,
            "max_hold_candles": config.max_stale_candles,
            "max_stale_candles": config.max_stale_candles,
            "friction_pct": config.friction_pct,
            "max_chase_atr": config.max_chase_atr,
            "min_friction_mult": config.min_friction_mult,
            "min_mfe_mae_ratio": config.min_mfe_mae_ratio,
            "exit_confirm_scans": config.exit_confirm_scans,
            "include_igniting_building": config.include_igniting_building,
            "alert_exits": config.alert_exits,
            "tracked_positions_count": tracked_count,
            "cooldown_sec": config.cooldown_sec,
            "sent_count": self.sent_count,
            "skipped_cooldown_count": skipped_cd,
            "last_sent_at": self.last_sent_at,
            "last_error": self.last_error,
            "scans_seen": scans_seen,
            "worker_running": worker_running,
            "queue_size": queue_size,
            "candidates_seen": candidates_seen,
            "drop_reasons": drop_reasons,
            "last_enqueued_symbols": last_enqueued,
            "reset_epoch": reset_epoch,
        }

    async def flush(self) -> None:
        await asyncio.sleep(0)
        if self._queue is not None:
            await self._queue.join()

    async def close(self) -> None:
        if self._worker_task is not None and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
        self._worker_task = None
        self._queue = None
        if self._owned_client is not None and not self._owned_client.is_closed:
            await self._owned_client.aclose()
            self._owned_client = None


_default_dispatcher: Optional[TelegramDispatcher] = None


def get_telegram_dispatcher() -> TelegramDispatcher:
    global _default_dispatcher
    if _default_dispatcher is None:
        _default_dispatcher = TelegramDispatcher()
    return _default_dispatcher
