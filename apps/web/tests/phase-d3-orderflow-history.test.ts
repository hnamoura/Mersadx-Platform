// @vitest-environment jsdom
import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import type { AggTradeTick, FootprintBar } from "@/lib/orderflow-types";
import {
  FootprintRingBuffer,
  aggregateFootprintBar,
  alignToBarTimestamp,
  computeBucketAvgSize,
} from "@/lib/orderflow-footprint";
import {
  CACHE_TTL_MS,
  MAX_CACHE_ENTRIES,
  ORDERFLOW_IDB_STORE,
  createOrderflowIdbCache,
  createOrderflowMemoryCache,
  deserializeFootprintBar,
  serializeFootprintBar,
} from "@/lib/orderflow-idb-cache";
import {
  MAX_BINANCE_AGGTRADES_WINDOW_MS,
  OrderflowStreamManager,
  orderflowStreamManager,
  type WebSocketLike,
} from "@/lib/orderflow-stream-manager";
import { INDICATOR_DEFS } from "@/lib/indicators";
import {
  BAR_STATS_ROW_COUNT,
  BAR_STATS_ROW_HEIGHT,
  BAR_STATS_STRIP_HEIGHT,
  BAR_STATS_UNSUPPORTED_HEIGHT,
  BarStatsStrip,
} from "@/components/chart/BarStatsStrip";
import { LocaleProvider } from "@/lib/locale";
import { CRYPTO_ONLY_BADGE_AR, CRYPTO_ONLY_BADGE_EN } from "@/lib/orderflow-types";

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

function makeSampleBar(barTimestamp: number, qtyScale = 1): FootprintBar {
  const ticks = [
    makeTick(1, 90_000, 1 * qtyScale, barTimestamp + 1000, true),
    makeTick(2, 90_000, 2 * qtyScale, barTimestamp + 2000, false),
    makeTick(3, 90_010, 4 * qtyScale, barTimestamp + 3000, false),
    makeTick(4, 90_020, 3 * qtyScale, barTimestamp + 4000, true),
  ];
  const bar = aggregateFootprintBar(barTimestamp, ticks, { tickStep: 10 });
  if (!bar) throw new Error("Expected sample bar");
  return bar;
}

/** Minimal synchronous-microtask mock IDBFactory for testing real IDB code paths. */
function createMockIdbFactory(opts: {
  throwOnOpen?: Error;
  errorOnOpen?: Error;
  errorOnPut?: Error;
} = {}): { factory: IDBFactory; records: Map<string, any> } {
  const records = new Map<string, any>();

  const schedule = (fn: () => void) => {
    Promise.resolve().then(fn);
  };

  const db = {
    objectStoreNames: {
      contains: (name: string) => name === ORDERFLOW_IDB_STORE,
    },
    createObjectStore: () => ({
      createIndex: vi.fn(),
    }),
    transaction: (_storeName: string, _mode: IDBTransactionMode) => {
      const tx: any = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        error: null,
        objectStore: () => ({
          getAll: () => {
            const req: any = { result: undefined, onsuccess: null, onerror: null };
            schedule(() => {
              req.result = Array.from(records.values());
              req.onsuccess?.();
              tx.oncomplete?.();
            });
            return req;
          },
          put: (value: any) => {
            if (opts.errorOnPut) {
              tx.error = opts.errorOnPut;
              schedule(() => {
                tx.onerror?.();
              });
              return;
            }
            records.set(value.key, value);
          },
          delete: (key: string) => {
            records.delete(key);
          },
        }),
      };
      if (!opts.errorOnPut) {
        schedule(() => {
          tx.oncomplete?.();
        });
      }
      return tx;
    },
  } as unknown as IDBDatabase;

  const factory = {
    open: () => {
      if (opts.throwOnOpen) {
        throw opts.throwOnOpen;
      }
      const req: any = {
        result: db,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      schedule(() => {
        if (opts.errorOnOpen) {
          req.error = opts.errorOnOpen;
          req.onerror?.();
        } else {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        }
      });
      return req;
    },
  } as unknown as IDBFactory;

  return { factory, records };
}

