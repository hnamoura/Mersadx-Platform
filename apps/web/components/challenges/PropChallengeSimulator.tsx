"use client";

import * as React from "react";
import { ShieldCheck, RefreshCw, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  MIN_MC_TRADES,
  PROP_CHALLENGE_PRESETS,
  createPropChallengeState,
  evaluatePropRules,
  runPropMonteCarlo,
  type DrawdownMode,
  type PropChallengeLiveState,
  type PropChallengeRules,
  type PropPresetId,
} from "@/lib/prop-challenge";

export interface PropChallengeSimulatorProps {
  /** Optional closed trade % returns (from StrategyTesterView or server-backed funded run). */
  tradeReturnsPct?: number[];
  /** Optional live snapshot from a server-backed funded challenge run. */
  liveAccount?: {
    equity: number;
    balance: number;
    peakEquity: number;
    initialBalance: number;
    currentUtcDay?: string;
    dayStartBaseline?: number;
    tradingDaysUtc?: string[];
    status?: string;
  };
  /** Called when the user changes preset/rules (e.g. to pass rules to POST /api/v1/challenges/funded). */
  onRulesChange?: (rules: PropChallengeRules) => void;
  /** Initial preset id. */
  defaultPresetId?: Exclude<PropPresetId, "custom">;
  /** Compact mode for embedding inside StrategyTesterView Monte Carlo tab. */
  compact?: boolean;
  /** Hide the live meters card when only the Monte Carlo simulation panel is desired. */
  hideLiveMeters?: boolean;
}

