import { describe, it, expect, beforeEach } from "vitest";
import { useDrawingStore, type Drawing } from "@/lib/stores/drawing-store";
import {
  isAiPromotedDrawing,
  isDrawingDuplicate,
  labelAlreadyContainsPrice,
  persistDrawingsToLocalStorage,
  stripDuplicatePriceSuffix,
} from "@/lib/drawing-helpers";
import { computeScreenerTA, type ScreenerBar } from "@/lib/screener-ta";

function makeDrawing(overrides: Partial<Drawing> & { id: string }): Drawing {
  return {
    tool: "horizontal-line",
    symbol: "BTCUSDT",
    points: [{ timestamp: 1_700_000_000_000, value: 60000 }],
    color: "#7c3aed",
    visible: true,
    ...overrides,
  };
}

describe("Part 1 & 2 — Pro Drawing Selection, Bulk Delete, Undo & AI-Promoted Helpers", () => {
  beforeEach(() => {
    localStorage.clear();
    useDrawingStore.getState().resetDrawings();
  });

  it("keeps selectedDrawingIds and selectedDrawingId strictly synced across select/toggle/clear", () => {
    const store = useDrawingStore.getState();
    store.setSelectedDrawingId("d1");
    expect(useDrawingStore.getState().selectedDrawingId).toBe("d1");
    expect(useDrawingStore.getState().selectedDrawingIds).toEqual(["d1"]);

    store.toggleSelectDrawing("d2");
    expect(useDrawingStore.getState().selectedDrawingIds).toEqual(["d1", "d2"]);
    expect(useDrawingStore.getState().selectedDrawingId).toBe("d2");

    store.toggleSelectDrawing("d2");
    expect(useDrawingStore.getState().selectedDrawingIds).toEqual(["d1"]);
    expect(useDrawingStore.getState().selectedDrawingId).toBe("d1");

    store.clearSelection();
    expect(useDrawingStore.getState().selectedDrawingIds).toEqual([]);
    expect(useDrawingStore.getState().selectedDrawingId).toBeNull();
  });

  it("scopes bulk delete strictly to active symbol, skips locked drawings by default, and restores entire batch on single undo", () => {
    const store = useDrawingStore.getState();
    store.setDrawings([
      makeDrawing({ id: "btc-1", symbol: "BTCUSDT" }),
      makeDrawing({ id: "btc-2", symbol: "BTCUSDT" }),
      makeDrawing({ id: "btc-locked", symbol: "BTCUSDT", locked: true }),
      makeDrawing({ id: "eth-1", symbol: "ETHUSDT" }),
    ]);

    const res = store.removeDrawings(["btc-1", "btc-2", "btc-locked", "eth-1"], {
      activeSymbol: "BTCUSDT",
    });
    expect(res.deletedIds.sort()).toEqual(["btc-1", "btc-2"]);
    expect(res.skippedLockedCount).toBe(1);

    const remainingIds = useDrawingStore.getState().drawings.map((d) => d.id);
    expect(remainingIds.sort()).toEqual(["btc-locked", "eth-1"]);

    // Single undo restores the entire batch
    const undoRes = store.undo();
    expect(undoRes).not.toBeNull();
    expect(useDrawingStore.getState().drawings.length).toBe(4);

    // Explicit includeLocked removes locked drawing on BTCUSDT only (still never touches ETHUSDT)
    const forceRes = store.clearDrawings("BTCUSDT", { includeLocked: true });
    expect(forceRes.deletedIds.sort()).toEqual(["btc-1", "btc-2", "btc-locked"]);
    expect(useDrawingStore.getState().drawings.map((d) => d.id)).toEqual(["eth-1"]);
  });

  it("persists deletions and undo restores immediately to localStorage", () => {
    const d1 = makeDrawing({ id: "p-1", symbol: "BTCUSDT", visibilityTf: "all" });
    persistDrawingsToLocalStorage([d1], "BTCUSDT", "4h");
    expect(JSON.parse(localStorage.getItem("mersadx:drawings:BTCUSDT:all") || "[]")).toHaveLength(1);

    // Delete flush removes it immediately
    persistDrawingsToLocalStorage([], "BTCUSDT", "4h");
    expect(localStorage.getItem("mersadx:drawings:BTCUSDT:all")).toBeNull();

    // Undo flush restores it immediately
    persistDrawingsToLocalStorage([d1], "BTCUSDT", "4h");
    expect(JSON.parse(localStorage.getItem("mersadx:drawings:BTCUSDT:all") || "[]")).toHaveLength(1);
  });

  it("strips duplicate parenthesized prices and detects legacy/tagged AI-promoted drawings + duplicates", () => {
    expect(stripDuplicatePriceSuffix("EQH 46,339.38 (46,339.38)")).toBe("EQH 46,339.38");
    expect(stripDuplicatePriceSuffix("POC 1.2345 (1.2345)")).toBe("POC 1.2345");
    expect(stripDuplicatePriceSuffix("Supply Zone (1H)")).toBe("Supply Zone (1H)");
    expect(labelAlreadyContainsPrice("EQH 46,339.38", "46,339.38")).toBe(true);
    expect(labelAlreadyContainsPrice("Support", "46,339.38")).toBe(false);

    // Tagged AI-promoted
    expect(isAiPromotedDrawing(makeDrawing({ id: "x1", source: "ai-promoted" }))).toBe(true);
    expect(isAiPromotedDrawing(makeDrawing({ id: "draw-ai-123", source: "user" }))).toBe(false);

    // Legacy untagged detection
    for (const prefix of ["EQH 65,000", "EQL 60,000", "EQ 50%", "INV 59,000", "TP1 70,000", "TP2 75,000"]) {
      expect(isAiPromotedDrawing(makeDrawing({ id: "legacy-uuid", label: prefix }))).toBe(true);
    }
    expect(isAiPromotedDrawing(makeDrawing({ id: "user-uuid", label: "My Manual Line" }))).toBe(false);

    // Deduplication check
    const existing = [
      makeDrawing({
        id: "a1",
        symbol: "BTCUSDT",
        tool: "horizontal-line",
        label: "EQH 46,339.38",
        points: [{ timestamp: 1000, value: 46339.38 }],
      }),
    ];
    expect(
      isDrawingDuplicate(
        existing,
        {
          tool: "horizontal-line",
          label: "EQH 46,339.38 (46,339.38)",
          points: [{ timestamp: 2000, value: 46339.38 }],
        },
        "BTCUSDT"
      )
    ).toBe(true);
    expect(
      isDrawingDuplicate(
        existing,
        {
          tool: "horizontal-line",
          label: "EQH 46,339.38",
          points: [{ timestamp: 2000, value: 46339.38 }],
        },
        "ETHUSDT"
      )
    ).toBe(false);
  });
});

