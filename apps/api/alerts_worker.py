"""External 24/7 alert evaluation & multi-channel delivery worker.

Designed to be invoked externally through POST /api/v1/alerts/evaluate-due by
Supabase Edge Functions / Cron so alerts deliver Telegram, Email, Web Push, and
SSRF-hardened Webhooks overnight without relying on open browser tabs.
"""

from __future__ import annotations

import asyncio
import html
import inspect
import json
import logging
import math
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set, Tuple

import httpx

from market import fetch_ohlcv
from script_runner import execute_mersadscript


logger = logging.getLogger(__name__)
_ALERTS_CYCLE_LOCK = asyncio.Lock()


def _compute_bollinger(
    closes: List[float], period: int = 20, mult: float = 2.0
) -> Optional[Tuple[float, float, float]]:
    n = max(2, period)
    if len(closes) < n:
        return None
    win = closes[-n:]
    mid = sum(win) / n
    var = sum((x - mid) ** 2 for x in win) / n
    std = math.sqrt(max(0.0, var))
    return (mid + mult * std, mid, mid - mult * std)


def _compute_vwap(candles: List[Dict[str, Any]], lookback: int = 48) -> Optional[float]:
    if not candles:
        return None
    win = candles[-max(1, lookback):]
    pv_sum = 0.0
    v_sum = 0.0
    for c in win:
        high = float(c.get("high") or c.get("close") or 0.0)
        low = float(c.get("low") or c.get("close") or 0.0)
        close = float(c.get("close") or 0.0)
        vol = max(0.0, float(c.get("volume") or 0.0))
        tp = (high + low + close) / 3.0
        pv_sum += tp * vol
        v_sum += vol
    if v_sum <= 0.0:
        return None
    return pv_sum / v_sum


def _compute_stoch_k(candles: List[Dict[str, Any]], period: int = 14) -> Optional[float]:
    n = max(2, period)
    if len(candles) < n:
        return None
    win = candles[-n:]
    hi = max(float(c.get("high") or c.get("close") or 0.0) for c in win)
    lo = min(float(c.get("low") or c.get("close") or 0.0) for c in win)
    close = float(win[-1].get("close") or 0.0)
    span = hi - lo
    if span <= 0.0:
        return 50.0
    return max(0.0, min(100.0, ((close - lo) / span) * 100.0))


def _build_chart_url(symbol: str, timeframe: str = "1h") -> str:
    base = (os.getenv("PUBLIC_APP_URL") or os.getenv("SITE_URL") or "https://mersadx.app").rstrip("/")
    from urllib.parse import quote

    return f"{base}/chart?symbol={quote(symbol)}&interval={quote(timeframe)}"


MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES = 8192
_WEBHOOK_TOKEN_RE = re.compile(r"\{\{(ticker|close|interval|side|time|alert_name)\}\}")


def _resolve_alert_side(action: str, explicit_side: Optional[str] = None) -> str:
    if explicit_side and str(explicit_side).lower() in ("buy", "sell"):
        return str(explicit_side).lower()
    low = str(action or "").lower()
    if "below" in low or "down" in low or "exit" in low or "sell" in low:
        return "sell"
    return "buy"


