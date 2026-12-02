"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { PanelLeft, Maximize, RefreshCw, Plus } from "lucide-react";

export const ChartNav: React.FC = () => {
  const { splitLayout, setSplitLayout } = useChartStore();

  return (
    <div className="absolute bottom-2 right-2 flex gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-lg z-20">
      <button
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="تكبير / Zoom out"
        aria-label="Zoom out"
      >
        <PanelLeft className="w-4 h-4 rotate-180" />
      </button>
      <button
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="إعادة ضبط / Reset"
        aria-label="Reset view"
      >
        <RefreshCw className="w-4 h-4" />
      </button>
      <select
        className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted outline-none"
        value={splitLayout}
        onChange={(e) => setSplitLayout(e.target.value as any)}
        aria-label="تقسيم الشاشة / Split layout"
      >
        <option value="1x1">1</option>
        <option value="1x2">2</option>
        <option value="2x2">4</option>
      </select>
    </div>
  );
};

export const FoldChip: React.FC = () => {
  const { activeIndicators } = useChartStore();

  return (
    <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted z-20" aria-label="Indicators legend">
      <span className="font-semibold">مؤشرات نشطة</span>
      <span className="font-medium text-accent">{activeIndicators.length}</span>
      <button className="ml-1 w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" title="إظهار/إخفاء легенة / Toggle legend" aria-label="Toggle legend">
        <Maximize className="w-3 h-3" />
      </button>
    </div>
  );
};

export const CompareBar: React.FC<{
  symbols: string[];
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  maxSymbols?: number;
}> = ({ symbols, onAdd, onRemove, maxSymbols = 3 }) => {
  const [expanded, setExpanded] = React.useState(false);
  const [newSymbol, setNewSymbol] = React.useState("");

  const handleAdd = () => {
    const s = newSymbol.trim().toUpperCase();
    if (s && !symbols.includes(s)) {
      onAdd(s);
      setNewSymbol("");
    }
  };

  return (
    <div className="absolute top-2 right-2 flex items-center gap-1 z-20">
      <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted">
        <span>مقارنة</span>
        {symbols.map((s) => (
          <span key={s} className="flex items-center gap-1 px-2 py-0.5 rounded border border-transparent bg-surface text-xs text-muted hover:bg-surface-2">
            <span className="text-[10px] font-medium text-text">{s}</span>
            <button
              onClick={() => onRemove(s)}
              className="ml-1 w-4 h-4 rounded border border-transparent bg-transparent flex items-center justify-center text-muted hover:text-text hover:bg-red-500 hover:text-white"
              title="إزالة / Remove"
              aria-label={`إزالة ${s}`}
            >
              <span className="text-[10px]">×</span>
            </button>
          </span>
        ))}
        {symbols.length < (maxSymbols || 3) && expanded && (
          <div className="flex items-center gap-1">
            <input
              className="border border-border rounded bg-surface px-1 py-0.5 text-[10px] outline-none text-muted w-16"
              placeholder="رمز"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              onKeyPress={(e) => e.key === "Enter" && handleAdd()}
              aria-label="إضافة رمز مقارنة / Add compare symbol"
            />
            <button
              onClick={handleAdd}
              className="w-5 h-5 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
              title="إضافة / Add"
              aria-label="إضافة / Add"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        )}
        {symbols.length < (maxSymbols || 3) && !expanded && (
          <button
            className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={() => setExpanded(true)}
            title="إضافة مقارنة / Add comparison"
            aria-label="Add comparison symbol"
          >
            <Plus className="w-3 h-3" />
          </button>
        )}
        {symbols.length >= (maxSymbols || 3) && (
          <span className="text-[10px] text-muted">الحد الأقصى / Max</span>
        )}
      </div>
    </div>
  );
};

export const ChartSettingsGear: React.FC = () => {
  const { theme, setTheme } = useChartStore();

  return (
    <div className="absolute bottom-2 left-2 z-20">
      <button
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="الإعدادات / Settings"
        aria-label="Chart settings"
      >
        <PanelLeft className="w-4 h-4 rotate-90" />
      </button>
    </div>
  );
};
