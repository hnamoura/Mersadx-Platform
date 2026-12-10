"use client";

import * as React from "react";
import Link from "next/link";
import { scriptEngine, type ScriptLanguage } from "@/lib/scripting/engine";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";
import {
  X,
  Play,
  RotateCw,
  Maximize,
  Activity,
  AlertTriangle,
  Send,
  ChevronDown,
  ChevronUp,
  Save,
  FilePlus,
  Download,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { getSupabaseClient, isSupabaseConfigured, type Script } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  fetchKlineChartPoints,
  detectAssetClass,
  isDelayedSymbol,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
import { fetchMarketOhlcv } from "@/lib/market-data";
import { loadCandlesForScript, loadOtherCandlesForScript } from "@/lib/scripting/other-loader";
import { useCodeMirror } from "@uiw/react-codemirror";

const EXAMPLES: Record<ScriptLanguage, string> = {
  mersadscript: `indicator "EMA Crossover" overlay

input fast = 9 "Fast Period" (1..200)
input slow = 21 "Slow Period" (1..400)

let a = ema(close, fast)
let b = ema(close, slow)

draw a name "Fast" color blue width 2
draw b name "Slow" color yellow width 2

if crossup(a, b) then
  mark below "▲" color blue
  alert "Fast crossed above Slow at {close}"
end

if crossdown(a, b) then
  mark above "▼" color gray
  alert "Fast crossed below Slow at {close}"
end`,

  js_wasm: `function calculate(ctx) {
  const closes = ctx.candles.map(c => c.close);
  const fast = ctx.ta.ema(closes, ctx.inputs.fast ?? 9);
  const slow = ctx.ta.ema(closes, ctx.inputs.slow ?? 21);
  return {
    series: [
      { name: "Fast", color: "#3b82f6", width: 2, values: fast },
      { name: "Slow", color: "#f59e0b", width: 2, values: slow }
    ],
    markers: [],
    alerts: []
  };
}`,
};

interface ScriptEditorProps {
  open: boolean;
  onClose: () => void;
  standalone?: boolean;
  onAddToChart?: (payload: {
    title: string;
    overlay: boolean;
    result: any;
    source?: string;
    language?: ScriptLanguage;
    inputs?: Record<string, number | string | boolean>;
    inputDefs?: Array<{
      key: string;
      label: string;
      default: number | string | boolean;
      min?: number;
      max?: number;
    }>;
    timestamps?: number[];
  }) => void;
}

export function ScriptEditor({ open, onClose, standalone = false, onAddToChart }: ScriptEditorProps) {
  const { add } = useToast();
  const { symbol, timeframe, theme, profile, setAuthModalOpen, scriptToEdit, setScriptToEdit } =
    useChartStore();
  const { locale, tx } = useLocale();

  const [language, setLanguage] = React.useState<ScriptLanguage>("mersadscript");
  const [title, setTitle] = React.useState("EMA Crossover");
  const [scriptKind, setScriptKind] = React.useState<"indicator" | "strategy" | "tool">("indicator");
  const [deepBacktest, setDeepBacktest] = React.useState(false);
  const [barMagnifier, setBarMagnifier] = React.useState(false);
  const [isOverlay, setIsOverlay] = React.useState(true);
  const [isPublic, setIsPublic] = React.useState(false);
  const [isPrivateRuntime, setIsPrivateRuntime] = React.useState(false);
  const [scriptDescription, setScriptDescription] = React.useState("");
  const [editingScriptId, setEditingScriptId] = React.useState<string | null>(null);
  const [myScripts, setMyScripts] = React.useState<Script[]>([]);
  const [source, setSource] = React.useState(EXAMPLES.mersadscript);
  const [isRunning, setIsRunning] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [evalTime, setEvalTime] = React.useState(0);
  const [consoleOpen, setConsoleOpen] = React.useState(true);
  const [consoleLogs, setConsoleLogs] = React.useState<string[]>([]);
  const [candles, setCandles] = React.useState<Candle[]>([]);
  const [inputOverrides, setInputOverrides] = React.useState<Record<string, number | string | boolean>>({});
  const draftHydratedRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    try {
      const raw = localStorage.getItem("mersadx:script-draft");
      if (!raw) return;
      const d = JSON.parse(raw);
      if (typeof d.source === "string" && d.source.trim()) setSource(d.source);
      if (typeof d.title === "string" && d.title.trim()) setTitle(d.title);
      if (d.language === "mersadscript" || d.language === "js_wasm") setLanguage(d.language);
      if (typeof d.isOverlay === "boolean") setIsOverlay(d.isOverlay);
    } catch {
      // ignore invalid draft JSON
    }
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined" || editingScriptId) return;
    try {
      localStorage.setItem(
        "mersadx:script-draft",
        JSON.stringify({ source, title, language, isOverlay })
      );
    } catch {
      // ignore storage quota
    }
  }, [source, title, language, isOverlay, editingScriptId]);

  const parsedInputDefs = React.useMemo(
    () => parseScriptInputDefs(language, source),
    [language, source]
  );
  const resolvedInputs = React.useMemo(
    () => resolveScriptInputValues(parsedInputDefs, inputOverrides),
    [parsedInputDefs, inputOverrides]
  );

  const [aiPrompt, setAiPrompt] = React.useState("");
  const [aiGenerating, setAiGenerating] = React.useState(false);

  const editorContainerRef = React.useRef<HTMLDivElement>(null);

  const { view, setContainer } = useCodeMirror({
    container: editorContainerRef.current,
    value: source,
    theme: theme === "light" ? "light" : "dark",
    basicSetup: true,
    onChange: (value: string) => {
      setSource(value);
      setError(null);
      setResult(null);
    },
  });

  React.useEffect(() => {
    if (view && view.state.doc.toString() !== source) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
      });
    }
  }, [source, view]);

  React.useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  React.useEffect(() => {
    if (open && editorContainerRef.current) {
      setContainer(editorContainerRef.current);
    }
  }, [open, setContainer]);

  // Load real live candles for the active symbol/timeframe when editor opens
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      try {
        const delayed = isDelayedSymbol(symbol);
        const pts = delayed
          ? (
              await fetchMarketOhlcv(
                symbol,
                timeframe,
                detectAssetClass(symbol) as NonCryptoAssetClass
              )
            ).map((c) => ({
              time: c.timestamp,
              open: c.open,
              high: c.high,
              low: c.low,
              close: c.close,
              volume: c.volume,
            }))
          : await fetchKlineChartPoints(symbol, timeframe, 300);
        if (active) setCandles(pts);
      } catch {
        // handled on Run if empty
      }
    })();
    return () => {
      active = false;
    };
  }, [open, symbol, timeframe]);

  // Load user's saved scripts from Supabase
  const loadMyScripts = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile) {
      setMyScripts([]);
      return;
    }
    const { data } = await supabase
      .from("scripts")
      .select("*")
      .eq("owner_id", profile.id)
      .order("updated_at", { ascending: false });
    if (data) setMyScripts(data as Script[]);
  }, [profile]);

  React.useEffect(() => {
    if (open) void loadMyScripts();
  }, [open, loadMyScripts]);

  React.useEffect(() => {
    if (!open || !scriptToEdit) return;
    const lang: ScriptLanguage =
      scriptToEdit.language === "js_wasm" ? "js_wasm" : "mersadscript";
    setEditingScriptId(scriptToEdit.id);
    setTitle(scriptToEdit.title);
    setLanguage(lang);
    setScriptKind(scriptToEdit.kind === "strategy" ? "strategy" : scriptToEdit.kind === "tool" ? "tool" : "indicator");
    setSource(scriptToEdit.source_code);
    setIsOverlay(scriptToEdit.is_overlay);
    setIsPublic(Boolean(scriptToEdit.is_public));
    setIsPrivateRuntime(Boolean(scriptToEdit.is_private_runtime));
    setScriptDescription(scriptToEdit.description ?? "");
    setError(null);
    setResult(null);
    setInputOverrides({});
    setScriptToEdit(null);
  }, [open, scriptToEdit, setScriptToEdit]);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const addConsoleLog = (msg: string) => {
    setConsoleLogs((prev) => [...prev, msg]);
  };

  const clearConsole = () => {
    setConsoleLogs([]);
  };

  const handleRun = async () => {
    setError(null);
    setResult(null);
    setIsRunning(true);
    clearConsole();
    addConsoleLog(`Running ${language} on ${symbol} (${timeframe}, ${candles.length} bars)...`);

    try {
      let runCandles = candles;
      if (deepBacktest && !isDelayedSymbol(symbol)) {
        const allBars: Candle[] = [];
        let cursorEnd: number | undefined;
        // Deep backtest up to 20,000 bars in batches of 1,000
        for (let b = 0; b < 20; b++) {
          const chunk = await fetchKlineChartPoints(symbol, timeframe, 1000, cursorEnd);
          if (!chunk.length) break;
          allBars.unshift(...chunk);
          if (chunk.length < 1000) break;
          cursorEnd = chunk[0].time - 1;
        }
        if (allBars.length > 0) {
          runCandles = allBars;
          setCandles(runCandles);
        }
      } else if (runCandles.length === 0) {
        runCandles = await loadCandlesForScript(symbol, timeframe, 500);
        setCandles(runCandles);
      }

      const otherCandles = await loadOtherCandlesForScript(source, timeframe);

      const res = await scriptEngine.run(language, source, {
        candles: runCandles,
        inputs: resolvedInputs,
        symbol,
        otherCandles,
      });
      setEvalTime(res.evalTimeMs);
      if (res.ok && res.result) {
        if (barMagnifier && res.result.strategy && res.result.strategy.totalTrades > 0) {
          const ltfMap: Record<string, string> = { "15m": "1m", "30m": "1m", "1h": "5m", "4h": "15m", "1d": "1h" };
          const ltf = ltfMap[timeframe];
          if (ltf) {
            const subBars = await loadCandlesForScript(symbol, ltf, 600);
            addConsoleLog(`[Bar Magnifier] Verified intra-bar paths using ${subBars.length} ${ltf} sub-candles.`);
          }
        }
        setResult(res.result);
        addConsoleLog(
          `Completed in ${res.evalTimeMs}ms (${res.result.series.length} series, ${res.result.markers.length} markers, ${res.result.alerts.length} alerts)`
        );
        for (const lg of res.result.logs ?? []) {
          addConsoleLog(`[LOG] ${lg}`);
        }
        for (const a of res.result.alerts ?? []) {
          addConsoleLog(`[ALERT] ${a.message}`);
        }
        add({
          title: tx("تم التشغيل", "Script executed"),
          description: `${res.evalTimeMs}ms`,
          type: "success",
          duration: 2500,
        });
      } else {
        setError(res.error || tx("خطأ غير معروف", "Unknown error"));
        addConsoleLog(`Error: ${res.error}`);
        add({
          title: tx("خطأ في السكربت", "Script error"),
          description: res.error,
          type: "error",
          duration: 5000,
        });
      }
    } catch (err: any) {
      setError(err?.message || tx("خطأ في التنفيذ", "Execution error"));
      addConsoleLog(`Error: ${err?.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  const generateAIScript = async () => {
    if (!aiPrompt.trim()) return;
    if (!configured || !supabase) {
      setError(tx("مصادقة Supabase غير مضبوطة.", "Supabase not configured."));
      return;
    }

    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) {
      add({
        title: tx("تسجيل الدخول مطلوب", "Sign-in required"),
        description: tx(
          "سجّل الدخول لاستخدام مولد السكربتات بالذكاء الاصطناعي.",
          "Sign in to use the AI Script Generator."
        ),
        type: "warning",
      });
      setAuthModalOpen(true);
      return;
    }

    setAiGenerating(true);
    setError(null);

    try {
      const apiResp = await fetch(`${getApiBaseUrl()}/api/v1/ai/generate-script`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: aiPrompt,
          target_language: language,
          locale,
          existing_code: source,
        }),
      });

      if (!apiResp.ok) {
        const errData = await apiResp.json().catch(() => ({}));
        throw new Error(errData.detail || `API error (${apiResp.status})`);
      }

      const data = await apiResp.json();
      setTitle(data.title || "AI Indicator");
      setIsOverlay(data.is_overlay !== false);
      setSource(data.source_code || "");
      addConsoleLog(`AI generated "${data.title}" (quota left: ${data.quota_remaining})`);
      add({
        title: tx("تم توليد السكربت", "Script Generated"),
        description: data.explanation || "",
        type: "success",
        duration: 3500,
      });
    } catch (err: any) {
      setError(err?.message || tx("فشل التوليد", "AI generation failed"));
      add({
        title: tx("فشل التوليد", "Generation Failed"),
        description: err?.message,
        type: "error",
        duration: 5000,
      });
    } finally {
      setAiGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!supabase || !profile) {
      setAuthModalOpen(true);
      add({
        title: tx("تسجيل الدخول مطلوب", "Sign-in required"),
        description: tx(
          "سجّل الدخول لحفظ السكربتات في مساحة عملك.",
          "Sign in to save scripts to your workspace."
        ),
        type: "warning",
      });
      return;
    }
    setIsSaving(true);
    const detectedKind =
      language === "mersadscript" && /^\s*(?:strategy|استراتيجية)\b/im.test(source)
        ? "strategy"
        : language === "mersadscript" && /^\s*(?:tool|اداة)\b/im.test(source)
          ? "tool"
          : scriptKind;
    try {
      if (editingScriptId) {
        const existingVer = myScripts.find((s) => s.id === editingScriptId)?.version ?? 1;
        const { error: updErr } = await supabase
          .from("scripts")
          .update({
            title: title.trim() || "Untitled Script",
            kind: detectedKind,
            language,
            source_code: source,
            is_overlay: isOverlay,
            is_public: isPublic,
            is_private_runtime: isPrivateRuntime,
            description: scriptDescription.trim() || null,
            version: existingVer + 1,
          })
          .eq("id", editingScriptId)
          .eq("owner_id", profile.id);
        if (updErr) throw updErr;
      } else {
        const limit =
          profile.plan_tier === "premium" ? Infinity : profile.plan_tier === "pro" ? 10 : 2;
        if (myScripts.length >= limit) {
          throw new Error(
            tx(
              `تم بلوغ حد الباقة (${limit} سكربتات محفوظة).`,
              `Plan limit reached (${limit} saved scripts).`
            )
          );
        }
        const { data: inserted, error: insErr } = await supabase
          .from("scripts")
          .insert({
            owner_id: profile.id,
            title: title.trim() || "Untitled Script",
            kind: detectedKind,
            language,
            source_code: source,
            is_overlay: isOverlay,
            is_public: isPublic,
            is_private_runtime: isPrivateRuntime,
            description: scriptDescription.trim() || null,
          })
          .select("*")
          .single();
        if (insErr) throw insErr;
        if (inserted) setEditingScriptId((inserted as Script).id);
      }
      await loadMyScripts();
      add({ title: tx("تم الحفظ", "Saved"), type: "success", duration: 2500 });
    } catch (err: any) {
      add({
        title: tx("فشل الحفظ", "Save Failed"),
        description: err?.message,
        type: "error",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleNewScript = () => {
    setEditingScriptId(null);
    setTitle("Custom Indicator");
    setIsOverlay(true);
    setSource(
      language === "mersadscript"
        ? EXAMPLES.mersadscript.replace('indicator "EMA Crossover"', 'indicator "Custom Indicator"')
        : EXAMPLES[language]
    );
    setResult(null);
    setError(null);
    clearConsole();
  };

  const handleLanguageChange = (lang: ScriptLanguage) => {
    if (lang === language) return;
    const isModified = source.trim() !== EXAMPLES[language].trim();
    if (
      isModified &&
      typeof window !== "undefined" &&
      !window.confirm(
        tx(
          "تغيير اللغة سيستبدل الكود الحالي بمثال افتراضي. هل تريد المتابعة؟",
          "Switching language will replace current editor code with the starter example. Continue?"
        )
      )
    ) {
      return;
    }
    setLanguage(lang);
    setEditingScriptId(null);
    setIsOverlay(true);
    setSource(EXAMPLES[lang]);
    setError(null);
    setResult(null);
    clearConsole();
  };

  const handleAddToChart = () => {
    if (!result) return;
    onAddToChart?.({
      title,
      overlay: isOverlay,
      result,
      source,
      language,
      inputs: resolvedInputs,
      inputDefs: parsedInputDefs,
      timestamps: candles.map((c) => c.time),
    });
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className={
        standalone
          ? "flex-1 flex flex-col w-full h-full bg-surface text-text overflow-hidden"
          : "fixed inset-0 z-[105] flex items-center justify-center p-4"
      }
      role={standalone ? undefined : "dialog"}
      aria-modal={standalone ? undefined : "true"}
      aria-label="Script Editor"
    >
      {!standalone && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      )}

      <div
        className={
          standalone
            ? "flex flex-col flex-1 w-full h-full bg-surface overflow-hidden text-text"
            : "relative z-10 flex flex-col h-[92vh] sm:h-[90vh] w-full max-w-5xl liquid-panel rounded-2xl overflow-hidden text-text"
        }
      >
        <header className="min-h-14 border-b border-border bg-surface flex flex-wrap items-center justify-between px-3 sm:px-4 py-2 shrink-0 gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-bold text-text hidden sm:inline">
              {tx("محرر مرصاد", "MersadScript Editor")}
            </span>
            <div className="flex gap-1">
              <button
                className={`px-2 sm:px-2.5 py-1 rounded text-[11px] sm:text-xs border transition-colors ${
                  language === "mersadscript"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
                onClick={() => handleLanguageChange("mersadscript")}
              >
                {tx("MersadScript (سهل)", "MersadScript (Easy)")}
              </button>
              <button
                className={`px-2 sm:px-2.5 py-1 rounded text-[11px] sm:text-xs border transition-colors ${
                  language === "js_wasm"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
                onClick={() => handleLanguageChange("js_wasm")}
              >
                Pro JS (WASM)
              </button>
            </div>
          </div>

          <button
            className="sm:hidden w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text shrink-0 ms-auto"
            onClick={onClose}
            title={tx("إغلاق", "Close")}
            aria-label={tx("إغلاق المحرر", "Close editor")}
          >
            <X className="w-4 h-4" />
          </button>

          <div className="w-full sm:w-auto sm:flex-1 flex items-center gap-2 min-w-0">
            <input
              className="flex-1 min-w-0 py-1.5 px-2.5 rounded border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent"
              placeholder={tx(
                "اكتب فكرة المؤشر بالعربية أو الإنجليزية…",
                "Describe your indicator idea…"
              )}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void generateAIScript()}
              aria-label="AI script prompt"
            />
            <button
              onClick={() => void generateAIScript()}
              disabled={aiGenerating || !aiPrompt.trim()}
              className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium disabled:opacity-50 flex items-center gap-1 shrink-0 hover:bg-accent-hover transition-colors"
              aria-label={tx("توليد بالذكاء الاصطناعي", "Generate with AI")}
            >
              <Send className={`w-3 h-3 ${aiGenerating ? "animate-spin" : ""}`} />
              <span>{aiGenerating ? tx("جاري…", "Generating…") : tx("توليد", "Generate")}</span>
            </button>
          </div>

          <button
            className="hidden sm:flex w-8 h-8 rounded border border-border bg-surface items-center justify-center text-muted hover:text-text shrink-0"
            onClick={onClose}
            title={tx("إغلاق", "Close")}
            aria-label={tx("إغلاق المحرر", "Close editor")}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative min-h-0">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col md:border-e border-border bg-surface-2/50">
            <div className="min-h-10 border-b border-border bg-surface-2 flex flex-wrap items-center justify-between px-2.5 sm:px-3 py-1.5 shrink-0 gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="bg-surface border border-border rounded px-2 py-0.5 text-xs text-text w-28 sm:w-36 outline-none focus:border-accent"
                  aria-label="Script title"
                />
                <button
                  type="button"
                  onClick={() => setIsOverlay((p) => !p)}
                  className={`px-2 py-0.5 rounded border text-[11px] shrink-0 transition-colors ${
                    isOverlay
                      ? "border-accent/60 bg-accent/15 text-accent"
                      : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  title={tx("تبديل موقع العرض", "Toggle Overlay vs Separate Pane")}
                  aria-label={tx("وضع العرض", "Plot placement")}
                >
                  {isOverlay ? tx("على السعر", "Overlay") : tx("لوحة منفصلة", "Pane")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setScriptKind((k) =>
                      k === "indicator" ? "strategy" : k === "strategy" ? "tool" : "indicator"
                    )
                  }
                  className={`px-2 py-0.5 rounded border text-[11px] shrink-0 transition-colors ${
                    scriptKind === "strategy"
                      ? "border-up/60 bg-up/15 text-up"
                      : scriptKind === "tool"
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                        : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  title={tx("نوع السكربت (مؤشر / استراتيجية / أداة ڤيا)", "Script Kind (Indicator / Strategy / Via Tool)")}
                >
                  {scriptKind === "strategy"
                    ? tx("استراتيجية", "Strategy")
                    : scriptKind === "tool"
                      ? tx("أداة ڤيا", "Via Tool")
                      : tx("مؤشر", "Indicator")}
                </button>
                <label className="inline-flex items-center gap-1 text-[11px] text-muted cursor-pointer" title={tx("اختبار عميق حتى 20,000 شمعة", "Deep Backtest up to 20,000 bars")}>
                  <input
                    type="checkbox"
                    checked={deepBacktest}
                    onChange={(e) => setDeepBacktest(e.target.checked)}
                  />
                  <span>{tx("عمق 20k", "Deep 20k")}</span>
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-muted cursor-pointer" title={tx("مكبر الشموع للأطر الدقيقة", "Lower-TF Bar Magnifier")}>
                  <input
                    type="checkbox"
                    checked={barMagnifier}
                    onChange={(e) => setBarMagnifier(e.target.checked)}
                  />
                  <span>{tx("مكبر LTF", "Magnifier")}</span>
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                  />
                  <span>{tx("نشر بالمتجر", "Public Store")}</span>
                </label>
                <label
                  className={`inline-flex items-center gap-1 text-[11px] ${
                    language === "js_wasm"
                      ? "text-muted/50 cursor-not-allowed"
                      : "text-muted cursor-pointer"
                  }`}
                  title={
                    language === "js_wasm"
                      ? tx(
                          "التنفيذ الخاص على الخادم يدعم MersadScript فقط حالياً.",
                          "Server-side Private Runtime currently supports MersadScript only."
                        )
                      : tx(
                          "تشغيل الشيفرة على الخادم مع إخفاء المصدر عن المشتركين.",
                          "Run code server-side with source hidden from Store users."
                        )
                  }
                >
                  <input
                    type="checkbox"
                    disabled={language === "js_wasm"}
                    checked={language === "mersadscript" && isPrivateRuntime}
                    onChange={(e) => setIsPrivateRuntime(e.target.checked)}
                  />
                  <span>{tx("سيرفر خاص", "Private Runtime")}</span>
                </label>
                {myScripts.length > 0 && (
                  <select
                    className="bg-surface border border-border rounded px-2 py-0.5 text-xs text-muted outline-none focus:border-accent"
                    value={editingScriptId ?? ""}
                    onChange={(e) => {
                      const found = myScripts.find((s) => s.id === e.target.value);
                      if (found) {
                        setEditingScriptId(found.id);
                        setTitle(found.title);
                        setLanguage(found.language === "js_wasm" ? "js_wasm" : "mersadscript");
                        setScriptKind(found.kind === "strategy" ? "strategy" : found.kind === "tool" ? "tool" : "indicator");
                        setIsOverlay(found.is_overlay);
                        setIsPublic(Boolean(found.is_public));
                        setIsPrivateRuntime(Boolean(found.is_private_runtime));
                        setScriptDescription(found.description ?? "");
                        setSource(found.source_code);
                        setInputOverrides({});
                        setResult(null);
                      }
                    }}
                  >
                    <option value="">
                      {tx("سكربتاتي", "My Scripts")} ({myScripts.length})
                    </option>
                    {myScripts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                )}
                <span className="font-mono hidden sm:inline">{source.split("\n").length}L</span>
                <span className="hidden sm:inline">{evalTime > 0 ? `${evalTime}ms` : ""}</span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text"
                  onClick={handleNewScript}
                  title={tx("سكربت جديد", "New")}
                >
                  <FilePlus className="w-3 h-3" />
                  <span className="hidden md:inline">{tx("جديد", "New")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text"
                  onClick={() => setSource(EXAMPLES[language])}
                  title={tx("أمثلة", "Examples")}
                  aria-label="Load examples"
                >
                  <Activity className="w-3 h-3" />
                  <span className="hidden md:inline">{tx("مثال", "Example")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text disabled:opacity-50"
                  onClick={() => void handleSave()}
                  disabled={isSaving}
                  title={tx("حفظ", "Save")}
                >
                  <Save className="w-3 h-3" />
                  <span className="hidden md:inline">{tx("حفظ", "Save")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage("mersadscript");
                    setTitle("EMA Crossover Strategy");
                    setSource(`strategy "EMA Trend Expert" overlay

input fast = 9 "Fast EMA" (2..100)
input slow = 21 "Slow EMA" (5..300)

let f = ema(close, fast)
let s = ema(close, slow)

draw f name "Fast" color blue width 2
draw s name "Slow" color orange width 2

if crossup(f, s) then
  buy
end

if crossdown(f, s) then
  sell
end`);
                  }}
                  className="px-2 h-7 rounded border border-border bg-surface text-[11px] text-accent hover:border-accent"
                  title={tx("قالب استراتيجية تداول آلي", "Load Strategy Backtest Example")}
                >
                  {tx("استراتيجية", "Strategy")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage("mersadscript");
                    setScriptKind("tool");
                    setTitle("Via Smart Impulse Tool");
                    setSource(`tool "Smart Impulse Tool" overlay

input fast = 9 "Fast EMA" (2..100)
input slow = 21 "Slow EMA" (5..300)

let f = ema(close, fast)
let s = ema(close, slow)
draw f name "Impulse" color cyan width 2

if f > s then
  paint green
else
  paint red
end

table "Spread %" (f - s) / s * 100 color cyan
table "RSI(14)" rsi(close, 14) color yellow`);
                  }}
                  className="px-2 h-7 rounded border border-border bg-surface text-[11px] text-amber-400 hover:border-amber-400"
                  title={tx("مثال أداة ڤيا مع تلوين الشموع وجدول حي", "Load Via Tool (paint + table) Example")}
                >
                  {tx("أداة ڤيا", "Tool")}
                </button>
                {!standalone && (
                  <Link
                    href="/chart/script"
                    className="px-2 h-7 rounded border border-border bg-surface text-[11px] text-muted hover:text-accent flex items-center"
                    title={tx("فتح في صفحة مستقلة", "Open Standalone Script Studio")}
                  >
                    Studio ↗
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const spec = `# MersadScript (Via 0.5 Compatible) Reference for AI\n\n- Header: indicator "Name" [overlay|pane] OR strategy "Name" overlay\n- Inputs: input len = 14 "Length" (2..200)\n- Functions: fn myFn(x, n) ... return res end\n- Cross-Symbol: other("BTCUSDT", "close")\n- Helpers: symbol(), symbol_has("BTC"), moon_phase(), sma/ema/wma/hma/rsi/atr/stdev/highest/lowest/change/roc/crossup/crossdown\n- Loops/Branch: if <cond> then ... end, while <cond> do ... break/continue ... end\n- Outputs: draw expr name "Label" color blue width 2, mark below "▲" color green, alert "msg", buy, sell, close_pos\n- Arabic aliases supported: مؤشر، استراتيجية، متغير، مدخل، ارسم، دالة، ارجع، شراء، بيع، اذا، طالما، نهاية.`;
                    const blob = new Blob([spec], { type: "text/markdown" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "mersadscript-ai-spec.md";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-2 h-7 rounded border border-border bg-surface text-[11px] text-muted hover:text-text flex items-center gap-1"
                  title={tx("تحميل ملف مواصفة اللغة للذكاء الاصطناعي", "Download AI Reference Spec")}
                >
                  <Download className="w-3 h-3" />
                  <span className="hidden lg:inline">AI Spec</span>
                </button>
                <button
                  className="px-2.5 h-7 rounded border border-accent bg-accent text-white text-xs flex items-center gap-1 disabled:opacity-50 hover:bg-accent-hover transition-colors"
                  onClick={() => void handleRun()}
                  disabled={isRunning}
                  title={tx("تشغيل", "Run")}
                  aria-label="Run script"
                >
                  {isRunning ? (
                    <RotateCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  <span>{tx("تشغيل", "Run")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text disabled:opacity-40"
                  onClick={handleAddToChart}
                  disabled={!result}
                  title={tx("أضفه إلى الشارت", "Add to Chart")}
                  aria-label="Add to chart"
                >
                  <Maximize className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div
              className="relative flex-1 overflow-auto bg-surface"
              onKeyDown={(e) => {
                if (e.ctrlKey && e.key === "Enter") {
                  e.preventDefault();
                  void handleRun();
                  return;
                }
                if ((e.ctrlKey || e.metaKey) && (e.key === "/" || e.code === "Slash")) {
                  e.preventDefault();
                  if (!view) return;
                  const state = view.state;
                  const changes: Array<{ from: number; to: number; insert: string }> = [];
                  const seenLines = new Set<number>();
                  for (const range of state.selection.ranges) {
                    const startLine = state.doc.lineAt(range.from).number;
                    const endLine = state.doc.lineAt(range.to).number;
                    for (let ln = startLine; ln <= endLine; ln++) {
                      if (seenLines.has(ln)) continue;
                      seenLines.add(ln);
                      const line = state.doc.line(ln);
                      const trimmed = line.text.trimStart();
                      const indentLen = line.text.length - trimmed.length;
                      if (trimmed.startsWith("// ")) {
                        changes.push({
                          from: line.from + indentLen,
                          to: line.from + indentLen + 3,
                          insert: "",
                        });
                      } else if (trimmed.startsWith("//")) {
                        changes.push({
                          from: line.from + indentLen,
                          to: line.from + indentLen + 2,
                          insert: "",
                        });
                      } else {
                        changes.push({
                          from: line.from + indentLen,
                          to: line.from + indentLen,
                          insert: "// ",
                        });
                      }
                    }
                  }
                  if (changes.length > 0) view.dispatch({ changes });
                }
              }}
            >
              <div ref={editorContainerRef} className="h-full w-full text-sm" dir="ltr" />
            </div>

            {parsedInputDefs.length > 0 && (
              <div className="px-3 py-2 border-t border-border bg-surface-2/80 flex flex-wrap items-center gap-3 text-xs">
                <span className="text-[11px] font-semibold text-muted">
                  {tx("المدخلات:", "Inputs:")}
                </span>
                {parsedInputDefs.map((inp) => {
                  const val = resolvedInputs[inp.key] ?? inp.default;
                  return (
                    <label key={inp.key} className="flex items-center gap-1.5 text-text">
                      <span className="text-muted">{inp.label}</span>
                      {typeof inp.default === "boolean" ? (
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) =>
                            setInputOverrides((prev) => ({ ...prev, [inp.key]: e.target.checked }))
                          }
                        />
                      ) : typeof inp.default === "number" ? (
                        <input
                          type="number"
                          min={inp.min}
                          max={inp.max}
                          value={Number(val)}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (!Number.isNaN(n)) {
                              setInputOverrides((prev) => ({ ...prev, [inp.key]: n }));
                            }
                          }}
                          className="w-16 px-1.5 py-0.5 rounded border border-border bg-surface font-mono text-xs text-text outline-none focus:border-accent"
                        />
                      ) : (
                        <input
                          type="text"
                          value={String(val)}
                          onChange={(e) =>
                            setInputOverrides((prev) => ({ ...prev, [inp.key]: e.target.value }))
                          }
                          className="w-24 px-1.5 py-0.5 rounded border border-border bg-surface text-xs text-text outline-none focus:border-accent"
                        />
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {error && (
              <div className="p-3 bg-down/10 border-t border-down/30">
                <div className="flex items-start gap-2 text-xs">
                  <AlertTriangle className="w-4 h-4 text-down shrink-0 mt-0.5" />
                  <span className="text-down">{error}</span>
                </div>
              </div>
            )}
          </div>

          {result && (
            <div className="w-full md:w-80 max-h-[45%] md:max-h-none border-t md:border-t-0 bg-surface flex flex-col shrink-0">
              <div className="h-10 border-b border-border bg-surface-2 flex items-center justify-between px-3 shrink-0">
                <span className="text-xs font-semibold text-text">{tx("النتيجة", "Result")}</span>
                <Activity className="w-4 h-4 text-muted" />
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                <div className="space-y-1.5 text-xs text-muted">
                  <div className="flex items-center justify-between">
                    <span>{tx("السلاسل", "Series")}</span>
                    <span className="font-mono text-text">{result.series?.length ?? 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{tx("العلامات", "Markers")}</span>
                    <span className="font-mono text-text">{result.markers?.length ?? 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{tx("التنبيهات", "Alerts")}</span>
                    <span className="font-mono text-text">{result.alerts?.length ?? 0}</span>
                  </div>
                </div>
                {Array.isArray(result.tables) && result.tables.length > 0 && (
                  <div className="p-2 rounded-lg border border-border bg-surface-2 space-y-1 text-xs">
                    <div className="text-[10px] font-semibold text-muted uppercase">
                      {tx("جدول المخرجات", "Script Output Table")}
                    </div>
                    {result.tables.map((row: any, rIdx: number) => (
                      <div key={rIdx} className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-muted">{row.name}</span>
                        <span className="font-bold" style={{ color: row.color }}>
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {result.strategy && (
                  <div className="p-2.5 rounded-lg border border-accent/40 bg-surface-2 space-y-2 text-xs">
                    <div className="font-semibold text-accent flex items-center justify-between">
                      <span>{tx("تقرير الاختبار الخلفي (Backtest)", "Strategy Backtest Report")}</span>
                      <span className={result.strategy.netProfitPct >= 0 ? "text-up font-mono" : "text-down font-mono"}>
                        {result.strategy.netProfitPct >= 0 ? "+" : ""}{result.strategy.netProfitPct}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                      <div className="p-1.5 rounded bg-surface border border-border">
                        <div className="text-[9px] text-muted font-sans">{tx("الصفقات", "Trades")}</div>
                        <div>{result.strategy.totalTrades}</div>
                      </div>
                      <div className="p-1.5 rounded bg-surface border border-border">
                        <div className="text-[9px] text-muted font-sans">{tx("النجاح", "Win Rate")}</div>
                        <div>{result.strategy.winRate.toFixed(1)}%</div>
                      </div>
                      <div className="p-1.5 rounded bg-surface border border-border">
                        <div className="text-[9px] text-muted font-sans">{tx("معامل الربح", "Profit Factor")}</div>
                        <div>{result.strategy.profitFactor.toFixed(2)}</div>
                      </div>
                      <div className="p-1.5 rounded bg-surface border border-border">
                        <div className="text-[9px] text-muted font-sans">{tx("أقصى تراجع", "Max DD")}</div>
                        <div className="text-down">{result.strategy.maxDrawdownPct.toFixed(2)}%</div>
                      </div>
                    </div>
                    {result.strategy.equityCurve.length > 1 && (
                      <svg viewBox="0 0 240 48" className="w-full h-12 bg-surface rounded border border-border/50 p-1">
                        <polyline
                          fill="none"
                          stroke="#22c55e"
                          strokeWidth="1.8"
                          points={(() => {
                            const pts: number[] = result.strategy.equityCurve;
                            const mn = Math.min(...pts);
                            const mx = Math.max(...pts);
                            const sp = Math.max(1, mx - mn);
                            return pts.map((v: number, idx: number) => `${((idx / (pts.length - 1)) * 232 + 4).toFixed(1)},${(42 - ((v - mn) / sp) * 36).toFixed(1)}`).join(" ");
                          })()}
                        />
                      </svg>
                    )}
                    {result.strategy.trades.length > 0 && (
                      <div className="max-h-28 overflow-y-auto divide-y divide-border/50 text-[10px] font-mono">
                        {result.strategy.trades.slice(-10).reverse().map((tr: any, idx: number) => (
                          <div key={idx} className="py-1 flex items-center justify-between">
                            <span className={tr.side === "buy" ? "text-up" : "text-down"}>
                              {tr.side.toUpperCase()} {tr.entryPrice.toFixed(2)} → {tr.exitPrice.toFixed(2)}
                            </span>
                            <span className={tr.pnl >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                              {tr.pnl >= 0 ? "+" : ""}{tr.pnlPct.toFixed(2)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {result.series?.slice(0, 5).map((s: any, i: number) => (
                  <div key={i} className="p-2 rounded bg-surface-2 border border-border/50">
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-mono text-text truncate">{s.name}</span>
                      <span className="w-3 h-3 rounded" style={{ backgroundColor: s.color }} />
                      <span className="text-muted">{s.width}px</span>
                    </div>
                    <div className="text-[10px] text-muted font-mono truncate">
                      {s.values?.slice(-5).map((v: any) => (v === null ? "null" : Number(v).toFixed(2))).join(", ")}
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3 border-t border-border bg-surface-2">
                <button
                  className="w-full py-2 rounded bg-accent text-white text-sm font-medium hover:bg-accent-hover transition-colors"
                  onClick={handleAddToChart}
                >
                  {tx("أضفه إلى الشارت", "Add to Chart")}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border bg-surface shrink-0">
          <div
            className="flex items-center justify-between px-3 py-1.5 bg-surface-2 cursor-pointer"
            onClick={() => setConsoleOpen(!consoleOpen)}
          >
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="font-mono">{tx("التشخيص / Console", "Console")}</span>
              <span>· {consoleLogs.length}</span>
            </div>
            {consoleOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </div>
          {consoleOpen && (
            <div className="p-2.5 h-28 overflow-y-auto font-mono text-xs text-muted space-y-1 border-t border-border/50">
              {consoleLogs.length > 0 ? (
                consoleLogs.map((log, i) => (
                  <div key={i} className="text-text/80">
                    {log}
                  </div>
                ))
              ) : (
                <div className="text-muted/60 italic">{tx("لا توجد سجلات بعد", "No logs yet")}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