def interpolate_alert_template(
    template: str,
    symbol: str,
    close_price: float,
    action: str,
    timeframe: str = "1h",
    candle: Optional[Dict[str, Any]] = None,
    target_val: Optional[float] = None,
    triggered_at: Optional[str] = None,
    side: Optional[str] = None,
    alert_name: Optional[str] = None,
) -> str:
    """Replace legacy and v2 placeholders cleanly."""
    text = template or "Alert triggered on {{ticker}} @ {{close}} ({{action}})"
    open_p = float((candle or {}).get("open") or close_price)
    high_p = float((candle or {}).get("high") or close_price)
    low_p = float((candle or {}).get("low") or close_price)
    vol_p = float((candle or {}).get("volume") or 0.0)
    chg_pct = ((close_price - open_p) / open_p * 100.0) if open_p > 0 else 0.0
    resolved_side = _resolve_alert_side(action, side)
    resolved_name = alert_name if alert_name is not None else f"{symbol} {action}"
    replacements = {
        "{{ticker}}": symbol,
        "{{symbol}}": symbol,
        "{{close}}": f"{close_price:.6g}",
        "{{price}}": f"{close_price:.6g}",
        "{{action}}": action,
        "{{condition}}": action,
        "{{side}}": resolved_side,
        "{{alert_name}}": resolved_name,
        "{{timeframe}}": timeframe,
        "{{interval}}": timeframe,
        "{{time}}": triggered_at or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "{{open}}": f"{open_p:.6g}",
        "{{high}}": f"{high_p:.6g}",
        "{{low}}": f"{low_p:.6g}",
        "{{volume}}": f"{vol_p:.6g}",
        "{{change_pct}}": f"{chg_pct:+.2f}%",
        "{{target}}": f"{target_val:.6g}" if target_val is not None else "",
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text


def render_webhook_json_payload(
    template: str,
    ticker: str,
    close_price: float,
    interval: str = "1h",
    side: str = "buy",
    triggered_at: Optional[str] = None,
    alert_name: Optional[str] = None,
    max_bytes: int = MAX_WEBHOOK_CUSTOM_PAYLOAD_BYTES,
) -> Optional[Dict[str, Any]]:
    """Render a JSON webhook template with JSON-safe token escaping and an 8 KB cap."""
    raw_tpl = str(template or "").strip()
    if not raw_tpl:
        return None

    close_finite = isinstance(close_price, (int, float)) and math.isfinite(float(close_price))
    close_str = f"{float(close_price):.12g}" if close_finite else "null"
    str_vals = {
        "ticker": str(ticker or ""),
        "interval": str(interval or ""),
        "side": str(side or "buy"),
        "time": triggered_at or datetime.now(timezone.utc).isoformat(),
        "alert_name": str(alert_name or f"{ticker} alert"),
    }

    out: List[str] = []
    in_string = False
    escaped = False
    i = 0
    n = len(raw_tpl)

    while i < n:
        ch = raw_tpl[i]
        if in_string:
            if escaped:
                out.append(ch)
                escaped = False
                i += 1
                continue
            if ch == "\\":
                out.append(ch)
                escaped = True
                i += 1
                continue
            if ch == '"':
                out.append(ch)
                in_string = False
                i += 1
                continue
        elif ch == '"':
            out.append(ch)
            in_string = True
            i += 1
            continue

        if ch == "{" and i + 1 < n and raw_tpl[i + 1] == "{":
            m = _WEBHOOK_TOKEN_RE.match(raw_tpl, i)
            if m:
                key = m.group(1)
                if key == "close":
                    out.append(close_str if (not in_string or close_finite) else "")
                else:
                    val = str_vals.get(key, "")
                    if in_string:
                        out.append(json.dumps(val, ensure_ascii=False)[1:-1])
                    else:
                        out.append(json.dumps(val, ensure_ascii=False))
                i = m.end()
                continue

        out.append(ch)
        i += 1

    rendered = "".join(out)
    try:
        parsed = json.loads(rendered)
    except Exception:
        return None
    if not isinstance(parsed, dict):
        return None
    try:
        encoded = json.dumps(parsed, ensure_ascii=False, allow_nan=False).encode("utf-8")
    except Exception:
        return None
    if len(encoded) > max_bytes:
        return None
    return parsed


def _is_paper_relay_in_cooldown(alert: Dict[str, Any], now_dt: datetime) -> bool:
    """Idempotent cooldown guard for server-side paper_relay metadata."""
    relay = alert.get("paper_relay")
    if not isinstance(relay, dict):
        ind_cfg = alert.get("indicator_config")
        if isinstance(ind_cfg, dict) and isinstance(ind_cfg.get("paper_relay"), dict):
            relay = ind_cfg["paper_relay"]
    if not isinstance(relay, dict) or not relay.get("enabled"):
        return False
    try:
        cooldown_sec = max(0.0, float(relay.get("cooldown_sec") if relay.get("cooldown_sec") is not None else 60.0))
    except (TypeError, ValueError):
        cooldown_sec = 60.0
    last_raw = relay.get("last_executed_at") or alert.get("last_triggered_at") or alert.get("triggered_at")
    if not last_raw:
        return False
    try:
        last_dt = datetime.fromisoformat(str(last_raw).replace("Z", "+00:00"))
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
    except Exception:
        return False
    return (now_dt - last_dt).total_seconds() < cooldown_sec


def _compute_rsi(closes: List[float], period: int = 14) -> Optional[float]:
    n = max(2, period)
    if len(closes) <= n:
        return None
    gains = 0.0
    losses = 0.0
    for i in range(1, n + 1):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses -= diff
    avg_g = gains / n
    avg_l = losses / n
    for i in range(n + 1, len(closes)):
        diff = closes[i] - closes[i - 1]
        g = diff if diff > 0 else 0.0
        l = -diff if diff < 0 else 0.0
        avg_g = (avg_g * (n - 1) + g) / n
        avg_l = (avg_l * (n - 1) + l) / n
    if avg_l == 0:
        return 100.0
    rs = avg_g / avg_l
    return 100.0 - 100.0 / (1.0 + rs)


def _compute_ema(closes: List[float], period: int) -> List[float]:
    if not closes:
        return []
    n = max(1, period)
    k = 2.0 / (n + 1.0)
    out = [closes[0]]
    for c in closes[1:]:
        out.append(c * k + out[-1] * (1.0 - k))
    return out


def _compute_sma(closes: List[float], period: int) -> List[float]:
    if not closes:
        return []
    n = max(1, period)
    out: List[float] = []
    for i in range(len(closes)):
        start = max(0, i - n + 1)
        win = closes[start : i + 1]
        out.append(sum(win) / len(win))
    return out


def _normalize_alert_symbol(raw: str) -> str:
    clean = str(raw or "").split("#")[0].strip()
    if not clean:
        return ""
    up = clean.upper()
    if up.startswith("CG:"):
        return "CG:" + clean[3:]
    if up.startswith("GT:"):
        return "GT:" + clean[3:]
    return up


def _compute_macd(
    closes: List[float], fast: int = 12, slow: int = 26, signal: int = 9
) -> Tuple[List[float], List[float], List[float]]:
    if not closes:
        return ([], [], [])
    ema_f = _compute_ema(closes, max(1, fast))
    ema_s = _compute_ema(closes, max(1, slow))
    macd_line = [f - s for f, s in zip(ema_f, ema_s)]
    sig_line = _compute_ema(macd_line, max(1, signal))
    hist = [m - s for m, s in zip(macd_line, sig_line)]
    return (macd_line, sig_line, hist)


_INTERVAL_SECONDS_MAP: Dict[str, int] = {
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "6h": 21600,
    "8h": 28800,
    "12h": 43200,
    "1d": 86400,
    "3d": 259200,
    "1w": 604800,
    "1M": 2592000,
}


def _is_alert_in_cooldown(
    alert: Dict[str, Any],
    candles: List[Dict[str, Any]],
    tf: str,
    now_dt: datetime,
) -> bool:
    last_raw = alert.get("last_triggered_at") or alert.get("triggered_at")
    if not last_raw:
        return False
    try:
        last_dt = datetime.fromisoformat(str(last_raw).replace("Z", "+00:00"))
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
    except Exception:
        return False

    conds = {str(alert.get("condition_type") or "")}
    rules_cfg = alert.get("rules_json")
    if isinstance(rules_cfg, dict) and isinstance(rules_cfg.get("rules"), list):
        for r in rules_cfg["rules"][:4]:
            if isinstance(r, dict) and r.get("condition_type"):
                conds.add(str(r["condition_type"]))

    if "indicator_cross" in conds or "script_alert" in conds:
        if candles:
            bar_ts = float(candles[-1].get("timestamp") or candles[-1].get("time") or 0.0)
            bar_sec = bar_ts / 1000.0 if bar_ts > 1e12 else bar_ts
            if bar_sec > 0 and last_dt.timestamp() >= bar_sec:
                return True
        return False

    bar_seconds = _INTERVAL_SECONDS_MAP.get(tf, 3600)
    cooldown_sec = max(300.0, bar_seconds / 4.0)
    return (now_dt - last_dt).total_seconds() < cooldown_sec


async def fetch_symbol_candles(symbol: str, interval: str = "1h", limit: int = 300) -> List[Dict[str, Any]]:
    """Fetch closed+latest OHLCV bars from unified keyless market feeds & index calculator."""
    clean = _normalize_alert_symbol(symbol)
    if not clean:
        return []
    try:
        payload = await fetch_ohlcv(clean, interval)
        bars = list(payload.get("candles") or [])
        return bars[-limit:] if limit > 0 and len(bars) > limit else bars
    except Exception:
        return []


def _resolve_drawing_target_price(
    fallback_target: float,
    drawing_points: Optional[List[Dict[str, Any]]],
    bar_ts: float,
) -> float:
    """Resolve target price at `bar_ts` from either horizontal or 2-point sloped trendline."""
    if not isinstance(drawing_points, list) or not drawing_points:
        return fallback_target
    pts = [
        p
        for p in drawing_points
        if isinstance(p, dict) and isinstance(p.get("value"), (int, float))
    ]
    if len(pts) >= 2:
        t0 = float(pts[0].get("timestamp") or 0)
        t1 = float(pts[1].get("timestamp") or 0)
        v0 = float(pts[0]["value"])
        v1 = float(pts[1]["value"])
        if t1 != t0 and bar_ts > 0:
            slope = (v1 - v0) / (t1 - t0)
            return v0 + slope * (bar_ts - t0)
        return v0
    if len(pts) == 1:
        return float(pts[0]["value"])
    return fallback_target


def evaluate_single_rule(
    cond_type: str,
    target_val: float,
    candles: List[Dict[str, Any]],
    indicator_cfg: Optional[Dict[str, Any]] = None,
    script_source: Optional[str] = None,
    script_inputs: Optional[Dict[str, Any]] = None,
    drawing_points: Optional[List[Dict[str, Any]]] = None,
    symbol: str = "BTCUSDT",
    other_candles: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> bool:
    """Evaluate a single alert condition over the latest closed/active candles."""
    if not candles:
        return False
    cur = candles[-1]
    prev = candles[-2] if len(candles) >= 2 else cur
    close = float(cur.get("close") or 0.0)
    high = float(cur.get("high") or close)
    low = float(cur.get("low") or close)
    bar_ts = float(cur.get("timestamp") or cur.get("time") or 0.0)
    prev_close = float(prev.get("close") or close)
    open_p = float(cur.get("open") or close)
    pct_change = ((close - open_p) / open_p * 100.0) if open_p > 0 else 0.0

    if cond_type == "price_above":
        return close >= target_val
    if cond_type == "price_below":
        return close <= target_val
    if cond_type in ("cross_up", "cross_down"):
        if cond_type == "cross_up":
            return prev_close < target_val <= close
        return prev_close > target_val >= close
    if cond_type == "change_above":
        return pct_change >= target_val
    if cond_type == "change_below":
        return pct_change <= target_val
    if cond_type == "drawing_touch":
        resolved_target = _resolve_drawing_target_price(target_val, drawing_points, bar_ts)
        tol = abs(resolved_target) * 0.0005
        return (
            (prev_close < resolved_target <= close)
            or (prev_close > resolved_target >= close)
            or (low <= resolved_target <= high)
            or abs(close - resolved_target) <= tol
        )

    if cond_type in ("channel_enter", "channel_exit"):
        lo_bound = target_val * 0.99
        hi_bound = target_val * 1.01
        if isinstance(drawing_points, list) and len(drawing_points) >= 2:
            vals = [
                float(p["value"])
                for p in drawing_points
                if isinstance(p, dict) and isinstance(p.get("value"), (int, float))
            ]
            if len(vals) >= 2:
                lo_bound, hi_bound = min(vals), max(vals)
        elif isinstance(drawing_points, list) and len(drawing_points) == 1:
            pt0 = drawing_points[0]
            if isinstance(pt0, dict) and isinstance(pt0.get("value"), (int, float)):
                v0 = float(pt0["value"])
                lo_bound, hi_bound = v0 * 0.995, v0 * 1.005
        now_in = lo_bound <= close <= hi_bound
        prev_in = lo_bound <= prev_close <= hi_bound
        return (not prev_in and now_in) if cond_type == "channel_enter" else (prev_in and not now_in)

    if cond_type in ("bb_cross", "vwap_cross", "ema_cross", "stoch_cross", "vol_spike"):
        name_map = {
            "bb_cross": "BB",
            "vwap_cross": "VWAP",
            "ema_cross": "EMA_CROSS",
            "stoch_cross": "STOCH",
            "vol_spike": "VOL_SPIKE",
        }
        indicator_cfg = {**(indicator_cfg or {}), "indicatorName": name_map[cond_type]}
        cond_type = "indicator_cross"

    if cond_type == "indicator_cross":
        closes = [float(c.get("close") or 0.0) for c in candles]
        cfg = indicator_cfg or {}
        ind_name = str(cfg.get("indicatorName") or "RSI").upper()
        direction = str(cfg.get("direction") or "both").lower()
        want_up = direction in ("up", "both", "above")
        want_down = direction in ("down", "both", "below")
        if "RSI" in ind_name:
            period = max(2, min(100, int(cfg.get("period") or 14)))
            if len(closes) > period + 1:
                prev_rsi = _compute_rsi(closes[:-1], period)
                cur_rsi = _compute_rsi(closes, period)
                if prev_rsi is not None and cur_rsi is not None:
                    return (want_up and prev_rsi < target_val <= cur_rsi) or (
                        want_down and prev_rsi > target_val >= cur_rsi
                    )
        elif ind_name in ("EMA_CROSS", "EMACROSS"):
            fast_p = max(2, min(100, int(cfg.get("fast") or 9)))
            slow_p = max(fast_p + 1, min(250, int(cfg.get("slow") or 21)))
            if len(closes) >= max(2, slow_p):
                ema_f = _compute_ema(closes, fast_p)
                ema_s = _compute_ema(closes, slow_p)
                return (want_up and ema_f[-2] < ema_s[-2] and ema_f[-1] >= ema_s[-1]) or (
                    want_down and ema_f[-2] > ema_s[-2] and ema_f[-1] <= ema_s[-1]
                )
        elif "BB" in ind_name or "BOLLINGER" in ind_name:
            period = max(2, min(200, int(cfg.get("period") or 20)))
            mult = max(0.5, min(5.0, float(cfg.get("mult") or cfg.get("std") or 2.0)))
            mode = str(cfg.get("mode") or "breakout").lower()
            prev_bb = _compute_bollinger(closes[:-1], period, mult) if len(closes) > period else None
            cur_bb = _compute_bollinger(closes, period, mult)
            if prev_bb is not None and cur_bb is not None:
                prev_up, _, prev_lo = prev_bb
                cur_up, _, cur_lo = cur_bb
                if mode == "reentry":
                    return (want_down and prev_close >= prev_up and close < cur_up) or (
                        want_up and prev_close <= prev_lo and close > cur_lo
                    )
                return (want_up and prev_close <= prev_up and close > cur_up) or (
                    want_down and prev_close >= prev_lo and close < cur_lo
                )
        elif "VWAP" in ind_name:
            if len(candles) >= 2:
                prev_vwap = _compute_vwap(candles[:-1])
                cur_vwap = _compute_vwap(candles)
                if prev_vwap is not None and cur_vwap is not None:
                    return (want_up and prev_close < prev_vwap and close >= cur_vwap) or (
                        want_down and prev_close > prev_vwap and close <= cur_vwap
                    )
        elif "STOCH" in ind_name:
            period = max(2, min(100, int(cfg.get("period") or 14)))
            if len(candles) > period:
                prev_k = _compute_stoch_k(candles[:-1], period)
                cur_k = _compute_stoch_k(candles, period)
                if prev_k is not None and cur_k is not None:
                    return (want_up and prev_k < target_val <= cur_k) or (
                        want_down and prev_k > target_val >= cur_k
                    )
        elif "VOL_SPIKE" in ind_name or "VOLUME" in ind_name:
            period = max(2, min(200, int(cfg.get("period") or 20)))
            mult = float(cfg.get("mult") or (target_val if target_val > 0 else 2.0))
            if len(candles) >= period + 1:
                vols = [max(0.0, float(c.get("volume") or 0.0)) for c in candles]
                avg_v = sum(vols[-period - 1 : -1]) / period
                cur_v = vols[-1]
                if avg_v > 0 and cur_v >= avg_v * mult:
                    if direction == "up":
                        return close >= open_p
                    if direction == "down":
                        return close < open_p
                    return True
        elif "SMA" in ind_name or "MA" == ind_name:
            period = max(2, min(250, int(cfg.get("period") or 20)))
            if len(closes) >= max(2, period):
                sma = _compute_sma(closes, period)
                return (want_up and prev_close < sma[-2] and close >= sma[-1]) or (
                    want_down and prev_close > sma[-2] and close <= sma[-1]
                )
        elif "EMA" in ind_name:
            period = max(2, min(250, int(cfg.get("period") or 20)))
            if len(closes) >= max(2, period):
                ema = _compute_ema(closes, period)
                return (want_up and prev_close < ema[-2] and close >= ema[-1]) or (
                    want_down and prev_close > ema[-2] and close <= ema[-1]
                )
        elif "MACD" in ind_name:
            fast_p = max(2, min(100, int(cfg.get("fast") or 12)))
            slow_p = max(fast_p + 1, min(200, int(cfg.get("slow") or 26)))
            sig_p = max(2, min(100, int(cfg.get("signal") or 9)))
            if len(closes) >= max(2, slow_p):
                macd_line, sig_line, _ = _compute_macd(closes, fast_p, slow_p, sig_p)
                prev_m, cur_m = macd_line[-2], macd_line[-1]
                prev_s, cur_s = sig_line[-2], sig_line[-1]
                if target_val == 0:
                    return (
                        (want_up and prev_m < prev_s and cur_m >= cur_s)
                        or (want_down and prev_m > prev_s and cur_m <= cur_s)
                        or (want_up and prev_m < 0 <= cur_m)
                        or (want_down and prev_m > 0 >= cur_m)
                    )
                return (want_up and prev_m < target_val <= cur_m) or (
                    want_down and prev_m > target_val >= cur_m
                )
        return (want_up and prev_close < target_val <= close) or (
            want_down and prev_close > target_val >= close
        )

    if cond_type == "script_alert" and script_source:
        try:
            res = execute_mersadscript(
                script_source,
                candles,
                script_inputs or {},
                timeout_ms=1500,
                symbol=symbol,
                other_candles=other_candles,
            )
            alerts = res.get("alerts") or []
            return len(alerts) > 0
        except Exception:
            return False

    return False


def evaluate_alert_record(
    alert: Dict[str, Any],
    candles: List[Dict[str, Any]],
    script_source: Optional[str] = None,
    script_inputs: Optional[Dict[str, Any]] = None,
    drawing_points: Optional[List[Dict[str, Any]]] = None,
    symbol: str = "BTCUSDT",
    other_candles: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    candles_by_tf: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> bool:
    """Evaluate an alert (single condition OR up to 4 compound rules_json entries)."""
    rules_cfg = alert.get("rules_json")
    if isinstance(rules_cfg, dict) and isinstance(rules_cfg.get("rules"), list) and len(rules_cfg["rules"]) > 0:
        sub_results = []
        for r in rules_cfg["rules"][:4]:
            rule_tf = str(r.get("timeframe") or "").strip()
            rule_candles = (candles_by_tf or {}).get(rule_tf) if rule_tf else None
            sub_results.append(
                evaluate_single_rule(
                    str(r.get("condition_type") or alert.get("condition_type") or "price_above"),
                    float(r.get("target_value") or 0.0),
                    rule_candles if rule_candles else candles,
                    r.get("indicator_config") or alert.get("indicator_config"),
                    script_source,
                    script_inputs,
                    drawing_points,
                    symbol=symbol,
                    other_candles=other_candles,
                )
            )
        mode = str(rules_cfg.get("mode") or "all").lower()
        return any(sub_results) if mode == "any" else all(sub_results)

    return evaluate_single_rule(
        str(alert.get("condition_type") or "price_above"),
        float(alert.get("target_value") or 0.0),
        candles,
        alert.get("indicator_config"),
        script_source,
        script_inputs,
        drawing_points,
        symbol=symbol,
        other_candles=other_candles,
    )


def format_webhook_payload(
    wh_url: str,
    base_payload: Dict[str, Any],
    msg: str,
    chart_url: str,
    change_pct: float = 0.0,
) -> Dict[str, Any]:
    """Attach Discord embeds or Slack Block Kit formatting when targeting those webhook hosts."""
    low = wh_url.lower()
    symbol = str(base_payload.get("symbol") or "")
    price = base_payload.get("price")
    payload = {**base_payload, "chart_url": chart_url}
    if "discord.com/api/webhooks" in low or "discordapp.com/api/webhooks" in low:
        payload["content"] = f"**MersadX · {symbol}** — {msg}"
        payload["embeds"] = [
            {
                "title": f"MersadX Alert · {symbol}",
                "description": msg,
                "url": chart_url,
                "color": 0x089981 if change_pct >= 0 else 0xF23645,
                "fields": [
                    {"name": "Price", "value": str(price), "inline": True},
                    {"name": "Change", "value": f"{change_pct:+.2f}%", "inline": True},
                ],
                "timestamp": base_payload.get("timestamp"),
            }
        ]
    elif "hooks.slack.com/" in low:
        payload["text"] = f"*MersadX · {symbol}* — {msg} (<{chart_url}|Open Chart>)"
        payload["blocks"] = [
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": f"*MersadX Alert · {symbol}*\n{msg}\n*Price:* `{price}` ({change_pct:+.2f}%)",
                },
                "accessory": {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "Open Chart"},
                    "url": chart_url,
                },
            }
        ]
    return payload


