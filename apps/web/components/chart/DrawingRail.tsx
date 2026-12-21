"use client";

import * as React from "react";
import { useChartStore, type DrawingTool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { DRAWING_CATEGORIES } from "@/lib/drawing-catalog";
import {
  Crosshair,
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
} from "lucide-react";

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
    selectedTool,
    setSelectedTool,
    drawings,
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
    clearDrawings,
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
  const count = drawings.length;

  React.useEffect(() => {
    if (!openCategoryId) return;
    const onDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenCategoryId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenCategoryId(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openCategoryId]);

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

        <div className="w-6 h-px bg-border/80 my-0.5 shrink-0" aria-hidden="true" />

        <div className="flex flex-col items-center gap-1 w-full">
          <button
            type="button"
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
          className="w-8 h-7 rounded-md text-muted hover:text-down hover:bg-white/[0.06] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
          title={tx("حذف كل الرسومات", "Clear all drawings")}
          aria-label={tx("حذف كل الرسومات", "Clear all drawings")}
          disabled={count === 0}
          onClick={clearDrawings}
        >
          <Trash2 className="w-3.5 h-3.5" />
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
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/50"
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
          className="absolute start-full ms-1.5 z-50 w-60 rounded-xl glass-floating p-2 text-xs space-y-1.5"
          role="menu"
          aria-label={tx(openCat.ar, openCat.en)}
        >
          <div className="flex items-center justify-between px-2 py-1 border-b border-border/70">
            <span className="font-semibold text-text">{tx(openCat.ar, openCat.en)}</span>
            <span className="text-xs font-mono tabular-nums text-muted">
              {openCat.tools.length} {tx("أداة", "tools")}
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-0.5">
            {openCat.tools.map((item) => {
              const active = selectedTool === item.tool;
              const isFav = favoriteDrawingTools.includes(item.tool);
              return (
                <div
                  key={item.tool}
                  className={`flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors ${
                    active ? "bg-accent/15 text-accent" : "hover:bg-surface-2 text-text"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveToolPerCat((prev) => ({ ...prev, [openCat.id]: item.tool }));
                      setSelectedTool(item.tool);
                      setOpenCategoryId(null);
                    }}
                    className="flex-1 text-start flex items-center justify-between gap-2"
                  >
                    <span className="font-medium">{tx(item.ar, item.en)}</span>
                    {item.shortcut && (
                      <kbd className="text-xs font-mono text-muted border border-border px-1 rounded">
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
                    className={`ms-1.5 p-0.5 rounded transition-colors ${
                      isFav ? "text-amber-400" : "text-muted hover:text-amber-300"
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
