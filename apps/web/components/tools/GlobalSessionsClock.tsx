"use client";

import * as React from "react";
import { Clock, Globe2, Flame } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import {
  computeGlobalSessionsState,
  formatCountdownMs,
  type MarketSessionStatus,
} from "@/lib/tools-calculators";

const SESSION_BAR_COLORS: Record<MarketSessionStatus["id"], string> = {
  sydney: "bg-sky-500/70",
  tokyo: "bg-violet-500/70",
  london: "bg-emerald-500/75",
  new_york: "bg-amber-500/80",
};

function formatClockTime(date: Date, timeZone: string): string {
  try {
    const resolvedTz =
      timeZone === "local"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : timeZone;
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: resolvedTz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

function formatHourRange(openUtc: number, closeUtc: number): string {
  const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return `${pad(openUtc)}–${pad(closeUtc)} UTC`;
}

export const GlobalSessionsClock: React.FC = () => {
  const { tx, dir } = useLocale();
  const { timeZone } = useChartStore();
  const [now, setNow] = React.useState<Date | null>(null);
  const [useUtc, setUseUtc] = React.useState(true);

  React.useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const snapshot = React.useMemo(
    () => (now ? computeGlobalSessionsState(now) : null),
    [now]
  );

  const displayZone = useUtc ? "UTC" : timeZone;
  const clockLabel = now ? formatClockTime(now, displayZone) : "--:--:--";
  const markerLeftPct = snapshot
    ? Math.max(0, Math.min(100, (snapshot.utcHourFloat / 24) * 100))
    : 0;

  return (
    <section
      dir={dir}
      data-testid="global-sessions-clock"
      className="rounded-2xl glass-panel p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl glass-surface flex items-center justify-center text-accent">
            <Globe2 className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-text">
              {tx("ساعة الجلسات العالمية وتداخل السيولة", "Global Market Sessions & Overlap Clock")}
            </h2>
            <p className="text-xs text-muted">
              {tx(
                "تغطية مباشرة لجلسات الفوركس والمؤشرات على محور 24 ساعة UTC",
                "Live forex & macro session tracker on a 24-hour UTC axis"
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg glass-surface px-2.5 py-1.5 text-xs">
            <Clock className="w-3.5 h-3.5 text-accent" />
            <span dir="ltr" className="font-mono font-semibold tabular-nums text-text">
              {clockLabel}
            </span>
            <span className="text-muted text-[11px]">
              {useUtc ? "UTC" : timeZone === "local" ? tx("محلي", "Local") : timeZone.split("/").pop()?.replace("_", " ")}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setUseUtc(true)}
              aria-pressed={useUtc}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                useUtc ? "glass-chip-active" : "glass-chip"
              }`}
            >
              UTC
            </button>
            <button
              type="button"
              onClick={() => setUseUtc(false)}
              aria-pressed={!useUtc}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                !useUtc ? "glass-chip-active" : "glass-chip"
              }`}
            >
              {tx("محلي", "Local")}
            </button>
          </div>
        </div>
      </div>

      {/* Overlap badges */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {snapshot?.isWeekendClosed && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-down/15 border border-down/30 text-down font-medium">
            {tx("عطلة نهاية الأسبوع (الأسواق التقليدية مغلقة)", "Weekend Closed (FX/Traditional)")}
          </span>
        )}
        {snapshot
          ? snapshot.overlaps.map((ov) => (
              <span
                key={ov.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs transition-colors ${
                  ov.active
                    ? ov.peakLiquidity
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold"
                      : "bg-up/15 border-up/35 text-up font-medium"
                    : "glass-surface text-muted"
                }`}
              >
                {ov.active && ov.peakLiquidity && <Flame className="w-3.5 h-3.5" />}
                <span>{tx(ov.labelAr, ov.labelEn)}</span>
                <span dir="ltr" className="font-mono text-[11px] opacity-80 tabular-nums">
                  {ov.windowUtc.replace(" UTC", "")}
                </span>
                {ov.active && (
                  <span className="text-[10px] font-semibold">
                    {ov.peakLiquidity
                      ? tx("ذروة السيولة", "Peak")
                      : tx("نشط", "Active")}
                  </span>
                )}
              </span>
            ))
          : (
            <div className="h-6 w-64 rounded-full glass-surface animate-pulse" />
          )}
      </div>

      {/* 24h UTC horizontal timeline (strictly LTR) */}
      <div dir="ltr" className="rounded-xl glass-surface p-3 space-y-2.5 overflow-x-auto">
        <div className="min-w-[460px] space-y-2">
          <div className="flex justify-between text-[10px] font-mono tabular-nums text-muted px-0.5">
            <span>00</span>
            <span>04</span>
            <span>08</span>
            <span>12</span>
            <span>16</span>
            <span>20</span>
            <span>24 UTC</span>
          </div>

          <div className="relative space-y-2 py-1">
            {/* Vertical live time marker */}
            {snapshot && (
              <div
                aria-hidden="true"
                style={{ left: `${markerLeftPct}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-accent z-10"
              >
                <span className="absolute -top-1.5 -left-1 w-2.5 h-2.5 rounded-full bg-accent border border-white/80" />
              </div>
            )}

            {(snapshot?.sessions ?? [
              { id: "sydney", code: "SYD", nameAr: "سيدني", nameEn: "Sydney", openHourUtc: 22, closeHourUtc: 7, isOpen: false, nextTransitionMs: 0, progressPct: 0 },
              { id: "tokyo", code: "TYO", nameAr: "طوكيو", nameEn: "Tokyo", openHourUtc: 0, closeHourUtc: 9, isOpen: false, nextTransitionMs: 0, progressPct: 0 },
              { id: "london", code: "LDN", nameAr: "لندن", nameEn: "London", openHourUtc: 8, closeHourUtc: 17, isOpen: false, nextTransitionMs: 0, progressPct: 0 },
              { id: "new_york", code: "NYC", nameAr: "نيويورك", nameEn: "New York", openHourUtc: 13, closeHourUtc: 22, isOpen: false, nextTransitionMs: 0, progressPct: 0 },
            ] as MarketSessionStatus[]).map((s) => {
              const barCls = SESSION_BAR_COLORS[s.id];
              const segments =
                s.openHourUtc < s.closeHourUtc
                  ? [{ start: s.openHourUtc, end: s.closeHourUtc }]
                  : [
                      { start: 0, end: s.closeHourUtc },
                      { start: s.openHourUtc, end: 24 },
                    ];

              return (
                <div key={s.id} className="relative h-5 rounded-md bg-border/30 overflow-hidden">
                  {segments.map((seg, idx) => (
                    <div
                      key={idx}
                      style={{
                        left: `${(seg.start / 24) * 100}%`,
                        width: `${((seg.end - seg.start) / 24) * 100}%`,
                      }}
                      className={`absolute top-0 bottom-0 rounded-sm transition-opacity ${barCls} ${
                        s.isOpen ? "opacity-100" : "opacity-35"
                      }`}
                    />
                  ))}
                  <span className="relative z-10 h-full px-1.5 flex items-center justify-between text-[10px] font-mono font-semibold text-slate-900 dark:text-white">
                    <span className="px-1.5 py-0.5 leading-none rounded bg-white/85 dark:bg-slate-950/65 shadow-sm">
                      {s.code}
                    </span>
                    <span className="px-1.5 py-0.5 leading-none rounded bg-white/85 dark:bg-slate-950/65 shadow-sm tabular-nums">
                      {formatHourRange(s.openHourUtc, s.closeHourUtc)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Session status cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {snapshot
          ? snapshot.sessions.map((s) => (
              <div
                key={s.id}
                className="rounded-xl glass-surface p-3 space-y-2 border border-border/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-text truncate">
                      {tx(s.nameAr, s.nameEn)}
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono text-muted tabular-nums">
                      {s.code} · {formatHourRange(s.openHourUtc, s.closeHourUtc).replace(" UTC", "")}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                      s.isOpen
                        ? "bg-up/15 text-up border border-up/30"
                        : "bg-border/30 text-muted border border-border/60"
                    }`}
                  >
                    {s.isOpen ? tx("مفتوحة", "Open") : tx("مغلقة", "Closed")}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted">
                      {s.isOpen ? tx("تُغلق خلال", "Closes in") : tx("تُفتح خلال", "Opens in")}
                    </span>
                    <span dir="ltr" className="font-mono font-semibold tabular-nums text-text">
                      {formatCountdownMs(s.nextTransitionMs)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-border/40 overflow-hidden">
                    <div
                      style={{ width: `${s.progressPct.toFixed(1)}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${SESSION_BAR_COLORS[s.id]}`}
                    />
                  </div>
                </div>
              </div>
            ))
          : Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-24 rounded-xl glass-surface animate-pulse" />
            ))}
      </div>
    </section>
  );
};
