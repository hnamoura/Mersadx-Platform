"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { INDICATOR_DEFS } from "@/lib/indicators";
import {
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Eye,
  EyeOff,
  Plus,
  Settings,
  Sun,
  Moon,
  Play,
  X,
} from "lucide-react";

export const ChartNav: React.FC = () => {
  const { splitLayout, setSplitLayout, chartActionsRef } = useChartStore();

  return (
    <div className="absolute bottom-2 end-2 flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-lg z-20">
      <button
        onClick={() => chartActionsRef.current?.zoomOut()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="تصغير / Zoom out"
        aria-label="Zoom out"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.zoomIn()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="تكبير / Zoom in"
        aria-label="Zoom in"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.scrollLeft()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="تمرير لليسار / Scroll left"
        aria-label="Scroll left"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.scrollRight()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="تمرير لليمين / Scroll right"
        aria-label="Scroll right"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.resetView()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="إعادة ضبط / Reset"
        aria-label="Reset view"
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
      <select
        className="rounded border border-border bg-surface px-2 py-1 text-xs text-muted outline-none"
        value={splitLayout}
        onChange={(e) => setSplitLayout(e.target.value as any)}
        aria-label="تقسيم الشاشة / Split layout"
      >
        <option value="1x1">1x1</option>
        <option value="1x2">1x2</option>
        <option value="2x1">2x1</option>
        <option value="2x2">2x2</option>
      </select>
    </div>
  );
};

export const FoldChip: React.FC = () => {
  const {
    activeIndicators,
    customScripts,
    legendVisible,
    setLegendVisible,
    toggleIndicator,
    removeIndicator,
  } = useChartStore();
  const [expanded, setExpanded] = React.useState(false);

  const totalCount = activeIndicators.length + customScripts.length;

  return (
    <div
      className="absolute top-2 start-2 flex flex-col gap-1 z-20 max-w-xs"
      aria-label="Indicators legend"
    >
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted">
        <button
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-1 hover:text-text"
        >
          <span className="font-semibold">مؤشرات نشطة</span>
          <span className="font-medium text-accent">{totalCount}</span>
        </button>
        <button
          onClick={() => setLegendVisible(!legendVisible)}
          className="ms-1 w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
          title="إظهار/إخفاء القيم / Toggle legend"
          aria-label="Toggle legend"
        >
          {legendVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
        </button>
      </div>
      {expanded && activeIndicators.length > 0 && (
        <div className="flex flex-wrap gap-1 p-1.5 rounded-lg border border-border bg-surface/95 backdrop-blur">
          {activeIndicators.map((inst) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            return (
              <div
                key={inst.id}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-surface-2 border border-border text-[11px]"
              >
                <button
                  onClick={() => toggleIndicator(inst.id)}
                  className="text-muted hover:text-text"
                  aria-label="Toggle indicator visibility"
                >
                  {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <span className="text-text">{def?.abbr ?? inst.defId}</span>
                <button
                  onClick={() => removeIndicator(inst.id)}
                  className="text-muted hover:text-down"
                  aria-label="Remove indicator"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}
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
      setExpanded(false);
    }
  };

  return (
    <div className="absolute top-2 end-2 flex items-center gap-1 z-20">
      <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted">
        <span>مقارنة</span>
        {symbols.map((s) => (
          <span
            key={s}
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface text-xs text-muted"
          >
            <span className="text-[10px] font-medium text-text">{s}</span>
            <button
              onClick={() => onRemove(s)}
              className="ms-1 w-4 h-4 rounded flex items-center justify-center text-muted hover:bg-red-500 hover:text-white"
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
              autoFocus
              className="border border-border rounded bg-surface px-1.5 py-0.5 text-[10px] outline-none text-text w-20"
              placeholder="ETHUSDT"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") setExpanded(false);
              }}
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
  const { theme, setTheme, replayMode, setReplayMode, chartActionsRef } = useChartStore();
  const [open, setOpen] = React.useState(false);

  return (
    <div className="absolute bottom-2 start-2 z-20">
      {open && (
        <div className="mb-2 w-48 rounded-lg border border-border bg-surface/95 backdrop-blur p-2 shadow-xl space-y-1 text-xs">
          <button
            onClick={() => {
              setTheme(theme === "dark" ? "light" : "dark");
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{theme === "dark" ? "الوضع النهاري / Light" : "الوضع الليلي / Dark"}</span>
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => {
              setReplayMode(!replayMode);
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{replayMode ? "إيقاف الإعادة / Exit Replay" : "وضع الإعادة / Replay"}</span>
            <Play className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              chartActionsRef.current?.resetView();
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>إعادة ضبط العرض / Reset</span>
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <button
        onClick={() => setOpen((p) => !p)}
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        title="الإعدادات / Settings"
        aria-label="Chart settings"
      >
        <Settings className="w-4 h-4" />
      </button>
    </div>
  );
};
