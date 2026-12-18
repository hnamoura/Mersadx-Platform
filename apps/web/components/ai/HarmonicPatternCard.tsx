"use client";

import * as React from "react";
import { CheckCircle2, XCircle, Layers, Bell, PencilRuler, Crosshair, Activity } from "lucide-react";
import type { AIHarmonicPattern } from "@/lib/ai/types";
import { formatAIPrice } from "@/lib/ai/format";

interface HarmonicPatternCardProps {
  symbol?: string;
  primary: AIHarmonicPattern;
  alternate: AIHarmonicPattern | null;
  showAlternate: boolean;
  onToggleAlternate: (v: boolean) => void;
  onFocusPattern: (timestamp: number) => void;
  onPromotePattern: (pattern: AIHarmonicPattern) => void;
  onAlertPrice: (price: number, label: string) => void;
  tx: (ar: string, en: string) => string;
  locale: "ar" | "en";
}

export function HarmonicPatternCard({
  symbol,
  primary,
  alternate,
  showAlternate,
  onToggleAlternate,
  onFocusPattern,
  onPromotePattern,
  onAlertPrice,
  tx,
  locale,
}: HarmonicPatternCardProps) {
  const [tab, setTab] = React.useState<"primary" | "alternate">("primary");
  const active = tab === "alternate" && alternate ? alternate : primary;
  const fmt = (p: number) => formatAIPrice(p, symbol);
  const bull = active.direction === "bullish";
  const isForming = active.status === "forming";

  return (
    <div className="rounded-xl border border-border/80 bg-surface-2/70 p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1 rounded-md bg-bg/60 p-0.5 border border-border/60">
          <button
            type="button"
            onClick={() => setTab("primary")}
            className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
              tab === "primary" ? "bg-accent text-white" : "text-muted hover:text-text"
            }`}
          >
            {tx("الأساسي", "Primary")} ({primary.accuracyScore}%)
          </button>
          {alternate && (
            <button
              type="button"
              onClick={() => {
                setTab("alternate");
                onToggleAlternate(true);
              }}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                tab === "alternate" ? "bg-amber-500 text-black" : "text-muted hover:text-text"
              }`}
            >
              {tx("البديل", "Alternate")} ({alternate.accuracyScore}%)
            </button>
          )}
        </div>

        {alternate && (
          <button
            type="button"
            onClick={() => onToggleAlternate(!showAlternate)}
            className={`flex items-center gap-1 px-2 py-1 rounded border text-xs transition-colors ${
              showAlternate
                ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "border-border/70 text-muted hover:text-text"
            }`}
            title={tx("إظهار النموذج البديل على الشارت", "Overlay alternate harmonic pattern")}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{tx("تراكب البديل", "Alt")}</span>
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`px-2 py-0.5 rounded text-xs font-semibold ${
              bull
                ? "bg-emerald-500/15 text-up border border-emerald-500/30"
                : "bg-rose-500/15 text-down border border-rose-500/30"
            }`}
          >
            {bull ? tx("صاعد", "Bullish") : tx("هابط", "Bearish")} ·{" "}
            {locale === "ar" ? active.patternAr : active.pattern}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold border ${
              isForming
                ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                : "border-accent/40 bg-accent/10 text-accent"
            }`}
          >
            {isForming ? tx("قيد التكوّن", "Forming") : tx("مكتمل", "Completed")}
          </span>
        </div>

        <button
          type="button"
          onClick={() => active.points[0] && onFocusPattern(active.points[0].timestamp)}
          className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-accent rounded hover:bg-surface"
          title={tx("تمركز على بداية النموذج", "Center chart on harmonic origin")}
          aria-label={tx("تمركز على بداية النموذج", "Center chart on harmonic origin")}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-[13px] text-text/90 leading-relaxed">
        {locale === "ar" ? active.summaryAr : active.summaryEn}
      </p>

      {/* Fibonacci Ratio Audit */}
      {active.ratios.length > 0 && (
        <div className="space-y-1.5 pt-1.5 border-t border-border/50">
          <div className="flex items-center justify-between text-xs font-semibold text-muted">
            <span>{tx("تدقيق نسب فيبوناتشي", "Harmonic Fib Ratios")}</span>
            <span className="font-mono text-text">{active.accuracyScore}%</span>
          </div>
          {active.ratios.map((r) => (
            <div key={r.leg} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-text/90">
                {r.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-up shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-down shrink-0" />
                )}
                <span className="font-mono font-semibold">{r.leg}</span>
                <span className="text-muted font-mono">
                  ({r.min}–{r.max})
                </span>
              </span>
              <span className="font-mono text-text shrink-0">
                {r.actual.toFixed(3)} · {r.accuracy}%
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Confirmations: RSI Div, MACD Div, Reversal Candle */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/40">
        <span className="inline-flex items-center gap-1 text-muted font-medium">
          <Activity className="w-3 h-3 text-accent" />
          {tx("التأكيد:", "Confirm:")}
        </span>
        <span
          className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${
            active.confirmation.rsiDivergence
              ? "border-up/40 bg-up/10 text-up"
              : "border-border/60 bg-bg/40 text-muted"
          }`}
        >
          RSI Div {active.confirmation.rsiDivergence ? "✓" : "–"}
        </span>
        <span
          className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${
            active.confirmation.macdDivergence
              ? "border-up/40 bg-up/10 text-up"
              : "border-border/60 bg-bg/40 text-muted"
          }`}
        >
          MACD Div {active.confirmation.macdDivergence ? "✓" : "–"}
        </span>
        {active.confirmation.reversalCandle && (
          <span className="px-1.5 py-0.5 rounded border border-accent/40 bg-accent/10 text-accent text-[11px] font-medium">
            {locale === "ar"
              ? active.confirmation.reversalCandleAr || active.confirmation.reversalCandle
              : active.confirmation.reversalCandle}
          </span>
        )}
      </div>

      {/* PRZ, Invalidation, TP1 (0.382 AD), TP2 (0.618 AD) */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <div className="rounded-lg bg-accent/10 border border-accent/25 px-2.5 py-1.5">
          <div className="text-xs text-accent font-medium">
            {isForming ? tx("منطقة هدف D", "Forming D Target") : tx("منطقة الانعكاس PRZ", "PRZ Cluster")}
          </div>
          <div dir="ltr" className="font-mono font-bold text-text">
            {fmt(active.prz.low)}–{fmt(active.prz.high)}
          </div>
        </div>
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-2.5 py-1.5">
          <div className="text-xs text-down font-medium">{tx("الإلغاء", "Invalidation")}</div>
          <div dir="ltr" className="font-mono font-bold text-down">{fmt(active.invalidationPrice)}</div>
        </div>
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5">
          <div className="text-xs text-up font-medium">TP1 (0.382 AD)</div>
          <div dir="ltr" className="font-mono font-bold text-up">{fmt(active.tp1)}</div>
        </div>
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5">
          <div className="text-xs text-up font-medium">TP2 (0.618 AD)</div>
          <div dir="ltr" className="font-mono font-bold text-up">{fmt(active.tp2)}</div>
        </div>
      </div>

      {/* Interactive Actions */}
      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => onPromotePattern(active)}
          className="flex-1 min-h-7 flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text hover:border-accent hover:text-accent transition-colors"
        >
          <PencilRuler className="w-3.5 h-3.5" />
          <span>{tx("تحويل إلى رسم XABCD", "Promote to Drawing")}</span>
        </button>
        <button
          type="button"
          onClick={() => onAlertPrice(active.prz.center, `${active.pattern} PRZ`)}
          className="min-h-7 flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent/20 transition-colors"
          title={tx("إنشاء تنبيه عند منطقة الانعكاس", "Set PRZ alert")}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>{tx("تنبيه PRZ", "PRZ Alert")}</span>
        </button>
      </div>
    </div>
  );
}