async def send_telegram_alert(
    chat_id: str,
    text: str,
    chart_url: Optional[str] = None,
    parse_mode: Optional[str] = None,
) -> Tuple[bool, Optional[str]]:
    token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    if not token or not chat_id:
        return False, "telegram_not_configured"
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    body: Dict[str, Any] = {
        "chat_id": chat_id,
        "text": text,
        "disable_web_page_preview": True,
    }
    if parse_mode:
        body["parse_mode"] = parse_mode
    if chart_url:
        body["reply_markup"] = {
            "inline_keyboard": [[{"text": "Open Chart", "url": chart_url}]]
        }
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(url, json=body)
        if resp.status_code < 400:
            return True, None
        return False, f"http_{resp.status_code}"
    except Exception as exc:
        return False, str(exc)


async def send_resend_email(to_email: str, subject: str, text: str) -> Tuple[bool, Optional[str]]:
    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    from_addr = (os.getenv("ALERT_FROM_EMAIL") or "alerts@mersadx.app").strip()
    if not api_key or not to_email:
        return False, "email_not_configured"
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"from": from_addr, "to": [to_email], "subject": subject, "text": text},
            )
        if resp.status_code < 400:
            return True, None
        return False, f"http_{resp.status_code}"
    except Exception as exc:
        return False, str(exc)