function MeterBar({
  label,
  valueText,
  pct,
  tone,
}: {
  label: string;
  valueText: string;
  pct: number;
  tone: "up" | "down" | "warn";
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const barColor =
    tone === "up"
      ? "bg-up"
      : tone === "down"
        ? "bg-down"
        : "bg-amber-400";
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] gap-2">
        <span className="text-muted">{label}</span>
        <span dir="ltr" className="font-mono font-semibold text-text tabular-nums">
          {valueText}
        </span>
      </div>
      <div className="h-2 rounded-full bg-surface-2 overflow-hidden border border-border/50">
        <div
          className={`h-full transition-all ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export const PropChallengeSimulator: React.FC<PropChallengeSimulatorProps> = ({
  tradeReturnsPct = [],
  liveAccount,
  onRulesChange,
  defaultPresetId = "two_step_p1",
  compact = false,
  hideLiveMeters = false,
}) => {
  const { tx } = useLocale();
  const [presetId, setPresetId] = React.useState<PropPresetId>(defaultPresetId);
  const [customRules, setCustomRules] = React.useState<PropChallengeRules>({
    ...PROP_CHALLENGE_PRESETS[defaultPresetId],
    presetId: "custom",
    labelAr: "مخصص",
    labelEn: "Custom",
  });
  const [seed, setSeed] = React.useState<number>(42);
  const [runs, setRuns] = React.useState<number>(compact ? 500 : 1000);
  const [maxTrades, setMaxTrades] = React.useState<number>(80);
  // Avoid SSR hydration mismatch from calling new Date() during server render.
  const [hydratedUtcDay, setHydratedUtcDay] = React.useState<string>("2026-01-01");

  React.useEffect(() => {
    setHydratedUtcDay(new Date().toISOString().slice(0, 10));
  }, []);

  const activeRules: PropChallengeRules = React.useMemo(() => {
    if (presetId === "custom") return customRules;
    return PROP_CHALLENGE_PRESETS[presetId];
  }, [presetId, customRules]);

  React.useEffect(() => {
    onRulesChange?.(activeRules);
  }, [activeRules, onRulesChange]);

  const selectPreset = (id: PropPresetId) => {
    setPresetId(id);
    if (id !== "custom") {
      setCustomRules({
        ...PROP_CHALLENGE_PRESETS[id],
        presetId: "custom",
        labelAr: "مخصص",
        labelEn: "Custom",
      });
    }
  };

  const liveState: PropChallengeLiveState = React.useMemo(() => {
    const base = createPropChallengeState(activeRules, Date.UTC(2026, 0, 1));
    if (!liveAccount) {
      return {
        ...base,
        currentUtcDay: hydratedUtcDay,
      };
    }
    const initBal = activeRules.initialBalance;
    const scale = liveAccount.initialBalance > 0 ? initBal / liveAccount.initialBalance : 1;
    const equity = Number((liveAccount.equity * scale).toFixed(2));
    const balance = Number((liveAccount.balance * scale).toFixed(2));
    const highWaterMark = Number((Math.max(liveAccount.peakEquity, liveAccount.equity) * scale).toFixed(2));
    const dayStartBaseline = Number(
      ((liveAccount.dayStartBaseline ?? liveAccount.initialBalance) * scale).toFixed(2)
    );
    return evaluatePropRules({
      ...base,
      equity,
      balance,
      highWaterMark,
      currentUtcDay: liveAccount.currentUtcDay || hydratedUtcDay,
      dayStartBaseline,
      tradingDaysUtc: liveAccount.tradingDaysUtc ?? [],
    });
  }, [activeRules, liveAccount, hydratedUtcDay]);

  const mc = React.useMemo(
    () =>
      runPropMonteCarlo({
        tradeReturnsPct,
        rules: activeRules,
        runs,
        maxTradesPerRun: maxTrades,
        seed,
        minTradesRequired: MIN_MC_TRADES,
      }),
    [tradeReturnsPct, activeRules, runs, maxTrades, seed]
  );

  const presetButtons: Array<{ id: PropPresetId; ar: string; en: string }> = [
    { id: "two_step_p1", ar: "مرحلتين · P1", en: "2-Step P1" },
    { id: "two_step_p2", ar: "مرحلتين · P2", en: "2-Step P2" },
    { id: "one_step_trailing", ar: "مرحلة واحدة متحرك", en: "1-Step Trailing" },
    { id: "custom", ar: "مخصص", en: "Custom" },
  ];

  const svgW = 420;
  const svgH = compact ? 105 : 136;
  const padX = 12;
  const padY = 12;

  return (
    <div
      data-testid="prop-challenge-simulator"
      className={`rounded-xl glass-panel border border-border ${compact ? "p-2.5 space-y-2.5" : "p-4 space-y-4"} text-xs`}
    >
      {/* Header & Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
          <div className="min-w-0">
            <h3 className="font-semibold text-text truncate">
              {tx("محاكي تحدي الحساب الممول + مونت كارلو", "Prop-Firm Challenge & Monte Carlo Simulator")}
            </h3>
            {!compact && (
              <p className="text-[11px] text-muted truncate">
                {tx(activeRules.labelAr, activeRules.labelEn)}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {presetButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              data-testid={`prop-preset-${btn.id}`}
              aria-pressed={presetId === btn.id}
              onClick={() => selectPreset(btn.id)}
              className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                presetId === btn.id ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
              }`}
            >
              {tx(btn.ar, btn.en)}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Rule Controls */}
      {presetId === "custom" && (
        <div
          data-testid="prop-custom-rules"
          className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg glass-surface border border-border"
        >
          <label className="space-y-1">
            <span className="text-[10px] text-muted block">{tx("الهدف %", "Target %")}</span>
            <input
              type="number"
              min={1}
              max={50}
              step={0.5}
              value={customRules.profitTargetPct}
              onChange={(e) =>
                setCustomRules((prev) => ({
                  ...prev,
                  profitTargetPct: Math.max(1, Math.min(50, Number(e.target.value) || 8)),
                }))
              }
              className="w-full px-2 py-1 rounded glass-input text-xs font-mono tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-muted block">{tx("يومي UTC %", "Daily UTC %")}</span>
            <input
              type="number"
              min={1}
              max={25}
              step={0.5}
              value={customRules.dailyDdLimitPct}
              onChange={(e) =>
                setCustomRules((prev) => ({
                  ...prev,
                  dailyDdLimitPct: Math.max(1, Math.min(25, Number(e.target.value) || 5)),
                }))
              }
              className="w-full px-2 py-1 rounded glass-input text-xs font-mono tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-muted block">{tx("أقصى تراجع %", "Max DD %")}</span>
            <input
              type="number"
              min={2}
              max={50}
              step={0.5}
              value={customRules.maxDdLimitPct}
              onChange={(e) =>
                setCustomRules((prev) => ({
                  ...prev,
                  maxDdLimitPct: Math.max(2, Math.min(50, Number(e.target.value) || 10)),
                }))
              }
              className="w-full px-2 py-1 rounded glass-input text-xs font-mono tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-muted block">{tx("نوع التراجع", "DD Mode")}</span>
            <select
              value={customRules.drawdownMode}
              onChange={(e) =>
                setCustomRules((prev) => ({
                  ...prev,
                  drawdownMode: e.target.value as DrawdownMode,
                }))
              }
              className="w-full px-2 py-1 rounded glass-input text-xs"
            >
              <option value="static">{tx("ثابت", "Static")}</option>
              <option value="trailing">{tx("متحرك", "Trailing")}</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-muted block">{tx("أقل أيام", "Min Days")}</span>
            <input
              type="number"
              min={0}
              max={30}
              step={1}
              value={customRules.minTradingDays}
              onChange={(e) =>
                setCustomRules((prev) => ({
                  ...prev,
                  minTradingDays: Math.max(0, Math.min(30, Math.floor(Number(e.target.value) || 0))),
                }))
              }
              className="w-full px-2 py-1 rounded glass-input text-xs font-mono tabular-nums"
            />
          </label>
        </div>
      )}

      {/* Live Prop-Rule Meters */}
      {!hideLiveMeters && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg glass-surface border border-border">
          <div className="space-y-2.5">
            <MeterBar
              label={tx(
                `هدف الربح (+${activeRules.profitTargetPct}%)`,
                `Profit Target (+${activeRules.profitTargetPct}%)`
              )}
              valueText={`${liveState.profitProgressPct.toFixed(1)}% · $${liveState.profitTargetLevel.toLocaleString()}`}
              pct={liveState.profitProgressPct}
              tone="up"
            />
            <MeterBar
              label={tx(
                `حد الخسارة اليومي UTC (-${activeRules.dailyDdLimitPct}%)`,
                `Daily UTC Drawdown (-${activeRules.dailyDdLimitPct}%)`
              )}
              valueText={`${liveState.dailyDdUsedPct.toFixed(1)}% · $${liveState.dailyLossFloor.toLocaleString()}`}
              pct={liveState.dailyDdUsedPct}
              tone={liveState.dailyDdUsedPct >= 80 ? "down" : "warn"}
            />
            <MeterBar
              label={tx(
                `أقصى تراجع (${activeRules.drawdownMode === "trailing" ? "متحرك" : "ثابت"} -${activeRules.maxDdLimitPct}%)`,
                `Max Drawdown (${activeRules.drawdownMode === "trailing" ? "Trailing" : "Static"} -${activeRules.maxDdLimitPct}%)`
              )}
              valueText={`${liveState.maxDdUsedPct.toFixed(1)}% · $${liveState.maxDrawdownFloor.toLocaleString()}`}
              pct={liveState.maxDdUsedPct}
              tone={liveState.maxDdUsedPct >= 80 ? "down" : "warn"}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 content-start tabular-nums">
            <div className="p-2 rounded border border-border/70 bg-surface/50">
              <div className="text-[10px] text-muted">{tx("أيام التداول (UTC)", "Trading Days (UTC)")}</div>
              <div dir="ltr" className="font-mono text-sm font-bold text-text">
                {liveState.tradingDaysUtc.length} / {activeRules.minTradingDays}
              </div>
            </div>
            <div className="p-2 rounded border border-border/70 bg-surface/50">
              <div className="text-[10px] text-muted">{tx("اليوم الحالي UTC", "Current UTC Day")}</div>
              <div dir="ltr" className="font-mono text-xs font-semibold text-text">
                {liveState.currentUtcDay}
              </div>
            </div>
            <div className="p-2 rounded border border-border/70 bg-surface/50">
              <div className="text-[10px] text-muted">{tx("أعلى قمة (HWM)", "High Water Mark")}</div>
              <div dir="ltr" className="font-mono text-xs font-semibold text-up">
                ${liveState.highWaterMark.toLocaleString()}
              </div>
            </div>
            <div className="p-2 rounded border border-border/70 bg-surface/50">
              <div className="text-[10px] text-muted">{tx("الحالة", "Rule Status")}</div>
              <div className="text-[11px] font-semibold flex items-center gap-1">
                {liveState.status === "passed" ? (
                  <span className="text-up inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {tx("ناجح", "Passed")}
                  </span>
                ) : liveState.status === "target_reached_waiting_days" ? (
                  <span className="text-amber-700 dark:text-amber-300">
                    {tx("بانتظار أيام التداول", "Waiting Min Days")}
                  </span>
                ) : liveState.status.startsWith("breached") ? (
                  <span className="text-down inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> {tx("مخالفة", "Breached")}
                  </span>
                ) : (
                  <span className="text-accent">{tx("نشط", "Active")}</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Seeded Mulberry32 Monte Carlo Controls & Output */}
      <div className="rounded-lg glass-surface border border-border p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-text">
            {tx(
              "محاكاة مونت كارلو الحتمية (Mulberry32)",
              "Deterministic Monte Carlo (Mulberry32)"
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <label className="inline-flex items-center gap-1 text-muted">
              <span>{tx("البذرة", "Seed")}</span>
              <input
                data-testid="prop-mc-seed-input"
                type="number"
                value={seed}
                onChange={(e) => setSeed(Math.floor(Number(e.target.value) || 0))}
                className="w-16 px-1.5 py-0.5 rounded glass-input font-mono text-text tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1 text-muted">
              <span>{tx("الدورات", "Runs")}</span>
              <select
                value={runs}
                onChange={(e) => setRuns(Number(e.target.value))}
                className="px-1.5 py-0.5 rounded glass-input font-mono text-text tabular-nums"
              >
                <option value={250}>250</option>
                <option value={500}>500</option>
                <option value={1000}>1000</option>
                <option value={2000}>2000</option>
              </select>
            </label>
            {!compact && (
              <label className="inline-flex items-center gap-1 text-muted">
                <span>{tx("صفقات/دورة", "Trades")}</span>
                <select
                  value={maxTrades}
                  onChange={(e) => setMaxTrades(Number(e.target.value))}
                  className="px-1.5 py-0.5 rounded glass-input font-mono text-text tabular-nums"
                >
                  <option value={40}>40</option>
                  <option value={80}>80</option>
                  <option value={120}>120</option>
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={() => setSeed((s) => s + 1)}
              className="px-2 py-0.5 rounded glass-chip text-muted hover:text-text inline-flex items-center gap-1"
              title={tx("تجربة بذرة جديدة", "Roll next deterministic seed")}
            >
              <RefreshCw className="w-3 h-3" />
              <span>{tx("تبديل البذرة", "Next Seed")}</span>
            </button>
          </div>
        </div>

        {mc.insufficientData ? (
          <div
            data-testid="prop-mc-insufficient"
            className="py-5 px-3 text-center rounded-lg border border-dashed border-border text-muted space-y-1"
          >
            <div className="font-semibold text-text">
              {tx(
                `يلزم ${mc.minTradesRequired} صفقات مغلقة حقيقية على الأقل`,
                `At least ${mc.minTradesRequired} real closed trades required`
              )}
            </div>
            <div className="text-[11px] tabular-nums">
              {tx(
                `المرصود حالياً: ${mc.observedTrades} / ${mc.minTradesRequired} — لا يتم توليد صفقات وهمية.`,
                `Observed: ${mc.observedTrades} / ${mc.minTradesRequired} — zero synthetic trades are generated.`
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Probability KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
              <div className="p-2 rounded border border-up/30 bg-up/10">
                <div className="font-sans text-[10px] text-muted">{tx("احتمال النجاح", "Pass Rate")}</div>
                <div dir="ltr" data-testid="prop-mc-pass-rate" className="text-sm font-bold text-up">
                  {mc.passRatePct.toFixed(1)}%
                </div>
              </div>
              <div className="p-2 rounded border border-down/30 bg-down/10">
                <div className="font-sans text-[10px] text-muted">{tx("احتمال الخسارة/المخالفة", "Ruin Rate")}</div>
                <div dir="ltr" data-testid="prop-mc-ruin-rate" className="text-sm font-bold text-down">
                  {mc.ruinRatePct.toFixed(1)}%
                </div>
              </div>
              <div className="p-2 rounded border border-border bg-surface/50">
                <div className="font-sans text-[10px] text-muted">{tx("الوسيط P50", "Median P50")}</div>
                <div dir="ltr" className="text-sm font-bold text-text">
                  ${mc.medianFinalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
              </div>
              <div className="p-2 rounded border border-border bg-surface/50">
                <div className="font-sans text-[10px] text-muted">{tx("تراجع P95", "95% Max DD")}</div>
                <div dir="ltr" className="text-sm font-bold text-down">
                  {mc.worstDrawdownP95Pct.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* 5th / 50th / 95th Percentile Fan Chart (Pure SVG) */}
            {mc.p50Curve.length > 1 && (
              <div dir="ltr" className="rounded border border-border/60 bg-surface/40 p-2">
                {(() => {
                  const targetLvl = activeRules.initialBalance * (1 + activeRules.profitTargetPct / 100);
                  const floorLvl = activeRules.initialBalance * (1 - activeRules.maxDdLimitPct / 100);
                  const mn = Math.min(...mc.p5Curve, floorLvl, activeRules.initialBalance);
                  const mx = Math.max(...mc.p95Curve, targetLvl, mn + 1);
                  const sp = Math.max(1e-6, mx - mn);
                  const n = mc.p50Curve.length - 1;
                  const toX = (i: number) => padX + (i / Math.max(1, n)) * (svgW - padX * 2);
                  const toY = (v: number) => padY + (1 - (v - mn) / sp) * (svgH - padY * 2);

                  const p5Pts = mc.p5Curve.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
                  const p50Pts = mc.p50Curve.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
                  const p95Pts = mc.p95Curve.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(" ");
                  const bandPts = [
                    ...mc.p95Curve.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`),
                    ...[...mc.p5Curve].reverse().map((v, i) => `${toX(n - i).toFixed(1)},${toY(v).toFixed(1)}`),
                  ].join(" ");

                  return (
                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      className="w-full block overflow-visible"
                      style={{ height: `${svgH}px` }}
                      role="img"
                      aria-label={tx("منحنيات مونت كارلو المئوية", "Monte Carlo percentile fan chart")}
                    >
                      <polygon points={bandPts} fill="rgba(124,58,237,0.14)" />
                      <line
                        x1={padX}
                        y1={toY(targetLvl)}
                        x2={svgW - padX}
                        y2={toY(targetLvl)}
                        stroke="#22c55e"
                        strokeDasharray="4 3"
                        strokeWidth="1"
                      />
                      <line
                        x1={padX}
                        y1={toY(floorLvl)}
                        x2={svgW - padX}
                        y2={toY(floorLvl)}
                        stroke="#ef4444"
                        strokeDasharray="4 3"
                        strokeWidth="1"
                      />
                      <polyline fill="none" stroke="#ef4444" strokeWidth="1.2" strokeOpacity="0.85" points={p5Pts} />
                      <polyline fill="none" stroke="#a855f7" strokeWidth="2" points={p50Pts} />
                      <polyline fill="none" stroke="#22c55e" strokeWidth="1.3" strokeOpacity="0.9" points={p95Pts} />
                      <text x={svgW - padX} y={Math.max(9, toY(targetLvl) - 3)} textAnchor="end" fill="#22c55e" fontSize="8.5" className="tabular-nums">
                        {`Target $${Math.round(targetLvl).toLocaleString()}`}
                      </text>
                      <text x={svgW - padX} y={Math.min(svgH - 2, toY(floorLvl) + 9)} textAnchor="end" fill="#ef4444" fontSize="8.5" className="tabular-nums">
                        {`Floor $${Math.round(floorLvl).toLocaleString()}`}
                      </text>
                    </svg>
                  );
                })()}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted mt-1 tabular-nums">
                  <span className="inline-flex items-center gap-2">
                    <span className="text-up">● P95 ${mc.p95FinalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                    <span className="text-accent">● P50 ${mc.medianFinalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                    <span className="text-down">● P5 ${mc.p5FinalEquity.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                  </span>
                  <span>
                    {tx(
                      `يومي: ${mc.dailyBreachRatePct.toFixed(1)}% · أقصى: ${mc.maxDdBreachRatePct.toFixed(1)}% · مهلة: ${mc.timeoutRatePct.toFixed(1)}%`,
                      `Daily: ${mc.dailyBreachRatePct.toFixed(1)}% · Max: ${mc.maxDdBreachRatePct.toFixed(1)}% · Timeout: ${mc.timeoutRatePct.toFixed(1)}%`
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Educational Simulation Disclaimer */}
      <div
        data-testid="prop-educational-disclaimer"
        className="flex items-start gap-2 rounded-lg glass-surface border border-border/70 px-2.5 py-2 text-[11px] text-muted"
      >
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-accent" />
        <p>
          {tx(
            "محاكاة تعليمية لتقييم إدارة المخاطر — لا تمثل تمويلاً فعلياً أو نصيحة مالية.",
            "Educational risk-simulation tool — does not constitute live prop funding or financial advice."
          )}
        </p>
      </div>
    </div>
  );
};