describe("Phase D3 — computeBucketAvgSize & FootprintRingBuffer hydration", () => {
  it("computes average trade size safely and guards zero/invalid tradesCount", () => {
    expect(computeBucketAvgSize({ totalVol: 12, tradesCount: 4 })).toBe(3);
    expect(computeBucketAvgSize({ totalVol: 2.5, tradesCount: 5 })).toBeCloseTo(0.5, 6);
    expect(computeBucketAvgSize({ totalVol: 10, tradesCount: 0 })).toBe(0);
    expect(computeBucketAvgSize({ totalVol: 10, tradesCount: -2 })).toBe(0);
    expect(computeBucketAvgSize({ totalVol: Number.NaN, tradesCount: 3 })).toBe(0);
  });

  it("getClosedBars returns bars strictly older than newest forming bar sorted ascending", () => {
    const interval = 60_000;
    const base = alignToBarTimestamp(1_700_000_000_000, interval);
    const buf = new FootprintRingBuffer({ intervalMs: interval });

    buf.ingestTick(makeTick(1, 90_000, 1, base + interval * 2 + 500, false));
    buf.ingestTick(makeTick(2, 90_000, 2, base + 500, true));
    buf.ingestTick(makeTick(3, 90_000, 3, base + interval + 500, false));

    const closed = buf.getClosedBars();
    expect(closed.map((b) => b.barTimestamp)).toEqual([base, base + interval]);

    const beforeMid = buf.getClosedBars(base + interval);
    expect(beforeMid.map((b) => b.barTimestamp)).toEqual([base]);
  });

  it("hydrateBars merges cached bars without clobbering newer live WS bars", () => {
    const interval = 60_000;
    const base = alignToBarTimestamp(1_700_000_000_000, interval);
    const buf = new FootprintRingBuffer({ intervalMs: interval });

    // Live tick at bar 1
    buf.ingestTick(makeTick(100, 90_000, 9, base + interval + 500, false));
    const liveBefore = buf.getBar(base + interval);
    expect(liveBefore?.totalVol).toBe(9);

    const cachedOld = makeSampleBar(base, 1);
    const cachedCollision = makeSampleBar(base + interval, 0.1);
    const added = buf.hydrateBars([cachedOld, cachedCollision]);

    expect(added).toBe(1);
    // Old bar hydrated cleanly
    expect(buf.getBar(base)?.totalVol).toBe(cachedOld.totalVol);
    expect(buf.getBar(base)?.pocPrice).toBe(cachedOld.pocPrice);
    // Live bar untouched!
    expect(buf.getBar(base + interval)?.totalVol).toBe(9);
  });
});

