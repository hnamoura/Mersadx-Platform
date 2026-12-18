"use client";

import * as React from "react";
import { useChartStore, type DrawingTool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { DRAWING_CATEGORIES } from "@/lib/drawing-catalog";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import {
  Crosshair,
  Eraser,
  Magnet,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Repeat,
  Star,
} from "lucide-react";

const QUICK_MOBILE_TOOLS: Array<{ tool: DrawingTool; ar: string; en: string }> = [
  { tool: "trendline", ar: "خط اتجاه", en: "Trendline" },
  { tool: "horizontal-line", ar: "خط أفقي", en: "H-Line" },
  { tool: "vertical-line", ar: "خط عمودي", en: "V-Line" },
  { tool: "fib-retracement", ar: "فيبوناتشي", en: "Fib Retrace" },
  { tool: "rectangle", ar: "مستطيل", en: "Rectangle" },
  { tool: "long-short", ar: "صفقة شراء/بيع", en: "Long / Short" },
  { tool: "brush", ar: "فرشاة", en: "Brush" },
  { tool: "text", ar: "نص", en: "Text" },
];

export const MobileDrawToolsSheet: React.FC = () => {
  const {
    mobileDrawSheetOpen,
    setMobileDrawSheetOpen,
    selectedTool,
    setSelectedTool,
    magnetMode,
    cycleMagnetMode,
    stayInDrawingMode,
    setStayInDrawingMode,
    drawingsVisible,
    setDrawingsVisible,
    allDrawingsLocked,
    toggleLockAllDrawings,
    clearDrawings,
    drawings,
    favoriteDrawingTools,
    toggleFavoriteDrawingTool,
    mobileSimpleMode,
  } = useChartStore();
  const { dir, tx } = useLocale();
  const [activeCatId, setActiveCatId] = React.useState<string>("quick");

  const visibleCategories = React.useMemo(
    () =>
      mobileSimpleMode
        ? DRAWING_CATEGORIES.filter((c) => c.id === "lines" || c.id === "shapes" || c.id === "forecast")
        : DRAWING_CATEGORIES,
    [mobileSimpleMode]
  );

  const pickTool = (tool: DrawingTool | null) => {
    setSelectedTool(tool);
    setMobileDrawSheetOpen(false);
  };

  return (
    <MobileBottomSheet
      open={mobileDrawSheetOpen}
      onClose={() => setMobileDrawSheetOpen(false)}
      title={tx("أدوات الرسم", "Drawing Tools")}
      testId="mobile-draw-tools-sheet"
      dir={dir}
      headerRight={
        <span className="text-xs font-mono text-muted">
          {drawings.length} {tx("رسم", "items")}
        </span>
      }
    >
      <div className="p-3 space-y-3 text-xs">
        {/* Quick utility row (44px+ touch targets) */}
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => pickTool(selectedTool === "crosshair" ? null : "crosshair")}
            className={`min-h-11 rounded-lg border flex flex-col items-center justify-center gap-0.5 px-1 ${
              selectedTool === "crosshair"
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface-2 text-text"
            }`}
          >
            <Crosshair className="w-4 h-4" />
            <span className="text-[11px]">{tx("مؤشر", "Cross")}</span>
          </button>
          <button
            type="button"
            onClick={() => pickTool(selectedTool === "eraser" ? null : "eraser")}
            className={`min-h-11 rounded-lg border flex flex-col items-center justify-center gap-0.5 px-1 ${
              selectedTool === "eraser"
                ? "border-down bg-down/20 text-down"
                : "border-border bg-surface-2 text-text"
            }`}
          >
            <Eraser className="w-4 h-4" />
            <span className="text-[11px]">{tx("ممحاة", "Eraser")}</span>
          </button>
          <button
            type="button"
            onClick={cycleMagnetMode}
            className={`min-h-11 rounded-lg border flex flex-col items-center justify-center gap-0.5 px-1 ${
              magnetMode === "strong"
                ? "border-accent bg-accent text-white"
                : magnetMode === "weak"
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-surface-2 text-muted"
            }`}
          >
            <Magnet className="w-4 h-4" />
            <span className="text-[11px]">
              {magnetMode === "strong" ? "Strong" : magnetMode === "weak" ? "Weak" : tx("مغناطيس", "Magnet")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setStayInDrawingMode(!stayInDrawingMode)}
            className={`min-h-11 rounded-lg border flex flex-col items-center justify-center gap-0.5 px-1 ${
              stayInDrawingMode
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted"
            }`}
          >
            <Repeat className="w-4 h-4" />
            <span className="text-[11px]">{tx("مستمر", "Stay")}</span>
          </button>
        </div>

        {/* Category filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setActiveCatId("quick")}
            className={`min-h-10 px-3 rounded-full border text-xs font-medium shrink-0 ${
              activeCatId === "quick"
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted"
            }`}
          >
            {tx("الأكثر استخداماً", "Quick")}
          </button>
          {visibleCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCatId(cat.id)}
              className={`min-h-10 px-3 rounded-full border text-xs font-medium shrink-0 ${
                activeCatId === cat.id
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-surface-2 text-muted"
              }`}
            >
              {tx(cat.ar, cat.en)}
            </button>
          ))}
        </div>

        {/* Tool buttons grid */}
        {activeCatId === "quick" ? (
          <div className="grid grid-cols-2 gap-2">
            {QUICK_MOBILE_TOOLS.map((t) => {
              const active = selectedTool === t.tool;
              return (
                <button
                  key={t.tool}
                  type="button"
                  onClick={() => pickTool(t.tool)}
                  className={`min-h-11 px-3 py-2 rounded-xl border text-start flex items-center justify-between transition-colors ${
                    active
                      ? "border-accent bg-accent/15 text-accent font-semibold"
                      : "border-border bg-surface-2 text-text"
                  }`}
                >
                  <span>{tx(t.ar, t.en)}</span>
                  {favoriteDrawingTools.includes(t.tool) && (
                    <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(visibleCategories.find((c) => c.id === activeCatId)?.tools ?? []).map((item) => {
              const active = selectedTool === item.tool;
              const isFav = favoriteDrawingTools.includes(item.tool);
              return (
                <div
                  key={item.tool}
                  className={`min-h-11 rounded-xl border flex items-center justify-between px-2.5 ${
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface-2 text-text"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => pickTool(item.tool)}
                    className="flex-1 min-h-11 text-start font-medium truncate"
                  >
                    {tx(item.ar, item.en)}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavoriteDrawingTool(item.tool)}
                    className={`min-w-8 min-h-8 flex items-center justify-center ${
                      isFav ? "text-amber-400" : "text-muted"
                    }`}
                    aria-label={tx("تفضيل", "Favorite")}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? "fill-amber-400" : ""}`} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Visibility / Lock / Clear */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/70">
          <button
            type="button"
            onClick={() => setDrawingsVisible(!drawingsVisible)}
            className="min-h-11 rounded-xl border border-border bg-surface-2 flex items-center justify-center gap-1.5 text-text"
          >
            {drawingsVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>{drawingsVisible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}</span>
          </button>
          <button
            type="button"
            onClick={toggleLockAllDrawings}
            className={`min-h-11 rounded-xl border flex items-center justify-center gap-1.5 ${
              allDrawingsLocked
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-text"
            }`}
          >
            {allDrawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            <span>{allDrawingsLocked ? tx("مقفل", "Locked") : tx("قفل الكل", "Lock")}</span>
          </button>
          <button
            type="button"
            disabled={drawings.length === 0}
            onClick={() => {
              clearDrawings();
              setMobileDrawSheetOpen(false);
            }}
            className="min-h-11 rounded-xl border border-border bg-surface-2 flex items-center justify-center gap-1.5 text-down disabled:opacity-40"
          >
            <Trash2 className="w-4 h-4" />
            <span>{tx("مسح", "Clear")}</span>
          </button>
        </div>
      </div>
    </MobileBottomSheet>
  );
};
