"use client";

import * as React from "react";
import { useChartStore, type DrawingTool } from "@/lib/store";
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
} from "lucide-react";

type DrawingToolEntry = {
  tool: DrawingTool;
  label: string;
  icon: React.ElementType;
};

const DRAWING_TOOLS: DrawingToolEntry[] = [
  { tool: "crosshair", label: "المؤشر المتقاطع / Crosshair", icon: Crosshair },
  { tool: "trendline", label: "خط اتجاه / Trendline", icon: TrendingUp },
  { tool: "horizontal-ray", label: "شعاع أفقي / Horizontal Ray", icon: Minus },
  { tool: "vertical-ray", label: "شعاع عمودي / Vertical Ray", icon: SeparatorVertical },
  { tool: "parallel-channel", label: "قناة متوازية / Parallel Channel", icon: Columns2 },
  { tool: "fib-retracement", label: "فيبوناتشي / Fibonacci", icon: SlidersHorizontal },
  { tool: "elliott-wave", label: "موجات إليوت / Elliott Wave", icon: Activity },
  { tool: "brush", label: "فرشاة / Brush", icon: Brush },
  { tool: "text", label: "نص / Text", icon: Type },
  { tool: "price-range", label: "نطاق سعري / Price Range", icon: Ruler },
  { tool: "long-short", label: "صفقة شراء/بيع / Long-Short", icon: ArrowUpDown },
  { tool: "magnet", label: "مغناطيس / Magnet", icon: Magnet },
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
  } = useChartStore();
  const count = drawings.length;

  const isActive = (tool: DrawingTool) =>
    tool === "magnet" ? magnetEnabled : selectedTool === tool;

  return (
    <aside
      className="w-12 border-e border-border bg-surface shrink-0 flex flex-col items-center gap-1 p-1.5 overflow-y-auto no-select"
      aria-label="Drawing tools"
    >
      <div className="flex flex-col items-center gap-1.5 w-full">
        {DRAWING_TOOLS.map((entry) => (
          <button
            key={entry.tool}
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              isActive(entry.tool)
                ? "bg-accent text-white border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            onClick={() => setSelectedTool(selectedTool === entry.tool ? null : entry.tool)}
            title={entry.label}
            aria-label={entry.label}
          >
            <entry.icon className="w-4 h-4" />
          </button>
        ))}
      </div>

      <div className="mt-auto flex flex-col items-center gap-1 w-full pt-2 border-t border-border">
        <button
          className="w-8 h-8 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
          title={drawingsVisible ? "إخفاء الرسومات / Hide drawings" : "إظهار الرسومات / Show drawings"}
          aria-label="Toggle drawings visibility"
          onClick={() => setDrawingsVisible(!drawingsVisible)}
        >
          {drawingsVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button
          className="w-8 h-8 rounded border border-border bg-surface-2 text-muted hover:text-text disabled:opacity-40 flex items-center justify-center"
          title="تراجع / Undo"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={undo}
        >
          <Undo className="w-4 h-4" />
        </button>
        <button
          className="w-8 h-8 rounded border border-border bg-surface-2 text-muted hover:text-text disabled:opacity-40 flex items-center justify-center"
          title="إعادة / Redo"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={redo}
        >
          <Redo className="w-4 h-4" />
        </button>
        <button
          className="w-8 h-8 rounded border border-border bg-surface-2 text-muted hover:text-down disabled:opacity-40 flex items-center justify-center"
          title="حذف الكل / Clear all"
          aria-label="Clear all drawings"
          disabled={count === 0}
          onClick={clearDrawings}
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <div
          className="w-7 h-6 rounded border border-border bg-surface-2 flex items-center justify-center text-[11px] text-muted font-mono"
          title="عدد الرسومات / Drawings count"
        >
          {count}
        </div>
      </div>
    </aside>
  );
};