async def send_web_push_alert(subscription: Dict[str, Any], title: str, body: str) -> Tuple[bool, Optional[str]]:
    """Dispatch optional VAPID Web Push notification when VAPID keys & pywebpush are configured."""
    vapid_private = (os.getenv("VAPID_PRIVATE_KEY") or "").strip()
    vapid_email = (os.getenv("VAPID_SUBJECT") or "mailto:alerts@mersadx.app").strip()
    if not vapid_private or not subscription or not subscription.get("endpoint"):
        return False, "push_not_configured"
    try:
        from pywebpush import webpush  # type: ignore
    except ImportError:
        return False, "push_not_configured"

    payload = json.dumps({"title": title, "body": body, "url": "/chart"})
    try:
        await asyncio.to_thread(
            webpush,
            subscription_info=subscription,
            data=payload,
            vapid_private_key=vapid_private,
            vapid_claims={"sub": vapid_email},
        )
        return True, None
    except Exception as exc:
        return False, str(exc)


async def deliver_with_backoff(
    sender: Callable[[], Awaitable[Tuple[bool, Optional[str]]]],
    max_attempts: int = 3,
) -> Tuple[bool, int, Optional[str]]:
    """Retry transient failures with exponential backoff (0.4s, 0.8s)."""
    last_err: Optional[str] = None
    for attempt in range(max_attempts):
        ok, err = await sender()
        if ok:
            return True, attempt, None
        last_err = err
        if err in ("telegram_not_configured", "email_not_configured", "push_not_configured"):
            return False, attempt, err
        if attempt + 1 < max_attempts:
            await asyncio.sleep(0.4 * (2 ** attempt))
    return False, max_attempts - 1, last_err


def _extract_watchlist_symbols(raw_list: Any) -> List[str]:
    out: List[str] = []
    if not isinstance(raw_list, list):
        return out
    for entry in raw_list:
        if isinstance(entry, dict):
            if isinstance(entry.get("symbol"), str):
                syms: List[Any] = [entry["symbol"]]
            else:
                syms = entry.get("items") or entry.get("symbols") or []
        elif isinstance(entry, str):
            syms = [entry]
        else:
            syms = []
        for sym in syms:
            raw_sym = sym.get("symbol") if isinstance(sym, dict) else sym
            if not isinstance(raw_sym, str):
                continue
            clean_s = _normalize_alert_symbol(raw_sym)
            if clean_s and not clean_s.startswith("---") and not clean_s.startswith("===") and clean_s not in out:
                out.append(clean_s)
    return out


async def run_due_alerts_cycle(
    supabase_url: str,
    service_key: str,
    safe_webhook_fn: Callable[[str, Dict[str, Any]], Awaitable[Dict[str, Any]]],
    limit: int = 120,
) -> Dict[str, Any]:
    """Fetch all active Supabase alerts (paginated), evaluate conditions, and deliver notifications."""
    if _ALERTS_CYCLE_LOCK.locked():
        return {"ok": True, "evaluated": 0, "triggered": 0, "skipped_locked": True}
    async with _ALERTS_CYCLE_LOCK:
        return await _run_due_alerts_cycle_locked(
            supabase_url, service_key, safe_webhook_fn, limit=limit
        )


async def _retry_failed_alert_logs(
    client: httpx.AsyncClient,
    base_rest: str,
    headers: Dict[str, str],
    safe_webhook_fn: Callable[[str, Dict[str, Any]], Awaitable[Dict[str, Any]]],
    profiles_map: Dict[str, Dict[str, Any]],
    now_dt: datetime,
) -> Dict[str, int]:
    """Retry transient failed deliveries (`delivery_status=failed`, `retry_count < 5`) whose `next_retry_at` elapsed."""
    stats = {"retried": 0, "recovered": 0, "failed": 0}
    try:
        res = await client.get(
            f"{base_rest}/alert_logs",
            headers=headers,
            params={
                "delivery_status": "eq.failed",
                "retry_count": "lt.5",
                "order": "triggered_at.asc",
                "limit": "25",
            },
        )
    except Exception:
        return stats
    if res.status_code != 200:
        return stats
    rows = res.json() or []
    if not isinstance(rows, list) or not rows:
        return stats

    missing_uids = {
        str(r.get("user_id") or "")
        for r in rows
        if r.get("user_id") and str(r.get("user_id")) not in profiles_map
    }
    if missing_uids:
        try:
            p_res = await client.get(
                f"{base_rest}/profiles",
                headers=headers,
                params={
                    "id": f"in.({','.join(missing_uids)})",
                    "select": "id,telegram_chat_id,push_subscription_json,notification_email",
                },
            )
            if p_res.status_code == 200:
                for row in p_res.json() or []:
                    profiles_map[str(row["id"])] = row
        except Exception:
            logger.debug("Failed to load missing user profiles for dead-letter retry", exc_info=True)

    now_iso = now_dt.isoformat()
    for row in rows:
        nra = row.get("next_retry_at")
        if nra:
            try:
                due_dt = datetime.fromisoformat(str(nra).replace("Z", "+00:00"))
                if due_dt.tzinfo is None:
                    due_dt = due_dt.replace(tzinfo=timezone.utc)
                if due_dt > now_dt:
                    continue
            except Exception:
                logger.debug("Invalid next_retry_at timestamp on alert_log row %s", row.get("id"), exc_info=True)

        stats["retried"] += 1
        meta = row.get("payload_json") if isinstance(row.get("payload_json"), dict) else {}
        uid = str(row.get("user_id") or "")
        sym = str(meta.get("symbol") or row.get("symbol") or "BTCUSDT")
        tf = str(meta.get("timeframe") or "1h")
        msg = str(meta.get("message") or row.get("message") or f"MersadX Alert · {sym}")
        price = float(meta.get("price") or row.get("trigger_price") or 0.0)
        chg = float(meta.get("change_pct") or 0.0)
        chart_url = str(meta.get("chart_url") or _build_chart_url(sym, tf))
        prof = profiles_map.get(uid) or {}

        recovered_channels: List[str] = []
        last_err: Optional[str] = None
        wh_url = str(meta.get("webhook_url") or "").strip()
        if wh_url:
            wh_body = format_webhook_payload(
                wh_url,
                {
                    "source": "mersadx-worker-retry",
                    "user_id": uid,
                    "alert_id": row.get("alert_id"),
                    "symbol": sym,
                    "price": price,
                    "message": msg,
                    "timestamp": now_iso,
                },
                msg,
                chart_url,
                chg,
            )
            try:
                wh_res = await safe_webhook_fn(wh_url, wh_body)
                if wh_res.get("ok"):
                    recovered_channels.append("webhook")
                else:
                    last_err = str(wh_res.get("error") or f"webhook_{wh_res.get('status') or 0}")
            except Exception as exc:
                last_err = str(exc)

        tg_chat = prof.get("telegram_chat_id")
        if tg_chat and not recovered_channels:
            tg_params = inspect.signature(send_telegram_alert).parameters
            if "chart_url" in tg_params:
                ok_tg, tg_err = await send_telegram_alert(
                    str(tg_chat),
                    f"<b>MersadX Alert · {html.escape(sym)}</b>\n{html.escape(msg)}",
                    chart_url=chart_url,
                    parse_mode="HTML",
                )
            else:
                ok_tg, tg_err = await send_telegram_alert(str(tg_chat), f"MersadX Alert · {sym}\n{msg}")
            if ok_tg:
                recovered_channels.append("telegram")
            elif tg_err and tg_err != "telegram_not_configured":
                last_err = tg_err

        prev_retries = int(row.get("retry_count") or 0) + 1
        next_delay_sec = min(3600, 60 * (2 ** prev_retries))
        next_retry_iso = (now_dt + timedelta(seconds=next_delay_sec)).isoformat()
        patch_body = (
            {
                "delivery_status": "sent",
                "delivery_channel": ",".join(recovered_channels),
                "delivery_error": None,
                "retry_count": prev_retries,
                "next_retry_at": None,
            }
            if recovered_channels
            else {
                "retry_count": prev_retries,
                "delivery_error": last_err or row.get("delivery_error"),
                "next_retry_at": next_retry_iso,
            }
        )
        if recovered_channels:
            stats["recovered"] += 1
        else:
            stats["failed"] += 1
        try:
            await client.patch(
                f"{base_rest}/alert_logs",
                headers=headers,
                params={"id": f"eq.{row.get('id')}"},
                json=patch_body,
            )
        except Exception:
            logger.debug("Failed to patch alert_log row %s after dead-letter retry", row.get("id"), exc_info=True)
    return stats


