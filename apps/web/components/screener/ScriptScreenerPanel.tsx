"use client";

import * as React from "react";
import { Play, Square, AlertCircle, Code2, Check, Plus, TrendingUp, TrendingDown, Minus, Sparkles } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { fetchUnifiedKlines } from "@/lib/market-data";
import type { ScreenerTimeframe } from "@/lib/screener-ta";
import {
  isExcludedStablecoinPair,
  isQuantFilterValue,
  matchesQuantFilter,
  type ScreenerCoinIntelligence,
} from "@/lib/screener-intelligence";
import { QuantScoreCell, RegimePill } from "@/components/screener/QuantScoreCell";
import {
  SCRIPT_SCREENER_PRESETS,
  compileMersadScriptForScreener,
  evaluateScriptMatch,
  type ScriptScanMatch,
  type ScriptScreenerMatchMode,
} from "@/lib/scripting/screener-runner";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { formatAssetPrice, formatSignedPercent, getAssetDisplayName } from "@mersadx/shared";

interface CandidateRow {
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
  quoteVolume: number;
}

interface DynamicQuantPill {
  value: string;
  labelAr: string;
  labelEn: string;
}

interface ScriptScreenerPanelProps {
  candidates: CandidateRow[];
  timeframe: ScreenerTimeframe;
  onTimeframeChange: (tf: ScreenerTimeframe) => void;
  onOpenSymbol: (symbol: string) => void;
  intelBySymbol?: Map<string, ScreenerCoinIntelligence>;
  activeFilter?: string;
  onFilterChange?: (filter: string) => void;
  availableFilters?: DynamicQuantPill[];
  onInspectDrivers?: (
    e: React.MouseEvent<HTMLButtonElement>,
    intel: ScreenerCoinIntelligence
  ) => void;
  onAnalyzeWithAI?: (symbol: string, coin: ScreenerCoinIntelligence | null) => void;
}

const MATCH_MODES: Array<{ value: ScriptScreenerMatchMode; ar: string; en: string }> = [
  { value: "any_alert", ar: "أي تنبيه (alert)", en: "Any alert" },
  { value: "any_marker", ar: "أي إشارة (mark)", en: "Any marker" },
  { value: "bull_marker", ar: "إشارة صعود (below)", en: "Bullish marker" },
  { value: "bear_marker", ar: "إشارة هبوط (above)", en: "Bearish marker" },
  { value: "series_gt", ar: "أول سلسلة > قيمة", en: "Primary series > value" },
  { value: "series_lt", ar: "أول سلسلة < قيمة", en: "Primary series < value" },
];

