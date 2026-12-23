import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AggTradeTick, FootprintBucket } from "@/lib/orderflow-types";
import {
  FOOTPRINT_LOD_BAR_WIDTH_PX,
  MAX_BUBBLE_BARS,
  MAX_FOOTPRINT_BARS,
  FootprintRingBuffer,
  aggregateFootprintBar,
  aggregateVolumeBubbles,
  alignToBarTimestamp,
  computeBubbleRadius,
  computeTickStep,
  detectStackedImbalances,
  detectUnfinishedAuctions,
  parseBinanceAggTrade,
  shouldRenderFootprintText,
} from "@/lib/orderflow-footprint";
import {
  OrderflowStreamManager,
  type WebSocketLike,
} from "@/lib/orderflow-stream-manager";
import {
  resolveCalcParams,
  resolveIndicatorRegistration,
} from "@/lib/chart-indicators";
import { INDICATOR_DEFS } from "@/lib/indicators";

class MockWebSocket implements WebSocketLike {
  url: string;
  readyState = 0;
  closed = false;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  emitOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  emitTrade(trade: { a: number; p: string; q: string; T: number; m: boolean }): void {
    this.onmessage?.({ data: JSON.stringify(trade) });
  }

  emitError(): void {
    this.onerror?.({});
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({});
  }
}

function makeTick(
  aggId: number,
  price: number,
  qty: number,
  timestamp: number,
  isBuyerMaker: boolean
): AggTradeTick {
  return { aggId, price, qty, timestamp, isBuyerMaker };
}

describe("Phase C2 — OrderflowStreamManager (ref-counted shared @aggTrade WS)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shares 1 WebSocket between Footprint and Volume Bubbles and tears down at refCount === 0", () => {
    const sockets: MockWebSocket[] = [];
    const manager = new OrderflowStreamManager({
      wsFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      fetchFn: vi.fn(),
    });

    const fpListener = vi.fn();
    const bubListener = vi.fn();

    const unsubFp = manager.subscribe("BTCUSDT", { intervalMs: 60_000 }, fpListener);
    expect(sockets.length).toBe(1);
    expect(manager.getRefCount("BTCUSDT")).toBe(1);
    expect(sockets[0].url).toContain("btcusdt@aggTrade");

    const unsubBub = manager.subscribe("btcusdt", { intervalMs: 60_000 }, bubListener);
    expect(sockets.length).toBe(1); // MUST share the same WS
    expect(manager.getRefCount("BTCUSDT")).toBe(2);

    // Unsubscribing one keeps WS alive
    unsubFp();
    expect(manager.getRefCount("BTCUSDT")).toBe(1);
    expect(sockets[0].closed).toBe(false);

    // Calling unsubscribe twice is idempotent
    unsubFp();
    expect(manager.getRefCount("BTCUSDT")).toBe(1);

    // Unsubscribing the second closes WS cleanly
    unsubBub();
    expect(manager.getRefCount("BTCUSDT")).toBe(0);
    expect(sockets[0].closed).toBe(true);
    expect(manager.getActiveChannelCount()).toBe(0);
  });

  it("batches 50 rapid incoming aggTrade ticks into a single 100ms flush notification", () => {
    const sockets: MockWebSocket[] = [];
    const manager = new OrderflowStreamManager({
      wsFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      fetchFn: vi.fn(),
      flushIntervalMs: 100,
    });

    const updates: number[] = [];
    const unsub = manager.subscribe("BTCUSDT", { intervalMs: 60_000 }, (snap) => {
      updates.push(snap.ticksProcessed);
    });
    sockets[0].emitOpen();
    updates.length = 0; // Reset after initial + open snapshots

    const baseTs = 1_700_000_000_000;
    for (let i = 0; i < 50; i++) {
      sockets[0].emitTrade({
        a: 1000 + i,
        p: "90000",
        q: "0.1",
        T: baseTs + i * 10,
        m: i % 2 === 0,
      });
    }

    // No immediate per-tick flush
    expect(updates.length).toBe(0);

    // Single flush fires after 100ms containing all 50 ticks
    vi.advanceTimersByTime(100);
    expect(updates.length).toBe(1);
    expect(updates[0]).toBe(50);

    unsub();
  });

  it("enforces single-shot cap (<= 1 request) on optional /api/v3/aggTrades backfill and deduplicates aggIds", async () => {
    const sockets: MockWebSocket[] = [];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { a: 1, p: "90000", q: "1.0", T: 1_700_000_040_000, m: false },
        { a: 2, p: "90010", q: "0.5", T: 1_700_000_041_000, m: true },
      ],
    });

    const manager = new OrderflowStreamManager({
      wsFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      fetchFn: fetchMock,
    });

    const unsub = manager.subscribe(
      "BTCUSDT",
      { intervalMs: 60_000, backfillRecent: true },
      vi.fn()
    );

    // Flush microtasks for initial backfill
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("aggTrades?symbol=BTCUSDT&limit=1000");
    expect(manager.hasBackfilled("BTCUSDT")).toBe(true);

    // Attempting backfill again on same symbol MUST be a no-op
    const secondCount = await manager.backfillRecent("BTCUSDT");
    expect(secondCount).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Duplicate WS aggId=1 must not double-count
    sockets[0].emitTrade({ a: 1, p: "90000", q: "1.0", T: 1_700_000_040_000, m: false });
    sockets[0].emitTrade({ a: 3, p: "90020", q: "2.0", T: 1_700_000_042_000, m: false });
    vi.advanceTimersByTime(100);

    const snap = manager.getSnapshot("BTCUSDT");
    expect(snap?.ticksProcessed).toBe(3); // aggIds 1, 2, 3

    unsub();
  });

  it("degrades gracefully when backfill HTTP fails and switches to fallback WS on initial error", async () => {
    const sockets: MockWebSocket[] = [];
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));

    const manager = new OrderflowStreamManager({
      wsFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      fetchFn: fetchMock,
    });

    const unsub = manager.subscribe("ETHUSDT", { intervalMs: 60_000, backfillRecent: true }, vi.fn());
    await Promise.resolve();
    await Promise.resolve();

    expect(manager.getRefCount("ETHUSDT")).toBe(1);
    expect(sockets[0].url).toContain("stream.binance.com:9443");

    // Simulate primary WS error before open -> reconnects using fallback URL
    sockets[0].emitError();
    sockets[0].close();
    vi.advanceTimersByTime(300);

    expect(sockets.length).toBe(2);
    expect(sockets[1].url).toContain("data-stream.binance.vision");

    unsub();
  });
});

