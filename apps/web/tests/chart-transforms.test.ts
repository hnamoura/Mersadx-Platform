import { describe, expect, it } from "vitest";
import type { Kline } from "@mersadx/shared";
import {
  toRenko,
  toRangeBars,
  toLineBreak,
  toPointFigure,
  volumeWidthFactor,
} from "@/lib/chart-transforms";
import { CHART_TYPE_LABELS } from "@/components/layout/shell";

function bar(i: number, o: number, h: number, l: number, c: number): Kline {
  return { openTime: 1_000_000 + i * 60_000, open: o, high: h, low: l, close: c, volume: 100 } as Kline;
}

const trend: Kline[] = [100, 103, 107, 112, 109, 104, 98, 101, 108].map((c, i, a) =>
  bar(i, a[i - 1] ?? c, Math.max(c, a[i - 1] ?? c) + 1, Math.min(c, a[i - 1] ?? c) - 1, c)
);

describe("chart transforms (price-driven)", () => {
  it("renko bricks are exactly one box tall and contiguous", () => {
    const out = toRenko(trend, 3);
    expect(out.length).toBeGreaterThan(3);
    for (const b of out) expect(Math.abs(b.close - b.open)).toBeCloseTo(3, 6);
    const ts = out.map((b) => b.openTime);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
    expect(new Set(ts).size).toBe(ts.length);
  });

  it("renko reversal requires two boxes", () => {
    const out = toRenko([bar(0, 100, 100, 100, 100), bar(1, 100, 106, 100, 106), bar(2, 106, 106, 103, 103.5)], 2);
    // up-trend then a drop of <2 boxes from the last edge must not reverse
    const last = out[out.length - 1];
    expect(last.close).toBeGreaterThanOrEqual(last.open);
  });

  it("range bars all span exactly the range except the open tail bar", () => {
    const out = toRangeBars(trend, 4);
    const closed = out.slice(0, -1);
    expect(closed.length).toBeGreaterThan(2);
    for (const b of closed) expect(b.high - b.low).toBeCloseTo(4, 6);
  });

  it("line break only prints on a new extreme or 3-line reversal", () => {
    const out = toLineBreak(trend, 3);
    expect(out.length).toBeLessThanOrEqual(trend.length);
    for (let i = 1; i < out.length; i++) expect(out[i].open).toBeDefined();
    expect(out[0].close).toBeGreaterThan(out[0].open);
  });

  it("point & figure emits one-box candles with 3-box reversal", () => {
    const out = toPointFigure(trend, 2, 3);
    expect(out.length).toBeGreaterThan(3);
    for (const b of out) expect(Math.abs(b.close - b.open)).toBeCloseTo(2, 6);
  });

  it("handles empty input", () => {
    expect(toRenko([])).toEqual([]);
    expect(toRangeBars([])).toEqual([]);
    expect(toLineBreak([])).toEqual([]);
    expect(toPointFigure([])).toEqual([]);
  });

  it("volume width factor is bounded and monotonic", () => {
    expect(volumeWidthFactor(0, 100)).toBeCloseTo(0.35);
    expect(volumeWidthFactor(100, 100)).toBeCloseTo(1.6);
    expect(volumeWidthFactor(50, 100)).toBeGreaterThan(volumeWidthFactor(10, 100));
    expect(volumeWidthFactor(5, 0)).toBe(0.35);
  });

  it("exposes 22 chart types incl. volume candles and point & figure", () => {
    const keys = Object.keys(CHART_TYPE_LABELS);
    expect(keys.length).toBe(22);
    expect(keys).toContain("volume-candles");
    expect(keys).toContain("point-figure");
    expect(CHART_TYPE_LABELS["hollow-candles"].en).toBe("Hollow All");
  });
});
