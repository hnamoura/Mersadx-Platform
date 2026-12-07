"use client";

import * as React from "react";
import { useChartStore, type DrawingTool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  Crosshair,
  TrendingUp,
  Minus,
  SeparatorVertical,
  Columns2,
  SlidersHorizontal,
  Activity,
  Brush,
  Type,
  Ruler,
  ArrowUpDown,
  Magnet,
  Eye,
  EyeOff,
  Trash2,
  Undo,
  Redo,
  Square,
  ArrowRight,
  MoveVertical,
  Repeat,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";

type DrawingToolEntry = {
  tool: DrawingTool;
  ar: string;
  en: string;
  icon: React.ElementType;
};

const DRAWING_TOOLS: DrawingToolEntry[] = [
  { tool: "crosshair", ar: "المؤشر المتقاطع", en: "Crosshair", icon: Crosshair },
  { tool: "trendline", ar: "خط اتجاه", en: "Trendline", icon: TrendingUp },
  { tool: "horizontal-line", ar: "خط أفقي", en: "Horizontal Line", icon: Minus },
  { tool: "vertical-line", ar: "خط عمودي", en: "Vertical Line", icon: MoveVertical },
  { tool: "horizontal-ray", ar: "شعاع أفقي", en: "Horizontal Ray", icon: ArrowRight },
  { tool: "vertical-ray", ar: "شعاع عمودي", en: "Vertical Ray", icon: SeparatorVertical },
  { tool: "parallel-channel", ar: "قناة متوازية", en: "Parallel Channel", icon: Columns2 },
  { tool: "rectangle", ar: "مستطيل", en: "Rectangle", icon: Square },
  { tool: "fib-retracement", ar: "فيبوناتشي", en: "Fibonacci", icon: SlidersHorizontal },
  { tool: "elliott-wave", ar: "موجات إليوت", en: "Elliott Wave", icon: Activity },
  { tool: "brush", ar: "فرشاة", en: "Brush", icon: Brush },
  { tool: "text", ar: "نص", en: "Text", icon: Type },
  { tool: "price-range", ar: "نطاق سعري", en: "Price Range", icon: Ruler },
  { tool: "long-short", ar: "صفقة شراء/بيع", en: "Long/Short", icon: ArrowUpDown },
  { tool: "magnet", ar: "مغناطيس", en: "Magnet", icon: Magnet },
];

export const DrawingRail: React.FC = () => {
  const {
    selectedTool,
    setSelectedTool,
    drawings,
    drawingsVisible,
    setDrawingsVisible,
    magnetEnabled,
    undo,
    redo,
    canUndo,
    canRedo,
    clearDrawings,
    stayInDrawingMode,
    setStayInDrawingMode,
    drawingRailCollapsed,
    setDrawingRailCollapsed,
  } = useChartStore();
  const { tx } = useLocale();
  const count = drawings.length;

  const isActive = (tool: DrawingTool) =>
    tool === "magnet" ? magnetEnabled : selectedTool === tool;

  if (drawingRailCollapsed) {
    return (
      <button
        type="button"
        onClick={() => setDrawingRailCollapsed(false)}
        className="absolute start-1.5 top-1/2 -translate-y-1/2 z-30 w-7 h-12 rounded-md border border-border bg-surface/95 backdrop-blur flex items-center justify-center text-muted hover:text-text shadow-md transition-colors"
        title={tx("إظهار أدوات الرسم", "Show drawing tools")}
        aria-label={tx("إظهار أدوات الرسم", "Show drawing tools")}
      >
        <PanelLeftOpen className="w-4 h-4 rtl:rotate-180" />
      </button>
    );
  }

  return (
    <aside
      className="w-11 md:w-12 border-e border-border bg-surface shrink-0 flex flex-col items-center gap-1 p-1.5 overflow-y-auto no-select"
      aria-label="Drawing tools"
    >
      <div className="flex flex-col items-center gap-1.5 w-full">
        {DRAWING_TOOLS.map((entry) => {
          const label = tx(entry.ar, entry.en);
          const active = isActive(entry.tool);
          return (
            <button
              key={entry.tool}
              className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors ${
                active
                  ? "bg-accent text-white border-accent shadow-sm"
                  : "border-border bg-surface-2 text-muted hover:text-text hover:border-accent/50"
              }`}
              onClick={() => setSelectedTool(selectedTool === entry.tool ? null : entry.tool)}
              title={label}
              aria-label={label}
            >
              <entry.icon className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      <div className="mt-auto flex flex-col items-center gap-1 w-full pt-2 border-t border-border">
        <button
          type="button"
          className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors ${
            stayInDrawingMode
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-surface-2 text-muted hover:text-text"
          }`}
          title={tx("البقاء في وضع الرسم", "Stay in drawing mode")}
          aria-label={tx("البقاء في وضع الرسم", "Stay in drawing mode")}
          onClick={() => setStayInDrawingMode(!stayInDrawingMode)}
        >
          <Repeat className="w-4 h-4" />
        </button>
        <button
          type="button"
          className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors ${
            !drawingsVisible
              ? "border-accent/60 bg-accent/15 text-accent"
              : "border-border bg-surface-2 text-muted hover:text-text"
          }`}
          title={drawingsVisible ? tx("إخفاء الرسومات", "Hide drawings") : tx("إظهار الرسومات", "Show drawings")}
          aria-label={tx("تبديل ظهور الرسومات", "Toggle drawings visibility")}
          onClick={() => setDrawingsVisible(!drawingsVisible)}
        >
          {drawingsVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button
          className="w-8 h-8 rounded-md border border-border bg-surface-2 text-muted hover:text-text disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
          title={tx("تراجع", "Undo")}
          aria-label={tx("تراجع", "Undo")}
          disabled={!canUndo}
          onClick={undo}
        >
          <Undo className="w-4 h-4" />
        </button>
        <button
          className="w-8 h-8 rounded-md border border-border bg-surface-2 text-muted hover:text-text disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
          title={tx("إعادة", "Redo")}
          aria-label={tx("إعادة", "Redo")}
          disabled={!canRedo}
          onClick={redo}
        >
          <Redo className="w-4 h-4" />
        </button>
        <button
          className="w-8 h-8 rounded-md border border-border bg-surface-2 text-muted hover:text-down disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
          title={tx("حذف الكل", "Clear all drawings")}
          aria-label={tx("حذف كل الرسومات", "Clear all drawings")}
          disabled={count === 0}
          onClick={clearDrawings}
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <div
          className="w-7 h-6 rounded border border-border bg-surface-2 flex items-center justify-center text-[11px] text-muted font-mono"
          title={tx("عدد الرسومات", "Drawings count")}
        >
          {count}
        </div>
        <button
          type="button"
          onClick={() => setDrawingRailCollapsed(true)}
          className="w-8 h-7 rounded-md border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center transition-colors"
          title={tx("طي شريط الرسم", "Collapse drawing bar")}
          aria-label={tx("طي شريط الرسم", "Collapse drawing bar")}
        >
          <PanelLeftClose className="w-3.5 h-3.5 rtl:rotate-180" />
        </button>
      </div>
    </aside>
  );
};