describe("Phase D3 — IndexedDB Cache Resilience, Round-Trip & Eviction", () => {
  it("serializes and deserializes FootprintBar preserving exact fields and rejects invalid records", () => {
    const bar = makeSampleBar(1_700_000_040_000, 2);
    const roundTrip = deserializeFootprintBar(serializeFootprintBar(bar));
    expect(roundTrip).toEqual(bar);
    expect(deserializeFootprintBar(null)).toBeNull();
    expect(deserializeFootprintBar({ isRealTickData: false })).toBeNull();
    expect(deserializeFootprintBar({ ...bar, buckets: [] })).toBeNull();
  });

  it("enforces CACHE_TTL_MS = 24h and MAX_CACHE_ENTRIES = 1500 eviction deterministically", async () => {
    expect(CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(MAX_CACHE_ENTRIES).toBe(1_500);

    let nowMs = 1_700_000_000_000;
    const cache = createOrderflowMemoryCache({ now: () => nowMs });
    const baseTs = 1_700_000_040_000;

    // Save 10 bars at t=0
    const batch1 = Array.from({ length: 10 }, (_, i) => makeSampleBar(baseTs + i * 60_000));
    await cache.saveBars("BTCUSDT", 60_000, batch1);

    // Advance 23h -> still valid
    nowMs += 23 * 60 * 60 * 1000;
    const stillValid = await cache.loadBars("BTCUSDT", 60_000, baseTs, baseTs + 20 * 60_000);
    expect(stillValid.length).toBe(10);

    // Advance past 24h TTL -> expired and evicted
    nowMs += 2 * 60 * 60 * 1000;
    const evictedTtl = await cache.evictExpiredAndExcess(nowMs);
    expect(evictedTtl).toBe(10);
    expect(await cache.loadBars("BTCUSDT", 60_000, baseTs, baseTs + 20 * 60_000)).toEqual([]);

    // Fill MAX_CACHE_ENTRIES + 25 across sequential timestamps to test LRU/oldest cachedAt eviction
    const olderBatch = Array.from({ length: 25 }, (_, i) => makeSampleBar(baseTs + i * 60_000));
    await cache.saveBars("BTCUSDT", 60_000, olderBatch);

    nowMs += 1_000;
    const newerBatch = Array.from({ length: MAX_CACHE_ENTRIES }, (_, i) =>
      makeSampleBar(baseTs + (100 + i) * 60_000)
    );
    await cache.saveBars("BTCUSDT", 60_000, newerBatch);

    const remaining = await cache.loadBars(
      "BTCUSDT",
      60_000,
      baseTs,
      baseTs + (100 + MAX_CACHE_ENTRIES + 10) * 60_000
    );
    expect(remaining.length).toBe(MAX_CACHE_ENTRIES);
    // All 25 oldest entries evicted; newest preserved
    expect(remaining[0].barTimestamp).toBe(baseTs + 100 * 60_000);
  });

  it("round-trips via IDBFactory and supports clearSymbol", async () => {
    const { factory, records } = createMockIdbFactory();
    const nowMs = 1_700_000_000_000;
    const cache = createOrderflowIdbCache({ idbFactory: factory, now: () => nowMs });
    const bar1 = makeSampleBar(1_700_000_040_000);
    const bar2 = makeSampleBar(1_700_000_100_000);

    await cache.saveBars("BTCUSDT", 60_000, [bar1, bar2]);
    await cache.saveBars("ETHUSDT", 60_000, [bar1]);
    expect(records.size).toBe(3);

    const loaded = await cache.loadBars("BTCUSDT", 60_000, 1_700_000_000_000, 1_700_000_200_000);
    expect(loaded.length).toBe(2);
    expect(loaded[0]).toEqual(bar1);
    expect(loaded[1]).toEqual(bar2);

    await cache.clearSymbol("BTCUSDT");
    expect(records.size).toBe(1);
    expect(await cache.loadBars("BTCUSDT", 60_000, 0, Number.MAX_SAFE_INTEGER)).toEqual([]);
  });

  it("degrades cleanly to memory fallback on SSR undefined, SecurityError, and QuotaExceededError", async () => {
    const bar = makeSampleBar(1_700_000_040_000);

    // 1. Unavailable / SSR (null factory)
    const ssrCache = createOrderflowIdbCache({ idbFactory: null });
    await expect(ssrCache.saveBars("BTCUSDT", 60_000, [bar])).resolves.toBeUndefined();
    const ssrLoaded = await ssrCache.loadBars("BTCUSDT", 60_000, 0, Number.MAX_SAFE_INTEGER);
    expect(ssrLoaded).toEqual([bar]);

    // 2. Private-mode SecurityError thrown synchronously by indexedDB.open
    const secErr = new Error("SecurityError");
    secErr.name = "SecurityError";
    const { factory: secFactory } = createMockIdbFactory({ throwOnOpen: secErr });
    const secCache = createOrderflowIdbCache({ idbFactory: secFactory });
    await expect(secCache.saveBars("BTCUSDT", 60_000, [bar])).resolves.toBeUndefined();
    expect(await secCache.loadBars("BTCUSDT", 60_000, 0, Number.MAX_SAFE_INTEGER)).toEqual([bar]);

    // 3. QuotaExceededError on transaction put
    const quotaErr = new Error("QuotaExceededError");
    quotaErr.name = "QuotaExceededError";
    const { factory: quotaFactory } = createMockIdbFactory({ errorOnPut: quotaErr });
    const quotaCache = createOrderflowIdbCache({ idbFactory: quotaFactory });
    await expect(quotaCache.saveBars("BTCUSDT", 60_000, [bar])).resolves.toBeUndefined();
    expect(await quotaCache.loadBars("BTCUSDT", 60_000, 0, Number.MAX_SAFE_INTEGER)).toEqual([bar]);
  });
});

describe("Phase D3 — Paginated Binance aggTrades Backfill, 429 Backoff & Cancel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("paginates 1h windows, uses fromId on full 1000-tick page, hydrates cache first, and saves closed bars", async () => {
    const sockets: MockWebSocket[] = [];
    const nowMs = 1_700_007_200_000; // aligned
    const cache = createOrderflowMemoryCache({ now: () => nowMs });
    const cachedBarTs = alignToBarTimestamp(nowMs - 90 * 60_000, 60_000);
    await cache.saveBars("BTCUSDT", 60_000, [makeSampleBar(cachedBarTs, 1)]);

    const requestedUrls: string[] = [];
    let callIdx = 0;
    const fetchMock = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      callIdx += 1;
      if (callIdx === 1) {
        // Full 1000-tick page inside newest 1h window -> should trigger fromId follow-up
        const page1 = Array.from({ length: 1000 }, (_, i) => ({
          a: 5000 + i,
          p: "90000",
          q: "0.01",
          T: nowMs - 30 * 60_000 + i * 100,
          m: i % 2 === 0,
        }));
        return { ok: true, status: 200, json: async () => page1 };
      }
      if (callIdx === 2) {
        // Follow-up fromId page with partial result (<1000) finishes window 1
        return {
          ok: true,
          status: 200,
          json: async () => [
            { a: 6000, p: "90010", q: "0.5", T: nowMs - 5 * 60_000, m: false },
            { a: 6001, p: "90020", q: "0.3", T: nowMs - 10_000, m: true },
          ],
        };
      }
      // Second 1h window
      return {
        ok: true,
        status: 200,
        json: async () => [
          { a: 4000, p: "89900", q: "1.2", T: nowMs - 75 * 60_000, m: false },
        ],
      };
    });

    const sleepMock = vi.fn(async () => {});
    const manager = new OrderflowStreamManager({
      wsFactory: (url) => {
        const ws = new MockWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      fetchFn: fetchMock,
      cache,
      sleepFn: sleepMock,
      nowFn: () => nowMs,
    });

    const versions: number[] = [];
    const unsub = manager.subscribe("BTCUSDT", { intervalMs: 60_000 }, (snap) => {
      versions.push(snap.version);
    });

    // Trigger concurrent duplicate backfill -> second call MUST return 0 immediately
    const p1 = manager.backfillHistoricalRange("BTCUSDT", {
      lookbackMs: 2 * MAX_BINANCE_AGGTRADES_WINDOW_MS,
      maxPages: 10,
      pageDelayMs: 180,
    });
    const p2 = manager.backfillHistoricalRange("BTCUSDT", {
      lookbackMs: 2 * MAX_BINANCE_AGGTRADES_WINDOW_MS,
    });

    const [loaded1, loaded2] = await Promise.all([p1, p2]);
    expect(loaded2).toBe(0);
    expect(loaded1).toBe(1003);
    expect(requestedUrls.length).toBe(3);

    // First URL uses startTime/endTime <= 1h
    const u1 = new URL(requestedUrls[0]);
    expect(u1.searchParams.get("fromId")).toBeNull();
    const diff1 = Number(u1.searchParams.get("endTime")) - Number(u1.searchParams.get("startTime"));
    expect(diff1).toBeLessThanOrEqual(MAX_BINANCE_AGGTRADES_WINDOW_MS);

    // Second URL uses fromId=6000 without startTime/endTime
    const u2 = new URL(requestedUrls[1]);
    expect(u2.searchParams.get("fromId")).toBe("6000");
    expect(u2.searchParams.get("startTime")).toBeNull();
    expect(u2.searchParams.get("endTime")).toBeNull();

    // Third URL steps back to second 1h window
    const u3 = new URL(requestedUrls[2]);
    expect(u3.searchParams.get("endTime")).toBe(u1.searchParams.get("startTime"));

    // Versions incremented monotonically as cached + paged data streamed in
    expect(versions[versions.length - 1]).toBeGreaterThanOrEqual(4);
    expect(manager.getSnapshot("BTCUSDT")?.footprintBars.has(cachedBarTs)).toBe(true);
    expect(manager.getSnapshot("BTCUSDT")?.historyProgress.pagesFetched).toBe(3);
    expect(manager.getSnapshot("BTCUSDT")?.historyProgress.active).toBe(false);

    // Closed bars persisted to cache
    const persisted = await cache.loadBars("BTCUSDT", 60_000, nowMs - 2 * MAX_BINANCE_AGGTRADES_WINDOW_MS, nowMs);
    expect(persisted.length).toBeGreaterThanOrEqual(2);

    unsub();
  });

  it("applies exponential backoff on HTTP 429 and falls back to data-api.binance.vision", async () => {
    const nowMs = 1_700_007_200_000;
    const sleepDurations: number[] = [];
    const seenUrls: string[] = [];

    const fetchMock = vi.fn(async (url: string) => {
      seenUrls.push(url);
      if (url.includes("api.binance.com")) {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          { a: 10, p: "90000", q: "1.0", T: nowMs - 120_000, m: false },
        ],
      };
    });

    const manager = new OrderflowStreamManager({
      wsFactory: (url) => new MockWebSocket(url),
      fetchFn: fetchMock,
      cache: createOrderflowMemoryCache({ now: () => nowMs }),
      sleepFn: async (ms) => {
        sleepDurations.push(ms);
      },
      nowFn: () => nowMs,
    });

    const unsub = manager.subscribe("ETHUSDT", { intervalMs: 60_000 }, vi.fn());
    const loaded = await manager.backfillHistoricalRange("ETHUSDT", {
      lookbackMs: MAX_BINANCE_AGGTRADES_WINDOW_MS,
      pageDelayMs: 200,
    });

    expect(loaded).toBe(1);
    expect(seenUrls.some((u) => u.includes("data-api.binance.vision"))).toBe(true);
    // Exponential backoff: 400, 800, 1600
    expect(sleepDurations.slice(0, 3)).toEqual([400, 800, 1600]);
    unsub();
  });

  it("aborts immediately on cancelHistoricalBackfill and unsubscribe", async () => {
    const nowMs = 1_700_007_200_000;
    let receivedSignal: AbortSignal | undefined;

    const fetchMock = vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
      receivedSignal = init?.signal;
      return await new Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>(
        (_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }
      );
    });

    const manager = new OrderflowStreamManager({
      wsFactory: (url) => new MockWebSocket(url),
      fetchFn: fetchMock,
      cache: createOrderflowMemoryCache({ now: () => nowMs }),
      nowFn: () => nowMs,
    });

    const unsub = manager.subscribe("SOLUSDT", { intervalMs: 60_000 }, vi.fn());
    const promise = manager.backfillHistoricalRange("SOLUSDT", {
      lookbackMs: 2 * MAX_BINANCE_AGGTRADES_WINDOW_MS,
    });

    await Promise.resolve();
    await Promise.resolve();

    manager.cancelHistoricalBackfill("SOLUSDT");
    expect(receivedSignal?.aborted).toBe(true);

    const loaded = await promise;
    expect(loaded).toBe(0);
    expect(manager.getSnapshot("SOLUSDT")?.historyProgress.cancelled).toBe(true);
    expect(manager.getSnapshot("SOLUSDT")?.historyProgress.active).toBe(false);

    unsub();
  });
});

