"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { parseSymbolDescriptor, stripSymbolWorkspaceTag } from "@mersadx/shared";
import { useChartStore, type CustomChartScript } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { INDICATOR_DEFS, getIndicatorName } from "@/lib/indicators";
import { ScriptInputsForm } from "@/components/scripting/ScriptInputsForm";
import { resolveScriptInputValues } from "@/lib/scripting/inputs";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import {
  clampFloatingPosition,
  hexToRgbaString,
  resolveCanvasPalette,
} from "@/lib/chart-visual";
import {
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RefreshCw,
  Eye,
  EyeOff,
  Plus,
  Settings,
  Sun,
  Moon,
  Play,
  Calendar,
  X,
  ArrowUpDown,
  Code2,
  RotateCcw,
  Crosshair,
  GripVertical,
  Navigation,
  CandlestickChart,
  Info,
  SlidersHorizontal,
  Palette,
  TrendingUp,
  Bell,
  CalendarClock,
  Upload,
  Trash2,
  Bookmark,
} from "lucide-react";

function useDismissOnEscapeAndOutside(
  open: boolean,
  onClose: () => void,
  containerRef: React.RefObject<HTMLElement | null>
) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open, onClose, containerRef]);
}

export const ChartNav: React.FC<{ onOpenGoToDate?: () => void; floating?: boolean }> = ({
  onOpenGoToDate,
  floating = false,
}) => {
  const { chartActionsRef } = useChartStore();
  const { tx } = useLocale();
  const [hidden, setHidden] = React.useState(false);
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);
  const pillRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!floating || typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:chart-nav-pos");
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p?.x === "number" && typeof p?.y === "number") {
          setPos(p);
        }
      }
    } catch {
      // ignore
    }
  }, [floating]);

  // Keep a saved floating position clamped inside the overlay wrapper when BarStatsStrip toggles
  React.useEffect(() => {
    if (!floating || !pos) return;
    const el = pillRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const clampToParent = () => {
      const pW = parent.clientWidth;
      const pH = parent.clientHeight;
      const elW = el.offsetWidth;
      const elH = el.offsetHeight;
      if (pW <= 0 || pH <= 0 || elW <= 0 || elH <= 0) return;
      const clamped = clampFloatingPosition(pos.x, pos.y, elW, elH, pW, pH, 8);
      if (clamped.x !== pos.x || clamped.y !== pos.y) {
        setPos(clamped);
      }
    };
    clampToParent();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(clampToParent);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [floating, pos]);

  const startDrag = (e: React.MouseEvent) => {
    if (!floating) return;
    e.preventDefault();
    e.stopPropagation();
    const el = pillRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const pRect = parent.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = elRect.left - pRect.left;
    const origY = elRect.top - pRect.top;

    const onMove = (ev: MouseEvent) => {
      const next = clampFloatingPosition(
        origX + (ev.clientX - startX),
        origY + (ev.clientY - startY),
        elRect.width,
        elRect.height,
        pRect.width,
        pRect.height,
        8
      );
      setPos(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setPos((latest) => {
        if (latest) {
          try {
            localStorage.setItem("mersadx:chart-nav-pos", JSON.stringify(latest));
          } catch {
            // ignore
          }
        }
        return latest;
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        className={`${
          floating ? "pointer-events-auto absolute bottom-9 left-1/2 -translate-x-1/2 z-20" : "pointer-events-auto"
        } hidden md:flex h-7 px-2.5 rounded-full liquid-pill text-xs text-muted hover:text-text items-center gap-1 shadow`}
        title={tx("إظهار شريط التنقل", "Show chart navigation")}
        aria-label={tx("إظهار شريط التنقل", "Show chart navigation")}
      >
        <Navigation className="w-3.5 h-3.5" />
        <span className="font-mono text-[11px]">{tx("تنقل", "Nav")}</span>
      </button>
    );
  }

  return (
    <div
      ref={pillRef}
      data-testid="floating-chart-nav"
      style={
        floating && pos
          ? { position: "absolute", left: pos.x, top: pos.y }
          : undefined
      }
      className={`${
        floating
          ? `pointer-events-auto z-20 shadow-lg ${pos ? "" : "absolute bottom-9 left-1/2 -translate-x-1/2"}`
          : "pointer-events-auto"
      } hidden md:flex items-center gap-1 px-2 py-1 rounded-full liquid-pill text-xs text-muted`}
    >
      {floating && (
        <button
          type="button"
          onMouseDown={startDrag}
          className="w-5 h-7 flex items-center justify-center text-muted hover:text-text cursor-grab active:cursor-grabbing"
          title={tx("اسحب لتحريك شريط التنقل", "Drag chart navigation pill")}
          aria-label={tx("سحب شريط التنقل", "Drag chart navigation")}
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => chartActionsRef.current?.zoomOut()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تصغير", "Zoom out")}
        aria-label={tx("تصغير", "Zoom out")}
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => chartActionsRef.current?.zoomIn()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تكبير", "Zoom in")}
        aria-label={tx("تكبير", "Zoom in")}
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => chartActionsRef.current?.scrollLeft()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تمرير لليسار", "Scroll left")}
        aria-label={tx("تمرير لليسار", "Scroll left")}
      >
        <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
      </button>
      <button
        type="button"
        onClick={() => chartActionsRef.current?.scrollRight()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تمرير لليمين", "Scroll right")}
        aria-label={tx("تمرير لليمين", "Scroll right")}
      >
        <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
      </button>
      <button
        type="button"
        onClick={() => chartActionsRef.current?.resetView()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("إعادة ضبط", "Reset view")}
        aria-label={tx("إعادة ضبط", "Reset view")}
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
      {onOpenGoToDate && (
        <button
          type="button"
          onClick={onOpenGoToDate}
          className="xl:hidden w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
          title={tx("الانتقال إلى تاريخ (Alt+G)", "Go to date (Alt+G)")}
          aria-label={tx("الانتقال إلى تاريخ", "Go to date")}
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => setHidden(true)}
        className="w-6 h-7 rounded flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("إخفاء شريط التنقل", "Hide chart navigation")}
        aria-label={tx("إخفاء شريط التنقل", "Hide chart navigation")}
      >
        <EyeOff className="w-3 h-3" />
      </button>
    </div>
  );
};

export const FoldChip: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const {
    activeIndicators,
    customScripts,
    legendVisible,
    setLegendVisible,
    toggleIndicator,
    removeIndicator,
    reorderIndicator,
    setIndicatorPanel,
    setSelectedIndicator,
    setSelectedIndicatorInstanceId,
    setIndicatorsModalOpen,
    toggleCustomScript,
    removeCustomScriptFromChart,
    updateCustomScriptInputs,
    toggleCustomScriptOverlay,
    reorderCustomScripts,
    openCustomScriptEditor,
    setActiveScriptToolId,
  } = useChartStore();
  const { locale, dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const [expanded, setExpanded] = React.useState(false);
  const [pillCollapsed, setPillCollapsed] = React.useState(false);
  const [dragIdx, setDragIdx] = React.useState<number | null>(null);
  const [scriptDragIdx, setScriptDragIdx] = React.useState<number | null>(null);
  const [inputsScriptId, setInputsScriptId] = React.useState<string | null>(null);
  const [draftInputs, setDraftInputs] = React.useState<Record<string, number | string | boolean>>({});
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = React.useRef<{
    id: string;
    patch: Record<string, number | string | boolean>;
  } | null>(null);
  const popRef = React.useRef<HTMLDivElement>(null);

  const activePopoverScript = React.useMemo(
    () => (inputsScriptId ? customScripts.find((s) => s.id === inputsScriptId) ?? null : null),
    [inputsScriptId, customScripts]
  );

  const flushPendingInputs = React.useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = pendingPatchRef.current;
    if (pending) {
      pendingPatchRef.current = null;
      updateCustomScriptInputs(pending.id, pending.patch);
    }
  }, [updateCustomScriptInputs]);

  React.useEffect(() => {
    if (!inputsScriptId) return;
    if (!activePopoverScript) {
      setInputsScriptId(null);
      return;
    }
    if (!pendingPatchRef.current || pendingPatchRef.current.id !== activePopoverScript.id) {
      setDraftInputs(
        resolveScriptInputValues(activePopoverScript.inputDefs ?? [], activePopoverScript.inputs ?? {})
      );
    }
  }, [inputsScriptId, activePopoverScript]);

  React.useEffect(() => () => flushPendingInputs(), [flushPendingInputs]);

  const closeOverlays = React.useCallback(() => {
    flushPendingInputs();
    setExpanded(false);
    setInputsScriptId(null);
  }, [flushPendingInputs]);
  useDismissOnEscapeAndOutside(expanded || Boolean(inputsScriptId), closeOverlays, popRef);

  const handleToggleScriptPopover = React.useCallback(
    (scr: CustomChartScript) => {
      flushPendingInputs();
      setInputsScriptId((cur) => {
        if (cur === scr.id) return null;
        setDraftInputs(resolveScriptInputValues(scr.inputDefs ?? [], scr.inputs ?? {}));
        return scr.id;
      });
    },
    [flushPendingInputs]
  );

  const handlePopoverInputsChange = React.useCallback(
    (patch: Record<string, number | string | boolean>) => {
      if (!activePopoverScript) return;
      const targetId = activePopoverScript.id;
      setDraftInputs((prev) => ({ ...prev, ...patch }));
      pendingPatchRef.current = {
        id: targetId,
        patch: {
          ...(pendingPatchRef.current?.id === targetId ? pendingPatchRef.current.patch : {}),
          ...patch,
        },
      };
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        flushPendingInputs();
      }, 180);
    },
    [activePopoverScript, flushPendingInputs]
  );

  const handleResetScriptDefaults = React.useCallback(() => {
    if (!activePopoverScript) return;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingPatchRef.current = null;
    const defaults = resolveScriptInputValues(activePopoverScript.inputDefs ?? [], {});
    setDraftInputs(defaults);
    updateCustomScriptInputs(activePopoverScript.id, defaults);
  }, [activePopoverScript, updateCustomScriptInputs]);

  const renderCustomScriptChip = (scr: CustomChartScript, idx: number, compactInline: boolean) => {
    const canEditSource = !scr.isPrivateRuntime && Boolean(scr.source?.trim());
    const isTool = scr.scriptKind === "tool";
    const isPopoverOpen = inputsScriptId === scr.id;
    const btnSize = compactInline ? "min-w-7 min-h-7" : "min-w-7 min-h-7";
    const iconSize = compactInline ? "w-3 h-3" : "w-3.5 h-3.5";
    return (
      <div
        key={scr.id}
        draggable={compactInline}
        onDragStart={compactInline ? () => setScriptDragIdx(idx) : undefined}
        onDragOver={compactInline ? (e) => e.preventDefault() : undefined}
        onDrop={
          compactInline
            ? () => {
                if (scriptDragIdx !== null && scriptDragIdx !== idx) {
                  reorderCustomScripts(scriptDragIdx, idx);
                }
                setScriptDragIdx(null);
              }
            : undefined
        }
        onDragEnd={compactInline ? () => setScriptDragIdx(null) : undefined}
        className={`flex items-center gap-0.5 ${compactInline ? "px-1.5" : "px-2"} py-0.5 rounded border text-xs shrink-0 ${
          compactInline ? "cursor-grab active:cursor-grabbing" : ""
        } ${
          scr.visible
            ? "bg-accent/10 border-accent/40 text-text"
            : "bg-surface/50 border-border/50 text-muted opacity-60"
        }`}
        title={scr.title}
      >
        <button
          type="button"
          onClick={() => toggleCustomScript(scr.id)}
          className={`${btnSize} flex items-center justify-center ${
            scr.visible ? "text-accent hover:text-text" : "text-amber-500 hover:text-accent"
          }`}
          title={scr.visible ? tx("إخفاء السكربت", "Hide script") : tx("مخفي — اضغط للإظهار", "Hidden — click to show")}
          aria-label={tx("تبديل ظهور السكربت", "Toggle script visibility")}
        >
          {scr.visible ? <Eye className={iconSize} /> : <EyeOff className={iconSize} />}
        </button>
        <button
          type="button"
          onClick={() => handleToggleScriptPopover(scr)}
          className={`font-mono truncate max-w-24 hover:text-accent px-0.5 ${
            scr.visible ? "text-text" : "text-muted line-through"
          }`}
          title={scr.visible ? tx("مدخلات السكربت", "Script inputs") : tx("مخفي — اضغط أيقونة العين للإظهار", "Hidden — click eye icon to show")}
        >
          {scr.title}
        </button>
        <button
          type="button"
          onClick={() => handleToggleScriptPopover(scr)}
          className={`${btnSize} flex items-center justify-center ${
            isPopoverOpen ? "text-accent" : "text-muted hover:text-accent"
          }`}
          title={tx("إعدادات المدخلات", "Input settings")}
          aria-label={tx("إعدادات السكربت", "Script settings")}
        >
          <Settings className={iconSize} />
        </button>
        {!isTool && (
          <button
            type="button"
            onClick={() => toggleCustomScriptOverlay(scr.id)}
            className={`${btnSize} flex items-center justify-center text-muted hover:text-accent`}
            title={
              scr.overlay
                ? tx("نقل للوحة مستقلة", "Move to separate pane")
                : tx("نقل على السعر", "Move onto price chart")
            }
            aria-label={tx("تبديل لوحة السكربت", "Toggle script pane")}
          >
            <ArrowUpDown className={iconSize} />
          </button>
        )}
        {canEditSource && (
          <button
            type="button"
            onClick={() => {
              flushPendingInputs();
              setExpanded(false);
              setInputsScriptId(null);
              openCustomScriptEditor(scr.id);
            }}
            className={`${btnSize} flex items-center justify-center text-muted hover:text-accent`}
            title={tx("تعديل الكود", "Edit source")}
            aria-label={tx("تعديل كود السكربت", "Edit script source")}
          >
            <Code2 className={iconSize} />
          </button>
        )}
        <button
          type="button"
          onClick={() => removeCustomScriptFromChart(scr.id)}
          className={`${btnSize} flex items-center justify-center text-muted hover:text-down`}
          aria-label={tx("إزالة السكربت", "Remove script")}
        >
          <X className={iconSize} />
        </button>
      </div>
    );
  };

  const totalCount = activeIndicators.length + customScripts.length;

  return (
    <div
      ref={popRef}
      className={
        inline
          ? "relative flex items-center gap-1 min-w-0 z-20"
          : "absolute top-2 start-2 flex flex-col gap-1 z-20 max-w-xs"
      }
      aria-label={tx("دليل المؤشرات", "Indicators legend")}
    >
      <div className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-surface-2/95 text-xs text-muted shrink-0">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-1 hover:text-text transition-colors min-h-7 px-1"
        >
          <span className="font-semibold">{tx("مؤشرات", "Indicators")}</span>
          <span className="font-medium font-mono text-accent">{totalCount}</span>
        </button>
        {totalCount > 0 && (
          <button
            type="button"
            onClick={() => setPillCollapsed((prev) => !prev)}
            className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors text-xs"
            title={pillCollapsed ? tx("توسيع الشريط", "Expand chips") : tx("طي الشريط", "Collapse chips")}
            aria-label={tx("طي شريط المؤشرات", "Collapse indicator legend")}
          >
            {pillCollapsed ? "▸" : "▾"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setLegendVisible(!legendVisible)}
          className="ms-0.5 w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
          title={tx("إظهار/إخفاء القيم", "Toggle legend")}
          aria-label={tx("إظهار/إخفاء القيم", "Toggle legend")}
        >
          {legendVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
      </div>
      {inline && totalCount > 0 && !pillCollapsed && (
        <div className="hidden md:flex items-center gap-1 overflow-x-auto no-scrollbar max-w-md">
          {activeIndicators.slice(0, 5).map((inst, idx) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            const firstNum = def?.params.find((p) => p.type === "number");
            const paramVal = firstNum ? inst.params[firstNum.key] ?? firstNum.default : undefined;
            const title = def ? getIndicatorName(def, locale) : inst.defId;
            return (
              <div
                key={inst.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    reorderIndicator(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-xs shrink-0 cursor-grab active:cursor-grabbing ${
                  inst.visible
                    ? "bg-surface border-border text-text"
                    : "bg-surface/50 border-border/50 text-muted opacity-60"
                }`}
                title={`${title} (${tx("اسحب لإعادة الترتيب · نقر مزدوج للإعدادات", "Drag to reorder · Double-click settings")})`}
              >
                <span className="text-xs text-muted font-mono">#{idx + 1}</span>
                {inst.color && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: inst.color }}
                  />
                )}
                <button
                  type="button"
                  onClick={() => toggleIndicator(inst.id)}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-text"
                  aria-label={tx("تبديل ظهور المؤشر", "Toggle indicator visibility")}
                >
                  {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (def) {
                      setSelectedIndicator(def);
                      setSelectedIndicatorInstanceId(inst.id);
                      setIndicatorsModalOpen(true);
                    }
                  }}
                  onDoubleClick={() => {
                    if (def) {
                      setSelectedIndicator(def);
                      setSelectedIndicatorInstanceId(inst.id);
                      setIndicatorsModalOpen(true);
                    }
                  }}
                  className="font-mono hover:text-accent"
                >
                  {def?.abbr ?? inst.defId}
                  {paramVal !== undefined ? `(${paramVal})` : ""}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setIndicatorPanel(inst.id, inst.panel === "price" ? "separate" : "price")
                  }
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-accent"
                  title={
                    inst.panel === "price"
                      ? tx("نقل للوحة مستقلة", "Move to separate pane")
                      : tx("نقل على السعر", "Move onto price chart")
                  }
                  aria-label={tx("تبديل لوحة المؤشر", "Move indicator pane")}
                >
                  <ArrowUpDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => removeIndicator(inst.id)}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                  aria-label={tx("إزالة المؤشر", "Remove indicator")}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
          {customScripts.slice(0, 4).map((scr, idx) => renderCustomScriptChip(scr, idx, true))}
        </div>
      )}
      {expanded && totalCount > 0 && (
        isMobileViewport ? (
          <MobileBottomSheet
            open={expanded}
            onClose={() => setExpanded(false)}
            title={`${tx("المؤشرات والسكربتات", "Indicators & Scripts")} (${totalCount})`}
            testId="mobile-foldchip-sheet"
            dir={dir}
          >
            <div className="p-4 flex flex-wrap gap-1.5">
              {activeIndicators.map((inst) => {
                const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
                const firstNum = def?.params.find((p) => p.type === "number");
                const paramVal = firstNum ? inst.params[firstNum.key] ?? firstNum.default : undefined;
                return (
                  <div
                    key={`mob-${inst.id}`}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-2 border border-border text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => toggleIndicator(inst.id)}
                      className="min-w-8 min-h-8 flex items-center justify-center text-muted hover:text-text"
                      aria-label={tx("تبديل ظهور المؤشر", "Toggle indicator visibility")}
                    >
                      {inst.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (def) {
                          setSelectedIndicator(def);
                          setSelectedIndicatorInstanceId(inst.id);
                          setIndicatorsModalOpen(true);
                          setExpanded(false);
                        }
                      }}
                      className="font-mono font-medium"
                    >
                      {def?.abbr ?? inst.defId}
                      {paramVal !== undefined ? `(${paramVal})` : ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeIndicator(inst.id)}
                      className="min-w-8 min-h-8 flex items-center justify-center text-muted hover:text-down"
                      aria-label={tx("إزالة المؤشر", "Remove indicator")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              {customScripts.map((scr, idx) => renderCustomScriptChip(scr, idx, false))}
            </div>
          </MobileBottomSheet>
        ) : (
        <div
          className={`${
            inline ? "absolute top-full start-0 mt-1 w-80 z-30" : ""
          } flex flex-wrap gap-1 p-2 rounded-xl glass-floating`}
        >
          {activeIndicators.map((inst, idx) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            const firstNum = def?.params.find((p) => p.type === "number");
            const paramVal = firstNum ? inst.params[firstNum.key] ?? firstNum.default : undefined;
            const title = def ? getIndicatorName(def, locale) : inst.defId;
            return (
              <div
                key={inst.id}
                className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-surface-2 border border-border text-xs group"
                title={title}
              >
                <button
                  type="button"
                  onClick={() => toggleIndicator(inst.id)}
                  className="min-w-6 min-h-6 flex items-center justify-center text-muted hover:text-text"
                  aria-label={tx("تبديل ظهور المؤشر", "Toggle indicator visibility")}
                >
                  {inst.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (def) {
                      setSelectedIndicator(def);
                      setSelectedIndicatorInstanceId(inst.id);
                      setIndicatorsModalOpen(true);
                      setExpanded(false);
                    }
                  }}
                  className="text-text font-mono hover:text-accent px-1"
                >
                  {def?.abbr ?? inst.defId}
                  {paramVal !== undefined ? ` (${paramVal})` : ""}
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => reorderIndicator(idx, idx - 1)}
                  className="min-w-6 min-h-6 flex items-center justify-center text-muted hover:text-accent disabled:opacity-30"
                  title={tx("تحريك للأعلى", "Move Up")}
                  aria-label={tx("تحريك المؤشر للأعلى", "Move indicator up")}
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === activeIndicators.length - 1}
                  onClick={() => reorderIndicator(idx, idx + 1)}
                  className="min-w-6 min-h-6 flex items-center justify-center text-muted hover:text-accent disabled:opacity-30"
                  title={tx("تحريك للأسفل", "Move Down")}
                  aria-label={tx("تحريك المؤشر للأسفل", "Move indicator down")}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setIndicatorPanel(inst.id, inst.panel === "price" ? "separate" : "price")
                  }
                  className="min-w-6 min-h-6 flex items-center justify-center text-muted hover:text-accent"
                  title={
                    inst.panel === "price"
                      ? tx("نقل للوحة مستقلة", "Move to separate pane")
                      : tx("نقل على السعر", "Move onto price chart")
                  }
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeIndicator(inst.id)}
                  className="min-w-6 min-h-6 flex items-center justify-center text-muted hover:text-down"
                  aria-label={tx("إزالة المؤشر", "Remove indicator")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {customScripts.map((scr, idx) => renderCustomScriptChip(scr, idx, false))}
        </div>
        )
      )}
      {activePopoverScript && (() => {
        const inputsPopoverContent = (
          <>
          {activePopoverScript.scriptKind !== "tool" && (
            <label className="flex items-center justify-between gap-2 text-xs text-text cursor-pointer min-h-9">
              <span>{tx("العرض على لوحة السعر", "Overlay on price chart")}</span>
              <input
                type="checkbox"
                checked={activePopoverScript.overlay}
                onChange={() => toggleCustomScriptOverlay(activePopoverScript.id)}
              />
            </label>
          )}
          {(activePopoverScript.inputDefs ?? []).length > 0 ? (
            <>
              <div className={isMobileViewport ? "pe-1" : "max-h-64 overflow-y-auto pe-1"}>
                <ScriptInputsForm
                  defs={activePopoverScript.inputDefs ?? []}
                  values={draftInputs}
                  onChange={handlePopoverInputsChange}
                  onPickPoints={
                    activePopoverScript.scriptKind === "tool" ||
                    (activePopoverScript.inputDefs ?? []).some((d) => d.kind === "point")
                      ? () => {
                          flushPendingInputs();
                          setActiveScriptToolId(activePopoverScript.id);
                          setInputsScriptId(null);
                          setExpanded(false);
                        }
                      : undefined
                  }
                  onPickSinglePoint={(pointKey) => {
                    flushPendingInputs();
                    setActiveScriptToolId(activePopoverScript.id, pointKey);
                    setInputsScriptId(null);
                    setExpanded(false);
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-border/70">
                <button
                  type="button"
                  onClick={handleResetScriptDefaults}
                  className="inline-flex items-center gap-1 min-h-9 sm:min-h-0 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{tx("استعادة الافتراضي", "Reset defaults")}</span>
                </button>
                {(activePopoverScript.scriptKind === "tool" ||
                  (activePopoverScript.inputDefs ?? []).some((d) => d.kind === "point")) && (
                  <button
                    type="button"
                    onClick={() => {
                      flushPendingInputs();
                      setActiveScriptToolId(activePopoverScript.id);
                      setInputsScriptId(null);
                      setExpanded(false);
                    }}
                    className="inline-flex items-center gap-1 min-h-9 sm:min-h-0 px-2.5 py-1 rounded border border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 text-xs"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{tx("تحديد النقاط", "Pick points")}</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-muted py-1">
              {tx("لا توجد مدخلات قابلة للتعديل", "No configurable inputs")}
            </div>
          )}
          </>
        );

        if (isMobileViewport) {
          return (
            <MobileBottomSheet
              open
              onClose={() => {
                flushPendingInputs();
                setInputsScriptId(null);
              }}
              title={activePopoverScript.title}
              testId="mobile-script-inputs-sheet"
              ariaLabel={tx("إعدادات السكربت", "Script Settings")}
              dir={dir}
              headerRight={
                activePopoverScript.scriptKind ? (
                  <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-mono uppercase">
                    {activePopoverScript.scriptKind}
                  </span>
                ) : undefined
              }
            >
              <div className="p-4 space-y-3">{inputsPopoverContent}</div>
            </MobileBottomSheet>
          );
        }

        return (
        <div
          className={`${
            inline ? "absolute top-full start-0 mt-1" : "mt-1"
          } w-72 max-w-[calc(100vw-2rem)] z-40 rounded-xl glass-floating p-3 space-y-2.5`}
          role="dialog"
          aria-label={tx("إعدادات السكربت", "Script Settings")}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/70">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-text truncate font-mono">
                {activePopoverScript.title}
              </span>
              {activePopoverScript.scriptKind && (
                <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-mono uppercase shrink-0">
                  {activePopoverScript.scriptKind}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                flushPendingInputs();
                setInputsScriptId(null);
              }}
              className="w-6 h-6 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          {inputsPopoverContent}
        </div>
        );
      })()}
    </div>
  );
};

const COMPARE_SUGGESTIONS = ["BTC.D", "TOTAL", "BTCUSDT", "ETHUSDT", "SOLUSDT", "EURUSD=X", "GC=F", "^GSPC"];

export const CompareBar: React.FC<{
  symbols: string[];
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  maxSymbols?: number;
  inline?: boolean;
}> = ({ symbols, onAdd, onRemove, maxSymbols = 3, inline = false }) => {
  const { tx } = useLocale();
  const [expanded, setExpanded] = React.useState(false);
  const [newSymbol, setNewSymbol] = React.useState("");
  const containerRef = React.useRef<HTMLDivElement>(null);
  const closeExpanded = React.useCallback(() => setExpanded(false), []);
  useDismissOnEscapeAndOutside(expanded, closeExpanded, containerRef);

  const handleAdd = (candidate?: string) => {
    const raw = (candidate ?? newSymbol).trim();
    if (!raw) return;
    const canonical = parseSymbolDescriptor(raw).canonical;
    if (canonical && !symbols.includes(canonical)) {
      onAdd(canonical);
      setNewSymbol("");
      setExpanded(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={
        inline
          ? "relative flex flex-col items-end gap-1 z-20 shrink-0"
          : "absolute top-2 end-2 flex flex-col items-end gap-1 z-20"
      }
    >
      <div className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-surface-2/95 text-xs text-muted">
        <span>{tx("مقارنة", "Compare")}</span>
        {symbols.map((s) => (
          <span
            key={s}
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface text-xs text-muted"
          >
            <span className="text-xs font-medium font-mono text-text">{s}</span>
            <button
              onClick={() => onRemove(s)}
              className="ms-1 w-7 h-7 rounded flex items-center justify-center text-muted hover:bg-red-500 hover:text-white"
              title={tx("إزالة", "Remove")}
              aria-label={tx(`إزالة ${s}`, `Remove ${s}`)}
            >
              <span className="text-xs">×</span>
            </button>
          </span>
        ))}
        {symbols.length < (maxSymbols || 3) && expanded && (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              className="border border-border rounded bg-surface px-1.5 py-0.5 text-xs outline-none text-text w-24"
              placeholder="ETHUSDT"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") setExpanded(false);
              }}
              aria-label={tx("إضافة رمز مقارنة", "Add compare symbol")}
            />
            <button
              onClick={() => handleAdd()}
              className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
              title={tx("إضافة", "Add")}
              aria-label={tx("إضافة", "Add")}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setExpanded(false)}
              className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-down"
              title={tx("إغلاق", "Close")}
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {symbols.length < (maxSymbols || 3) && !expanded && (
          <button
            className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={() => setExpanded(true)}
            title={tx("إضافة مقارنة", "Add comparison")}
            aria-label={tx("إضافة رمز للمقارنة", "Add comparison symbol")}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
        {symbols.length >= (maxSymbols || 3) && (
          <span className="text-xs text-muted">{tx("الحد الأقصى", "Max")}</span>
        )}
      </div>
      {expanded && symbols.length < (maxSymbols || 3) && (
        <div
          className={`${
            inline ? "absolute top-full end-0 mt-1 z-30" : ""
          } flex flex-wrap items-center gap-1 w-64 px-2 py-1.5 rounded-xl glass-floating`}
        >
          {COMPARE_SUGGESTIONS.filter((s) => !symbols.includes(s)).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleAdd(s)}
              className="px-2 py-0.5 rounded border border-border bg-surface-2 text-xs font-mono text-text hover:border-accent"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

type SettingsTabId = "candles" | "status" | "scales" | "canvas" | "trading" | "alerts" | "events";

export const ChartSettingsGear: React.FC = () => {
  const {
    theme,
    setTheme,
    surfaceStyle,
    setSurfaceStyle,
    uiDensity,
    setUiDensity,
    replayMode,
    setReplayMode,
    gridVisible,
    setGridVisible,
    sessionBreaksVisible,
    setSessionBreaksVisible,
    killzonesVisible,
    setKillzonesVisible,
    gridStyle,
    setGridStyle,
    gridOpacity,
    setGridOpacity,
    crosshairVisible,
    setCrosshairVisible,
    watermarkVisible,
    setWatermarkVisible,
    watermarkText,
    setWatermarkText,
    watermarkOpacity,
    setWatermarkOpacity,
    watermarkLogo,
    setWatermarkLogo,
    countdownVisible,
    setCountdownVisible,
    showDrawingPriceOnYAxis,
    setShowDrawingPriceOnYAxis,
    prevCloseVisible,
    setPrevCloseVisible,
    extendedHoursVisible,
    setExtendedHoursVisible,
    macroEventsVisible,
    setMacroEventsVisible,
    alertLinesVisible,
    setAlertLinesVisible,
    alertSoundEnabled,
    setAlertSoundEnabled,
    priceInverted,
    setPriceInverted,
    priceToBarLocked,
    setPriceToBarLocked,
    priceAxisPosition,
    setPriceAxisPosition,
    scalePriceOnly,
    setScalePriceOnly,
    renkoBoxSize,
    setRenkoBoxSize,
    chartThemePreset,
    setChartThemePreset,
    bidAskVisible,
    setBidAskVisible,
    volumeOverlay,
    setVolumeOverlay,
    quickTradeVisible,
    setQuickTradeVisible,
    paperLeverage,
    setPaperLeverage,
    lockTerminalRails,
    setLockTerminalRails,
    legendVisible,
    setLegendVisible,
    priceScaleMode,
    setPriceScaleMode,
    candleUpColor,
    candleDownColor,
    setCandleColors,
    resetCandleColors,
    glassCandles,
    setGlassCandles,
    appearanceTemplates,
    saveAppearanceTemplate,
    applyAppearanceTemplate,
    deleteAppearanceTemplate,
    setAlertsModalOpen,
    resetChartSettings,
    clearDrawings,
    drawings,
    symbol,
    timeframe,
    chartActionsRef,
  } = useChartStore();
  const { dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const [open, setOpen] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<SettingsTabId>("candles");
  const [templateName, setTemplateName] = React.useState("");
  const [refreshSpin, setRefreshSpin] = React.useState(false);
  const [modalPos, setModalPos] = React.useState<{ x: number; y: number } | null>(null);
  const modalRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const startModalDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const el = modalRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = rect.left;
    const origY = rect.top;
    const onMove = (ev: MouseEvent) => {
      const next = clampFloatingPosition(
        origX + (ev.clientX - startX),
        origY + (ev.clientY - startY),
        rect.width,
        rect.height,
        window.innerWidth,
        window.innerHeight,
        12
      );
      setModalPos(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleQuickRefresh = () => {
    setRefreshSpin(true);
    chartActionsRef.current?.refreshChartData?.();
    setTimeout(() => setRefreshSpin(false), 600);
  };

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 400_000) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setWatermarkLogo(reader.result);
        setWatermarkVisible(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const previewPalette = resolveCanvasPalette({
    theme,
    preset: chartThemePreset,
    surfaceStyle,
    gridOpacity,
    candleUpColor,
    candleDownColor,
  });

  const TABS: Array<{ id: SettingsTabId; icon: React.ElementType; ar: string; en: string }> = [
    { id: "candles", icon: CandlestickChart, ar: "الشموع والرمز", en: "Candles/Symbol" },
    { id: "status", icon: Info, ar: "شريط المعلومات", en: "Info/Status Line" },
    { id: "scales", icon: SlidersHorizontal, ar: "المقاييس والخطوط", en: "Scales & Lines" },
    { id: "canvas", icon: Palette, ar: "اللوحة والقوالب", en: "Canvas" },
    { id: "trading", icon: TrendingUp, ar: "التداول", en: "Trading" },
    { id: "alerts", icon: Bell, ar: "التنبيهات", en: "Alerts" },
    { id: "events", icon: CalendarClock, ar: "الأحداث والجلسات", en: "Events" },
  ];

  const previewCandles = [
    { x: 18, o: 58, h: 42, l: 64, c: 48, up: true },
    { x: 40, o: 48, h: 36, l: 55, c: 40, up: true },
    { x: 62, o: 40, h: 35, l: 54, c: 50, up: false },
    { x: 84, o: 50, h: 44, l: 62, c: 58, up: false },
    { x: 106, o: 58, h: 40, l: 63, c: 43, up: true },
    { x: 128, o: 43, h: 24, l: 47, c: 28, up: true },
    { x: 150, o: 28, h: 20, l: 38, c: 34, up: false },
    { x: 172, o: 34, h: 16, l: 37, c: 21, up: true },
  ];

  const ToggleRow = ({
    label,
    value,
    onToggle,
    onLabel,
    offLabel,
  }: {
    label: string;
    value: boolean;
    onToggle: () => void;
    onLabel?: string;
    offLabel?: string;
  }) => (
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text transition-colors"
    >
      <span>{label}</span>
      <span className={value ? "text-accent font-mono font-semibold" : "text-muted font-mono"}>
        {value ? (onLabel ?? tx("مفعّل", "On")) : (offLabel ?? tx("مخفي", "Off"))}
      </span>
    </button>
  );

  const renderSettingsShell = (body: React.ReactNode) => {
    if (!open || typeof document === "undefined") return null;
    if (isMobileViewport) {
      return (
        <MobileBottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title={tx("إعدادات الشارت الاحترافية", "Chart Settings")}
          fullHeight
          testId="mobile-chart-settings-sheet"
          ariaLabel={tx("إعدادات الشارت", "Chart Settings")}
          dir={dir}
        >
          <div className="flex flex-col h-full text-xs">{body}</div>
        </MobileBottomSheet>
      );
    }
    return createPortal(
      <>
        <div
          data-popover-backdrop="true"
          className="fixed inset-0 z-[94] glass-backdrop"
          onMouseDown={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
          onClick={(e) => e.stopPropagation()}
        />
        <div
          ref={modalRef}
          dir={dir}
          role="dialog"
          aria-modal="true"
          aria-label={tx("إعدادات الشارت", "Chart Settings")}
          data-testid="chart-settings-modal"
          style={
            modalPos
              ? { left: modalPos.x, top: modalPos.y, transform: "none" }
              : { left: "50%", top: "50%", transform: "translate(-50%, -50%)" }
          }
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[95] w-[min(680px,calc(100vw-1.5rem))] max-h-[84vh] rounded-2xl glass-floating flex flex-col overflow-hidden text-xs"
        >
          {/* Draggable Modal Header */}
          <div
            onMouseDown={startModalDrag}
            className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-border bg-surface-2/80 cursor-move select-none shrink-0"
          >
            <div className="flex items-center gap-2 font-semibold text-sm text-text">
              <GripVertical className="w-4 h-4 text-muted" />
              <Settings className="w-4 h-4 text-accent" />
              <span>{tx("إعدادات الشارت الاحترافية", "Chart Settings")}</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              onMouseDown={(e) => e.stopPropagation()}
              className="w-7 h-7 rounded-lg border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {body}
        </div>
      </>,
      document.body
    );
  };

  return (
    <div data-testid="chart-settings-stack" className="pointer-events-auto relative z-20 flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={handleQuickRefresh}
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-accent shadow-md transition-colors"
        title={tx("تحديث سريع للشارت (إعادة تحميل الشموع والبث)", "Quick Chart Refresh")}
        aria-label={tx("تحديث سريع للشارت", "Quick Chart Refresh")}
      >
        <RefreshCw className={`w-4 h-4 ${refreshSpin ? "animate-spin text-accent" : ""}`} />
      </button>
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className={`w-8 h-8 rounded border flex items-center justify-center shadow-md transition-colors ${
          open
            ? "border-accent bg-accent text-white"
            : "border-border bg-surface text-muted hover:text-text"
        }`}
        title={tx("الإعدادات", "Settings")}
        aria-label={tx("إعدادات الشارت", "Chart settings")}
      >
        <Settings className="w-4 h-4" />
      </button>

      {renderSettingsShell(
        <>

              {/* Live Mini Candle Preview + Quick Surface Selector */}
              <div className="px-4 py-2.5 border-b border-border/80 bg-surface-2/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    data-testid="live-candle-preview"
                    className="relative w-[196px] h-[78px] rounded-lg border overflow-hidden shrink-0"
                    style={{
                      backgroundColor: previewPalette.bgSurface,
                      borderColor: previewPalette.lineColor,
                    }}
                  >
                    {watermarkVisible && (
                      <div
                        className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none"
                        style={{ opacity: Math.max(0.12, watermarkOpacity * 3) }}
                      >
                        {watermarkLogo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={watermarkLogo} alt="" className="max-h-9 max-w-20 object-contain" />
                        ) : (
                          <span className="font-mono font-bold text-[10px]" style={{ color: previewPalette.strongText }}>
                            {watermarkText.trim() || `${stripSymbolWorkspaceTag(symbol)} · ${timeframe}`}
                          </span>
                        )}
                      </div>
                    )}
                    <svg width="196" height="78" viewBox="0 0 196 78" className="relative z-10 block">
                      {gridVisible && (
                        <g
                          stroke={previewPalette.gridLineColor}
                          strokeDasharray={gridStyle === "dashed" ? "3 3" : undefined}
                        >
                          <line x1="0" y1="22" x2="196" y2="22" />
                          <line x1="0" y1="52" x2="196" y2="52" />
                          <line x1="62" y1="0" x2="62" y2="78" />
                          <line x1="128" y1="0" x2="128" y2="78" />
                        </g>
                      )}
                      {previewCandles.map((c, idx) => {
                        const stroke = c.up ? previewPalette.upColor : previewPalette.downColor;
                        const fill = glassCandles ? hexToRgbaString(stroke, 0.34) : stroke;
                        const bodyTop = Math.min(c.o, c.c);
                        const bodyH = Math.max(4, Math.abs(c.o - c.c));
                        return (
                          <g key={idx}>
                            <line x1={c.x} y1={c.h} x2={c.x} y2={c.l} stroke={stroke} strokeWidth={1.3} />
                            <rect
                              x={c.x - 5}
                              y={bodyTop}
                              width={10}
                              height={bodyH}
                              rx={glassCandles ? 1.5 : 0.5}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={glassCandles ? 1.2 : 0.8}
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="text-[11px] font-semibold text-text">
                      {tx("معاينة حية للشموع", "Live Mini Candle Preview")}
                    </div>
                    <div className="text-[11px] text-muted">
                      {glassCandles ? tx("شموع زجاجية مفعّلة", "Glass Candles active") : tx("شموع كلاسيكية مسطحة", "Classic flat candles")}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-muted font-medium">{tx("نمط السطح", "Surface Style")}</span>
                  <div className="grid grid-cols-3 gap-1" role="group" aria-label={tx("نمط السطح", "Surface Style")}>
                    {(
                      [
                        { id: "glass", ar: "زجاج سائل", en: "Liquid Glass" },
                        { id: "solid", ar: "صلب واضح", en: "Solid Crisp" },
                        { id: "oled", ar: "أسود OLED", en: "OLED Black" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setSurfaceStyle(mode.id)}
                        aria-pressed={surfaceStyle === mode.id}
                        className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                          surfaceStyle === mode.id
                            ? "bg-accent border-accent text-white font-semibold"
                            : "border-border bg-surface text-muted hover:text-text"
                        }`}
                      >
                        {tx(mode.ar, mode.en)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 7-Tab Sidebar + Panel Body */}
              <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
                <nav
                  aria-label={tx("أقسام الإعدادات", "Settings categories")}
                  className="sm:w-44 shrink-0 border-b sm:border-b-0 sm:border-e border-border bg-surface-2/30 p-2 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto no-scrollbar"
                >
                  {TABS.map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveTab(t.id)}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-start whitespace-nowrap transition-colors ${
                          active
                            ? "bg-accent text-white font-semibold shadow-sm"
                            : "text-muted hover:text-text hover:bg-surface-2"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tx(t.ar, t.en)}</span>
                      </button>
                    );
                  })}
                </nav>

                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
                  {activeTab === "candles" && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface-2/50">
                        <span className="font-medium text-text">{tx("ألوان الشموع", "Candle Colors")}</span>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-[11px] text-muted">
                            <span>{tx("صاعدة", "Bull")}</span>
                            <input
                              type="color"
                              value={candleUpColor || (theme === "dark" ? "#22c55e" : "#15803d")}
                              onChange={(e) => setCandleColors(e.target.value, candleDownColor)}
                              className="w-6 h-6 rounded border border-border bg-surface cursor-pointer"
                              aria-label={tx("لون الشمعة الصاعدة", "Bullish candle color")}
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[11px] text-muted">
                            <span>{tx("هابطة", "Bear")}</span>
                            <input
                              type="color"
                              value={candleDownColor || (theme === "dark" ? "#ef4444" : "#b91c1c")}
                              onChange={(e) => setCandleColors(candleUpColor, e.target.value)}
                              className="w-6 h-6 rounded border border-border bg-surface cursor-pointer"
                              aria-label={tx("لون الشمعة الهابطة", "Bearish candle color")}
                            />
                          </label>
                          {(candleUpColor || candleDownColor) && (
                            <button
                              type="button"
                              onClick={() => resetCandleColors()}
                              className="text-xs text-accent hover:underline"
                            >
                              {tx("إعادة", "Reset")}
                            </button>
                          )}
                        </div>
                      </div>
                      <ToggleRow
                        label={tx("شموع زجاجية شفافة (Glass Candles)", "Glass Candles")}
                        value={glassCandles}
                        onToggle={() => setGlassCandles(!glassCandles)}
                      />
                      <ToggleRow
                        label={tx("الحجم على الشارت الرئيسي", "Volume on Price Chart")}
                        value={volumeOverlay}
                        onToggle={() => setVolumeOverlay(!volumeOverlay)}
                        onLabel={tx("مفعّل", "On")}
                        offLabel={tx("منفصل", "Separate")}
                      />
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text gap-2">
                        <span>{tx("حجم صندوق رينكو", "Renko Box Size")}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setRenkoBoxSize(0)}
                            className={`px-2 py-0.5 rounded border text-xs font-mono ${
                              renkoBoxSize === 0 ? "border-accent bg-accent text-white" : "border-border bg-surface-2 text-muted"
                            }`}
                          >
                            ATR
                          </button>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={renkoBoxSize || ""}
                            placeholder="Auto"
                            onChange={(e) => setRenkoBoxSize(Math.max(0, Number(e.target.value) || 0))}
                            className="w-20 rounded border border-border bg-surface-2 px-2 py-0.5 text-xs font-mono text-text outline-none"
                            aria-label={tx("حجم صندوق رينكو", "Renko fixed box size")}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "status" && (
                    <div className="space-y-2">
                      <ToggleRow
                        label={tx("شريط القيم (OHLC Legend)", "OHLC Legend")}
                        value={legendVisible}
                        onToggle={() => setLegendVisible(!legendVisible)}
                        onLabel={tx("ظاهر", "On")}
                      />
                      <ToggleRow
                        label={tx("المؤشر المتقاطع", "Crosshair")}
                        value={crosshairVisible}
                        onToggle={() => setCrosshairVisible(!crosshairVisible)}
                      />
                      <ToggleRow
                        label={tx("مؤقت إغلاق الشمعة", "Bar Countdown")}
                        value={countdownVisible}
                        onToggle={() => setCountdownVisible(!countdownVisible)}
                      />
                      <ToggleRow
                        label={tx("تثبيت أشرطة المنصة (يسار/يمين)", "Lock Terminal Rails (LTR)")}
                        value={lockTerminalRails}
                        onToggle={() => setLockTerminalRails(!lockTerminalRails)}
                        onLabel={tx("مُثبّت", "Locked")}
                        offLabel={tx("تلقائي", "Auto")}
                      />
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text gap-2">
                        <span>{tx("راحة الخط", "Text Comfort")}</span>
                        <div className="flex items-center gap-1" role="group" aria-label={tx("كثافة وحجم الخط", "Text comfort density")}>
                          {(
                            [
                              { id: "compact", label: "A-" },
                              { id: "comfortable", label: "A" },
                              { id: "large", label: "A+" },
                            ] as const
                          ).map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => setUiDensity(d.id)}
                              aria-pressed={uiDensity === d.id}
                              className={`min-w-7 min-h-7 px-2 rounded border text-xs font-semibold transition-colors ${
                                uiDensity === d.id
                                  ? "bg-accent border-accent text-white"
                                  : "border-border bg-surface-2 text-muted hover:text-text"
                              }`}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                      >
                        <span>{theme === "dark" ? tx("الوضع النهاري", "Light mode") : tx("الوضع الليلي", "Dark mode")}</span>
                        {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}

                  {activeTab === "scales" && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface-2/50 text-text gap-1">
                        <span>{tx("مقياس السعر", "Price Scale")}</span>
                        <div className="flex items-center gap-1" role="group" aria-label={tx("مقياس السعر", "Price scale mode")}>
                          {(
                            [
                              { mode: "normal", ar: "عادي", en: "Norm" },
                              { mode: "logarithm", ar: "لوغاريتمي", en: "Log" },
                              { mode: "percentage", ar: "نسبة %", en: "%" },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.mode}
                              type="button"
                              onClick={() => setPriceScaleMode(item.mode)}
                              aria-pressed={priceScaleMode === item.mode}
                              className={`px-2 py-0.5 rounded border text-xs font-medium transition-colors ${
                                priceScaleMode === item.mode
                                  ? "bg-accent border-accent text-white"
                                  : "border-border bg-surface text-muted hover:text-text"
                              }`}
                            >
                              {tx(item.ar, item.en)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <ToggleRow
                        label={tx("عكس مقياس السعر (Alt+I)", "Invert Scale (Alt+I)")}
                        value={priceInverted}
                        onToggle={() => setPriceInverted(!priceInverted)}
                        onLabel={tx("معكوس", "On")}
                      />
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text gap-1">
                        <span>{tx("موقع محور السعر", "Price Axis")}</span>
                        <div className="flex items-center gap-1">
                          {(["right", "left"] as const).map((pos) => (
                            <button
                              key={pos}
                              type="button"
                              onClick={() => setPriceAxisPosition(pos)}
                              className={`px-2.5 py-0.5 rounded border text-xs font-medium ${
                                priceAxisPosition === pos
                                  ? "bg-accent border-accent text-white"
                                  : "border-border bg-surface-2 text-muted hover:text-text"
                              }`}
                            >
                              {pos === "right" ? tx("يمين", "Right") : tx("يسار", "Left")}
                            </button>
                          ))}
                        </div>
                      </div>
                      <ToggleRow
                        label={tx("تحجيم السعر فقط", "Scale Price Only")}
                        value={scalePriceOnly}
                        onToggle={() => setScalePriceOnly(!scalePriceOnly)}
                      />
                      <ToggleRow
                        label={tx("قفل نسبة السعر للبار", "Lock Price-to-Bar Ratio")}
                        value={priceToBarLocked}
                        onToggle={() => setPriceToBarLocked(!priceToBarLocked)}
                        onLabel={tx("مقفل", "Locked")}
                      />
                      <ToggleRow
                        label={tx("خط إغلاق الأمس", "Prev Day Close")}
                        value={prevCloseVisible}
                        onToggle={() => setPrevCloseVisible(!prevCloseVisible)}
                      />
                      <ToggleRow
                        label={tx("أسعار الرسومات على المحور Y", "Show Drawing Prices on Y-Axis")}
                        value={showDrawingPriceOnYAxis}
                        onToggle={() => setShowDrawingPriceOnYAxis(!showDrawingPriceOnYAxis)}
                      />
                    </div>
                  )}

                  {activeTab === "canvas" && (
                    <div className="space-y-3">
                      <div className="px-2.5 py-1.5 rounded-lg bg-surface-2/50 space-y-1.5">
                        <div className="font-medium text-text">{tx("ثيم الشارت", "Canvas Theme")}</div>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              { id: "default", ar: "افتراضي", en: "Auto" },
                              { id: "oled", ar: "OLED", en: "OLED" },
                              { id: "midnight", ar: "ليلي", en: "Navy" },
                              { id: "paper", ar: "ورقي", en: "Paper" },
                            ] as const
                          ).map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setChartThemePreset(preset.id)}
                              aria-pressed={chartThemePreset === preset.id}
                              className={`px-2 py-1 rounded border text-xs transition-colors ${
                                chartThemePreset === preset.id
                                  ? "bg-accent border-accent text-white font-semibold"
                                  : "border-border bg-surface text-muted hover:text-text"
                              }`}
                            >
                              {tx(preset.ar, preset.en)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <ToggleRow
                        label={tx("خطوط الشبكة", "Grid lines")}
                        value={gridVisible}
                        onToggle={() => setGridVisible(!gridVisible)}
                      />
                      {gridVisible && (
                        <div className="flex items-center justify-between px-2.5 py-1 text-text gap-2">
                          <button
                            type="button"
                            onClick={() => setGridStyle(gridStyle === "solid" ? "dashed" : "solid")}
                            className="rounded border border-border bg-surface-2 px-2.5 py-1 text-xs font-mono hover:border-accent"
                          >
                            {gridStyle === "solid" ? tx("متصل", "Solid") : tx("متقطع", "Dashed")}
                          </button>
                          <select
                            value={String(gridOpacity)}
                            onChange={(e) => setGridOpacity(Number(e.target.value))}
                            aria-label={tx("شفافية الشبكة", "Grid opacity")}
                            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono outline-none"
                          >
                            <option value="0.25">25%</option>
                            <option value="0.5">50%</option>
                            <option value="1">100%</option>
                          </select>
                        </div>
                      )}

                      <ToggleRow
                        label={tx("العلامة المائية والشعار", "Watermark & Custom Logo")}
                        value={watermarkVisible}
                        onToggle={() => setWatermarkVisible(!watermarkVisible)}
                        onLabel={tx("ظاهر", "On")}
                      />
                      {watermarkVisible && (
                        <div className="px-2.5 pb-1.5 space-y-2">
                          <input
                            type="text"
                            value={watermarkText}
                            onChange={(e) => setWatermarkText(e.target.value)}
                            placeholder={tx("نص مخصص للعلامة المائية…", "Custom watermark text/brand…")}
                            maxLength={40}
                            className="w-full rounded border border-border bg-surface-2 px-2.5 py-1 text-xs font-mono text-text outline-none focus:border-accent"
                            aria-label={tx("نص العلامة المائية", "Custom watermark text")}
                          />
                          <div className="flex items-center justify-between gap-2 text-xs text-muted">
                            <span>{tx("الشفافية", "Opacity")}</span>
                            <input
                              type="range"
                              min={2}
                              max={20}
                              step={1}
                              value={Math.round(watermarkOpacity * 100)}
                              onChange={(e) => setWatermarkOpacity(Number(e.target.value) / 100)}
                              className="w-28 accent-accent cursor-pointer"
                              aria-label={tx("شفافية العلامة المائية", "Watermark opacity")}
                            />
                            <span className="font-mono w-8 text-end">{Math.round(watermarkOpacity * 100)}%</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-text hover:border-accent cursor-pointer">
                              <Upload className="w-3.5 h-3.5 text-accent" />
                              <span>{tx("رفع شعار مخصص", "Upload Custom Logo")}</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleLogoFile}
                                className="hidden"
                                aria-label={tx("رفع شعار مخصص", "Upload Custom Logo")}
                              />
                            </label>
                            {watermarkLogo && (
                              <button
                                type="button"
                                onClick={() => setWatermarkLogo("")}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-down/40 text-down hover:bg-down/10 text-xs"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{tx("مسح الشعار", "Clear Logo")}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Saved Appearance Templates */}
                      <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-2/40 space-y-2">
                        <div className="flex items-center gap-1.5 font-semibold text-text">
                          <Bookmark className="w-3.5 h-3.5 text-accent" />
                          <span>{tx("قوالب المظهر المحفوظة", "Appearance Templates")}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                            placeholder={tx("اسم القالب الجديد…", "New template name…")}
                            className="flex-1 min-w-0 rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!templateName.trim()) return;
                              saveAppearanceTemplate(templateName);
                              setTemplateName("");
                            }}
                            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover"
                          >
                            {tx("حفظ", "Save Template")}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {appearanceTemplates.map((tpl) => (
                            <div
                              key={tpl.id}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => applyAppearanceTemplate(tpl.id)}
                                className="text-text hover:text-accent font-medium"
                              >
                                {tpl.name}
                              </button>
                              {!tpl.builtIn && (
                                <button
                                  type="button"
                                  onClick={() => deleteAppearanceTemplate(tpl.id)}
                                  className="text-muted hover:text-down"
                                  aria-label={`Delete template ${tpl.name}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "trading" && (
                    <div className="space-y-2">
                      <ToggleRow
                        label={tx("خطوط العرض والطلب Bid/Ask", "Bid / Ask Lines")}
                        value={bidAskVisible}
                        onToggle={() => setBidAskVisible(!bidAskVisible)}
                        onLabel={tx("ظاهر", "On")}
                      />
                      <ToggleRow
                        label={tx("شريط الشراء/البيع السريع", "1-Click Buy/Sell Bar")}
                        value={quickTradeVisible}
                        onToggle={() => setQuickTradeVisible(!quickTradeVisible)}
                        onLabel={tx("ظاهر", "On")}
                      />
                      <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text">
                        <span>{tx("الرافعة المالية التجريبية", "Paper Leverage")}</span>
                        <select
                          value={String(paperLeverage)}
                          onChange={(e) => setPaperLeverage(Number(e.target.value))}
                          className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono outline-none"
                          aria-label={tx("الرافعة المالية", "Paper leverage")}
                        >
                          {[1, 2, 3, 5, 10, 20].map((lv) => (
                            <option key={lv} value={lv}>
                              {lv}x
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          chartActionsRef.current?.resetView();
                          setOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                      >
                        <span>{tx("إعادة ضبط العرض", "Reset View")}</span>
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      {drawings.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearDrawings();
                            setOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-surface-2 text-down"
                        >
                          <span>{tx("مسح الرسومات", "Clear drawings")}</span>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {activeTab === "alerts" && (
                    <div className="space-y-2">
                      <ToggleRow
                        label={tx("عرض خطوط التنبيهات على الشارت", "Show Alert Lines on Chart")}
                        value={alertLinesVisible}
                        onToggle={() => setAlertLinesVisible(!alertLinesVisible)}
                        onLabel={tx("ظاهر", "On")}
                      />
                      <ToggleRow
                        label={tx("تنبيه صوتي عند تحقق الشرط", "Alert Sound Notification")}
                        value={alertSoundEnabled}
                        onToggle={() => setAlertSoundEnabled(!alertSoundEnabled)}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          setAlertsModalOpen(true);
                        }}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-accent text-white font-medium hover:bg-accent-hover"
                      >
                        <Bell className="w-3.5 h-3.5" />
                        <span>{tx("إدارة جميع التنبيهات", "Open Alerts Manager")}</span>
                      </button>
                    </div>
                  )}

                  {activeTab === "events" && (
                    <div className="space-y-2">
                      <ToggleRow
                        label={tx("دبابيس المفكرة الاقتصادية (X-Axis)", "Economic Calendar Pins")}
                        value={macroEventsVisible}
                        onToggle={() => setMacroEventsVisible(!macroEventsVisible)}
                      />
                      <ToggleRow
                        label={tx("جلسات ما قبل/بعد السوق (ET)", "Extended Hours Shading")}
                        value={extendedHoursVisible}
                        onToggle={() => setExtendedHoursVisible(!extendedHoursVisible)}
                      />
                      <ToggleRow
                        label={tx("فواصل الجلسات (UTC)", "Session Breaks")}
                        value={sessionBreaksVisible}
                        onToggle={() => setSessionBreaksVisible(!sessionBreaksVisible)}
                      />
                      <ToggleRow
                        label={tx("مناطق السيولة والكيلزون", "ICT Killzones")}
                        value={killzonesVisible}
                        onToggle={() => setKillzonesVisible(!killzonesVisible)}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-border bg-surface-2/60 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    resetChartSettings();
                    setOpen(false);
                  }}
                  title={tx("استعادة الإعدادات الافتراضية", "Restore defaults")}
                  className="px-3 py-1.5 rounded-lg border border-border bg-surface text-muted hover:text-text transition-colors"
                >
                  {tx("استعادة الإعدادات الافتراضية", "Reset Defaults")}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReplayMode(!replayMode);
                      setOpen(false);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface text-text hover:border-accent"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{replayMode ? tx("إيقاف الإعادة", "Exit Replay") : tx("وضع الإعادة", "Replay Mode")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-accent text-white font-medium hover:bg-accent-hover"
                  >
                    {tx("تم", "Done")}
                  </button>
                </div>
              </div>
        </>
      )}
    </div>
  );
};

const DATE_RANGES: Array<{ label: string; days: number }> = [
  { label: "1D", days: 1 },
  { label: "5D", days: 5 },
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  { label: "6M", days: 180 },
  { label: "YTD", days: -2 },
  { label: "1Y", days: 365 },
  { label: "ALL", days: 0 },
];

export const ScaleControlsStrip: React.FC = () => {
  const {
    priceScaleMode,
    setPriceScaleMode,
    priceInverted,
    setPriceInverted,
    scalePriceOnly,
    setScalePriceOnly,
    priceToBarLocked,
    setPriceToBarLocked,
  } = useChartStore();
  const { tx } = useLocale();

  const btnCls = (active: boolean) =>
    `px-1.5 py-0.5 rounded font-mono text-xs transition-colors ${
      active ? "bg-accent text-white" : "text-muted hover:text-text hover:bg-surface"
    }`;

  return (
    <div
      className="pointer-events-auto hidden md:flex items-center gap-0.5 px-2 py-1 rounded-full liquid-pill text-xs shrink-0"
      role="group"
      aria-label={tx("أدوات مقياس السعر السريعة", "Quick price scale controls")}
    >
      <button
        type="button"
        onClick={() => {
          setScalePriceOnly(!scalePriceOnly);
          if (priceToBarLocked) setPriceToBarLocked(false);
        }}
        className={btnCls(scalePriceOnly && !priceToBarLocked)}
        title={tx("تحجيم تلقائي للشموع الظاهرة", "Auto-fit visible price scale")}
      >
        Auto
      </button>
      <button
        type="button"
        onClick={() => setPriceScaleMode(priceScaleMode === "logarithm" ? "normal" : "logarithm")}
        className={btnCls(priceScaleMode === "logarithm")}
        title={tx("مقياس لوغاريتمي", "Logarithmic scale")}
      >
        Log
      </button>
      <button
        type="button"
        onClick={() => setPriceScaleMode(priceScaleMode === "percentage" ? "normal" : "percentage")}
        className={btnCls(priceScaleMode === "percentage")}
        title={tx("مقياس النسبة المئوية", "Percentage scale")}
      >
        %
      </button>
      <button
        type="button"
        onClick={() => setPriceInverted(!priceInverted)}
        className={btnCls(priceInverted)}
        title={tx("عكس المحور السعري (Alt+I)", "Invert price scale (Alt+I)")}
      >
        Inv
      </button>
      <button
        type="button"
        onClick={() => setPriceToBarLocked(!priceToBarLocked)}
        className={btnCls(priceToBarLocked)}
        title={tx("قفل نسبة السعر إلى الشمعة", "Lock price-to-bar ratio")}
      >
        Lock
      </button>
    </div>
  );
};

export const DateRangeBar: React.FC<{ onOpenGoToDate?: () => void }> = ({ onOpenGoToDate }) => {
  const { chartActionsRef, mobileDateRangeOpen, setMobileDateRangeOpen } = useChartStore();
  const { dir, tx } = useLocale();
  const [activeLabel, setActiveLabel] = React.useState<string | null>(null);

  const applyRange = (label: string, days: number) => {
    setActiveLabel(label);
    let effectiveDays = days;
    if (days === -2) {
      const now = new Date();
      const jan1 = Date.UTC(now.getUTCFullYear(), 0, 1);
      effectiveDays = Math.max(1, Math.ceil((Date.now() - jan1) / 86_400_000));
    }
    chartActionsRef.current?.zoomToRangeDays?.(effectiveDays);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setMobileDateRangeOpen(true)}
        className="pointer-events-auto flex xl:hidden items-center gap-1.5 px-2.5 py-1 min-h-8 rounded-full liquid-pill text-xs text-muted hover:text-text"
        aria-label={tx("نطاق التاريخ السريع", "Quick date range")}
      >
        <Calendar className="w-3.5 h-3.5 text-accent" />
        <span className="font-mono">{activeLabel ?? tx("نطاق التاريخ", "Range")}</span>
      </button>

      <MobileBottomSheet
        open={mobileDateRangeOpen}
        onClose={() => setMobileDateRangeOpen(false)}
        title={tx("نطاق التاريخ السريع", "Quick Date Range")}
        testId="mobile-date-range-sheet"
        dir={dir}
      >
        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-4 gap-2">
            {DATE_RANGES.map((r) => (
              <button
                key={`mob-${r.label}`}
                type="button"
                onClick={() => {
                  applyRange(r.label, r.days);
                  setMobileDateRangeOpen(false);
                }}
                className={`min-h-11 rounded-xl border font-mono font-semibold transition-colors ${
                  activeLabel === r.label
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-surface-2 text-text hover:border-accent"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {onOpenGoToDate && (
            <button
              type="button"
              onClick={() => {
                setMobileDateRangeOpen(false);
                onOpenGoToDate();
              }}
              className="w-full min-h-11 rounded-xl border border-border bg-surface-2 text-text font-medium flex items-center justify-center gap-2 hover:border-accent"
            >
              <Calendar className="w-4 h-4 text-accent" />
              <span>{tx("الانتقال إلى تاريخ محدد…", "Go to specific date…")}</span>
            </button>
          )}
        </div>
      </MobileBottomSheet>

      <div
        className="pointer-events-auto hidden xl:flex items-center gap-0.5 px-2 py-1 rounded-full liquid-pill text-xs text-muted"
        aria-label={tx("نطاق التاريخ السريع", "Quick date range")}
      >
        {DATE_RANGES.map((r) => (
          <button
            key={r.label}
            type="button"
            onClick={() => applyRange(r.label, r.days)}
            className={`px-1.5 py-0.5 rounded font-mono transition-colors ${
              activeLabel === r.label
                ? "bg-accent text-white"
                : "hover:text-text hover:bg-surface"
            }`}
          >
            {r.label}
          </button>
        ))}
        {onOpenGoToDate && (
          <button
            type="button"
            onClick={onOpenGoToDate}
            className="ms-1 ps-1.5 border-s border-border flex items-center gap-1 px-1.5 py-0.5 rounded hover:text-text hover:bg-surface"
            title={tx("الانتقال إلى تاريخ (Alt+G)", "Go to date (Alt+G)")}
            aria-label={tx("الانتقال إلى تاريخ", "Go to date")}
          >
            <Calendar className="w-3 h-3" />
            <span className="font-mono">{tx("تاريخ", "Date")}</span>
          </button>
        )}
      </div>
    </>
  );
};