def _apply_paper_spread_slippage(
    price: float,
    side: str,
    is_entry: bool,
    spread_bps: float = 0.0,
    slippage_bps: float = 0.0,
) -> float:
    """Apply half-spread + slippage basis points against the trader on order fill."""
    if not math.isfinite(price) or price <= 0:
        return price
    half_spread = max(0.0, float(spread_bps or 0.0)) / 20_000.0
    slip = max(0.0, float(slippage_bps or 0.0)) / 10_000.0
    impact = half_spread + slip
    if impact <= 0.0:
        return price
    s = str(side or "buy").lower()
    pays_ask = (s == "buy" and is_entry) or (s == "sell" and not is_entry)
    return price * (1.0 + impact) if pays_ask else max(1e-9, price * (1.0 - impact))


def _compute_paper_liquidation_price(
    entry_price: float,
    side: str,
    leverage: int = 1,
    maintenance_ratio: float = 0.9,
) -> Optional[float]:
    """Compute liquidation price for leveraged positions (90% initial margin loss)."""
    if not math.isfinite(entry_price) or entry_price <= 0:
        return None
    lev = max(1, min(20, int(leverage or 1)))
    if lev <= 1:
        return None
    move_frac = (1.0 / lev) * maintenance_ratio
    if str(side or "buy").lower() == "buy":
        return max(1e-9, entry_price * (1.0 - move_frac))
    return entry_price * (1.0 + move_frac)


def _compute_paper_margin_used(orders: List[Dict[str, Any]], default_leverage: int = 1) -> float:
    """Compute initial margin locked by currently open paper orders."""
    total = 0.0
    for o in orders:
        if str(o.get("status") or "") != "open":
            continue
        entry = float(o.get("entry_price") or 0.0)
        qty = float(o.get("qty") or 0.0)
        lev = max(1, min(20, int(o.get("leverage") or default_leverage or 1)))
        if entry > 0 and qty > 0:
            total += (entry * qty) / lev
    return total


