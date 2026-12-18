"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Calendar } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { fetchMarketCalendar, type LiveMacroEvent } from "@/lib/market-data";

export function formatMacroCountdown(
  targetMs: number,
  nowMs: number,
  tx: (ar: string, en: string) => string
): string | null {
  const diff = targetMs - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return null;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return tx(`بعد ${mins} د`, `in ${mins}m`);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 48) return tx(`بعد ${hrs} س ${remMins} د`, `in ${hrs}h ${remMins}m`);
  const days = Math.floor(hrs / 24);
  return tx(`بعد ${days} يوم`, `in ${days}d`);
}

export const CalendarRailTab: React.FC = () => {
  const { locale, tx } = useLocale();
  const [calendarImpactFilter, setCalendarImpactFilter] = React.useState<
    "all" | "high" | "medium" | "low"
  >("all");
  const [calendarCurrencyFilter, setCalendarCurrencyFilter] = React.useState<
    "all" | "USD" | "EUR" | "GBP" | "JPY" | "AUD"
  >("all");
  const [calendarNowMs, setCalendarNowMs] = React.useState<number>(() => Date.now());

  const calendarQuery = useQuery<LiveMacroEvent[]>({
    queryKey: ["market-calendar"],
    queryFn: fetchMarketCalendar,
    staleTime: 5 * 60_000,
    retry: false,
  });

  React.useEffect(() => {
    setCalendarNowMs(Date.now());
    const timer = setInterval(() => setCalendarNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const liveCalendarEvents = calendarQuery.data ?? [];
  const calendarLoaded = !calendarQuery.isPending;

  return (
    <div className="flex-1 overflow-y-auto space-y-1.5 text-xs">
      <div className="flex items-center justify-between px-1 pb-1">
        <span className="font-semibold text-muted flex items-center gap-1">
          <Calendar className="w-3.5 h-3.5 text-accent" />
          {tx("المفكرة الاقتصادية", "Economic Calendar")}
        </span>
        <span className="text-xs font-mono text-muted">
          {Intl.DateTimeFormat().resolvedOptions().timeZone}
        </span>
      </div>
      {calendarLoaded &&
        (() => {
          const nextHigh = liveCalendarEvents
            .filter((ev) => ev.impact === "high" && ev.dateMs > calendarNowMs)
            .sort((a, b) => a.dateMs - b.dateMs)[0];
          const cd = nextHigh ? formatMacroCountdown(nextHigh.dateMs, calendarNowMs, tx) : null;
          if (!nextHigh || !cd) return null;
          return (
            <div className="p-2 rounded border border-rose-500/35 bg-rose-500/10 text-xs space-y-0.5">
              <div className="flex items-center justify-between font-mono text-rose-400">
                <span>{tx("الحدث المهم القادم", "Next High-Impact")}</span>
                <span>{cd}</span>
              </div>
              <div className="font-medium text-text truncate">
                {nextHigh.currency} · {locale === "ar" ? nextHigh.titleAr : nextHigh.titleEn}
              </div>
            </div>
          );
        })()}
      <div className="flex items-center gap-1 flex-wrap px-0.5">
        {(
          [
            { id: "all", ar: "الكل", en: "All", cls: "" },
            { id: "high", ar: "مرتفع", en: "High", cls: "text-rose-400" },
            { id: "medium", ar: "متوسط", en: "Med", cls: "text-amber-400" },
            { id: "low", ar: "منخفض", en: "Low", cls: "text-slate-400" },
          ] as const
        ).map((imp) => (
          <button
            key={imp.id}
            type="button"
            onClick={() => setCalendarImpactFilter(imp.id)}
            className={`px-2 py-1 rounded border text-xs ${
              calendarImpactFilter === imp.id
                ? "border-accent bg-accent/15 text-accent font-semibold"
                : `border-border bg-surface-2 ${imp.cls || "text-muted"} hover:text-text`
            }`}
          >
            {tx(imp.ar, imp.en)}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 flex-wrap px-0.5">
        {(["all", "USD", "EUR", "GBP", "JPY", "AUD"] as const).map((cur) => (
          <button
            key={cur}
            type="button"
            onClick={() => setCalendarCurrencyFilter(cur)}
            className={`px-2 py-0.5 rounded border text-xs font-mono ${
              calendarCurrencyFilter === cur
                ? "border-accent bg-accent/15 text-accent font-semibold"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            {cur === "all" ? tx("كل العملات", "All CCY") : cur}
          </button>
        ))}
      </div>
      {!calendarLoaded ? (
        <div className="py-8 text-center text-muted">
          {tx("جاري تحميل المفكرة الحية…", "Loading live calendar…")}
        </div>
      ) : (
        (() => {
          const filteredEvents = liveCalendarEvents.filter((ev) => {
            if (calendarImpactFilter !== "all" && ev.impact !== calendarImpactFilter) return false;
            if (calendarCurrencyFilter !== "all" && ev.currency !== calendarCurrencyFilter)
              return false;
            return true;
          });
          if (filteredEvents.length === 0) {
            return (
              <div className="py-8 text-center text-muted">
                {liveCalendarEvents.length === 0
                  ? tx(
                      "لا توجد أحداث اقتصادية مجدولة متاحة حالياً من المزوّد.",
                      "No verified macro calendar events available right now."
                    )
                  : tx("لا توجد أحداث مطابقة لهذا الفلتر.", "No events match current filters.")}
              </div>
            );
          }
          return filteredEvents.map((ev) => {
            const dt = new Date(ev.dateMs);
            const dateStr = dt.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-US", {
              month: "short",
              day: "numeric",
            });
            const timeStr = dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const impactBadgeCls =
              ev.impact === "high"
                ? "bg-rose-500/15 text-rose-400"
                : ev.impact === "medium"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-slate-500/15 text-slate-400";
            return (
              <div
                key={ev.id}
                className="p-2 rounded border border-border/60 bg-surface-2/80 space-y-1"
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text font-semibold">
                    {ev.currency}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded font-semibold ${impactBadgeCls}`}>
                    {ev.impact === "high"
                      ? tx("تأثير مرتفع", "High")
                      : ev.impact === "medium"
                        ? tx("متوسط", "Medium")
                        : tx("منخفض", "Low")}
                  </span>
                </div>
                <div className="font-medium text-text text-[13px]">
                  {locale === "ar" ? ev.titleAr : ev.titleEn}
                </div>
                {(ev.forecast || ev.previous || ev.actual) && (
                  <div className="text-xs font-mono text-muted flex gap-2" dir="ltr">
                    {ev.actual && <span>Act: {ev.actual}</span>}
                    {ev.forecast && <span>Fcst: {ev.forecast}</span>}
                    {ev.previous && <span>Prev: {ev.previous}</span>}
                  </div>
                )}
                <div className="text-xs font-mono text-muted" dir="ltr">
                  {dateStr} · {timeStr}
                </div>
              </div>
            );
          });
        })()
      )}
    </div>
  );
};
