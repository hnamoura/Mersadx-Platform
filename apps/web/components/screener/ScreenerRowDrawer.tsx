"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  ExternalLink,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  Layers,
  Target,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import { launchQuantAIChatHandoff } from "@/lib/ai-chat/quant-handoff";
import {
  REGIME_ORDER,
  fetchSymbolIntelligence,
  formatNullablePercent,
  formatRankPct,
  formatRatio,
  formatSignedAtr,
  formatSignedLog,
  formatZScore,
  getArchetypeLabel,
  getConfluenceBadge,
  getFeatureLabel,
  getIgnitionBadge,
  getRegimeMeta,
  isFiniteNumber,
  type MatchedAnalogue,
  type ModelTransparency,
  type ScreenerCoinIntelligence,
  type ScreenerIntelTimeframe,
  type ScreenerMarket,
} from "@/lib/screener-intelligence";

export interface ScreenerRowDrawerProps {
  symbol: string;
  timeframe: ScreenerIntelTimeframe;
  market: ScreenerMarket;
  initialCoin?: ScreenerCoinIntelligence | null;
  colSpan: number;
  oosHitRate?: number | null;
  meanEvAtr?: number | null;
  onDetailLoaded?: (coin: ScreenerCoinIntelligence) => void;
}

function LsRatioBar({
  label,
  ratio,
  naLabel,
}: {
  label: string;
  ratio: number | null | undefined;
  naLabel: string;
}) {
  const valid = isFiniteNumber(ratio) && ratio > 0;
  const longPct = valid ? (ratio / (1 + ratio)) * 100 : 0;
  const shortPct = valid ? 100 - longPct : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-muted truncate">{label}</span>
        {valid ? (
          <span dir="ltr" className="font-mono tabular-nums text-text font-semibold whitespace-nowrap">
            {formatRatio(ratio, 2)}×
            <span className="ms-1 text-[10px] font-normal text-muted">
              ({longPct.toFixed(0)}%L / {shortPct.toFixed(0)}%S)
            </span>
          </span>
        ) : (
          <span className="text-[11px] text-muted whitespace-nowrap">{naLabel}</span>
        )}
      </div>
      <div dir="ltr" className="h-2 rounded-full bg-surface border border-border overflow-hidden flex">
        {valid ? (
          <>
            <div
              className="h-full bg-up transition-all duration-200"
              style={{ width: `${longPct.toFixed(1)}%` }}
            />
            <div
              className="h-full bg-down transition-all duration-200"
              style={{ width: `${shortPct.toFixed(1)}%` }}
            />
          </>
        ) : (
          <div className="h-full w-full bg-surface-3/40" />
        )}
      </div>
    </div>
  );
}

