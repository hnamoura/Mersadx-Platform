"use client";

import * as React from "react";
import {
  X,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Info,
  ArrowRight,
  Code2,
  FileCode2,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  transpilePineToMersadScript,
  type PineTranspileResult,
} from "@/lib/scripting/pine-transpiler";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";
import { check as checkMersadScript } from "@/lib/scripting/mersadscript/check";

export interface PineImportPayload {
  code: string;
  title: string;
  kind: "indicator" | "strategy";
  overlay: boolean;
  coveragePct: number;
  warningCount: number;
}

interface PineImportModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (payload: PineImportPayload) => void;
}

const SAMPLE_PINE = `//@version=5
indicator("EMA Crossover", overlay=true)
fastLen = input.int(9, "Fast Length", minval=1, maxval=200)
slowLen = input.int(21, "Slow Length", minval=1, maxval=400)
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, title="Fast EMA", color=color.blue, linewidth=2)
plot(slow, title="Slow EMA", color=color.orange, linewidth=2)
plotshape(ta.crossover(fast, slow), location=location.belowbar, color=color.green)
plotshape(ta.crossunder(fast, slow), location=location.abovebar, color=color.red)`;

interface ValidationSummary {
  ok: boolean;
  errorCount: number;
  firstError: string | null;
}

function validateMersadScript(code: string): ValidationSummary {
  if (!code.trim()) {
    return { ok: false, errorCount: 0, firstError: null };
  }
  try {
    const ast = parseMersadScript(code);
    const diags = checkMersadScript(ast);
    const errors = diags.filter((d) => d.severity === "error");
    if (errors.length > 0) {
      return {
        ok: false,
        errorCount: errors.length,
        firstError: `L${errors[0].line ?? 1}: ${errors[0].en || errors[0].code}`,
      };
    }
    return { ok: true, errorCount: 0, firstError: null };
  } catch (err) {
    return {
      ok: false,
      errorCount: 1,
      firstError: err instanceof Error ? err.message : String(err),
    };
  }
}

