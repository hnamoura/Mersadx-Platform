"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import type { DrawingTool } from "@/lib/store";
import {
  PanelLeft,
  Minus,
  Plus,
  X,
  Trash2,
  Undo,
  Redo,
  PenTool,
  BarChart2,
  Layout,
  Target,
  Magnet,
  Smartphone,
  RotateCcw,
} from "lucide-react";

type DrawingToolEntry = {
  tool: DrawingTool;
  label: string;
  icon: React.ElementType;
};

const DRAWING_TOOLS: DrawingToolEntry[] = [
  { tool: "crosshair", label: "المسح العرضي", icon: PanelLeft },
  { tool: "trendline", label: "خط اتجاه", icon: Minus },
  { tool: "horizontal-ray", label: "شعاع أفقي", icon: Plus },
  { tool: "vertical-ray", label: "شعاع عمودي", icon: X },
  { tool: "parallel-channel", label: "قناة متوازية", icon: Layout },
  { tool: "fib-retracement", label: "فيبوناتشي", icon: BarChart2 },
  { tool: "elliott-wave", label: "موجات إليوت", icon: RotateCcw },
  { tool: "brush", label: "فرشاة", icon: PenTool },
  { tool: "text", label: "نص / تعليق", icon: X },
  { tool: "price-range", label: "نطاق سعري", icon: Target },
  { tool: "long-short", label: "لونغ/شورت", icon: Smartphone },
  { tool: "magnet", label: "مغناطيس", icon: Magnet },
];

export const DrawingRail: React.FC = () => {
  const { selectedTool, setSelectedTool, drawings } = useChartStore();
  const count = drawings.length;

  const isActive = (tool: string) => selectedTool === tool;

  return (
    <aside className="w-14 border-r border-border shrink-0 flex flex-col items-center gap-1 p-1.5 no-select" aria-label="Drawing tools">
      <div className="flex flex-col items-center gap-2 w-full">
        {DRAWING_TOOLS.map((entry) => (
          <button
            key={entry.tool}
            className={`w-9 h-9 rounded border border-border flex items-center justify-center transition-colors ${isActive(entry.tool) ? "bg-accent text-white border-accent" : "bg-surface-2 text-muted hover:text-text hover:border-border"}`}
            onClick={() => setSelectedTool(isActive(entry.tool) ? null : entry.tool)}
            title={entry.label}
            aria-label={entry.label}
          >
            <entry.icon className="w-4 h-4" />
          </button>
        ))}
      </div>

      <div className="mt-auto flex flex-col items-center gap-1 w-full pt-2 border-t border-border">
        <button
          className="w-9 h-9 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
          title="تراجع / Undo"
          aria-label="Undo"
          onClick={() => {}}
        >
          <Undo className="w-4 h-4" />
        </button>
        <button
          className="w-9 h-9 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
          title="إعادة / Redo"
          aria-label="Redo"
          onClick={() => {}}
        >
          <Redo className="w-4 h-4" />
        </button>
        <button
          className="w-9 h-9 rounded border border-border bg-surface-2 text-muted hover:text-down flex items-center justify-center"
          title="حذف الكل / Clear all"
          aria-label="Clear all drawings"
          onClick={() => {}}
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <div className="w-7 h-7 rounded border border-border bg-surface-2 flex items-center justify-center text-xs text-muted">
          {count}
        </div>
      </div>
    </aside>
  );
};
