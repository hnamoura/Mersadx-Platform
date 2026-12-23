"use client";

import * as React from "react";
import { useChartStore, TIER_LIMITS } from "@/lib/store";
import type { ActiveIndicator, IndicatorDef, IndicatorSource, IndicatorView } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  INDICATOR_DEFS,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  getIndicatorName,
  getIndicatorDesc,
  getParamLabel,
  getOptionLabel,
} from "@/lib/indicators";
import {
  INDICATOR_SUB_FAMILY_CHIPS,
  countIndicatorsInSubFamily,
  filterAndRankIndicators,
  type IndicatorSubFamily,
} from "@/lib/indicator-discovery";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { scriptEngine } from "@/lib/scripting/engine";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { extractOtherSymbolRefs, loadOtherCandlesByRefs, loadOtherCandlesForScript, loadCandlesForScript } from "@/lib/scripting/other-loader";
import { fetchUnifiedKlineChartPoints } from "@/lib/market-data";
import { ScriptInputsForm } from "@/components/scripting/ScriptInputsForm";
import { useToast } from "@/lib/toast";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import {
  Search,
  Eye,
  EyeOff,
  X,
  Star,
  Plus,
  ChevronLeft,
  Layout,
  List,
  Activity,
  BarChart3,
  PieChart,
  Play,
  Lock,
  Pencil,
  Trash2,
  Settings2,
  Code2,
  RotateCcw,
  Copy,
} from "lucide-react";

const ICON_BY_CATEGORY: Record<string, React.ElementType> = {
  trend: Activity,
  momentum: BarChart3,
  volatility: PieChart,
  volume: List,
  profile: Activity,
  patterns: Layout,
};

const SOURCE_OPTIONS: [IndicatorSource, string, string][] = [
  ["built-in", "المدمجة", "Built-in"],
  ["my-scripts", "سكربتاتي", "My Scripts"],
  ["store", "المتجر", "Store"],
];

const VIEW_OPTIONS: IndicatorView[] = ["all", "on-chart", "favorites"];

