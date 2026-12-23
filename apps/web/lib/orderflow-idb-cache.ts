// Resilient Client-Side IndexedDB Cache for Historical FootprintBars (Slice D3)
// DB: mersadx_orderflow_v1 | Store: footprint_bars
// Limits: MAX_CACHE_ENTRIES = 1_500 | CACHE_TTL_MS = 24h
// SSR-safe & private-mode safe: degrades cleanly to in-memory fallback without throwing.

import type { FootprintBar, FootprintBucket } from "@/lib/orderflow-types";

export const ORDERFLOW_IDB_NAME = "mersadx_orderflow_v1";
export const ORDERFLOW_IDB_VERSION = 1;
export const ORDERFLOW_IDB_STORE = "footprint_bars";
export const MAX_CACHE_ENTRIES = 1_500;
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface CachedFootprintEntry {
  key: string;
  symbol: string;
  intervalMs: number;
  barTimestamp: number;
  cachedAt: number;
  bar: FootprintBar;
}

export interface OrderflowCacheAdapter {
  loadBars(
    symbol: string,
    intervalMs: number,
    fromTs: number,
    toTs: number
  ): Promise<FootprintBar[]>;
  saveBars(
    symbol: string,
    intervalMs: number,
    bars: readonly FootprintBar[]
  ): Promise<void>;
  evictExpiredAndExcess(nowMs?: number): Promise<number>;
  clearSymbol(symbol: string): Promise<void>;
}

export interface OrderflowIdbCacheOptions {
  idbFactory?: IDBFactory | null;
  now?: () => number;
  maxEntries?: number;
  ttlMs?: number;
}

function makeCacheKey(symbol: string, intervalMs: number, barTimestamp: number): string {
  return `${symbol.trim().toUpperCase()}:${intervalMs}:${barTimestamp}`;
}

function cloneBucket(b: FootprintBucket): FootprintBucket {
  return {
    priceLevel: b.priceLevel,
    priceMid: b.priceMid,
    bidVol: b.bidVol,
    askVol: b.askVol,
    totalVol: b.totalVol,
    delta: b.delta,
    tradesCount: b.tradesCount,
    isPoc: Boolean(b.isPoc),
    imbalance: b.imbalance === "buy" || b.imbalance === "sell" ? b.imbalance : null,
    isStackedImbalance: Boolean(b.isStackedImbalance),
  };
}

/** Converts a FootprintBar into a plain structured-clone-safe object preserving all fields. */
export function serializeFootprintBar(bar: FootprintBar): FootprintBar {
  return {
    barTimestamp: bar.barTimestamp,
    tickStep: bar.tickStep,
    buckets: Array.isArray(bar.buckets) ? bar.buckets.map(cloneBucket) : [],
    totalBidVol: bar.totalBidVol,
    totalAskVol: bar.totalAskVol,
    totalVol: bar.totalVol,
    delta: bar.delta,
    tradesCount: bar.tradesCount,
    pocPrice: bar.pocPrice,
    unfinishedHigh: Boolean(bar.unfinishedHigh),
    unfinishedLow: Boolean(bar.unfinishedLow),
    stackedBuyRuns: Array.isArray(bar.stackedBuyRuns)
      ? bar.stackedBuyRuns.map((r) => ({
          startPrice: r.startPrice,
          endPrice: r.endPrice,
          count: r.count,
        }))
      : [],
    stackedSellRuns: Array.isArray(bar.stackedSellRuns)
      ? bar.stackedSellRuns.map((r) => ({
          startPrice: r.startPrice,
          endPrice: r.endPrice,
          count: r.count,
        }))
      : [],
    isRealTickData: true,
  };
}

