"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { AssetIcon } from "@/components/ui/AssetIcon";
import type { AIAnalysisPayload, AISchool, AIZone } from "@/lib/store";
import type { AIAnalysis } from "@/lib/supabase";

interface AIHistoryRailTabProps {
  aiZones: AIZone[];
  aiSummaryAr: string;
  aiSummaryEn: string;
  aiHistory: AIAnalysis[];
  setSymbol: (symbol: string) => void;
  setAIAnalysis: (
    zones: AIZone[],
    bias: "bullish" | "bearish" | "neutral",
    summaryAr: string,
    summaryEn: string
  ) => void;
  setAIAnalysisPayload: (payload: AIAnalysisPayload) => void;
  setAIBannerVisible: (visible: boolean) => void;
  onCloseMobile?: () => void;
}

export const AIHistoryRailTab: React.FC<AIHistoryRailTabProps> = ({
  aiZones,
  aiSummaryAr,
  aiSummaryEn,
  aiHistory,
  setSymbol,
  setAIAnalysis,
  setAIAnalysisPayload,
  setAIBannerVisible,
  onCloseMobile,
}) => {
  const { locale, tx } = useLocale();

  return (
    <div className="flex-1 overflow-y-auto space-y-1.5">
      {aiZones.length > 0 || aiSummaryAr || aiSummaryEn ? (
        <button
          type="button"
          onClick={() => {
            setAIBannerVisible(true);
            onCloseMobile?.();
          }}
          className="w-full py-1.5 px-2.5 rounded-lg border border-accent/40 bg-accent/10 text-accent text-xs font-semibold hover:bg-accent/20 transition-colors flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{tx("فتح المحلل التفاعلي الحالي", "Open Live Chart AI Inspector")}</span>
        </button>
      ) : null}
      {aiHistory.length === 0 ? (
        <div className="py-8 text-center text-xs text-muted px-2">
          {tx("لا يوجد سجل تحليلات بعد", "No AI analysis history yet")}
        </div>
      ) : (
        aiHistory.map((item) => (
          <button
            key={item.id}
            onClick={() => {
              setSymbol(item.symbol);
              const rawMeta = item.zones_json;
              const isWrapped = rawMeta && !Array.isArray(rawMeta) && typeof rawMeta === "object";
              const zonesList = Array.isArray(rawMeta)
                ? rawMeta
                : Array.isArray(rawMeta?.zones)
                  ? rawMeta.zones
                  : [];
              const savedBias = (
                isWrapped && typeof rawMeta.bias === "string" ? rawMeta.bias : "neutral"
              ) as "bullish" | "bearish" | "neutral";
              if (isWrapped) {
                setAIAnalysisPayload({
                  id: item.id,
                  symbol: item.symbol,
                  timeframe: item.timeframe,
                  school: (item.school as AISchool) || "confluence",
                  bias: savedBias,
                  confidence: rawMeta.confidence ?? 72,
                  summaryAr: item.summary_ar ?? "",
                  summaryEn: item.summary_en ?? "",
                  zones: zonesList,
                  primaryWave: rawMeta.primaryWave ?? null,
                  alternateWave: rawMeta.alternateWave ?? null,
                  primaryHarmonic: rawMeta.primaryHarmonic ?? null,
                  alternateHarmonic: rawMeta.alternateHarmonic ?? null,
                  harmonicPatterns: Array.isArray(rawMeta.harmonicPatterns)
                    ? rawMeta.harmonicPatterns
                    : undefined,
                  wyckoff: rawMeta.wyckoff ?? null,
                  priceAction: rawMeta.priceAction ?? null,
                  liquidity: rawMeta.liquidity ?? null,
                  divergences: Array.isArray(rawMeta.divergences) ? rawMeta.divergences : undefined,
                  volumeProfile: rawMeta.volumeProfile ?? null,
                  regime: rawMeta.regime ?? null,
                  gannCycles: rawMeta.gannCycles ?? null,
                  mtfSignals: Array.isArray(rawMeta.mtfSignals) ? rawMeta.mtfSignals : undefined,
                  structureBreaks: Array.isArray(rawMeta.structureBreaks)
                    ? rawMeta.structureBreaks
                    : [],
                  fibLevels: Array.isArray(rawMeta.fibLevels) ? rawMeta.fibLevels : [],
                  tradeSetup: rawMeta.tradeSetup ?? null,
                  invalidationPrice: rawMeta.invalidationPrice ?? null,
                  source: "cloud",
                  createdAt: item.created_at,
                });
              } else {
                setAIAnalysis(
                  zonesList,
                  savedBias,
                  item.summary_ar ?? "",
                  item.summary_en ?? ""
                );
              }
              onCloseMobile?.();
            }}
            className="w-full text-start p-2 rounded-lg glass-surface glass-surface-hover text-xs space-y-1"
          >
            <div className="flex items-center justify-between gap-2 font-mono">
              <span className="inline-flex items-center gap-1.5 text-text font-semibold min-w-0">
                <AssetIcon symbol={item.symbol} size={18} />
                <span className="truncate">
                  {item.symbol} · {item.timeframe}
                </span>
              </span>
              <span className="text-xs uppercase text-accent shrink-0">{item.school}</span>
            </div>
            <p className="text-[13px] text-muted line-clamp-2 leading-relaxed">
              {locale === "ar"
                ? item.summary_ar || item.summary_en
                : item.summary_en || item.summary_ar}
            </p>
          </button>
        ))
      )}
    </div>
  );
};
