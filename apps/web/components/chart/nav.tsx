"use client";

import * as React from "react";
import { parseSymbolDescriptor } from "@mersadx/shared";
import { useChartStore, type CustomChartScript } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { INDICATOR_DEFS, getIndicatorName } from "@/lib/indicators";
import { ScriptInputsForm } from "@/components/scripting/ScriptInputsForm";
import { resolveScriptInputValues } from "@/lib/scripting/inputs";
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
  Calendar,
  X,
  ArrowUpDown,
  Code2,
  RotateCcw,
  Crosshair,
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

export const ChartNav: React.FC<{ onOpenGoToDate?: () => void }> = ({ onOpenGoToDate }) => {
  const { chartActionsRef } = useChartStore();
  const { tx } = useLocale();

  return (
    <div className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-full liquid-pill text-xs text-muted">
      <button
        onClick={() => chartActionsRef.current?.zoomOut()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تصغير", "Zoom out")}
        aria-label={tx("تصغير", "Zoom out")}
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.zoomIn()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تكبير", "Zoom in")}
        aria-label={tx("تكبير", "Zoom in")}
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.scrollLeft()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تمرير لليسار", "Scroll left")}
        aria-label={tx("تمرير لليسار", "Scroll left")}
      >
        <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.scrollRight()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تمرير لليمين", "Scroll right")}
        aria-label={tx("تمرير لليمين", "Scroll right")}
      >
        <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
      </button>
      <button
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
  const { locale, tx } = useLocale();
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
          className={`${btnSize} flex items-center justify-center text-accent hover:text-text`}
          aria-label={tx("تبديل ظهور السكربت", "Toggle script visibility")}
        >
          {scr.visible ? <Eye className={iconSize} /> : <EyeOff className={iconSize} />}
        </button>
        <button
          type="button"
          onClick={() => handleToggleScriptPopover(scr)}
          className="text-text font-mono truncate max-w-24 hover:text-accent px-0.5"
          title={tx("مدخلات السكربت", "Script inputs")}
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
        <div className="hidden lg:flex items-center gap-1 overflow-x-auto no-scrollbar max-w-md">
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
        <div
          className={`${
            inline ? "absolute top-full start-0 mt-1 w-80 z-30" : ""
          } flex flex-wrap gap-1 p-2 rounded-lg border border-border bg-surface/95 backdrop-blur shadow-lg`}
        >
          {activeIndicators.map((inst) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            const firstNum = def?.params.find((p) => p.type === "number");
            const paramVal = firstNum ? inst.params[firstNum.key] ?? firstNum.default : undefined;
            const title = def ? getIndicatorName(def, locale) : inst.defId;
            return (
              <div
                key={inst.id}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-surface-2 border border-border text-xs"
                title={title}
              >
                <button
                  type="button"
                  onClick={() => toggleIndicator(inst.id)}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-text"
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
                  className="text-text font-mono hover:text-accent"
                >
                  {def?.abbr ?? inst.defId}
                  {paramVal !== undefined ? ` (${paramVal})` : ""}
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
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeIndicator(inst.id)}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                  aria-label={tx("إزالة المؤشر", "Remove indicator")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {customScripts.map((scr, idx) => renderCustomScriptChip(scr, idx, false))}
        </div>
      )}
      {activePopoverScript && (
        <div
          className={`${
            inline ? "absolute top-full start-0 mt-1" : "mt-1"
          } w-72 max-w-[calc(100vw-2rem)] z-40 rounded-lg border border-border bg-surface/95 backdrop-blur p-3 shadow-xl space-y-2.5`}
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
          {activePopoverScript.scriptKind !== "tool" && (
            <label className="flex items-center justify-between gap-2 text-xs text-text cursor-pointer">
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
              <div className="max-h-64 overflow-y-auto pe-1">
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
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text"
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
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 text-xs"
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
        </div>
      )}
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
          } flex flex-wrap items-center gap-1 w-64 px-2 py-1.5 rounded-lg border border-border bg-surface/95 backdrop-blur shadow-lg`}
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
    countdownVisible,
    setCountdownVisible,
    showDrawingPriceOnYAxis,
    setShowDrawingPriceOnYAxis,
    prevCloseVisible,
    setPrevCloseVisible,
    extendedHoursVisible,
    setExtendedHoursVisible,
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
    resetChartSettings,
    clearDrawings,
    drawings,
    chartActionsRef,
  } = useChartStore();
  const { tx } = useLocale();
  const [open, setOpen] = React.useState(false);
  const gearRef = React.useRef<HTMLDivElement>(null);
  const closeGear = React.useCallback(() => setOpen(false), []);
  useDismissOnEscapeAndOutside(open, closeGear, gearRef);

  return (
    <div ref={gearRef} className="pointer-events-auto relative z-20">
      {open && (
        <div className="absolute bottom-full start-0 mb-2 w-72 max-h-[75vh] overflow-y-auto rounded-xl liquid-panel p-2 space-y-1 text-xs z-30">
          <div className="flex items-center justify-between px-2 py-1 text-text gap-2">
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
            onClick={() => {
              setTheme(theme === "dark" ? "light" : "dark");
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{theme === "dark" ? tx("الوضع النهاري", "Light mode") : tx("الوضع الليلي", "Dark mode")}</span>
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => setGridVisible(!gridVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("خطوط الشبكة", "Grid lines")}</span>
            <span className={gridVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {gridVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          {gridVisible && (
            <div className="flex items-center justify-between px-2 py-1 text-text gap-2">
              <button
                type="button"
                onClick={() => setGridStyle(gridStyle === "solid" ? "dashed" : "solid")}
                className="rounded border border-border bg-surface-2 px-2 py-0.5 text-xs font-mono hover:border-accent"
              >
                {gridStyle === "solid" ? tx("متصل", "Solid") : tx("متقطع", "Dashed")}
              </button>
              <select
                value={String(gridOpacity)}
                onChange={(e) => setGridOpacity(Number(e.target.value))}
                aria-label={tx("شفافية الشبكة", "Grid opacity")}
                className="rounded border border-border bg-surface-2 px-2 py-0.5 text-xs font-mono outline-none"
              >
                <option value="0.25">25%</option>
                <option value="0.5">50%</option>
                <option value="1">100%</option>
              </select>
            </div>
          )}
          <button
            onClick={() => setCrosshairVisible(!crosshairVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("المؤشر المتقاطع", "Crosshair")}</span>
            <span className={crosshairVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {crosshairVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            onClick={() => setWatermarkVisible(!watermarkVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("العلامة المائية للرمز", "Watermark")}</span>
            <span className={watermarkVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {watermarkVisible ? tx("ظاهر", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          {watermarkVisible && (
            <div className="px-2 pb-1.5 space-y-1.5">
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder={tx("نص مخصص للعلامة المائية…", "Custom watermark text/brand…")}
                maxLength={40}
                className="w-full rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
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
                  className="w-24 accent-accent cursor-pointer"
                  aria-label={tx("شفافية العلامة المائية", "Watermark opacity")}
                />
                <span className="font-mono w-8 text-end">{Math.round(watermarkOpacity * 100)}%</span>
              </div>
            </div>
          )}
          <div className="px-2 py-1 space-y-1 text-text">
            <div className="flex items-center justify-between">
              <span>{tx("نمط السطح", "Surface Style")}</span>
            </div>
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
                  className={`px-1.5 py-1 rounded border text-xs transition-colors ${
                    surfaceStyle === mode.id
                      ? "bg-accent border-accent text-white"
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                >
                  {tx(mode.ar, mode.en)}
                </button>
              ))}
            </div>
          </div>
          <div className="px-2 py-1 space-y-1 text-text">
            <div className="flex items-center justify-between">
              <span>{tx("ثيم الشارت", "Canvas Theme")}</span>
            </div>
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
                  className={`px-1.5 py-0.5 rounded border text-xs transition-colors ${
                    chartThemePreset === preset.id
                      ? "bg-accent border-accent text-white"
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                >
                  {tx(preset.ar, preset.en)}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() => setCountdownVisible(!countdownVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("مؤقت إغلاق الشمعة", "Bar Countdown")}</span>
            <span className={countdownVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {countdownVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            onClick={() => setPrevCloseVisible(!prevCloseVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("خط إغلاق الأمس", "Prev Day Close")}</span>
            <span className={prevCloseVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {prevCloseVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            onClick={() => setExtendedHoursVisible(!extendedHoursVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("جلسات ما قبل/بعد السوق (ET)", "Extended Hours Shading")}</span>
            <span className={extendedHoursVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {extendedHoursVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-text gap-2">
            <span>{tx("حجم صندوق رينكو", "Renko Box Size")}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRenkoBoxSize(0)}
                className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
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
                className="w-16 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-mono text-text outline-none"
                aria-label={tx("حجم صندوق رينكو", "Renko fixed box size")}
              />
            </div>
          </div>
          <button
            onClick={() => setSessionBreaksVisible(!sessionBreaksVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("فواصل الجلسات (UTC)", "Session Breaks")}</span>
            <span className={sessionBreaksVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {sessionBreaksVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            onClick={() => setKillzonesVisible(!killzonesVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("مناطق السيولة والكيـلزون", "ICT Killzones")}</span>
            <span className={killzonesVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {killzonesVisible ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            onClick={() => setLegendVisible(!legendVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("شريط القيم", "OHLC Legend")}</span>
            <span className={legendVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {legendVisible ? tx("ظاهر", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowDrawingPriceOnYAxis(!showDrawingPriceOnYAxis)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("أسعار الرسومات على المحور Y", "Show Drawing Prices on Y-Axis")}</span>
            <span className={showDrawingPriceOnYAxis ? "text-accent font-mono" : "text-muted font-mono"}>
              {showDrawingPriceOnYAxis ? tx("مفعّل", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-text gap-1">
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
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                >
                  {tx(item.ar, item.en)}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPriceInverted(!priceInverted)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("عكس مقياس السعر (Alt+I)", "Invert Scale (Alt+I)")}</span>
            <span className={priceInverted ? "text-accent font-mono" : "text-muted font-mono"}>
              {priceInverted ? tx("معكوس", "On") : tx("عادي", "Off")}
            </span>
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-text gap-1">
            <span>{tx("موقع محور السعر", "Price Axis")}</span>
            <div className="flex items-center gap-1">
              {(["right", "left"] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPriceAxisPosition(pos)}
                  className={`px-2 py-0.5 rounded border text-xs font-medium ${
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
          <button
            type="button"
            onClick={() => setScalePriceOnly(!scalePriceOnly)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("تحجيم السعر فقط", "Scale Price Only")}</span>
            <span className={scalePriceOnly ? "text-accent font-mono" : "text-muted font-mono"}>
              {scalePriceOnly ? tx("مفعّل", "On") : tx("كامل", "Off")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setPriceToBarLocked(!priceToBarLocked)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("قفل نسبة السعر للبار", "Lock Price-to-Bar Ratio")}</span>
            <span className={priceToBarLocked ? "text-accent font-mono" : "text-muted font-mono"}>
              {priceToBarLocked ? tx("مقفل", "Locked") : tx("تلقائي", "Off")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setBidAskVisible(!bidAskVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("خطوط العرض والطلب Bid/Ask", "Bid / Ask Lines")}</span>
            <span className={bidAskVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {bidAskVisible ? tx("ظاهر", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setVolumeOverlay(!volumeOverlay)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("الحجم على الشارت الرئيسي", "Volume on Price Chart")}</span>
            <span className={volumeOverlay ? "text-accent font-mono" : "text-muted font-mono"}>
              {volumeOverlay ? tx("مفعّل", "On") : tx("منفصل", "Off")}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setLockTerminalRails(!lockTerminalRails)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("تثبيت أشرطة المنصة (يسار/يمين)", "Lock Terminal Rails (LTR)")}</span>
            <span className={lockTerminalRails ? "text-accent font-mono" : "text-muted font-mono"}>
              {lockTerminalRails ? tx("مُثبّت", "Locked") : tx("تلقائي", "Auto")}
            </span>
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-text">
            <span>{tx("ألوان الشموع", "Candles")}</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={candleUpColor || (theme === "dark" ? "#22c55e" : "#15803d")}
                onChange={(e) => setCandleColors(e.target.value, candleDownColor)}
                className="w-6 h-6 rounded border border-border bg-surface-2 cursor-pointer"
                title={tx("شمعة صاعدة", "Bullish candle")}
                aria-label={tx("لون الشمعة الصاعدة", "Bullish candle color")}
              />
              <input
                type="color"
                value={candleDownColor || (theme === "dark" ? "#ef4444" : "#b91c1c")}
                onChange={(e) => setCandleColors(candleUpColor, e.target.value)}
                className="w-6 h-6 rounded border border-border bg-surface-2 cursor-pointer"
                title={tx("شمعة هابطة", "Bearish candle")}
                aria-label={tx("لون الشمعة الهابطة", "Bearish candle color")}
              />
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
          <button
            onClick={() => {
              setReplayMode(!replayMode);
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{replayMode ? tx("إيقاف الإعادة", "Exit Replay") : tx("وضع الإعادة", "Replay Mode")}</span>
            <Play className="w-3.5 h-3.5" />
          </button>
          {drawings.length > 0 && (
            <button
              onClick={() => {
                clearDrawings();
                setOpen(false);
              }}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-down"
            >
              <span>{tx("مسح الرسومات", "Clear drawings")}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => {
              chartActionsRef.current?.resetView();
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("إعادة ضبط العرض", "Reset View")}</span>
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              resetChartSettings();
              setOpen(false);
            }}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-muted hover:text-text border-t border-border mt-1 pt-1.5"
          >
            <span>{tx("استعادة الإعدادات الافتراضية", "Reset Defaults")}</span>
          </button>
        </div>
      )}
      <button
        onClick={() => setOpen((p) => !p)}
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text shadow-md"
        title={tx("الإعدادات", "Settings")}
        aria-label={tx("إعدادات الشارت", "Chart settings")}
      >
        <Settings className="w-4 h-4" />
      </button>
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
  const { chartActionsRef } = useChartStore();
  const { tx } = useLocale();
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
  );
};
