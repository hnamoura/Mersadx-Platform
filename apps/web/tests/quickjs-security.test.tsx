import { describe, it, expect } from "vitest";
import { LIMITS, runQuickJSSandbox, TA_HELPERS } from "@/lib/scripting/quickjs/sandbox";

const SAMPLE_CANDLES = Array.from({ length: 20 }, (_, i) => ({
  time: 1700000000000 + i * 3600_000,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
  volume: 1000 + i * 10,
}));

describe("QuickJS-WASM Sandbox Security", () => {
  it("enforces configured memory, stack, and deadline limits", () => {
    expect(LIMITS.deadlineMs).toBe(1500);
    expect(LIMITS.memory).toBe(16 * 1024 * 1024);
    expect(LIMITS.stack).toBe(512 * 1024);
  });

  it("ta helpers are pure functions", () => {
    const out = TA_HELPERS.ema([10, 11, 12, 13], 2);
    expect(out.length).toBe(4);
    const rsiOut = TA_HELPERS.rsi([10, 12, 11, 13], 2);
    expect(rsiOut.length).toBe(4);
    expect(rsiOut[0]).toBeNull();
    expect(rsiOut[1]).toBeNull();
    expect(TA_HELPERS.sma([10, 11, 12], 3)).toEqual([null, null, 11]);
    expect(TA_HELPERS.atr(SAMPLE_CANDLES.slice(0, 4), 2)[0]).toBeNull();
    expect(TA_HELPERS.stdev([10, 12, 14], 2)[0]).toBeNull();
  });

  it("executes calculate(ctx) cleanly with ctx.ta inside real QuickJS runtime", async () => {
    const source = `
      function calculate(ctx) {
        const closes = ctx.candles.map(c => c.close);
        const fast = ctx.ta.ema(closes, ctx.inputs.fast ?? 5);
        return {
          series: [{ name: "Fast", color: "#3b82f6", width: 2, values: fast }],
          markers: [],
          alerts: []
        };
      }
    `;
    const res = await runQuickJSSandbox(source, SAMPLE_CANDLES, { fast: 5 });
    expect(res.series.length).toBe(1);
    expect(res.series[0].name).toBe("Fast");
    expect(res.series[0].values.length).toBe(20);
  });

  it("blocks access to host globals (window, fetch, localStorage, document)", async () => {
    const source = `
      function calculate(ctx) {
        if (typeof window !== "undefined" || typeof fetch !== "undefined" || typeof document !== "undefined") {
          throw new Error("Host global leaked!");
        }
        return { series: [], markers: [], alerts: [] };
      }
    `;
    const res = await runQuickJSSandbox(source, SAMPLE_CANDLES, {});
    expect(res.series).toEqual([]);
  });

  it("interrupts infinite loops before deadline", async () => {
    const source = `
      function calculate(ctx) {
        while (true) {}
      }
    `;
    await expect(runQuickJSSandbox(source, SAMPLE_CANDLES, {})).rejects.toThrow(/limit|interrupted/i);
  }, 5000);

  it("supports scalar crossup/crossdown, min/max/nz/round, symbolHas, moonPhase, and backward-only other()", async () => {
    const otherBars = [
      { time: SAMPLE_CANDLES[5].time, open: 10, high: 11, low: 9, close: 10, volume: 50 },
    ];
    const source = `
      function calculate(ctx) {
        const closes = ctx.candles.map(c => c.close);
        const cross = ctx.ta.crossup(closes, 105);
        const otherClose = ctx.other("ETHUSDT", "close");
        const rounded = ctx.ta.round(ctx.ta.nz(null, 3.14159), 2);
        const m = ctx.ta.max(ctx.ta.min(10, 5), 2);
        const has = ctx.symbolHas("BTC") ? 1 : 0;
        const moons = ctx.moonPhase();
        return {
          series: [
            { name: "Cross", color: "#22c55e", width: 2, values: cross.map(x => x ? 1 : 0) },
            { name: "Other", color: "#3b82f6", width: 2, values: otherClose },
            { name: "Meta", color: "#f59e0b", width: 1, values: moons.map((mp, i) => i === 0 ? rounded + m + has : mp) }
          ],
          markers: [],
          alerts: []
        };
      }
    `;
    const res = await runQuickJSSandbox(source, SAMPLE_CANDLES, {}, {
      symbol: "BTCUSDT",
      otherCandles: { ETHUSDT: otherBars },
    });
    expect(res.series[0].values.some((v) => v === 1)).toBe(true);
    // No future peek at bar 0..4 before bar 5 timestamp
    expect(res.series[1].values[0]).toBeNull();
    expect(res.series[1].values[5]).toBe(10);
    // round(3.14159, 2) + max(min(10,5), 2) + 1 = 3.14 + 5 + 1 = 9.14
    expect(res.series[2].values[0]).toBeCloseTo(9.14, 2);
  });

  it("caps malicious array .length reads and normalizes GOLD/CG/GT with back offset on ctx.other", async () => {
    const goldBars = SAMPLE_CANDLES.map((c, idx) => ({ ...c, close: 2600 + idx }));
    const cgBars = SAMPLE_CANDLES.map((c, idx) => ({ ...c, close: 0.25 + idx * 0.01 }));

    const source = `
      function calculate(ctx) {
        // Fake giant length object should be safely clamped, never crash or OOM
        const hugeFake = { length: 1000000000, 0: 10, 1: 12 };
        const emaSafe = ctx.ta.ema(hugeFake, 2);
        const curGold = ctx.other("gold", "close", 0);
        const prevGold = ctx.other("GC=F", "close", 1);
        const cgSeries = ctx.other("cg:PepeCoin", "close");
        return {
          series: [
            { name: "GOLD", color: "#38bdf8", width: 2, values: curGold },
            { name: "PrevGOLD", color: "#f59e0b", width: 2, values: prevGold },
            { name: "CG", color: "#22c55e", width: 2, values: cgSeries },
            { name: "EmaSafeLen", color: "#a855f7", width: 1, values: [emaSafe.length] }
          ],
          markers: [],
          alerts: []
        };
      }
    `;
    const res = await runQuickJSSandbox(source, SAMPLE_CANDLES, {}, {
      symbol: "BTCUSDT",
      otherCandles: { "GC=F": goldBars, "CG:PepeCoin": cgBars },
    });
    expect(res.series[0].values[5]).toBe(2605);
    expect(res.series[1].values[0]).toBeNull();
    expect(res.series[1].values[5]).toBe(2604);
    expect(res.series[2].values[4]).toBeCloseTo(0.29, 4);
    expect(Number(res.series[3].values[0])).toBeLessThanOrEqual(25_000);
  });
});