def evaluate_paper_order_against_bar(
    order: Dict[str, Any],
    bar: Dict[str, Any],
    account: Dict[str, Any],
    open_margin_used: float = 0.0,
    now_iso: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluate one pending or open paper order against the latest OHLC bar.

    Supports limit/stop entry fills, margin check via stored leverage, configurable
    spread/slippage, trailing stop updates, liquidation, SL, and TP.
    """
    status = str(order.get("status") or "")
    if status not in ("pending", "open"):
        return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}

    last_price = float(bar.get("close") or 0.0)
    if not math.isfinite(last_price) or last_price <= 0:
        return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}
    hi = float(bar.get("high") or last_price)
    lo = float(bar.get("low") or last_price)
    hi = max(hi, last_price)
    lo = min(lo, last_price)

    side = str(order.get("side") or "buy").lower()
    order_type = str(order.get("order_type") or "market").lower()
    qty = float(order.get("qty") or 0.0)
    if qty <= 0:
        return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}

    lev = max(1, min(20, int(order.get("leverage") or account.get("leverage") or 1)))
    spread_bps = max(0.0, float(order.get("spread_bps") if order.get("spread_bps") is not None else (account.get("spread_bps") or 0.0)))
    slippage_bps = max(0.0, float(order.get("slippage_bps") if order.get("slippage_bps") is not None else (account.get("slippage_bps") or 0.0)))
    comm_pct = max(0.0, min(0.5, float(account.get("commission_pct") if account.get("commission_pct") is not None else 0.0)))
    balance = float(account.get("balance") if account.get("balance") is not None else 10000.0)
    ts_iso = now_iso or datetime.now(timezone.utc).isoformat()

    if status == "pending":
        trigger = float(order.get("limit_price") or order.get("entry_price") or 0.0)
        if trigger <= 0:
            return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}
        if order_type == "limit":
            fill_hit = (lo <= trigger) if side == "buy" else (hi >= trigger)
        else:
            fill_hit = (hi >= trigger) if side == "buy" else (lo <= trigger)
        if not fill_hit:
            return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}

        fill_price = (
            _apply_paper_spread_slippage(trigger, side, True, spread_bps, slippage_bps)
            if order_type == "stop"
            else trigger
        )
        req_margin = (fill_price * qty) / lev
        free_margin = max(0.0, balance - max(0.0, open_margin_used))
        if req_margin > free_margin + 1e-6:
            return {
                "mutated": True,
                "order_patch": {"status": "cancelled", "close_reason": "insufficient_margin", "closed_at": ts_iso},
                "balance_delta": 0.0,
                "margin_delta": 0.0,
                "event": "cancelled_margin",
            }
        open_fee = fill_price * qty * (comm_pct / 100.0)
        prev_comm = float(order.get("commission_paid") or 0.0)
        liq_price = _compute_paper_liquidation_price(fill_price, side, lev)
        patch: Dict[str, Any] = {
            "status": "open",
            "entry_price": fill_price,
            "leverage": lev,
            "spread_bps": spread_bps,
            "slippage_bps": slippage_bps,
            "liquidation_price": liq_price,
            "commission_paid": round(prev_comm + open_fee, 4),
        }
        return {
            "mutated": True,
            "order_patch": patch,
            "balance_delta": -open_fee,
            "margin_delta": req_margin,
            "event": "filled",
        }

    # Open order: update trailing stop, then check Liquidation -> SL -> TP
    entry_price = float(order.get("entry_price") or 0.0)
    if entry_price <= 0:
        return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}

    cur_sl = float(order["sl"]) if order.get("sl") is not None and float(order["sl"]) > 0 else None
    next_sl = cur_sl
    sl_moved = False
    trailing_stop = bool(order.get("trailing_stop"))
    trailing_dist = float(order.get("trailing_distance") or 0.0)
    if trailing_stop and trailing_dist > 0:
        if side == "buy":
            cand = last_price - trailing_dist
            if next_sl is None or cand > next_sl:
                next_sl = cand
                sl_moved = True
        else:
            cand = last_price + trailing_dist
            if next_sl is None or cand < next_sl:
                next_sl = cand
                sl_moved = True

    tp = float(order["tp"]) if order.get("tp") is not None and float(order["tp"]) > 0 else None
    liq_raw = order.get("liquidation_price")
    liq_price = float(liq_raw) if liq_raw is not None and float(liq_raw) > 0 else _compute_paper_liquidation_price(entry_price, side, lev)

    liq_hit = liq_price is not None and ((lo <= liq_price) if side == "buy" else (hi >= liq_price))
    sl_hit = next_sl is not None and ((lo <= next_sl) if side == "buy" else (hi >= next_sl))
    tp_hit = tp is not None and ((hi >= tp) if side == "buy" else (lo <= tp))

    if liq_hit or sl_hit or tp_hit:
        if liq_hit:
            reason = "liquidation"
            exit_price = float(liq_price)
        elif sl_hit:
            reason = "sl"
            exit_price = _apply_paper_spread_slippage(float(next_sl), side, False, spread_bps, slippage_bps)
        else:
            reason = "tp"
            exit_price = _apply_paper_spread_slippage(float(tp), side, False, spread_bps, slippage_bps)

        raw_pnl = ((exit_price - entry_price) if side == "buy" else (entry_price - exit_price)) * qty
        exit_fee = exit_price * qty * (comm_pct / 100.0)
        realized_pnl = raw_pnl - exit_fee
        prev_comm = float(order.get("commission_paid") or 0.0)
        total_comm = round(prev_comm + exit_fee, 4)

        sl_dist = abs(entry_price - float(cur_sl)) if cur_sl else trailing_dist
        r_mult = None
        if sl_dist > 0:
            r_val = ((exit_price - entry_price) if side == "buy" else (entry_price - exit_price)) / sl_dist
            r_mult = round(r_val, 2)

        patch = {
            "sl": next_sl,
            "status": "closed",
            "exit_price": exit_price,
            "realized_pnl": realized_pnl,
            "commission_paid": total_comm,
            "r_multiple": r_mult,
            "close_reason": reason,
            "closed_at": ts_iso,
        }
        margin_released = -((entry_price * qty) / lev)
        return {
            "mutated": True,
            "order_patch": patch,
            "balance_delta": realized_pnl,
            "margin_delta": margin_released,
            "event": "liquidated" if reason == "liquidation" else "closed",
        }

    if sl_moved and next_sl is not None:
        return {
            "mutated": True,
            "order_patch": {"sl": next_sl},
            "balance_delta": 0.0,
            "margin_delta": 0.0,
            "event": "trailing_sl",
        }
    return {"mutated": False, "order_patch": {}, "balance_delta": 0.0, "margin_delta": 0.0, "event": "none"}


async def evaluate_due_paper_orders(
    client: httpx.AsyncClient,
    base_rest: str,
    headers: Dict[str, str],
    candle_cache: Dict[Tuple[str, str], List[Dict[str, Any]]],
    now_dt: datetime,
) -> Dict[str, int]:
    """Evaluate all pending/open paper orders server-side while users are offline."""
    stats = {"evaluated": 0, "filled": 0, "closed": 0, "liquidated": 0, "cancelled_margin": 0}
    try:
        orders_res = await client.get(
            f"{base_rest}/paper_orders",
            headers=headers,
            params={"status": "in.(pending,open)", "order": "created_at.asc", "limit": "500"},
        )
    except Exception:
        return stats
    if orders_res.status_code != 200:
        return stats
    orders = orders_res.json() or []
    if not isinstance(orders, list) or not orders:
        return stats

    user_ids = sorted({str(o.get("user_id") or "") for o in orders if o.get("user_id")})
    accounts_map: Dict[str, Dict[str, Any]] = {}
    if user_ids:
        try:
            acc_res = await client.get(
                f"{base_rest}/paper_accounts",
                headers=headers,
                params={"user_id": f"in.({','.join(user_ids)})"},
            )
            if acc_res.status_code == 200:
                for row in acc_res.json() or []:
                    accounts_map[str(row.get("user_id") or "")] = row
        except Exception:
            logger.debug("Failed to load paper_accounts during worker cycle", exc_info=True)

    needed_syms = sorted(
        {
            _normalize_alert_symbol(str(o.get("symbol") or ""))
            for o in orders
            if _normalize_alert_symbol(str(o.get("symbol") or ""))
        }
    )
    missing_syms = [
        s
        for s in needed_syms
        if (s, "5m") not in candle_cache and (s, "1m") not in candle_cache and (s, "1h") not in candle_cache
    ]
    if missing_syms:
        sem = asyncio.Semaphore(8)

        async def _load_paper_candles(sym: str) -> None:
            async with sem:
                candle_cache[(sym, "5m")] = await fetch_symbol_candles(sym, "5m", limit=50)

        await asyncio.gather(*(_load_paper_candles(s) for s in missing_syms))

    now_iso = now_dt.isoformat()
    orders_by_user: Dict[str, List[Dict[str, Any]]] = {}
    for o in orders:
        orders_by_user.setdefault(str(o.get("user_id") or ""), []).append(o)

    for uid, user_orders in orders_by_user.items():
        acct = dict(accounts_map.get(uid) or {"user_id": uid, "balance": 10000.0, "initial_balance": 10000.0})
        running_balance = float(acct.get("balance") if acct.get("balance") is not None else 10000.0)
        default_lev = max(1, min(20, int(acct.get("leverage") or 1)))
        used_margin = _compute_paper_margin_used(user_orders, default_lev)
        acct_mutated = False

        for o in user_orders:
            sym = _normalize_alert_symbol(str(o.get("symbol") or ""))
            if not sym:
                continue
            bars = candle_cache.get((sym, "1m")) or candle_cache.get((sym, "5m")) or candle_cache.get((sym, "1h")) or []
            if not bars:
                continue
            stats["evaluated"] += 1
            acct["balance"] = running_balance
            res = evaluate_paper_order_against_bar(o, bars[-1], acct, used_margin, now_iso=now_iso)
            if not res["mutated"]:
                continue

            ev = res["event"]
            if ev == "filled":
                stats["filled"] += 1
            elif ev == "closed":
                stats["closed"] += 1
            elif ev == "liquidated":
                stats["liquidated"] += 1
            elif ev == "cancelled_margin":
                stats["cancelled_margin"] += 1

            bal_delta = float(res["balance_delta"] or 0.0)
            if bal_delta != 0.0:
                running_balance = max(0.0, running_balance + bal_delta)
                acct_mutated = True
            used_margin = max(0.0, used_margin + float(res["margin_delta"] or 0.0))

            patch_body = dict(res["order_patch"])
            try:
                p_res = await client.patch(
                    f"{base_rest}/paper_orders",
                    headers=headers,
                    params={"id": f"eq.{o.get('id')}"},
                    json=patch_body,
                )
                if p_res.status_code >= 400:
                    # Pre-Migration 12 compatibility fallback
                    for ext_col in ("leverage", "commission_paid", "spread_bps", "slippage_bps", "liquidation_price", "close_reason"):
                        patch_body.pop(ext_col, None)
                    await client.patch(
                        f"{base_rest}/paper_orders",
                        headers=headers,
                        params={"id": f"eq.{o.get('id')}"},
                        json=patch_body,
                    )
            except Exception:
                logger.debug("Failed to patch paper_order %s during worker cycle", o.get("id"), exc_info=True)

        if acct_mutated and uid:
            try:
                await client.patch(
                    f"{base_rest}/paper_accounts",
                    headers=headers,
                    params={"user_id": f"eq.{uid}"},
                    json={"balance": running_balance, "updated_at": now_iso},
                )
            except Exception:
                logger.debug("Failed to patch paper_account for user %s during worker cycle", uid, exc_info=True)

    return stats


async def _run_due_alerts_cycle_locked(
    supabase_url: str,
    service_key: str,
    safe_webhook_fn: Callable[[str, Dict[str, Any]], Awaitable[Dict[str, Any]]],
    limit: int = 120,
) -> Dict[str, Any]:
    if not supabase_url or not service_key:
        return {"ok": False, "evaluated": 0, "triggered": 0, "error": "supabase_not_configured"}

    t0 = time.monotonic()
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    base_rest = f"{supabase_url.rstrip('/')}/rest/v1"
    base_auth_admin = f"{supabase_url.rstrip('/')}/auth/v1/admin/users"

    page_size = max(1, min(500, int(limit)))
    alerts: List[Dict[str, Any]] = []
    scripts_map: Dict[str, Dict[str, Any]] = {}
    drawings_map: Dict[str, Dict[str, Any]] = {}
    profiles_map: Dict[str, Dict[str, Any]] = {}
    watchlist_map: Dict[str, List[str]] = {}
    auth_email_cache: Dict[str, Optional[str]] = {}
    resend_configured = bool((os.getenv("RESEND_API_KEY") or "").strip())

    candle_cache: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    evaluated = 0
    triggered = 0
    errors_count = 0
    channel_stats: Dict[str, int] = {"webhook": 0, "telegram": 0, "email": 0, "push": 0}
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

    async with httpx.AsyncClient(timeout=10.0) as client:
        for offset in range(0, 2000, page_size):
            alerts_res = await client.get(
                f"{base_rest}/alerts",
                headers=headers,
                params={
                    "status": "eq.active",
                    "order": "created_at.desc",
                    "limit": str(page_size),
                    "offset": str(offset),
                },
            )
            if alerts_res.status_code != 200:
                if not alerts:
                    return {
                        "ok": False,
                        "evaluated": 0,
                        "triggered": 0,
                        "error": f"alerts_query_{alerts_res.status_code}",
                    }
                break
            batch = alerts_res.json() or []
            alerts.extend(batch)
            if len(batch) < page_size:
                break

        if not alerts:
            dl_stats = await _retry_failed_alert_logs(
                client, base_rest, headers, safe_webhook_fn, profiles_map, now_dt
            )
            paper_stats = await evaluate_due_paper_orders(
                client, base_rest, headers, candle_cache, now_dt
            )
            return {
                "ok": True,
                "evaluated": 0,
                "triggered": 0,
                "dead_letter": dl_stats,
                "paper_trading": paper_stats,
            }

        script_ids = {str(a["script_id"]) for a in alerts if a.get("script_id")}
        drawing_ids = {str(a["drawing_id"]) for a in alerts if a.get("drawing_id")}
        user_ids = {str(a["user_id"]) for a in alerts if a.get("user_id")}

        if script_ids:
            ids_csv = ",".join(script_ids)
            s_res = await client.get(
                f"{base_rest}/scripts",
                headers=headers,
                params={"id": f"in.({ids_csv})", "select": "id,source_code,inputs_json"},
            )
            if s_res.status_code != 200:
                s_res = await client.get(
                    f"{base_rest}/scripts",
                    headers=headers,
                    params={"id": f"in.({ids_csv})", "select": "id,source_code"},
                )
            if s_res.status_code == 200:
                for row in s_res.json() or []:
                    scripts_map[str(row["id"])] = row
        if drawing_ids:
            dids_csv = ",".join(drawing_ids)
            d_res = await client.get(
                f"{base_rest}/drawings",
                headers=headers,
                params={"id": f"in.({dids_csv})", "select": "id,overlay_type,points_json"},
            )
            if d_res.status_code == 200:
                for row in d_res.json() or []:
                    drawings_map[str(row["id"])] = row
        if user_ids:
            uids_csv = ",".join(user_ids)
            p_res = await client.get(
                f"{base_rest}/profiles",
                headers=headers,
                params={"id": f"in.({uids_csv})", "select": "id,telegram_chat_id,push_subscription_json,notification_email"},
            )
            if p_res.status_code != 200:
                p_res = await client.get(
                    f"{base_rest}/profiles",
                    headers=headers,
                    params={"id": f"in.({uids_csv})", "select": "id,telegram_chat_id,push_subscription_json"},
                )
            if p_res.status_code == 200:
                for row in p_res.json() or []:
                    profiles_map[str(row["id"])] = row
            if any(a.get("watchlist_wide") for a in alerts):
                pref_res = await client.get(
                    f"{base_rest}/user_preferences",
                    headers=headers,
                    params={"user_id": f"in.({uids_csv})", "select": "user_id,watchlists_json"},
                )
                if pref_res.status_code == 200:
                    for row in pref_res.json() or []:
                        uid_k = str(row["user_id"])
                        watchlist_map.setdefault(uid_k, [])
                        for s_sym in _extract_watchlist_symbols(row.get("watchlists_json")):
                            if s_sym not in watchlist_map[uid_k]:
                                watchlist_map[uid_k].append(s_sym)
                ws_res = await client.get(
                    f"{base_rest}/workspaces",
                    headers=headers,
                    params={"user_id": f"in.({uids_csv})", "select": "user_id,watchlist_json"},
                )
                if ws_res.status_code == 200:
                    for row in ws_res.json() or []:
                        uid_k = str(row["user_id"])
                        watchlist_map.setdefault(uid_k, [])
                        for s_sym in _extract_watchlist_symbols(row.get("watchlist_json")):
                            if s_sym not in watchlist_map[uid_k]:
                                watchlist_map[uid_k].append(s_sym)

        # Concurrent bounded prefetch for all unique (symbol, tf) pairs needed in this cycle
        from script_runner import _normalize_other_sym, extract_other_needs

        prefetch_pairs: Set[Tuple[str, str]] = set()
        script_refs_by_id: Dict[str, List[Tuple[str, str]]] = {}
        for a in alerts:
            uid = str(a.get("user_id") or "")
            tf = str(a.get("timeframe") or "1h")
            base_sym = _normalize_alert_symbol(str(a.get("symbol") or "BTCUSDT")) or "BTCUSDT"
            targets = (
                (watchlist_map.get(uid) or [base_sym])[:12]
                if a.get("watchlist_wide")
                else [base_sym]
            )
            tfs: Set[str] = {tf}
            rules_cfg = a.get("rules_json")
            if isinstance(rules_cfg, dict) and isinstance(rules_cfg.get("rules"), list):
                for r in rules_cfg["rules"][:4]:
                    rtf = str((r or {}).get("timeframe") or "").strip()
                    if rtf:
                        tfs.add(rtf)
            for sym in targets:
                for cur_tf in tfs:
                    prefetch_pairs.add((sym, cur_tf))

            scr = scripts_map.get(str(a.get("script_id") or ""))
            if scr and scr.get("source_code"):
                sid = str(scr.get("id") or a.get("script_id") or "")
                scr_inputs = scr.get("inputs_json") if isinstance(scr.get("inputs_json"), dict) else None
                refs = list(
                    dict.fromkeys(
                        _normalize_alert_symbol(s)
                        for s in extract_other_needs(str(scr.get("source_code") or ""), scr_inputs)
                        if _normalize_alert_symbol(s)
                    )
                )[:6]
                if refs:
                    resolved_list: List[Tuple[str, str]] = []
                    for raw_ref in refs:
                        resolved_ref = _normalize_other_sym(raw_ref)
                        resolved_list.append((raw_ref, resolved_ref))
                        prefetch_pairs.add((resolved_ref, tf))
                    script_refs_by_id[sid] = resolved_list

        sem = asyncio.Semaphore(8)

        async def _load_pair(pair: Tuple[str, str]) -> None:
            async with sem:
                candle_cache[pair] = await fetch_symbol_candles(pair[0], pair[1], limit=300)

        await asyncio.gather(*(_load_pair(p) for p in sorted(prefetch_pairs)))

        for a in alerts:
            uid = str(a.get("user_id") or "")
            tf = str(a.get("timeframe") or "1h")
            base_sym = _normalize_alert_symbol(str(a.get("symbol") or "BTCUSDT")) or "BTCUSDT"
            targets = (
                (watchlist_map.get(uid) or [base_sym])[:12]
                if a.get("watchlist_wide")
                else [base_sym]
            )
            scr = scripts_map.get(str(a.get("script_id") or ""))
            drw = drawings_map.get(str(a.get("drawing_id") or ""))
            drw_pts = drw.get("points_json") if drw else None
            script_inputs = (scr.get("inputs_json") if scr else None) or (
                (a.get("indicator_config") or {}).get("inputs") if isinstance(a.get("indicator_config"), dict) else None
            )

            other_candles_map: Optional[Dict[str, List[Dict[str, Any]]]] = None
            sid = str((scr or {}).get("id") or a.get("script_id") or "")
            if sid and sid in script_refs_by_id:
                other_candles_map = {}
                for raw_ref, resolved_ref in script_refs_by_id[sid]:
                    bars_ref = candle_cache.get((resolved_ref, tf)) or []
                    if bars_ref:
                        other_candles_map[raw_ref] = bars_ref
                        other_candles_map[resolved_ref] = bars_ref
                        other_candles_map[raw_ref.upper()] = bars_ref

            rules_cfg = a.get("rules_json")
            extra_tfs: Set[str] = set()
            if isinstance(rules_cfg, dict) and isinstance(rules_cfg.get("rules"), list):
                for r in rules_cfg["rules"][:4]:
                    rtf = str((r or {}).get("timeframe") or "").strip()
                    if rtf:
                        extra_tfs.add(rtf)

            for sym in targets:
                evaluated += 1
                candles = candle_cache.get((sym, tf)) or []
                if not candles:
                    continue

                sym_cd = a.get("symbol_cooldowns_json") if isinstance(a.get("symbol_cooldowns_json"), dict) else {}
                cd_view = {**a, "last_triggered_at": sym_cd.get(sym)} if a.get("watchlist_wide") else a
                if _is_alert_in_cooldown(cd_view, candles, tf, now_dt):
                    continue

                candles_by_tf = {rtf: candle_cache.get((sym, rtf)) or candles for rtf in extra_tfs} if extra_tfs else None
                try:
                    is_hit = evaluate_alert_record(
                        a,
                        candles,
                        scr.get("source_code") if scr else None,
                        script_inputs,
                        drw_pts if isinstance(drw_pts, list) else None,
                        symbol=sym,
                        other_candles=other_candles_map,
                        candles_by_tf=candles_by_tf,
                    )
                except Exception:
                    continue
                if not is_hit:
                    continue

                triggered += 1
                last_bar = candles[-1]
                close_price = float(last_bar.get("close") or 0.0)
                open_price = float(last_bar.get("open") or close_price)
                change_pct = ((close_price - open_price) / open_price * 100.0) if open_price > 0 else 0.0
                target_val_raw = a.get("target_value")
                target_num = float(target_val_raw) if isinstance(target_val_raw, (int, float)) else None
                cond_action = str(a.get("condition_type") or "trigger")
                relay_meta = a.get("paper_relay") if isinstance(a.get("paper_relay"), dict) else None
                if relay_meta is None and isinstance(a.get("indicator_config"), dict):
                    maybe_relay = a["indicator_config"].get("paper_relay")
                    if isinstance(maybe_relay, dict):
                        relay_meta = maybe_relay
                alert_side = _resolve_alert_side(
                    cond_action,
                    str(relay_meta.get("side")) if relay_meta and relay_meta.get("side") else None,
                )
                alert_name = str(a.get("name") or a.get("message") or f"{sym} {cond_action}")
                msg = interpolate_alert_template(
                    str(a.get("message") or ""),
                    sym,
                    close_price,
                    cond_action,
                    tf,
                    candle=last_bar,
                    target_val=target_num,
                    triggered_at=now_iso,
                    side=alert_side,
                    alert_name=alert_name,
                )
                chart_url = _build_chart_url(sym, tf)
                relay_allowed = bool(relay_meta and relay_meta.get("enabled")) and not _is_paper_relay_in_cooldown(a, now_dt)

                channels: List[str] = []
                configured_channels = 0
                last_err: Optional[str] = None
                retries = 0
                wh_status: Optional[int] = None
                prof = profiles_map.get(uid) or {}

                # 1. Hardened Webhook delivery (Discord/Slack auto-embeds + JSON templates + exponential retry backoff)
                wh_url = (a.get("webhook_url") or "").strip()
                if wh_url:
                    configured_channels += 1
                    base_wh_payload: Dict[str, Any] = {
                        "source": "mersadx-worker",
                        "user_id": uid,
                        "alert_id": a.get("id"),
                        "symbol": sym,
                        "price": close_price,
                        "message": msg,
                        "timestamp": now_iso,
                    }
                    wh_tpl = str(a.get("webhook_payload_template") or "").strip()
                    if not wh_tpl and isinstance(a.get("indicator_config"), dict):
                        wh_tpl = str(a["indicator_config"].get("webhook_payload_template") or "").strip()
                    if wh_tpl:
                        custom_json = render_webhook_json_payload(
                            wh_tpl,
                            ticker=sym,
                            close_price=close_price,
                            interval=tf,
                            side=alert_side,
                            triggered_at=now_iso,
                            alert_name=alert_name,
                        )
                        if custom_json is not None:
                            base_wh_payload = {**custom_json, **base_wh_payload}
                    if relay_allowed:
                        base_wh_payload["paper_relay_eligible"] = True
                    wh_payload = format_webhook_payload(
                        wh_url,
                        base_wh_payload,
                        msg,
                        chart_url,
                        change_pct,
                    )
                    wh_status_holder: Dict[str, int] = {"status": 0}

                    async def _attempt_webhook() -> Tuple[bool, Optional[str]]:
                        res = await safe_webhook_fn(wh_url, wh_payload)
                        wh_status_holder["status"] = int(res.get("status") or 0)
                        if res.get("ok"):
                            return True, None
                        return False, str(res.get("error") or f"webhook_{wh_status_holder['status']}")

                    ok_wh, wh_retries, wh_err = await deliver_with_backoff(_attempt_webhook)
                    wh_status = wh_status_holder["status"]
                    retries = max(retries, wh_retries)
                    if ok_wh:
                        channels.append("webhook")
                        channel_stats["webhook"] += 1
                    elif wh_err:
                        last_err = wh_err

                # 2. Telegram delivery (HTML + inline Open Chart button when real sender bound)
                tg_chat = prof.get("telegram_chat_id")
                if tg_chat:
                    configured_channels += 1
                    tg_params = inspect.signature(send_telegram_alert).parameters

                    async def _send_tg(cid: str = str(tg_chat)) -> Tuple[bool, Optional[str]]:
                        if "chart_url" in tg_params:
                            tg_html = (
                                f"<b>MersadX Alert · {html.escape(sym)}</b> ({html.escape(tf)})\n"
                                f"{html.escape(msg)}"
                            )
                            return await send_telegram_alert(
                                cid,
                                tg_html,
                                chart_url=chart_url,
                                parse_mode="HTML",
                            )
                        return await send_telegram_alert(cid, f"MersadX Alert · {sym}\n{msg}")

                    ok_tg, tg_retries, tg_err = await deliver_with_backoff(_send_tg)
                    retries = max(retries, tg_retries)
                    if ok_tg:
                        channels.append("telegram")
                        channel_stats["telegram"] += 1
                    elif tg_err and tg_err != "telegram_not_configured":
                        last_err = tg_err

                # 3. Resend Email delivery (when RESEND_API_KEY configured)
                if resend_configured:
                    to_email = (prof.get("notification_email") or "").strip() or auth_email_cache.get(uid) or ""
                    if not to_email and uid and uid not in auth_email_cache:
                        try:
                            u_res = await client.get(f"{base_auth_admin}/{uid}", headers=headers)
                            if u_res.status_code == 200:
                                to_email = str((u_res.json() or {}).get("email") or "").strip()
                        except Exception:
                            to_email = ""
                        auth_email_cache[uid] = to_email or None
                    if to_email:
                        configured_channels += 1
                        ok_em, em_retries, em_err = await deliver_with_backoff(
                            lambda addr=to_email: send_resend_email(addr, f"MersadX Alert · {sym}", msg)
                        )
                        retries = max(retries, em_retries)
                        if ok_em:
                            channels.append("email")
                            channel_stats["email"] += 1
                        elif em_err and em_err != "email_not_configured":
                            last_err = em_err

                # 4. VAPID Web Push delivery (when configured + profile subscription present)
                push_sub = prof.get("push_subscription_json")
                if isinstance(push_sub, dict) and push_sub.get("endpoint"):
                    configured_channels += 1
                    ok_wp, wp_retries, wp_err = await deliver_with_backoff(
                        lambda sub=push_sub: send_web_push_alert(sub, f"MersadX · {sym}", msg)
                    )
                    retries = max(retries, wp_retries)
                    if ok_wp:
                        channels.append("push")
                        channel_stats["push"] += 1
                    elif wp_err and wp_err != "push_not_configured":
                        last_err = wp_err

                delivery_status = (
                    "sent"
                    if (channels or configured_channels == 0)
                    else "failed"
                )

                new_cd = {**sym_cd, sym: now_iso} if a.get("watchlist_wide") else None
                if not a.get("repeat"):
                    patch_res = await client.patch(
                        f"{base_rest}/alerts",
                        headers=headers,
                        params={"id": f"eq.{a['id']}"},
                        json={
                            "status": "triggered",
                            "last_triggered_at": now_iso,
                            "triggered_at": now_iso,
                            **({"symbol_cooldowns_json": new_cd} if new_cd is not None else {}),
                        },
                    )
                else:
                    patch_res = await client.patch(
                        f"{base_rest}/alerts",
                        headers=headers,
                        params={"id": f"eq.{a['id']}"},
                        json={
                            "last_triggered_at": now_iso,
                            "triggered_at": now_iso,
                            **({"symbol_cooldowns_json": new_cd} if new_cd is not None else {}),
                        },
                    )
                if patch_res.status_code >= 400:
                    errors_count += 1

                log_body: Dict[str, Any] = {
                    "alert_id": a.get("id"),
                    "user_id": uid,
                    "symbol": sym,
                    "trigger_price": close_price,
                    "message": msg,
                    "webhook_status": wh_status,
                    "delivery_channel": ",".join(channels) if channels else "in_app",
                    "delivery_status": delivery_status,
                    "delivery_error": last_err,
                    "retry_count": retries,
                    "triggered_at": now_iso,
                }
                if delivery_status == "failed":
                    log_body["next_retry_at"] = (now_dt + timedelta(minutes=2)).isoformat()
                    log_body["payload_json"] = {
                        "symbol": sym,
                        "timeframe": tf,
                        "price": close_price,
                        "change_pct": change_pct,
                        "message": msg,
                        "chart_url": chart_url,
                        **({"webhook_url": wh_url} if wh_url else {}),
                    }
                log_res = await client.post(
                    f"{base_rest}/alert_logs",
                    headers=headers,
                    json=log_body,
                )
                if log_res.status_code >= 400 and delivery_status == "failed":
                    # Pre-Migration 11 compatibility retry without next_retry_at/payload_json
                    log_body.pop("next_retry_at", None)
                    log_body.pop("payload_json", None)
                    log_res = await client.post(
                        f"{base_rest}/alert_logs",
                        headers=headers,
                        json=log_body,
                    )
                if log_res.status_code >= 400:
                    errors_count += 1
                if not a.get("repeat"):
                    break

        dl_stats = await _retry_failed_alert_logs(
            client, base_rest, headers, safe_webhook_fn, profiles_map, now_dt
        )
        paper_stats = await evaluate_due_paper_orders(
            client, base_rest, headers, candle_cache, now_dt
        )

        duration_ms = int((time.monotonic() - t0) * 1000)
        try:
            await client.post(
                f"{base_rest}/worker_runs",
                headers=headers,
                json={
                    "job_name": "alerts_due_cycle",
                    "evaluated": evaluated,
                    "triggered": triggered,
                    "errors_count": errors_count,
                    "details_json": {
                        "alerts_loaded": len(alerts),
                        "duration_ms": duration_ms,
                        "channels": channel_stats,
                        "dead_letter": dl_stats,
                        "paper_trading": paper_stats,
                    },
                },
            )
        except Exception:
            logger.debug("Failed to persist alert_worker_runs telemetry row", exc_info=True)
    return {
        "ok": True,
        "evaluated": evaluated,
        "triggered": triggered,
        "errors": errors_count,
        "duration_ms": duration_ms,
        "dead_letter": dl_stats,
        "paper_trading": paper_stats,
        "timestamp": now_iso,
    }
