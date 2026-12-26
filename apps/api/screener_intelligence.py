"""Self-calibrating adaptive quant screener engine (pure NumPy / Python, zero hardcoded thresholds).

Core math:
- Dual standardization: per-coin temporal robust Median/MAD Z-score (smooth tanh saturation)
  + cross-sectional live peer rank r_i(t) in [0, 1].
- Unsupervised soft regime inference (simplex summing to 1.0) over {coil, trend, chop, squeeze_stress}.
- Rolling recency-weighted Spearman Rank IC with Empirical Bayes shrinkage toward 0 per regime.
- Vectorized Z-Space Cosine KNN analogue engine with clean masking for missing (None) features,
  Beta-shrunk win probabilities toward 0.50, carry-adjusted EV in ATR units, and inverse-variance
  (precision) combination of IC-model EV and KNN analogue EV.
"""

from __future__ import annotations

import asyncio
import logging
import math
import threading
import time
import weakref
from collections import deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Sequence, Tuple

import numpy as np

from screener_derivatives import (
    DerivativesCollector,
    get_derivatives_collector,
    is_stablecoin_peg_pair,
    is_valid_usdt_perp_symbol,
)
from interactive_priority import yield_to_interactive_chart
from screener_storage import ScreenerStorage, compute_candle_bucket, get_screener_storage

logger = logging.getLogger("mersadx.screener.intelligence")

REGIME_NAMES: Tuple[str, ...] = ("coil", "trend", "chop", "squeeze_stress")

FEATURE_META: Tuple[Tuple[str, str, str], ...] = (
    # Technical structure (8)
    ("atr_pct", "ATR % Volatility", "التذبذب النسبي ATR%"),
    ("atr_percentile", "ATR Self-Percentile", "رتبة التذبذب الذاتية"),
    ("kaufman_efficiency", "Kaufman Efficiency", "كفاءة الحركة الاتجاهية"),
    ("vwap_stretch_atr", "VWAP Stretch (ATR)", "التمدد عن VWAP (ATR)"),
    ("ema20_stretch_atr", "EMA20 Stretch (ATR)", "التمدد عن EMA20 (ATR)"),
    ("rvol_log", "Log Relative Volume", "الحجم النسبي اللوغاريتمي"),
    ("return_autocorr", "Return Autocorrelation", "الارتباط الذاتي للعوائد"),
    ("mtf_alignment", "Multi-Horizon Alignment", "توافق الأطر الزمنية"),
    # Derivatives & positioning (14)
    ("oi_change_1h_pct", "OI Velocity 1h %", "تسارع الفائدة المفتوحة 1س"),
    ("oi_change_4h_pct", "OI Velocity 4h %", "تسارع الفائدة المفتوحة 4س"),
    ("oi_change_24h_pct", "OI Velocity 24h %", "تسارع الفائدة المفتوحة 24س"),
    ("oi_absorption", "Silent OI Absorption", "امتصاص OI الصامت"),
    ("oi_accel_15m", "15m OI Acceleration", "تسارع OI (15د)"),
    ("oi_to_mcap_pct", "OI / Market Cap %", "الفائدة المفتوحة للقيمة السوقية"),
    ("funding_annualized_pct", "Annualized Funding %", "التمويل السنوي %"),
    ("basis_pct", "Perp-Spot Basis %", "فارق العقود عن الفوري %"),
    ("spot_perp_vol_ratio", "Spot / Perp Flow Ratio", "نسبة سيولة الفوري للعقود"),
    ("global_ls_log", "Global L/S (log)", "نسبة الشراء/البيع العامة"),
    ("top_accounts_ls_log", "Top Accounts L/S (log)", "نسبة كبار الحسابات"),
    ("top_positions_ls_log", "Top Positions L/S (log)", "نسبة مراكز الحيتان"),
    ("whale_retail_divergence", "Whale-Retail Divergence", "تباعد الحيتان عن الأفراد"),
    ("taker_bs_log", "Taker Buy/Sell (log)", "نسبة المبادرين شراء/بيع"),
)

FEATURE_NAMES: Tuple[str, ...] = tuple(f[0] for f in FEATURE_META)
FEATURE_INDEX: Dict[str, int] = {name: i for i, name in enumerate(FEATURE_NAMES)}
FEATURE_LABELS: Dict[str, Dict[str, str]] = {
    name: {"label_en": en, "label_ar": ar} for name, en, ar in FEATURE_META
}
N_FEATURES = len(FEATURE_NAMES)

DEFAULT_ANCHOR_SYMBOLS: Tuple[str, ...] = (
    "BTCUSDT",
    "ETHUSDT",
    "SOLUSDT",
    "BNBUSDT",
    "XRPUSDT",
    "DOGEUSDT",
    "AVAXUSDT",
    "LINKUSDT",
)

TIMEFRAME_SECONDS: Dict[str, int] = {
    "15m": 900,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
}

# Statistical shrinkage / numerical stability parameters (not trading cutoffs!)
_EPS = 1e-9
_TANH_SCALE = 2.5
_EB_SHRINK_KAPPA = 40.0
_BETA_PRIOR_STRENGTH = 12.0
_PRIOR_RETURN_VAR_ATR2 = 2.25  # conservative unit-scale ATR return variance when N_eff -> 0
_CI_Z = 1.645  # 95% one-sided lower confidence bound
_MIN_BOOTSTRAP_SAMPLES = 120
_MIN_KNN_OVERLAP = 3
_EWMA_ALPHA = 0.45
_COOLDOWN_SCANS = 3
_COOLDOWN_MAX_SEC = 600.0  # 10 minutes cap, scaled down by timeframe
SCAN_CACHE_TTL_SEC = 150.0  # aligned with 180s bg scan so Screener polls hit cache instantly
SCAN_STALE_MAX_SEC = 600.0  # serve stale snapshot immediately up to 10m while refresh runs

# Rolling full-universe harvester constants ($0 infra, Render 512 MB safe)
ACTIVE_UNIVERSE_MAX = 500  # Matched cleanly to GET /api/v1/screener/intelligence?limit=500
UNIVERSE_REGISTRY_TTL_SEC = 21600.0  # Keep active symbol registry stable across transient exchange switches (6h)
KLINE_CACHE_MAX_BARS = 120
HARVESTER_BATCH_SIZE = 10
HARVESTER_TICK_SEC = 20.0
HARVESTER_CONCURRENCY = 4
HARVESTER_PACING_SEC = 0.08
TIER1_CORE_SIZE = 60
TIER2_LIQUID_SIZE = 50
TIER2_PROMOTE_SIZE = 30
TIER2_PRIORITY_A_TTL_SEC = 600.0  # 10 minutes
TIER2_PRIORITY_B_TTL_SEC = 1500.0  # 25 minutes
TIER2_SWEEP_BATCH_SIZE = 4
TIER2_SWEEP_CONCURRENCY = 4
TIER2_SWEEP_TICK_SEC = 18.0  # gentler 1:3 A/B sweep under Semaphore(4) (Binance itself paced at Semaphore(3))
MAX_EXTRA_SYMBOLS = 30
KLINE_STALE_SEC = 3300.0  # avoid re-fetching identical 1h klines within the same candle window
_BarTuple = Tuple[float, float, float, float, float, float]


def _safe_float(v: Any) -> Optional[float]:
    if v is None:
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _safe_log_pos(v: Any) -> Optional[float]:
    x = _safe_float(v)
    if x is None or x <= 0.0:
        return None
    return math.log(x)


def _resolve_consistent_price(
    deriv: Optional[Dict[str, Any]],
    fallback_close: float,
) -> Tuple[float, str]:
    """Return a deterministic (price, price_source) pair.

    Always prefers the perpetual feed's mark_price (falling back to last_price)
    so consecutive 60s scans never flip between Spot and Perp or across exchanges.
    """
    if isinstance(deriv, dict):
        perp_px = _safe_float(deriv.get("mark_price"))
        if perp_px is None or perp_px <= 0.0:
            perp_px = _safe_float(deriv.get("last_price"))
        if perp_px is not None and perp_px > 0.0:
            explicit_src = str(deriv.get("price_source") or "").strip().lower()
            if explicit_src:
                return perp_px, explicit_src
            ex_src = str(deriv.get("exchange_source") or "").strip().lower()
            if ex_src in ("binance", "bybit", "okx", "hybrid"):
                return perp_px, f"{ex_src}_perp"
            return perp_px, "perp"
    return fallback_close, "spot"


def robust_z_bounded(value: float, history: Sequence[float], scale: float = _TANH_SCALE) -> float:
    """Self-relative Median/MAD Z-score mapped smoothly through tanh(z / scale)."""
    arr = np.asarray([x for x in history if x is not None and math.isfinite(x)], dtype=np.float64)
    if arr.size < 4 or not math.isfinite(value):
        return 0.0
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    sigma = 1.4826 * mad
    if sigma <= _EPS:
        sigma = float(np.std(arr))
    if sigma <= _EPS:
        return 0.0
    z = (value - med) / sigma
    return float(math.tanh(z / scale))


def cross_sectional_ranks(matrix: np.ndarray) -> np.ndarray:
    """Compute column-wise fractional ranks in [0, 1], preserving NaNs."""
    n_rows, n_cols = matrix.shape
    ranks = np.full((n_rows, n_cols), np.nan, dtype=np.float64)
    for j in range(n_cols):
        col = matrix[:, j]
        valid = np.isfinite(col)
        m = int(valid.sum())
        if m == 0:
            continue
        if m == 1:
            ranks[valid, j] = 0.5
            continue
        vals = col[valid]
        order = np.argsort(vals, kind="mergesort")
        sorted_vals = vals[order]
        # Average rank for ties
        r = np.empty(m, dtype=np.float64)
        i = 0
        while i < m:
            k = i
            while k + 1 < m and sorted_vals[k + 1] == sorted_vals[i]:
                k += 1
            avg_r = 0.5 * (i + k)
            r[order[i : k + 1]] = avg_r / (m - 1)
            i = k + 1
        ranks[valid, j] = r
    return ranks


def _average_ranks_1d(vals: np.ndarray) -> np.ndarray:
    """Vectorized average-tie ranking for Spearman correlation."""
    n = vals.size
    order = np.argsort(vals, kind="mergesort")
    sv = vals[order]
    out = np.empty(n, dtype=np.float64)
    i = 0
    while i < n:
        j = i
        while j + 1 < n and sv[j + 1] == sv[i]:
            j += 1
        out[order[i : j + 1]] = 0.5 * (i + j)
        i = j + 1
    return out


def weighted_spearman_ic(
    x: np.ndarray, y: np.ndarray, weights: np.ndarray
) -> Tuple[float, float]:
    """Recency-weighted Spearman rank correlation + effective sample size N_eff."""
    valid = np.isfinite(x) & np.isfinite(y) & np.isfinite(weights) & (weights > 0)
    n = int(valid.sum())
    if n < 6:
        w_sum = float(np.sum(weights[valid])) if n > 0 else 0.0
        w_sq = float(np.sum(weights[valid] ** 2)) if n > 0 else 0.0
        n_eff = (w_sum ** 2 / w_sq) if w_sq > _EPS else 0.0
        return 0.0, n_eff
    xv = x[valid]
    yv = y[valid]
    wv = weights[valid]
    w_sum = float(np.sum(wv))
    w_sq = float(np.sum(wv ** 2))
    n_eff = (w_sum ** 2 / w_sq) if w_sq > _EPS else 0.0
    if n_eff < 3.0:
        return 0.0, n_eff

    rx = _average_ranks_1d(xv)
    ry = _average_ranks_1d(yv)
    mx = float(np.sum(wv * rx) / w_sum)
    my = float(np.sum(wv * ry) / w_sum)
    dx = rx - mx
    dy = ry - my
    cov = float(np.sum(wv * dx * dy))
    vx = float(np.sum(wv * dx * dx))
    vy = float(np.sum(wv * dy * dy))
    denom = math.sqrt(max(vx * vy, 0.0))
    if denom <= _EPS:
        return 0.0, n_eff
    return max(-1.0, min(1.0, cov / denom)), n_eff


def _softmax(logits: np.ndarray, temperature: float = 1.0) -> np.ndarray:
    scaled = logits / max(temperature, 1e-6)
    shifted = scaled - np.max(scaled)
    exps = np.exp(shifted)
    return exps / np.sum(exps)


def infer_soft_regimes(z_dict: Dict[str, Optional[float]]) -> Dict[str, float]:
    """Unsupervised soft regime simplex summing strictly to 1.0 with entries in (0, 1)."""
    def _g(key: str) -> float:
        v = z_dict.get(key)
        return float(v) if (v is not None and math.isfinite(v)) else 0.0

    atr_pct_z = _g("atr_pct")
    atr_perc_z = _g("atr_percentile")
    eff_z = _g("kaufman_efficiency")
    ac_z = _g("return_autocorr")
    mtf_z = _g("mtf_alignment")
    rvol_z = _g("rvol_log")
    oi_1h_z = _g("oi_change_1h_pct")
    oi_4h_z = _g("oi_change_4h_pct")
    funding_z = _g("funding_annualized_pct")
    basis_z = _g("basis_pct")
    div_z = _g("whale_retail_divergence")

    coil_logit = -0.5 * (atr_pct_z + atr_perc_z) + 0.5 * (0.5 * (oi_1h_z + oi_4h_z) + rvol_z)
    trend_logit = eff_z + ac_z + abs(mtf_z)
    chop_logit = -ac_z - eff_z
    # Joint tail stress strictly across available derivatives dimensions (zero fabricated stress)
    available_stress = []
    for k, val in (
        ("funding_annualized_pct", funding_z),
        ("basis_pct", basis_z),
        ("whale_retail_divergence", div_z),
    ):
        if z_dict.get(k) is not None and math.isfinite(val):
            available_stress.append(abs(val))
    squeeze_logit = (sum(available_stress) / len(available_stress)) * 1.4 - 0.35 if available_stress else -0.5

    probs = _softmax(np.asarray([coil_logit, trend_logit, chop_logit, squeeze_logit], dtype=np.float64), temperature=1.0)
    # Guard floating-point strictly into (0, 1) summing to 1.0
    probs = np.clip(probs, 1e-6, 1.0 - 1e-6)
    probs = probs / np.sum(probs)
    return {name: float(probs[i]) for i, name in enumerate(REGIME_NAMES)}


