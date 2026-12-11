"""External 24/7 alert evaluation & multi-channel delivery worker.

Designed to be invoked externally through POST /api/v1/alerts/evaluate-due by
Supabase Edge Functions / Cron so alerts deliver Telegram, Email, Web Push, and
SSRF-hardened Webhooks overnight without relying on open browser tabs.
"""

from __future__ import annotations

import asyncio
import json
import os
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

import httpx

from market import fetch_ohlcv
from script_runner import execute_mersadscript


_ALERTS_CYCLE_LOCK = asyncio.Lock()


def interpolate_alert_template(
    template: str,
    symbol: str,
    close_price: float,
    action: str,
    timeframe: str = "1h",
) -> str:
    """Replace {{ticker}}, {{close}}, {{action}}, and {{timeframe}} placeholders."""
    text = template or "Alert triggered on {{ticker}} @ {{close}} ({{action}})"
    replacements = {
        "{{ticker}}": symbol,
        "{{close}}": f"{close_price:.6g}",
        "{{action}}": action,
        "{{timeframe}}": timeframe,
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text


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
) -> bool:
    """Evaluate an alert (single condition OR up to 4 compound rules_json entries)."""
    rules_cfg = alert.get("rules_json")
    if isinstance(rules_cfg, dict) and isinstance(rules_cfg.get("rules"), list) and len(rules_cfg["rules"]) > 0:
        sub_results = [
            evaluate_single_rule(
                str(r.get("condition_type") or alert.get("condition_type") or "price_above"),
                float(r.get("target_value") or 0.0),
                candles,
                r.get("indicator_config") or alert.get("indicator_config"),
                script_source,
                script_inputs,
                drawing_points,
                symbol=symbol,
                other_candles=other_candles,
            )
            for r in rules_cfg["rules"][:4]
        ]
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


async def send_telegram_alert(chat_id: str, text: str) -> Tuple[bool, Optional[str]]:
    token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    if not token or not chat_id:
        return False, "telegram_not_configured"
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(url, json={"chat_id": chat_id, "text": text, "disable_web_page_preview": True})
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


