"use client";

import * as React from "react";
import {
  Activity,
  ArrowUpDown,
  BarChart3,
  Calendar,
  CalendarRange,
  Circle,
  Clock,
  Columns2,
  Compass,
  Copy,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Ghost,
  GitCommitHorizontal,
  GitFork,
  Grid3X3,
  Hexagon,
  Highlighter,
  Image as ImageIcon,
  Info,
  Layers,
  LineChart,
  Lock,
  Magnet,
  MapPin,
  MessageSquare,
  Minus,
  MousePointer2,
  MoveHorizontal,
  MoveRight,
  PenTool,
  Plus,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Spline,
  Square,
  Table2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Triangle,
  Type,
  Unlock,
  Waves,
  AlignJustify,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { useChartStore, type DrawingTool } from "@/lib/store";
import { getDrawingToolMeta } from "@/lib/drawing-catalog";
import {
  getDrawingPricePreview,
  isAiPromotedDrawing,
  isDrawingOnSymbol,
  stripDuplicatePriceSuffix,
} from "@/lib/drawing-helpers";

const TOOL_ICONS: Partial<Record<DrawingTool, React.ElementType>> = {
  crosshair: Crosshair,
  "select-box": MousePointer2,
  magnet: Magnet,
  eraser: Eraser,
  spotlight: Sparkles,
  trendline: TrendingUp,
  "horizontal-line": Minus,
  "horizontal-ray": MoveRight,
  "vertical-line": ArrowUpDown,
  "vertical-ray": ArrowUpDown,
  "cross-line": Plus,
  "extended-line": MoveHorizontal,
  "info-line": Info,
  "parallel-channel": Columns2,
  "price-channel": AlignJustify,
  "regression-channel": LineChart,
  "flat-channel": Square,
  "disjoint-channel": GitCommitHorizontal,
  "fib-retracement": SlidersHorizontal,
  "fib-extension": Layers,
  "fib-time": Clock,
  pitchfork: GitFork,
  "gann-box": Grid3X3,
  "gann-star": Compass,
  "anchored-vwap": Activity,
  "fixed-vp": BarChart3,
  "elliott-wave": Waves,
  "elliott-abc": TrendingDown,
  "elliott-wxy": Activity,
  xabcd: Hexagon,
  abcd: TrendingUp,
  "head-shoulders": Waves,
  rectangle: Square,
  circle: Circle,
  ellipse: Circle,
  triangle: Triangle,
  "rotated-rect": RotateCw,
  polyline: Spline,
  arc: Spline,
  brush: PenTool,
  highlighter: Highlighter,
  "long-short": Ruler,
  "price-range": ArrowUpDown,
  "date-range": Calendar,
  "date-price-range": CalendarRange,
  "bars-pattern": Copy,
  "ghost-feed": Ghost,
  text: Type,
  callout: MessageSquare,
  pin: MapPin,
  emoji: Smile,
  "table-note": Table2,
  "image-overlay": ImageIcon,
};

type DrawingsFilter = "all" | "user" | "ai";

export const DrawingsManagerTab: React.FC = () => {
  const { tx } = useLocale();
  const { add: addToast } = useToast();
  const {
    symbol: activeSymbol,
    drawings,
    drawingsVisible,
    setDrawingsVisible,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawingIds,
    setSelectedDrawingIds,
    toggleSelectDrawing,
    drawingGroups,
    groupSelectedDrawings,
    toggleDrawing,
    updateDrawing,
    removeDrawing,
    removeDrawings,
    undo,
    chartActionsRef,
  } = useChartStore();

  const [filter, setFilter] = React.useState<DrawingsFilter>("all");
  const [groupInputName, setGroupInputName] = React.useState("");

  const symbolDrawings = React.useMemo(
    () => drawings.filter((d) => isDrawingOnSymbol(d, activeSymbol)),
    [drawings, activeSymbol]
  );

  const aiCount = React.useMemo(
    () => symbolDrawings.filter((d) => isAiPromotedDrawing(d)).length,
    [symbolDrawings]
  );
  const userCount = symbolDrawings.length - aiCount;

  const filteredDrawings = React.useMemo(() => {
    if (filter === "ai") return symbolDrawings.filter((d) => isAiPromotedDrawing(d));
    if (filter === "user") return symbolDrawings.filter((d) => !isAiPromotedDrawing(d));
    return symbolDrawings;
  }, [symbolDrawings, filter]);

  const activeSelectedIds = React.useMemo(() => {
    const valid = new Set(symbolDrawings.map((d) => d.id));
    return selectedDrawingIds.filter((id) => valid.has(id));
  }, [selectedDrawingIds, symbolDrawings]);

  const allFilteredSelected =
    filteredDrawings.length > 0 &&
    filteredDrawings.every((d) => activeSelectedIds.includes(d.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const rem = new Set(filteredDrawings.map((d) => d.id));
      setSelectedDrawingIds(activeSelectedIds.filter((id) => !rem.has(id)));
    } else {
      const merged = new Set([...activeSelectedIds, ...filteredDrawings.map((d) => d.id)]);
      setSelectedDrawingIds(Array.from(merged));
    }
  };

  const handleDeleteSelected = () => {
    if (activeSelectedIds.length === 0) return;
    const { deletedIds, skippedLockedCount } = removeDrawings(activeSelectedIds);
    if (deletedIds.length > 0) {
      addToast({
        title: tx(
          `تم حذف ${deletedIds.length} رسومات`,
          `Deleted ${deletedIds.length} drawing${deletedIds.length === 1 ? "" : "s"}`
        ),
        description:
          skippedLockedCount > 0
            ? tx(
                `تم تخطي ${skippedLockedCount} رسومات مقفلة`,
                `Skipped ${skippedLockedCount} locked`
              )
            : undefined,
        type: "info",
        duration: 5000,
        action: { label: tx("تراجع", "Undo"), onClick: () => undo() },
      });
    } else if (skippedLockedCount > 0) {
      addToast({
        title: tx("الرسومات المحددة مقفلة", "Selected drawings are locked"),
        description: tx(
          "قم بإلغاء القفل أولاً قبل الحذف.",
          "Unlock them first before deleting."
        ),
        type: "warning",
        duration: 3000,
      });
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2">
      {/* Quick Filter Tabs + Global Visibility Toggle */}
      <div className="flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-0.5 rounded-lg bg-surface-2/80 border border-border/70 p-0.5 text-[11px] flex-1 min-w-0">
          {(
            [
              ["all", tx(`الكل (${symbolDrawings.length})`, `All (${symbolDrawings.length})`)],
              ["user", tx(`يدوي (${userCount})`, `User (${userCount})`)],
              ["ai", tx(`ذكاء (${aiCount})`, `AI (${aiCount})`)],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`flex-1 px-1.5 py-1 rounded-md font-medium truncate transition-colors ${
                filter === id
                  ? "bg-accent text-white shadow-xs"
                  : "text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setDrawingsVisible(!drawingsVisible)}
          className={`w-7 h-7 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
            drawingsVisible
              ? "border-border bg-surface-2 text-muted hover:text-text"
              : "border-accent/60 bg-accent/15 text-accent"
          }`}
          title={
            drawingsVisible
              ? tx("إخفاء جميع الرسومات", "Hide all drawings")
              : tx("إظهار جميع الرسومات", "Show all drawings")
          }
          aria-label={
            drawingsVisible
              ? tx("إخفاء جميع الرسومات", "Hide all drawings")
              : tx("إظهار جميع الرسومات", "Show all drawings")
          }
        >
          {drawingsVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Select All + Prominent Delete Selected Bar */}
      {filteredDrawings.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg glass-surface text-xs shrink-0">
          <label className="flex items-center gap-1.5 cursor-pointer select-none text-text">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAllFiltered}
              className="accent-accent w-3.5 h-3.5"
            />
            <span className="font-medium">{tx("تحديد الكل", "Select All")}</span>
          </label>
          <button
            type="button"
            disabled={activeSelectedIds.length === 0}
            onClick={handleDeleteSelected}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/45 bg-rose-500/15 text-rose-400 font-semibold text-[11px] hover:bg-rose-500/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span className="tabular-nums">
              {tx(
                `حذف المحدد (${activeSelectedIds.length})`,
                `Delete Selected (${activeSelectedIds.length})`
              )}
            </span>
          </button>
        </div>
      )}

      {/* Quick Grouping when 2+ Selected */}
      {activeSelectedIds.length >= 2 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            groupSelectedDrawings(groupInputName || tx("مجموعة", "Group"));
            setGroupInputName("");
          }}
          className="flex items-center gap-1 p-1.5 rounded-lg border border-accent/45 bg-accent/10 shrink-0"
        >
          <input
            type="text"
            value={groupInputName}
            onChange={(e) => setGroupInputName(e.target.value)}
            placeholder={tx("اسم المجموعة…", "Group name…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
          />
          <button
            type="submit"
            className="px-2 py-1 rounded bg-accent text-white text-xs font-semibold shrink-0"
          >
            {tx("تجميع", "Group")} ({activeSelectedIds.length})
          </button>
        </form>
      )}

      {/* Scrollable Drawing Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pb-2">
        {filteredDrawings.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted px-2">
            {filter === "ai"
              ? tx("لا توجد رسومات محفوظة من الذكاء على هذا الرمز", "No AI-saved drawings on this symbol")
              : filter === "user"
                ? tx("لا توجد رسومات يدوية على هذا الرمز", "No user drawings on this symbol")
                : tx("لا توجد رسومات على هذا الرمز", "No drawings on this symbol")}
          </div>
        ) : (
          filteredDrawings.map((d) => {
            const meta = getDrawingToolMeta(d.tool);
            const Icon = TOOL_ICONS[d.tool] ?? TrendingUp;
            const isAi = isAiPromotedDrawing(d);
            const isSelected = selectedDrawingId === d.id;
            const isChecked = activeSelectedIds.includes(d.id);
            const cleanLabel = d.label ? stripDuplicatePriceSuffix(d.label) : "";
            const titleText = cleanLabel || tx(meta.ar, meta.en);
            const pricePreview = getDrawingPricePreview(d);
            const grp = d.groupId ? drawingGroups.find((g) => g.id === d.groupId) : null;

            return (
              <div
                key={d.id}
                onClick={(e) => {
                  if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    toggleSelectDrawing(d.id);
                  } else {
                    setSelectedDrawingId(d.id);
                  }
                  const firstPt = d.points?.[0];
                  if (
                    firstPt &&
                    typeof firstPt === "object" &&
                    Number.isFinite(firstPt.timestamp)
                  ) {
                    chartActionsRef.current?.scrollToTimestamp?.(firstPt.timestamp);
                  }
                }}
                className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                  isSelected || isChecked
                    ? "border-accent/65 bg-accent/12"
                    : "border-border/50 bg-surface-2/60 hover:border-border"
                } ${!d.visible ? "opacity-60" : ""}`}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleSelectDrawing(d.id)}
                    aria-label={tx(`تحديد ${titleText}`, `Select ${titleText}`)}
                    className="accent-accent w-3.5 h-3.5 shrink-0"
                  />
                  <span
                    className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${d.color || "#7c3aed"}26`, color: d.color || "#7c3aed" }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="font-medium text-text truncate">{titleText}</span>
                      {isAi && (
                        <span className="px-1 py-0.2 rounded bg-accent/20 text-accent text-[9px] font-bold shrink-0">
                          AI
                        </span>
                      )}
                      {d.locked && (
                        <Lock
                          className="w-2.5 h-2.5 text-amber-400 shrink-0"
                          aria-label={tx("مقفل", "Locked")}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-muted truncate">
                      <span>{pricePreview}</span>
                      {grp && <span className="truncate opacity-75">· {grp.name}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleDrawing(d.id);
                    }}
                    className="p-1 rounded text-muted hover:text-text hover:bg-white/[0.06]"
                    title={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                    aria-label={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                  >
                    {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateDrawing(d.id, { locked: !d.locked });
                    }}
                    className={`p-1 rounded hover:bg-white/[0.06] ${
                      d.locked ? "text-amber-400" : "text-muted hover:text-text"
                    }`}
                    title={d.locked ? tx("إلغاء القفل", "Unlock") : tx("قفل", "Lock")}
                    aria-label={d.locked ? tx("إلغاء القفل", "Unlock") : tx("قفل", "Lock")}
                  >
                    {d.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(d.locked)}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeDrawing(d.id);
                    }}
                    className="p-1 rounded text-muted hover:text-down hover:bg-white/[0.06] disabled:opacity-30 disabled:cursor-not-allowed"
                    title={d.locked ? tx("افتح القفل للحذف", "Unlock to delete") : tx("حذف", "Delete")}
                    aria-label={tx("حذف", "Delete")}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
