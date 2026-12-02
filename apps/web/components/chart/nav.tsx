"use client";

import * as React from "react";
import { PanelLeft } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";

export const ChartNav: React.FC = () => {
  const { splitLayout, setSplitLayout } = useChartStore();
  const { dir } = useLocale();

  return (
    <div className={`absolute bottom-2 right-2 flex gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-lg ${dir === "rtl" ? "right-2 left-auto" : "right-2"}`}>
      <button
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="Zoom out"
        aria-label="Zoom out"
      >
        <PanelLeft className="w-4 h-4 rotate-180" />
      </button>
      <button
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="Reset view"
        aria-label="Reset view"
      >
        <PanelLeft className="w-4 h-4" />
      </button>
      <select
        className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted outline-none"
        value={splitLayout}
        onChange={(e) => setSplitLayout(e.target.value as any)}
        aria-label="Split layout"
      >
        <option value="1x1">1</option>
        <option value="1x2">2</option>
        <option value="2x2">4</option>
      </select>
    </div>
  );
};

export const IndicatorChip: React.FC = () => (
  <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted" aria-label="Indicators">
    <span className="font-semibold">0 active</span>
  </div>
);

export const CompareBar: React.FC = () => null;

export const ChartSettingsGear: React.FC = () => null;