/** Validates and reconstructs a FootprintBar from a cached plain record. */
export function deserializeFootprintBar(raw: unknown): FootprintBar | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<FootprintBar>;
  if (
    r.isRealTickData !== true ||
    typeof r.barTimestamp !== "number" ||
    !Number.isFinite(r.barTimestamp) ||
    typeof r.tickStep !== "number" ||
    !Number.isFinite(r.tickStep) ||
    !Array.isArray(r.buckets) ||
    r.buckets.length === 0
  ) {
    return null;
  }

  const buckets: FootprintBucket[] = [];
  for (let i = 0; i < r.buckets.length; i++) {
    const b = r.buckets[i];
    if (
      !b ||
      typeof b.priceLevel !== "number" ||
      typeof b.priceMid !== "number" ||
      typeof b.bidVol !== "number" ||
      typeof b.askVol !== "number" ||
      typeof b.tradesCount !== "number"
    ) {
      continue;
    }
    buckets.push(cloneBucket(b));
  }
  if (buckets.length === 0) return null;

  return {
    barTimestamp: r.barTimestamp,
    tickStep: r.tickStep,
    buckets,
    totalBidVol: typeof r.totalBidVol === "number" ? r.totalBidVol : 0,
    totalAskVol: typeof r.totalAskVol === "number" ? r.totalAskVol : 0,
    totalVol: typeof r.totalVol === "number" ? r.totalVol : 0,
    delta: typeof r.delta === "number" ? r.delta : 0,
    tradesCount: typeof r.tradesCount === "number" ? r.tradesCount : 0,
    pocPrice: typeof r.pocPrice === "number" ? r.pocPrice : buckets[0].priceMid,
    unfinishedHigh: Boolean(r.unfinishedHigh),
    unfinishedLow: Boolean(r.unfinishedLow),
    stackedBuyRuns: Array.isArray(r.stackedBuyRuns)
      ? r.stackedBuyRuns.map((x) => ({
          startPrice: Number(x.startPrice),
          endPrice: Number(x.endPrice),
          count: Number(x.count),
        }))
      : [],
    stackedSellRuns: Array.isArray(r.stackedSellRuns)
      ? r.stackedSellRuns.map((x) => ({
          startPrice: Number(x.startPrice),
          endPrice: Number(x.endPrice),
          count: Number(x.count),
        }))
      : [],
    isRealTickData: true,
  };
}

function evictFromMap(
  store: Map<string, CachedFootprintEntry>,
  nowMs: number,
  ttlMs: number,
  maxEntries: number
): number {
  let evicted = 0;

  // Pass 1: evict expired entries
  for (const [key, entry] of Array.from(store.entries())) {
    if (nowMs - entry.cachedAt >= ttlMs) {
      store.delete(key);
      evicted += 1;
    }
  }

  // Pass 2: evict oldest cachedAt entries if count exceeds maxEntries
  if (store.size > maxEntries) {
    const entries = Array.from(store.values()).sort(
      (a, b) => a.cachedAt - b.cachedAt || a.barTimestamp - b.barTimestamp
    );
    const excess = entries.length - maxEntries;
    for (let i = 0; i < excess; i++) {
      if (store.delete(entries[i].key)) {
        evicted += 1;
      }
    }
  }

  return evicted;
}

/** Deterministic in-memory fallback adapter used in SSR, private mode, or test environments. */
export function createOrderflowMemoryCache(
  opts: Omit<OrderflowIdbCacheOptions, "idbFactory"> = {}
): OrderflowCacheAdapter {
  const now = opts.now ?? (() => Date.now());
  const maxEntries =
    opts.maxEntries && opts.maxEntries > 0 ? Math.floor(opts.maxEntries) : MAX_CACHE_ENTRIES;
  const ttlMs = opts.ttlMs && opts.ttlMs > 0 ? opts.ttlMs : CACHE_TTL_MS;
  const store = new Map<string, CachedFootprintEntry>();

  return {
    async loadBars(symbol, intervalMs, fromTs, toTs) {
      const upper = symbol.trim().toUpperCase();
      if (!upper) return [];
      const tsNow = now();
      const out: FootprintBar[] = [];
      for (const [key, entry] of Array.from(store.entries())) {
        if (tsNow - entry.cachedAt >= ttlMs) {
          store.delete(key);
          continue;
        }
        if (
          entry.symbol === upper &&
          entry.intervalMs === intervalMs &&
          entry.barTimestamp >= fromTs &&
          entry.barTimestamp <= toTs
        ) {
          const decoded = deserializeFootprintBar(entry.bar);
          if (decoded) out.push(decoded);
        }
      }
      out.sort((a, b) => a.barTimestamp - b.barTimestamp);
      return out;
    },

    async saveBars(symbol, intervalMs, bars) {
      const upper = symbol.trim().toUpperCase();
      if (!upper || !bars || bars.length === 0) return;
      const tsNow = now();
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        if (!bar || !bar.isRealTickData || !Number.isFinite(bar.barTimestamp)) continue;
        if (!Array.isArray(bar.buckets) || bar.buckets.length === 0) continue;
        const key = makeCacheKey(upper, intervalMs, bar.barTimestamp);
        store.set(key, {
          key,
          symbol: upper,
          intervalMs,
          barTimestamp: bar.barTimestamp,
          cachedAt: tsNow,
          bar: serializeFootprintBar(bar),
        });
      }
      evictFromMap(store, tsNow, ttlMs, maxEntries);
    },

    async evictExpiredAndExcess(nowMs) {
      return evictFromMap(store, nowMs ?? now(), ttlMs, maxEntries);
    },

    async clearSymbol(symbol) {
      const upper = symbol.trim().toUpperCase();
      for (const [key, entry] of Array.from(store.entries())) {
        if (entry.symbol === upper) {
          store.delete(key);
        }
      }
    },
  };
}