export const IndicatorsModal: React.FC = () => {
  const {
    symbol,
    timeframe,
    theme,
    activeIndicators,
    favoriteIndicatorIds,
    toggleFavoriteIndicator,
    indicatorView,
    setIndicatorView,
    indicatorSource,
    setIndicatorSource,
    indicatorCategory,
    setIndicatorCategory,
    selectedIndicator,
    setSelectedIndicator,
    selectedIndicatorInstanceId,
    setSelectedIndicatorInstanceId,
    addIndicator,
    removeIndicator,
    toggleIndicator,
    updateIndicatorParams,
    setIndicatorPanel,
    setIndicatorColor,
    customScripts,
    duplicateCustomScript,
    toggleCustomScript,
    removeCustomScriptFromChart,
    updateCustomScriptInputs,
    updateCustomScriptResult,
    updateCustomScriptSource,
    toggleCustomScriptOverlay,
    strategyMarkersVisible,
    setStrategyMarkersVisible,
    strategyEquityDocked,
    setStrategyEquityDocked,
    selectedCustomScriptId,
    setSelectedCustomScriptId,
    openCustomScriptEditor,
    indicatorsModalOpen,
    setIndicatorsModalOpen,
    setScriptEditorOpen,
    setScriptToEdit,
    setActiveScriptToolId,
    profile,
    addCustomScriptToChart,
    applyIndicatorTemplate,
    indicatorTemplates,
    saveIndicatorTemplate,
    deleteIndicatorTemplate,
  } = useChartStore();
  const { locale, dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const { add } = useToast();
  const [tplName, setTplName] = React.useState("");

  const [rerunningCustomId, setRerunningCustomId] = React.useState<string | null>(null);
  const closeModal = React.useCallback(() => {
    setSelectedCustomScriptId(null);
    setIndicatorsModalOpen(false);
  }, [setSelectedCustomScriptId, setIndicatorsModalOpen]);
  const [liveBtResult, setLiveBtResult] = React.useState<{
    indId: string;
    trades: number;
    winRate: number;
    netPct: number;
    maxDd: number;
  } | null>(null);
  const [liveBtRunning, setLiveBtRunning] = React.useState(false);

  const runLiveIndicatorBacktest = async (ind: IndicatorDef) => {
    setLiveBtRunning(true);
    try {
      const bars = await loadCandlesForScript(symbol, timeframe, 500);
      if (bars.length < 35) return;
      const instParams = activeInstance(ind.id)?.params ?? {};
      const firstParam = Number(instParams[ind.params[0]?.key ?? "period"] ?? ind.params[0]?.default ?? 14);
      const len = Math.max(2, Math.round(Number.isFinite(firstParam) ? firstParam : 14));
      const closes = bars.map((b) => b.close);
      const family = ind.id.toLowerCase();

      const sma = (arr: number[], period: number) =>
        arr.map((_, i) => {
          if (i < period - 1) return null;
          let sum = 0;
          for (let j = 0; j < period; j++) sum += arr[i - j];
          return sum / period;
        });

      const ema = (arr: number[], period: number) => {
        const k = 2 / (period + 1);
        const out: number[] = [arr[0]];
        for (let i = 1; i < arr.length; i++) out.push(arr[i] * k + out[i - 1] * (1 - k));
        return out;
      };

      const rsi = (arr: number[], period: number) => {
        const out: Array<number | null> = Array(arr.length).fill(null);
        if (arr.length <= period) return out;
        let ag = 0;
        let al = 0;
        for (let i = 1; i <= period; i++) {
          const d = arr[i] - arr[i - 1];
          ag += (d > 0 ? d : 0) / period;
          al += (d < 0 ? -d : 0) / period;
        }
        out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        for (let i = period + 1; i < arr.length; i++) {
          const d = arr[i] - arr[i - 1];
          ag = (ag * (period - 1) + (d > 0 ? d : 0)) / period;
          al = (al * (period - 1) + (d < 0 ? -d : 0)) / period;
          out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        }
        return out;
      };

      let buySignals: boolean[] = Array(bars.length).fill(false);
      let sellSignals: boolean[] = Array(bars.length).fill(false);

      if (family.includes("rsi") || family.includes("mfi") || family.includes("cci") || family.includes("willr")) {
        const rArr = rsi(closes, len);
        for (let i = len + 1; i < bars.length; i++) {
          const cur = rArr[i];
          const prev = rArr[i - 1];
          if (cur === null || prev === null) continue;
          if (prev <= 30 && cur > 30) buySignals[i] = true;
          if (prev >= 70 && cur < 70) sellSignals[i] = true;
        }
      } else if (family.includes("stoch")) {
        const kArr: Array<number | null> = bars.map((_, i) => {
          if (i < len - 1) return null;
          let hh = -Infinity;
          let ll = Infinity;
          for (let j = i - len + 1; j <= i; j++) {
            if (bars[j].high > hh) hh = bars[j].high;
            if (bars[j].low < ll) ll = bars[j].low;
          }
          return hh === ll ? 50 : ((closes[i] - ll) / (hh - ll)) * 100;
        });
        for (let i = len; i < bars.length; i++) {
          const cur = kArr[i];
          const prev = kArr[i - 1];
          if (cur === null || prev === null) continue;
          if (prev <= 20 && cur > 20) buySignals[i] = true;
          if (prev >= 80 && cur < 80) sellSignals[i] = true;
        }
      } else if (family.includes("macd")) {
        const eFast = ema(closes, Number(instParams.fast ?? 12));
        const eSlow = ema(closes, Number(instParams.slow ?? 26));
        const macdLine = eFast.map((v, i) => v - eSlow[i]);
        const sigLine = ema(macdLine, Number(instParams.signal ?? 9));
        for (let i = 27; i < bars.length; i++) {
          if (macdLine[i - 1] <= sigLine[i - 1] && macdLine[i] > sigLine[i]) buySignals[i] = true;
          if (macdLine[i - 1] >= sigLine[i - 1] && macdLine[i] < sigLine[i]) sellSignals[i] = true;
        }
      } else if (family.includes("boll") || family === "bb" || family.includes("kc") || family.includes("env")) {
        const mid = sma(closes, len);
        for (let i = len + 1; i < bars.length; i++) {
          const m = mid[i];
          if (m === null) continue;
          let varSum = 0;
          for (let j = i - len + 1; j <= i; j++) varSum += (closes[j] - m) ** 2;
          const sigma = Math.sqrt(varSum / len);
          const lower = m - 2 * sigma;
          const upper = m + 2 * sigma;
          if (closes[i - 1] <= lower && closes[i] > lower) buySignals[i] = true;
          if (closes[i - 1] >= upper || (closes[i - 1] <= m && closes[i] > upper)) sellSignals[i] = true;
        }
      } else if (family.includes("ema") || family.includes("wma") || family.includes("hma") || family.includes("dema")) {
        const eArr = ema(closes, len);
        for (let i = len; i < bars.length; i++) {
          if (closes[i - 1] <= eArr[i - 1] && closes[i] > eArr[i]) buySignals[i] = true;
          if (closes[i - 1] >= eArr[i - 1] && closes[i] < eArr[i]) sellSignals[i] = true;
        }
      } else {
        const mArr = sma(closes, len);
        for (let i = len + 1; i < bars.length; i++) {
          const cur = mArr[i];
          const prev = mArr[i - 1];
          if (cur === null || prev === null) continue;
          if (closes[i - 1] <= prev && closes[i] > cur) buySignals[i] = true;
          if (closes[i - 1] >= prev && closes[i] < cur) sellSignals[i] = true;
        }
      }

      let equity = 10000;
      let peak = 10000;
      let maxDd = 0;
      let entry = 0;
      let trades = 0;
      let wins = 0;
      for (let i = 1; i < bars.length; i++) {
        const cur = bars[i].close;
        if (entry === 0 && buySignals[i]) {
          entry = cur;
        } else if (entry > 0 && (sellSignals[i] || i === bars.length - 1)) {
          const ret = (cur - entry) / entry;
          equity = equity * (1 + ret);
          if (ret > 0) wins++;
          trades++;
          if (equity > peak) peak = equity;
          const dd = ((peak - equity) / peak) * 100;
          if (dd > maxDd) maxDd = dd;
          entry = 0;
        }
      }
      setLiveBtResult({
        indId: ind.id,
        trades,
        winRate: trades > 0 ? (wins / trades) * 100 : 0,
        netPct: ((equity - 10000) / 10000) * 100,
        maxDd,
      });
    } finally {
      setLiveBtRunning(false);
    }
  };
  const selectedCustomScript = React.useMemo(
    () => customScripts.find((s) => s.id === selectedCustomScriptId) ?? null,
    [customScripts, selectedCustomScriptId]
  );

  const [search, setSearch] = React.useState("");
  const [activeSubFamily, setActiveSubFamily] = React.useState<IndicatorSubFamily>("all");
  const [draftById, setDraftById] = React.useState<
    Record<
      string,
      { params: Record<string, number | string | boolean>; panel: "price" | "separate" }
    >
  >({});
  const [remoteScripts, setRemoteScripts] = React.useState<Script[]>([]);

  const getDraft = React.useCallback(
    (def: IndicatorDef) => {
      const existing = draftById[def.id];
      if (existing) return existing;
      return {
        params: Object.fromEntries(def.params.map((p) => [p.key, p.default])) as Record<
          string,
          number | string | boolean
        >,
        panel: (def.overlay ? "price" : "separate") as "price" | "separate",
      };
    },
    [draftById]
  );

  const handleAddWithDraft = React.useCallback(
    (def: IndicatorDef) => {
      const cap = profile
        ? (TIER_LIMITS[profile.plan_tier]?.indicators ?? TIER_LIMITS.free.indicators)
        : TIER_LIMITS.free.indicators;
      if (activeIndicators.length >= cap) {
        add({
          title: tx("تم بلوغ الحد الأقصى", "Indicator limit reached"),
          description: tx(
            `الحد الأقصى لباقتك هو ${cap} مؤشرات على الرسم الواحد.`,
            `Your plan allows up to ${cap} indicators per chart.`
          ),
          type: "warning",
        });
        return;
      }
      const draft = getDraft(def);
      addIndicator(def.id, draft.params, draft.panel);
    },
    [profile, activeIndicators.length, add, tx, getDraft, addIndicator]
  );
  const [loadingScripts, setLoadingScripts] = React.useState(false);
  const [runningScriptId, setRunningScriptId] = React.useState<string | null>(null);
  const [expandedScriptParamsId, setExpandedScriptParamsId] = React.useState<string | null>(null);
  const [scriptInputDrafts, setScriptInputDrafts] = React.useState<
    Record<string, Record<string, number | string | boolean>>
  >({});

  React.useEffect(() => {
    if (!indicatorsModalOpen || indicatorSource === "built-in") return;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setRemoteScripts([]);
      return;
    }
    let active = true;
    setLoadingScripts(true);
    (async () => {
      try {
        if (indicatorSource === "my-scripts") {
          if (!profile) {
            if (active) setRemoteScripts([]);
            return;
          }
          const { data } = await supabase
            .from("scripts")
            .select("*")
            .eq("owner_id", profile.id)
            .order("updated_at", { ascending: false });
          if (active) setRemoteScripts((data as Script[]) ?? []);
        } else {
          const rpcRes = await supabase.rpc("list_public_scripts", { p_limit: 60 });
          if (!rpcRes.error && Array.isArray(rpcRes.data)) {
            if (active) setRemoteScripts(rpcRes.data as Script[]);
          } else {
            const { data } = await supabase
              .from("scripts")
              .select("*")
              .eq("is_public", true)
              .eq("is_private_runtime", false)
              .order("updated_at", { ascending: false });
            if (active) setRemoteScripts((data as Script[]) ?? []);
          }
        }
      } finally {
        if (active) setLoadingScripts(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [indicatorsModalOpen, indicatorSource, profile]);

  const activeCount = activeIndicators.length;

  const filteredDefs = React.useMemo(() => {
    return filterAndRankIndicators(INDICATOR_DEFS, {
      query: search,
      subFamily: activeSubFamily,
      category: indicatorCategory,
      view: indicatorView,
      activeDefIds: activeIndicators.map((i) => i.defId),
      favoriteIds: favoriteIndicatorIds,
    });
  }, [indicatorCategory, indicatorView, activeSubFamily, search, activeIndicators, favoriteIndicatorIds]);

  const filteredScripts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return remoteScripts;
    return remoteScripts.filter((s) => s.title.toLowerCase().includes(q));
  }, [remoteScripts, search]);

  const filteredActiveCustomScripts = React.useMemo(() => {
    if (indicatorView === "favorites") return [];
    const q = search.trim().toLowerCase();
    if (indicatorView === "all" && indicatorCategory && !q) return [];
    return customScripts.filter((scr) => {
      if (!q) return true;
      return (
        scr.title.toLowerCase().includes(q) ||
        (scr.scriptKind ?? "").toLowerCase().includes(q) ||
        (scr.language ?? "").toLowerCase().includes(q)
      );
    });
  }, [customScripts, indicatorView, indicatorCategory, search]);

  const executePrivateScriptRequest = async (opts: {
    scriptId: string;
    candles: Awaited<ReturnType<typeof fetchUnifiedKlineChartPoints>>;
    inputs: Record<string, number | string | boolean>;
    sourceForOther?: string;
    otherNeeds?: string[];
  }) => {
    const supabase = getSupabaseClient();
    const { data: sess } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    const token = sess?.session?.access_token;
    if (!token) {
      throw new Error(tx("سجّل الدخول لتشغيل السكربتات الخاصة.", "Sign in to execute private runtime scripts."));
    }
    const otherMap = opts.sourceForOther
      ? await loadOtherCandlesForScript(
          opts.sourceForOther,
          timeframe,
          opts.candles.length,
          undefined,
          opts.inputs
        )
      : opts.otherNeeds && opts.otherNeeds.length > 0
        ? await loadOtherCandlesByRefs(
            opts.otherNeeds,
            timeframe,
            opts.candles.length,
            undefined,
            opts.inputs
          )
        : {};
    const serializedOther: Record<
      string,
      Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>
    > = {};
    for (const [kSym, bars] of Object.entries(otherMap)) {
      serializedOther[kSym] = bars.map((b) => ({
        timestamp: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));
    }
    const resp = await fetch(`${getApiBaseUrl()}/api/v1/scripts/execute-private`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        script_id: opts.scriptId,
        symbol,
        timeframe,
        other_candles: serializedOther,
        candles: opts.candles.map((c) => ({
          timestamp: c.time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
        })),
        inputs: opts.inputs,
      }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || `Server error (${resp.status})`);
    }
    return resp.json();
  };

  const runAndAttachScript = async (script: Script) => {
    setRunningScriptId(script.id);
    try {
      const candles = await fetchUnifiedKlineChartPoints(symbol, timeframe, 500);

      const lang = script.language === "js_wasm" ? "js_wasm" : "mersadscript";
      const inputDefs = parseScriptInputDefs(lang, script.source_code);
      const inputs = resolveScriptInputValues(inputDefs, scriptInputDrafts[script.id]);

      if (script.is_private_runtime) {
        const savedOtherNeeds = Array.isArray(script.inputs_json?.__otherNeeds)
          ? (script.inputs_json.__otherNeeds as unknown[]).filter((x): x is string => typeof x === "string")
          : [];
        const srcOtherNeeds =
          script.owner_id === profile?.id && script.source_code
            ? extractOtherSymbolRefs(script.source_code, inputs)
            : savedOtherNeeds;
        const result = await executePrivateScriptRequest({
          scriptId: script.id,
          candles,
          inputs,
          sourceForOther:
            script.owner_id === profile?.id && script.source_code ? script.source_code : undefined,
          otherNeeds: srcOtherNeeds,
        });
        const nextOtherNeeds =
          Array.isArray(result.otherNeeds) && result.otherNeeds.length > 0
            ? result.otherNeeds
            : srcOtherNeeds;
        addCustomScriptToChart({
          title: script.title,
          overlay: script.is_overlay,
          result,
          source: script.owner_id === profile?.id ? script.source_code : "",
          language: lang,
          scriptId: script.id,
          isPrivateRuntime: true,
          ...(nextOtherNeeds.length > 0 ? { otherNeeds: nextOtherNeeds } : {}),
          inputs,
          inputDefs,
          timestamps: candles.map((c) => c.time),
        });
      } else {
        const otherCandles = await loadOtherCandlesForScript(
          script.source_code,
          timeframe,
          candles.length,
          undefined,
          inputs
        );
        const res = await scriptEngine.run(lang, script.source_code, {
          candles,
          inputs,
          symbol,
          otherCandles,
          theme: theme === "light" ? "light" : "dark",
        });
        if (!res.ok || !res.result) {
          throw new Error(res.error || "Script execution error");
        }
        addCustomScriptToChart({
          scriptId: script.id,
          title: script.title,
          overlay: script.is_overlay,
          result: res.result,
          source: script.source_code,
          language: lang,
          inputs,
          inputDefs,
          timestamps: candles.map((c) => c.time),
        });
      }

      add({
        title: tx("تمت الإضافة", "Added to Chart"),
        description: script.title,
        type: "success",
      });
      setIndicatorsModalOpen(false);
    } catch (err: any) {
      add({
        title: tx("فشل التشغيل", "Script Failed"),
        description: err?.message || tx("فشل التنفيذ", "Execution failed"),
        type: "error",
      });
    } finally {
      setRunningScriptId(null);
    }
  };

  const isActive = (defId: string) => activeIndicators.some((i) => i.defId === defId);
  const matchingInstances = (defId: string) => activeIndicators.filter((i) => i.defId === defId);
  const activeInstance = (defId: string) => {
    const list = matchingInstances(defId);
    if (selectedIndicatorInstanceId) {
      const exact = list.find((i) => i.id === selectedIndicatorInstanceId);
      if (exact) return exact;
    }
    return list[list.length - 1];
  };

  if (!indicatorsModalOpen) return null;

  const sidebarDir = "border-e";
  const detailDir = "border-s";

  const modalBody = (
    <>
        <header className={`${isMobileViewport ? "h-12 px-3" : "h-14 px-4"} border-b border-border bg-surface flex items-center justify-between shrink-0 gap-2`}>
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input
                className="w-full min-h-10 sm:min-h-0 ps-9 pe-3 py-1.5 rounded-lg border border-border bg-surface-2 text-sm text-text placeholder:text-muted outline-none focus:border-accent"
                placeholder={tx("بحث عن مؤشر (/, RSI, EMA…)", "Search indicator (/, RSI, EMA…)")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") closeModal();
                }}
                autoFocus
              />
            </div>
            <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted">
              {VIEW_OPTIONS.map((v) => (
                <button
                  key={v}
                  className={`px-2 py-1 rounded transition-colors ${
                    indicatorView === v
                      ? "bg-accent text-white"
                      : "text-muted hover:text-text"
                  }`}
                  onClick={() => {
                    setIndicatorView(v);
                    if (v === "favorites") setActiveSubFamily("favorites");
                    else if (activeSubFamily === "favorites") setActiveSubFamily("all");
                  }}
                >
                  {v === "all"
                    ? tx("الكل", "All")
                    : v === "on-chart"
                      ? tx("على الشارت", "On Chart")
                      : tx("المفضلة", "Favorites")}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeIndicators.slice(0, 4).map((inst) => {
              const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
              return (
                <div
                  key={inst.id}
                  className="hidden md:flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2 py-1 text-xs"
                >
                  <button
                    className="text-muted hover:text-text"
                    onClick={() => toggleIndicator(inst.id)}
                    title={tx("إظهار/إخفاء", "Toggle visibility")}
                  >
                    {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                  <span className="truncate">{def?.abbr || inst.defId}</span>
                  <button
                    className="text-muted hover:text-down"
                    onClick={() => removeIndicator(inst.id)}
                    title={tx("إزالة", "Remove")}
                  >
                    ×
                  </button>
                </div>
              );
            })}
            {activeCount > 4 && (
              <span className="hidden md:inline px-2 py-1 rounded bg-surface-2 text-xs text-muted">
                +{activeCount - 4}
              </span>
            )}
            {!isMobileViewport && (
              <button
                className="ms-2 w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                onClick={closeModal}
                title={tx("إغلاق", "Close")}
                aria-label="Close indicators modal"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Sub-Family Discovery Chips Strip (G-20) */}
        {indicatorSource === "built-in" && (
          <div
            data-testid="indicator-subfamily-chips"
            className="px-3 py-2 border-b border-border/70 glass-surface flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
            role="tablist"
            aria-label={tx("عائلات المؤشرات الفرعية", "Indicator sub-families")}
          >
            {INDICATOR_SUB_FAMILY_CHIPS.map((chip) => {
              const selected = activeSubFamily === chip.id;
              const chipCount = countIndicatorsInSubFamily(
                INDICATOR_DEFS,
                chip.id,
                favoriteIndicatorIds
              );
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`indicator-subfamily-${chip.id}`}
                  onClick={() => {
                    setActiveSubFamily(chip.id);
                    if (chip.id === "favorites") {
                      setIndicatorCategory(null);
                      setIndicatorView("favorites");
                    } else {
                      if (indicatorView === "favorites") setIndicatorView("all");
                      if (chip.id !== "all") setIndicatorCategory(null);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? "glass-chip-active"
                      : "glass-chip text-muted hover:text-text"
                  }`}
                >
                  <span>{locale === "ar" ? chip.labelAr : chip.labelEn}</span>
                  <span className="font-mono text-[10px] opacity-75 tabular-nums">
                    {chipCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Mobile Source & View Filter Strip */}
        {isMobileViewport && !(selectedIndicator || selectedCustomScript) && (
          <div className="px-3 py-2 border-b border-border bg-surface-2/60 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {SOURCE_OPTIONS.map(([id, labelAr, labelEn]) => (
              <button
                key={id}
                type="button"
                onClick={() => setIndicatorSource(id)}
                className={`min-h-9 px-3 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 ${
                  indicatorSource === id
                    ? "bg-accent text-white border-accent"
                    : "bg-surface text-muted border-border"
                }`}
              >
                {tx(labelAr, labelEn)}
              </button>
            ))}
            {VIEW_OPTIONS.map((v) => (
              <button
                key={`mob-v-${v}`}
                type="button"
                onClick={() => setIndicatorView(v)}
                className={`min-h-9 px-2.5 rounded-full border text-xs whitespace-nowrap shrink-0 ${
                  indicatorView === v
                    ? "bg-accent/15 text-accent border-accent"
                    : "bg-surface text-muted border-border"
                }`}
              >
                {v === "all"
                  ? tx("الكل", "All")
                  : v === "on-chart"
                    ? tx("على الشارت", "On Chart")
                    : tx("المفضلة", "Favorites")}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside
            className={`hidden md:flex w-48 sm:w-60 ${sidebarDir} border-border shrink-0 flex-col bg-surface`}
            aria-label="Indicators filters"
          >
            <div className="p-3 border-b border-border bg-surface-2">
              <h3 className="text-xs font-semibold text-muted">
                {tx("المصادر", "Sources")}
              </h3>
              <div className="flex items-center gap-1 mt-2">
                {SOURCE_OPTIONS.map(([id, labelAr, labelEn]) => (
                  <button
                    key={id}
                    className={`flex-1 py-1.5 px-1 rounded text-xs transition-colors border ${
                      indicatorSource === id
                        ? "bg-accent/15 text-accent border-accent"
                        : "bg-surface text-muted border-transparent hover:text-text"
                    }`}
                    onClick={() => setIndicatorSource(id)}
                  >
                    {tx(labelAr, labelEn)}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 border-b border-border bg-surface-2 sm:hidden">
              <h3 className="text-xs font-semibold text-muted">
                {tx("العرض", "View")}
              </h3>
              <div className="flex gap-1 mt-2">
                {VIEW_OPTIONS.map((v) => (
                  <button
                    key={v}
                    className={`flex-1 py-1.5 rounded text-xs transition-colors border ${
                      indicatorView === v
                        ? "bg-accent/15 text-accent border-accent"
                        : "bg-surface text-muted border-transparent hover:text-text"
                    }`}
                    onClick={() => setIndicatorView(v)}
                  >
                    {v === "all"
                      ? tx("الكل", "All")
                      : v === "on-chart"
                        ? tx("على الشارت", "On Chart")
                        : tx("المفضلة", "Favorites")}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 overflow-y-auto flex-1">
              <h3 className="text-xs font-semibold text-muted mb-3">
                {tx("التصنيفات", "Categories")}
              </h3>
              <div className="space-y-1">
                {CATEGORY_ORDER.map((cat) => {
                  const label = CATEGORY_LABELS[cat];
                  const count = INDICATOR_DEFS.filter((d) => d.category === cat).length;
                  const isSelected = indicatorCategory === cat;
                  const Icon = ICON_BY_CATEGORY[cat];
                  return (
                    <button
                      key={cat}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded border text-start ${
                        isSelected
                          ? "bg-accent/10 text-accent border-accent"
                          : "bg-surface-2 text-muted border-transparent hover:text-text"
                      }`}
                      onClick={() => {
                        setActiveSubFamily("all");
                        setIndicatorCategory(isSelected ? null : cat);
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-6 h-6 rounded shrink-0 ${
                            isSelected ? "bg-accent text-white" : "bg-border"
                          } flex items-center justify-center`}
                        >
                          <Icon className="w-3 h-3" />
                        </div>
                        <span
                          className={`text-xs font-medium truncate ${
                            isSelected ? "text-text" : "text-muted"
                          }`}
                        >
                          {locale === "ar" ? label.ar : label.en}
                        </span>
                      </div>
                      <span className={`text-xs ${isSelected ? "text-accent" : "text-muted"}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 pt-3 border-t border-border">
                <h3 className="text-xs font-semibold text-muted mb-2">
                  {tx("قوالب مؤسسية جاهزة", "Curated Presets")}
                </h3>
                <div className="space-y-1 mb-3">
                  {(
                    [
                      {
                        ar: "جلسات السيولة ICT",
                        en: "ICT / SMC Session",
                        items: [
                          { defId: "session-vp", visible: true, panel: "price", params: { session: "day", rows: "24", nakedPoc: true } },
                          { defId: "key-levels", visible: true, panel: "price", params: {} },
                          { defId: "vwap", visible: true, panel: "price", params: {} },
                        ],
                      },
                      {
                        ar: "شريط الاتجاه Triple EMA + SuperTrend",
                        en: "Trend Ribbon (EMA + ST)",
                        items: [
                          { defId: "ema", visible: true, panel: "price", params: { period: 9 }, color: "#38bdf8" },
                          { defId: "ema", visible: true, panel: "price", params: { period: 21 }, color: "#f59e0b" },
                          { defId: "ema", visible: true, panel: "price", params: { period: 55 }, color: "#a855f7" },
                          { defId: "supertrend", visible: true, panel: "price", params: { period: 10, multiplier: 3 } },
                        ],
                      },
                      {
                        ar: "الزخم والانعكاس",
                        en: "Momentum & Reversal",
                        items: [
                          { defId: "rsi", visible: true, panel: "separate", params: { period: 14 } },
                          { defId: "macd", visible: true, panel: "separate", params: { fast: 12, slow: 26, signal: 9 } },
                          { defId: "stoch-rsi", visible: true, panel: "separate", params: { rsiLen: 14, stochLen: 14, k: 3, d: 3 } },
                        ],
                      },
                      {
                        ar: "اختراق التقلب",
                        en: "Volatility Breakout",
                        items: [
                          { defId: "bollinger", visible: true, panel: "price", params: { period: 20, stdDev: 2 } },
                          { defId: "keltner", visible: true, panel: "price", params: { period: 20, multiplier: 1.5 } },
                          { defId: "atr", visible: true, panel: "separate", params: { period: 14 } },
                        ],
                      },
                      {
                        ar: "تدفق الأوامر وملف الحجم",
                        en: "Order Flow & VP",
                        items: [
                          { defId: "volume-profile", visible: true, panel: "price", params: { period: 50, rows: "48" } },
                          { defId: "vwap", visible: true, panel: "price", params: {} },
                          { defId: "delta", visible: true, panel: "separate", params: {} },
                          { defId: "cmf", visible: true, panel: "separate", params: { period: 20 } },
                        ],
                      },
                      {
                        ar: "الارتداد للمتوسط",
                        en: "Mean Reversion",
                        items: [
                          { defId: "bollinger", visible: true, panel: "price", params: { period: 20, stdDev: 2 } },
                          { defId: "cci", visible: true, panel: "separate", params: { period: 20 } },
                          { defId: "mfi", visible: true, panel: "separate", params: { period: 14 } },
                        ],
                      },
                    ] as Array<{ ar: string; en: string; items: Array<Omit<ActiveIndicator, "id">> }>
                  ).map((preset) => (
                    <button
                      key={preset.en}
                      type="button"
                      onClick={() => {
                        applyIndicatorTemplate(preset.items);
                        add({
                          title: tx("تم تطبيق القالب", "Preset applied"),
                          description: tx(preset.ar, preset.en),
                          type: "success",
                          duration: 2000,
                        });
                      }}
                      className="w-full text-start px-2 py-1 rounded border border-border bg-surface-2 hover:border-accent hover:text-accent text-xs transition-colors flex items-center justify-between gap-1"
                    >
                      <span className="truncate">{tx(preset.ar, preset.en)}</span>
                      <span className="font-mono text-muted">{preset.items.length}</span>
                    </button>
                  ))}
                </div>

                <h3 className="text-xs font-semibold text-muted mb-2">
                  {tx("قوالب المؤشرات", "Templates")}
                </h3>
                <div className="flex gap-1 mb-2">
                  <input
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder={tx("اسم القالب…", "Template name…")}
                    className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    disabled={activeIndicators.length === 0 || !tplName.trim()}
                    onClick={() => {
                      saveIndicatorTemplate(tplName);
                      setTplName("");
                    }}
                    className="px-2 py-1 rounded bg-accent text-white text-xs disabled:opacity-40 shrink-0"
                  >
                    {tx("حفظ", "Save")}
                  </button>
                </div>
                {indicatorTemplates.length > 0 && (
                  <div className="space-y-1">
                    {indicatorTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            applyIndicatorTemplate(tpl.items);
                            add({
                              title: tx("تم تطبيق القالب", "Template applied"),
                              description: tpl.name,
                              type: "success",
                              duration: 2000,
                            });
                          }}
                          className="text-start truncate flex-1 hover:text-accent"
                        >
                          {tpl.name} ({tpl.items.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteIndicatorTemplate(tpl.id)}
                          className="text-muted hover:text-down"
                          aria-label={tx("حذف القالب", "Delete template")}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>

          <div
            className={`${
              selectedIndicator || selectedCustomScript ? "hidden lg:flex" : "flex"
            } flex-1 min-w-0 flex-col bg-surface`}
          >
            <div className="p-3 border-b border-border bg-surface-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted">
                {indicatorSource === "built-in"
                  ? tx(`${filteredDefs.length} مؤشر`, `${filteredDefs.length} indicators`)
                  : tx(`${filteredScripts.length} سكربت`, `${filteredScripts.length} scripts`)}
              </span>
              {indicatorSource === "built-in" && (
                <button
                  onClick={() =>
                    setIndicatorView(indicatorView === "favorites" ? "all" : "favorites")
                  }
                  className={`w-7 h-7 rounded border flex items-center justify-center ${
                    indicatorView === "favorites"
                      ? "border-amber-400 text-amber-400 bg-amber-500/10"
                      : "border-border bg-surface text-muted hover:text-text"
                  }`}
                  title={tx("المفضلة", "Favorites")}
                >
                  <Star
                    className="w-4 h-4"
                    fill={indicatorView === "favorites" ? "currentColor" : "none"}
                  />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {indicatorSource === "built-in" ? (
                <>
                  {filteredDefs.map((def) => {
                    const active = isActive(def.id);
                    const copies = matchingInstances(def.id);
                    const fav = favoriteIndicatorIds.includes(def.id);
                    return (
                      <div
                        key={def.id}
                        className={`flex items-center justify-between px-3 py-2 rounded border cursor-pointer group ${
                          selectedIndicator?.id === def.id
                            ? "border-accent/40 bg-accent/10"
                            : "border-transparent hover:border-border hover:bg-surface-2"
                        }`}
                        onClick={() => {
                          setSelectedCustomScriptId(null);
                          setSelectedIndicator(def);
                          setSelectedIndicatorInstanceId(copies[copies.length - 1]?.id ?? null);
                        }}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-medium text-sm truncate ${
                                active ? "text-accent" : "text-text"
                              }`}
                            >
                              {getIndicatorName(def, locale)}
                            </span>
                            {def.native && (
                              <span className="text-xs text-muted border border-border rounded px-1">
                                {tx("مدمج", "Built-in")}
                              </span>
                            )}
                            {def.isNew && (
                              <span
                                data-testid="indicator-new-badge"
                                className="bg-accent/15 text-accent border border-accent/35 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                              >
                                {tx("جديد", "New")}
                              </span>
                            )}
                            <span className="text-xs text-muted font-mono">{def.abbr}</span>
                          </div>
                          <p className="text-xs text-muted truncate">
                            {getIndicatorDesc(def, locale)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 ms-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavoriteIndicator(def.id);
                            }}
                            className={`w-7 h-7 rounded border border-transparent flex items-center justify-center ${
                              fav
                                ? "text-amber-400"
                                : "text-muted opacity-60 hover:opacity-100"
                            }`}
                            title={tx("تفضيل", "Favorite")}
                            aria-label="Favorite indicator"
                          >
                            <Star className="w-3.5 h-3.5" fill={fav ? "currentColor" : "none"} />
                          </button>
                          {copies.length > 0 && (
                            <button
                              className="h-7 px-1.5 rounded border border-accent bg-accent/15 text-accent text-xs font-mono flex items-center gap-0.5 hover:bg-down/15 hover:text-down hover:border-down/40 transition-colors"
                              onClick={(e) => {
                                e.stopPropagation();
                                const target = copies[copies.length - 1];
                                if (target) removeIndicator(target.id);
                              }}
                              title={tx("إزالة نسخة", "Remove latest copy")}
                              aria-label="Remove indicator"
                            >
                              <span>{copies.length}</span>
                              <X className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            className="w-7 h-7 rounded border border-border bg-surface text-muted hover:bg-accent hover:text-white flex items-center justify-center transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedIndicatorInstanceId(null);
                              handleAddWithDraft(def);
                              setSelectedCustomScriptId(null);
                              setSelectedIndicator(def);
                            }}
                            title={
                              active
                                ? tx("إضافة نسخة أخرى", "Add another copy")
                                : tx("إضافة للشارت", "Add indicator")
                            }
                            aria-label="Add indicator"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredActiveCustomScripts.length > 0 && (
                    <div className="pt-2 mt-2 border-t border-border/60 space-y-1">
                      <div className="px-3 py-1 text-xs font-semibold text-muted">
                        {tx("سكربتات على الشارت", "Scripts on Chart")}
                      </div>
                      {filteredActiveCustomScripts.map((scr) => {
                        const canEditSource = !scr.isPrivateRuntime && Boolean(scr.source?.trim());
                        return (
                          <div
                            key={scr.id}
                            onClick={() => {
                              setSelectedIndicator(null);
                              setSelectedCustomScriptId(scr.id);
                            }}
                            className={`flex items-center justify-between px-3 py-2 rounded border cursor-pointer ${
                              selectedCustomScriptId === scr.id
                                ? "border-accent/40 bg-accent/10"
                                : "border-transparent hover:border-border hover:bg-surface-2"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-medium text-accent truncate">{scr.title}</span>
                              {scr.isPrivateRuntime && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {canEditSource && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    closeModal();
                                    openCustomScriptEditor(scr.id);
                                  }}
                                  className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-accent flex items-center justify-center"
                                  title={tx("تعديل الكود", "Edit source")}
                                  aria-label={tx("تعديل الكود", "Edit source")}
                                >
                                  <Code2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const newId = duplicateCustomScript(scr.id);
                                  if (newId) {
                                    setSelectedCustomScriptId(newId);
                                    add({
                                      title: tx(
                                        `تم إنشاء نسخة إضافية من "${scr.title}"`,
                                        `Added another instance of "${scr.title}"`
                                      ),
                                      type: "success",
                                    });
                                  }
                                }}
                                className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-accent flex items-center justify-center"
                                title={tx("إضافة نسخة أخرى", "Duplicate instance")}
                                aria-label={tx("إضافة نسخة أخرى", "Duplicate instance")}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleCustomScript(scr.id);
                                }}
                                className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center"
                                title={tx("إظهار/إخفاء", "Toggle visibility")}
                              >
                                {scr.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeCustomScriptFromChart(scr.id);
                                  if (selectedCustomScriptId === scr.id) setSelectedCustomScriptId(null);
                                }}
                                className="w-7 h-7 rounded border border-accent bg-accent/15 text-accent flex items-center justify-center"
                                title={tx("إزالة", "Remove")}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {filteredDefs.length === 0 && filteredActiveCustomScripts.length === 0 && (
                    <div className="py-8 text-center text-xs text-muted">
                      {tx("لا توجد نتائج", "No matching indicators")}
                    </div>
                  )}
                </>
              ) : loadingScripts ? (
                <div className="py-8 text-center text-xs text-muted">
                  {tx("جاري التحميل…", "Loading scripts…")}
                </div>
              ) : filteredScripts.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted">
                  {indicatorSource === "my-scripts" && !profile
                    ? tx("سجّل الدخول لعرض سكربتاتك المحفوظة", "Sign in to view your saved scripts")
                    : tx("لا توجد سكربتات", "No scripts found")}
                </div>
              ) : (
                filteredScripts.map((script) => {
                  const lang = script.language === "js_wasm" ? "js_wasm" : "mersadscript";
                  const inputDefs = !script.is_private_runtime
                    ? parseScriptInputDefs(lang, script.source_code)
                    : [];
                  const expandedParams = expandedScriptParamsId === script.id;
                  const drafts = scriptInputDrafts[script.id] ?? {};
                  return (
                    <div
                      key={script.id}
                      className="px-3 py-2 rounded border border-border/50 bg-surface-2/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-text truncate">
                              {script.title}
                            </span>
                            <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
                              {script.language}
                            </span>
                            {script.is_private_runtime && (
                              <Lock className="w-3 h-3 text-amber-400" />
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {inputDefs.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedScriptParamsId((prev) =>
                                  prev === script.id ? null : script.id
                                )
                              }
                              className={`p-1.5 rounded border text-xs ${
                                expandedParams
                                  ? "border-accent bg-accent/15 text-accent"
                                  : "border-border bg-surface text-muted hover:text-text"
                              }`}
                              title={tx("مدخلات السكربت", "Script Inputs")}
                              aria-label={tx("مدخلات السكربت", "Script Inputs")}
                            >
                              <Settings2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {indicatorSource === "my-scripts" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setScriptToEdit(script);
                                  setIndicatorsModalOpen(false);
                                  setScriptEditorOpen(true);
                                }}
                                className="p-1.5 rounded border border-border bg-surface text-muted hover:text-text"
                                title={tx("تعديل في المحرر", "Edit in Editor")}
                                aria-label={tx("تعديل في المحرر", "Edit in Editor")}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const supabase = getSupabaseClient();
                                  if (!supabase || !profile) return;
                                  const { error } = await supabase
                                    .from("scripts")
                                    .delete()
                                    .eq("id", script.id)
                                    .eq("owner_id", profile.id);
                                  if (error) {
                                    add({
                                      title: tx("فشل الحذف", "Delete failed"),
                                      description: error.message,
                                      type: "error",
                                    });
                                    return;
                                  }
                                  setRemoteScripts((prev) => prev.filter((s) => s.id !== script.id));
                                  add({
                                    title: tx("تم حذف السكربت", "Script deleted"),
                                    description: script.title,
                                    type: "info",
                                    duration: 2000,
                                  });
                                }}
                                className="p-1.5 rounded border border-border bg-surface text-muted hover:text-down"
                                title={tx("حذف", "Delete")}
                                aria-label={tx("حذف السكربت", "Delete script")}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            disabled={runningScriptId === script.id}
                            onClick={() => void runAndAttachScript(script)}
                            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                          >
                            <Play className="w-3 h-3" />
                            {runningScriptId === script.id ? "…" : tx("تشغيل", "Run")}
                          </button>
                        </div>
                      </div>
                      {expandedParams && inputDefs.length > 0 && (
                        <div className="pt-2 border-t border-border/50 grid grid-cols-2 gap-2">
                          {inputDefs.map((inp) => {
                            const val = drafts[inp.key] ?? inp.default;
                            if (typeof inp.default === "boolean") {
                              return (
                                <label key={inp.key} className="flex items-center gap-1.5 text-xs text-muted cursor-pointer pt-2">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(val)}
                                    onChange={(e) =>
                                      setScriptInputDrafts((prev) => ({
                                        ...prev,
                                        [script.id]: {
                                          ...(prev[script.id] ?? {}),
                                          [inp.key]: e.target.checked,
                                        },
                                      }))
                                    }
                                  />
                                  <span>{inp.label}</span>
                                </label>
                              );
                            }
                            if (typeof inp.default === "string") {
                              return (
                                <label key={inp.key} className="flex flex-col gap-0.5 text-xs text-muted">
                                  <span>{inp.label}</span>
                                  <input
                                    type="text"
                                    value={String(val)}
                                    onChange={(e) =>
                                      setScriptInputDrafts((prev) => ({
                                        ...prev,
                                        [script.id]: {
                                          ...(prev[script.id] ?? {}),
                                          [inp.key]: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
                                  />
                                </label>
                              );
                            }
                            return (
                              <label key={inp.key} className="flex flex-col gap-0.5 text-xs text-muted">
                                <span>{inp.label}</span>
                                <input
                                  type="number"
                                  value={Number(val)}
                                  min={inp.min}
                                  max={inp.max}
                                  onChange={(e) => {
                                    const num = Number(e.target.value);
                                    setScriptInputDrafts((prev) => ({
                                      ...prev,
                                      [script.id]: {
                                        ...(prev[script.id] ?? {}),
                                        [inp.key]: Number.isNaN(num) ? inp.default : num,
                                      },
                                    }));
                                  }}
                                  className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
                                />
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div
            className={`${
              selectedIndicator || selectedCustomScript
                ? "flex flex-1 lg:flex-none lg:w-72"
                : "hidden lg:flex lg:w-72"
            } ${detailDir} border-border shrink-0 flex-col bg-surface-2`}
            aria-label="Indicator details"
          >
            {selectedCustomScript && !selectedIndicator ? (
              <div className="p-3 overflow-y-auto flex-1 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-text truncate">
                      {selectedCustomScript.title}
                    </span>
                    {selectedCustomScript.isPrivateRuntime && (
                      <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!selectedCustomScript.isPrivateRuntime && Boolean(selectedCustomScript.source?.trim()) && (
                      <button
                        type="button"
                        className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-accent flex items-center justify-center"
                        onClick={() => {
                          const id = selectedCustomScript.id;
                          closeModal();
                          openCustomScriptEditor(id);
                        }}
                        title={tx("تعديل الكود", "Edit source")}
                        aria-label={tx("تعديل الكود", "Edit source")}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center"
                      onClick={() => setSelectedCustomScriptId(null)}
                      title={tx("رجوع", "Back")}
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {selectedCustomScript.scriptKind !== "tool" && (
                  <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCustomScript.overlay}
                      onChange={() => toggleCustomScriptOverlay(selectedCustomScript.id)}
                    />
                    <span>{tx("لوحة السعر", "Price panel")}</span>
                  </label>
                )}
                {Boolean(selectedCustomScript.result?.strategy) && (
                  <div className="space-y-1.5 pt-1 pb-1 border-y border-border/60">
                    <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                      <input
                        type="checkbox"
                        checked={strategyMarkersVisible}
                        onChange={(e) => setStrategyMarkersVisible(e.target.checked)}
                      />
                      <span>{tx("إظهار علامات صفقات الاستراتيجية", "Plot strategy trade markers")}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                      <input
                        type="checkbox"
                        checked={strategyEquityDocked}
                        onChange={(e) => setStrategyEquityDocked(e.target.checked)}
                      />
                      <span>{tx("إظهار منحنى رأس المال أسفل الشارت", "Dock equity curve under chart")}</span>
                    </label>
                  </div>
                )}
                <ScriptInputsForm
                  defs={selectedCustomScript.inputDefs ?? []}
                  values={selectedCustomScript.inputs ?? {}}
                  onChange={(patch) => updateCustomScriptInputs(selectedCustomScript.id, patch)}
                  onPickPoints={() => {
                    setActiveScriptToolId(selectedCustomScript.id);
                    closeModal();
                  }}
                  onPickSinglePoint={(pointKey) => {
                    setActiveScriptToolId(selectedCustomScript.id, pointKey);
                    closeModal();
                  }}
                />
                {(selectedCustomScript.inputDefs ?? []).length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateCustomScriptInputs(
                        selectedCustomScript.id,
                        resolveScriptInputValues(selectedCustomScript.inputDefs ?? [], {})
                      )
                    }
                    className="w-full py-1.5 rounded border border-border bg-surface text-xs text-muted hover:text-text flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{tx("استعادة الافتراضي", "Reset defaults")}</span>
                  </button>
                )}
                {((selectedCustomScript.isPrivateRuntime && selectedCustomScript.scriptId) ||
                  (selectedCustomScript.source && selectedCustomScript.language)) && (
                  <button
                    type="button"
                    disabled={rerunningCustomId === selectedCustomScript.id}
                    onClick={async () => {
                      setRerunningCustomId(selectedCustomScript.id);
                      try {
                        const candles = await fetchUnifiedKlineChartPoints(symbol, timeframe, 500);
                        if (selectedCustomScript.isPrivateRuntime && selectedCustomScript.scriptId) {
                          const result = await executePrivateScriptRequest({
                            scriptId: selectedCustomScript.scriptId,
                            candles,
                            inputs: selectedCustomScript.inputs ?? {},
                            sourceForOther: selectedCustomScript.source || undefined,
                            otherNeeds: selectedCustomScript.otherNeeds,
                          });
                          if (Array.isArray(result.otherNeeds) && result.otherNeeds.length > 0) {
                            updateCustomScriptSource(selectedCustomScript.id, { otherNeeds: result.otherNeeds });
                          }
                          updateCustomScriptResult(
                            selectedCustomScript.id,
                            result,
                            candles.map((c) => c.time),
                            {
                              symbol,
                              timeframe,
                              error: null,
                              logs: result.logs ?? [],
                            }
                          );
                          add({ title: tx("تم التحديث", "Script Updated"), type: "success", duration: 2000 });
                        } else if (selectedCustomScript.source && selectedCustomScript.language) {
                          const otherCandles = await loadOtherCandlesForScript(
                            selectedCustomScript.source,
                            timeframe,
                            candles.length,
                            undefined,
                            selectedCustomScript.inputs
                          );
                          const res = await scriptEngine.run(
                            selectedCustomScript.language,
                            selectedCustomScript.source,
                            {
                              candles,
                              inputs: selectedCustomScript.inputs ?? {},
                              symbol,
                              otherCandles,
                              theme: theme === "light" ? "light" : "dark",
                            }
                          );
                          if (res.ok && res.result) {
                            updateCustomScriptResult(
                              selectedCustomScript.id,
                              res.result,
                              candles.map((c) => c.time),
                              {
                                symbol,
                                timeframe,
                                evalTimeMs: res.evalTimeMs,
                                error: null,
                                logs: res.result.logs ?? [],
                              }
                            );
                            add({ title: tx("تم التحديث", "Script Updated"), type: "success", duration: 2000 });
                          } else if (res.error) {
                            add({
                              title: tx("فشل التحديث", "Script Update Failed"),
                              description: res.error,
                              type: "error",
                            });
                          }
                        }
                      } catch (err: any) {
                        add({
                          title: tx("فشل التحديث", "Script Update Failed"),
                          description: err?.message || tx("فشل التنفيذ", "Execution failed"),
                          type: "error",
                        });
                      } finally {
                        setRerunningCustomId(null);
                      }
                    }}
                    className="w-full py-2 rounded bg-accent text-white text-xs font-medium disabled:opacity-50"
                  >
                    {rerunningCustomId === selectedCustomScript.id
                      ? tx("جاري التشغيل…", "Running…")
                      : tx("إعادة التشغيل والتطبيق", "Re-run & Apply")}
                  </button>
                )}
              </div>
            ) : selectedIndicator ? (
              <>
                <div className="p-3 border-b border-border bg-surface">
                  <div className="flex items-center justify-between mb-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-text">
                        {getIndicatorName(selectedIndicator, locale)}
                      </span>
                      <span className="ms-1 text-xs text-muted">{selectedIndicator.abbr}</span>
                    </div>
                    <button
                      className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center"
                      onClick={() => setSelectedIndicator(null)}
                      title={tx("رجوع", "Back")}
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-xs text-muted mb-2">
                    {getIndicatorDesc(selectedIndicator, locale)}
                  </p>
                  {selectedIndicator.formula && (
                    <div className="px-2 py-1 rounded bg-surface-2 border border-border font-mono text-xs text-accent">
                      {selectedIndicator.formula}
                    </div>
                  )}
                  {matchingInstances(selectedIndicator.id).length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {matchingInstances(selectedIndicator.id).map((copy, idx) => {
                        const firstNum = selectedIndicator.params.find((p) => p.type === "number");
                        const pVal = firstNum ? copy.params[firstNum.key] ?? firstNum.default : "";
                        const currentSelected = activeInstance(selectedIndicator.id)?.id === copy.id;
                        return (
                          <button
                            key={copy.id}
                            type="button"
                            onClick={() => setSelectedIndicatorInstanceId(copy.id)}
                            className={`px-2 py-0.5 rounded border text-xs font-mono transition-colors ${
                              currentSelected
                                ? "border-accent bg-accent text-white"
                                : "border-border bg-surface-2 text-muted hover:text-text"
                            }`}
                          >
                            #{idx + 1}
                            {pVal !== "" ? ` (${pVal})` : ""}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="p-3 overflow-y-auto flex-1">
                  <h4 className="text-xs font-semibold text-muted mb-3">
                    {tx("المعلمات", "Parameters")}
                  </h4>
                  <div className="space-y-3">
                    {selectedIndicator.params.map((p) => {
                      const inst = activeInstance(selectedIndicator.id);
                      const draft = getDraft(selectedIndicator);
                      const val = inst ? inst.params[p.key] : (draft.params[p.key] ?? p.default);
                      const setParam = (nextVal: number | string | boolean) => {
                        if (inst) {
                          updateIndicatorParams(inst.id, { [p.key]: nextVal });
                          if (p.key === "color") {
                            setIndicatorColor(inst.id, String(nextVal));
                          }
                        } else {
                          setDraftById((prev) => ({
                            ...prev,
                            [selectedIndicator.id]: {
                              ...getDraft(selectedIndicator),
                              params: {
                                ...getDraft(selectedIndicator).params,
                                [p.key]: nextVal,
                              },
                            },
                          }));
                        }
                      };
                      return (
                        <div key={`${selectedIndicator.id}-${p.key}`}>
                          <label className="flex items-center justify-between text-xs text-text mb-1">
                            <span>{getParamLabel(p, locale)}</span>
                            <span className="text-muted">{typeof val === "number" ? val : ""}</span>
                          </label>
                          {p.type === "number" ? (
                            <input
                              type="number"
                              className="w-full py-1.5 px-2 rounded border border-border bg-surface text-sm text-text outline-none focus:border-accent"
                              min={p.min}
                              max={p.max}
                              step={p.step}
                              value={typeof val === "number" ? val : Number(p.default)}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (!isNaN(n)) setParam(n);
                              }}
                            />
                          ) : p.type === "select" ? (
                            <select
                              className="w-full py-1.5 px-2 rounded border border-border bg-surface text-sm text-text outline-none focus:border-accent"
                              value={String(val)}
                              onChange={(e) => setParam(e.target.value)}
                            >
                              {p.options!.map((o) => (
                                <option key={String(o.value)} value={String(o.value)}>
                                  {getOptionLabel(o, locale)}
                                </option>
                              ))}
                            </select>
                          ) : p.type === "color" ? (
                            <input
                              type="color"
                              className="w-10 h-8 rounded border border-border bg-surface cursor-pointer"
                              value={String(val)}
                              onChange={(e) => setParam(e.target.value)}
                            />
                          ) : p.type === "boolean" ? (
                            <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
                              <input
                                type="checkbox"
                                className="rounded border-border text-accent"
                                checked={Boolean(val)}
                                onChange={(e) => setParam(e.target.checked)}
                              />
                              <span>{getParamLabel(p, locale)}</span>
                            </label>
                          ) : null}
                        </div>
                      );
                    })}
                    {!selectedIndicator.params.some((p) => p.type === "color") &&
                      activeInstance(selectedIndicator.id) && (
                        <div>
                          <label className="block text-xs text-text mb-1">
                            {tx("لون المؤشر", "Indicator color")}
                          </label>
                          <input
                            type="color"
                            className="w-10 h-8 rounded border border-border bg-surface cursor-pointer"
                            value={activeInstance(selectedIndicator.id)?.color || "#7c3aed"}
                            onChange={(e) => {
                              const inst = activeInstance(selectedIndicator.id);
                              if (inst) setIndicatorColor(inst.id, e.target.value);
                            }}
                          />
                        </div>
                      )}
                    {(() => {
                      const inst = activeInstance(selectedIndicator.id);
                      const panelVal = inst ? inst.panel : getDraft(selectedIndicator).panel;
                      return (
                        <div className="mt-4 pt-3 border-t border-border">
                          <label className="flex items-center gap-2 text-xs text-text cursor-pointer mb-2">
                            <input
                              type="checkbox"
                              className="rounded border-border text-accent"
                              checked={panelVal === "price"}
                              onChange={() => {
                                if (inst) {
                                  setIndicatorPanel(
                                    inst.id,
                                    inst.panel === "price" ? "separate" : "price"
                                  );
                                } else {
                                  const d = getDraft(selectedIndicator);
                                  setDraftById((prev) => ({
                                    ...prev,
                                    [selectedIndicator.id]: {
                                      ...d,
                                      panel: d.panel === "price" ? "separate" : "price",
                                    },
                                  }));
                                }
                              }}
                            />
                            <span>{tx("لوحة السعر", "Price panel")}</span>
                          </label>
                        </div>
                      );
                    })()}
                    <div className="flex flex-col gap-2 mt-4">
                      <button
                        type="button"
                        disabled={liveBtRunning}
                        onClick={() => void runLiveIndicatorBacktest(selectedIndicator)}
                        className="w-full py-1.5 rounded border border-border bg-surface-2 text-text text-xs font-medium hover:border-accent transition-colors"
                      >
                        {liveBtRunning
                          ? tx("جارٍ الاختبار الخلفي…", "Backtesting…")
                          : tx("اختبار خلفي فوري على الشارت", "Quick Live Backtest (500 bars)")}
                      </button>
                      {liveBtResult && liveBtResult.indId === selectedIndicator.id && (
                        <div className="p-2 rounded border border-accent/40 bg-surface-2 text-xs font-mono grid grid-cols-2 gap-1">
                          <span>{tx("الصفقات:", "Trades:")} {liveBtResult.trades}</span>
                          <span>{tx("النجاح:", "Win:")} {liveBtResult.winRate.toFixed(0)}%</span>
                          <span className={liveBtResult.netPct >= 0 ? "text-up" : "text-down"}>
                            {liveBtResult.netPct >= 0 ? "+" : ""}{liveBtResult.netPct.toFixed(2)}%
                          </span>
                          <span className="text-down">DD {liveBtResult.maxDd.toFixed(1)}%</span>
                        </div>
                      )}
                      <button
                        type="button"
                        className="w-full py-2 rounded border border-accent/60 bg-accent/15 text-accent text-xs font-medium hover:bg-accent hover:text-white transition-colors"
                        onClick={() => {
                          setSelectedIndicatorInstanceId(null);
                          handleAddWithDraft(selectedIndicator);
                        }}
                      >
                        {isActive(selectedIndicator.id)
                          ? tx("+ إضافة نسخة جديدة على الشارت", "+ Add Copy to Chart")
                          : tx("+ إضافة إلى الشارت", "+ Add to Chart")}
                      </button>
                      <button
                        type="button"
                        className="w-full py-2 rounded bg-accent text-white text-sm font-medium hover:bg-accent-hover transition-colors"
                        onClick={() => {
                          if (!isActive(selectedIndicator.id)) {
                            handleAddWithDraft(selectedIndicator);
                          }
                          setIndicatorsModalOpen(false);
                        }}
                      >
                        {isActive(selectedIndicator.id)
                          ? tx("تطبيق وإغلاق", "Apply & Done")
                          : tx("إضافة وإغلاق", "Add & Close")}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-muted text-sm p-4 text-center">
                <div className="w-10 h-10 rounded bg-border/60 flex items-center justify-center mb-2">
                  <List className="w-5 h-5" />
                </div>
                <span>{tx("اختر مؤشراً لعرض إعداداته", "Select an indicator to configure")}</span>
              </div>
            )}
          </div>
        </div>
    </>
  );

  if (isMobileViewport) {
    return (
      <MobileBottomSheet
        open={indicatorsModalOpen}
        onClose={closeModal}
        title={tx("المؤشرات والسكربتات", "Indicators & Scripts")}
        fullHeight
        testId="mobile-indicators-sheet"
        ariaLabel="Indicators Modal"
        dir={dir}
        headerRight={
          activeCount > 0 ? (
            <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-mono">
              {activeCount}
            </span>
          ) : undefined
        }
      >
        <div className="flex flex-col h-full">{modalBody}</div>
      </MobileBottomSheet>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Indicators Modal"
    >
      <div
        className="absolute inset-0 glass-backdrop"
        onClick={closeModal}
      />

      <div className="relative z-10 flex flex-col h-[90vh] w-full max-w-5xl mx-auto my-auto glass-floating rounded-2xl overflow-hidden text-text">
        {modalBody}
      </div>
    </div>
  );
};