describe("Phase C2 — Real-Tick Footprint Aggregation & Adaptive LOD", () => {
  it("parses valid Binance aggTrades and rejects malformed payloads", () => {
    const good = parseBinanceAggTrade({ a: 7, p: "91234.5", q: "0.25", T: 1700000000000, m: true });
    expect(good).toEqual({
      aggId: 7,
      price: 91234.5,
      qty: 0.25,
      timestamp: 1700000000000,
      isBuyerMaker: true,
    });
    expect(parseBinanceAggTrade(null)).toBeNull();
    expect(parseBinanceAggTrade({ a: 1, p: "-1", q: "1", T: 1, m: true })).toBeNull();
    expect(parseBinanceAggTrade({ a: 1, p: "100", q: "0", T: 1, m: false })).toBeNull();
    expect(parseBinanceAggTrade({ a: 1, p: "100", q: "1", T: 1, m: "yes" })).toBeNull();
  });

  it("assigns exact Binance bid/ask semantics (isBuyerMaker: true => bidVol, false => askVol) and marks isRealTickData", () => {
    const ts = 1_700_000_040_000;
    const ticks = [
      makeTick(1, 90000, 3, ts, true),   // Aggressive SELL -> bidVol
      makeTick(2, 90000, 1, ts, false),  // Aggressive BUY  -> askVol
      makeTick(3, 90010, 5, ts, false),  // Aggressive BUY  -> askVol (POC)
      makeTick(4, 90010, 2, ts, true),   // Aggressive SELL -> bidVol
    ];
    const bar = aggregateFootprintBar(ts, ticks, { tickStep: 10 });
    expect(bar).not.toBeNull();
    expect(bar!.isRealTickData).toBe(true);
    expect(bar!.totalBidVol).toBe(5);
    expect(bar!.totalAskVol).toBe(6);
    expect(bar!.totalVol).toBe(11);
    expect(bar!.delta).toBe(1);
    expect(bar!.tradesCount).toBe(4);
    expect(bar!.buckets[0].bidVol).toBe(3);
    expect(bar!.buckets[0].askVol).toBe(1);
    expect(bar!.buckets[1].isPoc).toBe(true);
    expect(bar!.pocPrice).toBe(90015);
  });

  it("detects diagonal >= 3:1 stacked buy and sell imbalances across >= 3 consecutive levels", () => {
    const mk = (level: number, bidVol: number, askVol: number): FootprintBucket => ({
      priceLevel: level,
      priceMid: level + 5,
      bidVol,
      askVol,
      totalVol: bidVol + askVol,
      delta: askVol - bidVol,
      tradesCount: 1,
      isPoc: false,
      imbalance: null,
      isStackedImbalance: false,
    });

    // Stacked BUY: at indices 1, 2, 3 -> askVol[k] >= 3 * bidVol[k-1]
    const buyBuckets = [
      mk(100, 2, 1),
      mk(110, 2, 8),   // 8 >= 2*3
      mk(120, 2, 10),  // 10 >= 2*3
      mk(130, 1, 9),   // 9 >= 2*3
    ];
    const buyRes = detectStackedImbalances(buyBuckets, 3, 3);
    expect(buyRes.stackedBuyRuns.length).toBe(1);
    expect(buyRes.stackedBuyRuns[0]).toEqual({ startPrice: 110, endPrice: 130, count: 3 });
    expect(buyBuckets[1].isStackedImbalance).toBe(true);
    expect(buyBuckets[2].isStackedImbalance).toBe(true);
    expect(buyBuckets[3].isStackedImbalance).toBe(true);
    expect(buyBuckets[0].isStackedImbalance).toBe(false);

    // Stacked SELL: at indices 0, 1, 2 -> bidVol[k] >= 3 * askVol[k+1]
    const sellBuckets = [
      mk(100, 12, 1), // 12 >= 2*3
      mk(110, 9, 2),  // 9 >= 2*3
      mk(120, 15, 2), // 15 >= 2*3
      mk(130, 1, 2),
    ];
    const sellRes = detectStackedImbalances(sellBuckets, 3, 3);
    expect(sellRes.stackedSellRuns.length).toBe(1);
    expect(sellRes.stackedSellRuns[0]).toEqual({ startPrice: 100, endPrice: 120, count: 3 });
  });

  it("detects unfinished high (non-zero bidVol at top) and unfinished low (non-zero askVol at bottom)", () => {
    const mk = (level: number, bidVol: number, askVol: number): FootprintBucket => ({
      priceLevel: level,
      priceMid: level + 5,
      bidVol,
      askVol,
      totalVol: bidVol + askVol,
      delta: askVol - bidVol,
      tradesCount: 1,
      isPoc: false,
      imbalance: null,
      isStackedImbalance: false,
    });

    expect(detectUnfinishedAuctions([mk(100, 5, 0), mk(110, 0, 4)])).toEqual({
      unfinishedHigh: false,
      unfinishedLow: false,
    });
    expect(detectUnfinishedAuctions([mk(100, 5, 1), mk(110, 2, 4)])).toEqual({
      unfinishedHigh: true,
      unfinishedLow: true,
    });
    expect(detectUnfinishedAuctions([])).toEqual({
      unfinishedHigh: false,
      unfinishedLow: false,
    });
  });

  it("enforces strict 200-bar ring-buffer cap and evicts oldest barTimestamp", () => {
    const buf = new FootprintRingBuffer({ intervalMs: 60_000 });
    const startTs = 1_700_000_040_000;
    for (let i = 0; i < MAX_FOOTPRINT_BARS + 25; i++) {
      buf.ingestTick(makeTick(i + 1, 90_000, 1, startTs + i * 60_000, false));
    }
    expect(buf.getBarCount()).toBe(MAX_FOOTPRINT_BARS);
    const map = buf.getBarsMap();
    expect(map.size).toBe(MAX_FOOTPRINT_BARS);

    const oldestExpected = alignToBarTimestamp(startTs + 25 * 60_000, 60_000);
    const evictedTs = alignToBarTimestamp(startTs, 60_000);
    expect(map.has(evictedTs)).toBe(false);
    expect(map.has(oldestExpected)).toBe(true);
  });

  it("enforces adaptive zoom LOD threshold at barWidth >= 36px", () => {
    expect(FOOTPRINT_LOD_BAR_WIDTH_PX).toBe(36);
    expect(shouldRenderFootprintText(36)).toBe(true);
    expect(shouldRenderFootprintText(48)).toBe(true);
    expect(shouldRenderFootprintText(35)).toBe(false);
    expect(shouldRenderFootprintText(12)).toBe(false);
    expect(computeTickStep(90_000, 2)).toBe(20);
    expect(computeTickStep(3_200, 1)).toBe(1);
  });
});

