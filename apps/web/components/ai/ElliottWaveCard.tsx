"use client";

import * as React from "react";
import { CheckCircle2, XCircle, Layers, Bell, PencilRuler, Crosshair } from "lucide-react";
import type { AIElliottCount } from "@/lib/ai/types";

interface ElliottWaveCardProps {
  primary: AIElliottCount;
  alternate: AIElliottCount | null;
  showAlternate: boolean;
  onToggleAlternate: (v: boolean) => void;
  onFocusWave: (timestamp: number) => void;
  onPromoteWave: (wave: AIElliottCount) => void;
  onAlertInvalidation: (price: number) => void;
  tx: (ar: string, en: string) => string;
  locale: "ar" | "en";
}

export function ElliottWaveCard({
  primary,
  alternate,
  showAlternate,
  onToggleAlternate,
  onFocusWave,
  onPromoteWave,
  onAlertInvalidation,
  tx,
  locale,
}: ElliottWaveCardProps) {
  const [tab, setTab] = React.useState<"primary" | "alternate">("primary");
  const active = tab === "alternate" && alternate ? alternate : primary;
  const fmt = (p: number) => (p >= 100 ? p.toFixed(2) : p.toFixed(4));

  return (
    <div className="rounded-xl border border-border/80 bg-surface-2/70 p-2.5 space-y-2 text-[11px]">
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 rounded-md bg-bg/60 p-0.5 border border-border/60">
          <button
            type="button"
            onClick={() => setTab("primary")}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
              tab === "primary" ? "bg-accent text-white" : "text-muted hover:text-text"
            }`}
          >
            {tx("الأساسي", "Primary")} ({primary.confidence}%)
          </button>
          {alternate && (
            <button
              type="button"
              onClick={() => {
                setTab("alternate");
                onToggleAlternate(true);
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                tab === "alternate" ? "bg-amber-500 text-black" : "text-muted hover:text-text"
              }`}
            >
              {tx("البديل", "Alternate")} ({alternate.confidence}%)
            </button>
          )}
        </div>

        {alternate && (
          <button
            type="button"
            onClick={() => onToggleAlternate(!showAlternate)}
            className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] transition-colors ${
              showAlternate
                ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                : "border-border/70 text-muted hover:text-text"
            }`}
            title={tx("إظهار السيناريو البديل على الشارت", "Overlay alternate wave count")}
          >
            <Layers className="w-3 h-3" />
            <span>{tx("تراكب البديل", "Alt")}</span>
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(() => {
            const actionBias = active.actionableBias ?? active.direction;
            const isPost5Abc = Boolean(active.actionableBias && active.actionableBias !== active.direction);
            const bullBadge = actionBias === "bullish";
            return (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  bullBadge
                    ? "bg-emerald-500/15 text-up border border-emerald-500/30"
                    : "bg-rose-500/15 text-down border border-rose-500/30"
                }`}
              >
                {isPost5Abc
                  ? bullBadge
                    ? tx("تصحيح ABC صاعد", "Post-5 ABC · Bullish")
                    : tx("تصحيح ABC هابط", "Post-5 ABC · Bearish")
                  : bullBadge
                    ? tx("دافع صاعد", "Bullish")
                    : tx("دافع هابط", "Bearish")}
              </span>
            );
          })()}
          <span className="font-mono font-semibold text-text">{active.activeWave}</span>
          <span className="text-[10px] text-muted">· {active.degree}</span>
        </div>
        <button
          type="button"
          onClick={() => active.points[0] && onFocusWave(active.points[0].timestamp)}
          className="text-muted hover:text-accent p-1 rounded hover:bg-surface"
          title={tx("تمركز على بداية الموجة", "Center chart on wave origin")}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">
        {locale === "ar" ? active.summaryAr : active.summaryEn}
      </p>

      {/* Cardinal Rule Audit Checklist */}
      {active.cardinalRules.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border/50">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            {tx("قواعد إليوت الأساسية", "Elliott Cardinal Rules")}
          </div>
          {active.cardinalRules.map((rule) => (
            <div key={rule.id} className="flex items-center justify-between gap-2 text-[10px]">
              <span className="flex items-center gap-1.5 text-text/90">
                {rule.passed ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                )}
                <span>{locale === "ar" ? rule.labelAr : rule.labelEn}</span>
              </span>
              <span className="font-mono text-muted shrink-0">{rule.detail}</span>
            </div>
          ))}
        </div>
      )}

      {/* Key Metrics: Invalidation & Next Target */}
      <div className="grid grid-cols-2 gap-1.5 pt-1">
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-2 py-1">
          <div className="text-[9px] text-down/80 uppercase">{tx("الإلغاء", "Invalidation")}</div>
          <div dir="ltr" className="font-mono font-bold text-down">{fmt(active.invalidationPrice)}</div>
        </div>
        <div className="rounded-lg bg-accent/10 border border-accent/25 px-2 py-1">
          <div className="text-[9px] text-accent/80 uppercase">{tx("الهدف المتوقع", "Next Target")}</div>
          <div dir="ltr" className="font-mono font-bold text-text">
            {fmt(active.targetZone.low)}–{fmt(active.targetZone.high)}
          </div>
        </div>
      </div>

      {/* Interactive Actions */}
      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => onPromoteWave(active)}
          className="flex-1 flex items-center justify-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[10px] font-medium text-text hover:border-accent hover:text-accent transition-colors"
        >
          <PencilRuler className="w-3 h-3" />
          <span>{tx("تحويل إلى رسم قابل للتعديل", "Promote to Drawing")}</span>
        </button>
        <button
          type="button"
          onClick={() => onAlertInvalidation(active.invalidationPrice)}
          className="flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] font-medium text-rose-400 hover:bg-rose-500/20 transition-colors"
          title={tx("إنشاء تنبيه عند الإلغاء", "Set invalidation price alert")}
        >
          <Bell className="w-3 h-3" />
          <span>{tx("تنبيه", "Alert")}</span>
        </button>
      </div>
    </div>
  );
}