def compute_technical_features_from_bars(
    bars: Sequence[Dict[str, float]],
) -> Optional[Dict[str, Any]]:
    """Compute real continuous structural features + self-relative history from OHLCV bars."""
    n = len(bars)
    if n < 30:
        return None
    closes = np.asarray([float(b["close"]) for b in bars], dtype=np.float64)
    highs = np.asarray([float(b["high"]) for b in bars], dtype=np.float64)
    lows = np.asarray([float(b["low"]) for b in bars], dtype=np.float64)
    vols = np.asarray([float(b.get("volume") or 0.0) for b in bars], dtype=np.float64)
    if not np.all(np.isfinite(closes)) or closes[-1] <= 0:
        return None

    prev_closes = np.concatenate(([closes[0]], closes[:-1]))
    tr = np.maximum(highs - lows, np.maximum(np.abs(highs - prev_closes), np.abs(lows - prev_closes)))

    # Wilder-style EMA ATR(14)
    atr_period = min(14, max(5, n // 4))
    atr_series = np.empty(n, dtype=np.float64)
    atr_series[0] = tr[0]
    alpha_atr = 1.0 / atr_period
    for i in range(1, n):
        atr_series[i] = (1.0 - alpha_atr) * atr_series[i - 1] + alpha_atr * tr[i]
    atr_now = float(atr_series[-1])
    if atr_now <= _EPS:
        return None

    atr_pct_series = (atr_series / np.maximum(closes, _EPS)) * 100.0
    atr_pct_now = float(atr_pct_series[-1])

    # ATR self-percentile over rolling lookback
    look = min(n, 120)
    atr_win = atr_pct_series[-look:]
    atr_percentile = float(np.mean(atr_win <= atr_pct_now))

    # Kaufman Efficiency Ratio (KER) series for self-relative standardization
    er_win = min(14, max(5, n // 5))
    diffs = np.abs(np.diff(closes, prepend=closes[0]))
    er_hist: List[float] = []
    for i in range(er_win, n):
        net = abs(closes[i] - closes[i - er_win])
        path = float(np.sum(diffs[i - er_win + 1 : i + 1]))
        er_hist.append((net / path) if path > _EPS else 0.0)
    ker_now = er_hist[-1] if er_hist else 0.0

    # Rolling VWAP(20) stretch in ATR units
    vw_win = min(20, n)
    typical = (highs + lows + closes) / 3.0
    vol_sum = float(np.sum(vols[-vw_win:]))
    has_vol = vol_sum > _EPS and float(np.median(vols[-look:])) > _EPS
    if has_vol:
        vwap_series = np.empty(n, dtype=np.float64)
        for i in range(n):
            s = max(0, i - vw_win + 1)
            vs = float(np.sum(vols[s : i + 1]))
            vwap_series[i] = float(np.sum(typical[s : i + 1] * vols[s : i + 1]) / vs) if vs > _EPS else closes[i]
        vwap_stretch_series = (closes - vwap_series) / np.maximum(atr_series, _EPS)
        vwap_stretch_now: Optional[float] = float(vwap_stretch_series[-1])
        vwap_stretch_hist: List[float] = vwap_stretch_series[-look:].tolist()
    else:
        vwap_stretch_now = None
        vwap_stretch_hist = []

    # EMA20 stretch in ATR units
    k_ema = 2.0 / 21.0
    ema20 = np.empty(n, dtype=np.float64)
    ema20[0] = closes[0]
    for i in range(1, n):
        ema20[i] = closes[i] * k_ema + ema20[i - 1] * (1.0 - k_ema)
    ema_stretch_series = (closes - ema20) / np.maximum(atr_series, _EPS)
    ema_stretch_now = float(ema_stretch_series[-1])

    # Log relative volume
    if has_vol:
        med_vol = float(np.median(np.maximum(vols[-look:], _EPS)))
        rvol_log_series = np.log(np.maximum(vols[-look:], _EPS) / max(med_vol, _EPS))
        rvol_log_now: Optional[float] = float(rvol_log_series[-1])
        rvol_log_hist: List[float] = rvol_log_series.tolist()
    else:
        rvol_log_now = None
        rvol_log_hist = []

    # Lag-1 return autocorrelation over rolling window
    log_rets = np.diff(np.log(np.maximum(closes, _EPS)))
    ac_win = min(24, max(10, log_rets.size // 2))
    ac_hist: List[float] = []
    for end in range(ac_win + 1, log_rets.size + 1):
        seg = log_rets[end - ac_win : end]
        a = seg[:-1]
        b = seg[1:]
        sa = float(np.std(a))
        sb = float(np.std(b))
        if sa > _EPS and sb > _EPS:
            ac_hist.append(float(np.corrcoef(a, b)[0, 1]))
        else:
            ac_hist.append(0.0)
    ac_now = ac_hist[-1] if ac_hist else 0.0

    # Continuous multi-horizon return alignment (short / medium / long volatility-adjusted returns)
    def _horizon_z(h: int) -> float:
        if log_rets.size < h:
            return 0.0
        cum = float(np.sum(log_rets[-h:]))
        vol = float(np.std(log_rets[-look:])) * math.sqrt(h)
        if vol <= _EPS:
            return 0.0
        return math.tanh((cum / vol) / 2.0)

    mtf_short = _horizon_z(min(4, max(2, log_rets.size // 8)))
    mtf_med = _horizon_z(min(12, max(4, log_rets.size // 4)))
    mtf_long = _horizon_z(min(24, max(8, log_rets.size // 2)))
    mtf_alignment = (mtf_short + mtf_med + mtf_long) / 3.0

    # Build raw dict and self-relative z dict for technical dimensions
    raw: Dict[str, Optional[float]] = {
        "atr_pct": atr_pct_now,
        "atr_percentile": atr_percentile,
        "kaufman_efficiency": ker_now,
        "vwap_stretch_atr": vwap_stretch_now,
        "ema20_stretch_atr": ema_stretch_now,
        "rvol_log": rvol_log_now,
        "return_autocorr": ac_now,
        "mtf_alignment": mtf_alignment,
    }
    z_self: Dict[str, Optional[float]] = {
        "atr_pct": robust_z_bounded(atr_pct_now, atr_win.tolist()),
        "atr_percentile": math.tanh(((atr_percentile - 0.5) * 3.0) / _TANH_SCALE),
        "kaufman_efficiency": robust_z_bounded(ker_now, er_hist),
        "vwap_stretch_atr": robust_z_bounded(vwap_stretch_now, vwap_stretch_hist) if vwap_stretch_now is not None else None,
        "ema20_stretch_atr": robust_z_bounded(ema_stretch_now, ema_stretch_series[-look:].tolist()),
        "rvol_log": robust_z_bounded(rvol_log_now, rvol_log_hist) if rvol_log_now is not None else None,
        "return_autocorr": robust_z_bounded(ac_now, ac_hist),
        "mtf_alignment": mtf_alignment,
    }

    # Raw 1h price change percentage (used by oi_absorption without fabricating values)
    price_change_1h_pct: Optional[float] = None
    if n >= 2:
        # Best effort from closes when bar spacing is ~1h or ~15m
        ts_last = float(bars[-1].get("timestamp") or 0.0)
        ts_prev = float(bars[-2].get("timestamp") or 0.0)
        dt_ms = abs(ts_last - ts_prev)
        if dt_ms > 0:
            # convert seconds to ms if timestamps are epoch seconds
            dt_sec = dt_ms / 1000.0 if dt_ms > 10000 else dt_ms
            if 2400 <= dt_sec <= 4800:
                price_change_1h_pct = float(((closes[-1] - closes[-2]) / max(closes[-2], _EPS)) * 100.0)
            elif 600 <= dt_sec <= 1200 and n >= 5:
                price_change_1h_pct = float(((closes[-1] - closes[-5]) / max(closes[-5], _EPS)) * 100.0)

    # Structural swing low / high over last 16 cached bars (zero extra API calls)
    sw_win = min(16, n)
    swing_low = float(np.min(lows[-sw_win:]))
    swing_high = float(np.max(highs[-sw_win:]))

    return {
        "raw": raw,
        "z_self": z_self,
        "close": float(closes[-1]),
        "atr": atr_now,
        "atr_pct": atr_pct_now,
        "swing_low": swing_low if math.isfinite(swing_low) and swing_low > 0.0 else None,
        "swing_high": swing_high if math.isfinite(swing_high) and swing_high > 0.0 else None,
        "price_change_1h_pct": price_change_1h_pct,
        "price_change_pct": float(((closes[-1] - closes[max(0, n - 25)]) / max(closes[max(0, n - 25)], _EPS)) * 100.0),
        "timestamp": float(bars[-1].get("timestamp") or time.time() * 1000.0),
    }


def compute_oi_absorption(
    oi_change_1h_pct: Optional[float],
    price_change_1h_pct: Optional[float],
    atr_pct: Optional[float],
) -> Optional[float]:
    """Stealth OI buildup while price stays compressed/flat; None when inputs are unavailable."""
    if oi_change_1h_pct is None or price_change_1h_pct is None or atr_pct is None:
        return None
    if not (math.isfinite(oi_change_1h_pct) and math.isfinite(price_change_1h_pct) and math.isfinite(atr_pct)):
        return None
    denom = abs(price_change_1h_pct) + max(atr_pct, 1e-4)
    val = oi_change_1h_pct / denom
    return val if math.isfinite(val) else None


def extract_derivatives_raw(
    deriv_row: Optional[Dict[str, Any]],
    price_change_1h_pct: Optional[float] = None,
    atr_pct: Optional[float] = None,
) -> Dict[str, Optional[float]]:
    if not deriv_row:
        return {}
    oi_1h = _safe_float(deriv_row.get("oi_change_1h_pct"))
    px_1h = price_change_1h_pct if price_change_1h_pct is not None else _safe_float(deriv_row.get("price_change_1h_pct"))
    oi_abs = compute_oi_absorption(oi_1h, px_1h, atr_pct)
    oi_accel = _safe_float(deriv_row.get("oi_accel_15m"))
    return {
        "oi_change_1h_pct": oi_1h,
        "oi_change_4h_pct": _safe_float(deriv_row.get("oi_change_4h_pct")),
        "oi_change_24h_pct": _safe_float(deriv_row.get("oi_change_24h_pct")),
        "oi_absorption": oi_abs,
        "oi_accel_15m": oi_accel,
        "oi_to_mcap_pct": _safe_float(deriv_row.get("oi_to_mcap_pct")),
        "funding_annualized_pct": _safe_float(deriv_row.get("funding_annualized_pct")),
        "basis_pct": _safe_float(deriv_row.get("basis_pct")),
        "spot_perp_vol_ratio": _safe_float(deriv_row.get("spot_perp_vol_ratio")),
        "global_ls_log": _safe_log_pos(deriv_row.get("global_ls_ratio")),
        "top_accounts_ls_log": _safe_log_pos(deriv_row.get("top_accounts_ls_ratio")),
        "top_positions_ls_log": _safe_log_pos(deriv_row.get("top_positions_ls_ratio")),
        "whale_retail_divergence": _safe_float(deriv_row.get("whale_retail_divergence")),
        "taker_bs_log": _safe_log_pos(deriv_row.get("taker_buy_sell_ratio")),
    }


def dict_to_vector(d: Dict[str, Optional[float]]) -> np.ndarray:
    vec = np.full(N_FEATURES, np.nan, dtype=np.float64)
    for i, name in enumerate(FEATURE_NAMES):
        val = d.get(name)
        if val is not None:
            try:
                f = float(val)
                if math.isfinite(f):
                    vec[i] = f
            except (TypeError, ValueError):
                pass
    return vec


def vector_to_dict(vec: np.ndarray) -> Dict[str, Optional[float]]:
    return {
        name: (round(float(vec[i]), 6) if math.isfinite(vec[i]) else None)
        for i, name in enumerate(FEATURE_NAMES)
    }


def fit_regime_ic_weights(
    z_matrix: np.ndarray,
    regime_matrix: np.ndarray,
    y_targets: np.ndarray,
    ages_hours: np.ndarray,
    half_life_hours: float = 240.0,
    kappa: float = _EB_SHRINK_KAPPA,
) -> Dict[str, Any]:
    """Compute recency-weighted, regime-conditioned Spearman Rank IC with Empirical Bayes shrinkage."""
    n_samples = z_matrix.shape[0]
    ic_weights: Dict[str, Dict[str, float]] = {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES}
    effective_n: Dict[str, float] = {m: 0.0 for m in REGIME_NAMES}
    effective_n["global"] = 0.0

    if n_samples == 0:
        return {
            "ic_weights": ic_weights,
            "effective_n": effective_n,
            "sample_count": 0,
            "target_std_atr": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
        }

    recency = np.exp(-math.log(2.0) * np.maximum(ages_hours, 0.0) / max(half_life_hours, 1.0))
    valid_y = np.isfinite(y_targets)
    if int(valid_y.sum()) == 0:
        return {
            "ic_weights": ic_weights,
            "effective_n": effective_n,
            "sample_count": 0,
            "target_std_atr": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
        }

    wy = recency[valid_y]
    w_sum = float(np.sum(wy))
    w_sq = float(np.sum(wy ** 2))
    effective_n["global"] = round((w_sum ** 2 / w_sq) if w_sq > _EPS else 0.0, 2)
    target_std = float(np.std(y_targets[valid_y]))
    if not math.isfinite(target_std) or target_std <= _EPS:
        target_std = math.sqrt(_PRIOR_RETURN_VAR_ATR2)

    for m_idx, m_name in enumerate(REGIME_NAMES):
        reg_w = np.clip(regime_matrix[:, m_idx], 0.0, 1.0)
        comb_w = recency * reg_w
        valid_rw = comb_w[valid_y]
        ws = float(np.sum(valid_rw))
        wq = float(np.sum(valid_rw ** 2))
        n_eff_reg = (ws ** 2 / wq) if wq > _EPS else 0.0
        effective_n[m_name] = round(n_eff_reg, 2)
        for f_idx, f_name in enumerate(FEATURE_NAMES):
            ic, n_eff_f = weighted_spearman_ic(z_matrix[:, f_idx], y_targets, comb_w)
            shrink = n_eff_f / (n_eff_f + kappa) if (n_eff_f + kappa) > _EPS else 0.0
            ic_weights[m_name][f_name] = round(float(shrink * ic), 6)

    return {
        "ic_weights": ic_weights,
        "effective_n": effective_n,
        "sample_count": int(valid_y.sum()),
        "target_std_atr": float(target_std),
    }


def evaluate_knn_analogue(
    query_z: np.ndarray,
    hist_z: np.ndarray,
    hist_y: np.ndarray,
    hist_mfe: np.ndarray,
    hist_mae: np.ndarray,
    hist_ages_hours: np.ndarray,
    carry_atr_long: float = 0.0,
    half_life_hours: float = 360.0,
    top_k: int = 80,
    sim_temp: float = 4.0,
) -> Dict[str, Any]:
    """Vectorized masked Z-space cosine KNN analogue evaluation with zero NaN propagation."""
    n_hist = hist_z.shape[0]
    if n_hist == 0 or hist_y.size == 0:
        return {
            "effective_neighbors": 0.0,
            "win_prob_long": 0.5,
            "win_prob_short": 0.5,
            "expected_mfe_atr": None,
            "expected_mae_atr": None,
            "ev_long_atr": -carry_atr_long,
            "ev_short_atr": carry_atr_long,
            "ev_var_long": _PRIOR_RETURN_VAR_ATR2,
            "ev_var_short": _PRIOR_RETURN_VAR_ATR2,
            "ev_std_err": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "confidence": 0.0,
            "matched_count": 0,
            "top_similarity": 0.0,
        }

    valid_y = np.isfinite(hist_y)
    q_mask = np.isfinite(query_z)
    if int(valid_y.sum()) == 0 or int(q_mask.sum()) < _MIN_KNN_OVERLAP:
        return {
            "effective_neighbors": 0.0,
            "win_prob_long": 0.5,
            "win_prob_short": 0.5,
            "expected_mfe_atr": None,
            "expected_mae_atr": None,
            "ev_long_atr": -carry_atr_long,
            "ev_short_atr": carry_atr_long,
            "ev_var_long": _PRIOR_RETURN_VAR_ATR2,
            "ev_var_short": _PRIOR_RETURN_VAR_ATR2,
            "ev_std_err": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "confidence": 0.0,
            "matched_count": 0,
            "top_similarity": 0.0,
        }

    hz = hist_z[valid_y]
    hy = hist_y[valid_y]
    hmfe = hist_mfe[valid_y] if hist_mfe.size == hist_z.shape[0] else np.maximum(hy, 0.0)
    hmae = hist_mae[valid_y] if hist_mae.size == hist_z.shape[0] else np.minimum(hy, 0.0)
    hages = hist_ages_hours[valid_y] if hist_ages_hours.size == hist_z.shape[0] else np.zeros(hy.size)

    # Mask missing dimensions cleanly per pair (zero NaN propagation)
    q_safe = np.where(q_mask, query_z, 0.0)
    q_sq = q_safe ** 2
    h_mask = np.isfinite(hz)
    h_safe = np.where(h_mask, hz, 0.0)
    h_sq = h_safe ** 2

    dot = h_safe @ q_safe
    norm_h_sq = h_sq @ q_mask.astype(np.float64)
    norm_q_sq = h_mask.astype(np.float64) @ q_sq
    denom = np.sqrt(np.maximum(norm_h_sq * norm_q_sq, 0.0))

    overlap_counts = h_mask.astype(np.float64) @ q_mask.astype(np.float64)
    has_overlap = overlap_counts >= float(_MIN_KNN_OVERLAP)
    # Initialize invalid / insufficient-overlap rows to -2.0 so they never displace
    # valid overlapping rows whose cosine similarity happens to be negative.
    sims = np.full(hy.size, -2.0, dtype=np.float64)
    ok = has_overlap & (denom > _EPS)
    sims[ok] = np.clip(dot[ok] / denom[ok], -1.0, 1.0)

    valid_idx = np.where(ok)[0]
    if valid_idx.size == 0:
        return {
            "effective_neighbors": 0.0,
            "win_prob_long": 0.5,
            "win_prob_short": 0.5,
            "expected_mfe_atr": None,
            "expected_mae_atr": None,
            "ev_long_atr": -carry_atr_long,
            "ev_short_atr": carry_atr_long,
            "ev_var_long": _PRIOR_RETURN_VAR_ATR2,
            "ev_var_short": _PRIOR_RETURN_VAR_ATR2,
            "ev_std_err": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "confidence": 0.0,
            "matched_count": 0,
            "top_similarity": 0.0,
        }

    # Keep top_k nearest VALID overlapping analogues
    k = min(top_k, valid_idx.size)
    if k < valid_idx.size:
        valid_sims = sims[valid_idx]
        part = np.argpartition(valid_sims, -k)[-k:]
        idx = valid_idx[part]
    else:
        idx = valid_idx

    s_top = sims[idx]
    y_top = hy[idx]
    mfe_top = np.where(np.isfinite(hmfe[idx]), hmfe[idx], np.maximum(y_top, 0.0))
    mae_top = np.where(np.isfinite(hmae[idx]), hmae[idx], np.minimum(y_top, 0.0))
    age_top = np.maximum(hages[idx], 0.0)

    # Similarity kernel * recency decay
    rec_w = np.exp(-math.log(2.0) * age_top / max(half_life_hours, 1.0))
    max_s = float(np.max(s_top))
    kernel_w = np.exp(sim_temp * (s_top - max_s)) * rec_w
    w_sum = float(np.sum(kernel_w))
    w_sq = float(np.sum(kernel_w ** 2))
    if w_sum <= _EPS or w_sq <= _EPS:
        return {
            "effective_neighbors": 0.0,
            "win_prob_long": 0.5,
            "win_prob_short": 0.5,
            "expected_mfe_atr": None,
            "expected_mae_atr": None,
            "ev_long_atr": -carry_atr_long,
            "ev_short_atr": carry_atr_long,
            "ev_var_long": _PRIOR_RETURN_VAR_ATR2,
            "ev_var_short": _PRIOR_RETURN_VAR_ATR2,
            "ev_std_err": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "confidence": 0.0,
            "matched_count": int(valid_idx.size),
            "top_similarity": round(max_s, 4),
        }

    n_eff = (w_sum ** 2) / w_sq
    if n_eff < 1.0:
        return {
            "effective_neighbors": round(float(n_eff), 2),
            "win_prob_long": 0.5,
            "win_prob_short": 0.5,
            "expected_mfe_atr": None,
            "expected_mae_atr": None,
            "ev_long_atr": -carry_atr_long,
            "ev_short_atr": carry_atr_long,
            "ev_var_long": _PRIOR_RETURN_VAR_ATR2,
            "ev_var_short": _PRIOR_RETURN_VAR_ATR2,
            "ev_std_err": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "confidence": 0.0,
            "matched_count": int(valid_idx.size),
            "top_similarity": round(max_s, 4),
        }

    norm_w = kernel_w / w_sum

    # Beta-shrunk win probabilities toward 0.50 when N_eff is small
    alpha0 = _BETA_PRIOR_STRENGTH
    beta0 = _BETA_PRIOR_STRENGTH
    long_wins_eff = float(np.sum(norm_w * (y_top > 0.0).astype(np.float64))) * n_eff
    short_wins_eff = float(np.sum(norm_w * (y_top < 0.0).astype(np.float64))) * n_eff
    win_prob_long = (alpha0 + long_wins_eff) / (alpha0 + beta0 + n_eff)
    win_prob_short = (alpha0 + short_wins_eff) / (alpha0 + beta0 + n_eff)

    # Empirical-Bayes shrunk mean return & conservative variance for small N_eff
    raw_mean_y = float(np.sum(norm_w * y_top))
    shrink_ev = n_eff / (n_eff + _BETA_PRIOR_STRENGTH)
    shrunk_mean_y = shrink_ev * raw_mean_y

    ev_long = shrunk_mean_y - carry_atr_long
    ev_short = -shrunk_mean_y + carry_atr_long

    sample_var = float(np.sum(norm_w * ((y_top - raw_mean_y) ** 2)))
    # Blend sample variance with prior variance so small N_eff keeps EV SE wide (ev_lcb <= 0)
    post_var = ((n_eff * sample_var) + (_BETA_PRIOR_STRENGTH * _PRIOR_RETURN_VAR_ATR2)) / (
        n_eff + _BETA_PRIOR_STRENGTH
    )
    se = math.sqrt(max(post_var, 1e-6) / max(n_eff, 0.25))

    mfe_exp = float(np.sum(norm_w * mfe_top)) * shrink_ev
    mae_exp = float(np.sum(norm_w * mae_top)) * shrink_ev
    confidence = n_eff / (n_eff + _EB_SHRINK_KAPPA)

    return {
        "effective_neighbors": round(float(n_eff), 2),
        "win_prob_long": round(float(win_prob_long), 4),
        "win_prob_short": round(float(win_prob_short), 4),
        "expected_mfe_atr": round(float(mfe_exp), 4),
        "expected_mae_atr": round(float(mae_exp), 4),
        "ev_long_atr": round(float(ev_long), 4),
        "ev_short_atr": round(float(ev_short), 4),
        "ev_var_long": float(se ** 2),
        "ev_var_short": float(se ** 2),
        "ev_std_err": round(float(se), 4),
        "confidence": round(float(confidence), 4),
        "matched_count": int(valid_idx.size),
        "top_similarity": round(max_s, 4),
    }


def precision_blend_ev(
    ev_ic: float, var_ic: float, ev_knn: float, var_knn: float
) -> Tuple[float, float]:
    """Inverse-variance (precision) weighting of IC-model EV and KNN analogue EV."""
    p_ic = 1.0 / max(var_ic, 1e-6)
    p_knn = 1.0 / max(var_knn, 1e-6)
    p_tot = p_ic + p_knn
    blended_ev = (p_ic * ev_ic + p_knn * ev_knn) / p_tot
    blended_se = math.sqrt(1.0 / p_tot)
    return float(blended_ev), float(blended_se)


def _snapshot_rows_to_arrays(
    rows: Sequence[Dict[str, Any]],
    target_key: str = "y_4h",
    now_epoch: Optional[float] = None,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    now_s = time.time() if now_epoch is None else now_epoch
    n = len(rows)
    z_mat = np.full((n, N_FEATURES), np.nan, dtype=np.float64)
    reg_mat = np.full((n, len(REGIME_NAMES)), 0.25, dtype=np.float64)
    y_arr = np.full(n, np.nan, dtype=np.float64)
    mfe_arr = np.full(n, np.nan, dtype=np.float64)
    mae_arr = np.full(n, np.nan, dtype=np.float64)
    ages = np.zeros(n, dtype=np.float64)

    for i, row in enumerate(rows):
        zv = row.get("z_vector") or {}
        if isinstance(zv, dict):
            for f_name, val in zv.items():
                idx = FEATURE_INDEX.get(f_name)
                if idx is not None and val is not None:
                    f = _safe_float(val)
                    if f is not None:
                        z_mat[i, idx] = f
        rp = row.get("regime_probs") or {}
        if isinstance(rp, dict) and rp:
            vals = np.asarray([max(0.0, float(rp.get(m) or 0.0)) for m in REGIME_NAMES], dtype=np.float64)
            s = float(np.sum(vals))
            if s > _EPS:
                reg_mat[i, :] = vals / s
        y_val = _safe_float(row.get(target_key))
        if y_val is not None:
            y_arr[i] = y_val
        mfe_v = _safe_float(row.get("mfe_4h"))
        mae_v = _safe_float(row.get("mae_4h"))
        if mfe_v is not None:
            mfe_arr[i] = mfe_v
        if mae_v is not None:
            mae_arr[i] = mae_v
        ts_raw = row.get("created_at")
        if ts_raw:
            try:
                dt = datetime.fromisoformat(str(ts_raw).replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                ages[i] = max(0.0, (now_s - dt.timestamp()) / 3600.0)
            except ValueError:
                pass
    return z_mat, reg_mat, y_arr, mfe_arr, mae_arr, ages


def build_bootstrap_snapshots_from_bars(
    symbol: str,
    timeframe: str,
    bars: Sequence[Dict[str, float]],
    funding_hourly_map: Optional[Dict[int, float]] = None,
    market: str = "crypto",
    step: int = 2,
) -> List[Dict[str, Any]]:
    """Generate true forward ATR-normalized outcome snapshots from historical klines + funding."""
    n = len(bars)
    if n < 80:
        return []
    tf_sec = TIMEFRAME_SECONDS.get(timeframe, 3600)
    h_1h = max(1, round(3600 / tf_sec))
    h_4h = max(1, round(14400 / tf_sec))
    h_12h = max(1, round(43200 / tf_sec))
    h_24h = max(1, round(86400 / tf_sec))
    max_h = h_24h

    snapshots: List[Dict[str, Any]] = []
    start_idx = 50
    end_idx = n - h_4h - 1
    for i in range(start_idx, max(start_idx, end_idx), step):
        window = bars[max(0, i - 120) : i + 1]
        feats = compute_technical_features_from_bars(window)
        if feats is None:
            continue
        entry_px = feats["close"]
        entry_atr = feats["atr"]
        if entry_px <= 0 or entry_atr <= _EPS:
            continue

        z_vec = dict(feats["z_self"])
        ts_ms = float(bars[i].get("timestamp") or 0.0)
        ts_sec = ts_ms / 1000.0 if ts_ms > 1e11 else ts_ms
        fr_hr: Optional[float] = None
        if funding_hourly_map and ts_sec > 0:
            bucket = int(ts_sec // 3600) * 3600
            fr_hr = funding_hourly_map.get(bucket)
            if fr_hr is not None:
                ann = fr_hr * 24.0 * 365.0 * 100.0
                z_vec["funding_annualized_pct"] = math.tanh(ann / 50.0)

        def _fwd_y(offset: int) -> Optional[float]:
            if i + offset >= n:
                return None
            c_fwd = float(bars[i + offset]["close"])
            return round((c_fwd - entry_px) / entry_atr, 5)

        fwd_4_slice = bars[i + 1 : min(n, i + h_4h + 1)]
        if not fwd_4_slice:
            continue
        mfe_4 = round((max(float(b["high"]) for b in fwd_4_slice) - entry_px) / entry_atr, 5)
        mae_4 = round((min(float(b["low"]) for b in fwd_4_slice) - entry_px) / entry_atr, 5)

        reg_probs = infer_soft_regimes(z_vec)
        created_iso = datetime.fromtimestamp(ts_sec if ts_sec > 0 else time.time(), tz=timezone.utc).isoformat()
        resolved_iso = (
            datetime.fromtimestamp(ts_sec + min(max_h, n - 1 - i) * tf_sec, tz=timezone.utc).isoformat()
            if ts_sec > 0
            else datetime.now(timezone.utc).isoformat()
        )
        snapshots.append(
            {
                "symbol": symbol.upper(),
                "timeframe": timeframe,
                "market": market,
                "z_vector": z_vec,
                "regime_probs": reg_probs,
                "entry_price": entry_px,
                "entry_atr": entry_atr,
                "funding_rate_hourly": fr_hr,
                "y_1h": _fwd_y(h_1h),
                "y_4h": _fwd_y(h_4h),
                "y_12h": _fwd_y(h_12h),
                "y_24h": _fwd_y(h_24h),
                "mfe_4h": mfe_4,
                "mae_4h": mae_4,
                "resolved_at": resolved_iso,
                "created_at": created_iso,
            }
        )
    return snapshots


class AdaptiveScreenerEngine:
    """Orchestrates feature extraction, IC/KNN scoring, shadow logging, and background bootstrap."""

    def __init__(
        self,
        collector: Optional[DerivativesCollector] = None,
        storage: Optional[ScreenerStorage] = None,
    ) -> None:
        self.collector = collector or get_derivatives_collector()
        self.storage = storage or get_screener_storage()
        self._state_lock = threading.RLock()
        self._reset_generation: int = 0
        self._scan_locks_by_loop: weakref.WeakKeyDictionary[
            asyncio.AbstractEventLoop, Dict[Tuple[str, str], asyncio.Lock]
        ] = weakref.WeakKeyDictionary()
        self._last_snapshot_bucket: Dict[str, int] = {}
        self._prev_state: Dict[Tuple[str, str, str], Dict[str, Any]] = {}  # (market, timeframe, symbol) -> state machine dict
        self._last_rank_cache: Dict[Tuple[str, str], Dict[str, Optional[int]]] = {}  # (market, timeframe) -> {symbol: setup_rank}
        self._ic_cache: Dict[str, Dict[str, Any]] = {}
        self._scan_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._stale_scan_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._scan_cache_limit: Dict[str, int] = {}
        self._refresh_tasks_by_loop: weakref.WeakKeyDictionary[
            asyncio.AbstractEventLoop, Dict[Tuple[str, str], asyncio.Task[Any]]
        ] = weakref.WeakKeyDictionary()
        self._bootstrap_task: Optional[asyncio.Task] = None
        self._harvester_task: Optional[asyncio.Task] = None
        self._bootstrap_done: bool = False

        # Compact rolling full-universe 1h kline ring buffer (~3 MB RAM for 450 coins x 120 bars)
        self._kline_cache: Dict[str, Deque[_BarTuple]] = {}
        self._kline_fetched_at: Dict[str, float] = {}
        self._universe_symbols: List[str] = []
        self._universe_registry: Dict[str, Tuple[float, float]] = {}  # symbol -> (last_seen_epoch, last_perp_vol)
        self._extra_symbols: Dict[str, float] = {}
        self._fast_track_queue: List[str] = []
        self._fast_track_set: set[str] = set()
        self._last_fast_track_epoch: float = 0.0
        self._last_midcap_ev_top: List[str] = []
        self._last_actionable_symbols: List[str] = []
        self._last_building_symbols: List[str] = []
        self._sweep_cursor: int = 0
        self._tier2_sweep_cursor_a: int = 0
        self._tier2_sweep_cursor_b: int = 0
        self._tier2_turn_idx: int = 0  # 1:3 schedule: 0=Priority A, 1/2/3=Priority B
        self._tier2_sweeper_task: Optional[asyncio.Task] = None
        self._harvester_running: bool = False
        self._harvester_stop_event: Optional[asyncio.Event] = None

    @property
    def _tier2_prefer_b(self) -> bool:
        return (self._tier2_turn_idx % 4) != 0

    @_tier2_prefer_b.setter
    def _tier2_prefer_b(self, value: bool) -> None:
        self._tier2_turn_idx = 1 if value else 0

    def _horizon_key(self, timeframe: str) -> str:
        return {"15m": "y_1h", "1h": "y_4h", "4h": "y_12h", "1d": "y_24h"}.get(timeframe, "y_4h")

    def _horizon_hours(self, timeframe: str) -> float:
        return {"15m": 1.0, "1h": 4.0, "4h": 12.0, "1d": 24.0}.get(timeframe, 4.0)

    @staticmethod
    def _bars_to_ring(bars: Sequence[Dict[str, float]]) -> Deque[_BarTuple]:
        dq: Deque[_BarTuple] = deque(maxlen=KLINE_CACHE_MAX_BARS)
        for b in bars[-KLINE_CACHE_MAX_BARS:]:
            try:
                dq.append(
                    (
                        float(b.get("timestamp") or 0.0),
                        float(b.get("open") or 0.0),
                        float(b.get("high") or 0.0),
                        float(b.get("low") or 0.0),
                        float(b.get("close") or 0.0),
                        float(b.get("volume") or 0.0),
                    )
                )
            except (TypeError, ValueError):
                continue
        return dq

    @staticmethod
    def _ring_to_bars(dq: Deque[_BarTuple]) -> List[Dict[str, float]]:
        return [
            {
                "timestamp": t[0],
                "open": t[1],
                "high": t[2],
                "low": t[3],
                "close": t[4],
                "volume": t[5],
            }
            for t in dq
        ]

    def store_bars_in_cache(self, symbol: str, bars: Sequence[Dict[str, float]], now_epoch: Optional[float] = None) -> None:
        sym = (symbol or "").strip().upper()
        if not sym or len(bars) < 30:
            return
        self._kline_cache[sym] = self._bars_to_ring(bars)
        self._kline_fetched_at[sym] = time.time() if now_epoch is None else now_epoch

    def register_extra_symbols(self, symbols: Optional[Sequence[str]]) -> None:
        if not symbols:
            return
        now_m = time.monotonic()
        for raw in symbols:
            sym = (raw or "").strip().upper()
            if not sym or len(sym) > 32 or ".." in sym:
                continue
            self._extra_symbols[sym] = now_m
        if len(self._extra_symbols) > MAX_EXTRA_SYMBOLS:
            # Keep the most recently requested symbols
            keep = sorted(self._extra_symbols.items(), key=lambda kv: kv[1], reverse=True)[:MAX_EXTRA_SYMBOLS]
            self._extra_symbols = dict(keep)

    def _update_active_universe(
        self,
        bulk_map: Dict[str, Dict[str, Any]],
        now_ts: Optional[float] = None,
    ) -> List[str]:
        """Filter & stabilize active tradable crypto USDT perps (non-zero vol & OI, capped at ACTIVE_UNIVERSE_MAX)."""
        now_s = time.time() if now_ts is None else now_ts
        for sym, row in bulk_map.items():
            if not is_valid_usdt_perp_symbol(sym):
                continue
            vol = _safe_float(row.get("perp_volume_24h_usd"))
            if vol is None or vol <= 0.0:
                continue
            oi = _safe_float(row.get("open_interest_usd"))
            ex_src = str(row.get("exchange_source") or "").lower()
            # Require non-zero OI when OI is supplied (or always on Bybit/OKX bulk feeds)
            if oi is not None and oi <= 0.0:
                continue
            if oi is None and ex_src in ("bybit", "okx"):
                continue
            self._universe_registry[sym] = (now_s, vol)

        # Prune stale or newly invalidated entries from the merged registry
        expired = [
            s
            for s, (seen_at, _) in self._universe_registry.items()
            if (now_s - seen_at) > UNIVERSE_REGISTRY_TTL_SEC or not is_valid_usdt_perp_symbol(s)
        ]
        for s in expired:
            self._universe_registry.pop(s, None)

        # Order by latest known volume desc and cap cleanly to match API limit=500
        ordered = sorted(
            self._universe_registry.keys(),
            key=lambda s: (
                float((bulk_map.get(s) or {}).get("perp_volume_24h_usd") or self._universe_registry[s][1]),
                s,
            ),
            reverse=True,
        )[:ACTIVE_UNIVERSE_MAX]

        self._universe_symbols = ordered
        return ordered

    def get_universe_coverage(self) -> Dict[str, int]:
        if self._universe_symbols:
            universe_set = set(self._universe_symbols)
            studied = sum(1 for s in universe_set if len(self._kline_cache.get(s) or ()) >= 30)
            total = len(self._universe_symbols)
            full_ls = (
                self.collector.count_fresh_full_ls(self._universe_symbols)
                if hasattr(self.collector, "count_fresh_full_ls")
                else 0
            )
            ls_studied = (
                self.collector.count_fresh_ls(self._universe_symbols)
                if hasattr(self.collector, "count_fresh_ls")
                else full_ls
            )
        else:
            studied = sum(1 for dq in self._kline_cache.values() if len(dq) >= 30)
            total = studied
            full_ls = (
                self.collector.count_fresh_full_ls()
                if hasattr(self.collector, "count_fresh_full_ls")
                else 0
            )
            ls_studied = (
                self.collector.count_fresh_ls()
                if hasattr(self.collector, "count_fresh_ls")
                else full_ls
            )
        return {
            "universe_total": total,
            "universe_studied": min(studied, total),
            "full_ls_studied": min(full_ls, total) if total > 0 else full_ls,
            "ls_studied": min(ls_studied, total) if total > 0 else ls_studied,
            "fast_tracked_count": len(self._fast_track_queue),
        }

    def refresh_anomaly_fast_track(
        self,
        bulk_map: Dict[str, Dict[str, Any]],
        sorted_symbols: Optional[Sequence[str]] = None,
        core_size: int = TIER1_CORE_SIZE,
        top_k: int = TIER2_PROMOTE_SIZE,
        now_ts: Optional[float] = None,
    ) -> List[str]:
        """Priority Tier 0: 45s cross-sectional bulk anomaly detector (0 extra HTTP calls)."""
        now_s = time.time() if now_ts is None else now_ts
        if sorted_symbols is not None:
            ordered = [s for s in sorted_symbols if is_valid_usdt_perp_symbol(s) and s in bulk_map]
            self._universe_symbols = [s for s in sorted_symbols if is_valid_usdt_perp_symbol(s)][:ACTIVE_UNIVERSE_MAX]
        else:
            merged_ordered = self._update_active_universe(bulk_map, now_ts=now_s)
            ordered = [s for s in merged_ordered if s in bulk_map]
        midcaps = ordered[core_size:]
        if not midcaps:
            self._fast_track_queue = []
            self._fast_track_set = set()
            self._last_fast_track_epoch = now_s
            return []
        # Collect 4 cross-sectional signals across ALL active perps (ranks #1..#N)
        n_all = len(ordered)
        oi_15m_arr = np.full(n_all, np.nan, dtype=np.float64)
        abs_arr = np.full(n_all, np.nan, dtype=np.float64)
        bf_shift_arr = np.full(n_all, np.nan, dtype=np.float64)
        vol_acc_arr = np.full(n_all, np.nan, dtype=np.float64)

        # Warmup fallback snapshot magnitudes (used cleanly when ring span < 10m)
        snap_fb_arr = np.full(n_all, np.nan, dtype=np.float64)

        for i, sym in enumerate(ordered):
            row = bulk_map[sym]
            deltas = self.collector.get_bulk_snapshot_deltas(sym, now_ts=now_s)
            oi15 = _safe_float(row.get("oi_accel_15m"))
            if oi15 is None:
                oi15 = _safe_float(deltas.get("oi_accel_15m"))
            if oi15 is not None:
                oi_15m_arr[i] = abs(oi15)

            oi_1h = _safe_float(row.get("oi_change_1h_pct"))
            px_1h = _safe_float(row.get("price_change_1h_pct"))
            if px_1h is None:
                px_1h = _safe_float(deltas.get("price_change_1h_pct"))
            if oi_1h is not None and px_1h is not None:
                # Stealth OI absorption: OI rising while price stays flat
                abs_arr[i] = oi_1h / (abs(px_1h) + 0.5)
            elif oi15 is not None and deltas.get("price_change_15m_pct") is not None:
                abs_arr[i] = oi15 / (abs(float(deltas["price_change_15m_pct"])) + 0.25)

            bs_sh = _safe_float(deltas.get("basis_shift"))
            fr_sh = _safe_float(deltas.get("funding_shift"))
            bf_parts = []
            if bs_sh is not None:
                bf_parts.append(abs(bs_sh))
            if fr_sh is not None:
                bf_parts.append(abs(fr_sh) * 1000.0)
            if bf_parts:
                bf_shift_arr[i] = sum(bf_parts)

            va = _safe_float(deltas.get("vol_accel"))
            if va is not None:
                vol_acc_arr[i] = va

            # Snapshot fallback signal (magnitude of funding / basis / OI-to-MCap)
            fr_ann = _safe_float(row.get("funding_annualized_pct"))
            bs_pct = _safe_float(row.get("basis_pct"))
            oi_mc = _safe_float(row.get("oi_to_mcap_pct"))
            fb_parts = []
            if fr_ann is not None:
                fb_parts.append(abs(fr_ann) / 25.0)
            if bs_pct is not None:
                fb_parts.append(abs(bs_pct) * 2.0)
            if oi_mc is not None:
                fb_parts.append(oi_mc / 5.0)
            if fb_parts:
                snap_fb_arr[i] = sum(fb_parts) / len(fb_parts)

        def _robust_z_col(arr: np.ndarray) -> np.ndarray:
            out = np.full(arr.size, np.nan, dtype=np.float64)
            valid = np.isfinite(arr)
            if int(valid.sum()) < 4:
                return out
            vals = arr[valid]
            med = float(np.median(vals))
            mad = float(np.median(np.abs(vals - med)))
            sigma = 1.4826 * mad if mad > _EPS else float(np.std(vals))
            if sigma <= _EPS:
                return out
            out[valid] = np.clip((vals - med) / sigma, -5.0, 5.0)
            return out

        z_oi15 = _robust_z_col(oi_15m_arr)
        z_abs = _robust_z_col(abs_arr)
        z_bf = _robust_z_col(bf_shift_arr)
        z_va = _robust_z_col(vol_acc_arr)
        z_fb = _robust_z_col(snap_fb_arr)

        scored_midcaps: List[Tuple[float, str]] = []
        for idx in range(core_size, n_all):
            parts = []
            for z_col in (z_oi15, z_abs, z_bf, z_va):
                v = z_col[idx]
                if math.isfinite(v):
                    parts.append(float(v))
            if parts:
                comp = sum(parts) / len(parts)
            elif math.isfinite(z_fb[idx]):
                comp = float(z_fb[idx])
            else:
                continue
            scored_midcaps.append((comp, ordered[idx]))

        scored_midcaps.sort(key=lambda kv: kv[0], reverse=True)
        promoted = [sym for _, sym in scored_midcaps[:top_k]]
        self._fast_track_queue = promoted
        self._fast_track_set = set(promoted)
        self._last_fast_track_epoch = now_s
        return promoted

    def pick_next_harvest_batch(
        self,
        bulk_map: Dict[str, Dict[str, Any]],
        batch_size: int = HARVESTER_BATCH_SIZE,
        now_epoch: Optional[float] = None,
    ) -> List[str]:
        """Select next batch using 3-tier priority: Tier 0 fast-track > Tier 1 core/extra > Tier 2 sweep."""
        now_s = time.time() if now_epoch is None else now_epoch
        ordered = self._universe_symbols or sorted(
            (s for s in bulk_map.keys() if is_valid_usdt_perp_symbol(s)),
            key=lambda s: float((bulk_map[s].get("perp_volume_24h_usd") or 0.0)),
            reverse=True,
        )
        batch: List[str] = []
        seen: set[str] = set()

        def _needs_fetch(sym: str, stale_sec: float, respect_candle_window: bool = False) -> bool:
            if sym not in self._kline_cache or len(self._kline_cache[sym]) < 30:
                return True
            fetched_at = self._kline_fetched_at.get(sym, 0.0)
            if respect_candle_window and stale_sec >= 900.0:
                # Skip re-fetching identical 1h klines when cached bars are already fresh
                # for the current 1h candle window.
                cur_hour_bucket = int(now_s // 3600.0) * 3600.0
                if fetched_at >= cur_hour_bucket and (now_s - fetched_at) < stale_sec:
                    return False
            return (now_s - fetched_at) >= stale_sec

        # Tier 0: Anomaly Fast-Track mid-caps (refresh if uncached or older than 5m)
        for sym in self._fast_track_queue:
            if len(batch) >= batch_size:
                break
            if sym not in seen and _needs_fetch(sym, 300.0):
                batch.append(sym)
                seen.add(sym)

        # Tier 1: Top 60 liquid core + user extra/watchlist symbols (populate rapidly on cold start)
        tier1_pool = list(dict.fromkeys([*ordered[:TIER1_CORE_SIZE], *self._extra_symbols.keys()]))
        for sym in tier1_pool:
            if len(batch) >= batch_size:
                break
            if sym not in seen and _needs_fetch(sym, 1800.0, respect_candle_window=True):
                batch.append(sym)
                seen.add(sym)

        # Tier 2: Full rolling sweep across remaining active USDT perps
        tier2_pool = ordered[TIER1_CORE_SIZE:]
        if tier2_pool and len(batch) < batch_size:
            n_t2 = len(tier2_pool)
            scanned = 0
            while len(batch) < batch_size and scanned < n_t2:
                sym = tier2_pool[self._sweep_cursor % n_t2]
                self._sweep_cursor = (self._sweep_cursor + 1) % n_t2
                scanned += 1
                if sym in seen:
                    continue
                if _needs_fetch(sym, KLINE_STALE_SEC, respect_candle_window=True):
                    batch.append(sym)
                    seen.add(sym)

        return batch

    async def harvest_step(self, batch_size: int = HARVESTER_BATCH_SIZE) -> int:
        """Execute one gentle background harvester cycle (bulk refresh -> fast-track -> klines -> Tier-2 L/S)."""
        await yield_to_interactive_chart(max_wait_sec=3.0)
        bulk_map, _ = await self.collector.fetch_tier1_bulk()
        if not bulk_map:
            return 0
        now_s = time.time()
        sorted_syms = self._update_active_universe(bulk_map, now_ts=now_s)

        if now_s - self._last_fast_track_epoch >= 45.0 or not self._fast_track_queue:
            self.refresh_anomaly_fast_track(bulk_map, sorted_symbols=sorted_syms, now_ts=now_s)

        batch = self.pick_next_harvest_batch(bulk_map, batch_size=batch_size, now_epoch=now_s)
        # Filter batch to live bulk symbols so we don't waste requests on momentarily offline pairs
        batch = [s for s in batch if s in bulk_map]
        if not batch:
            return 0

        sem = asyncio.Semaphore(HARVESTER_CONCURRENCY)

        async def _load_kline(sym: str) -> bool:
            await yield_to_interactive_chart(max_wait_sec=3.0)
            async with sem:
                if HARVESTER_PACING_SEC > 0.0:
                    await asyncio.sleep(HARVESTER_PACING_SEC)
                bars = await self.collector.fetch_historical_klines(
                    sym, interval="1h", limit=KLINE_CACHE_MAX_BARS, rotate=True
                )
            if bars and len(bars) >= 30:
                self.store_bars_in_cache(sym, bars, now_epoch=now_s)
                return True
            return False

        outcomes = await asyncio.gather(*(_load_kline(s) for s in batch), return_exceptions=True)
        fetched = sum(1 for o in outcomes if o is True)
        await asyncio.sleep(0)

        # Smart Tier-2 L/S promotion: fast-tracked mid-caps & top liquid coins
        promote_targets = list(
            dict.fromkeys([*self._fast_track_queue[:TIER2_PROMOTE_SIZE], *sorted_syms[:TIER2_LIQUID_SIZE]])
        )
        t2_batch = [s for s in batch if s in set(promote_targets)]
        if t2_batch:
            await yield_to_interactive_chart(max_wait_sec=3.0)
            await self.collector.enrich_batch_tier2(t2_batch, bulk_map, max_symbols=len(t2_batch))

        return fetched

    async def _harvester_loop(self) -> None:
        stop_ev = self._harvester_stop_event
        # Initial fast ramp for Tier-1 liquid core (~15s cold start)
        for _ in range(3):
            if stop_ev and stop_ev.is_set():
                return
            try:
                await self.harvest_step(batch_size=HARVESTER_BATCH_SIZE)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Harvester cold-start tick failed: %s", exc)
            await asyncio.sleep(1.5)

        while not (stop_ev and stop_ev.is_set()):
            try:
                await self.harvest_step(batch_size=HARVESTER_BATCH_SIZE)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Harvester loop tick failed: %s", exc)
            try:
                if stop_ev is not None:
                    await asyncio.wait_for(stop_ev.wait(), timeout=HARVESTER_TICK_SEC)
                else:
                    await asyncio.sleep(HARVESTER_TICK_SEC)
            except asyncio.TimeoutError:
                continue

    def start_background_bootstrap(self) -> None:
        if self._bootstrap_task is not None and not self._bootstrap_task.done():
            return
        try:
            self._bootstrap_task = asyncio.create_task(self.bootstrap_if_sparse())
        except RuntimeError:
            pass

    def _tier2_priority_pools(self, bulk_map: Dict[str, Dict[str, Any]]) -> Tuple[List[str], List[str]]:
        """Split active USDT perps into Priority A (10m TTL) and Priority B (25m TTL full sweep)."""
        ordered = [s for s in self._universe_symbols if s in bulk_map]
        if not ordered:
            ordered = sorted(
                (s for s in bulk_map.keys() if is_valid_usdt_perp_symbol(s)),
                key=lambda s: float((bulk_map[s].get("perp_volume_24h_usd") or 0.0)),
                reverse=True,
            )[:ACTIVE_UNIVERSE_MAX]

        priority_a_raw = [
            *ordered[:TIER2_LIQUID_SIZE],
            *self._extra_symbols.keys(),
            *self._fast_track_queue,
            *self._last_actionable_symbols,
            *self._last_building_symbols,
        ]
        priority_a = [s for s in dict.fromkeys(priority_a_raw) if s in bulk_map and is_valid_usdt_perp_symbol(s)]
        a_set = set(priority_a)
        priority_b = [s for s in ordered if s not in a_set]
        return priority_a, priority_b

    def pick_next_tier2_batch(
        self,
        bulk_map: Dict[str, Dict[str, Any]],
        batch_size: int = TIER2_SWEEP_BATCH_SIZE,
        now_mono: Optional[float] = None,
    ) -> Tuple[List[str], List[str]]:
        """Pick next gentle Tier-2 L/S batch using a weighted 1:3 Priority A (10m) : Priority B (25m) schedule.

        Respects `tier2_fetched_at` (last completed Tier-2 attempt) independently of `positioning_tier`
        so Bybit-only / partial_ls symbols yield the queue instead of starving Priority B.
        """
        now_m = time.monotonic() if now_mono is None else now_mono
        pool_a, pool_b = self._tier2_priority_pools(bulk_map)

        def _is_stale(sym: str, max_ttl: float) -> bool:
            if hasattr(self.collector, "has_fresh_tier2_attempt"):
                return not self.collector.has_fresh_tier2_attempt(sym, max_ttl, now_mono=now_m)
            cache = getattr(self.collector, "_tier2_cache", None)
            if not isinstance(cache, dict):
                return True
            entry = cache.get(sym)
            if entry is None:
                return True
            expires_at, data = entry
            if isinstance(data, dict):
                fetched_at = _safe_float(data.get("tier2_fetched_at"))
                if fetched_at is not None:
                    return (now_m - fetched_at) >= max_ttl
            return now_m >= expires_at

        def _drain(pool: List[str], cursor_attr: str, max_take: int, max_ttl: float, seen: set[str]) -> List[str]:
            if not pool or max_take <= 0:
                return []
            picked: List[str] = []
            n_p = len(pool)
            cur = getattr(self, cursor_attr)
            scanned = 0
            while len(picked) < max_take and scanned < n_p:
                sym = pool[cur % n_p]
                cur = (cur + 1) % n_p
                scanned += 1
                if sym in seen:
                    continue
                if _is_stale(sym, max_ttl):
                    picked.append(sym)
                    seen.add(sym)
            setattr(self, cursor_attr, cur)
            return picked

        seen: set[str] = set()
        prefer_b = (self._tier2_turn_idx % 4) != 0
        if prefer_b:
            picked_b = _drain(pool_b, "_tier2_sweep_cursor_b", batch_size, TIER2_PRIORITY_B_TTL_SEC, seen)
            picked_a = _drain(pool_a, "_tier2_sweep_cursor_a", batch_size - len(picked_b), TIER2_PRIORITY_A_TTL_SEC, seen)
        else:
            picked_a = _drain(pool_a, "_tier2_sweep_cursor_a", batch_size, TIER2_PRIORITY_A_TTL_SEC, seen)
            picked_b = _drain(pool_b, "_tier2_sweep_cursor_b", batch_size - len(picked_a), TIER2_PRIORITY_B_TTL_SEC, seen)

        self._tier2_turn_idx = (self._tier2_turn_idx + 1) % 4
        return picked_a, picked_b

    async def tier2_sweep_step(self, batch_size: int = TIER2_SWEEP_BATCH_SIZE) -> int:
        """Execute one gentle rate-limit-safe Tier-2 L/S background sweep (1:3 Priority A / B)."""
        if hasattr(self.collector, "is_tier2_backed_off") and self.collector.is_tier2_backed_off():
            return 0
        await yield_to_interactive_chart(max_wait_sec=3.0)
        bulk_map, _ = await self.collector.fetch_tier1_bulk()
        if not bulk_map:
            return 0
        self._update_active_universe(bulk_map)
        picked_a, picked_b = self.pick_next_tier2_batch(bulk_map, batch_size=batch_size)
        if not picked_a and not picked_b:
            return 0

        enriched_count = 0
        if picked_a:
            res_a = await self.collector.enrich_batch_tier2(
                picked_a,
                bulk_map,
                max_symbols=len(picked_a),
                concurrency=TIER2_SWEEP_CONCURRENCY,
                skip_oi_hist=False,
                ttl_sec=TIER2_PRIORITY_A_TTL_SEC,
            )
            enriched_count += sum(
                1
                for s in picked_a
                if isinstance(res_a.get(s), dict) and res_a[s].get("positioning_tier") in ("full", "partial_ls")
            )
        if picked_b and not (
            hasattr(self.collector, "is_tier2_backed_off") and self.collector.is_tier2_backed_off()
        ):
            res_b = await self.collector.enrich_batch_tier2(
                picked_b,
                bulk_map,
                max_symbols=len(picked_b),
                concurrency=TIER2_SWEEP_CONCURRENCY,
                skip_oi_hist=True,  # save openInterestHist calls when >=1h ring-buffer history exists
                ttl_sec=TIER2_PRIORITY_B_TTL_SEC,
            )
            enriched_count += sum(
                1
                for s in picked_b
                if isinstance(res_b.get(s), dict) and res_b[s].get("positioning_tier") in ("full", "partial_ls")
            )
        return enriched_count

    async def _tier2_sweeper_loop(self) -> None:
        stop_ev = self._harvester_stop_event
        # Let bulk tickers populate first before starting gentle Tier-2 L/S sweep
        try:
            if stop_ev is not None:
                await asyncio.wait_for(stop_ev.wait(), timeout=5.0)
                return
            await asyncio.sleep(5.0)
        except asyncio.TimeoutError:
            pass

        while not (stop_ev and stop_ev.is_set()):
            try:
                await self.tier2_sweep_step(batch_size=TIER2_SWEEP_BATCH_SIZE)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Tier-2 L/S sweeper tick failed: %s", exc)
            try:
                if stop_ev is not None:
                    await asyncio.wait_for(stop_ev.wait(), timeout=TIER2_SWEEP_TICK_SEC)
                else:
                    await asyncio.sleep(TIER2_SWEEP_TICK_SEC)
            except asyncio.TimeoutError:
                continue

    def start_background_harvester(self) -> None:
        self.start_background_bootstrap()
        if self._harvester_stop_event is None or self._harvester_stop_event.is_set():
            self._harvester_stop_event = asyncio.Event()
        if self._harvester_task is None or self._harvester_task.done():
            try:
                self._harvester_running = True
                self._harvester_task = asyncio.create_task(self._harvester_loop())
            except RuntimeError:
                self._harvester_running = False
        if self._tier2_sweeper_task is None or self._tier2_sweeper_task.done():
            try:
                self._tier2_sweeper_task = asyncio.create_task(self._tier2_sweeper_loop())
            except RuntimeError:
                pass

    async def stop_background_harvester(self) -> None:
        self._harvester_running = False
        if self._harvester_stop_event is not None:
            self._harvester_stop_event.set()
        for task in (self._harvester_task, self._tier2_sweeper_task, self._bootstrap_task):
            if task is not None and not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
                except Exception:
                    pass
        self._harvester_task = None
        self._tier2_sweeper_task = None
        self._bootstrap_task = None

    async def bootstrap_if_sparse(
        self,
        timeframe: str = "1h",
        symbols: Sequence[str] = DEFAULT_ANCHOR_SYMBOLS,
        min_samples: int = _MIN_BOOTSTRAP_SAMPLES,
    ) -> int:
        """Non-blocking historical bootstrap for anchor coins when DB/memory is below minimum analogues."""
        try:
            existing = await self.storage.fetch_snapshots(
                market="crypto", timeframe=timeframe, limit=min_samples + 10, resolved_only=True
            )
            if len(existing) >= min_samples:
                await self._refresh_ic_state("crypto", timeframe, existing)
                self._bootstrap_done = True
                return 0

            all_snaps: List[Dict[str, Any]] = []
            sem = asyncio.Semaphore(4)

            async def _load_one(sym: str) -> List[Dict[str, Any]]:
                async with sem:
                    bars = await self.collector.fetch_historical_klines(sym, interval=timeframe, limit=500)
                    if not bars:
                        return []
                    fr_map = await self.collector.fetch_historical_funding(sym, limit=200)
                    return build_bootstrap_snapshots_from_bars(
                        sym, timeframe, bars, funding_hourly_map=fr_map, market="crypto", step=4
                    )

            chunks = await asyncio.gather(*(_load_one(s) for s in symbols), return_exceptions=True)
            for c in chunks:
                if isinstance(c, list):
                    all_snaps.extend(c)

            if all_snaps:
                await self.storage.insert_snapshots(all_snaps)
                await self._refresh_ic_state("crypto", timeframe, all_snaps)
                logger.info("Screener bootstrap loaded %d historical analogues (%s)", len(all_snaps), timeframe)
            self._bootstrap_done = True
            return len(all_snaps)
        except Exception as exc:
            logger.warning("Screener bootstrap skipped: %s", exc)
            return 0

    def _get_scan_lock(self, market: str, timeframe: str) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        loop_locks = self._scan_locks_by_loop.get(loop)
        if loop_locks is None:
            loop_locks = {}
            self._scan_locks_by_loop[loop] = loop_locks
        key = (market, timeframe)
        lock = loop_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            loop_locks[key] = lock
        return lock

    @staticmethod
    def _build_cached_candidates_sync(
        bars_snapshot: Sequence[Tuple[str, List[Dict[str, float]], Optional[Dict[str, Any]]]]
    ) -> List[Dict[str, Any]]:
        built: List[Dict[str, Any]] = []
        for sym, bars, deriv in bars_snapshot:
            feats = compute_technical_features_from_bars(bars)
            if feats is None:
                continue
            raw = dict(feats["raw"])
            if deriv:
                raw.update(
                    extract_derivatives_raw(
                        deriv,
                        price_change_1h_pct=feats.get("price_change_1h_pct"),
                        atr_pct=feats.get("atr_pct"),
                    )
                )
            price_val, price_src = _resolve_consistent_price(deriv, float(feats["close"]))
            built.append(
                {
                    "symbol": sym,
                    "price": price_val,
                    "price_source": price_src,
                    "atr": feats["atr"],
                    "atr_pct": feats.get("atr_pct"),
                    "swing_low": feats.get("swing_low"),
                    "swing_high": feats.get("swing_high"),
                    "price_change_pct": (
                        float(deriv["price_change_24h_pct"])
                        if deriv and deriv.get("price_change_24h_pct") is not None
                        else feats["price_change_pct"]
                    ),
                    "raw_features": raw,
                    "z_self": feats["z_self"],
                    "derivatives": deriv,
                }
            )
        return built

    async def _refresh_ic_state(
        self,
        market: str,
        timeframe: str,
        resolved_rows: Sequence[Dict[str, Any]],
    ) -> Dict[str, Any]:
        key = f"{market}:{timeframe}"
        with self._state_lock:
            gen_at_start = self._reset_generation

        def _compute_ic_sync() -> Tuple[Dict[str, Any], Optional[float], Optional[float]]:
            z_mat, reg_mat, y_arr, _, _, ages = _snapshot_rows_to_arrays(
                resolved_rows, target_key=self._horizon_key(timeframe)
            )
            fitted = fit_regime_ic_weights(z_mat, reg_mat, y_arr, ages)
            # Compute simple rolling out-of-sample hit rate & mean realized EV from latest resolved half
            valid_idx = np.where(np.isfinite(y_arr))[0]
            oos_hit: Optional[float] = None
            mean_ev: Optional[float] = None
            if valid_idx.size >= 12:
                # Evaluate on newest 25% against IC fit from older 75% (strict time separation)
                order = np.argsort(ages[valid_idx])  # newest first
                newest_cnt = max(4, valid_idx.size // 4)
                test_i = valid_idx[order[:newest_cnt]]
                train_i = valid_idx[order[newest_cnt:]]
                if train_i.size >= 8:
                    train_fit = fit_regime_ic_weights(z_mat[train_i], reg_mat[train_i], y_arr[train_i], ages[train_i])
                    w_mat = np.asarray(
                        [[train_fit["ic_weights"][m][f] for f in FEATURE_NAMES] for m in REGIME_NAMES],
                        dtype=np.float64,
                    )
                    hits = 0
                    signed_evs: List[float] = []
                    for idx_t in test_i:
                        w_blend = reg_mat[idx_t] @ w_mat
                        z_row = np.where(np.isfinite(z_mat[idx_t]), z_mat[idx_t], 0.0)
                        pred = float(np.dot(w_blend, z_row))
                        if abs(pred) <= _EPS:
                            continue
                        realized = float(y_arr[idx_t]) * (1.0 if pred > 0 else -1.0)
                        signed_evs.append(realized)
                        if realized > 0:
                            hits += 1
                    if signed_evs:
                        oos_hit = round(hits / len(signed_evs), 4)
                        mean_ev = round(float(np.mean(signed_evs)), 4)
            return fitted, oos_hit, mean_ev

        fitted, oos_hit, mean_ev = await asyncio.to_thread(_compute_ic_sync)

        state = {
            "ic_weights": fitted["ic_weights"],
            "effective_n": fitted["effective_n"],
            "sample_count": fitted["sample_count"],
            "target_std_atr": fitted["target_std_atr"],
            "oos_hit_rate": oos_hit,
            "mean_realized_ev_atr": mean_ev,
            "feature_names": list(FEATURE_NAMES),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        with self._state_lock:
            if self._reset_generation != gen_at_start:
                return state
            self._ic_cache[key] = state
        await self.storage.upsert_ic_state(market, timeframe, state)
        return state

    async def get_ic_state(self, market: str = "crypto", timeframe: str = "1h") -> Dict[str, Any]:
        key = f"{market}:{timeframe}"
        if key in self._ic_cache:
            return self._ic_cache[key]
        persisted = await self.storage.fetch_ic_state(market, timeframe)
        if persisted and isinstance(persisted.get("ic_weights"), dict) and persisted["ic_weights"]:
            self._ic_cache[key] = persisted
            return persisted
        empty = {
            "ic_weights": {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES},
            "effective_n": {m: 0.0 for m in (*REGIME_NAMES, "global")},
            "sample_count": 0,
            "target_std_atr": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
            "oos_hit_rate": None,
            "mean_realized_ev_atr": None,
            "feature_names": list(FEATURE_NAMES),
            "updated_at": None,
        }
        self._ic_cache[key] = empty
        return empty

    async def reset_engine_state(
        self,
        *,
        reset_ic_weights: bool = True,
        reset_transitions: bool = True,
    ) -> Dict[str, Any]:
        """Explicit admin reset for OOS snapshots, learned IC weights, and transition tracker."""
        oos_rows_deleted = 0
        ic_weights_reset = False

        if reset_ic_weights:
            with self._state_lock:
                self._reset_generation += 1
                self._ic_cache.clear()
                self._last_snapshot_bucket.clear()
                self._scan_cache.clear()
                self._stale_scan_cache.clear()
                self._scan_cache_limit.clear()
            oos_rows_deleted = await self.storage.clear_all()
            with self._state_lock:
                self._reset_generation += 1
                self._ic_cache.clear()
                self._last_snapshot_bucket.clear()
                self._scan_cache.clear()
                self._stale_scan_cache.clear()
                self._scan_cache_limit.clear()
                for tf in TIMEFRAME_SECONDS:
                    self._ic_cache[f"crypto:{tf}"] = {
                        "ic_weights": {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES},
                        "effective_n": {m: 0.0 for m in (*REGIME_NAMES, "global")},
                        "sample_count": 0,
                        "target_std_atr": math.sqrt(_PRIOR_RETURN_VAR_ATR2),
                        "oos_hit_rate": None,
                        "mean_realized_ev_atr": None,
                        "feature_names": list(FEATURE_NAMES),
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
            ic_weights_reset = True

        if reset_transitions:
            with self._state_lock:
                self._reset_generation += 1
                self._prev_state.clear()
                self._last_rank_cache.clear()
                self._last_actionable_symbols.clear()
                self._last_building_symbols.clear()
                self._last_midcap_ev_top.clear()
                self._scan_cache.clear()
                self._stale_scan_cache.clear()
                self._scan_cache_limit.clear()

        return {
            "oos_rows_deleted": int(oos_rows_deleted),
            "ic_weights_reset": ic_weights_reset,
        }

    def score_cross_section(
        self,
        candidates: Sequence[Dict[str, Any]],
        resolved_snapshots: Sequence[Dict[str, Any]],
        timeframe: str = "1h",
        market: str = "crypto",
        ic_state: Optional[Dict[str, Any]] = None,
        update_state: bool = True,
        now_epoch: Optional[float] = None,
    ) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
        """Vectorized (<25ms for 200+ coins) dual standardization, IC + KNN EV scoring & attribution."""
        n = len(candidates)
        if n == 0:
            return [], {
                "coin_count": 0,
                "actionable_count": 0,
                "regime_distribution": {m: 0.0 for m in REGIME_NAMES},
                "mean_ev_atr": 0.0,
                "ev_dispersion_atr": 0.0,
                "upper_tail_rank_threshold": 0.5,
            }

        raw_mat = np.full((n, N_FEATURES), np.nan, dtype=np.float64)
        z_mat = np.full((n, N_FEATURES), np.nan, dtype=np.float64)

        for i, cand in enumerate(candidates):
            raw_d = cand.get("raw_features") or {}
            z_self = cand.get("z_self") or {}
            for j, name in enumerate(FEATURE_NAMES):
                rv = _safe_float(raw_d.get(name))
                if rv is not None:
                    raw_mat[i, j] = rv
                zv = _safe_float(z_self.get(name))
                if zv is not None:
                    z_mat[i, j] = zv

        # Cross-sectional live peer ranks [0, 1]
        rank_mat = cross_sectional_ranks(raw_mat)

        # Fill missing self-relative Z for snapshot-only derivatives features using bounded peer robust Z
        # Also build an unbounded cross-sectional Z matrix (clipped to [-5, 5]) for the 5-pillar ranking layer
        z_cs_mat = np.full((n, N_FEATURES), np.nan, dtype=np.float64)
        for j in range(N_FEATURES):
            col_raw = raw_mat[:, j]
            valid_raw = np.isfinite(col_raw)
            if not np.any(valid_raw):
                continue
            med = float(np.median(col_raw[valid_raw]))
            mad = float(np.median(np.abs(col_raw[valid_raw] - med)))
            sigma = 1.4826 * mad if mad > _EPS else float(np.std(col_raw[valid_raw]))
            valid_cnt = int(valid_raw.sum())
            for i in range(n):
                if math.isfinite(col_raw[i]):
                    if valid_cnt >= 4 and sigma > _EPS:
                        z_cs_mat[i, j] = max(-5.0, min(5.0, (col_raw[i] - med) / sigma))
                    if not math.isfinite(z_mat[i, j]):
                        if sigma > _EPS:
                            z_mat[i, j] = math.tanh(((col_raw[i] - med) / sigma) / _TANH_SCALE)
                        else:
                            z_mat[i, j] = 0.0

        # Fit or reuse IC weights
        target_key = self._horizon_key(timeframe)
        horizon_hours = self._horizon_hours(timeframe)
        hz_mat, hreg_mat, hy_arr, hmfe_arr, hmae_arr, hages = _snapshot_rows_to_arrays(
            resolved_snapshots, target_key=target_key
        )
        if ic_state is None or not ic_state.get("ic_weights"):
            fit = fit_regime_ic_weights(hz_mat, hreg_mat, hy_arr, hages)
        else:
            fit = ic_state

        ic_weights_map = fit.get("ic_weights") or {m: {f: 0.0 for f in FEATURE_NAMES} for m in REGIME_NAMES}
        w_reg_mat = np.asarray(
            [[float((ic_weights_map.get(m) or {}).get(f, 0.0)) for f in FEATURE_NAMES] for m in REGIME_NAMES],
            dtype=np.float64,
        )
        target_std = float(fit.get("target_std_atr") or math.sqrt(_PRIOR_RETURN_VAR_ATR2))
        global_n_eff = float((fit.get("effective_n") or {}).get("global", 0.0))
        # IC-model predictive variance shrinks gradually toward empirical residual variance as N_eff grows
        ic_var = max(
            _PRIOR_RETURN_VAR_ATR2 * 0.5,
            _PRIOR_RETURN_VAR_ATR2 / (1.0 + global_n_eff / _EB_SHRINK_KAPPA),
        ) / max(1.0, math.sqrt(max(global_n_eff, 1.0)) * 0.25)

        results: List[Dict[str, Any]] = []
        ev_values: List[float] = []

        for i, cand in enumerate(candidates):
            sym = str(cand["symbol"]).upper()
            z_row = z_mat[i]
            r_row = rank_mat[i]
            z_dict = vector_to_dict(z_row)
            reg_probs = infer_soft_regimes(z_dict)
            reg_vec = np.asarray([reg_probs[m] for m in REGIME_NAMES], dtype=np.float64)
            w_active = reg_vec @ w_reg_mat  # blended learned IC weights

            price = float(cand.get("price") or 0.0)
            atr = float(cand.get("atr") or 0.0)
            deriv = cand.get("derivatives") or {}
            fr = _safe_float(deriv.get("funding_rate"))
            fr_interval = _safe_float(deriv.get("funding_interval_hours")) or 8.0
            fr_hourly = (fr / max(fr_interval, 0.5)) if fr is not None else None

            # Funding carry in ATR units (positive funding => longs pay, shorts receive)
            carry_atr_long = 0.0
            if fr_hourly is not None and price > 0 and atr > _EPS:
                carry_atr_long = (fr_hourly * horizon_hours * price) / atr

            # IC linear score converted smoothly to ATR EV scale
            z_safe = np.where(np.isfinite(z_row), z_row, 0.0)
            contribs = w_active * z_safe * target_std
            ev_ic_long = float(np.sum(contribs)) - carry_atr_long
            ev_ic_short = -float(np.sum(contribs)) + carry_atr_long

            # Vectorized Cosine KNN analogue evaluation
            knn = evaluate_knn_analogue(
                query_z=z_row,
                hist_z=hz_mat,
                hist_y=hy_arr,
                hist_mfe=hmfe_arr,
                hist_mae=hmae_arr,
                hist_ages_hours=hages,
                carry_atr_long=carry_atr_long,
            )

            # Precision-weighted blend of IC-model EV & KNN analogue EV (no 50/50 split)
            blended_long, se_long = precision_blend_ev(ev_ic_long, ic_var, knn["ev_long_atr"], knn["ev_var_long"])
            blended_short, se_short = precision_blend_ev(ev_ic_short, ic_var, knn["ev_short_atr"], knn["ev_var_short"])

            # If truly zero analogues AND zero IC history, shrink EV cleanly toward 0
            if knn["effective_neighbors"] < 1.0 and global_n_eff < 1.0:
                blended_long = -carry_atr_long
                blended_short = carry_atr_long

            lcb_long = blended_long - _CI_Z * se_long
            lcb_short = blended_short - _CI_Z * se_short

            if blended_long >= blended_short:
                best_dir = "long"
                ev_best = blended_long
                se_best = se_long
                ev_lcb = lcb_long
                win_prob_best = knn["win_prob_long"]
            else:
                best_dir = "short"
                ev_best = blended_short
                se_best = se_short
                ev_lcb = lcb_short
                win_prob_best = knn["win_prob_short"]

            ev_values.append(ev_best)

            # Top 3 statistical drivers sorted by absolute ATR contribution.
            # When IC weights are still warming up (near-zero), fill remaining slots
            # with the strongest active finite standardized drivers by |z_score|.
            driver_items = []
            seen_features = set()
            for j, name in enumerate(FEATURE_NAMES):
                if not math.isfinite(z_row[j]) or abs(w_active[j]) <= _EPS:
                    continue
                seen_features.add(name)
                driver_items.append(
                    {
                        "feature": name,
                        "raw_value": round(float(raw_mat[i, j]), 6) if math.isfinite(raw_mat[i, j]) else None,
                        "z_score": round(float(z_row[j]), 4),
                        "market_rank": round(float(r_row[j]), 4) if math.isfinite(r_row[j]) else None,
                        "learned_ic_weight": round(float(w_active[j]), 5),
                        "contribution_atr": round(float(contribs[j]), 5),
                        **FEATURE_LABELS[name],
                    }
                )
            driver_items.sort(key=lambda d: abs(d["contribution_atr"]), reverse=True)
            if len(driver_items) < 3:
                fallback_items = []
                for j, name in enumerate(FEATURE_NAMES):
                    if name in seen_features or not math.isfinite(z_row[j]):
                        continue
                    fallback_items.append(
                        {
                            "feature": name,
                            "raw_value": round(float(raw_mat[i, j]), 6) if math.isfinite(raw_mat[i, j]) else None,
                            "z_score": round(float(z_row[j]), 4),
                            "market_rank": round(float(r_row[j]), 4) if math.isfinite(r_row[j]) else None,
                            "learned_ic_weight": round(float(w_active[j]), 5),
                            "contribution_atr": round(float(contribs[j]), 5),
                            **FEATURE_LABELS[name],
                        }
                    )
                fallback_items.sort(key=lambda d: abs(d["z_score"]), reverse=True)
                driver_items.extend(fallback_items[: 3 - len(driver_items)])
            top_drivers = driver_items[:3]

            dominant_regime = max(REGIME_NAMES, key=lambda m: reg_probs[m])
            cand_raw_feats = cand.get("raw_features") or {}
            atr_pct_val = _safe_float(cand.get("atr_pct"))
            if atr_pct_val is None:
                atr_pct_val = _safe_float(cand_raw_feats.get("atr_pct"))
            if atr_pct_val is None and atr > 0.0 and price > 0.0:
                atr_pct_val = (atr / price) * 100.0
            sw_low_val = _safe_float(cand.get("swing_low"))
            sw_high_val = _safe_float(cand.get("swing_high"))
            compact_raw_keys = (
                "ema20_stretch_atr",
                "vwap_stretch_atr",
                "atr_percentile",
                "atr_pct",
                "rvol_log",
                "oi_absorption",
                "basis_pct",
                "funding_annualized_pct",
                "spot_perp_vol_ratio",
                "whale_retail_divergence",
                "taker_bs_log",
            )
            compact_raw = {
                k: (
                    round(float(cand_raw_feats[k]), 6)
                    if _safe_float(cand_raw_feats.get(k)) is not None
                    else None
                )
                for k in compact_raw_keys
            }
            results.append(
                {
                    "symbol": sym,
                    "market": market,
                    "timeframe": timeframe,
                    "price": round(price, 8) if price > 0 else None,
                    "price_source": str(cand.get("price_source") or "spot"),
                    "atr": round(atr, 8) if atr > 0 else None,
                    "atr_pct": round(atr_pct_val, 5) if (atr_pct_val is not None and atr_pct_val > 0) else None,
                    "swing_low": round(sw_low_val, 8) if (sw_low_val is not None and sw_low_val > 0) else None,
                    "swing_high": round(sw_high_val, 8) if (sw_high_val is not None and sw_high_val > 0) else None,
                    "raw_features": compact_raw,
                    "price_change_pct": round(float(cand.get("price_change_pct") or 0.0), 3),
                    "z_vector": z_dict,
                    "market_ranks": {
                        name: (round(float(r_row[j]), 4) if math.isfinite(r_row[j]) else None)
                        for j, name in enumerate(FEATURE_NAMES)
                    },
                    "regime_probs": {k: round(v, 5) for k, v in reg_probs.items()},
                    "derivatives": {
                        "mark_price": deriv.get("mark_price"),
                        "index_price": deriv.get("index_price"),
                        "funding_rate": deriv.get("funding_rate"),
                        "funding_interval_hours": deriv.get("funding_interval_hours"),
                        "funding_annualized_pct": deriv.get("funding_annualized_pct"),
                        "basis_pct": deriv.get("basis_pct"),
                        "open_interest_usd": deriv.get("open_interest_usd"),
                        "oi_to_mcap_pct": deriv.get("oi_to_mcap_pct"),
                        "oi_change_1h_pct": deriv.get("oi_change_1h_pct"),
                        "oi_change_4h_pct": deriv.get("oi_change_4h_pct"),
                        "oi_change_24h_pct": deriv.get("oi_change_24h_pct"),
                        "oi_absorption": (cand.get("raw_features") or {}).get("oi_absorption"),
                        "oi_accel_15m": deriv.get("oi_accel_15m"),
                        "perp_volume_24h_usd": deriv.get("perp_volume_24h_usd"),
                        "spot_volume_24h_usd": deriv.get("spot_volume_24h_usd"),
                        "spot_perp_vol_ratio": deriv.get("spot_perp_vol_ratio"),
                        "global_ls_ratio": deriv.get("global_ls_ratio"),
                        "top_accounts_ls_ratio": deriv.get("top_accounts_ls_ratio"),
                        "top_positions_ls_ratio": deriv.get("top_positions_ls_ratio"),
                        "whale_retail_divergence": deriv.get("whale_retail_divergence"),
                        "taker_buy_sell_ratio": deriv.get("taker_buy_sell_ratio"),
                        "taker_buy_sell_ratio_1h": deriv.get("taker_buy_sell_ratio_1h"),
                        "taker_buy_sell_ratio_4h": deriv.get("taker_buy_sell_ratio_4h"),
                        "exchange_source": deriv.get("exchange_source", "none"),
                        "derivatives_updated_at": deriv.get("derivatives_updated_at"),
                        "positioning_tier": deriv.get("positioning_tier", "bulk_only"),
                    }
                    if market == "crypto"
                    else None,
                    "quant": {
                        "expected_value_atr": round(ev_best, 4),
                        "ev_lcb": round(ev_lcb, 4),
                        "ev_std_err": round(se_best, 4),
                        "ev_ic_atr": round(ev_ic_long if best_dir == "long" else ev_ic_short, 4),
                        "ev_knn_atr": round(knn["ev_long_atr"] if best_dir == "long" else knn["ev_short_atr"], 4),
                        "funding_carry_atr": round(carry_atr_long if best_dir == "long" else -carry_atr_long, 5),
                        "expected_mfe_atr": knn["expected_mfe_atr"],
                        "expected_mae_atr": knn["expected_mae_atr"],
                        "win_prob_long": knn["win_prob_long"],
                        "win_prob_short": knn["win_prob_short"],
                        "win_prob_active": win_prob_best,
                        "effective_neighbors": knn["effective_neighbors"],
                        "matched_count": knn["matched_count"],
                        "top_similarity": knn["top_similarity"],
                        "confidence": knn["confidence"],
                        "ev_market_rank": 0.5,
                        "_blended_long": blended_long,
                        "_blended_short": blended_short,
                        "_lcb_long": lcb_long,
                        "_lcb_short": lcb_short,
                    },
                    "top_drivers": top_drivers,
                    "signal_state": {
                        "direction": best_dir if ev_lcb > 0.0 else "neutral",
                        "candidate_direction": best_dir,
                        "building_direction": None,
                        "is_actionable": False,
                        "pre_move_stage": "neutral",
                        "delta_lcb": None,
                        "dominant_regime": dominant_regime,
                        "transition": "steady",
                        "smoothed_ev": round(ev_best, 4),
                        "smoothed_ev_lcb": round(ev_lcb, 4),
                        "entered_at": None,
                        "building_entered_at": None,
                        "entry_price": None,
                        "return_since_entry_pct": None,
                        "active_age_seconds": None,
                    },
                }
            )

        # Cross-sectional EV tail check (sample-size adaptive, zero static magic cutoff)
        ev_arr = np.asarray(ev_values, dtype=np.float64)
        ev_ranks = cross_sectional_ranks(ev_arr.reshape(-1, 1)).ravel()
        upper_tail_threshold = 1.0 - (1.0 / math.sqrt(max(n, 4)))
        mean_ev = float(np.mean(ev_arr))
        ev_std = float(np.std(ev_arr))
        now_s = float(time.time() if now_epoch is None else now_epoch)
        now_iso = datetime.fromtimestamp(now_s, tz=timezone.utc).isoformat()
        tf_sec = float(TIMEFRAME_SECONDS.get(timeframe, 3600))
        cooldown_max_sec = min(_COOLDOWN_MAX_SEC, max(60.0, tf_sec * 0.25))

        actionable_count = 0
        building_count = 0
        regime_counts = {m: 0 for m in REGIME_NAMES}
        with self._state_lock:
            gen_at_start = self._reset_generation
            prev_state_snapshot = {
                (market, timeframe, item["symbol"]): dict(self._prev_state[(market, timeframe, item["symbol"])])
                for item in results
                if (market, timeframe, item["symbol"]) in self._prev_state
            }
            cached_ranks_snapshot = dict(self._last_rank_cache.get((market, timeframe)) or {})
        pending_prev_state: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
        for i, item in enumerate(results):
            q_obj = item["quant"]
            raw_bl_long = float(q_obj.pop("_blended_long"))
            raw_bl_short = float(q_obj.pop("_blended_short"))
            raw_lcb_long = float(q_obj.pop("_lcb_long"))
            raw_lcb_short = float(q_obj.pop("_lcb_short"))
            ev_se = max(float(q_obj["ev_std_err"]), 1e-4)
            n_eff_i = float(q_obj.get("effective_neighbors") or 0.0)
            exp_mfe_i = _safe_float(q_obj.get("expected_mfe_atr"))
            exp_mae_i = _safe_float(q_obj.get("expected_mae_atr"))
            reg_p = item["regime_probs"]
            z_vec_i = item.get("z_vector") or {}
            z_oi_abs = _safe_float(z_vec_i.get("oi_absorption"))
            z_oi_acc = _safe_float(z_vec_i.get("oi_accel_15m"))

            raw_exc_margin: Optional[float] = None
            if exp_mfe_i is not None and exp_mae_i is not None:
                raw_exc_margin = max(0.0, exp_mfe_i) - abs(min(0.0, exp_mae_i))

            ev_r = float(ev_ranks[i]) if math.isfinite(ev_ranks[i]) else 0.5
            q_obj["ev_market_rank"] = round(ev_r, 4)
            dom_r = item["signal_state"]["dominant_regime"]

            cur_px = _safe_float(item.get("price"))
            state_key = (market, timeframe, item["symbol"])
            prev = prev_state_snapshot.get(state_key)

            def _normalize_regime_probs(rp: Dict[str, float]) -> Dict[str, float]:
                vals = np.asarray(
                    [max(1e-6, float(rp.get(m, 0.25))) for m in REGIME_NAMES],
                    dtype=np.float64,
                )
                vals = np.clip(vals / float(np.sum(vals)), 1e-6, 1.0 - 1e-6)
                vals = vals / float(np.sum(vals))
                return {m: float(vals[idx_m]) for idx_m, m in enumerate(REGIME_NAMES)}

            def _dir_margin(exc_margin_val: Optional[float], cand_side: str) -> Optional[float]:
                if exc_margin_val is None or not math.isfinite(exc_margin_val):
                    return None
                return -exc_margin_val if cand_side == "short" else exc_margin_val

            def _qualifies_building_entry(
                is_act_flag: bool,
                sm_ev_v: float,
                sm_lcb_v: float,
                cand_side: str,
                rp_eval: Dict[str, float],
                exc_margin_val: Optional[float],
            ) -> bool:
                if is_act_flag:
                    return False
                dm = _dir_margin(exc_margin_val, cand_side)
                if dm is None or dm <= 0.0:
                    return False
                dom_eval = max(REGIME_NAMES, key=lambda m: rp_eval[m])
                non_chop_m = (
                    float(rp_eval.get("coil", 0.0))
                    + float(rp_eval.get("squeeze_stress", 0.0))
                    + float(rp_eval.get("trend", 0.0))
                )
                chop_m = float(rp_eval.get("chop", 0.0))
                return bool(
                    n_eff_i >= 1.0
                    and sm_ev_v > 0.0
                    and sm_lcb_v > -0.5 * ev_se
                    and dom_eval != "chop"
                    and (
                        non_chop_m > chop_m
                        or (z_oi_abs is not None and z_oi_abs > 0.0)
                        or (z_oi_acc is not None and z_oi_acc > 0.0)
                    )
                )

            def _should_drop_building(
                hold_ev_v: float,
                hold_lcb_v: float,
                hold_side: str,
                rp_eval: Dict[str, float],
                exc_margin_val: Optional[float],
            ) -> bool:
                if hold_ev_v <= 0.0:
                    return True
                if hold_lcb_v < -1.0 * ev_se:
                    return True
                max_non_chop = max(
                    float(rp_eval.get("coil", 0.0)),
                    float(rp_eval.get("squeeze_stress", 0.0)),
                    float(rp_eval.get("trend", 0.0)),
                )
                if float(rp_eval.get("chop", 0.0)) > max_non_chop + 0.05:
                    return True
                dm = _dir_margin(exc_margin_val, hold_side)
                if dm is not None and dm < -0.10 * ev_se:
                    return True
                return False

            if not update_state:
                # Read-only enrichment (e.g. /intelligence/{symbol} or small-limit queries):
                # NEVER mutate or reset the main scan's cross-sectional state machine.
                if prev is not None:
                    active_dir = str(prev.get("direction") or "neutral")
                    entered_at = prev.get("entered_at")
                    entered_epoch = _safe_float(prev.get("entered_epoch"))
                    entry_px = _safe_float(prev.get("entry_price"))
                    is_act = active_dir in ("long", "short")
                    stage_ro = "actionable" if is_act else str(prev.get("pre_move_stage") or "neutral")
                    bld_dir_ro = prev.get("building_direction") if stage_ro == "building" else None
                    bld_entered_at_ro = prev.get("building_entered_at") if stage_ro == "building" else None
                    bld_entered_ep_ro = _safe_float(prev.get("building_entered_epoch")) if stage_ro == "building" else None
                    bld_entry_px_ro = _safe_float(prev.get("building_entry_price")) if stage_ro == "building" else None

                    eff_entered_at = entered_at if is_act else bld_entered_at_ro
                    eff_entered_ep = entered_epoch if is_act else bld_entered_ep_ro
                    eff_entry_px = entry_px if is_act else bld_entry_px_ro
                    ret_pct: Optional[float] = None
                    age_sec: Optional[int] = None
                    if (is_act or stage_ro == "building") and cur_px is not None and cur_px > 0 and eff_entry_px is not None and eff_entry_px > 0:
                        ret_pct = round(((cur_px - eff_entry_px) / eff_entry_px) * 100.0, 4)
                    if (is_act or stage_ro == "building") and eff_entered_ep is not None:
                        age_sec = int(max(0.0, now_s - eff_entered_ep))

                    item["signal_state"]["direction"] = active_dir
                    item["signal_state"]["is_actionable"] = is_act
                    item["signal_state"]["transition"] = "steady"
                    item["signal_state"]["entered_at"] = eff_entered_at if (is_act or stage_ro == "building") else None
                    item["signal_state"]["building_entered_at"] = bld_entered_at_ro if stage_ro == "building" else None
                    item["signal_state"]["entry_price"] = eff_entry_px if (is_act or stage_ro == "building") else None
                    item["signal_state"]["return_since_entry_pct"] = ret_pct
                    item["signal_state"]["active_age_seconds"] = age_sec
                    sm_ev_out = (
                        float(prev["smoothed_ev_long"]) if active_dir == "long"
                        else float(prev["smoothed_ev_short"]) if active_dir == "short"
                        else float(prev.get("smoothed_ev", q_obj["expected_value_atr"]))
                    )
                    sm_lcb_out = (
                        float(prev["smoothed_lcb_long"]) if active_dir == "long"
                        else float(prev["smoothed_lcb_short"]) if active_dir == "short"
                        else float(prev.get("smoothed_ev_lcb", q_obj["ev_lcb"]))
                    )
                    prev_lcb_val = _safe_float(prev.get("smoothed_ev_lcb"))
                    d_lcb_ro = (q_obj["ev_lcb"] - prev_lcb_val) if prev_lcb_val is not None else None
                    cand_ro = item["signal_state"]["candidate_direction"]
                    if not is_act and stage_ro == "building" and not bld_dir_ro:
                        bld_dir_ro = cand_ro
                    prev_dom_r = str(prev.get("dominant_regime") or dom_r)
                    regime_counts[prev_dom_r] = regime_counts.get(prev_dom_r, 0) + 1
                    item["signal_state"]["dominant_regime"] = prev_dom_r
                    item["signal_state"]["smoothed_ev"] = round(sm_ev_out, 4)
                    item["signal_state"]["smoothed_ev_lcb"] = round(sm_lcb_out, 4)
                    item["signal_state"]["pre_move_stage"] = stage_ro
                    item["signal_state"]["building_direction"] = bld_dir_ro if stage_ro == "building" else None
                    item["signal_state"]["delta_lcb"] = round(d_lcb_ro, 4) if d_lcb_ro is not None else None
                    if is_act:
                        actionable_count += 1
                    elif stage_ro == "building":
                        building_count += 1
                else:
                    is_act = bool(q_obj["ev_lcb"] > 0.0 and ev_r >= upper_tail_threshold)
                    cand_ro = item["signal_state"]["candidate_direction"]
                    stage_ro = (
                        "actionable"
                        if is_act
                        else "building"
                        if _qualifies_building_entry(
                            is_act, q_obj["expected_value_atr"], q_obj["ev_lcb"], cand_ro, reg_p, raw_exc_margin
                        )
                        else "neutral"
                    )
                    regime_counts[dom_r] = regime_counts.get(dom_r, 0) + 1
                    item["signal_state"]["is_actionable"] = is_act
                    item["signal_state"]["direction"] = cand_ro if is_act else "neutral"
                    item["signal_state"]["transition"] = "steady"
                    item["signal_state"]["pre_move_stage"] = stage_ro
                    item["signal_state"]["building_direction"] = cand_ro if stage_ro == "building" else None
                    item["signal_state"]["building_entered_at"] = None
                    item["signal_state"]["delta_lcb"] = None
                    if is_act:
                        actionable_count += 1
                    elif stage_ro == "building":
                        building_count += 1
                continue

            # ── Full Anti-Flap State Machine (EWMA + Schmitt Trigger + Cooldown + Entry Tracking) ──
            if prev is None:
                sm_ev_long = raw_bl_long
                sm_ev_short = raw_bl_short
                sm_lcb_long = raw_lcb_long
                sm_lcb_short = raw_lcb_short
                sm_reg_probs = _normalize_regime_probs(reg_p)
                sm_exc_margin = raw_exc_margin
                cand_dir = "long" if sm_ev_long >= sm_ev_short else "short"
                cand_sm_ev = sm_ev_long if cand_dir == "long" else sm_ev_short
                cand_sm_lcb = sm_lcb_long if cand_dir == "long" else sm_lcb_short
                cand_qualifies = bool(cand_sm_lcb > 0.0 and ev_r >= upper_tail_threshold)

                if cand_qualifies:
                    cur_dir = cand_dir
                    entered_at = now_iso
                    entered_epoch = now_s
                    entry_px = cur_px
                    streak_dir = cand_dir
                    streak_count = 1
                else:
                    cur_dir = "neutral"
                    entered_at = None
                    entered_epoch = None
                    entry_px = None
                    streak_dir = "neutral"
                    streak_count = 0

                transition = "steady"
                cd_dir = None
                cd_rem = 0
                last_exit_ep = None
                in_cooldown = False
                shock_bypass = False
            else:
                alpha = _EWMA_ALPHA
                sm_ev_long = (1.0 - alpha) * float(prev.get("smoothed_ev_long", raw_bl_long)) + alpha * raw_bl_long
                sm_ev_short = (1.0 - alpha) * float(prev.get("smoothed_ev_short", raw_bl_short)) + alpha * raw_bl_short
                sm_lcb_long = (1.0 - alpha) * float(prev.get("smoothed_lcb_long", raw_lcb_long)) + alpha * raw_lcb_long
                sm_lcb_short = (1.0 - alpha) * float(prev.get("smoothed_lcb_short", raw_lcb_short)) + alpha * raw_lcb_short

                prev_reg_p = prev.get("smoothed_regime_probs")
                if isinstance(prev_reg_p, dict) and prev_reg_p:
                    blended_rp = {
                        m: (1.0 - alpha) * float(prev_reg_p.get(m, reg_p.get(m, 0.25)))
                        + alpha * float(reg_p.get(m, 0.25))
                        for m in REGIME_NAMES
                    }
                    sm_reg_probs = _normalize_regime_probs(blended_rp)
                else:
                    sm_reg_probs = _normalize_regime_probs(reg_p)

                prev_exc_m = _safe_float(prev.get("smoothed_excursion_margin"))
                if raw_exc_margin is not None and prev_exc_m is not None:
                    sm_exc_margin = (1.0 - alpha) * prev_exc_m + alpha * raw_exc_margin
                elif raw_exc_margin is not None:
                    sm_exc_margin = raw_exc_margin
                else:
                    sm_exc_margin = prev_exc_m

                cand_dir = "long" if sm_ev_long >= sm_ev_short else "short"
                cand_sm_ev = sm_ev_long if cand_dir == "long" else sm_ev_short
                cand_sm_lcb = sm_lcb_long if cand_dir == "long" else sm_lcb_short
                cand_qualifies = bool(cand_sm_lcb > 0.0 and ev_r >= upper_tail_threshold)

                prev_streak_dir = str(prev.get("qualify_streak_dir") or "neutral")
                prev_streak_cnt = int(prev.get("qualify_streak_count") or 0)
                if cand_qualifies:
                    streak_dir = cand_dir
                    streak_count = prev_streak_cnt + 1 if prev_streak_dir == cand_dir else 1
                else:
                    streak_dir = "neutral"
                    streak_count = 0

                cd_dir = prev.get("cooldown_dir")
                cd_rem = int(prev.get("cooldown_scans_remaining") or 0)
                last_exit_ep = _safe_float(prev.get("last_exit_epoch"))
                in_cooldown = (
                    cd_dir == cand_dir
                    and cd_rem > 0
                    and (last_exit_ep is None or (now_s - last_exit_ep) < cooldown_max_sec)
                )
                shock_bypass = cand_sm_lcb > 1.5 * ev_se
                strong_entry = bool(cand_sm_lcb > ev_se and ev_r >= upper_tail_threshold)
                enter_ok = cand_qualifies and (streak_count >= 2 or strong_entry) and (not in_cooldown or shock_bypass)

                prev_dir = str(prev.get("direction") or "neutral")
                entered_at = prev.get("entered_at")
                entered_epoch = _safe_float(prev.get("entered_epoch"))
                entry_px = _safe_float(prev.get("entry_price"))

                if prev_dir == "neutral":
                    if enter_ok:
                        cur_dir = cand_dir
                        transition = "entered"
                        entered_at = now_iso
                        entered_epoch = now_s
                        entry_px = cur_px
                        cd_dir = None
                        cd_rem = 0
                        last_exit_ep = None
                    else:
                        cur_dir = "neutral"
                        transition = "steady"
                        entered_at = None
                        entered_epoch = None
                        entry_px = None
                        if cd_rem > 0:
                            cd_rem -= 1
                            if cd_rem == 0:
                                cd_dir = None
                else:
                    active_sm_ev = sm_ev_long if prev_dir == "long" else sm_ev_short
                    active_sm_lcb = sm_lcb_long if prev_dir == "long" else sm_lcb_short
                    opp_dir = "short" if prev_dir == "long" else "long"

                    if cand_dir == opp_dir and enter_ok:
                        cur_dir = opp_dir
                        transition = "flipped"
                        entered_at = now_iso
                        entered_epoch = now_s
                        entry_px = cur_px
                        cd_dir = None
                        cd_rem = 0
                        last_exit_ep = None
                    elif active_sm_lcb > 0.0 and active_sm_ev > 0.0:
                        # Strictly HOLD while smoothed LCB > 0 and polarity agrees (ignore peer rank jitter!)
                        cur_dir = prev_dir
                        transition = "steady"
                    elif active_sm_lcb >= -0.5 * ev_se and active_sm_ev > 0.0:
                        # Statistical hysteresis band — suppress spurious micro-flaps
                        cur_dir = prev_dir
                        transition = "steady"
                    else:
                        # Degraded below hysteresis band or smoothed EV <= 0
                        cur_dir = "neutral"
                        transition = "exited"
                        entered_at = None
                        entered_epoch = None
                        entry_px = None
                        cd_dir = prev_dir
                        cd_rem = _COOLDOWN_SCANS
                        last_exit_ep = now_s
                        streak_dir = "neutral"
                        streak_count = 0

            sm_dom_r = max(REGIME_NAMES, key=lambda m: sm_reg_probs[m])
            regime_counts[sm_dom_r] = regime_counts.get(sm_dom_r, 0) + 1

            is_act = cur_dir in ("long", "short")
            if is_act:
                actionable_count += 1
                if entered_at is None:
                    entered_at = now_iso
                if entered_epoch is None:
                    entered_epoch = now_s
                if entry_px is None and cur_px is not None:
                    entry_px = cur_px

            out_sm_ev = sm_ev_long if cur_dir == "long" else sm_ev_short if cur_dir == "short" else cand_sm_ev
            out_sm_lcb = sm_lcb_long if cur_dir == "long" else sm_lcb_short if cur_dir == "short" else cand_sm_lcb
            prev_sm_lcb = _safe_float(prev.get("smoothed_ev_lcb")) if prev is not None else None
            delta_lcb = (out_sm_lcb - prev_sm_lcb) if prev_sm_lcb is not None else None

            # ── Asymmetric Statistical Schmitt Trigger for `Pre-Move Building` ──
            if is_act:
                stage = "actionable"
                building_dir: Optional[str] = None
                bld_entered_at: Optional[str] = None
                bld_entered_ep: Optional[float] = None
                bld_entry_px: Optional[float] = None
                bld_streak_dir = "neutral"
                bld_streak_cnt = 0
                bld_cd_rem = 0
                bld_last_exit_ep: Optional[float] = None
            elif prev is None:
                qual_bld = _qualifies_building_entry(
                    False, out_sm_ev, out_sm_lcb, cand_dir, sm_reg_probs, sm_exc_margin
                )
                if qual_bld:
                    stage = "building"
                    building_dir = cand_dir
                    bld_entered_at = now_iso
                    bld_entered_ep = now_s
                    bld_entry_px = cur_px
                    bld_streak_dir = cand_dir
                    bld_streak_cnt = 1
                else:
                    stage = "neutral"
                    building_dir = None
                    bld_entered_at = None
                    bld_entered_ep = None
                    bld_entry_px = None
                    bld_streak_dir = "neutral"
                    bld_streak_cnt = 0
                bld_cd_rem = 0
                bld_last_exit_ep = None
            else:
                prev_stage = str(prev.get("pre_move_stage") or "neutral")
                prev_bld_dir = prev.get("building_direction")
                prev_bld_streak_dir = str(prev.get("building_streak_dir") or "neutral")
                prev_bld_streak_cnt = int(prev.get("building_streak_count") or 0)
                prev_bld_cd = int(prev.get("building_cooldown_scans") or 0)
                prev_bld_exit_ep = _safe_float(prev.get("building_last_exit_epoch"))
                prev_bld_entered_at = prev.get("building_entered_at")
                prev_bld_entered_ep = _safe_float(prev.get("building_entered_epoch"))
                prev_bld_entry_px = _safe_float(prev.get("building_entry_price"))

                if prev_stage == "building":
                    hold_side = str(prev_bld_dir or cand_dir)
                    hold_ev = sm_ev_long if hold_side == "long" else sm_ev_short
                    hold_lcb = sm_lcb_long if hold_side == "long" else sm_lcb_short
                    drop_bld = _should_drop_building(
                        hold_ev, hold_lcb, hold_side, sm_reg_probs, sm_exc_margin
                    )
                    if not drop_bld:
                        # HOLD in building across minor tick noise with sticky timestamp
                        stage = "building"
                        building_dir = hold_side
                        bld_entered_at = prev_bld_entered_at or now_iso
                        bld_entered_ep = prev_bld_entered_ep if prev_bld_entered_ep is not None else now_s
                        bld_entry_px = prev_bld_entry_px if prev_bld_entry_px is not None else cur_px
                        bld_streak_dir = hold_side
                        bld_streak_cnt = max(2, prev_bld_streak_cnt)
                        bld_cd_rem = 0
                        bld_last_exit_ep = None
                    else:
                        # Genuine invalidation -> drop to neutral and enforce re-entry cooldown
                        stage = "neutral"
                        building_dir = None
                        bld_entered_at = None
                        bld_entered_ep = None
                        bld_entry_px = None
                        bld_streak_dir = "neutral"
                        bld_streak_cnt = 0
                        bld_cd_rem = _COOLDOWN_SCANS
                        bld_last_exit_ep = now_s
                else:
                    qual_bld = _qualifies_building_entry(
                        False, out_sm_ev, out_sm_lcb, cand_dir, sm_reg_probs, sm_exc_margin
                    )
                    if qual_bld:
                        bld_streak_dir = cand_dir
                        bld_streak_cnt = prev_bld_streak_cnt + 1 if prev_bld_streak_dir == cand_dir else 1
                    else:
                        bld_streak_dir = "neutral"
                        bld_streak_cnt = 0

                    bld_in_cd = (
                        prev_bld_cd > 0
                        and (prev_bld_exit_ep is None or (now_s - prev_bld_exit_ep) < cooldown_max_sec)
                    )
                    bld_shock_bypass = out_sm_lcb > 0.5 * ev_se
                    enter_bld = (
                        qual_bld
                        and (bld_streak_cnt >= 2 or out_sm_lcb > 0.0)
                        and (not bld_in_cd or bld_shock_bypass)
                        and (not in_cooldown or shock_bypass)
                    )
                    if enter_bld:
                        stage = "building"
                        building_dir = cand_dir
                        bld_entered_at = now_iso
                        bld_entered_ep = now_s
                        bld_entry_px = cur_px
                        bld_cd_rem = 0
                        bld_last_exit_ep = None
                        if transition == "steady":
                            transition = "building"
                    else:
                        stage = "neutral"
                        building_dir = None
                        bld_entered_at = None
                        bld_entered_ep = None
                        bld_entry_px = None
                        bld_cd_rem = max(0, prev_bld_cd - 1)
                        bld_last_exit_ep = prev_bld_exit_ep if bld_cd_rem > 0 else None

            if not is_act and stage == "building":
                building_count += 1

            eff_entered_at = entered_at if is_act else bld_entered_at if stage == "building" else None
            eff_entered_ep = entered_epoch if is_act else bld_entered_ep if stage == "building" else None
            eff_entry_px = entry_px if is_act else bld_entry_px if stage == "building" else None

            ret_pct = None
            age_sec = None
            if (is_act or stage == "building") and cur_px is not None and cur_px > 0 and eff_entry_px is not None and eff_entry_px > 0:
                ret_pct = round(((cur_px - eff_entry_px) / eff_entry_px) * 100.0, 4)
            if (is_act or stage == "building") and eff_entered_ep is not None:
                age_sec = int(max(0.0, now_s - eff_entered_ep))

            item["signal_state"]["direction"] = cur_dir
            item["signal_state"]["candidate_direction"] = cand_dir
            item["signal_state"]["building_direction"] = building_dir
            item["signal_state"]["is_actionable"] = is_act
            item["signal_state"]["pre_move_stage"] = stage
            item["signal_state"]["dominant_regime"] = sm_dom_r
            item["signal_state"]["delta_lcb"] = round(delta_lcb, 4) if delta_lcb is not None else None
            item["signal_state"]["transition"] = transition
            item["signal_state"]["smoothed_ev"] = round(out_sm_ev, 4)
            item["signal_state"]["smoothed_ev_lcb"] = round(out_sm_lcb, 4)
            item["signal_state"]["entered_at"] = eff_entered_at
            item["signal_state"]["building_entered_at"] = bld_entered_at if stage == "building" else None
            item["signal_state"]["entry_price"] = round(eff_entry_px, 8) if eff_entry_px is not None else None
            item["signal_state"]["return_since_entry_pct"] = ret_pct
            item["signal_state"]["active_age_seconds"] = age_sec

            pending_prev_state[state_key] = {
                "direction": cur_dir,
                "pre_move_stage": stage,
                "building_direction": building_dir,
                "building_entered_at": bld_entered_at if stage == "building" else None,
                "building_entered_epoch": bld_entered_ep if stage == "building" else None,
                "building_entry_price": bld_entry_px if stage == "building" else None,
                "building_streak_dir": bld_streak_dir,
                "building_streak_count": bld_streak_cnt,
                "building_cooldown_scans": bld_cd_rem,
                "building_last_exit_epoch": bld_last_exit_ep,
                "dominant_regime": sm_dom_r,
                "smoothed_regime_probs": sm_reg_probs,
                "smoothed_excursion_margin": sm_exc_margin,
                "smoothed_ev": out_sm_ev,
                "smoothed_ev_lcb": out_sm_lcb,
                "smoothed_ev_long": sm_ev_long,
                "smoothed_ev_short": sm_ev_short,
                "smoothed_lcb_long": sm_lcb_long,
                "smoothed_lcb_short": sm_lcb_short,
                "qualify_streak_dir": streak_dir,
                "qualify_streak_count": streak_count,
                "entered_at": entered_at if is_act else None,
                "entered_epoch": entered_epoch if is_act else None,
                "entry_price": entry_px if is_act else None,
                "cooldown_dir": cd_dir,
                "cooldown_scans_remaining": cd_rem,
                "last_exit_epoch": last_exit_ep,
                "last_update_epoch": now_s,
                # Preserve 5-pillar ranking EWMA & Schmitt state across scans
                "ignition_status": prev.get("ignition_status") if prev is not None else "coiling",
                "smoothed_s": prev.get("smoothed_s") if prev is not None else None,
                "smoothed_smart_money": prev.get("smoothed_smart_money") if prev is not None else None,
                "smoothed_ignition": prev.get("smoothed_ignition") if prev is not None else None,
                "smoothed_setup_score": prev.get("smoothed_setup_score") if prev is not None else None,
            }

        results.sort(key=lambda r: r["quant"]["ev_lcb"], reverse=True)

        # ── Part 1: 5-Pillar Setup Ranking, Anti-Chase Location, Imminent Ignition & Anti-Flap Hysteresis ──
        def _masked_mean(vals: Sequence[Optional[float]]) -> Optional[float]:
            clean = [float(v) for v in vals if v is not None and math.isfinite(v)]
            return (sum(clean) / len(clean)) if clean else None

        def _clamp(v: float, lo: float, hi: float) -> float:
            return lo if v < lo else hi if v > hi else v

        def _get_rank_z(row_idx: int, feat_name: str, use_raw_atr_fallback: bool = False) -> Optional[float]:
            j = FEATURE_INDEX.get(feat_name)
            if j is None:
                return None
            # Prefer cross-sectional unbounded robust Z when available (n >= 4 with spread)
            zv_cs = z_cs_mat[row_idx, j]
            if math.isfinite(zv_cs):
                return float(zv_cs)
            zv = z_mat[row_idx, j]
            if math.isfinite(zv):
                if use_raw_atr_fallback and abs(float(zv)) <= 1.0 and math.isfinite(raw_mat[row_idx, j]):
                    # For small n (<4), raw vwap/ema20 stretch is already in ATR-sigma units
                    return _clamp(float(raw_mat[row_idx, j]), -5.0, 5.0)
                return float(zv)
            if use_raw_atr_fallback and math.isfinite(raw_mat[row_idx, j]):
                return _clamp(float(raw_mat[row_idx, j]), -5.0, 5.0)
            return None

        # Map symbol -> original matrix row index (results were sorted by ev_lcb)
        sym_to_row_idx = {str(candidates[i]["symbol"]).upper(): i for i in range(n)}

        # Precompute cross-sectional edge inputs & median N_eff across candidates
        edge_lcb_arr = np.full(n, np.nan, dtype=np.float64)
        edge_ev_arr = np.full(n, np.nan, dtype=np.float64)
        edge_asym_arr = np.full(n, np.nan, dtype=np.float64)
        rank_dirs: List[str] = []
        pos_neffs: List[float] = []

        for idx_r, item in enumerate(results):
            sig = item["signal_state"]
            q_obj = item["quant"]
            is_act_r = bool(sig.get("is_actionable"))
            stage_r = str(sig.get("pre_move_stage") or "neutral")
            if is_act_r and sig.get("direction") in ("long", "short"):
                r_dir = str(sig["direction"])
            elif stage_r == "building" and sig.get("building_direction") in ("long", "short"):
                r_dir = str(sig["building_direction"])
            else:
                r_dir = str(sig.get("candidate_direction") or "long")
                if r_dir not in ("long", "short"):
                    r_dir = "long"
            rank_dirs.append(r_dir)

            sm_ev_r = _safe_float(sig.get("smoothed_ev"))
            sm_lcb_r = _safe_float(sig.get("smoothed_ev_lcb"))
            if sm_ev_r is None:
                sm_ev_r = _safe_float(q_obj.get("expected_value_atr"))
            if sm_lcb_r is None:
                sm_lcb_r = _safe_float(q_obj.get("ev_lcb"))
            if sm_lcb_r is not None:
                edge_lcb_arr[idx_r] = sm_lcb_r
            if sm_ev_r is not None:
                edge_ev_arr[idx_r] = sm_ev_r

            mfe_r = _safe_float(q_obj.get("expected_mfe_atr"))
            mae_r = _safe_float(q_obj.get("expected_mae_atr"))
            if mfe_r is not None and mae_r is not None:
                up_exc = max(0.0, mfe_r)
                dn_exc = abs(min(0.0, mae_r))
                if r_dir == "long":
                    edge_asym_arr[idx_r] = math.log(max(up_exc, 1e-4) / max(dn_exc, 1e-4))
                else:
                    edge_asym_arr[idx_r] = math.log(max(dn_exc, 1e-4) / max(up_exc, 1e-4))

            ne = _safe_float(q_obj.get("effective_neighbors"))
            if ne is not None and ne > 0.0:
                pos_neffs.append(ne)

        median_n_eff = float(np.median(pos_neffs)) if pos_neffs else _BETA_PRIOR_STRENGTH
        median_n_eff = max(median_n_eff, 1.0)

        def _cs_robust_z_1d(arr: np.ndarray, fallback_scale: float = 1.0) -> np.ndarray:
            out = np.full(arr.size, np.nan, dtype=np.float64)
            valid = np.isfinite(arr)
            cnt = int(valid.sum())
            if cnt == 0:
                return out
            if cnt >= 4:
                vals = arr[valid]
                med = float(np.median(vals))
                mad = float(np.median(np.abs(vals - med)))
                sigma = 1.4826 * mad if mad > _EPS else float(np.std(vals))
                if sigma > _EPS:
                    out[valid] = np.clip((vals - med) / sigma, -5.0, 5.0)
                    return out
            out[valid] = np.clip(arr[valid] * fallback_scale, -5.0, 5.0)
            return out

        z_edge_lcb = _cs_robust_z_1d(edge_lcb_arr, fallback_scale=1.5)
        z_edge_ev = _cs_robust_z_1d(edge_ev_arr, fallback_scale=1.5)
        z_edge_asym = _cs_robust_z_1d(edge_asym_arr, fallback_scale=0.6)

        alpha_rank = _EWMA_ALPHA
        base_weights = {
            "edge": 0.32,
            "location": 0.22,
            "smart_money": 0.20,
            "ignition": 0.18,
            "regime": 0.08,
        }

        for idx_r, item in enumerate(results):
            sym = item["symbol"]
            row_idx = sym_to_row_idx[sym]
            sig = item["signal_state"]
            q_obj = item["quant"]
            deriv_i = item.get("derivatives") or {}
            pos_tier = str(deriv_i.get("positioning_tier") or "bulk_only")
            reg_p = item["regime_probs"]
            r_dir = rank_dirs[idx_r]
            d_sign = 1.0 if r_dir == "long" else -1.0

            state_key = (market, timeframe, sym)
            prev_st = pending_prev_state.get(state_key) if update_state else prev_state_snapshot.get(state_key)

            # Pillar 1 — Statistical Edge
            edge_parts: List[Optional[float]] = [
                float(z_edge_lcb[idx_r]) if math.isfinite(z_edge_lcb[idx_r]) else None,
                float(z_edge_ev[idx_r]) if math.isfinite(z_edge_ev[idx_r]) else None,
                float(z_edge_asym[idx_r]) if math.isfinite(z_edge_asym[idx_r]) else None,
            ]
            raw_edge = _masked_mean(edge_parts)
            n_eff_val = max(0.0, float(q_obj.get("effective_neighbors") or 0.0))
            reliability = (n_eff_val / (n_eff_val + median_n_eff)) if n_eff_val > 0.0 else 0.0
            pillar_edge = _clamp(math.tanh(0.75 * (raw_edge if raw_edge is not None else 0.0)) * reliability, -1.0, 1.0)

            # Pillar 2 — Anti-Chase Dip / Rip Location
            z_vwap = _get_rank_z(row_idx, "vwap_stretch_atr", use_raw_atr_fallback=True)
            z_ema20 = _get_rank_z(row_idx, "ema20_stretch_atr", use_raw_atr_fallback=True)
            stretch_mean = _masked_mean([z_vwap, z_ema20])
            raw_s: Optional[float] = (-d_sign * stretch_mean) if stretch_mean is not None else None

            prev_sm_s = _safe_float(prev_st.get("smoothed_s")) if prev_st is not None else None
            if raw_s is not None and prev_sm_s is not None:
                sm_s: Optional[float] = (1.0 - alpha_rank) * prev_sm_s + alpha_rank * raw_s
            elif raw_s is not None:
                sm_s = raw_s
            else:
                sm_s = prev_sm_s

            if sm_s is not None:
                raw_loc = (
                    math.tanh(sm_s)
                    - 0.50 * max(0.0, -sm_s)
                    - 0.35 * max(0.0, sm_s - 2.0)
                )
                pillar_location = _clamp(raw_loc, -1.0, 1.0)
            else:
                pillar_location = 0.0

            # Pillar 3 — Smart Money & Fuel (strictly None if ALL derivatives Z-scores are None)
            z_wrd = _get_rank_z(row_idx, "whale_retail_divergence")
            z_oi_abs_r = _get_rank_z(row_idx, "oi_absorption")
            z_fund = _get_rank_z(row_idx, "funding_annualized_pct")
            z_spot_perp = _get_rank_z(row_idx, "spot_perp_vol_ratio")
            sm_inputs: List[Optional[float]] = [
                (d_sign * z_wrd) if z_wrd is not None else None,
                z_oi_abs_r,
                (-d_sign * z_fund) if z_fund is not None else None,
                z_spot_perp,
            ]
            raw_sm_mean = _masked_mean(sm_inputs)
            raw_sm: Optional[float] = math.tanh(0.75 * raw_sm_mean) if raw_sm_mean is not None else None
            prev_sm_smart = _safe_float(prev_st.get("smoothed_smart_money")) if prev_st is not None else None
            if raw_sm is not None and prev_sm_smart is not None:
                sm_smart: Optional[float] = _clamp((1.0 - alpha_rank) * prev_sm_smart + alpha_rank * raw_sm, -1.0, 1.0)
            elif raw_sm is not None:
                sm_smart = _clamp(raw_sm, -1.0, 1.0)
            else:
                # Keep None strictly when no derivatives features exist (zero fabrication!)
                sm_smart = prev_sm_smart if (prev_sm_smart is not None and pos_tier != "bulk_only") else None
            pillar_smart_money: Optional[float] = sm_smart

            # Pillar 4 — Imminent Ignition Spark
            z_taker = _get_rank_z(row_idx, "taker_bs_log")
            z_oi15 = _get_rank_z(row_idx, "oi_accel_15m")
            z_rvol = _get_rank_z(row_idx, "rvol_log")
            z_mtf = _get_rank_z(row_idx, "mtf_alignment")
            z_atr_pct = _get_rank_z(row_idx, "atr_percentile")
            ign_inputs: List[Optional[float]] = [
                (d_sign * z_taker) if z_taker is not None else None,
                z_oi15,
                z_rvol,
                (d_sign * z_mtf) if z_mtf is not None else None,
                (-0.5 * z_atr_pct) if z_atr_pct is not None else None,
            ]
            ign_finite = [float(v) for v in ign_inputs if v is not None and math.isfinite(v)]
            ign_avail = len(ign_finite)
            ign_pos = sum(1 for v in ign_finite if v > 0.0)
            raw_ign_mean = (sum(ign_finite) / ign_avail) if ign_avail > 0 else None
            raw_ign: Optional[float] = math.tanh(0.75 * raw_ign_mean) if raw_ign_mean is not None else None
            prev_sm_ign = _safe_float(prev_st.get("smoothed_ignition")) if prev_st is not None else None
            if raw_ign is not None and prev_sm_ign is not None:
                sm_ign: Optional[float] = _clamp((1.0 - alpha_rank) * prev_sm_ign + alpha_rank * raw_ign, -1.0, 1.0)
            elif raw_ign is not None:
                sm_ign = _clamp(raw_ign, -1.0, 1.0)
            else:
                sm_ign = prev_sm_ign
            pillar_ignition: Optional[float] = sm_ign

            # Pillar 5 — Regime Quality
            p_coil = float(reg_p.get("coil", 0.0))
            p_squeeze = float(reg_p.get("squeeze_stress", 0.0))
            p_trend = float(reg_p.get("trend", 0.0))
            p_chop = float(reg_p.get("chop", 0.0))
            pillar_regime = _clamp((p_coil + p_squeeze + p_trend) - 1.5 * p_chop, -1.0, 1.0)

            # Dead-volume statistical guard (zero hardcoded price/volume cutoffs)
            is_dead_volume = z_rvol is not None and math.isfinite(z_rvol) and z_rvol < -1.0

            # Anti-Flap Schmitt Hysteresis for `ignition_status`
            prev_ign_status = str(prev_st.get("ignition_status") or "coiling") if prev_st is not None else "coiling"
            if prev_ign_status == "extended":
                is_extended = sm_s is not None and sm_s <= -0.75
            else:
                is_extended = sm_s is not None and sm_s < -1.05

            if is_extended:
                ignition_status = "extended"
            elif is_dead_volume:
                ignition_status = "coiling"
            elif prev_ign_status == "igniting":
                ignition_status = "igniting" if (sm_ign is not None and sm_ign >= 0.05) else "coiling"
            else:
                if sm_ign is not None and sm_ign > 0.15 and ign_avail >= 2 and ign_pos >= 2:
                    ignition_status = "igniting"
                else:
                    ignition_status = "coiling"

            # Confluence Tier (from smoothed values + Schmitt-held ignition_status)
            if (
                pos_tier in ("full", "partial_ls")
                and sm_smart is not None
                and sm_smart > 0.0
                and ignition_status == "igniting"
                and (sm_s is None or sm_s <= 2.5)
            ):
                confluence_tier = "full_confluence"
            elif sm_smart is not None and sm_smart > 0.0:
                confluence_tier = "fuel_aligned"
            else:
                confluence_tier = "tech_only"

            # Setup Archetype
            if ignition_status == "extended":
                setup_archetype = "extended_late"
            elif d_sign > 0.0 and pillar_location >= 0.0 and (
                (sm_smart is not None and sm_smart > 0.0) or (p_coil + p_squeeze) >= p_trend
            ):
                setup_archetype = "dip_accumulation"
            elif d_sign < 0.0 and pillar_location >= 0.0 and (
                (sm_smart is not None and sm_smart > 0.0) or (p_coil + p_squeeze) >= p_trend
            ):
                setup_archetype = "rip_distribution"
            elif ignition_status == "igniting" and (p_coil + p_squeeze) > p_trend:
                setup_archetype = "squeeze_ignition"
            else:
                setup_archetype = "trend_continuation"

            # EWMA-Smoothed Setup Score (0–100) with dynamic weight renormalization
            pillar_vals: Dict[str, Optional[float]] = {
                "edge": pillar_edge,
                "location": pillar_location,
                "smart_money": pillar_smart_money,
                "ignition": pillar_ignition,
                "regime": pillar_regime,
            }
            w_sum_p = 0.0
            weighted_p = 0.0
            for pk, pw in base_weights.items():
                pv = pillar_vals[pk]
                if pv is not None and math.isfinite(pv):
                    weighted_p += pw * pv
                    w_sum_p += pw
            composite = (weighted_p / w_sum_p) if w_sum_p > _EPS else 0.0
            if confluence_tier == "full_confluence":
                composite += 0.08
            elif confluence_tier == "fuel_aligned":
                composite += 0.03
            if ignition_status == "extended":
                composite -= 0.08
            if is_dead_volume:
                composite -= 0.18 * min(2.0, abs(float(z_rvol)) - 1.0)
            dom_regime_r = str(
                sig.get("dominant_regime") or max(REGIME_NAMES, key=lambda m: reg_p.get(m, 0.0))
            )
            chop_tier = 1 if dom_regime_r == "chop" else 0
            if chop_tier == 1:
                composite -= 0.15 * p_chop
            raw_setup_score = 50.0 * (1.0 + math.tanh(1.35 * composite))
            prev_setup_score = _safe_float(prev_st.get("smoothed_setup_score")) if prev_st is not None else None
            if prev_setup_score is not None:
                sm_setup_score = (1.0 - alpha_rank) * prev_setup_score + alpha_rank * raw_setup_score
            else:
                sm_setup_score = raw_setup_score
            sm_setup_score = _clamp(sm_setup_score, 0.0, 100.0)

            # Persist ranking EWMA & Schmitt state ONLY when update_state=True
            if update_state and state_key in pending_prev_state:
                pending_prev_state[state_key]["ignition_status"] = ignition_status
                pending_prev_state[state_key]["smoothed_s"] = sm_s
                pending_prev_state[state_key]["smoothed_smart_money"] = sm_smart
                pending_prev_state[state_key]["smoothed_ignition"] = sm_ign
                pending_prev_state[state_key]["smoothed_setup_score"] = sm_setup_score

            item["setup_ranking"] = {
                "direction": r_dir,
                "setup_rank": None,
                "setup_score": round(sm_setup_score, 1),
                "ignition_status": ignition_status,
                "confluence_tier": confluence_tier,
                "setup_archetype": setup_archetype,
                "chop_tier": chop_tier,
                "pillars": {
                    "edge": round(pillar_edge, 4),
                    "location": round(pillar_location, 4),
                    "smart_money": round(pillar_smart_money, 4) if pillar_smart_money is not None else None,
                    "ignition": round(pillar_ignition, 4) if pillar_ignition is not None else None,
                    "regime": round(pillar_regime, 4),
                },
            }
            sig["setup_score"] = round(sm_setup_score, 1)
            sig["ignition_status"] = ignition_status
            sig["confluence_tier"] = confluence_tier
            sig["setup_archetype"] = setup_archetype
            sig["setup_rank"] = None

        # Strict Anti-Jitter Directional Ranking (#1, #2, #3...) per side among actionable & building
        if update_state:
            for side in ("long", "short"):
                side_items = [
                    it
                    for it in results
                    if it["setup_ranking"]["direction"] == side
                    and str(it["signal_state"].get("pre_move_stage") or "neutral") in ("actionable", "building")
                ]
                side_items.sort(
                    key=lambda it: (
                        0 if it["signal_state"].get("pre_move_stage") == "actionable" else 1,
                        int(it["setup_ranking"].get("chop_tier", 1 if str(it["signal_state"].get("dominant_regime") or "") == "chop" else 0)),
                        0 if it["setup_ranking"]["ignition_status"] == "igniting" else 1 if it["setup_ranking"]["ignition_status"] == "coiling" else 2,
                        -round(float(it["setup_ranking"]["setup_score"]), 1),
                        -round(float(_safe_float(it["signal_state"].get("smoothed_ev_lcb")) or float(it["quant"]["ev_lcb"])), 3),
                        it["symbol"],
                    )
                )
                for rank_idx, it in enumerate(side_items, start=1):
                    it["setup_ranking"]["setup_rank"] = rank_idx
                    it["signal_state"]["setup_rank"] = rank_idx

            rank_map_out = {
                it["symbol"]: it["setup_ranking"]["setup_rank"] for it in results
            }
            with self._state_lock:
                if self._reset_generation == gen_at_start:
                    self._prev_state.update(pending_prev_state)
                    self._last_rank_cache[(market, timeframe)] = rank_map_out
        else:
            cached_ranks = cached_ranks_snapshot
            for it in results:
                cached_r = cached_ranks.get(it["symbol"])
                it["setup_ranking"]["setup_rank"] = cached_r
                it["signal_state"]["setup_rank"] = cached_r

        summary = {
            "coin_count": n,
            "actionable_count": actionable_count,
            "building_count": building_count,
            "regime_distribution": {m: round(c / n, 4) for m, c in regime_counts.items()},
            "mean_ev_atr": round(mean_ev, 4),
            "ev_dispersion_atr": round(ev_std, 4),
            "upper_tail_rank_threshold": round(upper_tail_threshold, 4),
        }
        return results, summary

    async def _maybe_record_and_resolve_snapshots(
        self,
        market: str,
        timeframe: str,
        scored: Sequence[Dict[str, Any]],
    ) -> None:
        now_s = time.time()
        tf_sec = TIMEFRAME_SECONDS.get(timeframe, 3600)
        price_map = {r["symbol"]: float(r["price"]) for r in scored if r.get("price")}

        # 1) Resolve matured unresolved snapshots
        unresolved = await self.storage.fetch_unresolved_snapshots(market=market, timeframe=timeframe, limit=300)
        resolved_any = False
        for row in unresolved:
            sym = str(row.get("symbol") or "").upper()
            cur_px = price_map.get(sym)
            entry_px = _safe_float(row.get("entry_price"))
            entry_atr = _safe_float(row.get("entry_atr"))
            if cur_px is None or entry_px is None or entry_atr is None or entry_atr <= _EPS:
                continue
            try:
                dt = datetime.fromisoformat(str(row.get("created_at") or "").replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                age_sec = now_s - dt.timestamp()
            except ValueError:
                continue

            patch: Dict[str, Any] = {}
            ret_atr = round((cur_px - entry_px) / entry_atr, 5)
            if age_sec >= 3600 and row.get("y_1h") is None:
                patch["y_1h"] = ret_atr
            if age_sec >= 14400 and row.get("y_4h") is None:
                patch["y_4h"] = ret_atr
                patch["mfe_4h"] = max(ret_atr, float(row.get("mfe_4h") or ret_atr))
                patch["mae_4h"] = min(ret_atr, float(row.get("mae_4h") or ret_atr))
            if age_sec >= 43200 and row.get("y_12h") is None:
                patch["y_12h"] = ret_atr
            if age_sec >= 86400 and row.get("y_24h") is None:
                patch["y_24h"] = ret_atr
                patch["resolved_at"] = datetime.now(timezone.utc).isoformat()
            if patch and row.get("id"):
                await self.storage.update_snapshot_outcomes(str(row["id"]), patch)
                resolved_any = True

        # 2) Record new snapshots (Supabase 500 MB guardrail: at most 1 per (symbol, timeframe, candle_bucket))
        now_iso = datetime.fromtimestamp(now_s, tz=timezone.utc).isoformat()
        cur_bucket = compute_candle_bucket(now_iso, timeframe)
        to_insert: List[Dict[str, Any]] = []
        for item in scored:
            if not item.get("price") or not item.get("atr"):
                continue
            s_key = f"{market}:{timeframe}:{item['symbol']}"
            if self._last_snapshot_bucket.get(s_key) == cur_bucket:
                continue
            deriv = item.get("derivatives") or {}
            fr = _safe_float(deriv.get("funding_rate"))
            fr_int = _safe_float(deriv.get("funding_interval_hours")) or 8.0
            to_insert.append(
                {
                    "symbol": item["symbol"],
                    "timeframe": timeframe,
                    "market": market,
                    "z_vector": item["z_vector"],
                    "regime_probs": item["regime_probs"],
                    "entry_price": item["price"],
                    "entry_atr": item["atr"],
                    "funding_rate_hourly": (fr / max(fr_int, 0.5)) if fr is not None else None,
                    "created_at": now_iso,
                }
            )
            self._last_snapshot_bucket[s_key] = cur_bucket

        if to_insert:
            await self.storage.insert_snapshots(to_insert)

        if resolved_any:
            resolved_rows = await self.storage.fetch_snapshots(
                market=market, timeframe=timeframe, limit=2500, resolved_only=True
            )
            if resolved_rows:
                await self._refresh_ic_state(market, timeframe, resolved_rows)

    async def _fetch_bars_for_symbol(
        self, symbol: str, timeframe: str, market: str
    ) -> List[Dict[str, float]]:
        try:
            from market import fetch_ohlcv as mkt_fetch_ohlcv

            payload = await mkt_fetch_ohlcv(symbol, timeframe, asset_class=market)
            candles = (payload or {}).get("candles") or []
            if candles:
                return [
                    {
                        "timestamp": float(c.get("timestamp") or 0.0),
                        "open": float(c.get("open") or 0.0),
                        "high": float(c.get("high") or 0.0),
                        "low": float(c.get("low") or 0.0),
                        "close": float(c.get("close") or 0.0),
                        "volume": float(c.get("volume") or 0.0),
                    }
                    for c in candles[-140:]
                    if c.get("close") is not None
                ]
        except Exception:
            pass
        if market == "crypto":
            return await self.collector.fetch_historical_klines(symbol, interval=timeframe, limit=140)
        return []

    async def get_engine_health(self, market: str = "crypto", timeframe: str = "1h") -> Dict[str, Any]:
        ic_state = await self.get_ic_state(market, timeframe)
        storage_status = self.storage.get_status()
        coverage = self.get_universe_coverage()
        return {
            "sample_count": int(ic_state.get("sample_count") or 0),
            "oos_hit_rate": ic_state.get("oos_hit_rate"),
            "mean_realized_ev_atr": ic_state.get("mean_realized_ev_atr"),
            "effective_n": ic_state.get("effective_n") or {},
            "learned_ic_weights": ic_state.get("ic_weights") or {},
            "persistence_mode": storage_status["persistence_mode"],
            "storage": storage_status,
            "exchange_health": self.collector.get_exchange_health(),
            "bootstrap_done": self._bootstrap_done,
            "universe_total": coverage["universe_total"],
            "universe_studied": coverage["universe_studied"],
            "full_ls_studied": coverage["full_ls_studied"],
            "ls_studied": coverage["ls_studied"],
            "fast_tracked_count": coverage["fast_tracked_count"],
            "updated_at": ic_state.get("updated_at"),
        }

    @staticmethod
    def _slice_scan_payload(payload: Dict[str, Any], lim: int) -> Dict[str, Any]:
        coins = payload.get("coins")
        if not isinstance(coins, list) or len(coins) <= lim:
            return payload
        return {**payload, "coins": coins[:lim]}

    def _get_cached_payload(self, cache_key: str, lim: int, *, allow_stale: bool = False) -> Optional[Dict[str, Any]]:
        now_m = time.monotonic()
        with self._state_lock:
            stored_lim = self._scan_cache_limit.get(cache_key, 0)
            if stored_lim < lim:
                return None
            fresh = self._scan_cache.get(cache_key)
            if fresh is not None and now_m < fresh[0]:
                return self._slice_scan_payload(fresh[1], lim)
            if allow_stale:
                stale = self._stale_scan_cache.get(cache_key)
                if stale is not None and now_m < stale[0]:
                    return self._slice_scan_payload(stale[1], lim)
        return None

    def _spawn_background_refresh(
        self,
        *,
        mkt: str,
        tf: str,
        lim: int,
        enrich_top_n: int,
        cache_key: str,
    ) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        loop_tasks = self._refresh_tasks_by_loop.get(loop)
        if loop_tasks is None:
            loop_tasks = {}
            self._refresh_tasks_by_loop[loop] = loop_tasks
        task_key = (mkt, tf)
        existing = loop_tasks.get(task_key)
        if existing is not None and not existing.done():
            return

        async def _refresh() -> None:
            lock = self._get_scan_lock(mkt, tf)
            if lock.locked():
                return
            async with lock:
                # Re-check freshness after acquiring lock
                if self._get_cached_payload(cache_key, lim, allow_stale=False) is not None:
                    return
                try:
                    await self._execute_scan_unlocked(
                        tf=tf,
                        mkt=mkt,
                        lim=lim,
                        enrich_top_n=enrich_top_n,
                        cleaned_extras=[],
                        cache_key=cache_key,
                    )
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    logger.debug("Background stale-while-revalidate refresh failed for %s: %s", cache_key, exc)

        loop_tasks[task_key] = loop.create_task(_refresh())

    async def scan_market(
        self,
        timeframe: str = "1h",
        limit: int = 500,
        market: str = "crypto",
        enrich_top_n: int = TIER2_LIQUID_SIZE,
        extra_symbols: Optional[Sequence[str]] = None,
        force_refresh: bool = False,
        allow_stale: bool = True,
    ) -> Dict[str, Any]:
        tf = timeframe if timeframe in TIMEFRAME_SECONDS else "1h"
        mkt = (market or "crypto").strip().lower()
        lim = max(1, min(int(limit), 500))

        cleaned_extras = list(
            dict.fromkeys(
                s.strip().upper()
                for s in (extra_symbols or ())
                if s and isinstance(s, str) and len(s.strip()) <= 32 and ".." not in s
            )
        )[:MAX_EXTRA_SYMBOLS]
        if cleaned_extras and mkt == "crypto":
            self.register_extra_symbols(cleaned_extras)

        # Align cache key across HTTP routes (any limit, optional watchlist extra_symbols)
        # and the 24/7 background scanner loop; slice `coins` to `lim` after lookup.
        cache_key = f"{mkt}:{tf}"
        if not force_refresh:
            fresh_hit = self._get_cached_payload(cache_key, lim, allow_stale=False)
            if fresh_hit is not None:
                return fresh_hit

            if allow_stale:
                stale_hit = self._get_cached_payload(cache_key, lim, allow_stale=True)
                if stale_hit is not None:
                    lock = self._get_scan_lock(mkt, tf)
                    if not lock.locked():
                        with self._state_lock:
                            refresh_lim = max(lim, self._scan_cache_limit.get(cache_key, lim))
                        self._spawn_background_refresh(
                            mkt=mkt,
                            tf=tf,
                            lim=refresh_lim,
                            enrich_top_n=enrich_top_n,
                            cache_key=cache_key,
                        )
                    return stale_hit

        async with self._get_scan_lock(mkt, tf):
            if not force_refresh:
                fresh_hit = self._get_cached_payload(cache_key, lim, allow_stale=False)
                if fresh_hit is not None:
                    return fresh_hit
            return await self._execute_scan_unlocked(
                tf=tf,
                mkt=mkt,
                lim=lim,
                enrich_top_n=enrich_top_n,
                cleaned_extras=cleaned_extras,
                cache_key=cache_key,
            )

    async def _execute_scan_unlocked(
        self,
        *,
        tf: str,
        mkt: str,
        lim: int,
        enrich_top_n: int,
        cleaned_extras: List[str],
        cache_key: str,
    ) -> Dict[str, Any]:
        with self._state_lock:
            gen_before = self._reset_generation

        bulk_map: Dict[str, Dict[str, Any]] = {}
        symbols: List[str] = []
        exchange_source = "none"

        if mkt == "crypto":
            bulk_map, exchange_source = await self.collector.fetch_tier1_bulk()
            if bulk_map:
                now_s = time.time()
                sorted_syms = self._update_active_universe(bulk_map, now_ts=now_s)
                if now_s - self._last_fast_track_epoch >= 45.0 or not self._fast_track_queue:
                    self.refresh_anomaly_fast_track(bulk_map, sorted_symbols=sorted_syms, now_ts=now_s)

                # Smart Tier-2 L/S promotion: Top 50 liquid + Top 30 highest-EV / anomaly fast-track mid-caps
                top_liquid = sorted_syms[: min(enrich_top_n, TIER2_LIQUID_SIZE, len(sorted_syms))]
                promoted_midcaps = list(
                    dict.fromkeys([*self._fast_track_queue, *self._last_midcap_ev_top])
                )[:TIER2_PROMOTE_SIZE]
                enrich_targets = list(dict.fromkeys([*top_liquid, *promoted_midcaps]))[: (TIER2_LIQUID_SIZE + TIER2_PROMOTE_SIZE)]

                # When rolling cache is warm (normal prod), avoid blocking HTTP requests on un-cached Tier-2 calls:
                # only enrich targets if cache is cold or small limit; harvester & Tier-2 sweeper handle background enrichment!
                if len(self._kline_cache) < 25 and lim <= 40:
                    bulk_map = await self.collector.enrich_batch_tier2(
                        enrich_targets[: min(24, lim)], bulk_map, max_symbols=min(24, lim)
                    )
                else:
                    # Merge ALL cached Priority A + Priority B Tier-2 L/S data across the entire active universe
                    bulk_map = dict(bulk_map)
                    if hasattr(self.collector, "merge_cached_tier2"):
                        for sym in list(bulk_map.keys()):
                            bulk_map[sym] = self.collector.merge_cached_tier2(sym, bulk_map[sym])
                    else:
                        tier2_cache = getattr(self.collector, "_tier2_cache", {})
                        for sym, cached_t2 in tier2_cache.items():
                            if sym in bulk_map and cached_t2 is not None:
                                merged_t2 = dict(bulk_map[sym])
                                merged_t2.update({k: v for k, v in cached_t2[1].items() if v is not None or k not in merged_t2})
                                bulk_map[sym] = merged_t2

                if tf == "1h" and len(self._kline_cache) >= 1:
                    # Instant full-universe scoring straight from rolling kline cache (< 50ms)
                    cached_valid = [s for s in sorted_syms if len(self._kline_cache.get(s) or ()) >= 30]
                    extra_cached = [
                        s
                        for s in cleaned_extras
                        if s not in cached_valid and len(self._kline_cache.get(s) or ()) >= 30
                    ]
                    symbols = list(dict.fromkeys([*cached_valid, *extra_cached]))[:lim]
                else:
                    symbols = list(dict.fromkeys([*sorted_syms[:lim], *cleaned_extras]))[:lim]
            else:
                symbols = list(DEFAULT_ANCHOR_SYMBOLS)[:lim]
        else:
            try:
                from market import CURATED

                entries = CURATED.get(mkt) or []
                symbols = [sym for sym, _, _ in entries[:lim]]
            except Exception:
                symbols = []

        # Build candidates: read instantly from rolling cache when warm; cold-start fallback capped cleanly
        candidates: List[Dict[str, Any]] = []
        to_fetch: List[str] = []
        cached_bars_snapshot: List[Tuple[str, List[Dict[str, float]], Optional[Dict[str, Any]]]] = []

        for sym in symbols:
            if mkt == "crypto" and tf == "1h" and sym in self._kline_cache and len(self._kline_cache[sym]) >= 30:
                cached_bars_snapshot.append((sym, self._ring_to_bars(self._kline_cache[sym]), bulk_map.get(sym)))
            else:
                to_fetch.append(sym)

        if cached_bars_snapshot:
            candidates.extend(
                await asyncio.to_thread(self._build_cached_candidates_sync, cached_bars_snapshot)
            )
            await asyncio.sleep(0)

        # Bound cold-start / non-1h inline fetches so HTTP requests never stall or spam exchanges
        inline_fetch_cap = min(len(to_fetch), 40 if (mkt != "crypto" or tf != "1h" or len(candidates) == 0) else 0)
        if inline_fetch_cap > 0:
            sem = asyncio.Semaphore(4)

            async def _build_candidate(sym: str) -> Optional[Dict[str, Any]]:
                async with sem:
                    bars = await self._fetch_bars_for_symbol(sym, tf, mkt)
                if mkt == "crypto" and tf == "1h" and bars and len(bars) >= 30:
                    self.store_bars_in_cache(sym, bars)
                feats = compute_technical_features_from_bars(bars) if bars else None
                deriv = bulk_map.get(sym) if mkt == "crypto" else None
                if feats is None:
                    return None
                raw = dict(feats["raw"])
                if mkt == "crypto" and deriv:
                    raw.update(
                        extract_derivatives_raw(
                            deriv,
                            price_change_1h_pct=feats.get("price_change_1h_pct"),
                            atr_pct=feats.get("atr_pct"),
                        )
                    )
                price_val, price_src = _resolve_consistent_price(
                    deriv if mkt == "crypto" else None,
                    float(feats["close"]),
                )
                return {
                    "symbol": sym,
                    "price": price_val,
                    "price_source": price_src,
                    "atr": feats["atr"],
                    "atr_pct": feats.get("atr_pct"),
                    "swing_low": feats.get("swing_low"),
                    "swing_high": feats.get("swing_high"),
                    "price_change_pct": (
                        float(deriv["price_change_24h_pct"])
                        if deriv and deriv.get("price_change_24h_pct") is not None
                        else feats["price_change_pct"]
                    ),
                    "raw_features": raw,
                    "z_self": feats["z_self"],
                    "derivatives": deriv,
                }

            built = await asyncio.gather(*(_build_candidate(s) for s in to_fetch[:inline_fetch_cap]), return_exceptions=True)
            candidates.extend(c for c in built if isinstance(c, dict))

        resolved_rows = await self.storage.fetch_snapshots(
            market=mkt, timeframe=tf, limit=2500, resolved_only=True
        )
        ic_state = await self.get_ic_state(mkt, tf)
        with self._state_lock:
            reset_before_score = self._reset_generation != gen_before
        scored, summary = await asyncio.to_thread(
            self.score_cross_section,
            candidates=candidates,
            resolved_snapshots=resolved_rows,
            timeframe=tf,
            market=mkt,
            ic_state=ic_state if resolved_rows else None,
            update_state=(lim >= 15 and not reset_before_score),
        )
        await asyncio.sleep(0)

        with self._state_lock:
            reset_occurred = self._reset_generation != gen_before

        # Track highest-EV mid-caps & live actionable/building coins for Priority A Tier-2 L/S freshness
        if mkt == "crypto" and not reset_occurred:
            self._last_actionable_symbols = [
                r["symbol"]
                for r in scored
                if (r.get("signal_state") or {}).get("is_actionable") is True
            ][:40]
            self._last_building_symbols = [
                r["symbol"]
                for r in scored
                if (r.get("signal_state") or {}).get("pre_move_stage") == "building"
            ][:40]
            if self._universe_symbols:
                core_set = set(self._universe_symbols[:TIER1_CORE_SIZE])
                midcap_ranked = [
                    r["symbol"]
                    for r in scored
                    if r["symbol"] not in core_set and is_valid_usdt_perp_symbol(r["symbol"])
                ]
                self._last_midcap_ev_top = midcap_ranked[:TIER2_PROMOTE_SIZE]

        # Shadow snapshot logging & outcome resolution (best-effort; skipped if reset ran mid-scan)
        if not reset_occurred:
            try:
                await self._maybe_record_and_resolve_snapshots(mkt, tf, scored)
            except Exception as exc:
                logger.debug("Shadow snapshot update skipped: %s", exc)

        health = await self.get_engine_health(mkt, tf)
        health["exchange_source"] = exchange_source

        # Non-blocking $0 Telegram signal dispatch (crypto full scans; includes watchlist extra_symbols)
        if mkt == "crypto" and lim >= 15 and not reset_occurred:
            try:
                from screener_telegram import get_telegram_dispatcher

                rvol_map: Dict[str, float] = {}
                for cand in candidates:
                    rv_log = _safe_float((cand.get("raw_features") or {}).get("rvol_log"))
                    if rv_log is not None and -10.0 <= rv_log <= 10.0:
                        rv_val = math.exp(rv_log)
                        if math.isfinite(rv_val) and rv_val > 0.0:
                            rvol_map[str(cand["symbol"]).upper()] = rv_val
                get_telegram_dispatcher().enqueue_transitions(
                    market=mkt,
                    timeframe=tf,
                    coins=scored,
                    engine_health=health,
                    rvol_map=rvol_map,
                )
            except Exception as exc:
                logger.warning("Telegram transition enqueue failed: %s: %s", type(exc).__name__, exc)

        payload = {
            "coins": scored,
            "market_summary": {
                **summary,
                "market": mkt,
                "timeframe": tf,
                "exchange_source": exchange_source,
                "universe_total": health["universe_total"],
                "universe_studied": health["universe_studied"],
                "full_ls_studied": health["full_ls_studied"],
                "ls_studied": health["ls_studied"],
                "fast_tracked_count": health["fast_tracked_count"],
            },
            "model_transparency": {
                "sample_count": health["sample_count"],
                "oos_hit_rate": health["oos_hit_rate"],
                "mean_realized_ev_atr": health["mean_realized_ev_atr"],
                "learned_ic_weights": health["learned_ic_weights"],
                "persistence_mode": health["persistence_mode"],
            },
            "engine_health": health,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if not reset_occurred:
            now_m = time.monotonic()
            with self._state_lock:
                if self._reset_generation == gen_before:
                    prev_lim = self._scan_cache_limit.get(cache_key, 0)
                    # Do not let a small partial scan overwrite a full-universe cached snapshot
                    if lim >= prev_lim or cache_key not in self._scan_cache:
                        self._scan_cache[cache_key] = (now_m + SCAN_CACHE_TTL_SEC, payload)
                        self._stale_scan_cache[cache_key] = (now_m + SCAN_STALE_MAX_SEC, payload)
                        self._scan_cache_limit[cache_key] = lim
        return payload

    async def analyze_symbol(
        self,
        symbol: str,
        timeframe: str = "1h",
        market: str = "crypto",
    ) -> Dict[str, Any]:
        sym = (symbol or "").strip().upper()
        tf = timeframe if timeframe in TIMEFRAME_SECONDS else "1h"
        mkt = (market or "crypto").strip().lower()

        bulk_map: Dict[str, Dict[str, Any]] = {}
        deriv: Optional[Dict[str, Any]] = None
        market_coverage = "spot_only"
        if mkt == "crypto":
            self.register_extra_symbols([sym])
            bulk_map, _ = await self.collector.fetch_tier1_bulk()
            lookup_sym = sym.split(":", 1)[1] if ":" in sym else sym
            base_perp = bulk_map.get(lookup_sym) if is_valid_usdt_perp_symbol(lookup_sym) else None
            if base_perp is not None:
                deriv = await self.collector.enrich_symbol_tier2(lookup_sym, base_perp, force_refresh=False)
                p_tier = deriv.get("positioning_tier")
                market_coverage = (
                    "perp_full" if p_tier == "full"
                    else "perp_partial" if p_tier == "partial_ls"
                    else "perp_bulk"
                )
            else:
                deriv = None
                market_coverage = "spot_only"

        bars: List[Dict[str, float]] = []
        if mkt == "crypto" and tf == "1h" and sym in self._kline_cache:
            age = time.time() - self._kline_fetched_at.get(sym, 0.0)
            if age < 300.0 and len(self._kline_cache[sym]) >= 30:
                bars = self._ring_to_bars(self._kline_cache[sym])
        if not bars:
            bars = await self._fetch_bars_for_symbol(sym, tf, mkt)
            if mkt == "crypto" and tf == "1h" and bars and len(bars) >= 30:
                self.store_bars_in_cache(sym, bars)

        feats = compute_technical_features_from_bars(bars) if bars else None
        if feats is None:
            return {
                "symbol": sym,
                "market": mkt,
                "timeframe": tf,
                "error": "Insufficient OHLCV history",
                "derivatives": deriv if mkt == "crypto" else None,
                "market_coverage": market_coverage,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        raw = dict(feats["raw"])
        if mkt == "crypto" and deriv:
            raw.update(
                extract_derivatives_raw(
                    deriv,
                    price_change_1h_pct=feats.get("price_change_1h_pct"),
                    atr_pct=feats.get("atr_pct"),
                )
            )

        price_val, price_src = _resolve_consistent_price(
            deriv if mkt == "crypto" else None,
            float(feats["close"]),
        )
        target_cand = {
            "symbol": sym,
            "price": price_val,
            "price_source": price_src,
            "atr": feats["atr"],
            "atr_pct": feats.get("atr_pct"),
            "swing_low": feats.get("swing_low"),
            "swing_high": feats.get("swing_high"),
            "price_change_pct": (
                float(deriv["price_change_24h_pct"])
                if deriv and deriv.get("price_change_24h_pct") is not None
                else feats["price_change_pct"]
            ),
            "raw_features": raw,
            "z_self": feats["z_self"],
            "derivatives": deriv,
        }

        resolved_rows = await self.storage.fetch_snapshots(
            market=mkt, timeframe=tf, limit=2500, resolved_only=True
        )
        ic_state = await self.get_ic_state(mkt, tf)
        scored, _ = self.score_cross_section(
            candidates=[target_cand],
            resolved_snapshots=resolved_rows,
            timeframe=tf,
            market=mkt,
            ic_state=ic_state if resolved_rows else None,
            update_state=False,
        )
        coin = scored[0] if scored else {}
        if coin:
            coin["market_coverage"] = market_coverage
            if market_coverage == "spot_only":
                coin["derivatives"] = None

        # Matched historical context summary (top similar analogues)
        hz_mat, _, hy_arr, hmfe_arr, hmae_arr, _ = _snapshot_rows_to_arrays(
            resolved_rows, target_key=self._horizon_key(tf)
        )
        matched_analogues: List[Dict[str, Any]] = []
        if resolved_rows and coin.get("z_vector"):
            q = dict_to_vector(coin["z_vector"])
            q_mask = np.isfinite(q)
            q_safe = np.where(q_mask, q, 0.0)
            q_sq = q_safe ** 2
            h_mask = np.isfinite(hz_mat)
            h_safe = np.where(h_mask, hz_mat, 0.0)
            dot = h_safe @ q_safe
            overlap_counts = h_mask.astype(np.float64) @ q_mask.astype(np.float64)
            denom = np.sqrt(np.maximum((h_safe ** 2 @ q_mask.astype(np.float64)) * (h_mask.astype(np.float64) @ q_sq), 0.0))
            valid_a = np.isfinite(hy_arr) & (overlap_counts >= float(_MIN_KNN_OVERLAP)) & (denom > _EPS)
            if np.any(valid_a):
                sims = np.full(len(resolved_rows), -2.0, dtype=np.float64)
                sims[valid_a] = dot[valid_a] / denom[valid_a]
                top_idx = np.argsort(sims)[::-1][:5]
                for idx in top_idx:
                    if sims[idx] <= -1.5:
                        continue
                    r = resolved_rows[int(idx)]
                    matched_analogues.append(
                        {
                            "symbol": r.get("symbol"),
                            "created_at": r.get("created_at"),
                            "similarity": round(float(sims[idx]), 4),
                            "realized_y_atr": round(float(hy_arr[idx]), 4) if math.isfinite(hy_arr[idx]) else None,
                            "mfe_4h_atr": round(float(hmfe_arr[idx]), 4) if math.isfinite(hmfe_arr[idx]) else None,
                            "mae_4h_atr": round(float(hmae_arr[idx]), 4) if math.isfinite(hmae_arr[idx]) else None,
                        }
                    )

        health = await self.get_engine_health(mkt, tf)
        return {
            "coin": coin,
            "market_coverage": market_coverage,
            "matched_analogues": matched_analogues,
            "model_transparency": {
                "sample_count": health["sample_count"],
                "oos_hit_rate": health["oos_hit_rate"],
                "mean_realized_ev_atr": health["mean_realized_ev_atr"],
                "learned_ic_weights": health["learned_ic_weights"],
                "persistence_mode": health["persistence_mode"],
            },
            "engine_health": health,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


_default_engine: Optional[AdaptiveScreenerEngine] = None


def get_screener_engine() -> AdaptiveScreenerEngine:
    global _default_engine
    if _default_engine is None:
        _default_engine = AdaptiveScreenerEngine()
    return _default_engine


async def run_screener_scan(
    asset_class: str = "crypto",
    timeframe: str = "1h",
    limit: int = 500,
    extra_symbols: Optional[Sequence[str]] = None,
    force_refresh: bool = False,
    allow_stale: bool = True,
    engine: Optional[AdaptiveScreenerEngine] = None,
) -> Dict[str, Any]:
    """Shared single-flight screener scan entry point for HTTP routes and the 24/7 background loop."""
    active_engine = engine if engine is not None else get_screener_engine()
    return await active_engine.scan_market(
        timeframe=timeframe,
        limit=limit,
        market=asset_class,
        extra_symbols=extra_symbols,
        force_refresh=force_refresh,
        allow_stale=allow_stale,
    )