describe("Phase D3 — avg_size Footprint Mode (indicators.ts & MX_FOOTPRINT canvas)", () => {
  it("preserves INDICATOR_DEFS.length === 63 and adds bilingual avg_size option", () => {
    expect(INDICATOR_DEFS.length).toBe(63);
    const fpDef = INDICATOR_DEFS.find((d) => d.id === "footprint");
    const modeParam = fpDef?.params.find((p) => p.key === "displayMode");
    const avgOpt = modeParam?.options?.find((o) => o.value === "avg_size");
    expect(avgOpt).toEqual({
      label: "متوسط الحجم",
      labelEn: "Avg Size",
      value: "avg_size",
    });
  });

  it("renders avg_size cells at full LOD (>= 36px) and compact LOD (< 36px) with zero shadowBlur", async () => {
    const registered: Record<string, any> = {};
    vi.resetModules();
    vi.doMock("klinecharts", () => ({
      registerIndicator: (spec: any) => {
        registered[spec.name] = spec;
      },
      registerOverlay: vi.fn(),
      registerFigure: vi.fn(),
    }));
    const { ensureCustomChartRegistrations } = await import("@/lib/chart-indicators");
    await ensureCustomChartRegistrations();

    const fpSpec = registered["MX_FOOTPRINT"];
    expect(fpSpec.zLevel).toBe(10);

    const barTs = alignToBarTimestamp(1_700_000_040_000, 60_000);
    const bar = makeSampleBar(barTs, 2);
    const barsMap = new Map<number, FootprintBar>([[barTs, bar]]);

    const makeCtx = () => ({
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      measureText: vi.fn(() => ({ width: 80 })),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "",
      textBaseline: "",
      shadowBlur: 0,
    });

    const mockChart = {
      getVisibleRange: () => ({ from: 0, to: 1 }),
      getDataList: () => [
        { timestamp: barTs, open: 89990, high: 90030, low: 89990, close: 90020, volume: 20 },
        { timestamp: barTs + 60_000, open: 90020, high: 90040, low: 90010, close: 90030, volume: 5 },
      ],
    };
    const mockYAxis = { convertToPixel: (p: number) => 300 - (p - 89990) * 4 };

    // Full LOD dark theme
    const fullCtx = makeCtx();
    fpSpec.draw({
      ctx: fullCtx,
      chart: mockChart,
      indicator: {
        calcParams: [3, 3],
        extendData: {
          displayMode: "avg_size",
          getRealBars: () => barsMap,
          intervalMs: 60_000,
          isCryptoRealFeed: true,
          theme: "dark",
          streamVersion: 1,
        },
      },
      xAxis: { convertToPixel: (idx: number) => 100 + idx * 60 },
      yAxis: mockYAxis,
      bounding: { width: 800, height: 400 },
    });
    expect(fullCtx.fillRect.mock.calls.length).toBeGreaterThan(0);
    expect(fullCtx.fillText.mock.calls.length).toBeGreaterThan(0);
    expect(fullCtx.shadowBlur).toBe(0);

    // Compact LOD (< 36px) light theme: heat bars only, zero fillText
    const compactCtx = makeCtx();
    fpSpec.draw({
      ctx: compactCtx,
      chart: mockChart,
      indicator: {
        calcParams: [3, 3],
        extendData: {
          displayMode: "avg_size",
          getRealBars: () => barsMap,
          intervalMs: 60_000,
          isCryptoRealFeed: true,
          theme: "light",
          streamVersion: 1,
        },
      },
      xAxis: { convertToPixel: (idx: number) => 100 + idx * 20 },
      yAxis: mockYAxis,
      bounding: { width: 800, height: 400 },
    });
    expect(compactCtx.fillRect.mock.calls.length).toBeGreaterThan(0);
    expect(compactCtx.fillText.mock.calls.length).toBe(0);
    expect(compactCtx.shadowBlur).toBe(0);

    vi.doUnmock("klinecharts");
  });
});

