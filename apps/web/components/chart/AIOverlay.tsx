"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { X } from "lucide-react";

export function AIOverlay() {
  return null;
}

export function AIAnalysisBanner() {
  const {
    aiZones,
    aiBias,
    aiSummaryAr,
    aiSummaryEn,
    aiBannerVisible,
    setAIBannerVisible,
    setAIAnalysis,
  } = useChartStore();
  const { locale, tx } = useLocale();

  if (!aiBannerVisible || (aiZones.length === 0 && !aiSummaryAr && !aiSummaryEn)) return null;

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };
  const color = biasColors[aiBias] ?? "#f59e0b";
  const summary = locale === "ar" ? aiSummaryAr || aiSummaryEn : aiSummaryEn || aiSummaryAr;

  return (
    <div className="absolute bottom-14 start-3 z-20 max-w-sm rounded-lg border border-border bg-surface/95 backdrop-blur px-3 py-2 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
          <span className="font-semibold text-text">
            {tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
          </span>
          <span className="font-mono uppercase" style={{ color }}>
            {aiBias}
          </span>
          <span className="text-muted">({aiZones.length})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setAIAnalysis([], "neutral", "", "")}
            className="text-[10px] text-muted hover:text-down px-1 rounded border border-border/60"
            title={tx("مسح المناطق", "Clear zones")}
          >
            {tx("مسح", "Clear")}
          </button>
          <button
            onClick={() => setAIBannerVisible(false)}
            className="text-muted hover:text-text"
            aria-label={tx("إخفاء التحليل", "Hide AI banner")}
            title={tx("طي", "Hide")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {summary && <p className="text-muted leading-relaxed line-clamp-3">{summary}</p>}
    </div>
  );
}
