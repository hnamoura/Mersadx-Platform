"use client";

import * as React from "react";
import { scriptEngine, type ScriptLanguage } from "@/lib/scripting/engine";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";
import { X, Play, RotateCw, Maximize, Activity, AlertTriangle, Send, ChevronDown, ChevronUp } from "lucide-react";
import { useToast } from "@/lib/toast";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { useCodeMirror } from "@uiw/react-codemirror";

const EXAMPLES: Record<string, string> = {
  mersadscript: `indicator "EMA Crossover" overlay

input fast = 9 "Fast Period" (1..200)
input slow = 21 "Slow Period" (1..400)

let a = ema(close, fast)
let b = ema(close, slow)

draw a name "Fast" color blue width 2
draw b name "Slow" color white width 2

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
  const series = [];
  for (let i = 0; i < closes.length; i++) {
    series.push({
      name: "Fast",
      color: "#3b82f6",
      width: 2,
      values: fast
    });
    series.push({
      name: "Slow",
      color: "#ffffff",
      width: 2,
      values: slow
    });
    break;
  }
  return {
    series: series.slice(0, 2),
    markers: [],
    alerts: []
  };
}`,
};

interface ScriptEditorProps {
  open: boolean;
  onClose: () => void;
  onAddToChart?: (result: any) => void;
}

