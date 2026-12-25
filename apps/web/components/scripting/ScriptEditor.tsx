"use client";

import * as React from "react";
import Link from "next/link";
import { scriptEngine, type ScriptLanguage } from "@/lib/scripting/engine";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { autoRepairMersadScript, type ScriptRepairFix } from "@/lib/scripting/script-auto-repair";
import type { Candle, EvalResult } from "@/lib/scripting/mersadscript/evaluator";
import {
  X,
  Play,
  RotateCw,
  LineChart,
  Activity,
  AlertTriangle,
  Send,
  ChevronDown,
  ChevronUp,
  Save,
  FilePlus,
  Download,
  Upload,
  SlidersHorizontal,
  Sparkles,
  LayoutDashboard,
  Wrench,
  Undo2,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { getSupabaseClient, isSupabaseConfigured, type Script } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { useChartStore, type ScriptInputDef } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { ScriptInputsForm } from "@/components/scripting/ScriptInputsForm";
import { StrategyTesterView } from "@/components/scripting/StrategyTesterView";
import { NewScriptWizard } from "@/components/scripting/NewScriptWizard";
import { PineImportModal, type PineImportPayload } from "@/components/scripting/PineImportModal";
import { SellerDashboardModal } from "@/components/store/SellerDashboardModal";
import { getEditWindowStatus } from "@/lib/store-bundles";
import { mersadScriptExtensions } from "@/lib/scripting/codemirror-mersadscript";
import { useLocale } from "@/lib/locale";
import { isDelayedSymbol } from "@mersadx/shared";
import { fetchUnifiedKlineChartPoints } from "@/lib/market-data";
import { extractOtherSymbolRefs, loadCandlesForScript, loadOtherCandlesForScript } from "@/lib/scripting/other-loader";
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
    scriptId?: string;
    title: string;
    overlay: boolean;
    scriptKind?: "indicator" | "strategy" | "expert" | "tool";
    isPrivateRuntime?: boolean;
    otherNeeds?: string[];
    deepBacktest?: boolean;
    barMagnifier?: boolean;
    result: any;
    source?: string;
    language?: ScriptLanguage;
    inputs?: Record<string, number | string | boolean>;
    inputDefs?: ScriptInputDef[];
    timestamps?: number[];
    lastError?: string | null;
    lastLogs?: string[];
    lastEvalSymbol?: string;
    lastEvalTimeframe?: string;
    lastEvalTimeMs?: number;
  }) => void;
}

