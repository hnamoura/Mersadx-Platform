"use client";

import * as React from "react";
import { useChartStore, type DrawingTool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { DRAWING_CATEGORIES } from "@/lib/drawing-catalog";
import { isAiPromotedDrawing, isDrawingOnSymbol } from "@/lib/drawing-helpers";
import {
  Crosshair,
  MousePointer2,
  TrendingUp,
  Columns2,
  SlidersHorizontal,
  Activity,
  Square,
  Ruler,
  Magnet,
  Eye,
  EyeOff,
  Trash2,
  Lock,
  Unlock,
  ChevronRight,
  Eraser,
  Sparkles,
  Wand2,
  PanelLeftOpen,
  PanelLeftClose,
  Repeat,
  Star,
  Tag,
  Minus,
  MoveRight,
  ArrowUpDown,
  MoveHorizontal,
  Plus,
  Info,
  GitCommitHorizontal,
  AlignJustify,
  BarChart3,
  Layers,
  Clock,
  GitFork,
  Grid3X3,
  Compass,
  Waves,
  Circle,
  Triangle,
  PenTool,
  Highlighter,
  Type,
  MessageSquare,
  MapPin,
  Smile,
  Table2,
  Image as ImageIcon,
  Calendar,
  CalendarRange,
  Copy,
  Ghost,
  Spline,
  RotateCw,
  Hexagon,
  TrendingDown,
  LineChart,
} from "lucide-react";

const TOOL_ICONS: Record<DrawingTool, React.ElementType> = {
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

function formatArabicToolCount(count: number, tx: (ar: string, en: string) => string): string {
  const ar =
    count === 1
      ? "أداة واحدة"
      : count === 2
        ? "أداتان"
        : count >= 3 && count <= 10
          ? `${count} أدوات`
          : `${count} أداة`;
  const en = count === 1 ? "1 tool" : `${count} tools`;
  return tx(ar, en);
}

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  lines: TrendingUp,
  channels: Columns2,
  "fib-gann": SlidersHorizontal,
  "elliott-harmonics": Activity,
  shapes: Square,
  forecast: Ruler,
};

export const DrawingRail: React.FC = () => {
  const {
    theme,
    symbol: activeSymbol,
    selectedTool,
    setSelectedTool,
    drawings,
    selectedDrawingIds,
    drawingsVisible,
    setDrawingsVisible,
    allDrawingsLocked,
    toggleLockAllDrawings,
    favoriteDrawingTools,
    toggleFavoriteDrawingTool,
    favoritesBarOpen,
    setFavoritesBarOpen,
    magnetMode,
    cycleMagnetMode,
    removeDrawings,
    deleteAllDrawingsOnSymbol,
    deleteAiPromotedDrawings,
    clearDrawingsAndAI,
    undo,
    aiAnalysis,
    aiZones,
    stayInDrawingMode,
    setStayInDrawingMode,
    showDrawingPriceOnYAxis,
    setShowDrawingPriceOnYAxis,
    drawingRailCollapsed,
    setDrawingRailCollapsed,
    simpleChartMode,
    customScripts,
    activeScriptToolId,
    setActiveScriptToolId,
    addCustomScriptToChart,
  } = useChartStore();
  const { tx } = useLocale();
  const { add: addToast } = useToast();
  const MERSAD_TOOL_PRESETS = React.useMemo(
    () => [
      {
        id: "preset-impulse-fib",
        title: tx("أداة فيبوناتشي بنقطتين", "2-Pt Impulse Fib Tool"),
        source: `tool "Impulse Fib 2-Pt" overlay
input a = point "Swing Start"
input b = point "Swing End"
let col = input color "Color" = sky
if a > 0 and b > 0 then
  new_line(a_bar, a_price, b_bar, b_price, col, 2, "solid", "none")
  let mid = (a_price + b_price) / 2
  let g618 = b_price - (b_price - a_price) * 0.618
  hline(mid, "50% Mid", gold, "dashed", 1, a_bar)
  hline(g618, "61.8%", mint, "dashed", 1, a_bar)
end`,
      },
      {
        id: "preset-zone-box",
        title: tx("صندوق سيولة العرض/الطلب", "Liquidity Box Projection"),
        source: `tool "Liquidity Zone Box" overlay
input a = point "Zone Start"
input b = point "Zone End"
let col = input color "Box Color" = mint
if a > 0 and b > 0 then
  new_box(a_bar, a_price, b_bar + 12, b_price, col, fade(col, 0.16))
  new_label(b_bar, max(a_price, b_price), "Zone", col, "above", white, "small")
end`,
      },
      {
        id: "preset-auto-sr",
        title: tx("حزمة دعوم ومقاومات تلقائية", "Auto S/R Channels (0-Pt)"),
        source: `tool "Auto Pivot S/R" overlay
let hi = highest(high, 30)
let lo = lowest(low, 30)
draw hi name "30-Bar High" color rose width 1 style dashed
draw lo name "30-Bar Low" color mint width 1 style dashed`,
      },
    ],
    [tx]
  );
  const toolScripts = React.useMemo(
    () =>
      customScripts.filter(
        (s) => s.scriptKind === "tool" || (s.inputDefs ?? []).some((d) => d.kind === "point")
      ),
    [customScripts]
  );
  const [openCategoryId, setOpenCategoryId] = React.useState<string | null>(null);
  const [flyoutTop, setFlyoutTop] = React.useState<number>(8);
  const [trashMenuOpen, setTrashMenuOpen] = React.useState(false);
  const [includeLockedDelete, setIncludeLockedDelete] = React.useState(false);
  const [activeToolPerCat, setActiveToolPerCat] = React.useState<Record<string, DrawingTool>>({
    lines: "trendline",
    channels: "parallel-channel",
    "fib-gann": "fib-retracement",
    "elliott-harmonics": "elliott-wave",
    shapes: "rectangle",
    forecast: "long-short",
  });
  const railRef = React.useRef<HTMLDivElement>(null);
  const computeFlyoutTop = (btn: HTMLElement) => {
    const parentRect = railRef.current?.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const raw = parentRect ? btnRect.top - parentRect.top : 8;
    const maxTop = parentRect ? Math.max(8, parentRect.height - 350) : 240;
    return Math.max(8, Math.min(maxTop, raw));
  };
  const symbolDrawings = React.useMemo(
    () => drawings.filter((d) => isDrawingOnSymbol(d, activeSymbol)),
    [drawings, activeSymbol]
  );
  const count = symbolDrawings.length;
  const lockedCount = React.useMemo(
    () => symbolDrawings.filter((d) => Boolean(d.locked)).length,
    [symbolDrawings]
  );
  const aiPromotedCount = React.useMemo(
    () => symbolDrawings.filter((d) => isAiPromotedDrawing(d)).length,
    [symbolDrawings]
  );
  const selectedOnSymbolCount = React.useMemo(() => {
    const ids = new Set(symbolDrawings.map((d) => d.id));
    return selectedDrawingIds.filter((id) => ids.has(id)).length;
  }, [symbolDrawings, selectedDrawingIds]);
  const hasAnyAiState = Boolean(aiAnalysis || aiZones.length > 0 || aiPromotedCount > 0);

  const notifyBulkDelete = (
    deletedIds: string[],
    skippedLockedCount: number,
    labelAr: string,
    labelEn: string
  ) => {
    if (deletedIds.length > 0) {
      addToast({
        title: tx(`${labelAr} (${deletedIds.length})`, `${labelEn} (${deletedIds.length})`),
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
        title: tx("جميع الرسومات المقصودة مقفلة", "Target drawings are locked"),
        description: tx("فعّل خيار تضمين المقفلة أو افتح قفلها.", "Enable include locked or unlock them first."),
        type: "warning",
        duration: 3200,
      });
    }
  };

  React.useEffect(() => {
    if (!openCategoryId && !trashMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenCategoryId(null);
        setTrashMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenCategoryId(null);
        setTrashMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openCategoryId, trashMenuOpen]);

  if (drawingRailCollapsed) {
    return (
      <button
        type="button"
        onClick={() => setDrawingRailCollapsed(false)}
        className="hidden md:flex absolute start-1.5 top-1/2 -translate-y-1/2 z-30 w-7 h-12 rounded-md glass-floating items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("إظهار أدوات الرسم", "Show drawing tools")}
        aria-label={tx("إظهار أدوات الرسم", "Show drawing tools")}
      >
        <PanelLeftOpen className="w-4 h-4 rtl:rotate-180" />
      </button>
    );
  }

  const openCat = DRAWING_CATEGORIES.find((c) => c.id === openCategoryId) ?? null;

  return (
    <div ref={railRef} className="hidden md:flex relative shrink-0 z-40">
    <aside
      className="relative w-11 md:w-12 border-e border-border glass-panel shrink-0 flex flex-col items-center justify-between py-1.5 px-1 no-select overflow-x-hidden"
      aria-label="Drawing tools"
    >
      {/* Top Scrollable Tool Categories */}
      <div className="flex flex-col items-center gap-1 w-full overflow-y-auto overflow-x-hidden no-scrollbar">
        <button
          type="button"
          data-testid="drawing-rail-tool-crosshair"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            selectedTool === "crosshair"
              ? "glass-chip-active"
              : "border border-transparent bg-transparent text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          onClick={() => setSelectedTool(selectedTool === "crosshair" ? null : "crosshair")}
          title={tx("المؤشر المتقاطع", "Crosshair")}
          aria-label={tx("المؤشر المتقاطع", "Crosshair")}
        >
          <Crosshair className="w-4 h-4" />
        </button>

        <button
          type="button"
          data-testid="drawing-rail-tool-select-box"
          className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors ${
            selectedTool === "select-box"
              ? "glass-chip-active"
              : "border border-transparent bg-transparent text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          onClick={() => setSelectedTool(selectedTool === "select-box" ? null : "select-box")}
          title={tx("مربع التحديد (Shift + سحب)", "Select Box (Shift + Drag)")}
          aria-label={tx("مربع التحديد", "Select Box")}
        >
          <MousePointer2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-6 h-px bg-border/80 my-0.5 shrink-0" aria-hidden="true" />

        <div className="flex flex-col items-center gap-1 w-full">
          <button
            type="button"
            data-testid="drawing-rail-tool-eraser"
            className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors ${
              selectedTool === "eraser"
                ? "glass-badge-bear"
                : "border border-transparent bg-transparent text-muted hover:text-down hover:bg-white/[0.06]"
            }`}
            onClick={() => setSelectedTool(selectedTool === "eraser" ? null : "eraser")}
            title={tx("ممحاة الرسومات (اضغط على الرسم لحذفه)", "Drawing Eraser (click drawing to delete)")}
            aria-label={tx("ممحاة الرسومات", "Drawing Eraser")}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="drawing-rail-tool-spotlight"
            className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors ${
              selectedTool === "spotlight"
                ? "glass-badge-warn"
                : "border border-transparent bg-transparent text-muted hover:text-amber-400 hover:bg-white/[0.06]"
            }`}
            onClick={() => setSelectedTool(selectedTool === "spotlight" ? null : "spotlight")}
            title={tx("مؤشر التركيز للعرض التقديمي", "Presentation Spotlight")}
            aria-label={tx("مؤشر التركيز", "Spotlight")}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-6 h-px bg-border/80 my-0.5 shrink-0" aria-hidden="true" />

        {(simpleChartMode
          ? DRAWING_CATEGORIES.filter((c) => c.id === "lines" || c.id === "shapes" || c.id === "forecast")
          : DRAWING_CATEGORIES
        ).map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id] ?? TrendingUp;
          const catActiveTool = activeToolPerCat[cat.id] ?? cat.tools[0].tool;
          const isCatSelected = cat.tools.some((t) => t.tool === selectedTool);
          const isMenuOpen = openCategoryId === cat.id;
          const showDividerAfter = cat.id === "channels" || cat.id === "elliott-harmonics" || cat.id === "shapes";

          return (
            <React.Fragment key={cat.id}>
              <div className="relative flex items-center justify-center w-full">
                <button
                  type="button"
                  data-testid={`drawing-rail-tool-${cat.id}`}
                  className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                    isCatSelected || isMenuOpen
                      ? "glass-chip-active"
                      : "border border-transparent bg-transparent text-muted hover:text-text hover:bg-white/[0.06]"
                  }`}
                  onClick={(e) => {
                    if (isMenuOpen) {
                      setOpenCategoryId(null);
                    } else {
                      setFlyoutTop(computeFlyoutTop(e.currentTarget));
                      setOpenCategoryId(cat.id);
                      setSelectedTool(catActiveTool);
                    }
                  }}
                  title={`${tx(cat.ar, cat.en)} (${cat.tools.length})`}
                  aria-label={tx(cat.ar, cat.en)}
                >
                  <Icon className="w-4 h-4" />
                  <ChevronRight className="w-2.5 h-2.5 absolute bottom-0.5 end-0.5 opacity-60 rtl:rotate-180" />
                </button>
              </div>
              {showDividerAfter && (
                <div className="w-6 h-px bg-border/80 my-0.5 shrink-0" aria-hidden="true" />
              )}
            </React.Fragment>
          );
        })}

        <div className="w-6 h-px bg-border/80 my-0.5 shrink-0" aria-hidden="true" />

        <div className="relative flex items-center justify-center w-full">
          <button
            type="button"
            className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
              activeScriptToolId || openCategoryId === "__script_tools__"
                ? "glass-badge-warn shadow-sm"
                : "border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/15"
            }`}
            onClick={(e) => {
              if (openCategoryId === "__script_tools__") {
                setOpenCategoryId(null);
              } else {
                setFlyoutTop(computeFlyoutTop(e.currentTarget));
                setOpenCategoryId("__script_tools__");
              }
            }}
            title={tx("أدوات مرصاد التفاعلية", "Mersad Tools & Presets")}
            aria-label={tx("أدوات مرصاد", "Mersad Tools")}
          >
            <Wand2 className="w-4 h-4" />
            <ChevronRight className="w-2.5 h-2.5 absolute bottom-0.5 end-0.5 opacity-75 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {/* Bottom Fixed Controls (Never Scroll Away) */}
      <div className="mt-2 flex flex-col items-center gap-1 w-full pt-2 border-t border-border/80 shrink-0 overflow-x-hidden">
        <button
          type="button"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            favoritesBarOpen
              ? "glass-badge-warn"
              : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={tx("شريط الأدوات المفضلة", "Favorites floating bar")}
          aria-label={tx("شريط الأدوات المفضلة", "Favorites floating bar")}
          onClick={() => setFavoritesBarOpen(!favoritesBarOpen)}
        >
          <Star className={`w-4 h-4 ${favoritesBarOpen ? "fill-amber-400" : ""}`} />
        </button>

        <button
          type="button"
          className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            magnetMode === "strong"
              ? "glass-chip-active"
              : magnetMode === "weak"
                ? "glass-badge-accent"
                : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={
            magnetMode === "strong"
              ? tx("مغناطيس قوي (التقاط دائم OHLC)", "Strong Magnet (Always OHLC)")
              : magnetMode === "weak"
                ? tx("مغناطيس خفيف (قرب الشموع)", "Weak Magnet (Proximity)")
                : tx("مغناطيس متوقف", "Magnet Off")
          }
          aria-label={tx("مغناطيس", "Magnet")}
          onClick={cycleMagnetMode}
        >
          <Magnet className="w-4 h-4" />
          {magnetMode !== "off" && (
            <span className="absolute -bottom-0.5 -end-0.5 text-[10px] leading-none font-mono font-bold px-0.5 rounded bg-bg text-accent">
              {magnetMode === "strong" ? "S" : "W"}
            </span>
          )}
        </button>

        <button
          type="button"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            stayInDrawingMode
              ? "glass-chip-active"
              : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={tx("البقاء في وضع الرسم", "Stay in drawing mode")}
          aria-label={tx("البقاء في وضع الرسم", "Stay in drawing mode")}
          onClick={() => setStayInDrawingMode(!stayInDrawingMode)}
        >
          <Repeat className="w-4 h-4" />
        </button>

        <button
          type="button"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            showDrawingPriceOnYAxis
              ? "glass-chip-active"
              : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={tx("إظهار أسعار الرسومات على محور Y", "Show drawing prices on Y-axis")}
          aria-label={tx("إظهار أسعار الرسومات على محور Y", "Show drawing prices on Y-axis")}
          onClick={() => setShowDrawingPriceOnYAxis(!showDrawingPriceOnYAxis)}
        >
          <Tag className="w-4 h-4" />
        </button>

        <button
          type="button"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            allDrawingsLocked
              ? "glass-chip-active"
              : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={allDrawingsLocked ? tx("فك قفل كل الرسومات", "Unlock all drawings") : tx("قفل كل الرسومات", "Lock all drawings")}
          aria-label={tx("قفل كل الرسومات", "Lock all drawings")}
          onClick={toggleLockAllDrawings}
        >
          {allDrawingsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        <button
          type="button"
          data-testid="drawing-rail-visibility-btn"
          className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
            !drawingsVisible
              ? "glass-chip-active"
              : "text-muted hover:text-text hover:bg-white/[0.06]"
          }`}
          title={drawingsVisible ? tx("إخفاء الرسومات", "Hide drawings") : tx("إظهار الرسومات", "Show drawings")}
          aria-label={tx("تبديل ظهور الرسومات", "Toggle drawings visibility")}
          onClick={() => setDrawingsVisible(!drawingsVisible)}
        >
          {drawingsVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>

        <button
          type="button"
          className={`relative w-8 h-7 rounded-md flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
            trashMenuOpen
              ? "bg-rose-500/20 text-rose-400"
              : "text-muted hover:text-down hover:bg-white/[0.06]"
          }`}
          title={tx("خيارات حذف الرسومات", "Delete drawings menu")}
          aria-label={tx("خيارات حذف الرسومات", "Delete drawings menu")}
          aria-expanded={trashMenuOpen}
          disabled={count === 0 && !hasAnyAiState}
          onClick={() => {
            setOpenCategoryId(null);
            setTrashMenuOpen((v) => !v);
          }}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <ChevronRight className="w-2 h-2 absolute bottom-0.5 end-0.5 opacity-60 rtl:rotate-180" />
        </button>

        <button
          type="button"
          onClick={() => setDrawingRailCollapsed(true)}
          className="w-8 h-7 rounded-md text-muted hover:text-text hover:bg-white/[0.06] flex items-center justify-center transition-colors"
          title={tx("طي شريط الرسم", "Collapse drawing bar")}
          aria-label={tx("طي شريط الرسم", "Collapse drawing bar")}
        >
          <PanelLeftClose className="w-3.5 h-3.5 rtl:rotate-180" />
        </button>
      </div>
    </aside>

      {/* Smart Bulk-Delete Flyout (sibling outside aside so contain:paint never clips it) */}
      {trashMenuOpen && (
        <div
          data-testid="drawing-trash-flyout"
          className="absolute bottom-8 start-full ms-2 z-[85] w-68 rounded-xl glass-floating p-2 text-xs space-y-1"
          role="menu"
          aria-label={tx("خيارات حذف الرسومات", "Delete drawings menu")}
        >
          <div className="flex items-center justify-between px-2 py-1 border-b border-border/70">
            <span className="font-semibold text-text">
              {tx(`تنظيف ${activeSymbol}`, `Clean ${activeSymbol}`)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-muted">{count}</span>
          </div>

          <button
            type="button"
            disabled={selectedOnSymbolCount === 0}
            onClick={() => {
              const res = removeDrawings(selectedDrawingIds, { includeLocked: includeLockedDelete });
              notifyBulkDelete(res.deletedIds, res.skippedLockedCount, "تم حذف المحدد", "Deleted selected");
              setTrashMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/[0.07] text-text disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span>{tx("حذف المحدد", "Delete Selected")}</span>
            <span className="font-mono tabular-nums text-muted">({selectedOnSymbolCount})</span>
          </button>

          <button
            type="button"
            disabled={count === 0}
            onClick={() => {
              const res = deleteAllDrawingsOnSymbol({ includeLocked: includeLockedDelete });
              notifyBulkDelete(res.deletedIds, res.skippedLockedCount, "تم حذف رسومات الرمز", "Deleted symbol drawings");
              setTrashMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/[0.07] text-text disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span>{tx("حذف جميع الرسومات", "Delete All Drawings")}</span>
            <span className="font-mono tabular-nums text-muted">({count})</span>
          </button>

          <button
            type="button"
            disabled={aiPromotedCount === 0}
            onClick={() => {
              const res = deleteAiPromotedDrawings(activeSymbol, { includeLocked: includeLockedDelete });
              notifyBulkDelete(res.deletedIds, res.skippedLockedCount, "تم حذف رسومات الذكاء", "Deleted AI drawings");
              setTrashMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/[0.07] text-accent disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span>{tx("حذف رسومات الذكاء المحفوظة", "Delete AI-Saved Drawings")}</span>
            <span className="font-mono tabular-nums opacity-80">({aiPromotedCount})</span>
          </button>

          <div className="h-px bg-border/60 my-1" />

          <button
            type="button"
            disabled={count === 0 && !hasAnyAiState}
            onClick={() => {
              const res = clearDrawingsAndAI({ includeLocked: includeLockedDelete });
              if (res.deletedIds.length > 0) {
                notifyBulkDelete(res.deletedIds, res.skippedLockedCount, "تم مسح الكل + التحليل", "Cleared all + AI");
              } else {
                addToast({
                  title: tx("تم مسح تحليل الذكاء", "Cleared AI analysis"),
                  type: "info",
                  duration: 2800,
                });
              }
              setTrashMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 font-semibold disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span>{tx("مسح الكل (الرسومات + التحليل)", "Clear All (Drawings + AI)")}</span>
          </button>

          {lockedCount > 0 && (
            <label className="flex items-center gap-1.5 px-2 pt-1.5 border-t border-border/60 text-[11px] text-amber-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeLockedDelete}
                onChange={(e) => setIncludeLockedDelete(e.target.checked)}
                className="accent-amber-400 w-3 h-3"
              />
              <span>
                {tx(
                  `تضمين ${lockedCount} رسومات مقفلة (افتراضياً يتم تخطيها)`,
                  `Include ${lockedCount} locked (skipped by default)`
                )}
              </span>
            </label>
          )}
        </div>
      )}

      {/* Mersad Tools Flyout (sibling outside aside so contain:paint never clips it) */}
      {openCategoryId === "__script_tools__" && (
        <div
          style={{ top: flyoutTop }}
          className="absolute start-full ms-1.5 z-50 w-64 rounded-xl glass-floating p-2 text-xs space-y-1.5"
          role="menu"
          aria-label={tx("أدوات مرصاد", "Mersad Tools")}
        >
          <div className="flex items-center justify-between px-2 py-1 border-b border-border/70">
            <span className="font-semibold text-amber-400">{tx("أدوات مرصاد التفاعلية", "Mersad Tools")}</span>
            <span className="text-xs font-mono tabular-nums text-muted">{toolScripts.length + MERSAD_TOOL_PRESETS.length}</span>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-1">
            {toolScripts.map((scr) => {
              const ptCount = (scr.inputDefs ?? []).filter((d) => d.kind === "point").length;
              const isActive = activeScriptToolId === scr.id;
              return (
                <button
                  key={scr.id}
                  type="button"
                  onClick={() => {
                    if (ptCount === 0) {
                      setActiveScriptToolId(null);
                      setOpenCategoryId(null);
                      addToast({
                        title: scr.title,
                        description: tx("تم تطبيق أداة 0-نقطة تلقائياً بدون نقر يدوي.", "Auto-rendered 0-point tool directly on chart."),
                        type: "info",
                        duration: 2500,
                      });
                      return;
                    }
                    setActiveScriptToolId(isActive ? null : scr.id);
                    setOpenCategoryId(null);
                  }}
                  className={`w-full flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors text-start ${
                    isActive
                      ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/50"
                      : "hover:bg-surface-2 text-text"
                  }`}
                >
                  <span className="font-medium truncate">{scr.title}</span>
                  <span className="text-xs font-mono text-muted shrink-0 ms-2">
                    {ptCount === 0
                      ? tx("تلقائي", "Auto")
                      : isActive
                        ? tx("جاري التحديد…", "Picking…")
                        : `${ptCount} ${tx("نقاط", "pts")}`}
                  </span>
                </button>
              );
            })}
            <div className="px-2 pt-1 text-xs font-semibold uppercase text-muted">
              {tx("قوالب جاهزة", "Quick Presets")}
            </div>
            {MERSAD_TOOL_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  const inputDefs = parseScriptInputDefs("mersadscript", preset.source);
                  const inputs = resolveScriptInputValues(inputDefs, {});
                  const ptCount = inputDefs.filter((d) => d.kind === "point").length;
                  const existing = customScripts.find((s) => s.title === preset.title);
                  if (existing) {
                    if (ptCount > 0) setActiveScriptToolId(existing.id);
                    setOpenCategoryId(null);
                    return;
                  }
                  const newId = addCustomScriptToChart({
                    title: preset.title,
                    overlay: true,
                    scriptKind: "tool",
                    source: preset.source,
                    language: "mersadscript",
                    inputs,
                    inputDefs,
                    result: { series: [], markers: [], alerts: [] },
                  });
                  if (ptCount > 0 && newId) {
                    setActiveScriptToolId(newId);
                  } else {
                    addToast({
                      title: preset.title,
                      description: tx("تم تشغيل الأداة التلقائية على الشارت.", "Auto-tool added directly to chart."),
                      type: "success",
                      duration: 2500,
                    });
                  }
                  setOpenCategoryId(null);
                }}
                className="w-full flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-surface-2 text-text text-start transition-colors"
              >
                <span className="font-medium truncate">{preset.title}</span>
                <span className="text-xs font-mono text-accent shrink-0 ms-2">+ {tx("تفعيل", "Use")}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Category Flyout Drawer (sibling outside aside so contain:paint never clips it) */}
      {openCat && (
        <div
          style={{ top: flyoutTop }}
          className="absolute start-full ms-2 z-[80] w-68 rounded-xl glass-floating p-2 text-xs space-y-1.5 overflow-hidden"
          role="menu"
          aria-label={tx(openCat.ar, openCat.en)}
        >
          <div className="flex items-center justify-between px-2 py-1.5 border-b border-border/70">
            <span className={`font-semibold ${theme === "dark" ? "text-slate-100" : "text-slate-900"}`}>
              {tx(openCat.ar, openCat.en)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-muted">
              {formatArabicToolCount(openCat.tools.length, tx)}
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-0.5 pe-0.5">
            {openCat.tools.map((item) => {
              const active = selectedTool === item.tool;
              const isFav = favoriteDrawingTools.includes(item.tool);
              const ToolIcon = TOOL_ICONS[item.tool] ?? TrendingUp;
              const rowStyle: React.CSSProperties | undefined = active
                ? theme === "dark"
                  ? {
                      backgroundColor: "rgba(139, 92, 246, 0.32)",
                      borderColor: "rgba(167, 139, 250, 0.55)",
                    }
                  : {
                      backgroundColor: "rgba(139, 92, 246, 0.14)",
                      borderColor: "rgba(109, 40, 217, 0.40)",
                    }
                : undefined;
              return (
                <div
                  key={item.tool}
                  style={rowStyle}
                  className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 transition-colors ${
                    active
                      ? theme === "dark"
                        ? "text-white"
                        : "text-violet-950"
                      : theme === "dark"
                        ? "border-transparent text-slate-100 hover:bg-white/[0.07]"
                        : "border-transparent text-slate-900 hover:bg-slate-900/[0.06]"
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`drawing-rail-tool-${item.tool}`}
                    onClick={() => {
                      setActiveToolPerCat((prev) => ({ ...prev, [openCat.id]: item.tool }));
                      setSelectedTool(item.tool);
                      setOpenCategoryId(null);
                    }}
                    className="flex-1 min-w-0 text-start flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <ToolIcon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? theme === "dark"
                              ? "text-violet-200"
                              : "text-violet-700"
                            : theme === "dark"
                              ? "text-slate-300"
                              : "text-slate-600"
                        }`}
                      />
                      <span className="font-medium truncate">{tx(item.ar, item.en)}</span>
                    </span>
                    {item.shortcut && (
                      <kbd
                        dir="ltr"
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                          active
                            ? theme === "dark"
                              ? "border-violet-300/40 bg-violet-500/25 text-violet-100"
                              : "border-violet-400/50 bg-violet-100 text-violet-900"
                            : theme === "dark"
                              ? "border-white/12 bg-white/[0.04] text-slate-300"
                              : "border-slate-300 bg-slate-100 text-slate-600"
                        }`}
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteDrawingTool(item.tool);
                    }}
                    className={`ms-0.5 p-0.5 rounded transition-colors shrink-0 ${
                      isFav
                        ? "text-amber-400"
                        : theme === "dark"
                          ? "text-slate-400 hover:text-amber-300"
                          : "text-slate-400 hover:text-amber-500"
                    }`}
                    title={isFav ? tx("إزالة من المفضلة", "Remove favorite") : tx("إضافة للمفضلة", "Add favorite")}
                    aria-label={tx("تفضيل الأداة", "Favorite tool")}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? "fill-amber-400" : ""}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
