# Phase B2 Architectural Build Spec — Strategy Tester, Prop Challenge + Monte Carlo, Pine Transpiler & Supabase Sync

**Spec Date:** 2026-12-23  
**Source Audit:** [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md)  
**Scope:** 4 Actionable Items — `G-13` (P0), `G-15` (P1), `G-19` (P1), `G-22` (P1)  
**Cost & Data Policy:** Strictly **$0 recurring infrastructure cost** · **Zero LLM API calls** · **Zero AGPL/proprietary code** · **Zero fake/synthetic trades when trade count < minimum threshold**

---

## Mandatory Guardrails

- **60fps Canvas:** ZERO CSS `backdrop-filter` over the live KLineChart canvas, ZERO `ctx.shadowBlur` loops.
- **Obsidian Liquid Glass:** Strictly use canonical tokens (`glass-app-bg`, `glass-bar`, `glass-panel`, `glass-floating`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`) — zero hardcoded `bg-[#...]`, zero low-opacity dropdowns, zero bright default browser scrollbars.
- **SSR Hydration Safety:** Hydrate `localStorage` / `Date` inside `useEffect`; keep `app/layout.tsx` a Server Component.
- **100% AR (RTL) & EN (LTR) + Dark/Light parity** + `tabular-nums` on all numeric metrics, percentages, and charts.
- **Test safety:** Preserve all existing `data-testid`, `aria-label`, and all 342 existing Vitest tests.

---

## 1. Verified File Map

### 1.1 Existing Files to Edit (Verified in Repo)

| File | Gap ID(s) | Purpose of Edit |
| :--- | :--- | :--- |
| `apps/web/components/scripting/StrategyTesterView.tsx` | `G-13`, `G-15` | Add Long vs. Short side-by-side breakdown table (`All \| Long \| Short`) in Overview tab; add Trade Results PnL % / R-multiple adaptive SVG distribution histogram (with mode toggle and bin-click filter); upgrade Equity tab to render bar-by-bar Buy-and-Hold benchmark curve + Alpha / Outperformance badges when `candles` are supplied; upgrade Monte Carlo tab to embed Prop-Firm preset selector + seeded Mulberry32 pass/ruin % & 5th/50th/95th percentile curves; preserve clickable Trades Log `onJumpToTime` and all existing `data-testid` / `aria-label` attributes; align styling to Obsidian Liquid Glass tokens + `tabular-nums`. |
| `apps/web/components/chart/StrategyEquityDock.tsx` | `G-13` | Add compact Long/Short count & WR pill and Buy-and-Hold Alpha badge to the docked strategy header bar; render dashed Buy-and-Hold reference line inside the docked SVG equity sparkline using `tabular-nums`; preserve `data-testid="chart-strategy-bar"`, `toggle-strategy-markers`, `toggle-strategy-equity`, and `chart-strategy-equity-dock`. |
| `apps/web/lib/paper-trading.ts` | `G-15` | Extend `runMonteCarlo` with an optional 5th `options?: MonteCarloOptions` parameter (`seed`, `targetPct`, `maxDdPct`, `dailyDdPct`, `trailingDd`) and optional extended fields on `MonteCarloSummary` (`passRatePct?`, `ruinRatePct?`, `p5Curve?`, `p50Curve?`, `p95Curve?`, `insufficientData?`) while keeping existing 4-arg callers and tests 100% backwards-compatible. |
| `apps/web/app/challenges/page.tsx` | `G-15` | Upgrade the `funded` tab to mount `<PropChallengeSimulator />` with selectable presets (`2-Step Standard`, `1-Step Trailing`, `Custom`), live UTC daily drawdown & trailing/static max drawdown progress meters, min trading days tracker, seeded Monte Carlo pass/ruin panel, and clear educational simulation notice; keep existing server-backed `$100k` funded run endpoints working seamlessly. |
| `apps/api/main.py` | `G-15` | Backwards-compatibly accept optional `rules` payload (`initial_balance`, `profit_target_pct`, `daily_dd_pct`, `max_dd_pct`, `dd_mode`, `min_trading_days`) on `POST /api/v1/challenges/funded` inside existing `challenge_runs.state_json` (zero schema breaking change) and enforce UTC-day daily drawdown reset + trailing/static watermark + min trading days on `PATCH /api/v1/challenges/funded`. |
| `apps/web/components/scripting/ScriptEditor.tsx` | `G-19` | Add an `"استيراد Pine" / "Import Pine"` toolbar button (next to Wizard/Examples) opening `<PineImportModal />`; on confirm, load translated `MersadScript` into `source`, update `title`, `isOverlay`, `scriptKind`, set `language = "mersadscript"`, and display a toast summarizing coverage % and warning count. |
| `apps/web/lib/stores/indicator-store.ts` | `G-22` | Add optional `updatedAt?: number` and `deletedAt?: number` fields to `IndicatorTemplate` (stamping `updatedAt: Date.now()` on `saveIndicatorTemplate`, and tracking tombstones cleanly via `mergeTemplatesById` without breaking existing `IndicatorTemplate` callers or tests). |
| `apps/web/lib/stores/drawing-store.ts` | `G-22` | Add optional `updatedAt?: number` and `deletedAt?: number` fields to `DrawingTemplate` (stamping `updatedAt: Date.now()` on `saveDrawingTemplate`). |
| `apps/web/lib/stores/journal-store.ts` | `G-22` | Add `updatedAt` timestamps on manual entries (`JournalTradeEntry.updatedAt?: number`), tombstone map `deletedManualIds: Record<string, number>` in `JournalPersistenceEnvelopeV1`, `exportEnvelope()` and `mergeRemoteEnvelope(remote)` actions, and a `onMutation` subscription hook for debounced Supabase sync. |
| `apps/web/lib/trade-journal.ts` | `G-22` | Add optional `updatedAt?: number` to `JournalTradeEntry` and optional `deletedManualIds?: Record<string, number>` to `JournalPersistenceEnvelopeV1` (backwards-compatible with existing `mersadx:journal:v1` payloads). |
| `apps/web/lib/supabase.ts` | `G-22` | Add optional `journal_data_json?: Record<string, any>` to `UserPreferencesRow`; upgrade `saveUserPreferences` with graceful pre-migration error handling (`42703` undefined column / `42P01` undefined table) that retries once without `journal_data_json` and caches a session flag so zero console errors or crashes occur before migration deployment. |
| `apps/web/lib/store.tsx` | `G-22` | Replace blind overwrite of `drawingTemplates` & `indicatorTemplates` on cloud login hydration (lines 1694–1699) with conflict-safe `mergeTemplatesById(local, remote)` + `useJournalStore.getState().mergeRemoteEnvelope(prefs.journal_data_json)`; add a debounced (`1500ms`) cloud upsert effect when `indicatorTemplates`, `drawingTemplates`, or `useJournalStore` mutate (authenticated + hydrated only) and include `journal_data_json` in `forceCloudSync`. |

### 1.2 New Files to Create

| File | Gap ID(s) | Responsibility |
| :--- | :--- | :--- |
| `apps/web/lib/strategy-analytics.ts` | `G-13` | Pure-TS analytics helpers: `computeLongShortBreakdown`, `computeTradeDistributionHistogram`, and `computeBuyAndHoldBenchmark` operating strictly on existing `StrategyReport` / `StrategyTrade` / `Candle` types. |
| `apps/web/components/scripting/TradeDistributionHistogram.tsx` | `G-13` | Pure SVG adaptive PnL % / R-multiple distribution histogram with zero-line reference, positive/negative bars, hover summary readout, `tabular-nums`, RTL/LTR + Dark/Light parity, and optional bin-click filter callback. |
| `apps/web/lib/prop-challenge.ts` | `G-15` | Pure-TS Prop-Firm Challenge engine & deterministic seeded Mulberry32 Monte Carlo simulator: `PROP_CHALLENGE_PRESETS`, `utcDayKey`, `createPropChallengeState`, `stepPropChallengeBar`, `evaluatePropRules`, `mulberry32`, and `runPropMonteCarlo`. |
| `apps/web/components/challenges/PropChallengeSimulator.tsx` | `G-15` | Interactive Prop-Firm rule preset selector, live Daily UTC DD / Trailing-or-Static Max DD / Profit Target / Min Trading Days HUD, SVG 5th/50th/95th percentile Monte Carlo fan chart, pass/ruin probability KPI cards, seed input, and educational simulation disclaimer. |
| `apps/web/lib/scripting/pine-transpiler.ts` | `G-19` | Pure client-side deterministic Pine Script v5/v6 → `MersadScript` transpiler (`transpilePineToMersadScript`) returning `{ code, title, kind, overlay, warnings, unsupportedLines, coveragePct, stats }`. Zero LLM calls, zero external AGPL dependencies. |
| `apps/web/components/scripting/PineImportModal.tsx` | `G-19` | Bilingual Obsidian Liquid Glass modal integrated into `ScriptEditor`: paste or upload `.pine` file, live side-by-side preview of transpiled `MersadScript`, live `check()` validation badge, coverage % pill, line-numbered warnings list, and one-click Insert. |
| `apps/web/lib/cloud-sync-merge.ts` | `G-22` | Pure-TS conflict-safe Last-Write-Wins (`updatedAt`) merge & tombstone pruning utilities: `mergeTemplatesById`, `mergeJournalEnvelopes`, and `isSchemaMissingError` guard for graceful pre-migration fallback. |
| `infra/supabase/migrations/20261223000013_templates_journal_sync.sql` | `G-22` | Idempotent SQL migration adding `journal_data_json jsonb not null default '{}'::jsonb` to `public.user_preferences` (reusing existing `user_preferences_all_own` RLS policy). |
| `apps/web/tests/phase-b2-strategy-tester.test.tsx` | `G-13` | Unit + component tests for `strategy-analytics.ts`, Long/Short breakdown table, PnL/R histogram, Buy-and-Hold benchmark, and `StrategyTesterView` / `StrategyEquityDock` integration. |
| `apps/web/tests/phase-b2-prop-challenge.test.tsx` | `G-15` | Unit + component tests for UTC-day boundary DD reset, trailing vs. static max DD watermark, min trading days gate, deterministic Mulberry32 seeded Monte Carlo, minimum trade guard, and `PropChallengeSimulator`. |
| `apps/web/tests/phase-b2-pine-transpiler.test.tsx` | `G-19` | Unit + integration tests validating Pine v5/v6 constructs (`indicator`, `strategy`, `input.*`, `ta.*`, `close[1]`, ternary, `if/else`, `plot`, `hline`, `plotshape`, `barcolor`/`bgcolor`, `strategy.entry`/`close`, `supertrend`, unsupported warnings) directly through MersadScript's `parse()` + `check()`. |
| `apps/web/tests/phase-b2-cloud-sync.test.ts` | `G-22` | Unit tests for `mergeTemplatesById` (LWW, tombstones, cap), `mergeJournalEnvelopes` (manual entries + per-order overrides), `useJournalStore` remote merge, and `saveUserPreferences` pre-migration `42703` fallback + offline `localStorage` fallback. |

---

## 2. Per-Item Technical Design

---

### 2.1 `G-13` — Strategy Tester UI Upgrades (Long vs. Short Breakdown, PnL/R Histogram, Buy-and-Hold Benchmark)

#### Verified Existing Baseline
- `apps/web/lib/scripting/mersadscript/evaluator.ts:101-139` defines `StrategyTrade` and `StrategyReport`:
  - `StrategyTrade`: `{ side: "buy" | "sell"; entryTime: number; entryPrice: number; exitTime: number; exitPrice: number; pnl: number; pnlPct: number; barsHeld?: number; reason?: "signal" | "stop" | "target" | "exit" | "end" }`
  - `StrategyReport`: already contains `trades`, `totalTrades`, `winRate`, `profitFactor`, `netProfit`, `netProfitPct`, `maxDrawdownPct`, `equityCurve`, `sharpeRatio`, `sortinoRatio`, `calmarRatio`, `maxConsecutiveWins`, `maxConsecutiveLosses`, `avgBarsInTrade`, `buyHoldReturnPct`, `monthlyReturns`, `expectancy`, `avgWin`, `avgLoss`, `longTrades`, `longWinRate`, `shortTrades`, `shortWinRate`, `totalFees`.
- `StrategyTesterView.tsx` currently displays only aggregate cards (lines 222–264) and draws Buy & Hold as a straight diagonal line from `(eq0)` to `(eq0 * (1 + buyHoldReturnPct/100))` (lines 310–313).
- `StrategyEquityDock.tsx` displays only aggregate `netProfitPct`, `totalTrades`, `winRate`, `maxDrawdownPct`, and a single equity polyline.
- **Zero breaking changes:** We do NOT alter `StrategyReport` or `StrategyTrade` in `evaluator.ts`; all new breakdowns derive purely from `StrategyReport` + optional `candles`.

#### Pure-TS Helpers (`apps/web/lib/strategy-analytics.ts`)

```ts
import type { Candle, StrategyReport, StrategyTrade } from "@/lib/scripting/mersadscript/evaluator";

export interface SideBreakdownMetrics {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;          // 0..100
  netProfit: number;        // $
  netProfitPct: number;     // % of initialCapital
  grossProfit: number;      // $
  grossLoss: number;        // $ (positive magnitude)
  profitFactor: number;     // grossProfit / grossLoss (99.99 cap if grossLoss === 0 && grossProfit > 0; 0 if no wins)
  avgWin: number;           // $
  avgLoss: number;          // $ (negative or 0)
  maxDrawdownPct: number;   // % peak-to-trough on side-isolated equity curve
  expectancy: number;       // (WR * avgWin) + ((1 - WR) * avgLoss) in $
  avgBarsHeld: number;
}

export interface LongShortBreakdown {
  all: SideBreakdownMetrics;
  long: SideBreakdownMetrics;
  short: SideBreakdownMetrics;
}

export type HistogramMode = "pnlPct" | "rMultiple";

export interface HistogramBin {
  index: number;
  min: number;              // inclusive lower bound
  max: number;              // exclusive upper bound (inclusive on last bin)
  label: string;            // e.g. "+1.0%..+2.0%" or "-1.0R..0.0R"
  count: number;
  pctOfTrades: number;      // 0..100
  isPositive: boolean;      // midpoint >= 0
  tradeIndices: number[];   // indices into StrategyReport.trades for click-filter
}

export interface TradeDistributionHistogramData {
  mode: HistogramMode;
  bins: HistogramBin[];
  totalTrades: number;
  mean: number;
  median: number;
  stdDev: number;
  maxBinCount: number;
  zeroBinPositionPct: number; // 0..100 x-position for dashed 0-line
  rUnitBasis: "avgLoss" | "fallback1Pct";
}

export interface BuyHoldBenchmarkData {
  buyHoldCurve: number[];       // aligned to strategy.equityCurve.length (true candle-derived when candles provided, else linear fallback)
  buyHoldReturnPct: number;
  strategyReturnPct: number;
  alphaPct: number;             // strategyReturnPct - buyHoldReturnPct
  buyHoldMaxDrawdownPct: number;
  outperforms: boolean;
  isExactCurve: boolean;        // true when computed from candles[]
}

export function computeLongShortBreakdown(
  report: StrategyReport,
  initialCapital?: number
): LongShortBreakdown;

export function computeTradeDistributionHistogram(
  trades: readonly StrategyTrade[],
  mode: HistogramMode,
  maxBins?: number
): TradeDistributionHistogramData;

export function computeBuyAndHoldBenchmark(
  report: StrategyReport,
  candles?: readonly Candle[]
): BuyHoldBenchmarkData;
```

#### Exact Math & Edge Cases
1. **Side-Isolated Max Drawdown (`Long` / `Short`):**
   - Start from `base = initialCapital ?? Math.max(100, report.equityCurve[0] ?? 10000)`.
   - Replay only `side === "buy"` (for Long) or `side === "sell"` (for Short) trades chronologically: `eq += tr.pnl`, `peak = Math.max(peak, eq)`, `dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0`.
   - For `All`, `maxDrawdownPct` uses `report.maxDrawdownPct` when `report.equityCurve.length > 1` so it matches the headline KPI verbatim.
   - When `short.trades === 0`, all Short metrics return `0` and the UI displays `"—"` instead of `NaN` or `Infinity`.
2. **Adaptive Histogram Bucketing (`computeTradeDistributionHistogram`):**
   - Values:
     - `pnlPct` mode: `trades.map(t => t.pnlPct)`.
     - `rMultiple` mode: `StrategyTrade` does not store a per-trade SL, so define a transparent deterministic 1R unit: `avgLossAbs = mean(|tr.pnl| for tr.pnl < 0)`. If there are losing trades (`avgLossAbs > 0`), `r_i = tr.pnl / avgLossAbs` (`rUnitBasis = "avgLoss"`). If all trades are winners (`avgLossAbs === 0`), fallback to `1R = 1%` (`r_i = tr.pnlPct / 1.0`, `rUnitBasis = "fallback1Pct"`).
   - Bin count: Sturges rule `k = clamp(Math.ceil(Math.log2(n) + 1), 7, maxBins ?? 15)`.
   - If `n === 0`: return `{ bins: [], totalTrades: 0, ... }` and render an honest empty state.
   - If all values are identical (`min === max`): produce 1 centered bin `[v - 0.5, v + 0.5]` so division by zero never occurs.
   - Zero-aligned edges: expand `[minVal, maxVal]` symmetrically or snap step `w` to nice increments (`0.25, 0.5, 1, 2, 5, 10`) so `0` falls cleanly on a bin boundary whenever `minVal < 0 < maxVal`.
3. **True Buy-and-Hold Benchmark (`computeBuyAndHoldBenchmark`):**
   - When `candles && candles.length >= 2`: compute `bhEq[i] = eq0 * (candles[i].close / candles[0].close)` and resample/align to `report.equityCurve.length` points; compute `buyHoldMaxDrawdownPct` across the candle close series; compute `alphaPct = Number((report.netProfitPct - buyHoldReturnPct).toFixed(2))`.
   - When `candles` is omitted or `< 2`: gracefully fall back to the 2-point linear interpolation from `eq0` to `eq0 * (1 + report.buyHoldReturnPct / 100)` with `isExactCurve: false`.

#### UI Wiring, Liquid Glass & RTL/Light Parity
- **`StrategyTesterView.tsx`:**
  - **Overview tab:** Below the KPI grid, render the compact **Long vs. Short Breakdown Table** (`data-testid="strategy-ls-breakdown"`) with columns: Metric | All | Long | Short, styled with `glass-surface`, `tabular-nums`, green/red semantic tokens (`text-up` / `text-down`), and full AR/EN headers (`الكل / شراء / بيع`).
  - **Overview tab (or sub-section right below L/S table):** Render `<TradeDistributionHistogram />` (`data-testid="strategy-trade-histogram"`) with toggle chips (`glass-chip` / `glass-chip-active`) for `PnL %` vs. `R-Multiple`. Clicking a bin sets an optional `selectedBinTradeIndices` filter and switches to the `trades` tab (with a clear-filter chip) while preserving `onJumpToTime(tr.entryTime)` on every trade row!
  - **Equity tab:** Render the aligned Buy-and-Hold polyline (`strokeDasharray="4 3"`) + Strategy polyline + Alpha badge (`Alpha: +X.XX%` in `tabular-nums`, `text-up` if `outperforms` else `text-down`) + B&H Max DD comparison.
- **`StrategyEquityDock.tsx`:**
  - In the header strip, append compact `L: X / S: Y` and `vs B&H: +/-X.X%` badges (`tabular-nums`).
  - Inside the docked SVG sparkline, overlay the subtle dashed B&H benchmark line (linear fallback using `strategy.buyHoldReturnPct`) so traders immediately see benchmark outperformance without opening the full tester.
- **RTL & Light Mode:** Wrap SVGs in `dir="ltr"` with `tabular-nums` on all numeric labels; keep table text logical (`text-start` / `text-end`); never use hardcoded dark hex backgrounds (`bg-[#...]`), only `glass-surface` / `glass-panel` / `border-border` / `text-text` / `text-muted`.

---

### 2.2 `G-15` — Prop-Firm / Funded-Account Challenge Simulator + Seeded Monte Carlo

#### Verified Existing Baseline (Upgrade, Do Not Duplicate)
- `apps/api/main.py:2741-3015` persists funded runs in Supabase `challenge_runs` (`state_json` JSONB), currently hardcoded to `$100,000`, static `-4%` (`equity <= 96000`), `+8%` target (`equity >= 108000`), with no daily UTC loss limit, no trailing DD, and no min trading days.
- `apps/web/app/challenges/page.tsx:780-950` renders the `funded` tab tied to `/api/v1/challenges/funded`.
- `apps/web/lib/paper-trading.ts:395-492` exports `runMonteCarlo(closedOrders, initialBalance, riskFraction = 0.01, runs = 1000)` using a fixed LCG (`seed = 1337`) without target/ruin rules, daily UTC limits, or percentile equity curves.

#### Pure-TS Engine (`apps/web/lib/prop-challenge.ts`)

```ts
export type PropPresetId = "two_step_p1" | "two_step_p2" | "one_step_trailing" | "custom";
export type DrawdownMode = "static" | "trailing";

export interface PropChallengeRules {
  presetId: PropPresetId;
  labelAr: string;
  labelEn: string;
  initialBalance: number;         // e.g. 100_000
  profitTargetPct: number;        // e.g. 8 (Phase 1) or 5 (Phase 2) or 10 (1-Step)
  dailyDdLimitPct: number;        // e.g. 5 or 4 (resets at 00:00 UTC)
  maxDdLimitPct: number;          // e.g. 10 (static) or 6 (trailing)
  drawdownMode: DrawdownMode;     // "static" | "trailing"
  lockTrailingAtInitial: boolean; // standard prop rule: trailing floor locks at initialBalance once profit >= maxDdLimitPct
  minTradingDays: number;         // e.g. 4 or 3 (distinct UTC days with >=1 trade)
  tradesPerDayEstimate?: number;  // used in Monte Carlo to group resampled trades into UTC days (default 2)
}

export const PROP_CHALLENGE_PRESETS: Record<Exclude<PropPresetId, "custom">, PropChallengeRules> = {
  two_step_p1: {
    presetId: "two_step_p1",
    labelAr: "مرحلتين — المرحلة 1 (8% / يومي 5% / ثابت 10%)",
    labelEn: "2-Step Standard — Phase 1 (8% Target · 5% Daily · 10% Static)",
    initialBalance: 100_000,
    profitTargetPct: 8,
    dailyDdLimitPct: 5,
    maxDdLimitPct: 10,
    drawdownMode: "static",
    lockTrailingAtInitial: true,
    minTradingDays: 4,
    tradesPerDayEstimate: 2,
  },
  two_step_p2: {
    presetId: "two_step_p2",
    labelAr: "مرحلتين — المرحلة 2 (5% / يومي 5% / ثابت 10%)",
    labelEn: "2-Step Standard — Phase 2 (5% Target · 5% Daily · 10% Static)",
    initialBalance: 100_000,
    profitTargetPct: 5,
    dailyDdLimitPct: 5,
    maxDdLimitPct: 10,
    drawdownMode: "static",
    lockTrailingAtInitial: true,
    minTradingDays: 4,
    tradesPerDayEstimate: 2,
  },
  one_step_trailing: {
    presetId: "one_step_trailing",
    labelAr: "مرحلة واحدة متحرك (10% / يومي 4% / متحرك 6%)",
    labelEn: "1-Step Trailing (10% Target · 4% Daily · 6% Trailing)",
    initialBalance: 100_000,
    profitTargetPct: 10,
    dailyDdLimitPct: 4,
    maxDdLimitPct: 6,
    drawdownMode: "trailing",
    lockTrailingAtInitial: true,
    minTradingDays: 3,
    tradesPerDayEstimate: 2,
  },
};

export type PropChallengeStatus =
  | "active"
  | "target_reached_waiting_days"
  | "passed"
  | "breached_daily_dd"
  | "breached_max_dd";

export interface PropChallengeLiveState {
  rules: PropChallengeRules;
  status: PropChallengeStatus;
  balance: number;                // realized closed balance
  equity: number;                 // balance + unrealized PnL
  highWaterMark: number;          // peak equity for trailing DD
  currentUtcDay: string;          // "YYYY-MM-DD"
  dayStartBaseline: number;       // max(balance, equity) at UTC 00:00 rollover
  dailyLossFloor: number;         // dayStartBaseline * (1 - dailyDdLimitPct / 100)
  maxDrawdownFloor: number;       // static or trailing floor
  profitTargetLevel: number;      // initialBalance * (1 + profitTargetPct / 100)
  dailyDdUsedPct: number;         // 0..100+ (% of allowed daily loss consumed)
  maxDdUsedPct: number;           // 0..100+ (% of allowed max loss consumed)
  profitProgressPct: number;      // 0..100+ (% of target achieved)
  tradingDaysUtc: string[];       // sorted unique YYYY-MM-DD days with >= 1 trade
  breachReason?: string;
}

export interface PropMonteCarloInput {
  tradeReturnsPct: number[];      // closed trade % returns (or R * riskPct)
  rules: PropChallengeRules;
  runs?: number;                  // default 1000 (clamped 100..5000)
  maxTradesPerRun?: number;       // default 80 (clamped 20..200)
  seed?: number;                  // default 42 (Mulberry32 deterministic seed)
  minTradesRequired?: number;     // default 5 — zero fake trades below threshold
}

export interface PropMonteCarloResult {
  insufficientData: boolean;
  minTradesRequired: number;
  observedTrades: number;
  seed: number;
  runs: number;
  tradesPerRun: number;
  passRatePct: number;            // % of runs passing target + min days before any DD breach
  ruinRatePct: number;            // % of runs breaching daily or max DD
  dailyBreachRatePct: number;     // % breached specifically by daily UTC DD
  maxDdBreachRatePct: number;     // % breached specifically by max/trailing DD
  timeoutRatePct: number;         // % neither passed nor breached within maxTradesPerRun
  medianFinalEquity: number;
  p5FinalEquity: number;
  p95FinalEquity: number;
  worstDrawdownP95Pct: number;
  medianTradesToPass: number | null;
  p5Curve: number[];              // length = tradesPerRun + 1 (5th percentile at each step)
  p50Curve: number[];             // length = tradesPerRun + 1 (50th percentile at each step)
  p95Curve: number[];             // length = tradesPerRun + 1 (95th percentile at each step)
}
```

#### Exact Mathematical Rules
1. **UTC-Day Boundary Reset Math:**
   - `export function utcDayKey(timestampMs: number): string { return new Date(timestampMs).toISOString().slice(0, 10); }`
   - Whenever an incoming bar or trade has `utcDayKey(tsMs) !== state.currentUtcDay`:
     - `currentUtcDay = utcDayKey(tsMs)`
     - `dayStartBaseline = Math.max(state.balance, state.equity)` (industry-standard prop-firm rule: daily drawdown is measured from the higher of start-of-day balance or equity at `00:00 UTC`).
     - `dailyLossFloor = round2(dayStartBaseline * (1 - rules.dailyDdLimitPct / 100))`.
   - On every bar / equity update (including intraday worst-case equity `intradayMinEquity` computed from bar `low` for longs or `high` for shorts):
     - If `intradayMinEquity <= dailyLossFloor`, immediately transition to `"breached_daily_dd"`.
2. **Trailing vs. Static Max Drawdown Watermark:**
   - `static`:
     - `maxDrawdownFloor = round2(rules.initialBalance * (1 - rules.maxDdLimitPct / 100))` (never moves).
   - `trailing`:
     - `highWaterMark = Math.max(state.highWaterMark, equity)`
     - `rawFloor = highWaterMark * (1 - rules.maxDdLimitPct / 100)`
     - `maxDrawdownFloor = round2(rules.lockTrailingAtInitial ? Math.min(rules.initialBalance, rawFloor) : rawFloor)`
   - If `intradayMinEquity <= maxDrawdownFloor`, immediately transition to `"breached_max_dd"`.
3. **Profit Target & Min Trading Days Rule:**
   - Record `utcDayKey(tradeTs)` into `tradingDaysUtc` (unique set) whenever a trade is opened or closed.
   - If `equity >= profitTargetLevel` and not breached:
     - If `tradingDaysUtc.length >= rules.minTradingDays`: status = `"passed"`.
     - Else: status = `"target_reached_waiting_days"` (displays `"الهدف تحقق — بانتظار إكمال أيام التداول" / "Target hit — complete remaining min trading days"`).
4. **Deterministic Seeded PRNG (Mulberry32) for Monte Carlo:**
   ```ts
   export function mulberry32(seed: number): () => number {
     let a = seed >>> 0;
     return () => {
       a = (a + 0x6d2b79f5) >>> 0;
       let t = Math.imul(a ^ (a >>> 15), 1 | a);
       t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
       return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
     };
   }
   ```
   - **Minimum Trade Threshold Guard:** If `tradeReturnsPct.length < (minTradesRequired ?? 5)`, return `insufficientData: true` with empty curves and zeroed rates — **NEVER** generate synthetic/fake trades.
   - **Per-Run Resampling:**
     - Group every `k = Math.max(1, Math.round(rules.tradesPerDayEstimate ?? 2))` resampled trades into 1 simulated UTC day.
     - At the start of each simulated UTC day (`step % k === 0`), reset `dayStart = eq`, `dailyFloor = dayStart * (1 - dailyDdLimitPct / 100)`.
     - Apply sampled return `eq = Math.max(0, eq * (1 + sampledReturnPct / 100))`, update `highWaterMark` and `maxDrawdownFloor`.
     - Check daily breach → max DD breach → pass (`eq >= targetLevel && simulatedDays >= minTradingDays`). Once terminated (passed or breached), freeze `eq` for remaining steps so `p5Curve / p50Curve / p95Curve` stay length `tradesPerRun + 1` and reflect terminal outcomes accurately.
   - **Performance:** `1000` runs × `80` trades = `80,000` scalar ops (~`2–4ms` synchronously in V8; zero UI freeze). Provide an optional `runPropMonteCarloAsync` chunked wrapper (`250` runs per `requestAnimationFrame` yield) if a caller ever requests `> 1500` runs.
5. **Backend Compatibility (`apps/api/main.py`):**
   - `FundedStartRequest` adds optional `rules: Optional[Dict[str, Any]] = None` (validated with safe bounds: `initial_balance` `10_000..500_000`, `profit_target_pct` `1..50`, `daily_dd_pct` `1..25`, `max_dd_pct` `2..50`, `drawdown_mode` `"static" | "trailing"`, `min_trading_days` `0..30`).
   - Persist `rules`, `current_utc_day`, `day_start_baseline`, `trading_days_utc` inside existing `challenge_runs.state_json` (no DB migration required!). Default to legacy `$100k / 8% / 4% static / 0 min days` when `rules` is omitted so existing clients/tests behave identically.
6. **Educational Simulation Copy:**
   - Display a subtle bilingual banner in `PropChallengeSimulator`: `"محاكاة تعليمية لتقييم إدارة المخاطر — لا تمثل تمويلاً فعلياً أو نصيحة مالية."` / `"Educational risk-simulation tool — does not constitute live prop funding or financial advice."`

---

### 2.3 `G-19` — Deterministic Offline Pine Script v5/v6 → `MersadScript` Transpiler / Importer

#### Verified `MersadScript` Target Grammar & Builtins (Audited in `lexer.ts`, `parser.ts`, `check.ts`, `evaluator.ts`)
Every emitted construct MUST pass `parse(code)` and `check(ast)` with **zero errors**:
- **Headers (`parser.ts:387-424`):**
  - `indicator "Title" overlay` or `indicator "Title" pane`
  - `strategy "Title" overlay` (plus optional `option capital = 10000`, `option fee = 0.05`, `option size = 100`, `option shorts = true`)
- **Inputs (`parser.ts:624-878`):**
  - Numeric: `input len = 14 "Length" (1..500)`
  - Boolean: `input show_ma = true "Show MA"`
  - Color: `input color line_col = blue "Line Color"`
  - Options: `input ma_type ("EMA", "SMA") = "EMA"`
- **Variables & State (`parser.ts:1147-1180`, `518-532`):**
  - New var: `let x = expr`
  - Tuple destructuring: `let [a, b, c] = macd(close, 12, 26, 9)` (verified `parser.ts:1150`)
  - Persistent bar-to-bar var (`var` in Pine): `keep x = 0`
  - Reassignment (`:=` in Pine): `x = expr`
- **Expressions (`parser.ts:1194-1290`):**
  - Series indexing: `close[1]`, `rsi_val[2]` (native!)
  - Ternary: `cond ? a : b` (native!)
  - Logical: `and`, `or`, `not` (lexer also maps `&&`→`AND`, `||`→`OR`, `!`→`NOT`, but emit clean `and`/`or`/`not`)
  - Conditionals: `if cond then\n  ...\nelif cond2 then\n  ...\nelse\n  ...\nend`
- **Verified Builtins (`check.ts:154-275`, `evaluator.ts:923-1135`):**
  - `sma(src, len)`, `ema(src, len)`, `smooth(src, len)` (Wilder RMA), `wma(src, len)`, `hma(src, len)`, `vwap()`
  - `rsi(src, len)`, `atr(len)`, `true_range()`, `obv()`, `cci(len)`, `mfi(len)`, `willr(len)`
  - `macd(src, fast, slow, sig)` → returns **`[macdLine, signalLine, histLine]`** (same order as Pine!)
  - `bands(src, len, mult)` → returns **`[upper, middle, lower]`** (**CRITICAL:** Pine `ta.bb` returns `[middle, upper, lower]`, so transpiler MUST reorder tuple variables!)
  - `highest(src, len)`, `lowest(src, len)`, `stdev(src, len)`, `sum(src, len)`, `change(src)`, `roc(src, len)`
  - `crossup(a, b)`, `crossdown(a, b)`, `rising(src, len)`, `falling(src, len)`, `bars_since(cond)`, `nz(x, y)`, `na(x)`
  - Math: `abs`, `floor`, `ceil`, `sqrt`, `log`, `exp`, `sign`, `round`, `pow`, `min`, `max`, `clamp`, `fade(color, alpha)`
- **Plotting, Visuals & Strategy Statements (`parser.ts:880-975`, `496-515`):**
  - `draw expr name "Title" color blue width 2` (optional `style dashed` / `style histogram`)
  - `level 70 name "OB" color red dashed`
  - `mark below "▲" color green` / `mark above "▼" color red`
  - `paint colorExpr` (paints candle color)
  - `alert "Message"`
  - `buy`, `sell`, `close_pos`, `exit`, `stop priceExpr`, `target priceExpr`

#### Transpiler Architecture (`apps/web/lib/scripting/pine-transpiler.ts`)

```ts
export type PineWarningSeverity = "warning" | "info";

export interface PineTranspileWarning {
  line: number;            // 1-indexed original Pine line
  code: string;            // e.g. "UNSUPPORTED_REQUEST_SECURITY", "UNSUPPORTED_MATRIX", "BGCOLOR_MAPPED_TO_PAINT"
  severity: PineWarningSeverity;
  feature: string;         // e.g. "request.security"
  messageAr: string;
  messageEn: string;
  originalLine: string;
}

export interface PineTranspileResult {
  code: string;
  title: string;
  kind: "indicator" | "strategy";
  overlay: boolean;
  warnings: PineTranspileWarning[];
  unsupportedLines: number[];
  coveragePct: number;     // 0..100 (translated executable lines / total executable lines)
  stats: {
    totalLines: number;
    translatedLines: number;
    unsupportedCount: number;
    detectedVersion: 4 | 5 | 6 | null;
  };
}

export function transpilePineToMersadScript(pineSource: string): PineTranspileResult;
```

#### Multi-Stage Deterministic Pipeline
1. **Stage 1 — Pre-pass & Normalization:**
   - Strip UTF-8 BOM, normalize `\r\n` → `\n`.
   - Detect `//@version=5` / `//@version=6` / `//@version=4` pragma (record `detectedVersion`, strip pragma line).
   - Strip `//` line comments (preserving original 1-indexed line mapping for warnings).
   - Join Pine multiline continuations (lines ending in `,`, `(`, `?`, `:`, `+`, `-`, `*`, `/`, `and`, `or`, or next line indented by non-4-multiple continuation spaces inside open parens).
2. **Stage 2 — Indentation Block Framing:**
   - Convert Pine's 4-space / tab indentation blocks (`if`, `else if`, `else`, `for`) into explicit MersadScript `if ... then ... elif ... else ... end` blocks using an indent stack.
   - Track declared identifiers (`declaredVars: Set<string>`, `declaredInputs: Set<string>`) so first assignment emits `let x = ...`, `var x = ...` emits `keep x = ...`, and reassignment `x := ...` emits `x = ...`.
3. **Stage 3 — Statement & Expression Mapping Table:**

| Pine Script v5/v6 Construct | Emitted `MersadScript` (100% Valid) | Notes |
| :--- | :--- | :--- |
| `indicator("RSI", overlay=false)` | `indicator "RSI" pane` | `overlay=true` → `overlay`; default `pane` |
| `strategy("EMA", overlay=true, initial_capital=50000)` | `strategy "EMA" overlay` + `option capital = 50000` | Parses `commission_value` → `option fee` |
| `len = input.int(14, "Length", minval=1, maxval=200)` | `input len = 14 "Length" (1..200)` | Same for `input.float`; `input.bool` → `input x = true "Lbl"`; `input.color` → `input color x = blue "Lbl"`; `input.string("EMA", options=["EMA","SMA"])` → `input x ("EMA", "SMA") = "EMA"` |
| `src = input.source(close, "Source")` | `let src = close` | Emits `info` note (MersadScript uses series directly) |
| `ta.sma(x, n)` / `ta.ema(x, n)` / `ta.wma(x, n)` / `ta.hma(x, n)` | `sma(x, n)` / `ema(x, n)` / `wma(x, n)` / `hma(x, n)` | Direct builtin match |
| `ta.rma(x, n)` | `smooth(x, n)` | Exact Wilder smoothing builtin |
| `ta.rsi(x, n)` / `ta.atr(n)` | `rsi(x, n)` / `atr(n)` | Direct builtin match |
| `[m, s, h] = ta.macd(close, 12, 26, 9)` | `let [m, s, h] = macd(close, 12, 26, 9)` | Exact tuple order `[line, sig, hist]` |
| `[basis, upper, lower] = ta.bb(close, 20, 2)` | `let [upper, basis, lower] = bands(close, 20, 2)` | **Tuple reordered** (`bands` returns `[upper, mid, lower]`) |
| `ta.highest(x, n)` / `ta.highest(n)` | `highest(x, n)` / `highest(high, n)` | 1-arg Pine shorthand fills `high` |
| `ta.lowest(x, n)` / `ta.lowest(n)` | `lowest(x, n)` / `lowest(low, n)` | 1-arg Pine shorthand fills `low` |
| `ta.crossover(a, b)` / `ta.crossunder(a, b)` | `crossup(a, b)` / `crossdown(a, b)` | Direct builtin match |
| `ta.vwap` / `ta.vwap(hlc3)` | `vwap()` | Direct 0-arg builtin |
| `[st, dir] = ta.supertrend(factor, atrLen)` | Deterministic inline expansion using `atr(atrLen)`, `hl2`, `keep _st_up`, `keep _st_dn`, `keep dir`, `if/then/else/end`, `let st = dir < 0 ? _st_up : _st_dn` | 100% valid MersadScript, zero missing builtin! |
| `close[1]` / `cond ? a : b` | `close[1]` / `cond ? a : b` | Native MersadScript syntax |
| `color.green` / `color.new(color.blue, 80)` | `green` / `fade(blue, 0.2)` | Converts Pine transparency `0..100` → opacity `(100-t)/100` |
| `plot(x, title="Fast", color=color.blue, linewidth=2)` | `draw x name "Fast" color blue width 2` | Maps `style=plot.style_histogram` → `style histogram` |
| `hline(70, "OB", color=color.red, linestyle=hline.style_dashed)` | `level 70 name "OB" color red dashed` | Direct level statement |
| `plotshape(cond, location=location.belowbar, color=color.green)` | `if cond then\n  mark below "▲" color green\nend` | `location.abovebar` → `mark above "▼"` |
| `barcolor(expr)` | `paint expr` | Direct bar paint |
| `bgcolor(cond ? color.green : na)` | `if cond then\n  paint fade(green, 0.35)\nend` | Emits `info` warning (`BGCOLOR_MAPPED_TO_PAINT`) |
| `strategy.entry("L", strategy.long)` | `buy` | `strategy.short` → `sell` |
| `strategy.close("L")` / `strategy.close_all()` | `close_pos` | Maps to `CLOSE_POS` token |
| `strategy.exit("X", stop=sl, limit=tp)` | `stop sl` and/or `target tp` | Emits both when both named args present |
| `alertcondition(cond, message="...")` | `if cond then\n  alert "..."\nend` | Direct alert statement |
| **Unsupported:** `request.security*`, `matrix.*`, `table.*`, `array.*`, `map.*`, `polyline.*`, `linefill.*`, `type `, `method `, `import ` | `// [UNSUPPORTED Pine line N] <feature>: <original>` | Pushes structured `PineTranspileWarning` (`severity: "warning"`), appends `N` to `unsupportedLines`, never emits broken syntax |

4. **Stage 4 — Sanitization & Variable Safety:**
   - Guard against reserved MersadScript keywords (`let`, `keep`, `draw`, `level`, `mark`, `buy`, `sell`, `stop`, `target`, `end`) used as Pine variable names by suffixing `_v` consistently across declarations and references.
   - Ensure emitted script always starts with a valid `indicator` or `strategy` header (auto-synthesizing `indicator "Imported Pine Script" overlay` if omitted).
5. **UI Integration (`PineImportModal.tsx` + `ScriptEditor.tsx`):**
   - Modal styled with `glass-floating`, `glass-surface`, `glass-input`, `glass-chip-active`, 100% AR/EN + Dark/Light parity.
   - Live transpilation on paste or `.pine` file upload (debounced `150ms`), running `parse()` + `check()` on the emitted `MersadScript` to display a live green `"Valid MersadScript (0 errors)"` or amber diagnostics badge.
   - Coverage bar (`coveragePct%` in `tabular-nums`) + scrollable list of line-numbered warnings (`Line N: request.security is not supported offline...`).

---

### 2.4 `G-22` — Safe Cross-Device Supabase Sync (`indicatorTemplates`, `drawingTemplates`, `journal-store`)

#### Verified Existing Baseline
- `infra/supabase/migrations/20261207000003_full_sync.sql:129-146` already created `public.user_preferences` with RLS policy `user_preferences_all_own` (`auth.uid() = user_id`) and columns `drawing_templates_json jsonb` and `indicator_templates_json jsonb`.
- `apps/web/lib/store.tsx:1694-1699` already reads `drawing_templates_json` and `indicator_templates_json` on login, **but blindly overwrites** local templates (`setDrawingTemplates(prefs.drawing_templates_json)`) with no `updatedAt` merge, no tombstone protection, no debounced auto-save on template mutation, and no sync for `useJournalStore` (`mersadx:journal:v1`).

#### Idempotent SQL Migration (`infra/supabase/migrations/20261223000013_templates_journal_sync.sql`)
```sql
-- Phase B2 (G-22): Cross-device sync for Trade Journal envelope alongside Indicator & Drawing Templates
-- Idempotent migration; reuses existing user_preferences_all_own RLS policy (auth.uid() = user_id).

alter table public.user_preferences
  add column if not exists journal_data_json jsonb not null default '{}'::jsonb;
```

#### Conflict-Safe Merge Module (`apps/web/lib/cloud-sync-merge.ts`)

```ts
import type { JournalPersistenceEnvelopeV1, JournalTradeEntry } from "@/lib/trade-journal";

export interface SyncableItem {
  id: string;
  updatedAt?: number;
  deletedAt?: number;
}

export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Conflict-safe Last-Write-Wins merge by `id` with tombstone support.
 * - Items without `updatedAt` default to `0` (legacy templates never overwrite timestamped edits).
 * - Tie-breaker on equal `updatedAt`: local item wins (protects active device edits).
 * - If `deletedAt >= active.updatedAt`, item is suppressed (tombstone retained up to TOMBSTONE_TTL_MS).
 */
export function mergeTemplatesById<T extends SyncableItem>(
  local: readonly T[],
  remote: readonly T[],
  options?: { maxItems?: number; nowMs?: number }
): { active: T[]; withTombstones: T[] };

/**
 * Conflict-safe Last-Write-Wins merge for `mersadx:journal:v1`.
 * - `manualEntries`: union by `id`, LWW via `updatedAt ?? closedAt`, respecting `deletedManualIds`.
 * - `overridesByOrderId`: union by `paperOrderId`, LWW via `override.updatedAt`.
 * - `updatedAt`: `Math.max(local.updatedAt, remote.updatedAt)`.
 */
export function mergeJournalEnvelopes(
  local: JournalPersistenceEnvelopeV1,
  remote: Partial<JournalPersistenceEnvelopeV1> | null | undefined,
  nowMs?: number
): JournalPersistenceEnvelopeV1;

/**
 * Detects PostgreSQL missing-column (42703) or missing-table (42P01) / PostgREST PGRST204 errors
 * so pre-migration databases degrade silently without console spam.
 */
export function isSchemaMissingError(error: { code?: string; message?: string } | null | undefined): boolean;
```

#### Sync Lifecycle & Graceful Fallback Guarantees
1. **Unauthenticated / Offline Mode:**
   - `indicatorTemplates` (`mersadx:ind-templates`), `drawingTemplates` (`mersadx:drawTemplates`), and `useJournalStore` (`mersadx:journal:v1`) read/write `localStorage` inside `useEffect` / store actions with zero network calls and zero errors.
2. **Login / Cloud Hydration (`store.tsx`):**
   - After `localHydrated === true` and `fetchUserPreferences(supabase, user.id)` resolves:
     - Merge `drawingTemplates`: `const mergedDraw = mergeTemplatesById(localDraw, prefs.drawing_templates_json, { maxItems: 50 })`.
     - Merge `indicatorTemplates`: `const mergedInd = mergeTemplatesById(localInd, prefs.indicator_templates_json, { maxItems: 20 })`.
     - Merge journal: if `prefs.journal_data_json && prefs.journal_data_json.version === 1`, call `useJournalStore.getState().mergeRemoteEnvelope(prefs.journal_data_json)`.
     - Persist merged state back to both `localStorage` AND schedule a single debounced upsert if local had newer items than remote so the other device receives them immediately.
3. **Debounced Upsert on Mutation:**
   - Maintain a dedicated `1500ms` debounced sync effect watching `indicatorTemplates`, `drawingTemplates`, and `useJournalStore` (`manualEntries`, `overridesByOrderId`, `deletedManualIds`) when `profile?.id && cloudHydratedRef.current`.
   - Upsert only the changed JSONB columns via `saveUserPreferences(supabase, profile.id, { drawing_templates_json, indicator_templates_json, journal_data_json })`.
   - Flush pending debounce timer on `visibilitychange` (`document.visibilityState === "hidden"`) if online.
4. **Pre-Migration Graceful Fallback (`supabase.ts`):**
   - If `saveUserPreferences` receives `isSchemaMissingError(error)` when `journal_data_json` is included:
     - Set module-scoped `journalColumnUnsupported = true`.
     - Immediately retry the upsert *without* `journal_data_json` so `indicator_templates_json` and `drawing_templates_json` still sync cleanly!
     - Never throw, never spam `console.error`, and keep `mersadx:journal:v1` fully functional in `localStorage`.

---

## 3. Atomic Implementation Checklist

> **Execution Strategy Recommendation:** Split Phase B2 into **2 clean, focused implementation threads** to keep diffs tight, context fresh, and verification fast:
> - **B2-Part 1 (`G-13` + `G-15` — Quant Analytics & Prop Monte Carlo):** Tasks 1–8.
> - **B2-Part 2 (`G-19` + `G-22` — Pine Transpiler & Supabase Cloud Sync):** Tasks 9–17.
> *(Both parts are completely independent with zero file overlap except `apps/web/tests/`.)*

### Part 1 — Strategy Tester Upgrades (`G-13`) & Prop Challenge + Monte Carlo (`G-15`)
- [x] **1.** Create `apps/web/lib/strategy-analytics.ts` implementing `computeLongShortBreakdown`, `computeTradeDistributionHistogram`, and `computeBuyAndHoldBenchmark` with zero breaking changes to `StrategyReport`.
- [x] **2.** Create `apps/web/components/scripting/TradeDistributionHistogram.tsx` (pure SVG, `PnL %` / `R-Multiple` toggle, zero-line, bin-click filter, `tabular-nums`, Obsidian Liquid Glass, AR/EN + Dark/Light).
- [x] **3.** Upgrade `apps/web/components/scripting/StrategyTesterView.tsx` to wire the Long vs. Short breakdown table, `<TradeDistributionHistogram />` (with Trades tab bin-filter + `onJumpToTime` preserved), and candle-backed Buy-and-Hold curve + Alpha badge.
- [x] **4.** Upgrade `apps/web/components/chart/StrategyEquityDock.tsx` with compact L/S ratio pill, B&H Alpha badge, and dashed B&H reference line in the docked SVG sparkline.
- [x] **5.** Create `apps/web/lib/prop-challenge.ts` implementing `PROP_CHALLENGE_PRESETS`, `utcDayKey`, UTC-day daily drawdown reset, trailing vs. static max drawdown watermark, min trading days gate, `mulberry32` seeded PRNG, and `runPropMonteCarlo` (with `MIN_MC_TRADES = 5` zero-fake-trades guard).
- [x] **6.** Backwards-compatibly extend `runMonteCarlo` in `apps/web/lib/paper-trading.ts` with optional seeded/prop options, and backwards-compatibly extend `apps/api/main.py` funded challenge endpoints (`state_json.rules`, UTC daily DD, trailing/static DD, min trading days).
- [x] **7.** Create `apps/web/components/challenges/PropChallengeSimulator.tsx` and wire it into `apps/web/app/challenges/page.tsx` (`funded` tab) and `StrategyTesterView.tsx` (`mc` tab) with educational simulation copy and 5th/50th/95th percentile SVG curves.
- [x] **8.** Add `apps/web/tests/phase-b2-strategy-tester.test.tsx` and `apps/web/tests/phase-b2-prop-challenge.test.tsx`, then run `npm run typecheck` and `npx vitest run`.

### Part 2 — Deterministic Pine Transpiler (`G-19`) & Safe Supabase Sync (`G-22`)
- [x] **9.** Create `apps/web/lib/scripting/pine-transpiler.ts` implementing the multi-stage deterministic Pine v5/v6 → `MersadScript` transpiler (`indicator`/`strategy`, `input.*`, `ta.*` incl. `bands` tuple reorder & `supertrend` expansion, `close[1]`, ternary, `if/elif/else/end`, `plot`, `hline`, `plotshape`, `barcolor`/`bgcolor`, `strategy.entry`/`close`/`exit`, structured warnings & `coveragePct`).
- [x] **10.** Create `apps/web/components/scripting/PineImportModal.tsx` (paste / `.pine` upload, live `MersadScript` preview, live `parse()`+`check()` validation badge, coverage % pill, line-numbered warnings list) and wire the `"Import Pine"` button in `apps/web/components/scripting/ScriptEditor.tsx`.
- [x] **11.** Create `infra/supabase/migrations/20261223000013_templates_journal_sync.sql` adding `journal_data_json jsonb not null default '{}'::jsonb` idempotently to `public.user_preferences`.
- [x] **12.** Create `apps/web/lib/cloud-sync-merge.ts` implementing `mergeTemplatesById`, `mergeJournalEnvelopes`, and `isSchemaMissingError`.
- [x] **13.** Add optional `updatedAt`/`deletedAt` timestamps to `IndicatorTemplate` (`indicator-store.ts`), `DrawingTemplate` (`drawing-store.ts`), and `JournalTradeEntry`/`JournalPersistenceEnvelopeV1` (`trade-journal.ts`, `journal-store.ts`) plus `exportEnvelope()` & `mergeRemoteEnvelope()` in `journal-store.ts`.
- [x] **14.** Upgrade `apps/web/lib/supabase.ts` (`UserPreferencesRow.journal_data_json` + graceful `42703`/`42P01` fallback retry without `journal_data_json`).
- [x] **15.** Wire conflict-safe LWW login merge + `1500ms` debounced cloud upsert for `indicatorTemplates`, `drawingTemplates`, and `useJournalStore` in `apps/web/lib/store.tsx` (preserving seamless offline/logged-out `localStorage` operation).
- [x] **16.** Add `apps/web/tests/phase-b2-pine-transpiler.test.tsx` (validating transpiled output through MersadScript's `parse()` + `check()`) and `apps/web/tests/phase-b2-cloud-sync.test.ts`.
- [x] **17.** Run full verification suite (`npm run typecheck`, `npx vitest run`, `npm run build`) and verify zero regressions across all 342+ tests and zero `backdrop-filter` / `ctx.shadowBlur` violations.

---

## 4. Required Unit Tests & Verification Commands

### 4.1 Test Matrix

| Test File | Gap ID | Required Test Cases |
| :--- | :---: | :--- |
| `apps/web/tests/phase-b2-strategy-tester.test.tsx` | `G-13` | 1. `computeLongShortBreakdown` computes exact All / Long / Short trades, win rate, net profit, profit factor, avg win/loss, side-isolated max DD, and expectancy.<br>2. Handles Long-only or Short-only strategies cleanly (`0` trades side shows `0`, no `NaN`/`Infinity`).<br>3. `computeTradeDistributionHistogram` buckets both `pnlPct` and `rMultiple` modes, handles 0 trades & identical-value trades without divide-by-zero, and maps `tradeIndices` accurately.<br>4. `computeBuyAndHoldBenchmark` builds exact bar-by-bar B&H curve when `candles` provided and falls back cleanly when omitted; computes `alphaPct` and `outperforms`.<br>5. `StrategyTesterView` renders `data-testid="strategy-ls-breakdown"` and `data-testid="strategy-trade-histogram"`, switches `PnL %` ↔ `R`, filters trades on bin click, and preserves `onJumpToTime`.<br>6. `StrategyEquityDock` preserves all existing `data-testid`s and displays B&H Alpha + L/S summary. |
| `apps/web/tests/phase-b2-prop-challenge.test.tsx` | `G-15` | 1. **UTC-day boundary reset:** intraday loss breaches daily DD on Day 1; equity drop resets baseline at `00:00 UTC` on Day 2 (`dayStartBaseline = max(balance, equity)`).<br>2. **Static vs. Trailing DD:** static floor stays fixed at `initial * (1 - maxDd%)`; trailing floor ratchets up with new `highWaterMark` and locks at `initialBalance` when `lockTrailingAtInitial = true`.<br>3. **Min trading days:** hitting profit target on Day 1 enters `"target_reached_waiting_days"` and transitions to `"passed"` only after `minTradingDays` distinct UTC days.<br>4. **Deterministic seeded Mulberry32 Monte Carlo:** identical `seed` produces bit-for-bit identical `passRatePct`, `ruinRatePct`, `p5Curve`, `p50Curve`, `p95Curve`; different seeds vary.<br>5. **Minimum trade threshold guard:** `< 5` closed trades returns `insufficientData: true` with zero fake trades.<br>6. `PropChallengeSimulator` renders preset chips, educational disclaimer, and AR/EN labels without crashing. |
| `apps/web/tests/phase-b2-pine-transpiler.test.tsx` | `G-19` | 1. Transpiles Pine v5/v6 EMA Crossover `indicator()` with `input.int`, `ta.ema`, `ta.crossover`, `plot`, `plotshape` → `parse()` + `check()` returns **0 errors**.<br>2. Transpiles RSI + `hline` + `barcolor` + `bgcolor` + `color.new` → `parse()` + `check()` returns **0 errors**.<br>3. Transpiles Bollinger Bands `[basis, upper, lower] = ta.bb(close, 20, 2)` with exact `[upper, basis, lower]` tuple reordering and `ta.macd` → `parse()` + `check()` returns **0 errors**.<br>4. Transpiles `ta.supertrend(3, 10)` into valid `MersadScript` expansion + `close[1]` indexing + ternary `?:` → `parse()` + `check()` returns **0 errors**.<br>5. Transpiles Pine `strategy()` with `strategy.entry(long/short)`, `strategy.close`, `strategy.exit(stop/limit)` → `parse()` + `check()` returns **0 errors**.<br>6. Unsupported constructs (`request.security`, `matrix.new`, `table.new`) emit inline `// [UNSUPPORTED Pine line N]` comments, populate `warnings` + `unsupportedLines`, compute accurate `coveragePct < 100`, and remaining code still passes `parse()` + `check()` with **0 errors**. |
| `apps/web/tests/phase-b2-cloud-sync.test.ts` | `G-22` | 1. `mergeTemplatesById` unions disjoint local & remote templates (never wipes local unsynced items on login), resolves conflicts via higher `updatedAt`, breaks ties in favor of local, and respects `deletedAt` tombstones.<br>2. `mergeJournalEnvelopes` merges `manualEntries` and `overridesByOrderId` via LWW `updatedAt` and preserves `deletedManualIds` tombstones.<br>3. `useJournalStore.mergeRemoteEnvelope` updates state and persists merged `mersadx:journal:v1` to `localStorage`.<br>4. `saveUserPreferences` catches PostgreSQL `42703` (`journal_data_json` missing pre-migration), retries cleanly without `journal_data_json`, returns `true`, and emits zero uncaught errors.<br>5. Unauthenticated / offline mode operates 100% on `localStorage` without calling Supabase. |

### 4.2 Final Verification Commands (Run in `apps/web`)
```powershell
npm run typecheck
npx vitest run
npm run build
```
