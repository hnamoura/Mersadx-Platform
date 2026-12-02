"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";

export function AIOverlay() {
  const { aiZones } = useChartStore();

  React.useEffect(() => {
    // Render AI zones as horizontal bands on the chart canvas
    // This integrates with KLineChart's custom overlay capability
    if (aiZones.length === 0) return;

    // The zones are rendered by KLineChartAdapter via custom overlays
    // This component stores the zones and triggers a re-render
  }, [aiZones]);

  return null;
}

export function AIAnalysisBanner() {
  const { aiZones, aiBias } = useChartStore();

  if (aiZones.length === 0) return null;

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-surface-2 text-xs">
      <span className={`w-2 h-2 rounded-full bg-${biasColors[aiBias] ?? "f59e0b"}`} />
      <span className="font-medium text-text">التحليل الذكاء الاصطناعي / AI Analysis</span>
      <span className="text-muted">{aiZones.length} مناطق / zones</span>
    </div>
  );
}
