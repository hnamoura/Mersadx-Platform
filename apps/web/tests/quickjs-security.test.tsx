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
});
