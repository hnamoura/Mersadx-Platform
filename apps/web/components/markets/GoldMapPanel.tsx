"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { fetchUnifiedKlines } from "@/lib/market-data";
import {
  CORRELATION_WINDOWS,
  GOLD_MAP_ASSETS,
  computeGoldCorrelationMatrix,
  formatSignedCorr,
  type CorrelationWindow,
  type DailyClosePoint,
} from "@/lib/gold-correlations";

export interface GoldMapPanelProps {
  onOpenChart?: (symbol: string) => void;
}

interface GoldMapFetchPayload {
  seriesBySymbol: Record<string, DailyClosePoint[]>;
  sourceBySymbol: Record<string, string>;
  failedSymbols: string[];
}

function getRegimeToneClasses(
  tone: "strong-inverse" | "moderate-inverse" | "neutral" | "positive" | "insufficient"
): string {
  switch (tone) {
    case "strong-inverse":
      return "border-down/40 bg-down/15 text-down";
    case "moderate-inverse":
      return "border-amber-400/40 bg-amber-500/15 text-amber-500 dark:text-amber-300";
    case "positive":
      return "border-up/40 bg-up/15 text-up";
    case "neutral":
      return "border-border bg-surface-2 text-text";
    case "insufficient":
    default:
      return "border-border bg-surface-2 text-muted";
  }
}