export function ScriptEditor({ open, onClose, standalone = false, onAddToChart }: ScriptEditorProps) {
  const { add } = useToast();
  const {
    symbol,
    timeframe,
    theme,
    profile,
    setAuthModalOpen,
    scriptToEdit,
    setScriptToEdit,
    customScripts,
    editingChartScriptId,
    setEditingChartScriptId,
    chartActionsRef,
    setPrefillSymbol,
    setAlertsModalOpen,
  } = useChartStore();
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
  const [pendingLangSwitch, setPendingLangSwitch] = React.useState<ScriptLanguage | null>(null);
  const [myScripts, setMyScripts] = React.useState<Script[]>([]);
  const [source, setSource] = React.useState(EXAMPLES.mersadscript);
  const [isRunning, setIsRunning] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [repairSummary, setRepairSummary] = React.useState<ScriptRepairFix[]>([]);
  const [canUndoRepair, setCanUndoRepair] = React.useState(false);
  const lastRepairSnapshotRef = React.useRef<string | null>(null);
  const [evalTime, setEvalTime] = React.useState(0);
  const [consoleOpen, setConsoleOpen] = React.useState(true);
  const [consoleLogs, setConsoleLogs] = React.useState<string[]>([]);
  const [consoleFilter, setConsoleFilter] = React.useState<"all" | "log" | "alert" | "error">("all");
  const [consoleViewMode, setConsoleViewMode] = React.useState<"logs" | "vars">("logs");
  const [inputsPanelOpen, setInputsPanelOpen] = React.useState<boolean | null>(null);
  const [candles, setCandles] = React.useState<Candle[]>([]);
  const [inputOverrides, setInputOverrides] = React.useState<Record<string, number | string | boolean>>({});
  const [descOpen, setDescOpen] = React.useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = React.useState(false);
  const [exportMenuOpen, setExportMenuOpen] = React.useState(false);
  const [examplesDrawerOpen, setExamplesDrawerOpen] = React.useState(false);
  const [wizardOpen, setWizardOpen] = React.useState(false);
  const [pineModalOpen, setPineModalOpen] = React.useState(false);
  const [sellerDashboardOpen, setSellerDashboardOpen] = React.useState(false);
  const optionsMenuRef = React.useRef<HTMLDivElement>(null);
  const exportMenuRef = React.useRef<HTMLDivElement>(null);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [catalogSearch, setCatalogSearch] = React.useState("");
  const [catalogCategory, setCatalogCategory] = React.useState("all");
  const [catalogItems, setCatalogItems] = React.useState<
    Array<{
      id: string;
      titleEn: string;
      titleAr: string;
      category: string;
      kind?: "indicator" | "strategy" | "tool";
      isOverlay?: boolean;
      descEn?: string;
      descAr?: string;
      code: string;
    }>
  >([]);
  const draftHydratedRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    try {
      const urlHasLibrary = new URLSearchParams(window.location.search).has("addLibrary");
      if (urlHasLibrary) {
        const libRaw = localStorage.getItem("mersadx:pendingLibraryScript");
        if (libRaw) {
          const lib = JSON.parse(libRaw);
          if (typeof lib.source === "string" && lib.source.trim()) {
            setSource(lib.source);
            if (typeof lib.title === "string" && lib.title.trim()) setTitle(lib.title);
            if (lib.language === "mersadscript" || lib.language === "js_wasm") setLanguage(lib.language);
            if (typeof lib.isOverlay === "boolean") setIsOverlay(lib.isOverlay);
            else if (typeof lib.overlay === "boolean") setIsOverlay(lib.overlay);
            if (lib.kind === "strategy" || lib.kind === "tool" || lib.kind === "indicator") setScriptKind(lib.kind);
            if (typeof lib.description === "string") setScriptDescription(lib.description);
            return;
          }
        }
      }
      const raw = localStorage.getItem("mersadx:script-draft");
      if (!raw) return;
      const d = JSON.parse(raw);
      if (typeof d.source === "string" && d.source.trim()) setSource(d.source);
      if (typeof d.title === "string" && d.title.trim()) setTitle(d.title);
      if (d.language === "mersadscript" || d.language === "js_wasm") setLanguage(d.language);
      if (typeof d.isOverlay === "boolean") setIsOverlay(d.isOverlay);
      if (d.kind === "strategy" || d.kind === "tool" || d.kind === "indicator") setScriptKind(d.kind);
      if (typeof d.description === "string") setScriptDescription(d.description);
    } catch {
      // ignore invalid draft JSON
    }
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined" || editingScriptId) return;
    try {
      localStorage.setItem(
        "mersadx:script-draft",
        JSON.stringify({
          source,
          title,
          language,
          isOverlay,
          kind: scriptKind,
          description: scriptDescription,
        })
      );
    } catch {
      // ignore storage quota
    }
  }, [source, title, language, isOverlay, scriptKind, scriptDescription, editingScriptId]);

  React.useEffect(() => {
    if (!examplesDrawerOpen || catalogLoaded) return;
    let active = true;
    Promise.all([
      fetch("/catalog/examples.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/catalog/studies.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([exJson, stJson]) => {
      if (!active) return;
      const merged: typeof catalogItems = [];
      const seen = new Set<string>();
      for (const ex of exJson?.examples ?? []) {
        if (!ex?.code || seen.has(ex.id)) continue;
        seen.add(ex.id);
        merged.push({
          id: `ex-${ex.id}`,
          titleEn: ex.titleEn || ex.displayName || ex.id,
          titleAr: ex.titleAr || ex.titleEn || ex.id,
          category: ex.category || "Examples",
          kind: ex.kind,
          isOverlay: ex.isOverlay,
          code: ex.code,
        });
      }
      for (const st of stJson?.studies ?? []) {
        if (!st?.code || seen.has(`st-${st.id}`)) continue;
        seen.add(`st-${st.id}`);
        merged.push({
          id: `st-${st.id}`,
          titleEn: st.titleEn || st.id,
          titleAr: st.titleAr || st.titleEn || st.id,
          category: st.category || "Studies",
          kind: st.kind,
          isOverlay: st.isOverlay,
          descEn: st.descEn,
          descAr: st.descAr,
          code: st.code,
        });
      }
      setCatalogItems(merged);
      setCatalogLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [examplesDrawerOpen, catalogLoaded]);

  const parsedHeaderInfo = React.useMemo(() => {
    if (language !== "mersadscript") return null;
    try {
      const def = parseMersadScript(source);
      return {
        overlay: def.overlay,
        kind: (def.kind === "expert" || def.kind === "strategy" ? "strategy" : def.kind === "tool" ? "tool" : "indicator") as
          | "indicator"
          | "strategy"
          | "tool",
      };
    } catch {
      return null;
    }
  }, [language, source]);

  const lastParsedOverlayRef = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    if (!parsedHeaderInfo || editingScriptId) return;
    if (lastParsedOverlayRef.current !== parsedHeaderInfo.overlay) {
      lastParsedOverlayRef.current = parsedHeaderInfo.overlay;
      setIsOverlay(parsedHeaderInfo.overlay);
    }
  }, [parsedHeaderInfo, editingScriptId]);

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

  const cmExtensions = React.useMemo(
    () => mersadScriptExtensions(language, locale === "ar" ? "ar" : "en"),
    [language, locale]
  );

  const { view, setContainer } = useCodeMirror({
    container: editorContainerRef.current,
    value: source,
    theme: theme === "light" ? "light" : "dark",
    basicSetup: true,
    extensions: cmExtensions,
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
      if (e.key === "Escape") {
        if (pineModalOpen) {
          setPineModalOpen(false);
        } else if (wizardOpen) {
          setWizardOpen(false);
        } else if (optionsMenuOpen) {
          setOptionsMenuOpen(false);
        } else if (exportMenuOpen) {
          setExportMenuOpen(false);
        } else if (examplesDrawerOpen) {
          setExamplesDrawerOpen(false);
        } else {
          onClose();
        }
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (optionsMenuOpen && optionsMenuRef.current && !optionsMenuRef.current.contains(target)) {
        setOptionsMenuOpen(false);
      }
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onEsc);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onEsc);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open, onClose, optionsMenuOpen, exportMenuOpen, examplesDrawerOpen, wizardOpen, pineModalOpen]);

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
        const pts = await fetchUnifiedKlineChartPoints(symbol, timeframe, 500);
        if (active) setCandles(pts);
      } catch {
        // handled on Run if empty
      }
    })();
    return () => {
      active = false;
    };
  }, [open, symbol, timeframe]);

  // Keep Console Diagnostics & Bar Inspector (`متغيرات آخر شمعة`) synced with automatic chart re-runs
  const syncedChartScript = React.useMemo(() => {
    if (editingChartScriptId) {
      return customScripts.find((s) => s.id === editingChartScriptId) ?? null;
    }
    if (editingScriptId) {
      return customScripts.find((s) => s.scriptId === editingScriptId) ?? null;
    }
    const trimmed = source.trim();
    if (!trimmed) return null;
    return customScripts.find((s) => s.source?.trim() === trimmed) ?? null;
  }, [customScripts, editingChartScriptId, editingScriptId, source]);

  const lastSyncedStampRef = React.useRef<string>("");
  React.useEffect(() => {
    if (!open || !syncedChartScript) return;
    const stamp = JSON.stringify([
      syncedChartScript.id,
      syncedChartScript.lastEvalSymbol ?? "",
      syncedChartScript.lastEvalTimeframe ?? "",
      syncedChartScript.lastEvalTimeMs ?? 0,
      syncedChartScript.lastError ?? "",
      syncedChartScript.lastLogs?.length ?? 0,
      syncedChartScript.timestamps?.[syncedChartScript.timestamps.length - 1] ?? 0,
      syncedChartScript.result?.lastBarEnv ?? null,
    ]);
    if (stamp === lastSyncedStampRef.current) return;
    lastSyncedStampRef.current = stamp;

    if (syncedChartScript.result) {
      setResult(syncedChartScript.result);
    }
    if (syncedChartScript.lastEvalTimeMs !== undefined) {
      setEvalTime(syncedChartScript.lastEvalTimeMs);
    }
    if (syncedChartScript.lastError) {
      setError(syncedChartScript.lastError);
      setConsoleLogs((prev) => {
        const entry = `Error: ${syncedChartScript.lastError}`;
        return prev[prev.length - 1] === entry ? prev : [...prev, entry];
      });
    } else if (syncedChartScript.lastEvalSymbol) {
      setError(null);
      const nextLogs: string[] = [
        `Auto-synced ${syncedChartScript.lastEvalSymbol} (${syncedChartScript.lastEvalTimeframe ?? timeframe})${syncedChartScript.lastEvalTimeMs !== undefined ? ` in ${syncedChartScript.lastEvalTimeMs}ms` : ""}`,
      ];
      for (const lg of syncedChartScript.lastLogs ?? syncedChartScript.result?.logs ?? []) {
        nextLogs.push(lg.startsWith("[WARN]") || lg.startsWith("[ERROR]") ? lg : `[LOG] ${lg}`);
      }
      setConsoleLogs(nextLogs);
    }
  }, [open, syncedChartScript, timeframe]);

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
    setEditingScriptId(scriptToEdit.id ? scriptToEdit.id : null);
    setTitle(scriptToEdit.title);
    setLanguage(lang);
    setScriptKind(scriptToEdit.kind === "strategy" ? "strategy" : scriptToEdit.kind === "tool" ? "tool" : "indicator");
    setSource(scriptToEdit.source_code);
    setIsOverlay(scriptToEdit.is_overlay);
    setIsPublic(Boolean(scriptToEdit.is_public));
    setIsPrivateRuntime(Boolean(scriptToEdit.is_private_runtime));
    setScriptDescription(scriptToEdit.description ?? "");
    const chartScr = editingChartScriptId
      ? customScripts.find((s) => s.id === editingChartScriptId)
      : undefined;
    setDeepBacktest(Boolean(chartScr?.deepBacktest));
    setBarMagnifier(Boolean(chartScr?.barMagnifier));
    setError(null);
    setResult(chartScr?.result ?? null);
    setInputOverrides(
      scriptToEdit.inputs_json && typeof scriptToEdit.inputs_json === "object"
        ? Object.fromEntries(
            Object.entries(scriptToEdit.inputs_json as Record<string, any>).filter(([k]) => k !== "__otherNeeds")
          )
        : {}
    );
    setScriptToEdit(null);
  }, [open, scriptToEdit, setScriptToEdit, editingChartScriptId, customScripts]);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const addConsoleLog = (msg: string) => {
    setConsoleLogs((prev) => [...prev, msg]);
  };

  const clearConsole = () => {
    setConsoleLogs([]);
  };

  const handleRun = async (overrides?: {
    language?: ScriptLanguage;
    source?: string;
    title?: string;
    overlay?: boolean;
    autoAddToChart?: boolean;
  }) => {
    const activeLang = overrides?.language ?? language;
    const activeSource = overrides?.source ?? source;
    const activeTitle = overrides?.title ?? title;
    const activeOverlay = overrides?.overlay ?? isOverlay;
    setError(null);
    setResult(null);
    setIsRunning(true);
    clearConsole();
    addConsoleLog(`Running ${activeLang} on ${symbol} (${timeframe}, ${candles.length} bars)...`);

    try {
      let runCandles = candles;
      if (deepBacktest && !isDelayedSymbol(symbol)) {
        const allBars: Candle[] = [];
        let cursorEnd: number | undefined;
        // Deep backtest up to 20,000 bars in batches of 1,000
        for (let b = 0; b < 20; b++) {
          const chunk = await fetchUnifiedKlineChartPoints(symbol, timeframe, 1000, cursorEnd);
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

      const otherCandles = await loadOtherCandlesForScript(
        activeSource,
        timeframe,
        runCandles.length,
        undefined,
        resolvedInputs
      );
      let subBars: typeof runCandles | undefined;
      if (barMagnifier) {
        const ltfMap: Record<string, string> = { "15m": "1m", "30m": "1m", "1h": "5m", "4h": "15m", "1d": "1h" };
        const ltf = ltfMap[timeframe];
        if (ltf) {
          subBars = await loadCandlesForScript(symbol, ltf, 1000);
        }
      }

      const res = await scriptEngine.run(activeLang, activeSource, {
        candles: runCandles,
        inputs: resolvedInputs,
        symbol,
        otherCandles,
        subCandles: subBars,
        theme: theme === "light" ? "light" : "dark",
        locale: locale === "ar" ? "ar" : "en",
      });
      setEvalTime(res.evalTimeMs);
      if (res.ok && res.result) {
        if (barMagnifier && subBars && subBars.length > 0 && res.result.strategy && res.result.strategy.totalTrades > 0) {
          addConsoleLog(`[Bar Magnifier] Evaluated intra-bar SL/TP sequence using ${subBars.length} sub-candles.`);
        }
        setResult(res.result);
        const histAlerts = res.result.alertHistory ?? res.result.alerts ?? [];
        addConsoleLog(
          `Completed in ${res.evalTimeMs}ms (${res.result.series.length} series, ${res.result.markers.length} markers, ${histAlerts.length} alerts)`
        );
        for (const lg of res.result.logs ?? []) {
          addConsoleLog(lg.startsWith("[WARN]") || lg.startsWith("[ERROR]") ? lg : `[LOG] ${lg}`);
        }
        for (const a of histAlerts) {
          const tsMs = a.time > 1e11 ? a.time : a.time * 1000;
          const dt = new Date(tsMs).toISOString().slice(0, 16).replace("T", " ");
          const pxFmt =
            Math.abs(Number(a.price)) >= 1
              ? Number(a.price).toFixed(2)
              : Math.abs(Number(a.price)) >= 0.001
                ? Number(a.price).toFixed(5)
                : Math.abs(Number(a.price)) >= 1e-8
                  ? Number(a.price).toFixed(10).replace(/\.?0+$/, "")
                  : Number(a.price).toPrecision(5);
          addConsoleLog(`[ALERT] ${dt} @ ${pxFmt} — ${a.message}`);
        }
        add({
          title: tx("تم التشغيل", "Script executed"),
          description: `${res.evalTimeMs}ms`,
          type: "success",
          duration: 2500,
        });
        if (overrides?.autoAddToChart) {
          handleAddToChart({
            result: res.result,
            language: activeLang,
            source: activeSource,
            title: activeTitle,
            overlay: activeOverlay,
            candles: runCandles,
            evalTime: res.evalTimeMs,
          });
        }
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

    const isBoilerplate = Object.values(EXAMPLES).some((ex) => ex.trim() === source.trim());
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
          existing_code: isBoilerplate ? "" : source,
        }),
      });

      if (!apiResp.ok) {
        const errData = await apiResp.json().catch(() => ({}));
        throw new Error(errData.detail || `API error (${apiResp.status})`);
      }

      const data = await apiResp.json();
      const rawSrc = String(data.source_code || "")
        .replace(/^```(?:mersadscript|javascript|js|pine)?\s*\n?/i, "")
        .replace(/\n?```\s*$/i, "")
        .trim();
      setTitle(data.title || "AI Indicator");
      setIsOverlay(data.is_overlay !== false);
      if (language === "mersadscript") {
        if (/^\s*(?:expert|خبير|strategy|استراتيجية)(?=\s|"|'|“|$)/im.test(rawSrc)) {
          setScriptKind("strategy");
        } else if (/^\s*(?:tool|أداة|اداة)(?=\s|"|'|“|$)/im.test(rawSrc)) {
          setScriptKind("tool");
        } else {
          setScriptKind("indicator");
        }
      }
      setInputOverrides({});
      setResult(null);
      setSource(rawSrc);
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
    const trimmedSrc = source.trim();
    const detectedKind =
      language === "mersadscript" && /^\s*(?:expert|خبير|strategy|استراتيجية)(?=\s|"|'|“|$)/im.test(trimmedSrc)
        ? "strategy"
        : language === "mersadscript" && /^\s*(?:tool|أداة|اداة)(?=\s|"|'|“|$)/im.test(trimmedSrc)
          ? "tool"
          : parsedHeaderInfo?.kind ?? scriptKind;
    const effectivePrivateRuntime = language === "mersadscript" && isPrivateRuntime;
    const otherNeeds = extractOtherSymbolRefs(source, resolvedInputs);
    const persistedInputsJson = {
      ...resolvedInputs,
      ...(otherNeeds.length > 0 ? { __otherNeeds: otherNeeds } : {}),
    };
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
            is_private_runtime: effectivePrivateRuntime,
            inputs_json: persistedInputsJson,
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
            is_private_runtime: effectivePrivateRuntime,
            inputs_json: persistedInputsJson,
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
    setEditingChartScriptId(null);
    setTitle("Custom Indicator");
    setIsOverlay(true);
    setSource(
      language === "mersadscript"
        ? EXAMPLES.mersadscript.replace('indicator "EMA Crossover"', 'indicator "Custom Indicator"')
        : EXAMPLES[language]
    );
    setResult(null);
    setError(null);
    setRepairSummary([]);
    setCanUndoRepair(false);
    lastRepairSnapshotRef.current = null;
    clearConsole();
  };

  const handleAutoRepair = () => {
    if (language === "js_wasm") {
      add({
        title: tx("الإصلاح التلقائي غير متاح لـ Pro JS", "Auto-Repair is for MersadScript only"),
        description: tx(
          "تم ترك كود JavaScript دون أي تعديل.",
          "Your JavaScript code was left completely untouched."
        ),
        type: "info",
        duration: 2800,
      });
      return;
    }
    const repair = autoRepairMersadScript(source, error, language);
    if (!repair.changed || repair.fixesApplied.length === 0) {
      add({
        title: tx("لا توجد إصلاحات تلقائية متاحة", "No automatic fixes available"),
        description: tx(
          "تحقق من الخطأ الموضح يدوياً.",
          "Please review the diagnostic error manually."
        ),
        type: "info",
        duration: 2600,
      });
      return;
    }
    lastRepairSnapshotRef.current = source;
    setCanUndoRepair(true);
    setRepairSummary(repair.fixesApplied);
    setSource(repair.repairedCode);
    setError(null);
    setResult(null);
    addConsoleLog(
      `[AUTO-REPAIR] Applied ${repair.fixesApplied.length} fix(es): ${repair.fixesApplied
        .map((f) => (f.line ? `L${f.line}: ${f.labelEn}` : f.labelEn))
        .join("; ")}`
    );
    add({
      title: tx(
        `تم تطبيق ${repair.fixesApplied.length} إصلاح تلقائي`,
        `Applied ${repair.fixesApplied.length} auto-repair fix${repair.fixesApplied.length === 1 ? "" : "es"}`
      ),
      description: tx(
        "اضغط تشغيل لإعادة الاختبار، أو تراجع للاستعادة.",
        "Click Run to re-test, or Undo Repair to restore."
      ),
      type: "success",
      duration: 3200,
    });
  };

  const handleUndoRepair = () => {
    if (lastRepairSnapshotRef.current === null) return;
    setSource(lastRepairSnapshotRef.current);
    lastRepairSnapshotRef.current = null;
    setCanUndoRepair(false);
    setRepairSummary([]);
    setResult(null);
    add({
      title: tx("تم التراجع عن الإصلاح التلقائي", "Auto-repair undone"),
      description: tx("تمت استعادة الكود السابق بالكامل.", "Exact pre-repair source restored."),
      type: "info",
      duration: 2400,
    });
  };

  const handleWizardCreate = (payload: {
    title: string;
    language: ScriptLanguage;
    kind: "indicator" | "strategy" | "tool";
    overlay: boolean;
    source: string;
  }) => {
    setEditingScriptId(null);
    setEditingChartScriptId(null);
    setLanguage(payload.language);
    if (payload.language === "js_wasm") setIsPrivateRuntime(false);
    setTitle(payload.title);
    setScriptKind(payload.kind);
    setIsOverlay(payload.overlay);
    setSource(payload.source);
    setInputOverrides({});
    setResult(null);
    setError(null);
    clearConsole();
    add({
      title: tx(`تم إنشاء "${payload.title}" من المعالج`, `Created "${payload.title}" from wizard`),
      type: "success",
    });
  };

  const applyLanguageSwitch = (lang: ScriptLanguage) => {
    setLanguage(lang);
    if (lang === "js_wasm") setIsPrivateRuntime(false);
    setEditingScriptId(null);
    setEditingChartScriptId(null);
    setIsOverlay(true);
    setSource(EXAMPLES[lang]);
    setError(null);
    setResult(null);
    setRepairSummary([]);
    setCanUndoRepair(false);
    lastRepairSnapshotRef.current = null;
    clearConsole();
    setPendingLangSwitch(null);
  };

  const handleLanguageChange = (lang: ScriptLanguage) => {
    if (lang === language) return;
    const isModified = source.trim() !== EXAMPLES[language].trim();
    if (isModified) {
      setPendingLangSwitch(lang);
      return;
    }
    applyLanguageSwitch(lang);
  };

  const handleAddToChart = (overrides?: {
    result?: EvalResult;
    language?: ScriptLanguage;
    source?: string;
    title?: string;
    overlay?: boolean;
    candles?: Candle[];
    evalTime?: number;
  }) => {
    const activeResult = overrides?.result ?? result;
    if (!activeResult) return;
    const activeLang = overrides?.language ?? language;
    const activeSource = overrides?.source ?? source;
    const activeTitle = overrides?.title ?? title;
    const activeOverlay = overrides?.overlay ?? isOverlay;
    const activeCandles = overrides?.candles ?? candles;
    const activeEvalTime = overrides?.evalTime ?? evalTime;
    const otherNeeds = extractOtherSymbolRefs(activeSource, resolvedInputs);
    onAddToChart?.({
      ...(editingScriptId ? { scriptId: editingScriptId } : {}),
      title: activeTitle,
      overlay: activeOverlay,
      scriptKind,
      ...(isPrivateRuntime && activeLang === "mersadscript" ? { isPrivateRuntime: true } : {}),
      ...(otherNeeds.length > 0 ? { otherNeeds } : {}),
      deepBacktest,
      barMagnifier,
      result: activeResult,
      source: activeSource,
      language: activeLang,
      inputs: resolvedInputs,
      inputDefs: parsedInputDefs,
      timestamps: activeCandles.map((c) => c.time),
      lastError: null,
      lastLogs: activeResult.logs ?? [],
      lastEvalSymbol: symbol,
      lastEvalTimeframe: timeframe,
      lastEvalTimeMs: activeEvalTime,
    });
    onClose();
  };

  const handleRunRef = React.useRef(handleRun);
  handleRunRef.current = handleRun;

  const applyInjectedScriptRef = React.useRef<
    (detail: {
      title?: string;
      language?: ScriptLanguage;
      code?: string;
      overlay?: boolean;
      autoRun?: boolean;
      autoAddToChart?: boolean;
    }) => void
  >(() => {});

  applyInjectedScriptRef.current = (detail) => {
    if (!detail || typeof detail.code !== "string" || !detail.code.trim()) return;
    const nextLang: ScriptLanguage =
      detail.language === "js_wasm" ? "js_wasm" : "mersadscript";
    const nextTitle = detail.title?.trim() || "AI Script";
    const nextCode = detail.code;
    const nextOverlay = detail.overlay !== false;
    setEditingScriptId(null);
    setLanguage(nextLang);
    setTitle(nextTitle);
    setIsOverlay(nextOverlay);
    setSource(nextCode);
    setInputOverrides({});
    setError(null);
    setResult(null);
    if (detail.autoRun !== false) {
      void handleRunRef.current({
        language: nextLang,
        source: nextCode,
        title: nextTitle,
        overlay: nextOverlay,
        autoAddToChart: detail.autoAddToChart !== false,
      });
    }
  };

  // Consume any queued AI script injection on mount or when opened asynchronously
  const pendingScriptInjection = useAIChatStore((s) => s.pendingScriptInjection);
  React.useEffect(() => {
    if (!open || !pendingScriptInjection) return;
    const consumed = useAIChatStore.getState().consumePendingScriptInjection();
    if (consumed) {
      applyInjectedScriptRef.current(consumed);
    }
  }, [open, pendingScriptInjection]);

  // Also accept direct live window events when already mounted (consuming matching queue entry to prevent double-run)
  React.useEffect(() => {
    const onAiScriptInject = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          title?: string;
          language?: ScriptLanguage;
          code?: string;
          overlay?: boolean;
          autoRun?: boolean;
          autoAddToChart?: boolean;
        }>
      ).detail;
      if (!detail || typeof detail.code !== "string" || !detail.code.trim()) return;
      const queued = useAIChatStore.getState().pendingScriptInjection;
      if (queued && queued.code === detail.code) {
        useAIChatStore.getState().consumePendingScriptInjection();
      }
      applyInjectedScriptRef.current(detail);
    };
    window.addEventListener("mersadx:ai-script-inject", onAiScriptInject);
    return () => {
      window.removeEventListener("mersadx:ai-script-inject", onAiScriptInject);
    };
  }, []);

  // Sync active script context to AI Chat store so iterative script edits see user's real code
  React.useEffect(() => {
    if (!open || !source.trim()) {
      useAIChatStore.getState().setActiveScript(null);
      return;
    }
    useAIChatStore.getState().setActiveScript({
      title: title || "Active Script",
      language,
      code: source.slice(0, 2500),
    });
    return () => {
      useAIChatStore.getState().setActiveScript(null);
    };
  }, [open, title, language, source]);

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
        <div className="absolute inset-0 glass-backdrop" onClick={onClose} />
      )}

      <div
        className={
          standalone
            ? "flex flex-col flex-1 w-full h-full bg-surface overflow-hidden text-text"
            : "relative z-10 flex flex-col h-[92vh] sm:h-[90vh] w-full max-w-5xl glass-floating rounded-2xl overflow-hidden text-text"
        }
      >
        <header className="min-h-14 border-b border-border bg-surface flex flex-wrap items-center justify-between px-3 sm:px-4 py-2 shrink-0 gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-bold text-text hidden sm:inline">
              {tx("محرر مرصاد", "MersadScript Editor")}
            </span>
            <div className="flex gap-1">
              <button
                data-testid="script-lang-mersadscript"
                className={`px-2 sm:px-2.5 py-1 rounded text-xs sm:text-xs border transition-colors ${
                  language === "mersadscript"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
                onClick={() => handleLanguageChange("mersadscript")}
              >
                {tx("MersadScript (سهل)", "MersadScript (Easy)")}
              </button>
              <button
                data-testid="script-lang-js-wasm"
                className={`px-2 sm:px-2.5 py-1 rounded text-xs sm:text-xs border transition-colors ${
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
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted min-w-0 max-w-full">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="bg-surface border border-border rounded px-2 py-0.5 text-xs text-text w-28 sm:w-36 outline-none focus:border-accent"
                  aria-label="Script title"
                />
                <button
                  type="button"
                  onClick={() => setIsOverlay((p) => !p)}
                  className={`px-2 py-0.5 rounded border text-xs shrink-0 transition-colors ${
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
                  className={`px-2 py-0.5 rounded border text-xs shrink-0 transition-colors ${
                    scriptKind === "strategy"
                      ? "border-up/60 bg-up/15 text-up"
                      : scriptKind === "tool"
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                        : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  title={tx("نوع السكربت (مؤشر / استراتيجية / أداة رسم)", "Script Kind (Indicator / Strategy / Drawing Tool)")}
                >
                  {scriptKind === "strategy"
                    ? tx("استراتيجية", "Strategy")
                    : scriptKind === "tool"
                      ? tx("أداة رسم", "Tool")
                      : tx("مؤشر", "Indicator")}
                </button>
                <div ref={optionsMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setOptionsMenuOpen((p) => !p);
                      setExportMenuOpen(false);
                    }}
                    className={`px-2 py-0.5 rounded border text-xs inline-flex items-center gap-1 transition-colors ${
                      deepBacktest || barMagnifier || isPublic || isPrivateRuntime
                        ? "border-accent/50 bg-accent/10 text-accent"
                        : "border-border bg-surface text-muted hover:text-text"
                    }`}
                    title={tx("خيارات الاختبار والنشر", "Backtest & Publish Options")}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>{tx("خيارات", "Options")}</span>
                  </button>
                  {optionsMenuOpen && (
                    <div className="absolute top-full start-0 mt-1 z-50 w-56 rounded-xl glass-floating p-2.5 space-y-2 text-xs">
                      <label className="flex items-center justify-between gap-2 text-muted hover:text-text cursor-pointer">
                        <span>{tx("اختبار عميق 20k", "Deep Backtest 20k")}</span>
                        <input
                          type="checkbox"
                          checked={deepBacktest}
                          onChange={(e) => setDeepBacktest(e.target.checked)}
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 text-muted hover:text-text cursor-pointer">
                        <span>{tx("مكبر الشموع LTF", "Bar Magnifier")}</span>
                        <input
                          type="checkbox"
                          checked={barMagnifier}
                          onChange={(e) => setBarMagnifier(e.target.checked)}
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 text-muted hover:text-text cursor-pointer">
                        <span>{tx("نشر بالمتجر العام", "Publish to Store")}</span>
                        <input
                          type="checkbox"
                          checked={isPublic}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setIsPublic(next);
                            if (next) setDescOpen(true);
                          }}
                        />
                      </label>
                      <label
                        className={`flex items-center justify-between gap-2 ${
                          language === "js_wasm"
                            ? "text-muted/50 cursor-not-allowed"
                            : "text-muted hover:text-text cursor-pointer"
                        }`}
                      >
                        <span>{tx("تشغيل سيرفر خاص", "Private Runtime")}</span>
                        <input
                          type="checkbox"
                          disabled={language === "js_wasm"}
                          checked={language === "mersadscript" && isPrivateRuntime}
                          onChange={(e) => setIsPrivateRuntime(e.target.checked)}
                        />
                      </label>
                      {editingScriptId && (() => {
                        const cur = myScripts.find((s) => s.id === editingScriptId);
                        if (!cur?.is_public) return null;
                        const win = getEditWindowStatus(cur.created_at || cur.updated_at);
                        return (
                          <div
                            className={`px-2 py-1 rounded border text-[11px] font-mono ${
                              win.isOpen
                                ? "border-up/40 bg-up/10 text-up"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-400"
                            }`}
                          >
                            {win.isOpen
                              ? tx(`نافذة التعديل: ${win.remainingLabel}`, `1h Edit Window: ${win.remainingLabel}`)
                              : tx("انتهت نافذة الساعة", "1h Edit Window Closed")}
                          </div>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => {
                          setOptionsMenuOpen(false);
                          setSellerDashboardOpen(true);
                        }}
                        className="w-full pt-1.5 border-t border-border/60 flex items-center justify-center gap-1.5 text-accent hover:underline font-medium"
                      >
                        <LayoutDashboard className="w-3 h-3" />
                        <span>{tx("لوحة البائع والتقاط الشارت", "Seller Dashboard & Capture")}</span>
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDescOpen((p) => !p)}
                  className={`px-2 py-0.5 rounded border text-xs shrink-0 transition-colors ${
                    descOpen || scriptDescription.trim()
                      ? "border-accent/60 bg-accent/10 text-accent"
                      : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  title={tx("تحرير وصف السكربت للمتجر", "Edit Script Description")}
                >
                  {tx("الوصف", "Description")}
                </button>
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
                        setInputOverrides(
                          found.inputs_json && typeof found.inputs_json === "object"
                            ? Object.fromEntries(
                                Object.entries(found.inputs_json as Record<string, any>).filter(
                                  ([k]) => k !== "__otherNeeds"
                                )
                              )
                            : {}
                        );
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

              <div className="flex flex-wrap items-center gap-1 min-w-0 max-w-full flex-auto justify-end">
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text whitespace-nowrap shrink-0"
                  onClick={handleNewScript}
                  title={tx("سكربت جديد", "New")}
                >
                  <FilePlus className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{tx("جديد", "New")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-accent/40 bg-accent/10 text-xs text-accent flex items-center gap-1 hover:bg-accent/20 transition-colors whitespace-nowrap shrink-0"
                  onClick={() => setWizardOpen(true)}
                  title={tx("معالج إنشاء سكربت في 3 خطوات", "New Script in 3 Steps Wizard")}
                  aria-label={tx("معالج إنشاء سكربت في 3 خطوات", "New Script in 3 Steps Wizard")}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span className="hidden lg:inline">{tx("المعالج", "Wizard")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text whitespace-nowrap shrink-0"
                  onClick={() => setPineModalOpen(true)}
                  title={tx("استيراد سكربت Pine وتحويله إلى MersadScript", "Import Pine Script to MersadScript")}
                  aria-label={tx("استيراد Pine", "Import Pine")}
                  data-testid="open-pine-import-btn"
                >
                  <Upload className="w-3 h-3 shrink-0" />
                  <span className="hidden lg:inline">{tx("استيراد Pine", "Import Pine")}</span>
                </button>
                <button
                  className={`px-2 h-7 rounded border text-xs flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                    examplesDrawerOpen
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  onClick={() => setExamplesDrawerOpen((p) => !p)}
                  title={tx("مكتبة القوالب والأمثلة الجاهزة", "Templates & Examples Catalog")}
                  aria-label="Load examples"
                >
                  <Activity className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{tx("القوالب", "Templates")}</span>
                </button>
                <button
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text disabled:opacity-50 whitespace-nowrap shrink-0"
                  onClick={() => void handleSave()}
                  disabled={isSaving}
                  title={tx("حفظ", "Save")}
                >
                  <Save className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{tx("حفظ", "Save")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage("mersadscript");
                    setScriptKind("strategy");
                    setTitle("EMA Trend Expert");
                    setSource(`expert "EMA Trend Expert" overlay
option capital 10000
option fee 0.05
option size 50

input fast = 9 "Fast EMA" (2..100)
input slow = 21 "Slow EMA" (5..300)
let col_fast = input color "Fast Color" = blue

let f = ema(close, fast)
let s = ema(close, slow)

draw f name "Fast" color col_fast width 2
draw s name "Slow" color sand width 2
draw (f - s) name "Spread" as columns color (f > s ? mint : rose)

if crossup(f, s) then
  buy
  stop low - atr(14) * 1.5
  target close + atr(14) * 3
end

if crossdown(f, s) then
  sell
end

let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Trend", gray)
cell_in(p, 0, 1, (f > s ? "BULL" : "BEAR"), (f > s ? mint : rose), none, "right", "small", true)`);
                  }}
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-accent hover:border-accent whitespace-nowrap shrink-0"
                  title={tx("قالب استراتيجية تداول آلي (MersadScript Expert)", "Load MersadScript Expert Strategy Example")}
                >
                  {tx("استراتيجية", "Expert")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage("mersadscript");
                    setScriptKind("tool");
                    setIsOverlay(true);
                    setTitle("Anchor Impulse Tool");
                    setSource(`tool "Anchor Impulse Fib" overlay

input a = point "Anchor Low/Start"
input b = point "Anchor High/End"
let col = input color "Line Color" = sky

if a > 0 and b > 0 then
  new_line(a_bar, a_price, b_bar, b_price, col, 2, "solid", "none")
  let mid = (a_price + b_price) / 2
  hline(mid, "50% Mid", gold, "dashed", 1, a_bar)
  new_circle(a_bar, a_price, b_bar, b_price, col, fade(col, 0.12))
  new_label(b_bar, b_price, "Δ " + to_text(round((b_price - a_price) / a_price * 100, 2)) + "%", col, "above", white, "small")
end

let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Anchor Bars", gray)
cell_in(p, 0, 1, (a > 0 and b > 0 ? to_text(abs(b_bar - a_bar)) : "Click 2 pts"), sky, none, "right", "small", true)`);
                  }}
                  className="px-2 h-7 rounded border border-border bg-surface text-xs text-amber-400 hover:border-amber-400 whitespace-nowrap shrink-0"
                  title={tx("مثال أداة الرسم التفاعلية بنقاط الشارت", "Load Interactive Point Drawing Tool Example")}
                >
                  {tx("أداة رسم", "Tool")}
                </button>
                <div ref={exportMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen((p) => !p);
                      setOptionsMenuOpen(false);
                    }}
                    className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted hover:text-text flex items-center gap-1 whitespace-nowrap"
                    title={tx("أدوات ومواصفات التصدير", "Specs & Studio")}
                  >
                    <Download className="w-3 h-3 shrink-0" />
                    <span className="hidden lg:inline">{tx("تصدير", "More")}</span>
                  </button>
                  {exportMenuOpen && (
                    <div className="absolute top-full end-0 mt-1 z-50 w-48 rounded-xl glass-floating p-1.5 space-y-1 text-xs">
                      {!standalone && (
                        <Link
                          href="/chart/script"
                          onClick={() => setExportMenuOpen(false)}
                          className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                        >
                          <span>{tx("فتح بالصفحة المستقلة", "Standalone Studio")}</span>
                          <span>↗</span>
                        </Link>
                      )}
                      <a
                        href="/mersadscript-ai-spec.md"
                        download="mersadscript-ai-spec.md"
                        onClick={() => setExportMenuOpen(false)}
                        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                      >
                        <Download className="w-3 h-3 text-muted" />
                        <span>AI Spec (.md)</span>
                      </a>
                      <a
                        href="/Mersadx-mersad-skill.zip"
                        download="Mersadx-mersad-skill.zip"
                        onClick={() => setExportMenuOpen(false)}
                        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                      >
                        <Download className="w-3 h-3 text-accent" />
                        <span>Skill (.zip)</span>
                      </a>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0 ms-auto">
                  <button
                    data-testid="script-run-btn"
                    className="px-2.5 h-7 rounded border border-accent bg-accent text-white text-xs flex items-center gap-1 disabled:opacity-50 hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
                    onClick={() => void handleRun()}
                    disabled={isRunning}
                    title={tx("تشغيل", "Run")}
                    aria-label="Run script"
                  >
                    {isRunning ? (
                      <RotateCw className="w-3 h-3 animate-spin shrink-0" />
                    ) : (
                      <Play className="w-3 h-3 shrink-0" />
                    )}
                    <span>{tx("تشغيل", "Run")}</span>
                  </button>
                  <button
                    data-testid="script-add-to-chart-btn"
                    className="px-2 h-7 rounded border border-border bg-surface text-xs text-muted flex items-center gap-1 hover:text-text disabled:opacity-40 whitespace-nowrap shrink-0"
                    onClick={() => handleAddToChart()}
                    disabled={!result}
                    title={
                      editingChartScriptId
                        ? tx("تحديث السكربت على الشارت", "Update on Chart")
                        : tx("أضفه إلى الشارت", "Add to Chart")
                    }
                    aria-label={editingChartScriptId ? "Update on chart" : "Add to chart"}
                  >
                    <LineChart className="w-3 h-3 text-accent shrink-0" />
                    <span className="hidden md:inline">
                      {editingChartScriptId ? tx("تحديث", "Update") : tx("للشارت", "To Chart")}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {descOpen && (
              <div className="px-3 py-2 border-b border-border bg-surface-2/60 shrink-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-medium text-muted">
                    {tx("وصف السكربت (يظهر في المتجر والمجتمع)", "Script Description (shown in Store)")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDescOpen(false)}
                    className="text-xs text-muted hover:text-text"
                  >
                    {tx("إخفاء", "Hide")}
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={scriptDescription}
                  onChange={(e) => setScriptDescription(e.target.value)}
                  placeholder={tx(
                    "اشرح آلية عمل المؤشر أو الاستراتيجية وإشارات الدخول…",
                    "Describe what this indicator, strategy, or drawing tool computes…"
                  )}
                  className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-text placeholder:text-muted outline-none focus:border-accent resize-none"
                />
              </div>
            )}

            {examplesDrawerOpen && (
              <div className="border-b border-border bg-surface-2/95 p-3 space-y-2.5 max-h-64 overflow-y-auto shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-text">
                      {tx("كتالوج القوالب والأمثلة الجاهزة", "Templates & Examples Catalog")}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingScriptId(null);
                        setSource(EXAMPLES[language]);
                        setExamplesDrawerOpen(false);
                      }}
                      className="text-xs text-accent hover:underline"
                    >
                      {tx("تحميل المثال المبدئي", "Load Starter")}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="search"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder={tx("بحث بالقوالب…", "Search templates…")}
                      className="px-2 py-1 rounded border border-border bg-surface text-xs text-text outline-none focus:border-accent w-44"
                    />
                    <button
                      type="button"
                      onClick={() => setExamplesDrawerOpen(false)}
                      className="p-1 text-muted hover:text-text"
                      aria-label={tx("إغلاق القوالب", "Close templates")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(["all", ...Array.from(new Set(catalogItems.map((i) => i.category)))].slice(0, 12)).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCatalogCategory(c)}
                      className={`px-2 py-0.5 rounded border text-xs ${
                        catalogCategory === c
                          ? "border-accent bg-accent text-white"
                          : "border-border bg-surface text-muted hover:text-text"
                      }`}
                    >
                      {c === "all" ? tx("الكل", "All") : c}
                    </button>
                  ))}
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {catalogItems
                    .filter((item) => {
                      if (catalogCategory !== "all" && item.category !== catalogCategory) return false;
                      const q = catalogSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.titleEn.toLowerCase().includes(q) ||
                        item.titleAr.toLowerCase().includes(q) ||
                        item.category.toLowerCase().includes(q) ||
                        item.code.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 36)
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setEditingScriptId(null);
                          setLanguage("mersadscript");
                          setTitle(tx(item.titleAr, item.titleEn));
                          setScriptKind(item.kind ?? "indicator");
                          setIsOverlay(item.isOverlay ?? !item.code.includes(" pane"));
                          setScriptDescription(tx(item.descAr || "", item.descEn || ""));
                          setSource(item.code);
                          setInputOverrides({});
                          setResult(null);
                          setError(null);
                          setExamplesDrawerOpen(false);
                        }}
                        className="text-start p-2 rounded-lg border border-border bg-surface hover:border-accent transition-colors space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-text truncate">
                            {tx(item.titleAr, item.titleEn)}
                          </span>
                          <span className="text-xs font-mono uppercase px-1.5 py-0.5 rounded bg-accent/10 text-accent shrink-0">
                            {item.kind || "ind"}
                          </span>
                        </div>
                        <div className="text-xs text-muted truncate">{item.category}</div>
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div
              className="relative flex-1 min-h-[180px] overflow-auto bg-surface"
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

            {parsedInputDefs.length > 0 && (() => {
              const showInputs = inputsPanelOpen ?? parsedInputDefs.length <= 6;
              return (
                <div
                  data-testid="script-inputs-panel"
                  className="shrink-0 border-t border-border bg-surface-2/80 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setInputsPanelOpen(!showInputs)}
                    className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-muted hover:text-text transition-colors"
                    aria-expanded={showInputs}
                  >
                    <span className="flex items-center gap-1.5">
                      <span>{tx("المدخلات", "Inputs")}</span>
                      <span className="px-1.5 py-0.2 rounded bg-surface border border-border font-mono text-[10px] text-text">
                        {parsedInputDefs.length}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-[11px] font-normal">
                      <span>{showInputs ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}</span>
                      {showInputs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                  {showInputs && (
                    <div className="px-3 pb-2.5 pt-1 max-h-40 overflow-y-auto border-t border-border/50">
                      <ScriptInputsForm
                        defs={parsedInputDefs}
                        values={resolvedInputs}
                        onChange={(patch) => setInputOverrides((prev) => ({ ...prev, ...patch }))}
                        onPickSinglePoint={(pointKey) => {
                          add({
                            title: tx("أضف للشارت أولاً لاختيار النقطة", "Add to chart first to pick anchor points"),
                            description: pointKey,
                            type: "info",
                            duration: 2500,
                          });
                        }}
                        compact
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {(error || repairSummary.length > 0 || canUndoRepair) && (
              <div className={`p-3 border-t space-y-2 ${error ? "bg-down/10 border-down/30" : "bg-accent/10 border-accent/30"}`}>
                {error && (
                  <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <AlertTriangle className="w-4 h-4 text-down shrink-0 mt-0.5" />
                      <span className="text-down break-words">{error}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {language === "mersadscript" ? (
                        <button
                          type="button"
                          data-testid="script-auto-repair-btn"
                          onClick={handleAutoRepair}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>{tx("إصلاح تلقائي", "Auto-Repair")}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-muted px-2 py-0.5 rounded glass-chip">
                          {tx("الإصلاح التلقائي لـ MersadScript فقط", "Auto-Repair: MersadScript only")}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {(repairSummary.length > 0 || canUndoRepair) && (
                  <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                    <ul className="space-y-0.5 text-text/90 min-w-0 flex-1">
                      {repairSummary.slice(0, 6).map((fix) => (
                        <li key={fix.id} className="font-mono text-[11px]">
                          {fix.line ? `L${fix.line}: ` : ""}
                          <span className="font-sans">{tx(fix.labelAr, fix.labelEn)}</span>
                        </li>
                      ))}
                      {repairSummary.length > 6 && (
                        <li className="text-[11px] text-muted">
                          {tx(
                            `+ ${repairSummary.length - 6} إصلاحات إضافية`,
                            `+ ${repairSummary.length - 6} more fix(es)`
                          )}
                        </li>
                      )}
                    </ul>
                    {canUndoRepair && (
                      <button
                        type="button"
                        data-testid="script-undo-repair-btn"
                        onClick={handleUndoRepair}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-chip text-text hover:border-accent text-xs font-medium shrink-0"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>{tx("تراجع عن الإصلاح", "Undo Repair")}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {result && (
            <div className={`w-full ${result.strategy ? "md:w-[420px]" : "md:w-80"} max-h-[45%] md:max-h-none border-t md:border-t-0 bg-surface flex flex-col shrink-0`}>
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
                    <span className="font-mono text-text">
                      {(result.alertHistory ?? result.alerts)?.length ?? 0}
                    </span>
                  </div>
                </div>
                {(() => {
                  const histAlerts: Array<{ time: number; price: number; message: string; bar?: number }> =
                    result.alertHistory ?? result.alerts ?? [];
                  if (histAlerts.length === 0) return null;
                  return (
                    <div
                      data-testid="script-alert-history"
                      className="p-2 rounded-lg border border-border bg-surface-2 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-muted uppercase">
                        <span>{tx("سجل التنبيهات التاريخي", "Historical Alert Log")}</span>
                        <span className="font-mono text-accent">{histAlerts.length}</span>
                      </div>
                      <div className="max-h-32 overflow-y-auto space-y-1 pe-1">
                        {histAlerts.slice().reverse().slice(0, 50).map((al, aIdx) => {
                          const tsMs = al.time > 1e11 ? al.time : al.time * 1000;
                          const dtStr = new Date(tsMs).toISOString().slice(0, 16).replace("T", " ");
                          return (
                            <div
                              key={aIdx}
                              className="px-2 py-1 rounded border border-border/60 bg-surface flex flex-col gap-0.5"
                            >
                              <div className="flex items-center justify-between font-mono text-[10px] text-muted">
                                <span>{dtStr}</span>
                                <span>@ {Number(al.price).toFixed(2)}</span>
                              </div>
                              <div className="text-text text-xs leading-snug">{al.message}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                {Array.isArray(result.tables) && result.tables.length > 0 && (
                  <div className="p-2 rounded-lg border border-border bg-surface-2 space-y-1 text-xs">
                    <div className="text-xs font-semibold text-muted uppercase">
                      {tx("جدول المخرجات", "Script Output Table")}
                    </div>
                    {result.tables.map((row: any, rIdx: number) => (
                      <div key={rIdx} className="flex items-center justify-between font-mono text-xs">
                        <span className="text-muted">{row.name}</span>
                        <span className="font-bold" style={{ color: row.color }}>
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {result.strategy && (
                  <div className="p-2.5 rounded-lg border border-accent/40 bg-surface-2">
                    <StrategyTesterView
                      compact
                      strategy={result.strategy}
                      scriptTitle={title}
                      symbol={symbol}
                      candles={candles}
                      source={source}
                      language={language}
                      inputs={resolvedInputs}
                      inputDefs={parsedInputDefs}
                      onJumpToTime={(ts) => chartActionsRef.current?.scrollToTimestamp?.(ts)}
                      onCreateAlertFromScript={() => {
                        setPrefillSymbol(symbol);
                        setAlertsModalOpen(true);
                      }}
                      onApplyOptimizedInputs={(patch) => {
                        setInputOverrides((prev) => ({ ...prev, ...patch }));
                      }}
                    />
                  </div>
                )}

                {result.series?.slice(0, 5).map((s: any, i: number) => (
                  <div key={i} className="p-2 rounded bg-surface-2 border border-border/50">
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-mono text-text truncate">{s.name}</span>
                      <span className="w-3 h-3 rounded" style={{ backgroundColor: s.color }} />
                      <span className="text-muted">{s.width}px</span>
                    </div>
                    <div className="text-xs text-muted font-mono truncate">
                      {s.values?.slice(-5).map((v: any) => (v === null ? "null" : Number(v).toFixed(2))).join(", ")}
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3 border-t border-border bg-surface-2">
                <button
                  className="w-full py-2 rounded bg-accent text-white text-sm font-medium hover:bg-accent-hover transition-colors"
                  onClick={() => handleAddToChart()}
                >
                  {tx("أضفه إلى الشارت", "Add to Chart")}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border bg-surface shrink-0">
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-surface-2 cursor-pointer"
            onClick={() => setConsoleOpen(!consoleOpen)}
          >
            <div className="flex items-center gap-2 text-xs text-muted" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setConsoleOpen(true)}
                className="font-mono text-text"
              >
                {tx("التشخيص / Console", "Console")} · {consoleLogs.length}
              </button>
              <div className="flex items-center gap-1">
                {(["logs", "vars"] as const).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    onClick={() => {
                      setConsoleViewMode(vm);
                      setConsoleOpen(true);
                    }}
                    className={`px-1.5 py-0.5 rounded border text-xs ${
                      consoleViewMode === vm ? "border-accent bg-accent/15 text-accent" : "border-border text-muted"
                    }`}
                  >
                    {vm === "logs" ? tx("السجل", "Logs") : tx("متغيرات آخر شمعة", "Bar Inspector")}
                  </button>
                ))}
              </div>
              {consoleViewMode === "logs" && (
                <div className="hidden sm:flex items-center gap-1">
                  {(["all", "log", "alert", "error"] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setConsoleFilter(sev)}
                      className={`px-1.5 py-0.5 rounded text-xs uppercase font-mono ${
                        consoleFilter === sev ? "bg-surface text-accent border border-accent/40" : "text-muted hover:text-text"
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {consoleOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </div>
          {consoleOpen && (
            <div dir="ltr" className="p-2.5 h-28 overflow-y-auto font-mono text-xs text-muted space-y-1 border-t border-border/50">
              {consoleViewMode === "vars" ? (
                result?.lastBarEnv && Object.keys(result.lastBarEnv).length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {Object.entries(result.lastBarEnv).map(([k, v]) => (
                      <div key={k} className="px-2 py-1 rounded bg-surface-2 border border-border/60 flex items-center justify-between gap-2">
                        <span className="text-muted truncate">{k}</span>
                        <span className="text-text font-semibold truncate">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-muted italic">{tx("شغّل السكربت لعرض قيم متغيرات آخر شمعة.", "Run script to inspect final bar variables.")}</div>
                )
              ) : (() => {
                const visibleLogs = consoleLogs.filter((lg) => {
                  if (consoleFilter === "all") return true;
                  if (consoleFilter === "log") return lg.startsWith("[LOG]");
                  if (consoleFilter === "alert") return lg.startsWith("[ALERT]");
                  return lg.startsWith("Error") || lg.startsWith("[WARN]") || lg.startsWith("[ERROR]");
                });
                return visibleLogs.length > 0 ? (
                  visibleLogs.map((log, i) => (
                    <div
                      key={i}
                      className={
                        log.startsWith("Error") || log.startsWith("[ERROR]")
                          ? "text-down"
                          : log.startsWith("[WARN]")
                            ? "text-amber-400"
                            : log.startsWith("[ALERT]")
                              ? "text-accent"
                              : "text-text/80"
                      }
                    >
                      {log}
                    </div>
                  ))
                ) : (
                  <div className="text-muted italic">{tx("لا توجد سجلات مطابقة", "No matching logs yet")}</div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {pendingLangSwitch && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center glass-backdrop p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPendingLangSwitch(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl glass-floating p-4 space-y-3 text-xs"
          >
            <div className="font-bold text-sm text-text">
              {tx("تأكيد تبديل اللغة", "Confirm Language Switch")}
            </div>
            <p className="text-text/85 leading-relaxed">
              {tx(
                "تغيير اللغة سيستبدل الكود الحالي بمثال افتراضي. هل تريد المتابعة؟",
                "Switching language will replace current editor code with the starter example. Continue?"
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingLangSwitch(null)}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-text"
              >
                {tx("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                onClick={() => applyLanguageSwitch(pendingLangSwitch)}
                className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover"
              >
                {tx("متابعة", "Continue")}
              </button>
            </div>
          </div>
        </div>
      )}
      <NewScriptWizard
        open={wizardOpen}
        initialLanguage={language}
        onClose={() => setWizardOpen(false)}
        onCreate={handleWizardCreate}
      />
      <PineImportModal
        open={pineModalOpen}
        onClose={() => setPineModalOpen(false)}
        onInsert={(payload: PineImportPayload) => {
          setLanguage("mersadscript");
          setTitle(payload.title);
          setIsOverlay(payload.overlay);
          setScriptKind(payload.kind === "strategy" ? "strategy" : "indicator");
          setSource(payload.code);
          setEditingScriptId(null);
          setError(null);
          setResult(null);
          add({
            type: payload.warningCount > 0 ? "info" : "success",
            title: tx(
              `تم استيراد "${payload.title}" (${payload.coveragePct}% تغطية)`,
              `Imported "${payload.title}" (${payload.coveragePct}% coverage)`
            ),
            description:
              payload.warningCount > 0
                ? tx(
                    `${payload.warningCount} تحذير لأسطر غير مدعومة — راجع التعليقات داخل الكود.`,
                    `${payload.warningCount} warning${payload.warningCount === 1 ? "" : "s"} — check inline # comments.`
                  )
                : tx("جاهز للتشغيل على الرسم البياني.", "Ready to run on the chart."),
          });
        }}
      />
      <SellerDashboardModal
        open={sellerDashboardOpen}
        onClose={() => setSellerDashboardOpen(false)}
        onScriptUpdated={(updated) => {
          setMyScripts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          if (editingScriptId === updated.id) {
            setIsPublic(Boolean(updated.is_public));
            setIsPrivateRuntime(Boolean(updated.is_private_runtime));
          }
        }}
      />
    </div>
  );
}