export function PineImportModal({ open, onClose, onInsert }: PineImportModalProps) {
  const { locale, tx } = useLocale();
  const [pineInput, setPineInput] = React.useState("");
  const [result, setResult] = React.useState<PineTranspileResult | null>(null);
  const [validation, setValidation] = React.useState<ValidationSummary | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    if (!pineInput.trim()) {
      setResult(null);
      setValidation(null);
      return;
    }
    const timer = setTimeout(() => {
      const transpiled = transpilePineToMersadScript(pineInput);
      setResult(transpiled);
      setValidation(validateMersadScript(transpiled.code));
    }, 150);
    return () => clearTimeout(timer);
  }, [open, pineInput]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPineInput(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleInsertClick = () => {
    if (!result) return;
    onInsert({
      code: result.code,
      title: result.title,
      kind: result.kind,
      overlay: result.overlay,
      coveragePct: result.coveragePct,
      warningCount: result.warnings.filter((w) => w.severity === "warning").length,
    });
    onClose();
  };

  const warningCount = result?.warnings.filter((w) => w.severity === "warning").length ?? 0;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-black/55"
      role="dialog"
      aria-modal="true"
      aria-label={tx("استيراد سكربت Pine وتحويله إلى MersadScript", "Import Pine Script to MersadScript")}
      data-testid="pine-import-modal"
    >
      <div className="glass-floating w-full max-w-5xl max-h-[90vh] rounded-2xl border border-border flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border glass-panel">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg glass-chip-active flex items-center justify-center shrink-0">
              <FileCode2 className="w-4 h-4 text-accent" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-text truncate">
                {tx("استيراد Pine Script إلى MersadScript", "Import Pine Script → MersadScript")}
              </h2>
              <p className="text-[11px] text-muted truncate">
                {tx(
                  "تحويل فوري محلي بدون إنترنت أو ذكاء اصطناعي (v4 / v5 / v6)",
                  "Instant deterministic offline transpiler — zero LLM calls (v4 / v5 / v6)"
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pine,.txt,.pinescript"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-chip px-2.5 h-7 rounded-lg text-[11px] flex items-center gap-1.5 text-text hover:opacity-90"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{tx("رفع ملف .pine", "Upload .pine")}</span>
            </button>
            <button
              type="button"
              onClick={() => setPineInput(SAMPLE_PINE)}
              className="glass-chip px-2.5 h-7 rounded-lg text-[11px] text-muted hover:text-text"
            >
              {tx("مثال", "Sample")}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tx("إغلاق", "Close")}
              className="glass-chip w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Bar */}
        {result && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-border glass-surface text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="glass-chip-active px-2 py-0.5 rounded-full font-medium tabular-nums"
                data-testid="pine-coverage-pill"
              >
                {tx(`نسبة التغطية: ${result.coveragePct}%`, `Coverage: ${result.coveragePct}%`)}
              </span>
              {result.stats.detectedVersion && (
                <span className="glass-chip px-2 py-0.5 rounded-full text-muted tabular-nums">
                  Pine v{result.stats.detectedVersion}
                </span>
              )}
              <span className="glass-chip px-2 py-0.5 rounded-full text-muted">
                {result.kind === "strategy"
                  ? tx("خبير / استراتيجية", "Expert / Strategy")
                  : tx("مؤشر", "Indicator")}
                {" · "}
                {result.overlay ? tx("تراكب", "Overlay") : tx("نافذة منفصلة", "Pane")}
              </span>
            </div>

            {validation && (
              <div
                className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-medium tabular-nums ${
                  validation.ok
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                    : "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                }`}
                data-testid="pine-validation-badge"
              >
                {validation.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{tx("MersadScript صالح (0 أخطاء)", "Valid MersadScript (0 errors)")}</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {tx(
                        `${validation.errorCount} خطأ فحص`,
                        `${validation.errorCount} checker error${validation.errorCount === 1 ? "" : "s"}`
                      )}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Dual Pane Editor */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-3 p-4 overflow-hidden">
          <div className="flex flex-col min-h-[220px] overflow-hidden">
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="pine-source-textarea"
                className="text-[11px] font-medium text-muted flex items-center gap-1.5"
              >
                <Code2 className="w-3.5 h-3.5" />
                {tx("كود Pine Script المصدر", "Source Pine Script")}
              </label>
              {result && (
                <span className="text-[10px] text-muted tabular-nums">
                  {tx(
                    `${result.stats.translatedLines}/${result.stats.totalLines} سطر`,
                    `${result.stats.translatedLines}/${result.stats.totalLines} lines`
                  )}
                </span>
              )}
            </div>
            <textarea
              id="pine-source-textarea"
              dir="ltr"
              value={pineInput}
              onChange={(e) => setPineInput(e.target.value)}
              placeholder={tx(
                "ألصق كود Pine Script v4/v5/v6 هنا أو ارفع ملف .pine...",
                "Paste Pine Script v4/v5/v6 code here or upload a .pine file..."
              )}
              className="glass-input flex-1 w-full rounded-xl p-3 font-mono text-xs leading-relaxed resize-none focus:outline-none"
              spellCheck={false}
            />
          </div>

          <div className="flex flex-col min-h-[220px] overflow-hidden">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium text-muted flex items-center gap-1.5">
                <ArrowRight className="w-3.5 h-3.5 text-accent" />
                {tx("معاينة MersadScript المحوّل", "Transpiled MersadScript Preview")}
              </span>
              {validation && !validation.ok && validation.firstError && (
                <span className="text-[10px] text-amber-400 truncate max-w-[240px]" dir="ltr">
                  {validation.firstError}
                </span>
              )}
            </div>
            <pre
              dir="ltr"
              data-testid="pine-transpiled-preview"
              className="glass-surface flex-1 w-full rounded-xl border border-border p-3 font-mono text-xs leading-relaxed overflow-auto text-text whitespace-pre"
            >
              {result?.code ||
                tx(
                  "// ستظهر معاينة MersadScript هنا فور لصق الكود...",
                  "# Transpiled MersadScript preview will appear here..."
                )}
            </pre>
          </div>
        </div>

        {/* Warnings Panel */}
        {result && result.warnings.length > 0 && (
          <div className="px-4 pb-3">
            <div
              className="glass-surface rounded-xl border border-border max-h-32 overflow-y-auto divide-y divide-border/50"
              data-testid="pine-warnings-list"
            >
              {result.warnings.map((w, idx) => (
                <div key={`${w.code}-${w.line}-${idx}`} className="flex items-start gap-2 px-3 py-1.5 text-[11px]">
                  {w.severity === "warning" ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                  )}
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded glass-chip shrink-0 tabular-nums">
                    L{w.line}
                  </span>
                  <span className="text-text/90 leading-snug">
                    {locale === "ar" ? w.messageAr : w.messageEn}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border glass-panel">
          <div className="text-[11px] text-muted tabular-nums">
            {result
              ? tx(
                  `${warningCount} تحذير · ${result.unsupportedLines.length} سطر غير مدعوم`,
                  `${warningCount} warning${warningCount === 1 ? "" : "s"} · ${result.unsupportedLines.length} unsupported line${result.unsupportedLines.length === 1 ? "" : "s"}`
                )
              : tx("يدعم المؤشرات والاستراتيجيات (expert)", "Supports indicators and strategies (expert)")}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-chip px-3 h-8 rounded-lg text-xs text-muted hover:text-text"
            >
              {tx("إلغاء", "Cancel")}
            </button>
            <button
              type="button"
              onClick={handleInsertClick}
              disabled={!result || !result.code.trim()}
              className="glass-chip-active px-4 h-8 rounded-lg text-xs font-semibold text-accent disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="pine-insert-btn"
            >
              {tx("إدراج في المحرر", "Insert into Editor")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