export function GoldMapPanel({ onOpenChart }: GoldMapPanelProps) {
  const { locale, tx } = useLocale();
  const [windowBars, setWindowBars] = React.useState<CorrelationWindow>(30);

  const candlesQuery = useQuery<GoldMapFetchPayload>({
    queryKey: ["gold-map-candles"],
    staleTime: 300_000,
    retry: 1,
    queryFn: async () => {
      const results = await Promise.allSettled(
        GOLD_MAP_ASSETS.map((asset) => fetchUnifiedKlines(asset.symbol, "1d", 140))
      );
      const seriesBySymbol: Record<string, DailyClosePoint[]> = {};
      const sourceBySymbol: Record<string, string> = {};
      const failedSymbols: string[] = [];

      results.forEach((res, idx) => {
        const sym = GOLD_MAP_ASSETS[idx].symbol;
        if (res.status === "fulfilled" && Array.isArray(res.value?.klines) && res.value.klines.length > 0) {
          seriesBySymbol[sym] = res.value.klines.map((k) => ({
            timestamp: k.openTime,
            close: k.close,
          }));
          if (res.value.source) {
            sourceBySymbol[sym] = res.value.source;
          }
        } else {
          seriesBySymbol[sym] = [];
          failedSymbols.push(sym);
        }
      });

      return { seriesBySymbol, sourceBySymbol, failedSymbols };
    },
  });

  const matrixResult = React.useMemo(() => {
    const series = candlesQuery.data?.seriesBySymbol ?? {};
    return computeGoldCorrelationMatrix(series, windowBars);
  }, [candlesQuery.data, windowBars]);

  const assetBySymbol = React.useMemo(() => {
    const map = new Map(GOLD_MAP_ASSETS.map((a) => [a.symbol, a]));
    return map;
  }, []);

  const driverCards = React.useMemo(() => {
    const r = matrixResult.regime;
    return [
      { symbol: "DX-Y.NYB", ticker: "DXY", labelEn: "US Dollar Index", labelAr: "مؤشر الدولار", value: r.dxyCorr },
      { symbol: "^TNX", ticker: "US10Y", labelEn: "US 10Y Yield", labelAr: "عائد 10 سنوات", value: r.us10yCorr },
      { symbol: "BTCUSDT", ticker: "BTC", labelEn: "Bitcoin", labelAr: "بيتكوين", value: r.btcCorr },
      { symbol: "^GSPC", ticker: "SPX", labelEn: "S&P 500", labelAr: "إس آند بي 500", value: r.spxCorr },
      { symbol: "EURUSD=X", ticker: "EURUSD", labelEn: "EUR / USD", labelAr: "يورو / دولار", value: r.eurusdCorr },
      { symbol: "SI=F", ticker: "XAGUSD", labelEn: "Silver", labelAr: "الفضة", value: r.silverCorr },
    ];
  }, [matrixResult.regime]);

  const goldIdx = matrixResult.symbols.indexOf("GC=F");
  const failedSymbols = candlesQuery.data?.failedSymbols ?? [];
  const hasAnyData =
    candlesQuery.data != null &&
    Object.values(candlesQuery.data.seriesBySymbol).some((arr) => arr.length > 0);

  return (
    <div className="space-y-3" data-testid="gold-map-panel">
      {/* Header Strip */}
      <div className="glass-panel rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text">
            {tx("خريطة الذهب وارتباطات الماكرو", "Gold Map & Macro Correlations")}
          </h2>
          <p className="text-xs text-muted mt-0.5">
            {tx(
              "ارتباط بيرسون المتدحرج محسوب من شموع يومية حقيقية متوافقة زمنياً (UTC) — دون أي بيانات تقديرية.",
              "Rolling Pearson correlation computed from real UTC-aligned daily candles — zero fabricated fallbacks."
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1" role="group" aria-label={tx("نافذة الارتباط", "Correlation window")}>
            {CORRELATION_WINDOWS.map((w) => {
              const active = windowBars === w;
              return (
                <button
                  key={w}
                  type="button"
                  data-testid={`gold-map-window-${w}`}
                  aria-pressed={active}
                  onClick={() => setWindowBars(w)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums transition-colors ${
                    active ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
                  }`}
                >
                  {w}D
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void candlesQuery.refetch()}
            disabled={candlesQuery.isFetching}
            aria-label={tx("تحديث بيانات الذهب", "Refresh gold correlations")}
            className="w-7 h-7 rounded-lg glass-chip flex items-center justify-center text-muted hover:text-text disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${candlesQuery.isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Regime Summary Strip */}
      <div
        data-testid="gold-map-regime-badge"
        className="glass-surface rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${getRegimeToneClasses(
              matrixResult.regime.dxyRegimeTone
            )}`}
          >
            {locale === "ar"
              ? matrixResult.regime.dxyRegimeAr
              : matrixResult.regime.dxyRegimeEn}
          </span>
          <span className="text-xs text-muted font-mono tabular-nums">
            DXY:{" "}
            <strong
              dir="ltr"
              className={
                matrixResult.regime.dxyCorr === null
                  ? "text-muted"
                  : matrixResult.regime.dxyCorr >= 0.35
                    ? "text-up"
                    : matrixResult.regime.dxyCorr <= -0.25
                      ? "text-down"
                      : "text-text"
              }
            >
              {formatSignedCorr(matrixResult.regime.dxyCorr)}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted">{tx("الذهب", "XAUUSD")}</span>
            <strong dir="ltr" className="font-mono tabular-nums text-text">
              {matrixResult.regime.goldPrice !== null
                ? `$${matrixResult.regime.goldPrice.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`
                : "—"}
            </strong>
          </div>

          <div
            className="flex items-center gap-1.5"
            title={
              matrixResult.regime.silverPrice !== null
                ? `${tx("سعر الفضة المستخدم", "Silver feed")} (SI=F${candlesQuery.data?.sourceBySymbol?.["SI=F"] ? ` · ${candlesQuery.data.sourceBySymbol["SI=F"]}` : ""}): $${matrixResult.regime.silverPrice.toFixed(2)}`
                : undefined
            }
          >
            <span className="text-muted">{tx("نسبة XAU/XAG", "XAU/XAG")}</span>
            <strong dir="ltr" className="font-mono tabular-nums text-text">
              {matrixResult.regime.goldSilverRatio !== null
                ? `${matrixResult.regime.goldSilverRatio.toFixed(1)}×`
                : "—"}
            </strong>
            {matrixResult.regime.silverPrice !== null && (
              <span dir="ltr" className="hidden lg:inline text-[11px] font-mono tabular-nums text-muted">
                (XAG ${matrixResult.regime.silverPrice.toFixed(2)})
              </span>
            )}
            <span className="hidden sm:inline text-[11px] text-muted">
              ({locale === "ar" ? matrixResult.regime.gsrLabelAr : matrixResult.regime.gsrLabelEn})
            </span>
          </div>
        </div>
      </div>

      {/* Partial fetch warning */}
      {failedSymbols.length > 0 && hasAnyData && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-400/35 bg-amber-500/10 text-amber-600 dark:text-amber-300 text-xs">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {tx(
              `تعذر جلب بيانات: ${failedSymbols.join(", ")} — تُعرض الخلايا غير المتاحة كـ "—".`,
              `Unavailable feeds: ${failedSymbols.join(", ")} — missing pairs show "—".`
            )}
          </span>
        </div>
      )}

      {/* Loading / Error Empty State */}
      {candlesQuery.isLoading ? (
        <div className="glass-panel rounded-xl p-8 text-center text-xs text-muted flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-accent" />
          <span>{tx("جاري جلب الشموع اليومية وحساب الارتباطات…", "Fetching daily candles and computing correlations…")}</span>
        </div>
      ) : (
        <>
          {/* XAU Key Drivers Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            {driverCards.map((card) => {
              const targetIdx = matrixResult.symbols.indexOf(card.symbol);
              const sampleCount =
                goldIdx >= 0 && targetIdx >= 0 ? matrixResult.sampleCounts[goldIdx][targetIdx] : 0;
              const val = card.value;
              const absPct = val !== null ? Math.min(100, Math.abs(val) * 100) : 0;
              const valColor =
                val === null
                  ? "text-muted"
                  : val >= 0.35
                    ? "text-up"
                    : val <= -0.35
                      ? "text-down"
                      : "text-text";
              const barColor =
                val === null ? "bg-border" : val >= 0 ? "bg-up" : "bg-down";

              return (
                <button
                  key={card.symbol}
                  type="button"
                  onClick={() => onOpenChart?.(card.symbol)}
                  className="glass-panel rounded-xl p-2.5 text-start hover:border-accent/50 transition-colors flex flex-col gap-1.5 group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-text font-mono truncate">
                      {card.ticker}
                    </span>
                    <ExternalLink className="w-3 h-3 text-muted opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </div>
                  <span className="text-[11px] text-muted truncate">
                    {locale === "ar" ? card.labelAr : card.labelEn}
                  </span>
                  <div className="flex items-baseline justify-between gap-1 mt-0.5">
                    <span
                      dir="ltr"
                      className={`text-base font-bold font-mono tabular-nums ${valColor}`}
                    >
                      {formatSignedCorr(val)}
                    </span>
                    <span dir="ltr" className="text-[10px] font-mono text-muted tabular-nums">
                      n={sampleCount}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-surface-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                      style={{ width: `${absPct.toFixed(0)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Rolling NxN Correlation Matrix Table (outer corner gutter clears AI Chat FAB in both RTL & LTR) */}
          <div className="glass-panel rounded-xl p-3 pb-16 md:rtl:pl-16 md:ltr:pr-16 overflow-x-auto">
            <div className="flex items-center justify-between gap-2 mb-2 text-xs">
              <span className="font-semibold text-text">
                {tx(`مصفوفة الارتباط (${windowBars} يوم تداول)`, `Rolling Correlation Matrix (${windowBars}D Window)`)}
              </span>
              <span className="text-[11px] text-muted font-mono tabular-nums">
                {tx("الحد الأدنى للتداخل: 10 أيام", "Min overlap: 10 bars")}
              </span>
            </div>
            <table
              data-testid="gold-map-matrix"
              dir="ltr"
              className="w-full min-w-[560px] border-collapse text-xs font-mono tabular-nums"
            >
              <thead>
                <tr>
                  <th className="p-2 text-start text-muted font-sans font-medium">
                    {tx("الأصل", "Asset")}
                  </th>
                  {matrixResult.symbols.map((sym) => {
                    const def = assetBySymbol.get(sym);
                    return (
                      <th key={sym} className="p-2 text-center text-muted font-semibold">
                        <button
                          type="button"
                          onClick={() => onOpenChart?.(sym)}
                          className="hover:text-accent transition-colors"
                          title={def ? (locale === "ar" ? def.labelAr : def.labelEn) : sym}
                        >
                          {def?.ticker ?? sym}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {matrixResult.symbols.map((rowSym, ri) => {
                  const rowDef = assetBySymbol.get(rowSym);
                  return (
                    <tr key={rowSym}>
                      <td className="p-2 font-semibold text-text whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenChart?.(rowSym)}
                          className="hover:text-accent transition-colors inline-flex items-center gap-1.5"
                        >
                          <span>{rowDef?.ticker ?? rowSym}</span>
                          <span className="text-[10px] font-sans font-normal text-muted hidden sm:inline">
                            {rowDef ? (locale === "ar" ? rowDef.labelAr : rowDef.labelEn) : ""}
                          </span>
                        </button>
                      </td>
                      {matrixResult.matrix[ri].map((val, ci) => {
                        const nCount = matrixResult.sampleCounts[ri][ci];
                        const isDiag = ri === ci;
                        const cellClass = isDiag
                          ? "bg-surface-2 text-muted"
                          : val === null
                            ? "bg-surface text-muted/70"
                            : val >= 0.5
                              ? "bg-up/25 text-up font-semibold"
                              : val <= -0.35
                                ? "bg-down/25 text-down font-semibold"
                                : "bg-surface text-text";
                        return (
                          <td
                            key={`${rowSym}-${ci}`}
                            dir="ltr"
                            title={
                              isDiag
                                ? `${rowDef?.ticker ?? rowSym} (n=${nCount})`
                                : `${rowDef?.ticker ?? rowSym} × ${assetBySymbol.get(matrixResult.symbols[ci])?.ticker ?? matrixResult.symbols[ci]} · n=${nCount}`
                            }
                            className={`p-2 text-center border border-border/50 whitespace-nowrap ${cellClass}`}
                          >
                            {val === null ? "—" : isDiag ? "1.00" : formatSignedCorr(val)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
