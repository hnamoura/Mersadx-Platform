"use client";

import * as React from "react";
import { useChartStore, ELLIOTT_DEGREES } from "@/lib/store";
import { getDrawingToolMeta } from "@/lib/drawing-catalog";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { computePositionSizing } from "@/lib/drawing-pro";
import { formatAssetPrice } from "@mersadx/shared";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Copy,
  X,
  Bookmark,
  ArrowLeftRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Layers,
  Crosshair,
  SlidersHorizontal,
  CheckCircle2,
  Tag,
  BarChart2,
  Minus,
  Settings2,
  Send,
} from "lucide-react";

const QUICK_COLORS = ["#7c3aed", "#3b82f6", "#22c55e", "#ef4444", "#f59e0b"];

export const DrawingPropertiesBar: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const {
    drawings,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawingIds,
    clearDrawingSelection,
    toggleSelectDrawing,
    groupSelectedDrawings,
    cloneDrawing,
    updateDrawing,
    bulkUpdateDrawings,
    removeDrawing,
    removeDrawings,
    undo,
    toggleDrawing,
    drawingTemplates,
    saveDrawingTemplate,
    updateDrawingTemplate,
    deleteDrawingTemplate,
    saveDrawingAsDefault,
    showDrawingPriceOnYAxis,
    setDrawingPropertiesModalOpen,
    symbol: activeSymbol,
    paperAccount,
    placePaperOrder,
    chartActionsRef,
  } = useChartStore();
  const { tx, dir } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const [mobileSheetOpen, setMobileSheetOpen] = React.useState(false);
  const { add: addToast } = useToast();
  const [tplOpen, setTplOpen] = React.useState(false);
  const [showAllTplTools, setShowAllTplTools] = React.useState(false);
  const [editingTplId, setEditingTplId] = React.useState<string | null>(null);
  const [editingTplName, setEditingTplName] = React.useState("");
  const [coordsOpen, setCoordsOpen] = React.useState(false);
  const [fibOpen, setFibOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState("");
  const [grpName, setGrpName] = React.useState("");

  const drawing = React.useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) ?? null,
    [drawings, selectedDrawingId]
  );

  const selectedDrawings = React.useMemo(
    () => drawings.filter((d) => selectedDrawingIds.includes(d.id) && (d.symbol ?? activeSymbol) === activeSymbol),
    [drawings, selectedDrawingIds, activeSymbol]
  );

  // Multi-select Bulk Action Bar mode (N > 1)
  if (selectedDrawings.length > 1) {
    const allLocked = selectedDrawings.every((d) => Boolean(d.locked));
    const allVisible = selectedDrawings.every((d) => d.visible);
    const ids = selectedDrawings.map((d) => d.id);

    const handleBulkDelete = () => {
      const { deletedIds, skippedLockedCount } = removeDrawings(ids);
      if (deletedIds.length > 0) {
        addToast({
          title: tx(
            `تم حذف ${deletedIds.length} رسومات`,
            `Deleted ${deletedIds.length} drawings`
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
          title: tx("جميع الرسومات المحددة مقفلة", "All selected drawings are locked"),
          type: "warning",
          duration: 2800,
        });
      }
    };

    return (
      <div
        data-testid="drawing-bulk-action-bar"
        className={`${
          inline ? "relative" : "absolute top-[58px] left-1/2 -translate-x-1/2 z-30"
        } flex flex-nowrap items-center gap-2 max-w-[calc(100%-1rem)] overflow-x-auto no-scrollbar px-3 py-1.5 rounded-xl glass-floating text-xs`}
        aria-label={tx("شريط الإجراءات الجماعية للرسومات", "Bulk drawing actions")}
      >
        <span className="font-semibold text-accent px-2 py-0.5 rounded-md bg-accent/15 whitespace-nowrap tabular-nums">
          {tx(`محدد ${selectedDrawings.length}`, `${selectedDrawings.length} selected`)}
        </span>

        <div className="flex items-center gap-1 border-s border-border ps-2">
          {QUICK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => bulkUpdateDrawings(ids, { color: c })}
              className="w-4 h-4 rounded-full border border-border hover:scale-110 transition-transform"
              style={{ backgroundColor: c }}
              aria-label={`Color ${c}`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => bulkUpdateDrawings(ids, { locked: !allLocked })}
          className={`px-2 py-1 rounded-md border flex items-center gap-1 whitespace-nowrap ${
            allLocked
              ? "border-amber-500/50 bg-amber-500/15 text-amber-400"
              : "border-border bg-surface-2 text-text hover:border-accent/50"
          }`}
          title={allLocked ? tx("إلغاء قفل الكل", "Unlock all") : tx("قفل الكل", "Lock all")}
        >
          {allLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          <span>{allLocked ? tx("إلغاء القفل", "Unlock") : tx("قفل", "Lock")}</span>
        </button>

        <button
          type="button"
          onClick={() => bulkUpdateDrawings(ids, { visible: !allVisible })}
          className="px-2 py-1 rounded-md border border-border bg-surface-2 text-text hover:border-accent/50 flex items-center gap-1 whitespace-nowrap"
          title={allVisible ? tx("إخفاء الكل", "Hide all") : tx("إظهار الكل", "Show all")}
        >
          {allVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{allVisible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}</span>
        </button>

        <button
          type="button"
          onClick={handleBulkDelete}
          className="px-2.5 py-1 rounded-md border border-rose-500/50 bg-rose-500/15 text-rose-400 font-semibold hover:bg-rose-500/25 flex items-center gap-1 whitespace-nowrap tabular-nums"
          aria-label={tx(`حذف (${selectedDrawings.length})`, `Delete (${selectedDrawings.length})`)}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{tx(`حذف (${selectedDrawings.length})`, `Delete (${selectedDrawings.length})`)}</span>
        </button>

        <button
          type="button"
          onClick={clearDrawingSelection}
          className="p-1 rounded text-muted hover:text-text"
          title={tx("إلغاء التحديد", "Clear Selection")}
          aria-label={tx("إلغاء التحديد", "Clear Selection")}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (!drawing) return null;

  const toolMeta = getDrawingToolMeta(drawing.tool);
  const localizedToolName = tx(toolMeta.ar, toolMeta.en);

  const handleClone = () => {
    cloneDrawing(drawing.id);
  };

  const propertiesContent = (
    <>
      <span className="text-xs font-semibold text-accent px-2 py-0.5 rounded bg-accent/15 whitespace-nowrap shrink-0">
        {localizedToolName}
      </span>

      <div className="flex items-center gap-1 border-s border-border ps-1.5">
        {QUICK_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => updateDrawing(drawing.id, { color: c })}
            className={`w-4 h-4 rounded-full border ${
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
          className="w-5 h-5 rounded border border-border bg-surface cursor-pointer"
          aria-label={tx("لون مخصص", "Custom color")}
        />
      </div>

      <select
        value={drawing.lineWidth ?? 1.5}
        onChange={(e) => updateDrawing(drawing.id, { lineWidth: Number(e.target.value) })}
        className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs text-text outline-none"
        aria-label={tx("سماكة الخط", "Line width")}
      >
        <option value={1}>1px</option>
        <option value={1.5}>1.5px</option>
        <option value={2}>2px</option>
        <option value={3}>3px</option>
      </select>

      <button
        type="button"
        onClick={() =>
          updateDrawing(drawing.id, {
            lineStyle:
              drawing.lineStyle === "dashed"
                ? "dotted"
                : drawing.lineStyle === "dotted"
                  ? "solid"
                  : "dashed",
          })
        }
        className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
          drawing.lineStyle && drawing.lineStyle !== "solid"
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("نمط الخط (متصل / متقطع / منقط)", "Line style (Solid / Dashed / Dotted)")}
        aria-label={tx("نمط الخط", "Line style")}
      >
        {drawing.lineStyle === "dashed" ? "---" : drawing.lineStyle === "dotted" ? "···" : "───"}
      </button>

      {(drawing.tool === "rectangle" ||
        drawing.tool === "circle" ||
        drawing.tool === "triangle" ||
        drawing.tool === "parallel-channel" ||
        drawing.tool === "callout") && (
        <div className="flex items-center gap-1 border-s border-border ps-1.5">
          <input
            type="color"
            value={drawing.fillColor ?? drawing.color ?? "#7c3aed"}
            onChange={(e) => updateDrawing(drawing.id, { fillColor: e.target.value })}
            className="w-5 h-5 rounded border border-border bg-surface-2 cursor-pointer p-0"
            title={tx("لون التعبئة", "Fill color")}
            aria-label={tx("لون التعبئة", "Fill color")}
          />
          <input
            type="range"
            min={0}
            max={60}
            step={5}
            value={Math.round((drawing.fillOpacity ?? 0.14) * 100)}
            onChange={(e) => updateDrawing(drawing.id, { fillOpacity: Number(e.target.value) / 100 })}
            className="w-14 accent-accent cursor-pointer"
            title={tx("شفافية التعبئة", "Fill opacity %")}
            aria-label={tx("شفافية التعبئة", "Fill opacity")}
          />
        </div>
      )}

      {(drawing.tool === "text" || drawing.tool === "callout") && (
        <select
          value={drawing.fontSize ?? 12}
          onChange={(e) => updateDrawing(drawing.id, { fontSize: Number(e.target.value) })}
          className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs text-text outline-none"
          aria-label={tx("حجم الخط", "Font size")}
          title={tx("حجم الخط", "Font size")}
        >
          <option value={10}>10px</option>
          <option value={12}>12px</option>
          <option value={14}>14px</option>
          <option value={16}>16px</option>
          <option value={20}>20px</option>
        </select>
      )}

      {(drawing.tool === "trendline" || drawing.tool === "extended-line" || drawing.tool === "horizontal-ray" || drawing.tool === "vertical-ray" || drawing.tool === "info-line") && (
        <button
          type="button"
          onClick={() =>
            updateDrawing(drawing.id, {
              arrowHead:
                drawing.arrowHead === "end"
                  ? "both"
                  : drawing.arrowHead === "both"
                    ? "none"
                    : "end",
            })
          }
          className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
            drawing.arrowHead && drawing.arrowHead !== "none"
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-surface-2 text-muted hover:text-text"
          }`}
          title={tx("رأس السهم", "Arrow heads")}
          aria-label={tx("رأس السهم", "Arrow heads")}
        >
          {drawing.arrowHead === "both" ? "↔" : drawing.arrowHead === "end" ? "→" : "—"}
        </button>
      )}

      {drawing.tool === "emoji" ? (
        <div className="flex items-center gap-1">
          {["🔥", "🚀", "🎯", "⚠️", "💎", "🐂", "🐻", "📌", "✅"].map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => updateDrawing(drawing.id, { label: em })}
              className={`w-5 h-5 rounded text-xs flex items-center justify-center border ${
                drawing.label === em ? "border-accent bg-accent/15" : "border-border bg-surface-2 hover:border-accent/60"
              }`}
            >
              {em}
            </button>
          ))}
          <input
            type="text"
            value={drawing.label ?? "🔥"}
            onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
            className="w-12 rounded border border-border bg-surface-2 px-1 py-0.5 text-xs text-center text-text outline-none focus:border-accent"
            aria-label={tx("رمز تعبيري", "Emoji")}
          />
        </div>
      ) : drawing.tool === "table-note" ? (
        <textarea
          rows={2}
          value={drawing.label ?? "Setup | Bullish\nR:R | 1:3"}
          onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
          placeholder={tx("سطر 1 | قيمة\nسطر 2 | قيمة", "Row 1 | Val\nRow 2 | Val")}
          className="w-40 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-mono text-text outline-none focus:border-accent resize-none leading-tight"
          aria-label={tx("محتوى الجدول", "Table content")}
        />
      ) : drawing.tool === "image-overlay" ? (
        <input
          type="url"
          dir="ltr"
          value={drawing.label ?? ""}
          onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
          placeholder={tx("رابط الصورة https://… أو وصف", "https://image-url… or caption")}
          className="w-40 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-mono text-text outline-none focus:border-accent"
          aria-label={tx("رابط الصورة", "Image URL or label")}
        />
      ) : (
        <input
          type="text"
          value={drawing.label ?? ""}
          onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
          placeholder={tx("تسمية الرسم…", "Label / BOS…")}
          className="w-24 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
          aria-label={tx("تسمية الرسم", "Drawing label")}
        />
      )}

      {(drawing.tool === "anchored-vwap") && (
        <div className="flex items-center gap-1 border-s border-border ps-1.5">
          <select
            value={drawing.vwapSource ?? "hlc3"}
            onChange={(e) =>
              updateDrawing(drawing.id, {
                vwapSource: e.target.value as "hlc3" | "close" | "hl2" | "ohlc4",
              })
            }
            className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs font-mono text-text outline-none"
            title={tx("مصدر السعر", "Price source")}
          >
            <option value="hlc3">HLC3</option>
            <option value="close">Close</option>
            <option value="hl2">HL2</option>
            <option value="ohlc4">OHLC4</option>
          </select>
          <select
            value={drawing.vwapBands ?? 1}
            onChange={(e) => updateDrawing(drawing.id, { vwapBands: Number(e.target.value) })}
            className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs font-mono text-text outline-none"
            title={tx("حزم الانحراف المعياري", "StdDev Bands")}
          >
            <option value={0}>0σ</option>
            <option value={1}>±1σ</option>
            <option value={2}>±2σ</option>
            <option value={3}>±3σ</option>
          </select>
        </div>
      )}

      {drawing.tool === "ghost-feed" && (
        <button
          type="button"
          onClick={() => updateDrawing(drawing.id, { ghostSeed: ((drawing.ghostSeed ?? 0) + 1) % 999 })}
          className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs text-muted hover:text-accent"
          title={tx("إعادة توليد شموع الشبح", "Re-seed ghost bars")}
        >
          ↻ {tx("نمط جديد", "Re-seed")}
        </button>
      )}

      {drawing.tool.startsWith("elliott") && (
        <select
          value={drawing.degree ?? "Primary"}
          onChange={(e) => updateDrawing(drawing.id, { degree: e.target.value })}
          className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs text-text outline-none"
          title={tx("درجة الموجة", "Wave Degree")}
        >
          {ELLIOTT_DEGREES.map((deg) => (
            <option key={deg} value={deg}>
              {deg}
            </option>
          ))}
        </select>
      )}

      {(drawing.tool === "rectangle" ||
        drawing.tool === "flat-channel" ||
        drawing.tool === "parallel-channel" ||
        drawing.tool === "price-channel" ||
        drawing.tool === "regression-channel" ||
        drawing.tool === "fib-retracement" ||
        drawing.tool === "fib-extension") && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { extendLeft: !drawing.extendLeft })}
            className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
              drawing.extendLeft
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تمديد يساراً", "Extend Left")}
          >
            ⇤
          </button>
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { extendRight: !drawing.extendRight })}
            className={`px-1.5 py-0.5 rounded border text-xs font-mono flex items-center gap-0.5 ${
              drawing.extendRight
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تمديد يميناً", "Extend Right")}
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>
          {(drawing.tool === "rectangle" || drawing.tool === "flat-channel") && (
            <button
              type="button"
              onClick={() => {
                const order: Array<"start" | "center" | "end"> = ["start", "center", "end"];
                const idx = order.indexOf(drawing.textAlign ?? "start");
                updateDrawing(drawing.id, { textAlign: order[(idx + 1) % order.length] });
              }}
              className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-text"
              title={tx("محاذاة النص", "Text alignment")}
            >
              {drawing.textAlign === "center" ? (
                <AlignCenter className="w-3 h-3" />
              ) : drawing.textAlign === "end" ? (
                <AlignRight className="w-3 h-3" />
              ) : (
                <AlignLeft className="w-3 h-3" />
              )}
            </button>
          )}
        </div>
      )}

      {(drawing.tool === "trendline" ||
        drawing.tool === "extended-line" ||
        drawing.tool === "info-line" ||
        drawing.tool === "parallel-channel" ||
        drawing.tool === "price-channel" ||
        drawing.tool === "regression-channel" ||
        drawing.tool === "rectangle" ||
        drawing.tool === "flat-channel") && (
        <button
          type="button"
          onClick={() => {
            const cur = drawing.tool === "info-line" ? drawing.showStats !== false : Boolean(drawing.showStats);
            updateDrawing(drawing.id, { showStats: !cur });
          }}
          className={`px-1.5 py-0.5 rounded border text-xs flex items-center gap-1 ${
            (drawing.tool === "info-line" ? drawing.showStats !== false : Boolean(drawing.showStats))
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-surface-2 text-muted hover:text-text"
          }`}
          title={tx("إظهار إحصائيات الخط (Δ / % / الزاوية)", "Toggle Stats Badge (Δ / % / Bars / Angle)")}
          aria-label={tx("إحصائيات الخط", "Toggle stats badge")}
        >
          <BarChart2 className="w-3 h-3" />
        </button>
      )}

      {(drawing.tool === "rectangle" ||
        drawing.tool === "flat-channel" ||
        drawing.tool === "parallel-channel" ||
        drawing.tool === "price-channel" ||
        drawing.tool === "regression-channel" ||
        drawing.tool === "disjoint-channel") && (
        <button
          type="button"
          onClick={() => {
            const cur =
              drawing.tool === "parallel-channel" ||
              drawing.tool === "price-channel" ||
              drawing.tool === "regression-channel"
                ? drawing.showMidline !== false
                : Boolean(drawing.showMidline);
            updateDrawing(drawing.id, { showMidline: !cur });
          }}
          className={`px-1.5 py-0.5 rounded border text-xs flex items-center gap-1 ${
            (drawing.tool === "parallel-channel" ||
            drawing.tool === "price-channel" ||
            drawing.tool === "regression-channel"
              ? drawing.showMidline !== false
              : Boolean(drawing.showMidline))
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-surface-2 text-muted hover:text-text"
          }`}
          title={tx("خط المنتصف", "Toggle Midline")}
          aria-label={tx("خط المنتصف", "Toggle midline")}
        >
          <Minus className="w-3 h-3" />
        </button>
      )}

      {(drawing.tool === "fib-retracement" || drawing.tool === "fib-extension") && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { fibReverse: !drawing.fibReverse })}
            className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
              drawing.fibReverse
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("عكس فيبوناتشي", "Reverse Fib levels")}
          >
            ⇅
          </button>
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { fibLogScale: !drawing.fibLogScale })}
            className={`px-1.5 py-0.5 rounded border text-xs font-mono ${
              drawing.fibLogScale
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("مستويات لوغاريتمية", "Log-scale Fib")}
          >
            Log
          </button>
        </div>
      )}

      {drawing.tool === "long-short" &&
        Array.isArray(drawing.points) &&
        drawing.points.length >= 2 &&
        typeof drawing.points[0] === "object" &&
        (() => {
          const pts = drawing.points as Array<{ timestamp: number; value: number }>;
          const entry = Number(pts[0]?.value ?? 0);
          const tp = Number(pts[1]?.value ?? 0);
          const isLong = tp >= entry;
          const sl =
            pts[2] && Number.isFinite(Number(pts[2].value))
              ? Number(pts[2].value)
              : isLong
                ? entry - Math.abs(tp - entry) * 0.5
                : entry + Math.abs(tp - entry) * 0.5;
          const sizing = computePositionSizing({
            entry,
            tp,
            sl,
            accountBalance: drawing.accountSize ?? paperAccount.balance,
            riskPct: drawing.riskPct ?? 1,
            side: isLong ? "long" : "short",
          });
          const drawSym = drawing.symbol || activeSymbol;
          const qty = Number(sizing.qty.toFixed(entry >= 100 ? 4 : 2));
          return (
            <div className="flex items-center gap-1 border-s border-border ps-1.5">
              <span className="font-mono text-xs text-muted">R%</span>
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
                className="w-12 rounded border border-border bg-surface-2 px-1 py-0.5 font-mono text-text outline-none"
                aria-label={tx("نسبة المخاطرة %", "Account Risk %")}
                title={tx("نسبة المخاطرة من الحساب %", "Account Risk %")}
              />
              <span className="font-mono text-xs text-accent">
                1:{sizing.rr.toFixed(2)} · {qty}
              </span>
              <button
                type="button"
                onClick={() => {
                  const snapBars = chartActionsRef.current?.getSnapshot?.()?.bars;
                  const lastPrice = snapBars?.[snapBars.length - 1]?.close ?? entry;
                  const nearMarket = lastPrice > 0 && Math.abs(entry - lastPrice) / lastPrice < 0.0015;
                  if (qty <= 0) return;
                  placePaperOrder({
                    symbol: drawSym,
                    side: isLong ? "buy" : "sell",
                    orderType: nearMarket ? "market" : "limit",
                    qty,
                    marketPrice: lastPrice,
                    limitPrice: nearMarket ? undefined : entry,
                    sl,
                    tp,
                    note: drawing.label?.trim() || `${isLong ? "Long" : "Short"} Drawing 1:${sizing.rr.toFixed(2)}`,
                  });
                  addToast({
                    title: tx("تم إرسال الصفقة للتداول التجريبي", "Sent to Paper Trade"),
                    description: `${isLong ? "LONG" : "SHORT"} ${drawSym} · ${qty} @ ${formatAssetPrice(entry, drawSym)}`,
                    type: "success",
                    duration: 3000,
                  });
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-up text-white font-semibold hover:opacity-90 transition-opacity"
                title={tx("إرسال إلى التداول التجريبي بنقرة واحدة", "Send to Paper Trade (1-Click)")}
              >
                <Send className="w-3 h-3" />
                <span>{tx("تداول ورقي", "Paper Trade")}</span>
              </button>
            </div>
          );
        })()}

      <button
        type="button"
        onClick={() => toggleSelectDrawing(drawing.id)}
        className={`px-1.5 py-0.5 rounded border text-xs flex items-center gap-1 ${
          selectedDrawingIds.includes(drawing.id)
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("تحديد للتجميع", "Select for grouping")}
      >
        <Layers className="w-3 h-3" />
        {selectedDrawingIds.length > 0 && <span>{selectedDrawingIds.length}</span>}
      </button>

      {selectedDrawingIds.length >= 2 && (
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={grpName}
            onChange={(e) => setGrpName(e.target.value)}
            placeholder={tx("اسم المجموعة", "Group name")}
            className="w-20 rounded border border-border bg-surface-2 px-1 py-0.5 text-xs outline-none"
          />
          <button
            type="button"
            onClick={() => {
              groupSelectedDrawings(grpName || "Group");
              setGrpName("");
            }}
            className="px-1.5 py-0.5 rounded bg-accent text-white text-xs"
          >
            {tx("تجميع", "Group")}
          </button>
        </div>
      )}

      <div className="relative">
        <button
          type="button"
          onClick={() => setTplOpen((p) => !p)}
          className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-text"
          title={tx("حفظ أو تطبيق قالب", "Templates")}
        >
          <Bookmark className="w-3.5 h-3.5" />
        </button>
        {tplOpen && (
          <div className="absolute top-8 end-0 z-50 w-52 rounded-lg border border-border bg-surface p-2 shadow-xl space-y-1.5">
            <div className="flex gap-1">
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder={tx("اسم القالب…", "Template name…")}
                className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!tplName.trim()) return;
                  saveDrawingTemplate(tplName, drawing);
                  setTplName("");
                }}
                className="px-2 py-0.5 rounded bg-accent text-white text-xs"
              >
                {tx("حفظ", "Save")}
              </button>
            </div>
            {(() => {
              const matching = drawingTemplates.filter((t) => showAllTplTools || t.tool === drawing.tool);
              return (
                <>
                  <div className="flex items-center justify-between text-xs text-muted pt-0.5">
                    <span>
                      {matching.length} {tx("قالب", "tpl")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllTplTools((v) => !v)}
                      className="text-accent hover:underline"
                    >
                      {showAllTplTools ? tx("لهذه الأداة فقط", "This tool only") : tx("كل الأدوات", "All tools")}
                    </button>
                  </div>
                  {matching.length === 0 ? (
                    <div className="py-1.5 text-center text-xs text-muted">
                      {tx("لا توجد قوالب لهذه الأداة", "No templates for this tool")}
                    </div>
                  ) : (
                    matching.map((t) => (
                      <div
                        key={t.id}
                        className="w-full px-1.5 py-1 rounded hover:bg-surface-2 flex items-center justify-between gap-1 text-xs"
                      >
                        {editingTplId === t.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingTplName}
                            onChange={(e) => setEditingTplName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                updateDrawingTemplate(t.id, { name: editingTplName });
                                setEditingTplId(null);
                              } else if (e.key === "Escape") {
                                setEditingTplId(null);
                              }
                            }}
                            onBlur={() => {
                              updateDrawingTemplate(t.id, { name: editingTplName });
                              setEditingTplId(null);
                            }}
                            className="flex-1 min-w-0 rounded border border-accent bg-surface-2 px-1 py-0.5 text-xs outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              updateDrawing(drawing.id, {
                                color: t.color,
                                lineWidth: t.lineWidth,
                                lineStyle: t.lineStyle,
                                fillColor: t.fillColor,
                                fillOpacity: t.fillOpacity,
                                fontSize: t.fontSize,
                                arrowHead: t.arrowHead,
                                degree: t.degree,
                              });
                              setTplOpen(false);
                            }}
                            className="text-start truncate flex-1 flex items-center gap-1.5"
                          >
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                            <span className="truncate">{t.name}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => updateDrawingTemplate(t.id, { drawing })}
                          className="text-muted hover:text-accent px-0.5"
                          title={tx("تحديث بالتنسيق الحالي", "Overwrite with current style")}
                          aria-label={tx("تحديث القالب", "Overwrite template")}
                        >
                          ↻
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTplId(t.id);
                            setEditingTplName(t.name);
                          }}
                          className="text-muted hover:text-text px-0.5"
                          title={tx("إعادة تسمية", "Rename template")}
                          aria-label={tx("إعادة تسمية القالب", "Rename template")}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDrawingTemplate(t.id)}
                          className="text-muted hover:text-down px-1"
                          aria-label={tx("حذف القالب", "Delete template")}
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Save as default button */}
      <button
        type="button"
        onClick={() => saveDrawingAsDefault(drawing)}
        className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-up"
        title={tx("حفظ كإعداد افتراضي لهذه الأداة", "Save style as tool default")}
        aria-label={tx("حفظ كافتراضي", "Save as default")}
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
      </button>

      {/* Coordinate Dialog Editor (Bar Index & Exact Price) */}
      {Array.isArray(drawing.points) && drawing.points.length > 0 && typeof drawing.points[0] === "object" && (
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setCoordsOpen((v) => !v);
              setFibOpen(false);
              setTplOpen(false);
            }}
            className={`p-1 rounded border ${
              coordsOpen ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تحرير الإحداثيات (السعر والبار)", "Edit Coordinates (Price & Bar #)")}
            aria-label={tx("تحرير الإحداثيات", "Edit Coordinates")}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          {coordsOpen && (
            <div className="absolute top-full mt-1 end-0 z-50 w-64 rounded-xl border border-border bg-surface p-2.5 shadow-2xl space-y-2 text-xs">
              <div className="flex items-center justify-between font-semibold text-text">
                <span>{tx("إحداثيات النقاط", "Point Coordinates")}</span>
                <button type="button" onClick={() => setCoordsOpen(false)} className="text-muted hover:text-text">×</button>
              </div>
              {(drawing.points as Array<{ timestamp: number; value: number; dataIndex?: number }>).map((pt, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-1.5 items-center">
                  <span className="font-mono text-muted">P{idx + 1}</span>
                  <input
                    type="number"
                    step="any"
                    value={pt.value}
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      if (!Number.isFinite(nextVal)) return;
                      const cloned = [...(drawing.points as Array<{ timestamp: number; value: number; dataIndex?: number }>)];
                      cloned[idx] = { ...cloned[idx], value: nextVal };
                      updateDrawing(drawing.id, { points: cloned });
                    }}
                    className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-text outline-none focus:border-accent"
                    aria-label={`Point ${idx + 1} price`}
                  />
                  <input
                    type="number"
                    step="1"
                    value={pt.dataIndex ?? 0}
                    onChange={(e) => {
                      const nextIdx = Math.round(Number(e.target.value));
                      if (!Number.isFinite(nextIdx)) return;
                      const cloned = [...(drawing.points as Array<{ timestamp: number; value: number; dataIndex?: number }>)];
                      cloned[idx] = { ...cloned[idx], dataIndex: nextIdx };
                      updateDrawing(drawing.id, { points: cloned });
                    }}
                    className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-text outline-none focus:border-accent"
                    aria-label={`Point ${idx + 1} bar index`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Custom Fib/Gann Level Editor */}
      {(drawing.tool === "fib-retracement" || drawing.tool === "fib-extension") && (
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setFibOpen((v) => !v);
              setCoordsOpen(false);
              setTplOpen(false);
            }}
            className={`p-1 rounded border ${
              fibOpen ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تحرير مستويات فيبوناتشي", "Edit Fib Levels")}
            aria-label={tx("تحرير مستويات فيبوناتشي", "Edit Fib Levels")}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          {fibOpen && (
            <div className="absolute top-full mt-1 end-0 z-50 w-64 rounded-xl border border-border bg-surface p-2.5 shadow-2xl space-y-2 text-xs">
              <div className="flex items-center justify-between font-semibold text-text">
                <span>{tx("مستويات فيبوناتشي", "Fib Custom Levels")}</span>
                <button
                  type="button"
                  onClick={() => {
                    const base = drawing.fibLevels?.length
                      ? drawing.fibLevels
                      : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({
                          level,
                          color: drawing.color,
                          dashed: false,
                          side: "left" as const,
                        }));
                    updateDrawing(drawing.id, {
                      fibLevels: [...base, { level: 0.886, color: "#f59e0b", dashed: true, side: "right" }],
                    });
                  }}
                  className="px-1.5 py-0.5 rounded bg-accent text-white text-xs"
                >
                  + {tx("مستوى", "Add")}
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {(drawing.fibLevels?.length
                  ? drawing.fibLevels
                  : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({
                      level,
                      color: drawing.color,
                      dashed: false,
                      side: "left" as const,
                    }))
                ).map((lv, idx, arr) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.001"
                      value={lv.level}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isFinite(v)) return;
                        const next = arr.map((x, j) => (j === idx ? { ...x, level: v } : x));
                        updateDrawing(drawing.id, { fibLevels: next });
                      }}
                      className="w-16 rounded border border-border bg-surface-2 px-1 py-0.5 font-mono text-text"
                    />
                    <input
                      type="color"
                      value={lv.color || drawing.color || "#7c3aed"}
                      onChange={(e) => {
                        const next = arr.map((x, j) => (j === idx ? { ...x, color: e.target.value } : x));
                        updateDrawing(drawing.id, { fibLevels: next });
                      }}
                      className="w-5 h-5 rounded border border-border bg-transparent"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = arr.map((x, j) => (j === idx ? { ...x, dashed: !x.dashed } : x));
                        updateDrawing(drawing.id, { fibLevels: next });
                      }}
                      className={`px-1 rounded border text-xs font-mono ${lv.dashed ? "border-accent text-accent" : "border-border text-muted"}`}
                    >
                      --
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = arr.map((x, j) =>
                          j === idx ? { ...x, side: (x.side === "right" ? "left" : "right") as "left" | "right" } : x
                        );
                        updateDrawing(drawing.id, { fibLevels: next });
                      }}
                      className="px-1 rounded border border-border text-xs font-mono text-muted"
                    >
                      {lv.side === "right" ? "R" : "L"}
                    </button>
                    {arr.length > 1 && (
                      <button
                        type="button"
                        onClick={() => updateDrawing(drawing.id, { fibLevels: arr.filter((_, j) => j !== idx) })}
                        className="text-muted hover:text-down ms-auto"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {selectedDrawingIds.length > 1 && (
        <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-mono text-xs">
          {selectedDrawingIds.length}x
        </span>
      )}

      <select
        value={drawing.visibilityTf ?? "all"}
        onChange={(e) =>
          updateDrawing(drawing.id, {
            visibilityTf: e.target.value as "all" | "current" | "above" | "below",
          })
        }
        className={`px-1 py-0.5 rounded border text-xs font-mono outline-none ${
          drawing.visibilityTf && drawing.visibilityTf !== "all"
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("ظهور الرسم حسب الإطار الزمني", "Timeframe visibility rules")}
        aria-label={tx("ظهور الرسم حسب الإطار", "Timeframe visibility")}
      >
        <option value="all">{tx("كل الأطر", "All TF")}</option>
        <option value="current">{tx("الإطار الحالي", "Curr TF")}</option>
        <option value="above">{tx("الأطر الأعلى >=", ">= TF")}</option>
        <option value="below">{tx("الأطر الأدنى <=", "<= TF")}</option>
      </select>

      <button
        type="button"
        onClick={() => {
          const effective = drawing.showPriceOnYAxis ?? showDrawingPriceOnYAxis;
          updateDrawing(drawing.id, { showPriceOnYAxis: !effective });
        }}
        className={`p-1 rounded border ${
          (drawing.showPriceOnYAxis ?? showDrawingPriceOnYAxis)
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("إظهار السعر على محور Y", "Show Price on Y-Axis")}
        aria-label={tx("إظهار السعر على محور Y", "Show Price on Y-Axis")}
      >
        <Tag className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => setDrawingPropertiesModalOpen(true)}
        className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-accent"
        title={tx("خصائص الرسم المتقدمة", "Drawing Properties Modal")}
        aria-label={tx("خصائص الرسم", "Drawing Properties")}
      >
        <Settings2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => updateDrawing(drawing.id, { locked: !drawing.locked })}
        className={`p-1 rounded border ${
          drawing.locked
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={drawing.locked ? tx("فتح القفل", "Unlock") : tx("قفل", "Lock")}
        aria-label={drawing.locked ? tx("فتح القفل", "Unlock") : tx("قفل", "Lock")}
      >
        {drawing.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        onClick={() => toggleDrawing(drawing.id)}
        className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-text"
        title={drawing.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
        aria-label={drawing.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
      >
        {drawing.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        onClick={handleClone}
        className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-text"
        title={tx("نسخ", "Clone")}
        aria-label={tx("نسخ الرسم", "Clone drawing")}
      >
        <Copy className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => removeDrawing(drawing.id)}
        className="p-1 rounded border border-border bg-surface-2 text-muted hover:text-down"
        title={tx("حذف", "Delete")}
        aria-label={tx("حذف الرسم", "Delete drawing")}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => {
          setMobileSheetOpen(false);
          setSelectedDrawingId(null);
        }}
        className="p-1 rounded text-muted hover:text-text"
        aria-label={tx("إغلاق", "Close")}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </>
  );

  if (isMobileViewport) {
    return (
      <>
        <div
          data-testid="mobile-drawing-props-pill"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-floating text-xs"
          aria-label="Drawing properties"
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-border shrink-0"
            style={{ backgroundColor: drawing.color || "#7c3aed" }}
          />
          <span className="text-accent font-medium truncate max-w-[110px]">{localizedToolName}</span>
          <button
            type="button"
            onClick={() => setMobileSheetOpen(true)}
            className="min-h-9 px-2.5 rounded-full bg-accent/15 text-accent font-semibold"
          >
            {tx("خصائص", "Style")}
          </button>
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { locked: !drawing.locked })}
            className={`min-w-9 min-h-9 rounded-full flex items-center justify-center ${
              drawing.locked ? "text-accent bg-accent/15" : "text-muted"
            }`}
            aria-label={drawing.locked ? tx("فتح القفل", "Unlock") : tx("قفل", "Lock")}
          >
            {drawing.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => removeDrawing(drawing.id)}
            className="min-w-9 min-h-9 rounded-full flex items-center justify-center text-down"
            aria-label={tx("حذف الرسم", "Delete drawing")}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedDrawingId(null)}
            className="min-w-9 min-h-9 rounded-full flex items-center justify-center text-muted"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <MobileBottomSheet
          open={mobileSheetOpen}
          onClose={() => setMobileSheetOpen(false)}
          title={`${tx("خصائص الرسم", "Drawing Style")} · ${localizedToolName}`}
          testId="mobile-drawing-properties-sheet"
          dir={dir}
        >
          <div className="p-4 flex flex-wrap items-center gap-2.5 text-xs">{propertiesContent}</div>
        </MobileBottomSheet>
      </>
    );
  }

  return (
    <div
      className={`${
        inline ? "relative" : "absolute top-[58px] left-1/2 -translate-x-1/2 z-30"
      } flex flex-nowrap items-center gap-1.5 max-w-[calc(100%-1rem)] overflow-x-auto no-scrollbar px-2.5 py-1.5 rounded-lg glass-floating text-xs`}
      aria-label="Drawing properties"
    >
      {propertiesContent}
    </div>
  );
};