function getDefaultIdbFactory(): IDBFactory | null {
  try {
    if (typeof indexedDB === "undefined") return null;
    return indexedDB;
  } catch {
    return null;
  }
}

/**
 * Resilient IndexedDB-backed OrderflowCacheAdapter.
 * Automatically degrades to the in-memory fallback when IndexedDB is unavailable,
 * throws SecurityError (private browsing), or throws QuotaExceededError.
 */
export function createOrderflowIdbCache(
  opts: OrderflowIdbCacheOptions = {}
): OrderflowCacheAdapter {
  const now = opts.now ?? (() => Date.now());
  const maxEntries =
    opts.maxEntries && opts.maxEntries > 0 ? Math.floor(opts.maxEntries) : MAX_CACHE_ENTRIES;
  const ttlMs = opts.ttlMs && opts.ttlMs > 0 ? opts.ttlMs : CACHE_TTL_MS;
  const memoryFallback = createOrderflowMemoryCache({ now, maxEntries, ttlMs });

  let dbPromise: Promise<IDBDatabase | null> | null = null;
  let disabled = false;

  const getFactory = (): IDBFactory | null => {
    if (opts.idbFactory !== undefined) return opts.idbFactory;
    return getDefaultIdbFactory();
  };

  const openDb = (): Promise<IDBDatabase | null> => {
    if (disabled) return Promise.resolve(null);
    const factory = getFactory();
    if (!factory) {
      disabled = true;
      return Promise.resolve(null);
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = factory.open(ORDERFLOW_IDB_NAME, ORDERFLOW_IDB_VERSION);
        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(ORDERFLOW_IDB_STORE)) {
              const store = db.createObjectStore(ORDERFLOW_IDB_STORE, { keyPath: "key" });
              store.createIndex("by_symbol_interval", ["symbol", "intervalMs", "barTimestamp"], {
                unique: false,
              });
              store.createIndex("by_cached_at", "cachedAt", { unique: false });
            }
          } catch {
            // Upgrade error handled cleanly via fallback
          }
        };
        req.onsuccess = () => {
          resolve(req.result);
        };
        req.onerror = () => {
          disabled = true;
          resolve(null);
        };
        req.onblocked = () => {
          disabled = true;
          resolve(null);
        };
      } catch {
        disabled = true;
        resolve(null);
      }
    });

    return dbPromise;
  };

  const idbReadAll = (db: IDBDatabase): Promise<CachedFootprintEntry[]> =>
    new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(ORDERFLOW_IDB_STORE, "readonly");
        const store = tx.objectStore(ORDERFLOW_IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          resolve(Array.isArray(req.result) ? (req.result as CachedFootprintEntry[]) : []);
        };
        req.onerror = () => reject(req.error ?? new Error("IDB getAll failed"));
      } catch (err) {
        reject(err);
      }
    });

  const idbDeleteKeys = (db: IDBDatabase, keys: string[]): Promise<void> =>
    new Promise((resolve, reject) => {
      if (keys.length === 0) {
        resolve();
        return;
      }
      try {
        const tx = db.transaction(ORDERFLOW_IDB_STORE, "readwrite");
        const store = tx.objectStore(ORDERFLOW_IDB_STORE);
        for (let i = 0; i < keys.length; i++) {
          store.delete(keys[i]);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IDB delete failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IDB delete aborted"));
      } catch (err) {
        reject(err);
      }
    });

  const evictInDb = async (db: IDBDatabase, nowMs: number): Promise<number> => {
    const all = await idbReadAll(db);
    const toDelete: string[] = [];
    const alive: CachedFootprintEntry[] = [];

    for (let i = 0; i < all.length; i++) {
      const entry = all[i];
      if (!entry || typeof entry.cachedAt !== "number" || nowMs - entry.cachedAt >= ttlMs) {
        if (entry?.key) toDelete.push(entry.key);
      } else {
        alive.push(entry);
      }
    }

    if (alive.length > maxEntries) {
      alive.sort((a, b) => a.cachedAt - b.cachedAt || a.barTimestamp - b.barTimestamp);
      const excess = alive.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        toDelete.push(alive[i].key);
      }
    }

    if (toDelete.length > 0) {
      await idbDeleteKeys(db, toDelete);
    }
    return toDelete.length;
  };

  return {
    async loadBars(symbol, intervalMs, fromTs, toTs) {
      const upper = symbol.trim().toUpperCase();
      if (!upper) return [];
      const db = await openDb();
      if (!db) {
        return memoryFallback.loadBars(upper, intervalMs, fromTs, toTs);
      }
      try {
        const tsNow = now();
        const all = await idbReadAll(db);
        const expiredKeys: string[] = [];
        const out: FootprintBar[] = [];

        for (let i = 0; i < all.length; i++) {
          const entry = all[i];
          if (!entry) continue;
          if (typeof entry.cachedAt !== "number" || tsNow - entry.cachedAt >= ttlMs) {
            if (entry.key) expiredKeys.push(entry.key);
            continue;
          }
          if (
            entry.symbol === upper &&
            entry.intervalMs === intervalMs &&
            entry.barTimestamp >= fromTs &&
            entry.barTimestamp <= toTs
          ) {
            const decoded = deserializeFootprintBar(entry.bar);
            if (decoded) out.push(decoded);
          }
        }

        if (expiredKeys.length > 0) {
          void idbDeleteKeys(db, expiredKeys).catch(() => {});
        }
        out.sort((a, b) => a.barTimestamp - b.barTimestamp);
        return out;
      } catch {
        disabled = true;
        return memoryFallback.loadBars(upper, intervalMs, fromTs, toTs);
      }
    },

    async saveBars(symbol, intervalMs, bars) {
      const upper = symbol.trim().toUpperCase();
      if (!upper || !bars || bars.length === 0) return;

      const db = await openDb();
      if (!db) {
        await memoryFallback.saveBars(upper, intervalMs, bars);
        return;
      }

      const tsNow = now();
      const entries: CachedFootprintEntry[] = [];
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        if (!bar || !bar.isRealTickData || !Number.isFinite(bar.barTimestamp)) continue;
        if (!Array.isArray(bar.buckets) || bar.buckets.length === 0) continue;
        entries.push({
          key: makeCacheKey(upper, intervalMs, bar.barTimestamp),
          symbol: upper,
          intervalMs,
          barTimestamp: bar.barTimestamp,
          cachedAt: tsNow,
          bar: serializeFootprintBar(bar),
        });
      }
      if (entries.length === 0) return;

      try {
        await new Promise<void>((resolve, reject) => {
          try {
            const tx = db.transaction(ORDERFLOW_IDB_STORE, "readwrite");
            const store = tx.objectStore(ORDERFLOW_IDB_STORE);
            for (let i = 0; i < entries.length; i++) {
              store.put(entries[i]);
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error("IDB put failed"));
            tx.onabort = () => reject(tx.error ?? new Error("IDB put aborted"));
          } catch (err) {
            reject(err);
          }
        });
        await evictInDb(db, tsNow);
      } catch {
        // Handles QuotaExceededError / SecurityError gracefully via memory fallback
        // and prevents split-brain between IDB and in-memory state.
        disabled = true;
        await memoryFallback.saveBars(upper, intervalMs, bars);
      }
    },

    async evictExpiredAndExcess(nowMs) {
      const tsNow = nowMs ?? now();
      const db = await openDb();
      if (!db) {
        return memoryFallback.evictExpiredAndExcess(tsNow);
      }
      try {
        return await evictInDb(db, tsNow);
      } catch {
        return memoryFallback.evictExpiredAndExcess(tsNow);
      }
    },

    async clearSymbol(symbol) {
      const upper = symbol.trim().toUpperCase();
      if (!upper) return;
      await memoryFallback.clearSymbol(upper);
      const db = await openDb();
      if (!db) return;
      try {
        const all = await idbReadAll(db);
        const keys = all
          .filter((e) => e && e.symbol === upper && typeof e.key === "string")
          .map((e) => e.key);
        if (keys.length > 0) {
          await idbDeleteKeys(db, keys);
        }
      } catch {
        // Degrade cleanly
      }
    },
  };
}

export const orderflowIdbCache: OrderflowCacheAdapter = createOrderflowIdbCache();