describe("Phase D3 — BarStatsStrip Lookback UI & Non-Crypto Parity", () => {
  afterEach(() => {
    cleanup();
    orderflowStreamManager.reset();
    vi.restoreAllMocks();
  });

  const makeFakeChart = () => ({
    getDataList: () => [
      { timestamp: 1_700_000_000_000, volume: 1000, takerBuyVolume: 600, tradesCount: 250 },
    ],
    getVisibleRange: () => ({ from: 0, to: 0 }),
    convertToPixel: () => [{ x: 140 }],
    subscribeAction: vi.fn(),
    unsubscribeAction: vi.fn(),
  });

  it("exports BAR_STATS_STRIP_HEIGHT and BAR_STATS_UNSUPPORTED_HEIGHT cleanly", () => {
    expect(BAR_STATS_STRIP_HEIGHT).toBeGreaterThanOrEqual(BAR_STATS_ROW_HEIGHT * BAR_STATS_ROW_COUNT);
    expect(BAR_STATS_UNSUPPORTED_HEIGHT).toBe(36);
  });

  it("renders 2h/6h/24h lookback controls, progress pill, and Cancel for crypto symbols", () => {
    let listenerRef: ((snap: any) => void) | null = null;
    const backfillSpy = vi
      .spyOn(orderflowStreamManager, "backfillHistoricalRange")
      .mockResolvedValue(0);
    const cancelSpy = vi
      .spyOn(orderflowStreamManager, "cancelHistoricalBackfill")
      .mockImplementation(() => {});
    vi.spyOn(orderflowStreamManager, "getSnapshot").mockReturnValue({
      symbol: "BTCUSDT",
      version: 1,
      status: "live",
      footprintBars: new Map(),
      bubbleClusters: [],
      barCount: 0,
      ticksProcessed: 0,
      backfilled: false,
      lastTickAt: null,
      historyProgress: {
        active: false,
        pagesFetched: 0,
        maxPages: 20,
        ticksLoaded: 0,
        oldestLoadedTs: null,
        cancelled: false,
        error: null,
      },
    });
    vi.spyOn(orderflowStreamManager, "subscribe").mockImplementation((_sym, _opts, cb) => {
      listenerRef = cb;
      return () => {};
    });

    window.localStorage.setItem("mersadx:locale", "en");
    render(
      React.createElement(LocaleProvider, {
        defaultLocale: "en",
        children: React.createElement(BarStatsStrip, {
          chart: makeFakeChart(),
          symbol: "BTCUSDT",
          theme: "dark",
          visible: true,
        }),
      })
    );

    expect(screen.getByTestId("bar-stats-lookback-bar")).toBeTruthy();
    expect(screen.getByTestId("bar-stats-label-col").className).toContain("bg-surface");

    fireEvent.click(screen.getByTestId("bar-stats-lookback-6h"));
    expect(backfillSpy).toHaveBeenCalledWith("BTCUSDT", {
      lookbackMs: 6 * 60 * 60 * 1000,
    });

    // Simulate active backfill progress -> progress pill + Cancel appear
    act(() => {
      listenerRef?.({
        historyProgress: {
          active: true,
          pagesFetched: 4,
          maxPages: 20,
          ticksLoaded: 3820,
          oldestLoadedTs: 1_700_000_000_000,
          cancelled: false,
          error: null,
        },
      });
    });

    expect(screen.getByTestId("bar-stats-history-progress").textContent).toBe("4/20 · 3820");
    fireEvent.click(screen.getByTestId("bar-stats-history-cancel"));
    expect(cancelSpy).toHaveBeenCalledWith("BTCUSDT");
  });

  it("hides lookback bar and preserves exact Crypto-Only badge on non-crypto symbols (EN & AR)", () => {
    window.localStorage.setItem("mersadx:locale", "en");
    const enView = render(
      React.createElement(LocaleProvider, {
        defaultLocale: "en",
        children: React.createElement(BarStatsStrip, {
          chart: makeFakeChart(),
          symbol: "AAPL",
          theme: "light",
          visible: true,
        }),
      })
    );
    expect(screen.queryByTestId("bar-stats-lookback-bar")).toBeNull();
    expect(screen.getByTestId("bar-stats-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_EN
    );
    enView.unmount();

    window.localStorage.setItem("mersadx:locale", "ar");
    render(
      React.createElement(LocaleProvider, {
        defaultLocale: "ar",
        children: React.createElement(BarStatsStrip, {
          chart: makeFakeChart(),
          symbol: "EURUSD=X",
          theme: "dark",
          visible: true,
        }),
      })
    );
    expect(screen.queryByTestId("bar-stats-lookback-bar")).toBeNull();
    expect(screen.getByTestId("bar-stats-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_AR
    );
  });
});
