import { describe, it, expect } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";

import {
  PROP_CHALLENGE_PRESETS,
  createPropChallengeState,
  mulberry32,
  runPropMonteCarlo,
  stepPropChallengeBar,
  utcDayKey,
} from "@/lib/prop-challenge";
import { runMonteCarlo, type PaperOrder } from "@/lib/paper-trading";
import { PropChallengeSimulator } from "@/components/challenges/PropChallengeSimulator";
import { LocaleProvider } from "@/lib/locale";

const DAY1_10UTC = Date.UTC(2026, 5, 1, 10, 0, 0);
const DAY1_22UTC = Date.UTC(2026, 5, 1, 22, 0, 0);
const DAY2_01UTC = Date.UTC(2026, 5, 2, 1, 0, 0);
const DAY3_01UTC = Date.UTC(2026, 5, 3, 1, 0, 0);
const DAY4_01UTC = Date.UTC(2026, 5, 4, 1, 0, 0);

const SAMPLE_RETURNS = [2.2, -1.0, 1.8, -0.9, 2.5, -1.1, 1.6, 0.8, -0.7, 2.0];

describe("Phase B2 (G-15): Prop-Firm Challenge Engine & Seeded Monte Carlo", () => {
  it("resets daily UTC drawdown baseline at 00:00 UTC rollover and detects intraday breaches", () => {
    const rules = PROP_CHALLENGE_PRESETS.two_step_p1; // $100k, 5% daily, 10% static
    let st = createPropChallengeState(rules, DAY1_10UTC);
    expect(utcDayKey(DAY1_10UTC)).toBe("2026-06-01");
    expect(st.dailyLossFloor).toBe(95_000);

    // Intraday drop stays above 95k -> still active.
    st = stepPropChallengeBar(st, {
      timestampMs: DAY1_22UTC,
      equity: 97_000,
      balance: 97_000,
      hasTrade: true,
    });
    expect(st.status).toBe("active");

    // Day 2 00:00 UTC rollover resets baseline to max(balance, equity) = 97,000 => floor 92,150.
    st = stepPropChallengeBar(st, {
      timestampMs: DAY2_01UTC,
      equity: 94_500,
      balance: 94_500,
    });
    expect(st.currentUtcDay).toBe("2026-06-02");
    expect(st.dayStartBaseline).toBe(97_000);
    expect(st.dailyLossFloor).toBe(92_150);
    expect(st.status).toBe("active");

    // Intraday wick breaches Day 2 daily floor -> immediately breached_daily_dd.
    st = stepPropChallengeBar(st, {
      timestampMs: DAY2_01UTC + 3_600_000,
      equity: 93_000,
      intradayMinEquity: 92_100,
    });
    expect(st.status).toBe("breached_daily_dd");
  });

  it("handles static vs trailing max drawdown watermark and lockTrailingAtInitial", () => {
    // Static: floor never moves from $90,000.
    let staticState = createPropChallengeState(PROP_CHALLENGE_PRESETS.two_step_p1, DAY1_10UTC);
    staticState = stepPropChallengeBar(staticState, {
      timestampMs: DAY1_22UTC,
      equity: 105_000,
      balance: 105_000,
      hasTrade: true,
    });
    expect(staticState.maxDrawdownFloor).toBe(90_000);

    // Trailing: 1-Step has 6% trailing DD, locks at initialBalance ($100,000).
    let trailingState = createPropChallengeState(PROP_CHALLENGE_PRESETS.one_step_trailing, DAY1_10UTC);
    expect(trailingState.maxDrawdownFloor).toBe(94_000);

    trailingState = stepPropChallengeBar(trailingState, {
      timestampMs: DAY1_22UTC,
      equity: 104_000,
      balance: 104_000,
      hasTrade: true,
    });
    // 104,000 * 0.94 = 97,760
    expect(trailingState.highWaterMark).toBe(104_000);
    expect(trailingState.maxDrawdownFloor).toBe(97_760);

    // Advance past 6.4% profit (109,000 * 0.94 = 102,460), locked at 100,000.
    trailingState = stepPropChallengeBar(trailingState, {
      timestampMs: DAY2_01UTC,
      equity: 109_000,
      balance: 109_000,
      hasTrade: true,
    });
    expect(trailingState.maxDrawdownFloor).toBe(100_000);

    // Unlocked trailing keeps moving above initial balance.
    const unlockedRules = {
      ...PROP_CHALLENGE_PRESETS.one_step_trailing,
      lockTrailingAtInitial: false,
    };
    let unlocked = createPropChallengeState(unlockedRules, DAY1_10UTC);
    unlocked = stepPropChallengeBar(unlocked, {
      timestampMs: DAY1_22UTC,
      equity: 109_000,
      balance: 109_000,
    });
    expect(unlocked.maxDrawdownFloor).toBe(102_460);
  });

  it("enforces minimum trading days gate before marking challenge as passed", () => {
    const rules = PROP_CHALLENGE_PRESETS.two_step_p1; // minTradingDays = 4, target = $108,000
    let st = createPropChallengeState(rules, DAY1_10UTC);
    st = stepPropChallengeBar(st, { timestampMs: DAY1_22UTC, equity: 109_000, balance: 109_000, hasTrade: true });
    expect(st.tradingDaysUtc.length).toBe(1);
    expect(st.status).toBe("target_reached_waiting_days");

    st = stepPropChallengeBar(st, { timestampMs: DAY2_01UTC, equity: 109_000, balance: 109_000, hasTrade: true });
    expect(st.status).toBe("target_reached_waiting_days");

    st = stepPropChallengeBar(st, { timestampMs: DAY3_01UTC, equity: 109_000, balance: 109_000, hasTrade: true });
    expect(st.status).toBe("target_reached_waiting_days");

    st = stepPropChallengeBar(st, { timestampMs: DAY4_01UTC, equity: 109_000, balance: 109_000, hasTrade: true });
    expect(st.tradingDaysUtc.length).toBe(4);
    expect(st.status).toBe("passed");
  });

  it("runs deterministic seeded Mulberry32 Monte Carlo (identical seed => identical curves)", () => {
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    expect(r1()).toBe(r2());
    expect(r1()).toBe(r2());

    const runA = runPropMonteCarlo({
      tradeReturnsPct: SAMPLE_RETURNS,
      rules: PROP_CHALLENGE_PRESETS.two_step_p1,
      runs: 400,
      maxTradesPerRun: 50,
      seed: 1234,
    });
    const runB = runPropMonteCarlo({
      tradeReturnsPct: SAMPLE_RETURNS,
      rules: PROP_CHALLENGE_PRESETS.two_step_p1,
      runs: 400,
      maxTradesPerRun: 50,
      seed: 1234,
    });
    const runC = runPropMonteCarlo({
      tradeReturnsPct: SAMPLE_RETURNS,
      rules: PROP_CHALLENGE_PRESETS.two_step_p1,
      runs: 400,
      maxTradesPerRun: 50,
      seed: 9999,
    });

    expect(runA.insufficientData).toBe(false);
    expect(runA.passRatePct).toBe(runB.passRatePct);
    expect(runA.ruinRatePct).toBe(runB.ruinRatePct);
    expect(runA.p5Curve).toEqual(runB.p5Curve);
    expect(runA.p50Curve).toEqual(runB.p50Curve);
    expect(runA.p95Curve).toEqual(runB.p95Curve);
    expect(runA.p50Curve.length).toBe(51);

    // Different seed produces different stochastic curve.
    expect(runA.p50Curve).not.toEqual(runC.p50Curve);
  });

  it("enforces minimum trade threshold guard (< 5 trades) with zero fake trades", () => {
    const res = runPropMonteCarlo({
      tradeReturnsPct: [2.0, -1.0, 1.5, -0.5],
      rules: PROP_CHALLENGE_PRESETS.two_step_p1,
      runs: 500,
      seed: 42,
    });
    expect(res.insufficientData).toBe(true);
    expect(res.observedTrades).toBe(4);
    expect(res.minTradesRequired).toBe(5);
    expect(res.runs).toBe(0);
    expect(res.p5Curve.length).toBe(0);
    expect(res.p50Curve.length).toBe(0);
    expect(res.p95Curve.length).toBe(0);

    // Extended runMonteCarlo enforces explicit minTradesRequired option too.
    const orders: PaperOrder[] = [
      { id: "1", symbol: "BTCUSDT", side: "buy", orderType: "market", qty: 1, entryPrice: 100, exitPrice: 102, realizedPnl: 200, rMultiple: 2, status: "closed", createdAt: 1, closedAt: 2 },
      { id: "2", symbol: "BTCUSDT", side: "buy", orderType: "market", qty: 1, entryPrice: 100, exitPrice: 99, realizedPnl: -100, rMultiple: -1, status: "closed", createdAt: 3, closedAt: 4 },
    ];
    const guarded = runMonteCarlo(orders, 10_000, 0.01, 200, { minTradesRequired: 5, seed: 42 });
    expect(guarded.insufficientData).toBe(true);
    expect(guarded.runs).toBe(0);

    // Legacy 4-arg call stays backwards-compatible.
    const legacy = runMonteCarlo(orders, 10_000, 0.01, 200);
    expect(legacy.runs).toBe(200);
    expect(legacy.samplePaths.length).toBeGreaterThan(0);
  });

  it("renders PropChallengeSimulator presets, custom rules, insufficient guard, and disclaimer", () => {
    const { rerender } = render(
      <LocaleProvider>
        <PropChallengeSimulator tradeReturnsPct={[1.5, -0.5]} />
      </LocaleProvider>
    );

    expect(screen.getByTestId("prop-challenge-simulator")).toBeTruthy();
    expect(screen.getByTestId("prop-mc-insufficient")).toBeTruthy();
    expect(screen.getByTestId("prop-educational-disclaimer")).toBeTruthy();

    fireEvent.click(screen.getByTestId("prop-preset-custom"));
    expect(screen.getByTestId("prop-custom-rules")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <PropChallengeSimulator tradeReturnsPct={SAMPLE_RETURNS} />
      </LocaleProvider>
    );
    expect(screen.getByTestId("prop-mc-pass-rate")).toBeTruthy();
    expect(screen.getByTestId("prop-mc-ruin-rate")).toBeTruthy();
  });
});
