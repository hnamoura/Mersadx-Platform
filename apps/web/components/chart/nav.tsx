"use client";

import * as React from "react";
import { useChartStore, type PriceScaleMode } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { INDICATOR_DEFS, getIndicatorName } from "@/lib/indicators";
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
  const { tx } = useLocale();

  return (
    <div className="absolute bottom-2 end-2 flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-lg z-20">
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
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.scrollRight()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("تمرير لليمين", "Scroll right")}
        aria-label={tx("تمرير لليمين", "Scroll right")}
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => chartActionsRef.current?.resetView()}
        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
        title={tx("إعادة ضبط", "Reset view")}
        aria-label={tx("إعادة ضبط", "Reset view")}
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
      <select
        className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
        value={splitLayout}
        onChange={(e) => setSplitLayout(e.target.value as any)}
        aria-label={tx("تقسيم الشاشة", "Split layout")}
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
    toggleCustomScript,
    removeCustomScriptFromChart,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const [expanded, setExpanded] = React.useState(false);

  const totalCount = activeIndicators.length + customScripts.length;

  return (
    <div
      className="absolute top-2 start-2 flex flex-col gap-1 z-20 max-w-xs"
      aria-label={tx("دليل المؤشرات", "Indicators legend")}
    >
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-md">
        <button
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-1.5 hover:text-text transition-colors"
        >
          <span className="font-semibold">{tx("مؤشرات نشطة", "Active Indicators")}</span>
          <span className="font-medium font-mono text-accent">{totalCount}</span>
        </button>
        <button
          onClick={() => setLegendVisible(!legendVisible)}
          className="ms-1 w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text transition-colors"
          title={tx("إظهار/إخفاء القيم", "Toggle legend")}
          aria-label={tx("إظهار/إخفاء القيم", "Toggle legend")}
        >
          {legendVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
        </button>
      </div>
      {expanded && totalCount > 0 && (
        <div className="flex flex-wrap gap-1 p-1.5 rounded-lg border border-border bg-surface/95 backdrop-blur shadow-lg">
          {activeIndicators.map((inst) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            const title = def ? getIndicatorName(def, locale) : inst.defId;
            return (
              <div
                key={inst.id}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-surface-2 border border-border text-[11px]"
                title={title}
              >
                <button
                  onClick={() => toggleIndicator(inst.id)}
                  className="text-muted hover:text-text"
                  aria-label={tx("تبديل ظهور المؤشر", "Toggle indicator visibility")}
                >
                  {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <span className="text-text font-mono">{def?.abbr ?? inst.defId}</span>
                <button
                  onClick={() => removeIndicator(inst.id)}
                  className="text-muted hover:text-down"
                  aria-label={tx("إزالة المؤشر", "Remove indicator")}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
          {customScripts.map((scr) => (
            <div
              key={scr.id}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-accent/10 border border-accent/40 text-[11px]"
              title={scr.title}
            >
              <button
                onClick={() => toggleCustomScript(scr.id)}
                className="text-accent hover:text-text"
                aria-label={tx("تبديل ظهور السكربت", "Toggle script visibility")}
              >
                {scr.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              </button>
              <span className="text-text font-mono truncate max-w-24">{scr.title}</span>
              <button
                onClick={() => removeCustomScriptFromChart(scr.id)}
                className="text-muted hover:text-down"
                aria-label={tx("إزالة السكربت", "Remove script")}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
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
  const { tx } = useLocale();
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
      <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface-2/95 backdrop-blur text-xs text-muted shadow-md">
        <span>{tx("مقارنة", "Compare")}</span>
        {symbols.map((s) => (
          <span
            key={s}
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface text-xs text-muted"
          >
            <span className="text-[10px] font-medium font-mono text-text">{s}</span>
            <button
              onClick={() => onRemove(s)}
              className="ms-1 w-4 h-4 rounded flex items-center justify-center text-muted hover:bg-red-500 hover:text-white"
              title={tx("إزالة", "Remove")}
              aria-label={tx(`إزالة ${s}`, `Remove ${s}`)}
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
              aria-label={tx("إضافة رمز مقارنة", "Add compare symbol")}
            />
            <button
              onClick={handleAdd}
              className="w-5 h-5 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
              title={tx("إضافة", "Add")}
              aria-label={tx("إضافة", "Add")}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        )}
        {symbols.length < (maxSymbols || 3) && !expanded && (
          <button
            className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={() => setExpanded(true)}
            title={tx("إضافة مقارنة", "Add comparison")}
            aria-label={tx("إضافة رمز للمقارنة", "Add comparison symbol")}
          >
            <Plus className="w-3 h-3" />
          </button>
        )}
        {symbols.length >= (maxSymbols || 3) && (
          <span className="text-[10px] text-muted">{tx("الحد الأقصى", "Max")}</span>
        )}
      </div>
    </div>
  );
};

export const ChartSettingsGear: React.FC = () => {
  const {
    theme,
    setTheme,
    replayMode,
    setReplayMode,
    gridVisible,
    setGridVisible,
    gridStyle,
    setGridStyle,
    gridOpacity,
    setGridOpacity,
    crosshairVisible,
    setCrosshairVisible,
    watermarkVisible,
    setWatermarkVisible,
    countdownVisible,
    setCountdownVisible,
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

  return (
    <div className="absolute bottom-2 start-2 z-20">
      {open && (
        <div className="mb-2 w-60 rounded-lg border border-border bg-surface/95 backdrop-blur p-2 shadow-xl space-y-1 text-xs">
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
                className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono hover:border-accent"
              >
                {gridStyle === "solid" ? tx("متصل", "Solid") : tx("متقطع", "Dashed")}
              </button>
              <select
                value={String(gridOpacity)}
                onChange={(e) => setGridOpacity(Number(e.target.value))}
                aria-label={tx("شفافية الشبكة", "Grid opacity")}
                className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono outline-none"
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
            onClick={() => setLegendVisible(!legendVisible)}
            className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-2 text-text"
          >
            <span>{tx("شريط القيم", "OHLC Legend")}</span>
            <span className={legendVisible ? "text-accent font-mono" : "text-muted font-mono"}>
              {legendVisible ? tx("ظاهر", "On") : tx("مخفي", "Off")}
            </span>
          </button>
          <div className="flex items-center justify-between px-2 py-1 text-text">
            <span>{tx("مقياس السعر", "Price Scale")}</span>
            <select
              value={priceScaleMode}
              onChange={(e) => setPriceScaleMode(e.target.value as PriceScaleMode)}
              aria-label={tx("مقياس السعر", "Price scale mode")}
              className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] text-text outline-none"
            >
              <option value="normal">{tx("عادي", "Normal")}</option>
              <option value="logarithm">{tx("لوغاريتمي", "Log")}</option>
              <option value="percentage">{tx("نسبة %", "Percent")}</option>
            </select>
          </div>
          <div className="flex items-center justify-between px-2 py-1 text-text">
            <span>{tx("ألوان الشموع", "Candles")}</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={candleUpColor || (theme === "dark" ? "#22c55e" : "#15803d")}
                onChange={(e) => setCandleColors(e.target.value, candleDownColor)}
                className="w-5 h-5 rounded border border-border bg-surface-2 cursor-pointer"
                title={tx("شمعة صاعدة", "Bullish candle")}
                aria-label={tx("لون الشمعة الصاعدة", "Bullish candle color")}
              />
              <input
                type="color"
                value={candleDownColor || (theme === "dark" ? "#ef4444" : "#b91c1c")}
                onChange={(e) => setCandleColors(candleUpColor, e.target.value)}
                className="w-5 h-5 rounded border border-border bg-surface-2 cursor-pointer"
                title={tx("شمعة هابطة", "Bearish candle")}
                aria-label={tx("لون الشمعة الهابطة", "Bearish candle color")}
              />
              {(candleUpColor || candleDownColor) && (
                <button
                  type="button"
                  onClick={() => resetCandleColors()}
                  className="text-[10px] text-accent hover:underline"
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
