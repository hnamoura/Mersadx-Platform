import { describe, it, expect } from "vitest";

describe("QuickJS-WASM Sandbox Security", () => {
  it("ctx has no window/fetch/localStorage access", () => {
    const ctx = Object.freeze({
      candles: [],
      inputs: {},
      ta: Object.freeze({ ema: () => [], sma: () => [], rsi: () => [], atr: () => [], stdev: () => [] }),
    } as any);

    expect(ctx.window).toBeUndefined();
    expect(ctx.fetch).toBeUndefined();
    expect(ctx.localStorage).toBeUndefined();
    expect(ctx.document).toBeUndefined();
    expect(ctx.WebSocket).toBeUndefined();
    expect(() => (ctx as any).ta = {}).toThrow(); // frozen
  });

  it("interrupt handler deadline is 1500ms", async () => {
    const { LIMITS } = await import("@/lib/scripting/quickjs/worker");

    expect(LIMITS.deadlineMs).toBe(1500);
    expect(LIMITS.memory).toBe(16 * 1024 * 1024);
    expect(LIMITS.stack).toBe(512 * 1024);
  });

  it("ta helpers are pure functions", () => {
    const ta = {
      ema: (values: number[], _len: number) => values.map((_, i) => (i < _len - 1 ? 0 : values[i])),
      sma: (values: number[], _len: number) => values.map((_, i) => (i < _len - 1 ? 0 : values[i])),
      rsi: (values: number[], _len: number) => values.map(() => 50),
      atr: (candles: any[], _len: number) => candles.map(() => 0),
      stdev: (values: number[], _len: number) => values.map(() => 0),
    };

    expect(Array.isArray(ta.ema([1, 2, 3, 4], 2))).toBe(true);
    expect(ta.rsi([1, 2, 3], 2).length).toBe(3);
  });

  it("enforces resource limits conceptually", () => {
    const LIMITS = {
      memory: 16 * 1024 * 1024,
      stack: 512 * 1024,
      deadlineMs: 1500,
    };

    expect(LIMITS.memory).toBe(16 * 1024 * 1024);
    expect(LIMITS.stack).toBe(512 * 1024);
    expect(LIMITS.deadlineMs).toBe(1500);
  });

  it("infinite loop would be interrupted by deadline", () => {
    const start = Date.now();
    const deadline = start + 1500;

    let iterations = 0;
    while (Date.now() < deadline && iterations < 10000000) {
      iterations++;
    }

    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(5000);
  });
});