export function ScreenerRowDrawer({
  symbol,
  timeframe,
  market,
  initialCoin,
  colSpan,
  oosHitRate,
  meanEvAtr,
  onDetailLoaded,
}: ScreenerRowDrawerProps) {
  const router = useRouter();
  const { locale, tx } = useLocale();
  const toast = useToast();
  const { setPrefillSymbol, watchlist, addToWatchlist, removeFromWatchlist } = useChartStore();
  const inWatchlist = React.useMemo(
    () => watchlist.some((w) => w.symbol.toUpperCase() === symbol.toUpperCase()),
    [watchlist, symbol]
  );

  const [detailCoin, setDetailCoin] = React.useState<ScreenerCoinIntelligence | null>(
    initialCoin ?? null
  );
  const [analogues, setAnalogues] = React.useState<MatchedAnalogue[]>([]);
  const [modelTrans, setModelTrans] = React.useState<ModelTransparency | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    setDetailCoin(initialCoin ?? null);
  }, [initialCoin, symbol]);

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    void fetchSymbolIntelligence(symbol, timeframe, market, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.coin) {
          setDetailCoin(res.coin);
          onDetailLoaded?.(res.coin);
        }
        if (Array.isArray(res.matched_analogues)) {
          setAnalogues(res.matched_analogues);
        }
        if (res.model_transparency) {
          setModelTrans(res.model_transparency);
        }
        if (res.error && !res.coin) {
          setErrorMsg(res.error);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "Failed to enrich symbol");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [symbol, timeframe, market, onDetailLoaded]);

  const coin = detailCoin ?? initialCoin ?? null;
  const deriv = coin?.derivatives ?? null;
  const quant = coin?.quant ?? null;
  const drivers = React.useMemo(() => coin?.top_drivers ?? [], [coin]);
  const regimeProbs = coin?.regime_probs ?? null;

  const naLabel = tx("غير متاح لهذا الزوج", "N/A");

  const maxAbsContribution = React.useMemo(() => {
    let m = 0;
    for (const d of drivers) {
      const a = Math.abs(d.contribution_atr);
      if (a > m) m = a;
    }
    return m;
  }, [drivers]);

  const regimeSegments = React.useMemo(() => {
    if (!regimeProbs) return [];
    const total = REGIME_ORDER.reduce(
      (acc, k) => acc + (isFiniteNumber(regimeProbs[k]) ? Math.max(0, regimeProbs[k]) : 0),
      0
    );
    return REGIME_ORDER.map((k) => {
      const raw = isFiniteNumber(regimeProbs[k]) ? Math.max(0, regimeProbs[k]) : 0;
      const pct = total > 0 ? (raw / total) * 100 : 0;
      return { key: k, pct, meta: getRegimeMeta(k) };
    });
  }, [regimeProbs]);

  const handleOpenChart = () => {
    setPrefillSymbol(symbol);
    router.push(`/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`);
  };

  const [launchingAI, setLaunchingAI] = React.useState(false);

  const handleAnalyzeWithAI = async () => {
    if (launchingAI) return;
    setLaunchingAI(true);
    try {
      await launchQuantAIChatHandoff({
        symbol,
        timeframe,
        market,
        initialCoin: detailCoin ?? initialCoin ?? null,
        locale,
        navigate: (url) => router.push(url),
        setPrefillSymbol,
      });
    } finally {
      setLaunchingAI(false);
    }
  };

  const whaleDiv = deriv?.whale_retail_divergence ?? null;
  const whaleDivZ = coin?.z_vector?.whale_retail_divergence ?? null;
  const whaleDivRank = coin?.market_ranks?.whale_retail_divergence ?? null;

  const sr = coin?.setup_ranking ?? null;
  const effOosHit = oosHitRate ?? modelTrans?.oos_hit_rate ?? null;
  const effMeanEv = meanEvAtr ?? modelTrans?.mean_realized_ev_atr ?? null;
  const showCalibrationNote =
    (isFiniteNumber(effOosHit) && effOosHit < 0.5) ||
    (isFiniteNumber(effMeanEv) && effMeanEv <= 0);

  const setupSummaryText = (() => {
    if (!coin || !sr) return null;
    const isAct = coin.signal_state.is_actionable;
    if (sr.ignition_status === "extended") {
      return tx(
        "السعر ممتد بالفعل بعيداً عن VWAP/EMA20 — مخاطر المطاردة مرتفعة.",
        "Price already extended away from VWAP/EMA20 — chasing risk elevated."
      );
    }
    if (isAct && sr.ignition_status === "igniting") {
      return tx(
        "إشارة مؤكدة مع شرارة انطلاق نشطة قرب هيكل قاع/قمة مناسب.",
        "Confirmed trigger with active ignition spark near dip/rip structure."
      );
    }
    return tx(
      "منصة انطلاق للمراقبة — التجميع قيد التشكّل بانتظار الشرارة والتأكيد.",
      "Watchlist launchpad — accumulation building, awaiting ignition & confirmation."
    );
  })();

  return (
    <tr
      data-testid={`screener-row-drawer-${symbol}`}
      className="bg-surface border-b border-border"
    >
      <td colSpan={colSpan} className="p-3">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span dir="ltr" className="font-mono font-bold text-text">
                {symbol}
              </span>
              <span className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-[10px] text-muted">
                {timeframe}
              </span>
              {deriv?.positioning_tier && (
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                    deriv.positioning_tier === "full"
                      ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "border-border bg-surface-2 text-muted"
                  }`}
                >
                  {deriv.positioning_tier === "full"
                    ? tx("بيانات L/S كاملة", "Full L/S")
                    : tx("بيانات أساسية", "Bulk Tier")}
                </span>
              )}
              {loading && (
                <span className="inline-flex items-center gap-1 text-[11px] text-accent">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>{tx("جاري إثراء بيانات المستوى الثاني…", "Enriching Tier-2 positioning…")}</span>
                </span>
              )}
              {!loading && errorMsg && (
                <span className="text-[11px] text-amber-700 dark:text-amber-300">
                  {tx("تعذر التحديث التفصيلي — عرض آخر قراءة متوفرة", "Deep enrichment unavailable — showing cached reading")}
                </span>
              )}
            </div>

            {coin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="drawer-watchlist-btn"
                  onClick={() => {
                    if (inWatchlist) {
                      removeFromWatchlist(symbol);
                      toast.add({
                        title: tx(
                          `تمت إزالة ${symbol} من المراقبة`,
                          `Removed ${symbol} from Watchlist`
                        ),
                        type: "info",
                      });
                    } else {
                      addToWatchlist(symbol);
                      toast.add({
                        title: tx(
                          `تمت إضافة ${symbol} للمراقبة`,
                          `Added ${symbol} to Watchlist`
                        ),
                        type: "success",
                      });
                    }
                  }}
                  title={
                    inWatchlist
                      ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                      : tx("إضافة لقائمة المراقبة", "Add to watchlist")
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                    inWatchlist
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/40"
                      : "border-border bg-surface-2 text-text hover:border-accent"
                  }`}
                >
                  {inWatchlist ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Plus className="w-3 h-3" />
                  )}
                  <span>{inWatchlist ? tx("مراقبة", "Watching") : tx("مراقبة", "Watchlist")}</span>
                </button>
                <button
                  type="button"
                  data-testid="drawer-open-chart-btn"
                  onClick={handleOpenChart}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface-2 text-xs font-medium text-text hover:border-accent transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{tx("فتح الشارت", "Open Chart")}</span>
                </button>
                <button
                  type="button"
                  data-testid="drawer-analyze-ai-btn"
                  disabled={launchingAI}
                  onClick={() => void handleAnalyzeWithAI()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs font-medium transition-colors"
                >
                  {launchingAI ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>{tx("تحليل بمرصاد AI", "Analyze with AI")}</span>
                </button>
              </div>
            )}
          </div>

          {!coin && loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-xl bg-surface-2 border border-border p-3 h-32 mx-skeleton"
                />
              ))}
            </div>
          ) : !coin ? (
            <div className="rounded-xl bg-surface-2 border border-border p-4 text-xs text-muted text-center">
              {tx(
                "بيانات التحليل الكمي غير متوفرة لهذا الزوج حالياً.",
                "Quant intelligence data is currently unavailable for this symbol."
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* 5-Pillar Setup Rank & Timing Breakdown Card */}
              {sr && (
                <div
                  data-testid="drawer-card-setup-ranking"
                  className="rounded-xl bg-surface-2 border border-border p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                      <Activity className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span>{tx("تفصيل الترتيب والتوقيت", "Setup Rank & Timing Breakdown")}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {isFiniteNumber(sr.setup_rank) && (
                        <span
                          dir="ltr"
                          className="px-1.5 py-0.5 rounded border border-accent/50 bg-accent/15 text-accent font-mono tabular-nums font-bold"
                        >
                          #{sr.setup_rank} {sr.direction === "short" ? "Short" : "Long"}
                        </span>
                      )}
                      {!isFiniteNumber(sr.setup_rank) && (
                        <span className="px-1.5 py-0.5 rounded border border-border bg-surface text-muted font-medium">
                          {sr.direction === "short"
                            ? tx("▼ بيع", "▼ Short")
                            : tx("▲ شراء", "▲ Long")}
                        </span>
                      )}
                      <span
                        dir="ltr"
                        className="font-mono tabular-nums font-bold text-text px-1.5 py-0.5 rounded bg-surface border border-border"
                      >
                        {Math.round(sr.setup_score)}/100
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text font-medium">
                        {getArchetypeLabel(sr.setup_archetype, locale)}
                      </span>
                      {(() => {
                        const ign = getIgnitionBadge(sr.ignition_status, locale);
                        return (
                          <span
                            className={`px-1.5 py-0.5 rounded border font-semibold ${ign.className}`}
                          >
                            {ign.label}
                          </span>
                        );
                      })()}
                      {(() => {
                        const conf = getConfluenceBadge(sr.confluence_tier, locale);
                        return (
                          <span
                            className={`px-1.5 py-0.5 rounded border font-semibold ${conf.className}`}
                          >
                            {conf.label}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    {(
                      [
                        {
                          key: "edge",
                          label: tx("الميزة الإحصائية", "Edge"),
                          val: sr.pillars.edge,
                        },
                        {
                          key: "location",
                          label: tx("موقع القاع/القمة", "Dip/Rip Location"),
                          val: sr.pillars.location,
                        },
                        {
                          key: "smart_money",
                          label: tx("الحيتان والوقود", "Smart Money & Fuel"),
                          val: sr.pillars.smart_money,
                        },
                        {
                          key: "ignition",
                          label: tx("شرارة الانطلاق", "Ignition Spark"),
                          val: sr.pillars.ignition,
                        },
                        {
                          key: "regime",
                          label: tx("جودة النظام", "Regime Quality"),
                          val: sr.pillars.regime,
                        },
                      ] as const
                    ).map((pillar) => {
                      const hasVal = isFiniteNumber(pillar.val);
                      const isPos = hasVal && pillar.val >= 0;
                      const halfPct = hasVal ? Math.min(50, Math.abs(pillar.val) * 50) : 0;
                      return (
                        <div
                          key={pillar.key}
                          data-testid={`drawer-pillar-${pillar.key}`}
                          className="rounded-lg bg-surface border border-border/80 p-2 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px]">
                            <span className="text-muted truncate">{pillar.label}</span>
                            <span
                              dir="ltr"
                              className={`font-mono tabular-nums font-semibold shrink-0 ${
                                !hasVal ? "text-muted" : isPos ? "text-up" : "text-down"
                              }`}
                            >
                              {hasVal
                                ? `${pillar.val > 0 ? "+" : ""}${pillar.val.toFixed(2)}`
                                : "—"}
                            </span>
                          </div>
                          <div
                            dir="ltr"
                            className="relative h-1.5 rounded-full bg-surface-2 border border-border/70 overflow-hidden"
                          >
                            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border" />
                            {hasVal && (
                              <div
                                className={`absolute top-0 bottom-0 ${isPos ? "bg-up" : "bg-down"}`}
                                style={
                                  isPos
                                    ? { left: "50%", width: `${halfPct.toFixed(1)}%` }
                                    : { right: "50%", width: `${halfPct.toFixed(1)}%` }
                                }
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {setupSummaryText && (
                    <p className="text-[11px] text-muted">{setupSummaryText}</p>
                  )}

                  {showCalibrationNote && (
                    <div
                      data-testid="drawer-calibration-note"
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {tx(
                          "معايرة النموذج قيد النضوج — تحقق من هيكل الشارت والمشتقات.",
                          "Model OOS calibration maturing — verify chart structure & derivatives before acting."
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* Card 1: Whale vs. Retail Positioning */}
              <div
                data-testid="drawer-card-positioning"
                className="rounded-xl bg-surface-2 border border-border p-3 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{tx("المراكز: الحيتان مقابل التجزئة", "Whale vs. Retail Positioning")}</span>
                </div>

                {market !== "crypto" || !deriv ? (
                  <p className="text-xs text-muted py-4 text-center">{naLabel}</p>
                ) : (
                  <div className="space-y-2">
                    <LsRatioBar
                      label={tx("الحسابات العامة L/S", "Global Accounts L/S")}
                      ratio={deriv.global_ls_ratio}
                      naLabel={naLabel}
                    />
                    <LsRatioBar
                      label={tx("كبار الحسابات L/S", "Top Accounts L/S")}
                      ratio={deriv.top_accounts_ls_ratio}
                      naLabel={naLabel}
                    />
                    <LsRatioBar
                      label={tx("مراكز الحيتان L/S", "Top Positions L/S")}
                      ratio={deriv.top_positions_ls_ratio}
                      naLabel={naLabel}
                    />
                    <div className="pt-1.5 border-t border-border/70 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-muted">
                        {tx("تباين الحيتان (ln)", "Whale–Retail Div (ln)")}
                      </span>
                      <div dir="ltr" className="flex items-center gap-1.5 font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            !isFiniteNumber(whaleDiv)
                              ? "text-muted"
                              : whaleDiv > 0
                                ? "text-up"
                                : whaleDiv < 0
                                  ? "text-down"
                                  : "text-text"
                          }`}
                        >
                          {formatSignedLog(whaleDiv, 3)}
                        </span>
                        <span className="text-[10px] text-muted">
                          Z {formatZScore(whaleDivZ)} · R {formatRankPct(whaleDivRank)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Card 2: Soft Regime Simplex Bar */}
              <div
                data-testid="drawer-card-regime"
                className="rounded-xl bg-surface-2 border border-border p-3 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <Layers className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{tx("توزيع أنظمة السوق", "Soft Regime Simplex")}</span>
                </div>

                <div
                  dir="ltr"
                  className="h-3.5 w-full rounded-full bg-surface border border-border overflow-hidden flex"
                >
                  {regimeSegments.map((seg) => (
                    <div
                      key={seg.key}
                      className={`h-full ${seg.meta.barClass} transition-all duration-200`}
                      style={{ width: `${seg.pct.toFixed(2)}%` }}
                      title={`${locale === "ar" ? seg.meta.labelAr : seg.meta.labelEn}: ${seg.pct.toFixed(1)}%`}
                    />
                  ))}
                </div>

                <div className="space-y-1.5">
                  {regimeSegments.map((seg) => (
                    <div
                      key={seg.key}
                      className="flex items-center justify-between text-[11px]"
                    >
                      <span className="inline-flex items-center gap-1.5 text-text">
                        <span className={`w-2 h-2 rounded-full ${seg.meta.barClass}`} />
                        <span>{locale === "ar" ? seg.meta.labelAr : seg.meta.labelEn}</span>
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono tabular-nums font-medium text-text whitespace-nowrap"
                      >
                        {seg.pct.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 3: Top Statistical Drivers (SHAP-Style Attribution) */}
              <div
                data-testid="drawer-card-drivers"
                className="rounded-xl bg-surface-2 border border-border p-3 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <BarChart3 className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{tx("أبرز المحركات الإحصائية", "Top Statistical Drivers")}</span>
                </div>

                {drivers.length === 0 ? (
                  <p className="text-xs text-muted py-4 text-center">
                    {tx(
                      "لا توجد مساهمات غير صفرية حالياً (بانتظار عينات IC).",
                      "No active non-zero IC drivers yet."
                    )}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {drivers.map((d) => {
                      const barPct =
                        maxAbsContribution > 0
                          ? Math.min(50, (Math.abs(d.contribution_atr) / maxAbsContribution) * 50)
                          : 0;
                      const isPos = d.contribution_atr >= 0;
                      return (
                        <div key={d.feature} className="space-y-1 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-text font-medium truncate">
                              {getFeatureLabel(d.feature, locale, d)}
                            </span>
                            <span
                              dir="ltr"
                              className={`font-mono tabular-nums font-semibold whitespace-nowrap ${
                                isPos ? "text-up" : "text-down"
                              }`}
                            >
                              {formatSignedAtr(d.contribution_atr, 3)}
                            </span>
                          </div>
                          <div
                            dir="ltr"
                            className="relative h-1.5 rounded-full bg-surface border border-border/70 overflow-hidden"
                          >
                            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border" />
                            <div
                              className={`absolute top-0 bottom-0 ${isPos ? "bg-up" : "bg-down"}`}
                              style={
                                isPos
                                  ? { left: "50%", width: `${barPct.toFixed(1)}%` }
                                  : { right: "50%", width: `${barPct.toFixed(1)}%` }
                              }
                            />
                          </div>
                          <div
                            dir="ltr"
                            className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] font-mono tabular-nums text-muted"
                          >
                            <span>Raw {isFiniteNumber(d.raw_value) ? d.raw_value.toFixed(3) : "—"}</span>
                            <span>Z {formatZScore(d.z_score)}</span>
                            <span>R {formatRankPct(d.market_rank)}</span>
                            <span>IC {d.learned_ic_weight >= 0 ? "+" : ""}{d.learned_ic_weight.toFixed(3)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Card 4: Empirical Analogue Envelope & Carry */}
              <div
                data-testid="drawer-card-envelope"
                className="rounded-xl bg-surface-2 border border-border p-3 space-y-2"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <Target className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{tx("نطاق النظائر والتمويل", "Analogue Envelope & Carry")}</span>
                </div>

                {quant ? (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <div>
                      <div className="text-muted">{tx("القيمة المتوقعة EV", "Expected Value")}</div>
                      <div
                        dir="ltr"
                        className={`font-mono tabular-nums font-semibold ${
                          coin.signal_state.direction === "long"
                            ? "text-up"
                            : coin.signal_state.direction === "short"
                              ? "text-down"
                              : "text-text"
                        }`}
                      >
                        {formatSignedAtr(quant.expected_value_atr)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("الحد الأدنى EV LCB", "EV Lower Bound")}</div>
                      <div
                        dir="ltr"
                        className={`font-mono tabular-nums font-semibold ${
                          quant.ev_lcb > 0 ? "text-up" : "text-muted"
                        }`}
                      >
                        {formatSignedAtr(quant.ev_lcb)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("أقصى صعود متوقع MFE", "Expected MFE")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-up">
                        {isFiniteNumber(quant.effective_neighbors) &&
                        quant.effective_neighbors > 0 &&
                        isFiniteNumber(quant.expected_mfe_atr)
                          ? formatSignedAtr(quant.expected_mfe_atr)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("أقصى تراجع متوقع MAE", "Expected MAE")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-down">
                        {isFiniteNumber(quant.effective_neighbors) &&
                        quant.effective_neighbors > 0 &&
                        isFiniteNumber(quant.expected_mae_atr)
                          ? formatSignedAtr(quant.expected_mae_atr)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("كلفة التمويل", "Funding Carry")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-text">
                        {formatSignedAtr(quant.funding_carry_atr, 3)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("النظائر الفعّالة N_eff", "Effective N_eff")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-text">
                        {isFiniteNumber(quant.effective_neighbors)
                          ? quant.effective_neighbors.toFixed(1)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("احتمال الصعود", "Win Prob Long")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-text">
                        {formatNullablePercent(quant.win_prob_long * 100, 1, false)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">{tx("احتمال الهبوط", "Win Prob Short")}</div>
                      <div dir="ltr" className="font-mono tabular-nums text-text">
                        {formatNullablePercent(quant.win_prob_short * 100, 1, false)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted py-4 text-center">—</p>
                )}

                {analogues.length > 0 && (
                  <div className="pt-1.5 border-t border-border/70">
                    <div className="text-[10px] text-muted mb-1">
                      {tx("أقرب نظائر تاريخية:", "Closest historical analogues:")}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {analogues.slice(0, 3).map((a, idx) => (
                        <span
                          key={`${a.symbol ?? "an"}-${idx}`}
                          dir="ltr"
                          className="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono tabular-nums text-muted"
                        >
                          {a.symbol ?? "—"} ({formatNullablePercent(a.similarity * 100, 0, false)}) →{" "}
                          {formatSignedAtr(a.realized_y_atr, 1)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              </div>
            </div>
          )}
        </div>
      </td>
    </tr>
  );
}
