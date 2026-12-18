"use client";

import * as React from "react";
import { useChartStore, ELLIOTT_DEGREES, type Drawing } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { getDrawingToolMeta } from "@/lib/drawing-catalog";
import { computePositionSizing, formatDrawingPrice } from "@/lib/drawing-pro";
import { formatAssetPrice } from "@mersadx/shared";
import {
  X,
  Palette,
  Type,
  Crosshair,
  Eye,
  Lock,
  Unlock,
  Copy,
  Trash2,
  CheckCircle2,
  Send,
  BellPlus,
} from "lucide-react";

type ModalTab = "style" | "text" | "coordinates" | "visibility";

const SWATCH_COLORS = [
  "#7c3aed",
  "#3b82f6",
  "#06b6d4",
  "#22c55e",
  "#f59e0b",
  "#ef4444",
  "#ec4899",
  "#e2e8f0",
];

function toDatetimeLocalValue(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return "";
  try {
    const offset = new Date(ts).getTimezoneOffset() * 60_000;
    return new Date(ts - offset).toISOString().slice(0, 16);
  } catch {
    return "";
  }
}

export const DrawingPropertiesModal: React.FC = () => {
  const {
    drawings,
    drawingGroups,
    selectedDrawingId,
    drawingPropertiesModalOpen,
    setDrawingPropertiesModalOpen,
    updateDrawing,
    cloneDrawing,
    removeDrawing,
    toggleDrawing,
    saveDrawingAsDefault,
    drawingTemplates,
    saveDrawingTemplate,
    deleteDrawingTemplate,
    showDrawingPriceOnYAxis,
    symbol: activeSymbol,
    paperAccount,
    placePaperOrder,
    chartActionsRef,
    setPrefillSymbol,
    setPrefillDrawingId,
    setPrefillAlertPrice,
    setAlertsModalOpen,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { add: addToast } = useToast();

  const [tab, setTab] = React.useState<ModalTab>("style");
  const [tplName, setTplName] = React.useState("");

  const drawing = React.useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) ?? null,
    [drawings, selectedDrawingId]
  );

  React.useEffect(() => {
    if (!drawingPropertiesModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawingPropertiesModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawingPropertiesModalOpen, setDrawingPropertiesModalOpen]);

  const pts = React.useMemo(
    () =>
      drawing && Array.isArray(drawing.points) && typeof drawing.points[0] === "object"
        ? (drawing.points as Array<{ timestamp: number; value: number; dataIndex?: number }>)
        : [],
    [drawing]
  );

  const isPosition = drawing?.tool === "long-short";

  const positionSizing = React.useMemo(() => {
    if (!drawing || !isPosition || pts.length < 2) return null;
    const entry = Number(pts[0]?.value ?? 0);
    const tp = Number(pts[1]?.value ?? 0);
    const isLong = tp >= entry;
    const sl =
      pts[2] && Number.isFinite(Number(pts[2].value))
        ? Number(pts[2].value)
        : isLong
          ? entry - Math.abs(tp - entry) * 0.5
          : entry + Math.abs(tp - entry) * 0.5;
    return computePositionSizing({
      entry,
      tp,
      sl,
      accountBalance: drawing.accountSize ?? paperAccount.balance,
      riskPct: drawing.riskPct ?? 1,
      side: isLong ? "long" : "short",
    });
  }, [drawing, isPosition, pts, paperAccount.balance]);

  if (!drawingPropertiesModalOpen || !drawing) return null;

  const meta = getDrawingToolMeta(drawing.tool);
  const drawSymbol = drawing.symbol || activeSymbol;

  const hasFill =
    drawing.tool === "rectangle" ||
    drawing.tool === "circle" ||
    drawing.tool === "ellipse" ||
    drawing.tool === "triangle" ||
    drawing.tool === "parallel-channel" ||
    drawing.tool === "price-channel" ||
    drawing.tool === "regression-channel" ||
    drawing.tool === "disjoint-channel" ||
    drawing.tool === "flat-channel" ||
    drawing.tool === "callout";

  const hasArrows =
    drawing.tool === "trendline" ||
    drawing.tool === "extended-line" ||
    drawing.tool === "horizontal-ray" ||
    drawing.tool === "vertical-ray" ||
    drawing.tool === "info-line";

  const hasMidline =
    drawing.tool === "rectangle" ||
    drawing.tool === "flat-channel" ||
    drawing.tool === "parallel-channel" ||
    drawing.tool === "price-channel" ||
    drawing.tool === "regression-channel" ||
    drawing.tool === "disjoint-channel";

  const hasStats =
    drawing.tool === "trendline" ||
    drawing.tool === "extended-line" ||
    drawing.tool === "info-line" ||
    drawing.tool === "parallel-channel" ||
    drawing.tool === "price-channel" ||
    drawing.tool === "regression-channel" ||
    drawing.tool === "rectangle" ||
    drawing.tool === "flat-channel";

  const isFib = drawing.tool === "fib-retracement" || drawing.tool === "fib-extension";

  const handleSendToPaperTrade = () => {
    if (!positionSizing) return;
    const snapBars = chartActionsRef.current?.getSnapshot?.()?.bars;
    const lastPrice = snapBars?.[snapBars.length - 1]?.close ?? positionSizing.entry;
    const nearMarket =
      lastPrice > 0 && Math.abs(positionSizing.entry - lastPrice) / lastPrice < 0.0015;
    const qty = Number(
      positionSizing.qty.toFixed(positionSizing.entry >= 100 ? 4 : 2)
    );
    if (qty <= 0) return;
    placePaperOrder({
      symbol: drawSymbol,
      side: positionSizing.isLong ? "buy" : "sell",
      orderType: nearMarket ? "market" : "limit",
      qty,
      marketPrice: lastPrice,
      limitPrice: nearMarket ? undefined : positionSizing.entry,
      sl: positionSizing.sl,
      tp: positionSizing.tp,
      note: drawing.label?.trim() || `${positionSizing.isLong ? "Long" : "Short"} Drawing 1:${positionSizing.rr.toFixed(2)}`,
    });
    addToast({
      title: tx("تم إرسال الصفقة للتداول التجريبي", "Sent to Paper Trade"),
      description: `${positionSizing.isLong ? "LONG" : "SHORT"} ${drawSymbol} · Qty ${qty} @ ${formatAssetPrice(positionSizing.entry, drawSymbol)}`,
      type: "success",
      duration: 3000,
    });
  };

  const handleAddAlertOnLine = () => {
    const pVal = pts[0]?.value;
    setPrefillSymbol(drawSymbol);
    setPrefillDrawingId(drawing.id);
    if (typeof pVal === "number" && Number.isFinite(pVal)) {
      setPrefillAlertPrice(pVal);
    }
    setDrawingPropertiesModalOpen(false);
    setAlertsModalOpen(true);
  };

  const effectiveYAxisMode: "default" | "on" | "off" =
    drawing.showPriceOnYAxis === undefined
      ? "default"
      : drawing.showPriceOnYAxis
        ? "on"
        : "off";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx("خصائص الرسم", "Drawing Properties")}
      onClick={() => setDrawingPropertiesModalOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface-2/60">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/20"
              style={{ backgroundColor: drawing.color || "#7c3aed" }}
            />
            <h2 className="font-semibold text-sm text-text truncate">
              {tx(meta.ar, meta.en)}
            </h2>
            {drawing.label && (
              <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-mono text-xs truncate max-w-[140px]">
                {drawing.label}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleAddAlertOnLine}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-surface hover:border-accent text-text transition-colors"
              title={tx("إضافة تنبيه على هذا الخط", "Add Alert on Line")}
            >
              <BellPlus className="w-3.5 h-3.5 text-accent" />
              <span className="hidden sm:inline">{tx("تنبيه", "Alert")}</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawingPropertiesModalOpen(false)}
              className="p-1.5 rounded-md text-muted hover:text-text hover:bg-surface-2"
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-4 border-b border-border bg-surface-2/30">
          {(
            [
              { id: "style", icon: Palette, ar: "التنسيق", en: "Style" },
              { id: "text", icon: Type, ar: "النص", en: "Text" },
              { id: "coordinates", icon: Crosshair, ar: "الإحداثيات", en: "Coordinates" },
              { id: "visibility", icon: Eye, ar: "الظهور", en: "Visibility" },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-b-2 transition-colors ${
                  active
                    ? "border-accent text-accent bg-accent/5"
                    : "border-transparent text-muted hover:text-text"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tx(item.ar, item.en)}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 max-h-[62vh] overflow-y-auto space-y-4">
          {tab === "style" && (
            <>
              {/* Color & Stroke */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-muted font-medium">{tx("اللون والسماكة", "Color & Stroke")}</span>
                  <div className="flex items-center gap-1.5">
                    {SWATCH_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateDrawing(drawing.id, { color: c })}
                        className={`w-5 h-5 rounded-full border transition-transform ${
                          drawing.color === c ? "border-text scale-110" : "border-border"
                        }`}
                        style={{ backgroundColor: c }}
                        aria-label={`Color ${c}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={drawing.color || "#7c3aed"}
                      onChange={(e) => updateDrawing(drawing.id, { color: e.target.value })}
                      className="w-6 h-6 rounded border border-border bg-surface-2 cursor-pointer"
                      aria-label={tx("لون مخصص", "Custom color")}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5">
                    <span className="text-muted">{tx("السماكة", "Width")}</span>
                    <select
                      value={drawing.lineWidth ?? 1.5}
                      onChange={(e) => updateDrawing(drawing.id, { lineWidth: Number(e.target.value) })}
                      className="bg-transparent font-mono text-text outline-none"
                    >
                      <option value={1}>1px</option>
                      <option value={1.5}>1.5px</option>
                      <option value={2}>2px</option>
                      <option value={3}>3px</option>
                      <option value={4}>4px</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5">
                    <span className="text-muted">{tx("النمط", "Style")}</span>
                    <select
                      value={drawing.lineStyle ?? "solid"}
                      onChange={(e) =>
                        updateDrawing(drawing.id, {
                          lineStyle: e.target.value as "solid" | "dashed" | "dotted",
                        })
                      }
                      className="bg-transparent font-mono text-text outline-none"
                    >
                      <option value="solid">{tx("متصل", "Solid")}</option>
                      <option value="dashed">{tx("متقطع", "Dashed")}</option>
                      <option value="dotted">{tx("منقط", "Dotted")}</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Fill */}
              {hasFill && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2">
                  <span className="text-muted font-medium">{tx("التعبئة والشفافية", "Fill & Opacity")}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={drawing.fillColor ?? drawing.color ?? "#7c3aed"}
                      onChange={(e) => updateDrawing(drawing.id, { fillColor: e.target.value })}
                      className="w-6 h-6 rounded border border-border bg-surface cursor-pointer"
                    />
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={5}
                      value={Math.round((drawing.fillOpacity ?? 0.14) * 100)}
                      onChange={(e) =>
                        updateDrawing(drawing.id, { fillOpacity: Number(e.target.value) / 100 })
                      }
                      className="w-24 accent-accent cursor-pointer"
                    />
                    <span className="font-mono w-9 text-end">
                      {Math.round((drawing.fillOpacity ?? 0.14) * 100)}%
                    </span>
                  </div>
                </div>
              )}

              {/* Arrowheads */}
              {hasArrows && (
                <div className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-2">
                  <span className="text-muted font-medium">{tx("رأس السهم", "Arrowheads")}</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "none", label: "—" },
                        { id: "end", label: "→" },
                        { id: "both", label: "↔" },
                      ] as const
                    ).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => updateDrawing(drawing.id, { arrowHead: a.id })}
                        className={`px-2.5 py-1 rounded border font-mono ${
                          (drawing.arrowHead ?? "none") === a.id
                            ? "border-accent bg-accent text-white"
                            : "border-border bg-surface text-muted hover:text-text"
                        }`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Axis & Pro Toggles */}
              <div className="space-y-2 rounded-lg border border-border bg-surface-2/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-text font-medium">
                    {tx("إظهار السعر على محور Y", "Show Price on Y-Axis")}
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "default", ar: `افتراضي (${showDrawingPriceOnYAxis ? "نعم" : "لا"})`, en: `Global (${showDrawingPriceOnYAxis ? "On" : "Off"})` },
                        { id: "on", ar: "إظهار", en: "On" },
                        { id: "off", ar: "إخفاء", en: "Off" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          updateDrawing(drawing.id, {
                            showPriceOnYAxis: m.id === "default" ? undefined : m.id === "on",
                          })
                        }
                        className={`px-2 py-0.5 rounded border text-xs ${
                          effectiveYAxisMode === m.id
                            ? "border-accent bg-accent text-white"
                            : "border-border bg-surface text-muted hover:text-text"
                        }`}
                      >
                        {tx(m.ar, m.en)}
                      </button>
                    ))}
                  </div>
                </div>

                {hasStats && (
                  <label className="flex items-center justify-between cursor-pointer pt-1">
                    <span className="text-text">
                      {tx("إظهار شارة الإحصائيات (Δ / % / الزاوية)", "Show Stats Badge (Δ / % / Bars / Angle)")}
                    </span>
                    <input
                      type="checkbox"
                      checked={
                        drawing.tool === "info-line"
                          ? drawing.showStats !== false
                          : Boolean(drawing.showStats)
                      }
                      onChange={(e) => updateDrawing(drawing.id, { showStats: e.target.checked })}
                      className="accent-accent"
                    />
                  </label>
                )}

                {hasMidline && (
                  <label className="flex items-center justify-between cursor-pointer pt-1">
                    <span className="text-text">
                      {tx("إظهار خط المنتصف (Midline)", "Show Center / Midline")}
                    </span>
                    <input
                      type="checkbox"
                      checked={
                        drawing.tool === "parallel-channel" ||
                        drawing.tool === "price-channel" ||
                        drawing.tool === "regression-channel"
                          ? drawing.showMidline !== false
                          : Boolean(drawing.showMidline)
                      }
                      onChange={(e) => updateDrawing(drawing.id, { showMidline: e.target.checked })}
                      className="accent-accent"
                    />
                  </label>
                )}

                {(hasMidline || isFib) && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-text">{tx("تمديد", "Extend Lines")}</span>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(drawing.extendLeft)}
                          onChange={(e) => updateDrawing(drawing.id, { extendLeft: e.target.checked })}
                          className="accent-accent"
                        />
                        <span>{tx("يسار", "Left")}</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(drawing.extendRight)}
                          onChange={(e) => updateDrawing(drawing.id, { extendRight: e.target.checked })}
                          className="accent-accent"
                        />
                        <span>{tx("يمين", "Right")}</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Fibonacci options */}
              {isFib && (
                <div className="space-y-2 rounded-lg border border-border bg-surface-2/60 p-3">
                  <div className="flex items-center justify-between font-medium text-text">
                    <span>{tx("إعدادات فيبوناتشي", "Fibonacci Options")}</span>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(drawing.fibReverse)}
                          onChange={(e) => updateDrawing(drawing.id, { fibReverse: e.target.checked })}
                          className="accent-accent"
                        />
                        <span>{tx("عكس المستويات", "Reverse")}</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(drawing.fibLogScale)}
                          onChange={(e) => updateDrawing(drawing.id, { fibLogScale: e.target.checked })}
                          className="accent-accent"
                        />
                        <span>{tx("لوغاريتمي", "Log Scale")}</span>
                      </label>
                    </div>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {(drawing.fibLevels?.length
                      ? drawing.fibLevels
                      : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({
                          level,
                          color: drawing.color,
                          dashed: false,
                          side: "left" as const,
                        }))
                    ).map((lv, idx, arr) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.001"
                          value={lv.level}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            updateDrawing(drawing.id, {
                              fibLevels: arr.map((x, j) => (j === idx ? { ...x, level: v } : x)),
                            });
                          }}
                          className="w-20 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-text"
                        />
                        <input
                          type="color"
                          value={lv.color || drawing.color || "#7c3aed"}
                          onChange={(e) =>
                            updateDrawing(drawing.id, {
                              fibLevels: arr.map((x, j) => (j === idx ? { ...x, color: e.target.value } : x)),
                            })
                          }
                          className="w-5 h-5 rounded border border-border bg-transparent"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateDrawing(drawing.id, {
                              fibLevels: arr.map((x, j) => (j === idx ? { ...x, dashed: !x.dashed } : x)),
                            })
                          }
                          className={`px-1.5 py-0.5 rounded border font-mono ${lv.dashed ? "border-accent text-accent" : "border-border text-muted"}`}
                        >
                          --
                        </button>
                        {arr.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDrawing(drawing.id, { fibLevels: arr.filter((_, j) => j !== idx) })
                            }
                            className="ms-auto text-muted hover:text-down px-1"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Long / Short Risk & Paper Trade */}
              {isPosition && positionSizing && (
                <div className="space-y-2.5 rounded-lg border border-accent/35 bg-accent/5 p-3">
                  <div className="flex items-center justify-between font-semibold text-text">
                    <span>
                      {positionSizing.isLong ? "LONG" : "SHORT"} · R:R 1 : {positionSizing.rr.toFixed(2)}
                    </span>
                    <span className="font-mono text-accent">
                      {tx("الكمية:", "Qty:")}{" "}
                      {positionSizing.qty >= 100
                        ? positionSizing.qty.toFixed(2)
                        : positionSizing.qty.toFixed(4)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-muted">{tx("نسبة المخاطرة %", "Account Risk %")}</span>
                      <input
                        type="number"
                        step="0.25"
                        min={0.1}
                        max={50}
                        value={drawing.riskPct ?? 1}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) updateDrawing(drawing.id, { riskPct: v });
                        }}
                        className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-text outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted">{tx("رأس المال ($)", "Account Size ($)")}</span>
                      <input
                        type="number"
                        step="100"
                        min={10}
                        value={drawing.accountSize ?? paperAccount.balance}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) updateDrawing(drawing.id, { accountSize: v });
                        }}
                        className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-text outline-none"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-center">
                    <div className="rounded bg-surface px-2 py-1 border border-border">
                      <div className="text-muted">ENTRY</div>
                      <div className="text-text font-bold">{formatDrawingPrice(positionSizing.entry, drawSymbol)}</div>
                    </div>
                    <div className="rounded bg-surface px-2 py-1 border border-up/40">
                      <div className="text-up">TP (+{positionSizing.tpPct.toFixed(2)}%)</div>
                      <div className="text-up font-bold">{formatDrawingPrice(positionSizing.tp, drawSymbol)}</div>
                    </div>
                    <div className="rounded bg-surface px-2 py-1 border border-down/40">
                      <div className="text-down">SL (-{positionSizing.slPct.toFixed(2)}%)</div>
                      <div className="text-down font-bold">{formatDrawingPrice(positionSizing.sl, drawSymbol)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSendToPaperTrade}
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{tx("إرسال إلى التداول التجريبي", "Send to Paper Trade")}</span>
                  </button>
                </div>
              )}

              {/* Templates & Default */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder={tx("اسم القالب…", "Template name…")}
                  className="flex-1 min-w-[120px] rounded border border-border bg-surface-2 px-2 py-1 text-text outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!tplName.trim()) return;
                    saveDrawingTemplate(tplName, drawing);
                    setTplName("");
                  }}
                  className="px-2.5 py-1 rounded border border-border bg-surface-2 hover:border-accent text-text"
                >
                  {tx("حفظ قالب", "Save Template")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    saveDrawingAsDefault(drawing);
                    addToast({
                      title: tx("تم حفظ الإعداد الافتراضي", "Saved as default"),
                      description: tx(meta.ar, meta.en),
                      type: "success",
                      duration: 2000,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-2 border border-border hover:border-up text-up"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{tx("افتراضي", "Set Default")}</span>
                </button>
              </div>
              {drawingTemplates.filter((t) => t.tool === drawing.tool).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {drawingTemplates
                    .filter((t) => t.tool === drawing.tool)
                    .map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-border bg-surface-2"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateDrawing(drawing.id, {
                              color: t.color,
                              lineWidth: t.lineWidth,
                              lineStyle: t.lineStyle,
                              fillColor: t.fillColor,
                              fillOpacity: t.fillOpacity,
                              fontSize: t.fontSize,
                              arrowHead: t.arrowHead,
                              degree: t.degree,
                              showPriceOnYAxis: t.showPriceOnYAxis,
                              showStats: t.showStats,
                              showMidline: t.showMidline,
                              fibReverse: t.fibReverse,
                              fibLogScale: t.fibLogScale,
                              textVAlign: t.textVAlign,
                              riskPct: t.riskPct,
                            })
                          }
                          className="flex items-center gap-1 hover:text-accent"
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
                          <span>{t.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDrawingTemplate(t.id)}
                          className="text-muted hover:text-down"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                </div>
              )}
            </>
          )}

          {tab === "text" && (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-muted font-medium">{tx("النص / التسمية", "Label / Text")}</span>
                {drawing.tool === "table-note" ? (
                  <textarea
                    rows={4}
                    value={drawing.label ?? ""}
                    onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
                    className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 font-mono text-text outline-none focus:border-accent"
                  />
                ) : (
                  <input
                    type="text"
                    value={drawing.label ?? ""}
                    onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
                    placeholder={tx("أدخل نصاً أو وسماً…", "Enter label text…")}
                    className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-text outline-none focus:border-accent"
                  />
                )}
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-muted">{tx("حجم الخط", "Font Size")}</span>
                  <select
                    value={drawing.fontSize ?? 12}
                    onChange={(e) => updateDrawing(drawing.id, { fontSize: Number(e.target.value) })}
                    className="w-full rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-text outline-none"
                  >
                    {[10, 11, 12, 14, 16, 20].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}px
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-muted">{tx("محاذاة أفقية", "Horiz Align")}</span>
                  <select
                    value={drawing.textAlign ?? "start"}
                    onChange={(e) =>
                      updateDrawing(drawing.id, {
                        textAlign: e.target.value as "start" | "center" | "end",
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-text outline-none"
                  >
                    <option value="start">{tx("يسار / بداية", "Left")}</option>
                    <option value="center">{tx("وسط", "Center")}</option>
                    <option value="end">{tx("يمين / نهاية", "Right")}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-muted">{tx("محاذاة عمودية", "Vert Align")}</span>
                  <select
                    value={drawing.textVAlign ?? "top"}
                    onChange={(e) =>
                      updateDrawing(drawing.id, {
                        textVAlign: e.target.value as "top" | "middle" | "bottom",
                      })
                    }
                    className="w-full rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-text outline-none"
                  >
                    <option value="top">{tx("أعلى", "Top")}</option>
                    <option value="middle">{tx("منتصف", "Middle")}</option>
                    <option value="bottom">{tx("أسفل", "Bottom")}</option>
                  </select>
                </label>
              </div>

              {drawing.tool.startsWith("elliott") && (
                <label className="block space-y-1">
                  <span className="text-muted">{tx("درجة الموجة", "Elliott Wave Degree")}</span>
                  <select
                    value={drawing.degree ?? "Primary"}
                    onChange={(e) => updateDrawing(drawing.id, { degree: e.target.value })}
                    className="w-full rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-text outline-none"
                  >
                    {ELLIOTT_DEGREES.map((deg) => (
                      <option key={deg} value={deg}>
                        {deg}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {tab === "coordinates" && (
            <div className="space-y-2.5">
              {pts.length === 0 ? (
                <div className="text-muted py-4 text-center">
                  {tx("لا توجد إحداثيات قابلة للتعديل", "No editable coordinates")}
                </div>
              ) : (
                pts.map((pt, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-border bg-surface-2/60 p-2.5 space-y-2"
                  >
                    <div className="font-mono font-semibold text-accent">
                      {isPosition
                        ? idx === 0
                          ? "P1 · ENTRY"
                          : idx === 1
                            ? "P2 · TP"
                            : "P3 · SL"
                        : `P${idx + 1}`}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-muted">{tx("السعر", "Price")}</span>
                        <input
                          type="number"
                          step="any"
                          value={pt.value}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            if (!Number.isFinite(nextVal)) return;
                            const nextPts = pts.map((p, j) =>
                              j === idx ? { ...p, value: nextVal } : p
                            );
                            updateDrawing(drawing.id, { points: nextPts });
                          }}
                          className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-text outline-none focus:border-accent"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-muted">{tx("رقم الشمعة", "Bar #")}</span>
                        <input
                          type="number"
                          step="1"
                          value={pt.dataIndex ?? 0}
                          onChange={(e) => {
                            const nextIdx = Math.round(Number(e.target.value));
                            if (!Number.isFinite(nextIdx)) return;
                            const nextPts = pts.map((p, j) =>
                              j === idx ? { ...p, dataIndex: nextIdx } : p
                            );
                            updateDrawing(drawing.id, { points: nextPts });
                          }}
                          className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-text outline-none focus:border-accent"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-muted">{tx("الوقت", "Date / Time")}</span>
                        <input
                          type="datetime-local"
                          value={toDatetimeLocalValue(pt.timestamp)}
                          onChange={(e) => {
                            const parsed = new Date(e.target.value).getTime();
                            if (!Number.isFinite(parsed) || parsed <= 0) return;
                            const nextPts = pts.map((p, j) =>
                              j === idx ? { ...p, timestamp: parsed } : p
                            );
                            updateDrawing(drawing.id, { points: nextPts });
                          }}
                          className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-text outline-none focus:border-accent"
                        />
                      </label>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "visibility" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => toggleDrawing(drawing.id)}
                  className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-surface-2 hover:border-accent"
                >
                  <span>{tx("الظهور", "Visible")}</span>
                  <span className={drawing.visible ? "text-up font-mono" : "text-muted font-mono"}>
                    {drawing.visible ? tx("ظاهر", "On") : tx("مخفي", "Off")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => updateDrawing(drawing.id, { locked: !drawing.locked })}
                  className="flex items-center justify-between px-3 py-2 rounded-lg border border-border bg-surface-2 hover:border-accent"
                >
                  <span>{tx("القفل", "Lock")}</span>
                  <span className="flex items-center gap-1 font-mono">
                    {drawing.locked ? <Lock className="w-3.5 h-3.5 text-accent" /> : <Unlock className="w-3.5 h-3.5 text-muted" />}
                    {drawing.locked ? tx("مقفل", "Locked") : tx("حر", "Unlocked")}
                  </span>
                </button>
              </div>

              <label className="block space-y-1">
                <span className="text-muted font-medium">
                  {tx("الظهور حسب الإطار الزمني", "Timeframe Visibility")}
                </span>
                <select
                  value={drawing.visibilityTf ?? "all"}
                  onChange={(e) =>
                    updateDrawing(drawing.id, {
                      visibilityTf: e.target.value as Drawing["visibilityTf"],
                    })
                  }
                  className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 font-mono text-text outline-none"
                >
                  <option value="all">{tx("جميع الأطر الزمنية", "All Timeframes")}</option>
                  <option value="current">
                    {tx(`الإطار الحالي فقط (${drawing.timeframe || "1h"})`, `Current TF Only (${drawing.timeframe || "1h"})`)}
                  </option>
                  <option value="above">{tx("الأطر الأعلى فقط (>=", "Higher Timeframes (>=")} {drawing.timeframe || "1h"})</option>
                  <option value="below">{tx("الأطر الأدنى فقط (<=", "Lower Timeframes (<=")} {drawing.timeframe || "1h"})</option>
                </select>
              </label>

              {drawingGroups.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-muted font-medium">{tx("المجموعة", "Drawing Group")}</span>
                  <select
                    value={drawing.groupId ?? ""}
                    onChange={(e) =>
                      updateDrawing(drawing.id, { groupId: e.target.value || undefined })
                    }
                    className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-2 text-text outline-none"
                  >
                    <option value="">{tx("بدون مجموعة", "No group")}</option>
                    {drawingGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => cloneDrawing(drawing.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface-2 hover:border-accent text-text"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{tx("نسخ الرسم", "Clone")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    removeDrawing(drawing.id);
                    setDrawingPropertiesModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-down/40 bg-down/10 hover:bg-down/20 text-down"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tx("حذف الرسم", "Delete")}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-border bg-surface-2/40 text-xs text-muted">
          <span className="font-mono">
            {locale === "ar" ? "نقر مزدوج على أي رسم لفتح الخصائص" : "Double-click any drawing to edit"}
          </span>
          <button
            type="button"
            onClick={() => setDrawingPropertiesModalOpen(false)}
            className="px-3 py-1 rounded-md bg-accent text-white font-medium hover:bg-accent-hover"
          >
            {tx("تم", "Done")}
          </button>
        </div>
      </div>
    </div>
  );
};