export function ScriptEditor({ open, onClose, onAddToChart }: ScriptEditorProps) {
  const { add } = useToast();

  const [language, setLanguage] = React.useState<ScriptLanguage>("mersadscript");
  const [source, setSource] = React.useState(EXAMPLES[language]);
  const [isRunning, setIsRunning] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [evalTime, setEvalTime] = React.useState(0);
  const [consoleOpen, setConsoleOpen] = React.useState(true);
  const [consoleLogs, setConsoleLogs] = React.useState<string[]>([]);

  const [candles] = React.useState<Candle[]>([]);

  const editorContainerRef = React.useRef<HTMLDivElement>(null);

  // CodeMirror editor instance
  const { view, setContainer } = useCodeMirror({
    container: editorContainerRef.current,
    value: source,
    theme: "dark",
    basicSetup: true,
    onChange: (value: string, _viewUpdate: any) => {
      setSource(value);
      setError(null);
      setResult(null);
    },
  });

  // Sync external source changes (AI generation, language change) into CodeMirror
  React.useEffect(() => {
    if (view) {
      const { state } = view;
      if (state.doc.toString() !== source) {
        view.dispatch({
          changes: { from: 0, to: state.doc.length, insert: source },
        });
      }
    }
  }, [source, view]);

  // Attach container ref to CodeMirror after mount
  React.useEffect(() => {
    setContainer(editorContainerRef.current);
  }, [setContainer]);

  const keyDownHandler = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === "Enter") {
      e.preventDefault();
      handleRun();
    }
  };

  // AI Script Generator
  const [aiPrompt, setAiPrompt] = React.useState("");
  const [aiGenerating, setAiGenerating] = React.useState(false);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const generateAIScript = async () => {
    if (!aiPrompt.trim()) return;
    setAiGenerating(true);
    setError(null);

    try {
      let token: string | undefined;
      if (configured && supabase) {
        const { data: session } = await supabase.auth.getSession();
        token = session?.session?.access_token;
      }

      const apiResp = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"}/api/v1/ai/generate-script`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            prompt: aiPrompt,
            target_language: language,
            locale: "en",
            existing_code: source,
          }),
        }
      );

      if (apiResp.ok) {
        const data = await apiResp.json();
        setSource(data.source_code || "");
        setError(null);
        add({
          title: "تم توليد السكربت / Script Generated",
          description: data.explanation || "",
          type: "success",
          duration: 3000,
        });
      } else {
        throw new Error("API error");
      }
    } catch (err: any) {
      setError(err.message || "AI generation failed");
      add({
        title: "فشل التوليد / Generation Failed",
        description: err.message,
        type: "error",
        duration: 5000,
      });
    } finally {
      setAiGenerating(false);
    }
  };

  const addConsoleLog = (msg: string) => {
    setConsoleLogs((prev) => [...prev, msg]);
  };

  const clearConsole = () => {
    setConsoleLogs([]);
  };

  React.useEffect(() => {
    if (!open) {
      onClose();
    }
  }, [open, onClose]);

  const handleRun = async () => {
    setError(null);
    setResult(null);
    setIsRunning(true);
    clearConsole();
    addConsoleLog("Running script...");

    try {
      const res = await scriptEngine.run(language, source, {
        candles,
        inputs: {},
      });
      setEvalTime(res.evalTimeMs);
      if (res.ok && res.result) {
        setResult(res.result);
        addConsoleLog(`Completed in ${res.evalTimeMs}ms`);
        add({
          title: "Script executed",
          description: `Completed in ${res.evalTimeMs}ms`,
          type: "success",
          duration: 3000,
        });
      } else {
        setError(res.error || "Unknown error");
        addConsoleLog(`Error: ${res.error}`);
        add({
          title: "Script error",
          description: res.error,
          type: "error",
          duration: 5000,
        });
      }
    } catch (err: any) {
      setError(err.message);
      addConsoleLog(`Error: ${err.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  const handleLanguageChange = (lang: ScriptLanguage) => {
    setLanguage(lang);
    setSource(EXAMPLES[lang]);
    setError(null);
    setResult(null);
    clearConsole();
  };

  const handleAddToChart = () => {
    if (result) {
      onAddToChart?.(result);
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col" aria-label="Script Editor">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { onClose(); }} />

      <div className="relative z-10 flex flex-col h-[90vh] w-full max-w-5xl mx-auto bg-surface border border-border rounded-xl shadow-2xl m-4">
        <header className="h-12 border-b border-border bg-surface/95 backdrop-blur flex items-center justify-between px-4 shrink-0 sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <span className="font-bold text-text">محرر مرصاد / Script Editor</span>
            <div className="flex gap-1">
              <button
                className={`px-3 py-1 rounded text-xs border transition-colors ${language === "mersadscript" ? "bg-accent text-white border-accent" : "bg-surface-2 text-muted border-border hover:bg-surface-3"}`}
                onClick={() => handleLanguageChange("mersadscript")}
                title="MersadScript"
              >
                MersadScript (سهل)
              </button>
              <button
                className={`px-3 py-1 rounded text-xs border transition-colors ${language === "js_wasm" ? "bg-accent text-white border-accent" : "bg-surface-2 text-muted border-border hover:bg-surface-3"}`}
                onClick={() => handleLanguageChange("js_wasm")}
                title="Pro JS / WASM"
              >
                Pro JS (WASM)
              </button>
            </div>
          </div>
          {!configured && (
            <div className="px-2 py-1 bg-amber-900/20 border border-amber-500/30 rounded text-xs">
              <span className="text-amber-300">Supabase غير مضبط / Supabase not configured</span>
            </div>
          )}
          <div className="flex-1 flex items-center gap-2">
            <input
              className="flex-1 py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              placeholder="اكتب فكرة المؤشر… / Describe your indicator idea…"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && generateAIScript()}
              aria-label="AI script prompt"
            />
            <button
              onClick={generateAIScript}
              disabled={aiGenerating || !aiPrompt.trim()}
              className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium disabled:opacity-50 flex items-center gap-1"
              aria-label="توليد بالذكاء الاصطناعي / Generate with AI"
            >
              {aiGenerating ? (
                <Send className="w-3 h-3 animate-spin" />
              ) : (
                <Send className="w-3 h-3" />
              )}
              {aiGenerating ? "جاري…" : "توليد / Generate"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
              onClick={() => { onClose(); }}
              title="إغلاق / Close"
              aria-label="Close editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col border-r border-border bg-surface-2/50">
            <div className="h-10 border-b border-border bg-surface/80 flex items-center justify-between px-3 shrink-0">
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="font-mono">{source.split("\n").length} lines</span>
                <span>·</span>
                <span>{evalTime > 0 ? `${evalTime}ms` : "–"}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  className="w-7 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center justify-center hover:text-text"
                  onClick={() => setSource(EXAMPLES[language])}
                  title="أمثلة / Examples"
                  aria-label="Load examples"
                >
                  <Activity className="w-3 h-3" />
                </button>
                <button
                  className="w-7 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center justify-center hover:text-text disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={handleRun}
                  disabled={isRunning}
                  title="تشغيل / Run"
                  aria-label="Run script"
                >
                  {isRunning ? (
                    <RotateCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                </button>
                <button
                  className="w-7 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center justify-center hover:text-text"
                  onClick={handleAddToChart}
                  disabled={!result}
                  title="أضفه إلى الشارت / Add to Chart"
                  aria-label="Add to chart"
                >
                  <Maximize className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="relative flex-1 overflow-hidden bg-surface-outline">
              {/* CodeMirror editor replacing <textarea> */}
              <div ref={editorContainerRef} onKeyDown={keyDownHandler} className="h-full w-full" />
            </div>
            {error && (
              <div className="absolute bottom-0 left-0 right-0 p-3 bg-red-900/50 border-t border-red-500/30 z-10">
                <div className="flex items-start gap-2 text-xs">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="text-red-300">{error}</span>
                </div>
              </div>
            )}
          </div>

          {result && (
            <div className="w-96 border-l border-border bg-surface flex flex-col">
              <div className="h-10 border-b border-border bg-surface/80 flex items-center justify-between px-3 shrink-0">
                <span className="text-xs font-semibold text-text">النتيجة / Result</span>
                <Activity className="w-4 h-4 text-muted" />
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>سلاسل / Series</span>
                    <span className="font-mono">{result.series?.length ?? 0}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>علامات / Markers</span>
                    <span className="font-mono">{result.markers?.length ?? 0}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>تنبيهات / Alerts</span>
                    <span className="font-mono">{result.alerts?.length ?? 0}</span>
                  </div>
                </div>
                {result.series?.slice(0, 5).map((s: any, i: number) => (
                  <div key={i} className="p-2 rounded bg-surface-2 border border-transparent hover:border-border">
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-mono text-text truncate">{s.name}</span>
                      <span className="w-3 h-3 rounded" style={{ backgroundColor: s.color }} />
                      <span className="text-muted">{s.width}px</span>
                    </div>
                    <div className="text-[10px] text-muted font-mono">
                      {s.values?.slice(0, 5).join(", ")}...
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3 border-t border-border bg-surface-2">
                <button
                  className="w-full py-2 rounded bg-accent text-white text-sm font-medium"
                  onClick={handleAddToChart}
                  disabled={!result}
                >
                  أضفه إلى الشارت / Add to Chart
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Console / Diagnostics Pane */}
        <div className="border-t border-border bg-surface/95 shrink-0">
          <div className="flex items-center justify-between px-3 py-2 bg-surface/80 cursor-pointer" onClick={() => setConsoleOpen(!consoleOpen)}>
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="font-mono">Console / التشخيص</span>
              <span className="text-xs">· {consoleLogs.length} log(s)</span>
            </div>
            {consoleOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </div>
          {consoleOpen && (
            <div className="p-3 h-48 overflow-y-auto font-mono text-xs text-muted space-y-1 border-t border-border/50">
              {consoleLogs.length > 0 ? (
                consoleLogs.map((log, i) => (
                  <div key={i} className="text-text/70">{log}</div>
                ))
              ) : (
                <div className="text-text/40 italic">No logs yet</div>
              )}
              <div className="pt-2 border-t border-border/30 flex items-center justify-between text-[10px] text-text/40">
                <span>Collapse console</span>
                <button
                  onClick={clearConsole}
                  className="text-xs text-muted hover:text-text"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
