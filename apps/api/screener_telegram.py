"""$0 anti-spam Telegram Bot API signal dispatcher for high-conviction screener setups.

Hard guarantees:
- Zero paid dependencies: uses direct Telegram Bot API via httpx.AsyncClient.
- Graceful no-op when TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID are unset or disabled.
- Zero scan-latency impact: non-blocking background asyncio worker with 8s timeout.
- Completely skipped under PYTEST_CURRENT_TEST unless explicitly opted in via mocked transport.
- Zero secrets leaked in logs, status responses, or error messages.
- Zero fabricated metrics: None / non-finite fields are cleanly omitted.
"""

from __future__ import annotations

import asyncio
import html
import logging
import math
import os
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple
from urllib.parse import quote

import httpx

logger = logging.getLogger("mersadx.screener.telegram")

_DEFAULT_PUBLIC_URL = "https://mersadx.com"
_TELEGRAM_API_BASE = "https://api.telegram.org"
_MAX_COOLDOWN_ENTRIES = 2000
_MAX_QUEUE_SIZE = 50
_DEFAULT_MAX_PER_SCAN = 5
_DEFAULT_MIN_INTERVAL_SEC = 1.5
_DEFAULT_TIMEOUT_SEC = 8.0
_MAX_RETRY_AFTER_SEC = 30.0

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


@dataclass(frozen=True)
class TelegramConfig:
    bot_token: str
    chat_ids: Tuple[str, ...]
    enabled_flag: bool
    timeframes: Tuple[str, ...]
    directions: Tuple[str, ...]
    max_rank: int
    include_igniting_building: bool
    cooldown_sec: int
    lang: str
    public_url: str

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
    include_igniting_building = _parse_bool(os.getenv("TELEGRAM_INCLUDE_IGNITING_BUILDING"), False)
    cooldown_sec = _parse_int(os.getenv("TELEGRAM_COOLDOWN_SEC"), 2700, minimum=0)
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
        include_igniting_building=include_igniting_building,
        cooldown_sec=cooldown_sec,
        lang=lang,
        public_url=public_url,
    )