describe("Part 3 — Institutional Regime-Aware 4-Pillar Screener Engine", () => {
  it("keeps score bounded in [-100, +100] with active weights summing to 1.0", () => {
    const bars: ScreenerBar[] = Array.from({ length: 220 }, (_, i) => {
      const close = 100 + i * 0.6 + (i > 160 ? (i - 160) * 0.35 : 0);
      return {
        open: close - 0.5,
        high: close + 0.9,
        low: close - 0.8,
        close,
        volume: 5000 + i * 35,
      };
    });
    const res = computeScreenerTA(bars);
    expect(Number.isFinite(res.score)).toBe(true);
    expect(res.score).toBeGreaterThanOrEqual(-100);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.hasVolume).toBe(true);
    const weightSum =
      res.pillars.trend.activeWeight +
      res.pillars.momentum.activeWeight +
      res.pillars.volume.activeWeight +
      res.pillars.volatility.activeWeight;
    expect(weightSum).toBeCloseTo(1, 2);
  });

  it("handles short history (< 200 bars) safely with no NaN and EMA20/50 fallback", () => {
    const bars: ScreenerBar[] = Array.from({ length: 65 }, (_, i) => {
      const close = 50 + i * 0.4;
      return { open: close - 0.3, high: close + 0.5, low: close - 0.4, close, volume: 2000 };
    });
    const res = computeScreenerTA(bars);
    expect(res.ema200).toBeNull();
    expect(res.ema20).not.toBeNull();
    expect(res.ema50).not.toBeNull();
    expect(Number.isNaN(res.score)).toBe(false);
    expect(res.rating).toBeDefined();
  });

  it("omits Volume pillar and dynamically re-weights remaining 3 pillars to 100% on zero-volume Forex/Indices", () => {
    const fxBars: ScreenerBar[] = Array.from({ length: 220 }, (_, i) => {
      const close = 1.05 + i * 0.0005 + (i > 160 ? (i - 160) * 0.0002 : 0);
      return {
        open: close - 0.0004,
        high: close + 0.0008,
        low: close - 0.0006,
        close,
        volume: 0,
      };
    });
    const res = computeScreenerTA(fxBars);
    expect(res.hasVolume).toBe(false);
    expect(res.pillars.volume.available).toBe(false);
    expect(res.pillars.volume.activeWeight).toBe(0);
    expect(res.mfi14).toBeNull();
    expect(res.rvol).toBeNull();
    expect(Number.isNaN(res.score)).toBe(false);

    const wSum =
      res.pillars.trend.activeWeight +
      res.pillars.momentum.activeWeight +
      res.pillars.volatility.activeWeight;
    expect(wSum).toBeCloseTo(1, 2);
    expect(res.pillars.trend.activeWeight).toBeGreaterThan(0.4);
    expect(["buy", "strong_buy"]).toContain(res.rating);
  });

  it("applies low-ADX chop dampener so sideways choppy markets never emit Strong Buy or Strong Sell", () => {
    const chopBars: ScreenerBar[] = Array.from({ length: 180 }, (_, i) => {
      const close = 100 + Math.sin(i * 0.9) * 1.2;
      return {
        open: close - 0.3,
        high: close + 1.0,
        low: close - 1.0,
        close,
        volume: 1500,
      };
    });
    const res = computeScreenerTA(chopBars);
    expect(res.rating).not.toBe("strong_buy");
    expect(res.rating).not.toBe("strong_sell");
    expect(Math.abs(res.score)).toBeLessThan(60);
  });

  it("blocks false Strong Buy when RSI/Stoch are overbought and MACD turns bearish/fading", () => {
    // Long rally followed by sudden sharp stall/rollover so EMA trend stays bullish while MACD fades/crosses down
    const bars: ScreenerBar[] = [];
    let price = 100;
    for (let i = 0; i < 180; i++) {
      price += 0.5;
      bars.push({ open: price - 0.4, high: price + 0.6, low: price - 0.5, close: price, volume: 4000 });
    }
    // Sharp blowoff then slight rollover
    for (let i = 0; i < 14; i++) {
      price += 2.2;
      bars.push({ open: price - 1.8, high: price + 0.5, low: price - 1.9, close: price, volume: 9000 });
    }
    for (let i = 0; i < 4; i++) {
      price -= 0.4;
      bars.push({ open: price + 0.5, high: price + 0.8, low: price - 0.6, close: price, volume: 3000 });
    }
    const res = computeScreenerTA(bars);
    expect(res.rating).not.toBe("strong_buy");
  });
});
