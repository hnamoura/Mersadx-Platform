"use client";

import * as React from "react";
import { useChartStore, ELLIOTT_DEGREES } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Eye, EyeOff, Lock, Unlock, Trash2, Copy, X, Bookmark, ArrowLeftRight, AlignLeft, AlignCenter, AlignRight, Layers } from "lucide-react";

const QUICK_COLORS = ["#7c3aed", "#3b82f6", "#22c55e", "#ef4444", "#f59e0b"];

export const DrawingPropertiesBar: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const {
    drawings,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawingIds,
    toggleSelectDrawing,
    groupSelectedDrawings,
    cloneDrawing,
    updateDrawing,
    removeDrawing,
    toggleDrawing,
    drawingTemplates,
    saveDrawingTemplate,
    deleteDrawingTemplate,
  } = useChartStore();
  const { tx } = useLocale();
  const [tplOpen, setTplOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState("");
  const [grpName, setGrpName] = React.useState("");

  const drawing = React.useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) ?? null,
    [drawings, selectedDrawingId]
  );

  if (!drawing) return null;

  const handleClone = () => {
    cloneDrawing(drawing.id);
  };

  return (
    <div
      className={`${
        inline ? "relative" : "absolute top-12 left-1/2 -translate-x-1/2 z-30"
      } flex flex-wrap items-center gap-1.5 max-w-[calc(100%-1rem)] px-2.5 py-1.5 rounded-lg border border-border bg-surface/95 backdrop-blur shadow-xl text-xs`}
      aria-label="Drawing properties"
    >
      <span className="font-mono text-[11px] text-accent px-1.5 py-0.5 rounded bg-accent/10">
        {drawing.tool}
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
        className="rounded border border-border bg-surface-2 px-1 py-0.5 text-[11px] text-text outline-none"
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
            lineStyle: drawing.lineStyle === "dashed" ? "solid" : "dashed",
          })
        }
        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
          drawing.lineStyle === "dashed"
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("نمط الخط", "Line style")}
        aria-label={tx("نمط الخط", "Line style")}
      >
        {drawing.lineStyle === "dashed" ? "---" : "───"}
      </button>

      <input
        type="text"
        value={drawing.label ?? ""}
        onChange={(e) => updateDrawing(drawing.id, { label: e.target.value })}
        placeholder={tx("تسمية / BOS…", "Label / BOS…")}
        className="w-24 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] text-text outline-none focus:border-accent"
        aria-label={tx("تسمية الرسم", "Drawing label")}
      />

      {drawing.tool.startsWith("elliott") && (
        <select
          value={drawing.degree ?? "Primary"}
          onChange={(e) => updateDrawing(drawing.id, { degree: e.target.value })}
          className="rounded border border-border bg-surface-2 px-1 py-0.5 text-[10px] text-text outline-none"
          title={tx("درجة الموجة", "Wave Degree")}
        >
          {ELLIOTT_DEGREES.map((deg) => (
            <option key={deg} value={deg}>
              {deg}
            </option>
          ))}
        </select>
      )}

      {(drawing.tool === "rectangle" || drawing.tool === "flat-channel") && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { extendLeft: !drawing.extendLeft })}
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
              drawing.extendLeft
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تمديد المستطيل يساراً", "Extend Left")}
          >
            ⇤
          </button>
          <button
            type="button"
            onClick={() => updateDrawing(drawing.id, { extendRight: !drawing.extendRight })}
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono flex items-center gap-0.5 ${
              drawing.extendRight
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("تمديد المستطيل يميناً", "Extend Right")}
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>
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
        </div>
      )}

      <button
        type="button"
        onClick={() => toggleSelectDrawing(drawing.id)}
        className={`px-1.5 py-0.5 rounded border text-[10px] flex items-center gap-1 ${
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
            className="w-20 rounded border border-border bg-surface-2 px-1 py-0.5 text-[10px] outline-none"
          />
          <button
            type="button"
            onClick={() => {
              groupSelectedDrawings(grpName || "Group");
              setGrpName("");
            }}
            className="px-1.5 py-0.5 rounded bg-accent text-white text-[10px]"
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
                className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!tplName.trim()) return;
                  saveDrawingTemplate(tplName, drawing);
                  setTplName("");
                }}
                className="px-2 py-0.5 rounded bg-accent text-white text-[10px]"
              >
                {tx("حفظ", "Save")}
              </button>
            </div>
            {drawingTemplates.map((t) => (
              <div
                key={t.id}
                className="w-full px-1.5 py-1 rounded hover:bg-surface-2 flex items-center justify-between gap-1 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => {
                    updateDrawing(drawing.id, {
                      color: t.color,
                      lineWidth: t.lineWidth,
                      lineStyle: t.lineStyle,
                      degree: t.degree,
                    });
                    setTplOpen(false);
                  }}
                  className="text-start truncate flex-1 flex items-center gap-1.5"
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                  <span className="truncate">{t.name}</span>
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
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() =>
          updateDrawing(drawing.id, {
            visibilityTf: drawing.visibilityTf === "current" ? "all" : "current",
          })
        }
        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
          drawing.visibilityTf === "current"
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("ظهور الرسم حسب الإطار الزمني", "Timeframe visibility")}
        aria-label={tx("ظهور الرسم حسب الإطار", "Timeframe visibility")}
      >
        {drawing.visibilityTf === "current" ? tx("الإطار الحالي", "Curr TF") : tx("كل الأطر", "All TF")}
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
        onClick={() => setSelectedDrawingId(null)}
        className="p-1 rounded text-muted hover:text-text"
        aria-label={tx("إغلاق", "Close")}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