export function ScriptScreenerPanel({
  candidates,
  timeframe,
  onTimeframeChange,
  onOpenSymbol,
  intelBySymbol,
  activeFilter = "all",
  onFilterChange,
  availableFilters = [],
  onInspectDrivers,
  onAnalyzeWithAI,
}: ScriptScreenerPanelProps) {
  const { locale, tx } = useLocale();
  const { customScripts, watchlist, addToWatchlist, removeFromWatchlist } = useChartStore();

  const mersadCustomScripts = React.useMemo(
    () => customScripts.filter((s) => (s.language ?? "mersadscript") === "mersadscript" && s.source?.trim()),
    [customScripts]
  );

  const [selectedPresetId, setSelectedPresetId] = React.useState(SCRIPT_SCREENER_PRESETS[0].id);
  const [source, setSource] = React.useState(SCRIPT_SCREENER_PRESETS[0].source);
  const [matchMode, setMatchMode] = React.useState<ScriptScreenerMatchMode>(SCRIPT_SCREENER_PRESETS[0].matchMode);
  const [lookbackBars, setLookbackBars] = React.useState(SCRIPT_SCREENER_PRESETS[0].lookbackBars);
  const [threshold, setThreshold] = React.useState<number>(30);
  const [maxSymbols, setMaxSymbols] = React.useState<number>(20);
  const [showCode, setShowCode] = React.useState(true);
  const [onlyMatched, setOnlyMatched] = React.useState(true);

  const [scanning, setScanning] = React.useState(false);
  const [progress, setProgress] = React.useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [compileError, setCompileError] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<ScriptScanMatch[]>([]);
  const cancelRef = React.useRef(false);

  const watchlistSymbols = React.useMemo(() => new Set(watchlist.map((w) => w.symbol)), [watchlist]);
  const candidateMap = React.useMemo(() => {
    const map: Record<string, CandidateRow> = {};
    for (const c of candidates) map[c.symbol] = c;
    return map;
  }, [candidates]);

  const applyPreset = (id: string) => {
    const preset = SCRIPT_SCREENER_PRESETS.find((p) => p.id === id);
    if (preset) {
      setSelectedPresetId(preset.id);
      setSource(preset.source);
      setMatchMode(preset.matchMode);
      setLookbackBars(preset.lookbackBars);
      if (preset.threshold !== undefined) setThreshold(preset.threshold);
      setCompileError(null);
      return;
    }
    const custom = mersadCustomScripts.find((s) => s.id === id);
    if (custom?.source) {
      setSelectedPresetId(custom.id);
      setSource(custom.source);
      setMatchMode("any_alert");
      setCompileError(null);
    }
  };

  const handleStop = () => {
    cancelRef.current = true;
  };

  const handleScan = async () => {
    const compiled = compileMersadScriptForScreener(source);
    if (!compiled.ok) {
      setCompileError(compiled.error);
      return;
    }
    setCompileError(null);

    const pool = candidates.filter((c) => !isExcludedStablecoinPair(c.symbol)).slice(0, maxSymbols);
    if (pool.length === 0) return;

    cancelRef.current = false;
    setScanning(true);
    setProgress({ done: 0, total: pool.length });
    setResults([]);

    const collected: ScriptScanMatch[] = [];
    const batchSize = 4;

    for (let i = 0; i < pool.length; i += batchSize) {
      if (cancelRef.current) break;
      const batch = pool.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (row) => {
          try {
            const { klines } = await fetchUnifiedKlines(row.symbol, timeframe, 120);
            const candles = (klines ?? []).map((b) => ({
              time: b.openTime,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume ?? 0,
            }));
            return evaluateScriptMatch(compiled.def, candles, {
              symbol: row.symbol,
              matchMode,
              lookbackBars,
              threshold,
            });
          } catch (err) {
            return {
              symbol: row.symbol,
              matched: false,
              reason: "",
              direction: "neutral" as const,
              barsAgo: null,
              lastClose: row.lastPrice,
              primarySeriesName: null,
              primarySeriesValue: null,
              seriesValues: [],
              error: err instanceof Error ? err.message : String(err),
            };
          }
        })
      );
      collected.push(...batchResults);
      if (!cancelRef.current) {
        setResults([...collected]);
        setProgress({ done: Math.min(pool.length, i + batch.length), total: pool.length });
      }
    }

    setScanning(false);
  };

  React.useEffect(() => {
    return () => {
      cancelRef.current = true;
    };
  }, []);

  const effectiveQuantFilter = isQuantFilterValue(activeFilter) ? activeFilter : "all";

  const displayedResults = React.useMemo(() => {
    const base = onlyMatched ? results.filter((r) => r.matched) : results;
    const hybrid =
      effectiveQuantFilter === "all"
        ? base
        : base.filter((r) => {
            const intel = intelBySymbol?.get(r.symbol.toUpperCase()) ?? null;
            return matchesQuantFilter(intel, effectiveQuantFilter);
          });
    return [...hybrid].sort((a, b) => {
      if (a.matched !== b.matched) return a.matched ? -1 : 1;
      const ba = a.barsAgo ?? 999;
      const bb = b.barsAgo ?? 999;
      return ba - bb;
    });
  }, [results, onlyMatched, effectiveQuantFilter, intelBySymbol]);

  const matchedCount = React.useMemo(() => results.filter((r) => r.matched).length, [results]);
  const hybridMatchedCount = React.useMemo(() => {
    const matched = results.filter((r) => r.matched);
    if (effectiveQuantFilter === "all") return matched.length;
    return matched.filter((r) =>
      matchesQuantFilter(intelBySymbol?.get(r.symbol.toUpperCase()) ?? null, effectiveQuantFilter)
    ).length;
  }, [results, effectiveQuantFilter, intelBySymbol]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-3 border-b border-border bg-surface-2/60 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
            <Code2 className="w-4 h-4" />
            <span>{tx("فاحص MersadScript", "MersadScript Screener")}</span>
          </div>

          <select
            value={selectedPresetId}
            onChange={(e) => applyPreset(e.target.value)}
            aria-label={tx("اختيار سكربت أو قالب", "Select script or preset")}
            className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
          >
            <optgroup label={tx("قوالب سريعة", "Quick Presets")}>
              {SCRIPT_SCREENER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === "ar" ? p.labelAr : p.labelEn}
                </option>
              ))}
            </optgroup>
            {mersadCustomScripts.length > 0 && (
              <optgroup label={tx("سكربتات الشارت النشطة", "Active Chart Scripts")}>
                {mersadCustomScripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            value={matchMode}
            onChange={(e) => setMatchMode(e.target.value as ScriptScreenerMatchMode)}
            aria-label={tx("شرط المطابقة", "Match condition")}
            className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
          >
            {MATCH_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {tx(m.ar, m.en)}
              </option>
            ))}
          </select>

          {(matchMode === "series_gt" || matchMode === "series_lt") ? (
            <input
              type="number"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              aria-label={tx("القيمة", "Threshold")}
              className="w-20 rounded border border-border bg-surface px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
            />
          ) : (
            <select
              value={lookbackBars}
              onChange={(e) => setLookbackBars(Number(e.target.value))}
              aria-label={tx("آخر عدد شموع", "Lookback bars")}
              className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
            >
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {tx(`آخر ${n} شمعة`, `Last ${n} bar${n > 1 ? "s" : ""}`)}
                </option>
              ))}
            </select>
          )}

          <select
            value={timeframe}
            onChange={(e) => onTimeframeChange(e.target.value as ScreenerTimeframe)}
            aria-label={tx("الإطار الزمني", "Timeframe")}
            className="rounded border border-border bg-surface px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
          >
            {(["15m", "1h", "4h", "1d"] as ScreenerTimeframe[]).map((tf) => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>

          <select
            value={maxSymbols}
            onChange={(e) => setMaxSymbols(Number(e.target.value))}
            aria-label={tx("عدد الأسواق", "Markets to scan")}
            className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
          >
            {[10, 20, 30].map((n) => (
              <option key={n} value={n}>
                {tx(`أفضل ${n}`, `Top ${n}`)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowCode((p) => !p)}
            className="px-2.5 py-1 rounded border border-border bg-surface text-xs text-muted hover:text-text"
          >
            {showCode ? tx("إخفاء الكود", "Hide Code") : tx("تعديل الكود", "Edit Code")}
          </button>

          <div className="ms-auto flex items-center gap-2">
            {scanning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-down text-white text-xs font-semibold hover:opacity-90"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>{tx(`إيقاف (${progress.done}/${progress.total})`, `Stop (${progress.done}/${progress.total})`)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleScan()}
                disabled={candidates.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-50"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{tx("مسح بالسكربت", "Scan with Script")}</span>
              </button>
            )}
          </div>
        </div>

        {showCode && (
          <textarea
            dir="ltr"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            rows={6}
            spellCheck={false}
            aria-label={tx("كود MersadScript للفحص", "MersadScript screener source")}
            className="w-full rounded-lg glass-input p-2.5 font-mono text-[11px] text-text/95 outline-none leading-relaxed resize-y"
          />
        )}

        {compileError && (
          <div className="flex items-start gap-2 rounded-lg border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-mono break-all">{compileError}</span>
          </div>
        )}

        {availableFilters.length > 0 && onFilterChange && (
          <div
            data-testid="script-quant-filter-pills"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          >
            <span className="text-[11px] font-medium text-muted whitespace-nowrap shrink-0">
              {tx("تقاطع كمي:", "Quant Intersect:")}
            </span>
            <button
              type="button"
              data-testid="script-filter-pill-all"
              onClick={() => onFilterChange("all")}
              className={`whitespace-nowrap px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition-colors ${
                effectiveQuantFilter === "all"
                  ? "bg-accent/15 text-accent border-accent font-semibold"
                  : "bg-surface text-muted border-border hover:text-text"
              }`}
            >
              {tx("الكل", "All")}
            </button>
            {availableFilters.map((pill) => {
              const active = effectiveQuantFilter === pill.value;
              return (
                <button
                  key={pill.value}
                  type="button"
                  data-testid={`script-filter-pill-${pill.value}`}
                  aria-pressed={active}
                  onClick={() => onFilterChange(active ? "all" : pill.value)}
                  className={`whitespace-nowrap px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-accent/15 text-accent border-accent font-semibold"
                      : "bg-surface text-muted border-border hover:text-text"
                  }`}
                >
                  {locale === "ar" ? pill.labelAr : pill.labelEn}
                </button>
              );
            })}
          </div>
        )}

        {results.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-muted">
              <span>
                {tx(
                  `تم فحص ${results.length} سوق · ${matchedCount} مطابقة`,
                  `Scanned ${results.length} markets · ${matchedCount} matched`
                )}
              </span>
              {effectiveQuantFilter !== "all" && (
                <span
                  data-testid="script-hybrid-count"
                  className="px-1.5 py-0.5 rounded border border-accent/40 bg-accent/10 text-accent font-mono text-[10px] font-semibold"
                >
                  {tx(
                    `تقاطع كمي: ${hybridMatchedCount}/${matchedCount}`,
                    `Hybrid: ${hybridMatchedCount}/${matchedCount}`
                  )}
                </span>
              )}
            </div>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-muted hover:text-text">
              <input
                type="checkbox"
                checked={onlyMatched}
                onChange={(e) => setOnlyMatched(e.target.checked)}
                className="accent-accent"
              />
              <span>{tx("عرض المطابقة فقط", "Show matched only")}</span>
            </label>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-16 md:ltr:pr-16 md:rtl:pl-16">
        {results.length === 0 && !scanning ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-muted">
            <Code2 className="w-10 h-10 mb-3 opacity-40" />
            <div className="text-sm font-medium text-text mb-1">
              {tx("جاهز لمسح السوق بـ MersadScript", "Ready to scan with MersadScript")}
            </div>
            <p className="text-xs max-w-md leading-relaxed">
              {tx(
                "اختر قالباً جاهزاً أو أحد سكربتات الشارت أو اكتب منطقك الخاص، ثم اضغط «مسح بالسكربت» للبحث عن الأسواق المطابقة مجاناً بالكامل.",
                "Pick a preset, an active chart script, or write custom MersadScript conditions, then click Scan with Script to filter matching markets — 100% client-side and $0/mo."
              )}
            </p>
          </div>
        ) : displayedResults.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            {scanning
              ? tx("جاري فحص الأسواق…", "Scanning markets…")
              : tx("لم تطابق أي أسواق هذا الشرط حالياً. جرّب زيادة عدد الشموع أو تغيير الإطار.", "No markets matched this condition. Try increasing lookback bars or switching timeframe.")}
          </div>
        ) : (
          <table
            data-testid="script-screener-table"
            className="w-full text-start border-collapse text-xs"
          >
            <thead className="border-b border-border/60 text-muted bg-surface-2 sticky top-0 z-10">
              <tr>
                <th className="p-2 text-start font-normal whitespace-nowrap">{tx("الرمز", "Symbol")}</th>
                <th className="p-2 text-end font-normal whitespace-nowrap">{tx("السعر", "Price")}</th>
                <th className="p-2 text-end font-normal whitespace-nowrap">{tx("التغيير 24س", "24h %")}</th>
                <th className="p-2 text-start font-normal whitespace-nowrap">{tx("الإشارة / السبب", "Signal / Reason")}</th>
                <th className="p-2 text-center font-normal whitespace-nowrap">{tx("تقييم EV والاحتمال", "Quant EV & Prob")}</th>
                <th className="p-2 text-center font-normal whitespace-nowrap">{tx("نظام السوق", "Regime")}</th>
                <th className="p-2 text-end font-normal whitespace-nowrap">{tx("آخر قيمة", "Latest Series")}</th>
                <th className="p-2 text-center font-normal whitespace-nowrap">{tx("العمر", "Age")}</th>
                <th className="p-2 text-end font-normal whitespace-nowrap">{tx("إجراء", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {displayedResults.map((row) => {
                const info = candidateMap[row.symbol];
                const intel = intelBySymbol?.get(row.symbol.toUpperCase()) ?? null;
                const inWatchlist = watchlistSymbols.has(row.symbol);
                const price = info?.lastPrice ?? row.lastClose ?? 0;
                const chg = info?.priceChangePercent ?? 0;
                return (
                  <tr
                    key={row.symbol}
                    data-testid={`script-result-row-${row.symbol}`}
                    onClick={() => onOpenSymbol(row.symbol)}
                    className="hover:bg-surface-2/70 cursor-pointer transition-colors"
                  >
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        <AssetIcon symbol={row.symbol} size={22} />
                        <div>
                          <div className="font-semibold text-text font-mono">{row.symbol}</div>
                          <div className="text-[11px] text-muted truncate max-w-[120px]">
                            {getAssetDisplayName(row.symbol, locale)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td dir="ltr" className="p-2 text-end font-mono text-text">
                      {price > 0 ? formatAssetPrice(price, row.symbol) : "—"}
                    </td>
                    <td className={`p-2 text-end font-mono ${chg >= 0 ? "text-up" : "text-down"}`}>
                      {formatSignedPercent(chg)}
                    </td>
                    <td className="p-2">
                      {row.error ? (
                        <span className="text-down font-mono text-[11px]">{row.error}</span>
                      ) : row.matched ? (
                        <span className="inline-flex items-center gap-1.5">
                          {row.direction === "bull" ? (
                            <TrendingUp className="w-3.5 h-3.5 text-up shrink-0" />
                          ) : row.direction === "bear" ? (
                            <TrendingDown className="w-3.5 h-3.5 text-down shrink-0" />
                          ) : (
                            <Minus className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                          <span className="text-text">{row.reason}</span>
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td
                      className="p-2 text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <QuantScoreCell
                        intel={intel}
                        onInspectDrivers={onInspectDrivers}
                      />
                    </td>
                    <td className="p-2 text-center whitespace-nowrap">
                      <RegimePill intel={intel} />
                    </td>
                    <td className="p-2 text-end font-mono text-muted">
                      {row.primarySeriesName && row.primarySeriesValue !== null
                        ? `${row.primarySeriesName}: ${row.primarySeriesValue.toFixed(2)}`
                        : "—"}
                    </td>
                    <td className="p-2 text-center font-mono text-muted">
                      {row.barsAgo !== null ? `${row.barsAgo}b` : "—"}
                    </td>
                    <td className="p-2 text-end" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        {onAnalyzeWithAI && (
                          <button
                            type="button"
                            data-testid={`script-ai-btn-${row.symbol}`}
                            onClick={() => onAnalyzeWithAI(row.symbol, intel)}
                            title={tx("تحليل بمرصاد AI", "Analyze with AI")}
                            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded bg-accent hover:bg-accent-hover text-white text-[10px] font-semibold transition-colors"
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>AI</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`script-watchlist-btn-${row.symbol}`}
                          onClick={() => {
                            if (inWatchlist) {
                              removeFromWatchlist(row.symbol);
                            } else {
                              addToWatchlist(row.symbol);
                            }
                          }}
                          title={
                            inWatchlist
                              ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                              : tx("أضف للمفضلة", "Add to Watchlist")
                          }
                          aria-label={
                            inWatchlist
                              ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                              : tx("إضافة إلى قائمة المراقبة", "Add to Watchlist")
                          }
                          className={`p-1 rounded border transition-colors ${
                            inWatchlist
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/40"
                              : "border-border bg-surface text-muted hover:text-text"
                          }`}
                        >
                          {inWatchlist ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenSymbol(row.symbol)}
                          className="px-2 py-1 rounded border border-border bg-surface text-xs text-accent hover:border-accent"
                        >
                          {tx("الشارت", "Chart")}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