def qualify_coin_for_alert(
    coin: Mapping[str, Any],
    config: TelegramConfig,
) -> Optional[Tuple[int, int, str, str]]:
    """Return (stage_tier, setup_rank, direction, stage) if coin passes strict alert gating."""
    sig = coin.get("signal_state") or {}
    sr = coin.get("setup_ranking") or {}
    transition = str(sig.get("transition") or "steady").lower()
    is_actionable = bool(sig.get("is_actionable"))

    dom_regime = str(sig.get("dominant_regime") or "").lower()
    raw_chop = sr.get("chop_tier")
    chop_tier = _finite_int(raw_chop) if raw_chop is not None else (1 if dom_regime == "chop" else 0)
    if chop_tier != 0:
        return None

    ignition_status = str(sr.get("ignition_status") or sig.get("ignition_status") or "").lower()
    confluence_tier = str(sr.get("confluence_tier") or sig.get("confluence_tier") or "").lower()

    rank = _finite_int(sr.get("setup_rank"))
    if rank is None:
        rank = _finite_int(sig.get("setup_rank"))
    if rank is None or rank < 1 or rank > config.max_rank:
        return None

    if transition in ("entered", "flipped") and is_actionable:
        if ignition_status == "extended":
            return None
        direction = str(sig.get("direction") or "").lower()
        if direction not in ("long", "short") or direction not in config.directions:
            return None
        return (0, rank, direction, "confirmed")

    if config.include_igniting_building and transition == "building" and not is_actionable:
        if ignition_status != "igniting" or confluence_tier != "full_confluence":
            return None
        direction = str(
            sig.get("building_direction")
            or sig.get("candidate_direction")
            or sr.get("direction")
            or sig.get("direction")
            or ""
        ).lower()
        if direction not in ("long", "short") or direction not in config.directions:
            return None
        return (1, rank, direction, "building")

    return None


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
    transition = str(sig.get("transition") or "entered").lower()

    rank = _finite_int(sr.get("setup_rank"))
    if rank is None:
        rank = _finite_int(sig.get("setup_rank"))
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

    # Core setup line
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

    score = _finite(sr.get("setup_score"))
    if score is None:
        score = _finite(sig.get("setup_score"))
    if score is not None:
        core_parts.append(f"Score <b>{score:.0f}/100</b>" if not use_ar_only else f"الدرجة <b>{score:.0f}/100</b>")

    lines.append(" · ".join(core_parts))

    # Quant metrics line(s) — strictly finite values only
    quant_parts: List[str] = []
    entry_px = _finite(sig.get("entry_price"))
    if entry_px is None or entry_px <= 0.0:
        entry_px = _finite(coin.get("price"))
    if entry_px is not None and entry_px > 0.0:
        lbl = "الدخول" if use_ar_only else "Entry"
        quant_parts.append(f"{lbl}: <code>{_format_price(entry_px)}</code>")

    ev_val = _finite(sig.get("smoothed_ev"))
    if ev_val is None:
        ev_val = _finite(q.get("expected_value_atr"))
    lcb_val = _finite(sig.get("smoothed_ev_lcb"))
    if lcb_val is None:
        lcb_val = _finite(q.get("ev_lcb"))
    if ev_val is not None:
        quant_parts.append(f"EV: <code>{ev_val:+.2f} ATR</code>")
    if lcb_val is not None:
        quant_parts.append(f"LCB: <code>{lcb_val:+.2f} ATR</code>")

    if quant_parts:
        lines.append(" | ".join(quant_parts))

    extra_quant_parts: List[str] = []
    mfe_val = _finite(q.get("expected_mfe_atr"))
    mae_val = _finite(q.get("expected_mae_atr"))
    if mfe_val is not None and mae_val is not None:
        extra_quant_parts.append(f"MFE/MAE: <code>{mfe_val:+.2f} / {mae_val:+.2f} ATR</code>")
    elif mfe_val is not None:
        extra_quant_parts.append(f"MFE: <code>{mfe_val:+.2f} ATR</code>")
    elif mae_val is not None:
        extra_quant_parts.append(f"MAE: <code>{mae_val:+.2f} ATR</code>")

    dom_reg = str(sig.get("dominant_regime") or "").lower()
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

    # Derivatives line — only print finite available fields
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

    # Honest OOS calibration disclaimer
    health = engine_health or {}
    oos_hit = _finite(health.get("oos_hit_rate"))
    realized_ev = _finite(health.get("mean_realized_ev_atr"))
    if (oos_hit is not None and oos_hit < 0.50) or (realized_ev is not None and realized_ev <= 0.0):
        if lang == "ar":
            lines.append("⚠️ المعايرة الإحصائية (OOS) قيد النضج — تحقق من هيكل الشارت قبل الدخول.")
        else:
            lines.append("⚠️ OOS calibration maturing — verify chart structure before entry.")

    base = (public_url or _DEFAULT_PUBLIC_URL).strip().rstrip("/") or _DEFAULT_PUBLIC_URL
    quoted_sym = quote(symbol_raw, safe="")
    reply_markup: Dict[str, Any] = {
        "inline_keyboard": [
            [
                {"text": "📈 Open Chart on MersadX", "url": f"{base}/chart?symbol={quoted_sym}"},
                {"text": "🔍 Open Screener", "url": f"{base}/screener"},
            ]
        ]
    }
    return "\n".join(lines), reply_markup