async def _run_due_alerts_cycle_locked(
    supabase_url: str,
    service_key: str,
    safe_webhook_fn: Callable[[str, Dict[str, Any]], Awaitable[Dict[str, Any]]],
    limit: int = 120,
) -> Dict[str, Any]:
    if not supabase_url or not service_key:
        return {"ok": False, "evaluated": 0, "triggered": 0, "error": "supabase_not_configured"}

    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    base_rest = f"{supabase_url.rstrip('/')}/rest/v1"
    base_auth_admin = f"{supabase_url.rstrip('/')}/auth/v1/admin/users"

    page_size = max(1, min(500, int(limit)))
    alerts: List[Dict[str, Any]] = []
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
        return {"ok": True, "evaluated": 0, "triggered": 0}

    script_ids = {str(a["script_id"]) for a in alerts if a.get("script_id")}
    drawing_ids = {str(a["drawing_id"]) for a in alerts if a.get("drawing_id")}
    user_ids = {str(a["user_id"]) for a in alerts if a.get("user_id")}
    scripts_map: Dict[str, Dict[str, Any]] = {}
    drawings_map: Dict[str, Dict[str, Any]] = {}
    profiles_map: Dict[str, Dict[str, Any]] = {}
    watchlist_map: Dict[str, List[str]] = {}
    auth_email_cache: Dict[str, Optional[str]] = {}
    resend_configured = bool((os.getenv("RESEND_API_KEY") or "").strip())

    async with httpx.AsyncClient(timeout=10.0) as client:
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

    candle_cache: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    evaluated = 0
    triggered = 0
    errors_count = 0
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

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

        # Preload any other(...) / رمز_آخر(...) cross-symbol candles once per script alert
        other_candles_map: Optional[Dict[str, List[Dict[str, Any]]]] = None
        if scr and scr.get("source_code"):
            import re as _re
            from script_runner import _normalize_other_sym

            refs = list(
                dict.fromkeys(
                    _normalize_alert_symbol(s)
                    for s in _re.findall(r"""(?:other|رمز_آخر)\(\s*["']([^"']+)["']""", str(scr.get("source_code") or ""))
                    if _normalize_alert_symbol(s)
                )
            )[:4]
            if refs:
                other_candles_map = {}
                for raw_ref in refs:
                    resolved_ref = _normalize_other_sym(raw_ref)
                    ref_key = (resolved_ref, tf)
                    if ref_key not in candle_cache:
                        candle_cache[ref_key] = await fetch_symbol_candles(resolved_ref, tf, limit=300)
                    bars_ref = candle_cache[ref_key]
                    if bars_ref:
                        other_candles_map[raw_ref] = bars_ref
                        other_candles_map[resolved_ref] = bars_ref
                        other_candles_map[raw_ref.upper()] = bars_ref

        for sym in targets:
            evaluated += 1
            key = (sym, tf)
            if key not in candle_cache:
                candle_cache[key] = await fetch_symbol_candles(sym, tf, limit=300)
            candles = candle_cache[key]
            if not candles:
                continue

            sym_cd = a.get("symbol_cooldowns_json") if isinstance(a.get("symbol_cooldowns_json"), dict) else {}
            cd_view = {**a, "last_triggered_at": sym_cd.get(sym)} if a.get("watchlist_wide") else a
            if _is_alert_in_cooldown(cd_view, candles, tf, now_dt):
                continue

            try:
                is_hit = evaluate_alert_record(
                    a,
                    candles,
                    scr.get("source_code") if scr else None,
                    script_inputs,
                    drw_pts if isinstance(drw_pts, list) else None,
                    symbol=sym,
                    other_candles=other_candles_map,
                )
            except Exception:
                continue
            if not is_hit:
                continue

            triggered += 1
            close_price = float(candles[-1].get("close") or 0.0)
            msg = interpolate_alert_template(
                str(a.get("message") or ""),
                sym,
                close_price,
                str(a.get("condition_type") or "trigger"),
                tf,
            )

            channels: List[str] = []
            configured_channels = 0
            last_err: Optional[str] = None
            retries = 0
            wh_status: Optional[int] = None
            prof = profiles_map.get(uid) or {}

            # 1. Hardened Webhook delivery with exponential retry backoff
            wh_url = (a.get("webhook_url") or "").strip()
            if wh_url:
                configured_channels += 1
                wh_payload = {
                    "source": "mersadx-worker",
                    "user_id": uid,
                    "alert_id": a.get("id"),
                    "symbol": sym,
                    "price": close_price,
                    "message": msg,
                    "timestamp": now_iso,
                }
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
                elif wh_err:
                    last_err = wh_err

            # 2. Telegram delivery
            tg_chat = prof.get("telegram_chat_id")
            if tg_chat:
                configured_channels += 1
                ok_tg, tg_retries, tg_err = await deliver_with_backoff(
                    lambda cid=str(tg_chat): send_telegram_alert(cid, f"MersadX Alert · {sym}\n{msg}")
                )
                retries = max(retries, tg_retries)
                if ok_tg:
                    channels.append("telegram")
                elif tg_err and tg_err != "telegram_not_configured":
                    last_err = tg_err

            # 3. Resend Email delivery (when RESEND_API_KEY configured)
            if resend_configured:
                to_email = (prof.get("notification_email") or "").strip() or auth_email_cache.get(uid) or ""
                if not to_email and uid and uid not in auth_email_cache:
                    try:
                        async with httpx.AsyncClient(timeout=5.0) as client:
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
                elif wp_err and wp_err != "push_not_configured":
                    last_err = wp_err

            delivery_status = (
                "sent"
                if (channels or configured_channels == 0)
                else "failed"
            )

            new_cd = {**sym_cd, sym: now_iso} if a.get("watchlist_wide") else None
            # Persist status update & delivery log
            async with httpx.AsyncClient(timeout=8.0) as client:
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
                log_res = await client.post(
                    f"{base_rest}/alert_logs",
                    headers=headers,
                    json={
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
                    },
                )
                if log_res.status_code >= 400:
                    errors_count += 1
            if not a.get("repeat"):
                break

    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            await client.post(
                f"{base_rest}/worker_runs",
                headers=headers,
                json={
                    "job_name": "alerts_due_cycle",
                    "evaluated": evaluated,
                    "triggered": triggered,
                    "errors_count": errors_count,
                    "details_json": {"alerts_loaded": len(alerts)},
                },
            )
    except Exception:
        pass
    return {"ok": True, "evaluated": evaluated, "triggered": triggered, "errors": errors_count, "timestamp": now_iso}