describe("Phase C2 — Volume Bubbles Clustering & Registry Wiring", () => {
  it("clusters ticks by (barTimestamp, priceLevel), filters minSizeUsd, and scales radius via sqrt", () => {
    const ts = 1_700_000_040_000;
    const ticks = [
      // Small $9k cluster (filtered out when minSizeUsd = 25000)
      makeTick(1, 90_000, 0.1, ts, true),
      // Buy-dominant $90k cluster
      makeTick(2, 90_050, 0.8, ts, false),
      makeTick(3, 90_050, 0.2, ts, true),
      // Sell-dominant $180k cluster
      makeTick(4, 90_100, 2.0, ts, true),
    ];

    const clusters = aggregateVolumeBubbles(ts, ticks, { tickStep: 10, minSizeUsd: 25_000 });
    expect(clusters.length).toBe(2);

    const biggest = clusters[0];
    expect(biggest.side).toBe("sell");
    expect(biggest.notionalUsd).toBeCloseTo(180_200, 1);
    expect(biggest.intensity).toBe(1);

    const second = clusters[1];
    expect(second.side).toBe("buy");
    expect(second.delta).toBeCloseTo(0.6, 5);
    expect(second.intensity).toBeGreaterThan(0);
    expect(second.intensity).toBeLessThan(1);

    // Sqrt scaling and strict clamp
    expect(computeBubbleRadius(0, 22)).toBe(4);
    expect(computeBubbleRadius(1, 22)).toBe(22);
    expect(computeBubbleRadius(0.25, 22)).toBeCloseTo(4 + 0.5 * 18, 4);
    expect(computeBubbleRadius(5, 22)).toBe(22);

    // Verify 200-bar cap on bubble extraction via FootprintRingBuffer
    const buf = new FootprintRingBuffer({ intervalMs: 60_000, maxBars: MAX_BUBBLE_BARS });
    for (let i = 0; i < MAX_BUBBLE_BARS + 10; i++) {
      buf.ingestTick(makeTick(i + 1, 90_000, 1, ts + i * 60_000, false));
    }
    expect(buf.getBubbleClusters(25_000).length).toBe(MAX_BUBBLE_BARS);
  });

  it("registers footprint and volume-bubbles definitions, KC names, and calc params", () => {
    const fpDef = INDICATOR_DEFS.find((d) => d.id === "footprint");
    const bubDef = INDICATOR_DEFS.find((d) => d.id === "volume-bubbles");
    expect(fpDef).toBeDefined();
    expect(bubDef).toBeDefined();
    expect(bubDef?.category).toBe("profile");
    expect(bubDef?.isNew).toBe(true);

    expect(resolveIndicatorRegistration("footprint").kcName).toBe("MX_FOOTPRINT");
    expect(resolveIndicatorRegistration("volume-bubbles").kcName).toBe("MX_VOL_BUBBLES");

    expect(resolveCalcParams("footprint", [], { imbalanceRatio: 4, stackCount: 3 })).toEqual([4, 3]);
    expect(
      resolveCalcParams("volume-bubbles", [], { minSizeUsd: 50000, maxRadius: 24, opacity: 0.6 })
    ).toEqual([50000, 24, 0.6]);
  });
});