class TelegramDispatcher:
    """Non-blocking background Telegram dispatcher with anti-flood, cooldown & 429 protection."""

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

        self._scan_counts: Dict[Tuple[str, str], int] = {}
        self._cooldowns: Dict[Tuple[str, str, str, str], float] = {}
        self._queue: Optional[asyncio.Queue[Tuple[TelegramConfig, str, Dict[str, Any]]]] = None
        self._worker_task: Optional[asyncio.Task[None]] = None

        self.sent_count: int = 0
        self.skipped_cooldown_count: int = 0
        self.last_sent_at: Optional[str] = None
        self.last_error: Optional[str] = None

    def _is_pytest_blocked(self) -> bool:
        return bool(os.getenv("PYTEST_CURRENT_TEST")) and not self._allow_in_pytest

    def _get_client(self) -> httpx.AsyncClient:
        if self._external_client is not None:
            return self._external_client
        if self._owned_client is None or self._owned_client.is_closed:
            self._owned_client = httpx.AsyncClient(timeout=self._timeout_sec)
        return self._owned_client

    def _ensure_queue_and_worker(self) -> Optional[asyncio.Queue[Tuple[TelegramConfig, str, Dict[str, Any]]]]:
        if self._queue is None:
            self._queue = asyncio.Queue(maxsize=_MAX_QUEUE_SIZE)
        if self._worker_task is None or self._worker_task.done():
            try:
                loop = asyncio.get_running_loop()
            except RuntimeError:
                return None
            self._worker_task = loop.create_task(self._worker_loop())
        return self._queue

    def _prune_cooldowns(self, now_s: float, cooldown_sec: int) -> None:
        if len(self._cooldowns) <= _MAX_COOLDOWN_ENTRIES:
            return
        ttl = max(60.0, float(cooldown_sec))
        expired = [k for k, ts in self._cooldowns.items() if (now_s - ts) >= ttl]
        for k in expired:
            self._cooldowns.pop(k, None)
        while len(self._cooldowns) > _MAX_COOLDOWN_ENTRIES:
            self._cooldowns.pop(next(iter(self._cooldowns)), None)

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
        """Filter, deduplicate, cap, and enqueue eligible alerts without blocking scan latency."""
        if self._is_pytest_blocked():
            return 0
        mkt = (market or "").strip().lower()
        tf = (timeframe or "").strip().lower()
        if mkt != "crypto":
            return 0

        config = load_telegram_config()
        if not config.enabled or tf not in config.timeframes:
            return 0

        scan_key = (mkt, tf)
        scan_count = self._scan_counts.get(scan_key, 0) + 1
        self._scan_counts[scan_key] = scan_count

        # Cold-boot flood guard: suppress alerts on initial warmup scan after restart
        if scan_count < 2:
            return 0

        candidates: List[Tuple[int, int, float, str, str, str, Mapping[str, Any]]] = []
        for coin in coins:
            if not isinstance(coin, Mapping):
                continue
            qual = qualify_coin_for_alert(coin, config)
            if qual is None:
                continue
            stage_tier, rank, direction, stage = qual
            sr = coin.get("setup_ranking") or {}
            score = _finite(sr.get("setup_score")) or 0.0
            sym = str(coin.get("symbol") or "").upper()
            if not sym:
                continue
            candidates.append((stage_tier, rank, -score, sym, direction, stage, coin))

        if not candidates:
            return 0

        candidates.sort(key=lambda item: (item[0], item[1], item[2], item[3]))
        now_s = time.time() if now_epoch is None else float(now_epoch)
        self._prune_cooldowns(now_s, config.cooldown_sec)

        selected: List[Tuple[str, Dict[str, Any]]] = []
        for _, _, _, sym, direction, stage, coin in candidates:
            cd_key = (sym, tf, direction, stage)
            prev_ts = self._cooldowns.get(cd_key)
            if prev_ts is not None and config.cooldown_sec > 0 and (now_s - prev_ts) < float(config.cooldown_sec):
                self.skipped_cooldown_count += 1
                continue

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
            self._cooldowns[cd_key] = now_s
            selected.append((text, markup))
            if len(selected) >= self._max_per_scan:
                break

        if not selected:
            return 0

        queue = self._ensure_queue_and_worker()
        if queue is None:
            return 0

        queued = 0
        for text, markup in selected:
            try:
                queue.put_nowait((config, text, markup))
                queued += 1
            except asyncio.QueueFull:
                logger.warning("Telegram alert queue full; dropping excess alert")
                break
        return queued

    async def _send_to_chat(
        self,
        client: httpx.AsyncClient,
        config: TelegramConfig,
        chat_id: str,
        text: str,
        reply_markup: Optional[Dict[str, Any]] = None,
    ) -> Tuple[bool, Optional[str]]:
        url = f"{_TELEGRAM_API_BASE}/bot{config.bot_token}/sendMessage"
        payload: Dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if reply_markup is not None:
            payload["reply_markup"] = reply_markup

        for attempt in range(2):
            try:
                resp = await client.post(url, json=payload, timeout=self._timeout_sec)
            except Exception as exc:
                err = _sanitize_secret(f"{type(exc).__name__}: {exc}", config.bot_token)
                return False, err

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
                        return True, None
                    desc = str(body.get("description") or "Telegram API ok=false") if isinstance(body, dict) else "Invalid response"
                    return False, _sanitize_secret(desc, config.bot_token)
                except Exception:
                    return True, None

            detail = f"HTTP {resp.status_code}"
            try:
                body = resp.json()
                if isinstance(body, dict) and body.get("description"):
                    detail = f"HTTP {resp.status_code}: {body['description']}"
            except Exception:
                pass
            return False, _sanitize_secret(detail, config.bot_token)

        return False, "HTTP 429: retry exhausted"

    async def _deliver_message(
        self,
        config: TelegramConfig,
        text: str,
        reply_markup: Optional[Dict[str, Any]] = None,
    ) -> Tuple[int, Optional[str]]:
        if not config.configured:
            return 0, "Telegram credentials not configured"
        client = self._get_client()
        delivered = 0
        last_err: Optional[str] = None
        for chat_id in config.chat_ids:
            ok, err = await self._send_to_chat(client, config, chat_id, text, reply_markup=reply_markup)
            if ok:
                delivered += 1
                self.sent_count += 1
                self.last_sent_at = datetime.now(timezone.utc).isoformat()
            else:
                last_err = err
                self.last_error = err
                logger.warning("Telegram dispatch failed: %s", err)
        return delivered, last_err

    async def _worker_loop(self) -> None:
        assert self._queue is not None
        last_dispatch_mono = 0.0
        while True:
            try:
                config, text, markup = await self._queue.get()
            except asyncio.CancelledError:
                raise
            try:
                if last_dispatch_mono > 0.0 and self._min_interval_sec > 0.0:
                    elapsed = time.monotonic() - last_dispatch_mono
                    wait_s = self._min_interval_sec - elapsed
                    if wait_s > 0.0:
                        await asyncio.sleep(wait_s)
                await self._deliver_message(config, text, reply_markup=markup)
                last_dispatch_mono = time.monotonic()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_error = _sanitize_secret(str(exc), config.bot_token)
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

    def get_status(self) -> Dict[str, Any]:
        config = load_telegram_config()
        return {
            "enabled": config.enabled,
            "configured": config.configured,
            "chat_count": len(config.chat_ids),
            "timeframes": list(config.timeframes),
            "directions": list(config.directions),
            "max_rank": config.max_rank,
            "include_igniting_building": config.include_igniting_building,
            "cooldown_sec": config.cooldown_sec,
            "sent_count": self.sent_count,
            "skipped_cooldown_count": self.skipped_cooldown_count,
            "last_sent_at": self.last_sent_at,
            "last_error": self.last_error,
        }

    async def flush(self) -> None:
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
        if self._owned_client is not None and not self._owned_client.is_closed:
            await self._owned_client.aclose()
            self._owned_client = None


_default_dispatcher: Optional[TelegramDispatcher] = None


def get_telegram_dispatcher() -> TelegramDispatcher:
    global _default_dispatcher
    if _default_dispatcher is None:
        _default_dispatcher = TelegramDispatcher()
    return _default_dispatcher
