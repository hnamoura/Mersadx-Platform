"use client";

import * as React from "react";
import Link from "next/link";
import { Clock, Cloud, Pencil, RefreshCw } from "lucide-react";
import {
  detectAssetClass,
  formatCountdown,
  getAssetClassDef,
  INTERVAL_MS_MAP,
  isDelayedSymbol,
  parseSymbolDescriptor,
} from "@mersadx/shared";
import { getSymbolSourceLabel } from "@/components/layout/WatchlistRailTab";
import { MacroGaugesStrip } from "@/components/markets/MacroGaugesStrip";
import { useLocale } from "@/lib/locale";
import { useChartStore, TIMEZONE_OPTIONS, type TimeZoneOption } from "@/lib/store";

export const Footer: React.FC = () => {
  const {
    symbol,
    timeframe,
    countdownVisible,
    connectionStatus,
    timeZone,
    setTimeZone,
    workspaceName,
    setWorkspaceName,
    syncStatus,
    forceCloudSync,
    replayMode,
    replayBlindMode,
  } = useChartStore();
  const isBlindReplay = replayMode && replayBlindMode;
  const { locale, tx } = useLocale();
  const [countdown, setCountdown] = React.useState("");
  const [sessions, setSessions] = React.useState<Array<{ key: string; open: boolean }>>([]);
  const [sessionStatusText, setSessionStatusText] = React.useState("");
  const [clockText, setClockText] = React.useState("");
  const [utcClockText, setUtcClockText] = React.useState("");
  const [editingWs, setEditingWs] = React.useState(false);

  const delayed = isDelayedSymbol(symbol);
  const symDesc = parseSymbolDescriptor(symbol);
  const assetClassDef = getAssetClassDef(detectAssetClass(symbol));
  const sourceLabel = symDesc.isCryptoIndex
    ? tx("مؤشرات الكريبتو المباشرة", "Crypto Indices")
    : delayed
      ? `${locale === "ar" ? assetClassDef.labelAr : assetClassDef.labelEn} · Yahoo`
      : symDesc.exchange
        ? getSymbolSourceLabel(symbol, tx)
        : "Binance Vision";

  const connLabel =
    connectionStatus === "delayed"
      ? tx("● متأخر", "● Delayed")
      : connectionStatus === "reconnecting"
      ? tx("◌ إعادة الاتصال", "◌ Reconnecting")
      : tx("● مباشر", "● Live");

  const connClass =
    connectionStatus === "delayed"
      ? "text-amber-500"
      : connectionStatus === "reconnecting"
      ? "text-down"
      : "text-up";

  React.useEffect(() => {
    const stepMs = INTERVAL_MS_MAP[timeframe];
    const computeSessions = () => {
      const now = new Date();
      const day = now.getUTCDay();
      const hr = now.getUTCHours() + now.getUTCMinutes() / 60;
      const isWeekendClosed = day === 6 || (day === 5 && hr >= 22) || (day === 0 && hr < 22);
      const inRange = (start: number, end: number) =>
        !isWeekendClosed && (start < end ? hr >= start && hr < end : hr >= start || hr < end);
      setSessions([
        { key: "SYD", open: inRange(22, 7) },
        { key: "TYO", open: inRange(0, 9) },
        { key: "LDN", open: inRange(8, 17) },
        { key: "NYC", open: inRange(13, 22) },
      ]);
      const secNow = now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds();
      if (!isWeekendClosed && inRange(8, 17)) {
        const rem = 17 * 3600 - secNow;
        setSessionStatusText(
          `${tx("لندن تغلق بعد", "LDN closes in")} ${formatCountdown(rem * 1000)}`
        );
      } else if (!isWeekendClosed && inRange(13, 22)) {
        const rem = 22 * 3600 - secNow;
        setSessionStatusText(
          `${tx("نيويورك تغلق بعد", "NYC closes in")} ${formatCountdown(rem * 1000)}`
        );
      } else {
        setSessionStatusText(
          delayed ? tx("السوق العالمي", "Global Session") : tx("العملات الرقمية مفتوح 24/7", "Crypto Open 24/7")
        );
      }
      try {
        const targetTz =
          timeZone === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : timeZone;
        const formatted = now.toLocaleTimeString("en-GB", {
          timeZone: targetTz,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        });
        setClockText(formatted);
        setUtcClockText(now.toISOString().slice(11, 19));
      } catch {
        const isoTime = now.toISOString().slice(11, 19);
        setClockText(isoTime);
        setUtcClockText(isoTime);
      }
    };
    const tick = () => {
      if (stepMs) {
        const now = Date.now();
        const rem = stepMs - (now % stepMs);
        setCountdown(formatCountdown(rem));
      } else {
        setCountdown("");
      }
      computeSessions();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeframe, timeZone, delayed, tx]);

  return (
    <footer className="hidden md:flex h-9 border-t border-border glass-bar shrink-0 items-center justify-between gap-2 px-3 pe-3.5 text-xs text-muted overflow-x-auto no-scrollbar tabular-nums leading-none">
      <div className="flex items-center gap-2.5 shrink-0 min-w-0">
        <span id="mersadx-connection" className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${connClass}`}>
          {connectionStatus !== "delayed" && connectionStatus !== "reconnecting" && (
            <span className="glass-live-dot" aria-hidden="true" />
          )}
          {connLabel}
        </span>
        {syncStatus === "error" ? (
          <button
            type="button"
            onClick={() => void forceCloudSync()}
            data-testid="sync-error-retry-badge"
            className="hidden sm:inline-flex items-center gap-1 rounded-md border border-down/50 bg-down/10 px-1.5 py-0.5 text-[11px] font-medium text-down hover:bg-down/20 transition-colors"
            title={tx("محفوظ محلياً؛ اضغط لإعادة مزامنة الرسومات والإعدادات مع السحابة", "Saved locally; click to retry cloud sync for drawings & workspace")}
          >
            <RefreshCw className="w-3 h-3" />
            {tx("محفوظ محلياً — إعادة", "Saved locally — Retry")}
          </button>
        ) : (
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted">
            <Cloud className="w-3.5 h-3.5 text-accent" />
            {tx("محفوظ تلقائياً", "Auto-saved")}
          </span>
        )}
        {editingWs ? (
          <input
            type="text"
            value={workspaceName}
            onChange={(e) => setWorkspaceName(e.target.value)}
            onBlur={() => setEditingWs(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") setEditingWs(false);
            }}
            className="w-28 rounded border border-accent bg-surface-2 px-1.5 py-0.5 text-xs text-text outline-none"
            autoFocus
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingWs(true)}
            className="hidden md:inline-flex items-center gap-1 hover:text-text transition-colors"
            title={tx("تغيير اسم مساحة العمل", "Rename workspace")}
          >
            <Pencil className="w-3 h-3" />
            <span className="whitespace-nowrap">
              {workspaceName === "تحليلي الرئيسي" || workspaceName === "Main Layout"
                ? tx("تحليلي الرئيسي", "Main Layout")
                : workspaceName}
            </span>
          </button>
        )}
        <span
          dir="ltr"
          data-testid="footer-symbol-meta"
          className="hidden lg:inline font-mono border-s border-border/70 ps-2.5 truncate max-w-[260px]"
        >
          {isBlindReplay
            ? `${tx("وضع الإعادة العمياء", "Blind Replay")} · •••• (${timeframe})`
            : `${sourceLabel} · ${symbol} (${timeframe})`}
        </span>
        {!isBlindReplay && countdown && countdownVisible && (
          <span
            data-testid="footer-bar-countdown"
            className="font-mono tabular-nums text-xs text-accent"
            title={tx("إغلاق الشمعة", "Bar close")}
          >
            ⏱ {countdown}
          </span>
        )}
        <MacroGaugesStrip compact className="hidden xl:flex border-s border-border ps-2 max-w-[460px]" />
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden lg:flex items-center gap-2 text-xs font-mono">
          <span className="text-muted">{sessionStatusText}</span>
          {sessions.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${s.open ? "bg-up" : "bg-border"}`} />
              <span className={s.open ? "text-text" : "text-muted"}>{s.key}</span>
            </span>
          ))}
        </div>
        <Link href="/intro" className="hover:text-text hidden xl:inline">
          {tx("الجولة", "Intro")}
        </Link>
        <Link href="/features" className="hover:text-text hidden xl:inline">
          {tx("الميزات", "Features")}
        </Link>
        <Link href="/changelog" className="hover:text-text hidden xl:inline">
          {tx("الجديد", "New")}
        </Link>
        <div className="flex items-center gap-1.5 border-s border-border ps-2 font-mono text-xs text-text shrink-0 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-muted shrink-0" />
          <select
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value as TimeZoneOption)}
            className="bg-transparent text-text outline-none cursor-pointer text-xs shrink-0"
            aria-label={tx("اختيار المنطقة الزمنية", "Select timezone")}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.id} value={tz.id} className="bg-surface text-text">
                {locale === "ar" ? tz.ar : tz.en}
              </option>
            ))}
          </select>
          <span
            dir="ltr"
            className={timeZone === "UTC" ? "sr-only" : "text-text tabular-nums shrink-0 whitespace-nowrap"}
            data-testid="footer-local-clock"
          >
            {clockText}
          </span>
          <span
            dir="ltr"
            className={`text-muted tabular-nums shrink-0 whitespace-nowrap ${timeZone === "UTC" ? "" : "border-s border-border ps-1.5"}`}
            data-testid="footer-utc-clock"
          >
            UTC {utcClockText}
          </span>
        </div>
      </div>
    </footer>
  );
};
