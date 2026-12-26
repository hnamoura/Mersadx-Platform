"use client";

import * as React from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Database,
  HardDrive,
  SlidersHorizontal,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  REGIME_ORDER,
  formatExchangeChip,
  formatNullablePercent,
  formatSignedAtr,
  getFeatureLabel,
  getRegimeMeta,
  isFiniteNumber,
  resolveActiveExchangeSource,
  type EngineHealthResponse,
  type ExchangeSource,
  type RegimeKey,
  type TelegramBgScannerStatus,
} from "@/lib/screener-intelligence";

export interface EngineHealthStripProps {
  health: EngineHealthResponse | null | undefined;
  summaryExchangeSource?: ExchangeSource | null;
  universeTotal?: number | null;
  universeStudied?: number | null;
  fullLsStudied?: number | null;
  lsStudied?: number | null;
  fastTrackedCount?: number | null;
  isLoading?: boolean;
  isFallback?: boolean;
  bgScanner?: TelegramBgScannerStatus | null;
  adminSlot?: React.ReactNode;
}

export function EngineHealthStrip({
  health,
  summaryExchangeSource,
  universeTotal,
  universeStudied,
  fullLsStudied,
  lsStudied,
  fastTrackedCount,
  isLoading = false,
  isFallback = false,
  bgScanner = null,
  adminSlot = null,
}: EngineHealthStripProps) {
  const { locale, tx } = useLocale();
  const [expanded, setExpanded] = React.useState(false);
  const [selectedRegime, setSelectedRegime] = React.useState<RegimeKey>("coil");

  const activeSource = resolveActiveExchangeSource(health, summaryExchangeSource);
  const sourceChip = formatExchangeChip(activeSource);
  const persistenceMode = health?.persistence_mode ?? null;
  const isSupabase = persistenceMode === "supabase";

  const hitRatePct =
    health && isFiniteNumber(health.oos_hit_rate)
      ? health.oos_hit_rate * 100
      : null;

  const sampleCount =
    health && isFiniteNumber(health.sample_count) ? health.sample_count : null;

  const meanRealizedEv =
    health && isFiniteNumber(health.mean_realized_ev_atr)
      ? health.mean_realized_ev_atr
      : null;

  const resolvedTotal = isFiniteNumber(universeTotal)
    ? universeTotal
    : isFiniteNumber(health?.universe_total)
      ? health!.universe_total!
      : null;
  const resolvedStudied = isFiniteNumber(universeStudied)
    ? universeStudied
    : isFiniteNumber(health?.universe_studied)
      ? health!.universe_studied!
      : null;
  const resolvedFullLs = isFiniteNumber(fullLsStudied)
    ? fullLsStudied
    : isFiniteNumber(health?.full_ls_studied)
      ? health!.full_ls_studied!
      : null;
  const resolvedLsStudied = isFiniteNumber(lsStudied)
    ? lsStudied
    : isFiniteNumber(health?.ls_studied)
      ? health!.ls_studied!
      : resolvedFullLs;
  const resolvedFastTracked = isFiniteNumber(fastTrackedCount)
    ? fastTrackedCount
    : isFiniteNumber(health?.fast_tracked_count)
      ? health!.fast_tracked_count!
      : null;

  const regimeWeights = React.useMemo(() => {
    const raw = health?.learned_ic_weights?.[selectedRegime];
    if (!raw || typeof raw !== "object") return [];
    return Object.entries(raw)
      .map(([feature, weight]) => ({
        feature,
        weight: isFiniteNumber(weight) ? weight : 0,
      }))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  }, [health, selectedRegime]);

  const maxAbsWeight = React.useMemo(() => {
    let m = 0;
    for (const item of regimeWeights) {
      const abs = Math.abs(item.weight);
      if (abs > m) m = abs;
    }
    return m;
  }, [regimeWeights]);

  const regimeEffectiveN =
    health?.effective_n && isFiniteNumber(health.effective_n[selectedRegime])
      ? health.effective_n[selectedRegime]
      : null;

  const hasNonZeroWeights = regimeWeights.some((r) => Math.abs(r.weight) > 1e-6);

  return (
    <section
      data-testid="engine-health-strip"
      aria-label={tx("شفافية محرك التقييم الكمي", "Quant engine transparency strip")}
      className="border-b border-border bg-surface px-3 py-1.5 shrink-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-semibold text-text whitespace-nowrap">
            <Activity className={`w-3.5 h-3.5 ${isFallback ? "text-amber-500" : "text-accent"}`} />
            <span>{tx("محرك الذكاء الكمي", "Quant Engine")}</span>
          </span>

          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-muted">{tx("العينات:", "Samples:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-samples"
              className="font-mono tabular-nums text-text font-medium"
            >
              {isLoading && !health ? "…" : sampleCount !== null ? sampleCount.toLocaleString("en-US") : "—"}
            </span>
          </div>

          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-muted">{tx("دقة خارج العينة:", "OOS Hit Rate:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-hit-rate"
              className={`font-mono tabular-nums font-medium ${
                hitRatePct === null
                  ? "text-muted"
                  : hitRatePct > 50
                    ? "text-up"
                    : hitRatePct < 50
                      ? "text-down"
                      : "text-text"
              }`}
            >
              {formatNullablePercent(hitRatePct, 1, false)}
            </span>
          </div>

          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-muted">{tx("متوسط العائد:", "Mean EV:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-mean-ev"
              className={`font-mono tabular-nums font-medium ${
                meanRealizedEv === null
                  ? "text-muted"
                  : meanRealizedEv > 0
                    ? "text-up"
                    : meanRealizedEv < 0
                      ? "text-down"
                      : "text-text"
              }`}
            >
              {formatSignedAtr(meanRealizedEv)}
            </span>
          </div>

          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-muted">{tx("تمت دراسة:", "Studied:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-coverage"
              className="font-mono tabular-nums text-text font-medium"
            >
              {resolvedStudied !== null && resolvedTotal !== null
                ? `${resolvedStudied} / ${resolvedTotal}`
                : "—"}
            </span>
          </div>

          <div
            className="flex items-center gap-1 whitespace-nowrap"
            title={
              resolvedFullLs !== null && resolvedLsStudied !== null
                ? tx(
                    `3-مستويات كاملة: ${resolvedFullLs} · Global L/S (شامل الجزئي): ${resolvedLsStudied}`,
                    `Full 3-tier: ${resolvedFullLs} · Global L/S (incl. partial): ${resolvedLsStudied}`
                  )
                : undefined
            }
          >
            <span className="text-muted">{tx("بيانات L/S:", "L/S:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-full-ls"
              className="font-mono tabular-nums text-text font-medium"
            >
              {resolvedLsStudied !== null && resolvedTotal !== null
                ? `${resolvedLsStudied} / ${resolvedTotal}`
                : "—"}
            </span>
          </div>

          {resolvedFastTracked !== null && resolvedFastTracked > 0 && (
            <span
              data-testid="engine-health-fast-tracked"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-medium whitespace-nowrap"
            >
              <span>{tx("رصد فوري:", "Fast-track:")}</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {resolvedFastTracked}
              </span>
            </span>
          )}

          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-muted">{tx("المصدر:", "Source:")}</span>
            <span
              dir="ltr"
              data-testid="engine-health-source"
              className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-[10px] font-semibold text-text"
            >
              {sourceChip}
            </span>
          </div>

          <span
            data-testid="engine-health-storage"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${
              !persistenceMode
                ? "border-border bg-surface-2 text-muted"
                : isSupabase
                  ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                  : "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300"
            }`}
          >
            {isSupabase ? (
              <Database className="w-3 h-3 shrink-0" />
            ) : (
              <HardDrive className="w-3 h-3 shrink-0" />
            )}
            <span>
              {!persistenceMode
                ? "—"
                : isSupabase
                  ? "Supabase"
                  : tx("الذاكرة", "Memory")}
            </span>
          </span>

          {bgScanner?.is_running === true && (() => {
            const targetText =
              bgScanner.targets.length > 0 ? bgScanner.targets.join(", ") : "crypto:1h";
            const lastText = bgScanner.last_success_at
              ? new Date(bgScanner.last_success_at).toLocaleTimeString(
                  locale === "ar" ? "ar-EG" : "en-US",
                  { hour: "2-digit", minute: "2-digit", second: "2-digit" }
                )
              : null;
            const tooltip = lastText
              ? tx(
                  `المسح الخلفي نشط (${targetText} كل ${bgScanner.interval_sec} ث · آخر مسح ${lastText})`,
                  `Background scanner active (${targetText} every ${bgScanner.interval_sec}s · last ${lastText})`
                )
              : tx(
                  `المسح الخلفي نشط (${targetText} كل ${bgScanner.interval_sec} ث)`,
                  `Background scanner active (${targetText} every ${bgScanner.interval_sec}s)`
                );
            return (
              <span
                data-testid="bg-scanner-auto-pill"
                title={tooltip}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold whitespace-nowrap"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <span dir="ltr">24/7 Auto</span>
              </span>
            );
          })()}

          {isFallback && (
            <span
              data-testid="engine-health-fallback-badge"
              className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-medium whitespace-nowrap"
            >
              {tx("الوضع الفني الاحتياطي", "TA Fallback")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {adminSlot}
          <button
            type="button"
            data-testid="engine-health-toggle-ic"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-border bg-surface-2 text-xs font-medium text-text hover:border-accent transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3 h-3 text-accent" />
            <span>{tx("أوزان الميزات المتعلمة (IC)", "Learned IC Weights")}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-muted" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-muted" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          data-testid="engine-health-ic-drawer"
          className="mt-2 pt-2 border-t border-border space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="flex flex-wrap items-center gap-1"
              role="tablist"
              aria-label={tx("اختيار نظام السوق", "Select market regime")}
            >
              {REGIME_ORDER.map((regimeKey) => {
                const meta = getRegimeMeta(regimeKey);
                const active = selectedRegime === regimeKey;
                return (
                  <button
                    key={regimeKey}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`engine-ic-regime-${regimeKey}`}
                    onClick={() => setSelectedRegime(regimeKey)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? `${meta.pillClass} font-semibold`
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    {locale === "ar" ? meta.labelAr : meta.labelEn}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted">
              <span>
                {tx("العينات الفعّالة:", "Effective N:")}{" "}
                <strong dir="ltr" className="font-mono tabular-nums text-text">
                  {regimeEffectiveN !== null ? regimeEffectiveN.toFixed(1) : "—"}
                </strong>
              </span>
              {health?.updated_at && (
                <span dir="ltr" className="font-mono tabular-nums hidden sm:inline">
                  {new Date(health.updated_at).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-US", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>
          </div>

          {!health || regimeWeights.length === 0 ? (
            <div className="rounded-lg border border-border bg-surface-2 px-3 py-3 text-xs text-muted text-center">
              {tx(
                "أوزان Spearman IC غير متوفرة حالياً — بانتظار بيانات المحرك.",
                "Spearman IC weights unavailable — waiting for engine telemetry."
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {!hasNonZeroWeights && (
                <p className="text-[11px] text-muted">
                  {tx(
                    "جميع الأوزان حالياً عند الصفر (انكماش بايزي حتى تكتمل عينات محلولة كافية لهذا النظام).",
                    "All weights currently shrunk to 0 (Empirical Bayes shrinkage until sufficient resolved samples exist for this regime)."
                  )}
                </p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 max-h-60 overflow-y-auto pe-1">
                {regimeWeights.map(({ feature, weight }) => {
                  const pct =
                    maxAbsWeight > 0
                      ? Math.min(50, (Math.abs(weight) / maxAbsWeight) * 50)
                      : 0;
                  const isPos = weight > 0;
                  const isNeg = weight < 0;
                  return (
                    <div
                      key={feature}
                      data-testid={`ic-weight-row-${feature}`}
                      className="flex items-center gap-2 text-[11px]"
                    >
                      <span
                        className="w-36 sm:w-40 truncate text-text shrink-0"
                        title={getFeatureLabel(feature, locale)}
                      >
                        {getFeatureLabel(feature, locale)}
                      </span>
                      <div
                        dir="ltr"
                        className="relative flex-1 h-2 rounded-full bg-surface-2 border border-border/70 overflow-hidden"
                      >
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border" />
                        {pct > 0 && (
                          <div
                            className={`absolute top-0 bottom-0 ${
                              isPos ? "bg-up" : "bg-down"
                            }`}
                            style={
                              isPos
                                ? { left: "50%", width: `${pct.toFixed(1)}%` }
                                : { right: "50%", width: `${pct.toFixed(1)}%` }
                            }
                          />
                        )}
                      </div>
                      <span
                        dir="ltr"
                        className={`w-12 text-end font-mono tabular-nums whitespace-nowrap shrink-0 ${
                          isPos ? "text-up" : isNeg ? "text-down" : "text-muted"
                        }`}
                      >
                        {weight > 0 ? "+" : ""}
                        {weight.toFixed(3)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
