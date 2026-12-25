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
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

from screener_derivatives import DerivativesCollector, get_derivatives_collector, is_stablecoin_peg_pair
from screener_storage import ScreenerStorage, get_screener_storage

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
    # Derivatives & positioning (12)
    ("oi_change_1h_pct", "OI Velocity 1h %", "تسارع الفائدة المفتوحة 1س"),
    ("oi_change_4h_pct", "OI Velocity 4h %", "تسارع الفائدة المفتوحة 4س"),
    ("oi_change_24h_pct", "OI Velocity 24h %", "تسارع الفائدة المفتوحة 24س"),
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

    return {
        "raw": raw,
        "z_self": z_self,
        "close": float(closes[-1]),
        "atr": atr_now,
        "price_change_pct": float(((closes[-1] - closes[max(0, n - 25)]) / max(closes[max(0, n - 25)], _EPS)) * 100.0),
        "timestamp": float(bars[-1].get("timestamp") or time.time() * 1000.0),
    }


def extract_derivatives_raw(deriv_row: Optional[Dict[str, Any]]) -> Dict[str, Optional[float]]:
    if not deriv_row:
        return {}
    return {
        "oi_change_1h_pct": _safe_float(deriv_row.get("oi_change_1h_pct")),
        "oi_change_4h_pct": _safe_float(deriv_row.get("oi_change_4h_pct")),
        "oi_change_24h_pct": _safe_float(deriv_row.get("oi_change_24h_pct")),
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
        self._last_snapshot_ts: Dict[str, float] = {}
        self._prev_state: Dict[Tuple[str, str, str], Dict[str, Any]] = {}  # (market, timeframe, symbol) -> state machine dict
        self._ic_cache: Dict[str, Dict[str, Any]] = {}
        self._scan_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._bootstrap_task: Optional[asyncio.Task] = None
        self._bootstrap_done: bool = False

    def _horizon_key(self, timeframe: str) -> str:
        return {"15m": "y_1h", "1h": "y_4h", "4h": "y_12h", "1d": "y_24h"}.get(timeframe, "y_4h")

    def _horizon_hours(self, timeframe: str) -> float:
        return {"15m": 1.0, "1h": 4.0, "4h": 12.0, "1d": 24.0}.get(timeframe, 4.0)

    def start_background_bootstrap(self) -> None:
        if self._bootstrap_task is not None and not self._bootstrap_task.done():
            return
        try:
            self._bootstrap_task = asyncio.create_task(self.bootstrap_if_sparse())
        except RuntimeError:
            pass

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

    async def _refresh_ic_state(
        self,
        market: str,
        timeframe: str,
        resolved_rows: Sequence[Dict[str, Any]],
    ) -> Dict[str, Any]:
        key = f"{market}:{timeframe}"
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
        for j in range(N_FEATURES):
            col_raw = raw_mat[:, j]
            valid_raw = np.isfinite(col_raw)
            if not np.any(valid_raw):
                continue
            med = float(np.median(col_raw[valid_raw]))
            mad = float(np.median(np.abs(col_raw[valid_raw] - med)))
            sigma = 1.4826 * mad if mad > _EPS else float(np.std(col_raw[valid_raw]))
            for i in range(n):
                if not math.isfinite(z_mat[i, j]) and math.isfinite(col_raw[i]):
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
            results.append(
                {
                    "symbol": sym,
                    "market": market,
                    "timeframe": timeframe,
                    "price": round(price, 8) if price > 0 else None,
                    "atr": round(atr, 8) if atr > 0 else None,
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
                        "is_actionable": False,
                        "dominant_regime": dominant_regime,
                        "transition": "steady",
                        "smoothed_ev": round(ev_best, 4),
                        "smoothed_ev_lcb": round(ev_lcb, 4),
                        "entered_at": None,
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
        regime_counts = {m: 0 for m in REGIME_NAMES}
        for i, item in enumerate(results):
            q_obj = item["quant"]
            raw_bl_long = float(q_obj.pop("_blended_long"))
            raw_bl_short = float(q_obj.pop("_blended_short"))
            raw_lcb_long = float(q_obj.pop("_lcb_long"))
            raw_lcb_short = float(q_obj.pop("_lcb_short"))
            ev_se = max(float(q_obj["ev_std_err"]), 1e-4)

            ev_r = float(ev_ranks[i]) if math.isfinite(ev_ranks[i]) else 0.5
            q_obj["ev_market_rank"] = round(ev_r, 4)
            dom_r = item["signal_state"]["dominant_regime"]
            regime_counts[dom_r] += 1

            cur_px = _safe_float(item.get("price"))
            state_key = (market, timeframe, item["symbol"])
            prev = self._prev_state.get(state_key)

            if not update_state:
                # Read-only enrichment (e.g. /intelligence/{symbol} or small-limit queries):
                # NEVER mutate or reset the main scan's cross-sectional state machine.
                if prev is not None:
                    active_dir = str(prev.get("direction") or "neutral")
                    entered_at = prev.get("entered_at")
                    entered_epoch = _safe_float(prev.get("entered_epoch"))
                    entry_px = _safe_float(prev.get("entry_price"))
                    is_act = active_dir in ("long", "short")
                    ret_pct: Optional[float] = None
                    age_sec: Optional[int] = None
                    if is_act and cur_px is not None and cur_px > 0 and entry_px is not None and entry_px > 0:
                        ret_pct = round(((cur_px - entry_px) / entry_px) * 100.0, 4)
                    if is_act and entered_epoch is not None:
                        age_sec = int(max(0.0, now_s - entered_epoch))
                    item["signal_state"]["direction"] = active_dir
                    item["signal_state"]["is_actionable"] = is_act
                    item["signal_state"]["transition"] = "steady"
                    item["signal_state"]["entered_at"] = entered_at if is_act else None
                    item["signal_state"]["entry_price"] = entry_px if is_act else None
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
                    item["signal_state"]["smoothed_ev"] = round(sm_ev_out, 4)
                    item["signal_state"]["smoothed_ev_lcb"] = round(sm_lcb_out, 4)
                    if is_act:
                        actionable_count += 1
                else:
                    is_act = bool(q_obj["ev_lcb"] > 0.0 and ev_r >= upper_tail_threshold)
                    item["signal_state"]["is_actionable"] = is_act
                    item["signal_state"]["direction"] = item["signal_state"]["candidate_direction"] if is_act else "neutral"
                    item["signal_state"]["transition"] = "steady"
                    if is_act:
                        actionable_count += 1
                continue

            # ── Full Anti-Flap State Machine (EWMA + Schmitt Trigger + Cooldown + Entry Tracking) ──
            if prev is None:
                sm_ev_long = raw_bl_long
                sm_ev_short = raw_bl_short
                sm_lcb_long = raw_lcb_long
                sm_lcb_short = raw_lcb_short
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
            else:
                alpha = _EWMA_ALPHA
                sm_ev_long = (1.0 - alpha) * float(prev.get("smoothed_ev_long", raw_bl_long)) + alpha * raw_bl_long
                sm_ev_short = (1.0 - alpha) * float(prev.get("smoothed_ev_short", raw_bl_short)) + alpha * raw_bl_short
                sm_lcb_long = (1.0 - alpha) * float(prev.get("smoothed_lcb_long", raw_lcb_long)) + alpha * raw_lcb_long
                sm_lcb_short = (1.0 - alpha) * float(prev.get("smoothed_lcb_short", raw_lcb_short)) + alpha * raw_lcb_short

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

            is_act = cur_dir in ("long", "short")
            if is_act:
                actionable_count += 1
                if entered_at is None:
                    entered_at = now_iso
                if entered_epoch is None:
                    entered_epoch = now_s
                if entry_px is None and cur_px is not None:
                    entry_px = cur_px

            ret_pct = None
            age_sec = None
            if is_act and cur_px is not None and cur_px > 0 and entry_px is not None and entry_px > 0:
                ret_pct = round(((cur_px - entry_px) / entry_px) * 100.0, 4)
            if is_act and entered_epoch is not None:
                age_sec = int(max(0.0, now_s - entered_epoch))

            out_sm_ev = sm_ev_long if cur_dir == "long" else sm_ev_short if cur_dir == "short" else cand_sm_ev
            out_sm_lcb = sm_lcb_long if cur_dir == "long" else sm_lcb_short if cur_dir == "short" else cand_sm_lcb

            item["signal_state"]["direction"] = cur_dir
            item["signal_state"]["candidate_direction"] = cand_dir
            item["signal_state"]["is_actionable"] = is_act
            item["signal_state"]["transition"] = transition
            item["signal_state"]["smoothed_ev"] = round(out_sm_ev, 4)
            item["signal_state"]["smoothed_ev_lcb"] = round(out_sm_lcb, 4)
            item["signal_state"]["entered_at"] = entered_at if is_act else None
            item["signal_state"]["entry_price"] = round(entry_px, 8) if (is_act and entry_px is not None) else None
            item["signal_state"]["return_since_entry_pct"] = ret_pct
            item["signal_state"]["active_age_seconds"] = age_sec

            self._prev_state[state_key] = {
                "direction": cur_dir,
                "dominant_regime": dom_r,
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
            }

        results.sort(key=lambda r: r["quant"]["ev_lcb"], reverse=True)
        summary = {
            "coin_count": n,
            "actionable_count": actionable_count,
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

        # 2) Record new snapshots (throttled to 1 per symbol/timeframe per bar interval)
        to_insert: List[Dict[str, Any]] = []
        for item in scored:
            if not item.get("price") or not item.get("atr"):
                continue
            s_key = f"{market}:{timeframe}:{item['symbol']}"
            if now_s - self._last_snapshot_ts.get(s_key, 0.0) < tf_sec:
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
                }
            )
            self._last_snapshot_ts[s_key] = now_s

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
            "updated_at": ic_state.get("updated_at"),
        }

    async def scan_market(
        self,
        timeframe: str = "1h",
        limit: int = 80,
        market: str = "crypto",
        enrich_top_n: int = 20,
    ) -> Dict[str, Any]:
        tf = timeframe if timeframe in TIMEFRAME_SECONDS else "1h"
        mkt = (market or "crypto").strip().lower()
        lim = max(1, min(int(limit), 200))

        cache_key = f"{mkt}:{tf}:{lim}"
        cached = self._scan_cache.get(cache_key)
        if cached is not None and time.monotonic() < cached[0]:
            return cached[1]

        bulk_map: Dict[str, Dict[str, Any]] = {}
        symbols: List[str] = []
        exchange_source = "none"

        if mkt == "crypto":
            bulk_map, exchange_source = await self.collector.fetch_tier1_bulk()
            if bulk_map:
                sorted_syms = sorted(
                    (s for s in bulk_map.keys() if not is_stablecoin_peg_pair(s)),
                    key=lambda s: float((bulk_map[s].get("perp_volume_24h_usd") or 0.0)),
                    reverse=True,
                )
                symbols = sorted_syms[:lim]
                # Tier 2 enrichment for top liquid & anomalous coins
                top_enrich = sorted_syms[: min(enrich_top_n, len(sorted_syms))]
                by_funding = sorted(
                    sorted_syms[: min(lim, len(sorted_syms))],
                    key=lambda s: abs(float(bulk_map[s].get("funding_annualized_pct") or 0.0)),
                    reverse=True,
                )[:6]
                enrich_targets = list(dict.fromkeys([*top_enrich, *by_funding]))[: min(24, lim)]
                bulk_map = await self.collector.enrich_batch_tier2(enrich_targets, bulk_map, max_symbols=24)
            else:
                symbols = list(DEFAULT_ANCHOR_SYMBOLS)[:lim]
        else:
            try:
                from market import CURATED

                entries = CURATED.get(mkt) or []
                symbols = [sym for sym, _, _ in entries[:lim]]
            except Exception:
                symbols = []

        # Fetch klines concurrently with bounded semaphore
        sem = asyncio.Semaphore(8)

        async def _build_candidate(sym: str) -> Optional[Dict[str, Any]]:
            async with sem:
                bars = await self._fetch_bars_for_symbol(sym, tf, mkt)
            feats = compute_technical_features_from_bars(bars) if bars else None
            deriv = bulk_map.get(sym) if mkt == "crypto" else None
            if feats is None:
                return None
            raw = dict(feats["raw"])
            if mkt == "crypto" and deriv:
                raw.update(extract_derivatives_raw(deriv))
            return {
                "symbol": sym,
                "price": feats["close"],
                "atr": feats["atr"],
                "price_change_pct": (
                    float(deriv["price_change_24h_pct"])
                    if deriv and deriv.get("price_change_24h_pct") is not None
                    else feats["price_change_pct"]
                ),
                "raw_features": raw,
                "z_self": feats["z_self"],
                "derivatives": deriv,
            }

        built = await asyncio.gather(*(_build_candidate(s) for s in symbols), return_exceptions=True)
        candidates = [c for c in built if isinstance(c, dict)]

        resolved_rows = await self.storage.fetch_snapshots(
            market=mkt, timeframe=tf, limit=2500, resolved_only=True
        )
        ic_state = await self.get_ic_state(mkt, tf)
        scored, summary = self.score_cross_section(
            candidates=candidates,
            resolved_snapshots=resolved_rows,
            timeframe=tf,
            market=mkt,
            ic_state=ic_state if resolved_rows else None,
            update_state=(lim >= 15),
        )

        # Shadow snapshot logging & outcome resolution (best-effort)
        try:
            await self._maybe_record_and_resolve_snapshots(mkt, tf, scored)
        except Exception as exc:
            logger.debug("Shadow snapshot update skipped: %s", exc)

        health = await self.get_engine_health(mkt, tf)
        health["exchange_source"] = exchange_source
        payload = {
            "coins": scored,
            "market_summary": {
                **summary,
                "market": mkt,
                "timeframe": tf,
                "exchange_source": exchange_source,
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
        self._scan_cache[cache_key] = (time.monotonic() + 30.0, payload)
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
        if mkt == "crypto":
            bulk_map, _ = await self.collector.fetch_tier1_bulk()
            deriv = await self.collector.enrich_symbol_tier2(sym, bulk_map.get(sym), force_refresh=False)

        bars = await self._fetch_bars_for_symbol(sym, tf, mkt)
        feats = compute_technical_features_from_bars(bars) if bars else None
        if feats is None:
            return {
                "symbol": sym,
                "market": mkt,
                "timeframe": tf,
                "error": "Insufficient OHLCV history",
                "derivatives": deriv if mkt == "crypto" else None,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        raw = dict(feats["raw"])
        if mkt == "crypto" and deriv:
            raw.update(extract_derivatives_raw(deriv))

        target_cand = {
            "symbol": sym,
            "price": feats["close"],
            "atr": feats["atr"],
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
