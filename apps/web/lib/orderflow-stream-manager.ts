// Singleton Ref-Counted Binance @aggTrade Stream Manager (Slice C2)
// Shares ONE WebSocket across MX_FOOTPRINT, MX_VOL_BUBBLES, and split panes per symbol.
// Zero per-tick React setState: flushes batched snapshots every 100ms.
// Strictly $0 free public Binance endpoints; graceful degradation on network errors.

import type {
  AggTradeTick,
  FootprintBar,
  OrderflowHistoryProgress,
  VolumeBubbleCluster,
} from "@/lib/orderflow-types";
import {
  FootprintRingBuffer,
  MAX_FOOTPRINT_BARS,
  parseBinanceAggTrade,
} from "@/lib/orderflow-footprint";
import {
  orderflowIdbCache,
  type OrderflowCacheAdapter,
} from "@/lib/orderflow-idb-cache";

export const ORDERFLOW_FLUSH_INTERVAL_MS = 100;
export const MAX_RAW_TICKS_PER_FLUSH = 2000;
export const BACKFILL_LIMIT = 1000;
export const DEFAULT_HISTORY_MAX_PAGES = 20;
export const DEFAULT_HISTORY_PAGE_DELAY_MS = 180;
export const MAX_BINANCE_AGGTRADES_WINDOW_MS = 60 * 60 * 1000; // Binance 1h max startTime/endTime window

const REST_PRIMARY_BASE = "https://api.binance.com/api/v3/aggTrades";
const REST_FALLBACK_BASE = "https://data-api.binance.vision/api/v3/aggTrades";
const MAX_RATE_LIMIT_RETRIES = 3;

export function buildAggTradeWsPrimaryUrl(symbol: string): string {
  return `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@aggTrade`;
}

export function buildAggTradeWsFallbackUrl(symbol: string): string {
  return `wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@aggTrade`;
}

export function buildAggTradesRestPrimaryUrl(symbol: string, limit = BACKFILL_LIMIT): string {
  return `${REST_PRIMARY_BASE}?symbol=${encodeURIComponent(symbol.toUpperCase())}&limit=${limit}`;
}

export function buildAggTradesRestFallbackUrl(symbol: string, limit = BACKFILL_LIMIT): string {
  return `${REST_FALLBACK_BASE}?symbol=${encodeURIComponent(symbol.toUpperCase())}&limit=${limit}`;
}

function buildAggTradesRangeUrl(
  baseUrl: string,
  symbol: string,
  params: { limit?: number; startTime?: number; endTime?: number; fromId?: number }
): string {
  const qs = new URLSearchParams();
  qs.set("symbol", symbol.toUpperCase());
  qs.set("limit", String(Math.min(BACKFILL_LIMIT, Math.max(1, params.limit ?? BACKFILL_LIMIT))));
  if (typeof params.fromId === "number" && Number.isFinite(params.fromId)) {
    // Binance forbids combining fromId with startTime/endTime
    qs.set("fromId", String(Math.floor(params.fromId)));
  } else if (
    typeof params.startTime === "number" &&
    typeof params.endTime === "number" &&
    Number.isFinite(params.startTime) &&
    Number.isFinite(params.endTime)
  ) {
    const endMs = Math.floor(params.endTime);
    const minStartMs = endMs - MAX_BINANCE_AGGTRADES_WINDOW_MS;
    const startMs = Math.max(minStartMs, Math.floor(params.startTime));
    qs.set("startTime", String(startMs));
    qs.set("endTime", String(endMs));
  }
  return `${baseUrl}?${qs.toString()}`;
}

export function createIdleHistoryProgress(maxPages = DEFAULT_HISTORY_MAX_PAGES): OrderflowHistoryProgress {
  return {
    active: false,
    pagesFetched: 0,
    maxPages,
    ticksLoaded: 0,
    oldestLoadedTs: null,
    cancelled: false,
    error: null,
  };
}

function defaultAbortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type OrderflowStreamStatus = "idle" | "connecting" | "live" | "error" | "closed";

export interface OrderflowStreamOptions {
  intervalMs?: number;
  tickGroupMultiplier?: number;
  imbalanceRatio?: number;
  stackCount?: number;
  backfillRecent?: boolean;
}

export interface OrderflowHistoricalBackfillOptions {
  lookbackMs: number;
  maxPages?: number;
  pageDelayMs?: number;
}

export interface OrderflowStreamSnapshot {
  symbol: string;
  version: number;
  status: OrderflowStreamStatus;
  footprintBars: ReadonlyMap<number, FootprintBar>;
  bubbleClusters: VolumeBubbleCluster[];
  barCount: number;
  ticksProcessed: number;
  backfilled: boolean;
  lastTickAt: number | null;
  historyProgress: OrderflowHistoryProgress;
}

export type OrderflowStreamListener = (snapshot: OrderflowStreamSnapshot) => void;

export interface WebSocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  close(): void;
}

export interface FetchResponseLike {
  ok: boolean;
  status?: number;
  json(): Promise<unknown>;
}

export interface OrderflowStreamManagerDeps {
  wsFactory?: (url: string) => WebSocketLike;
  fetchFn?: (url: string, init?: { signal?: AbortSignal }) => Promise<FetchResponseLike>;
  flushIntervalMs?: number;
  maxBars?: number;
  cache?: OrderflowCacheAdapter;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  nowFn?: () => number;
}

interface StreamChannel {
  symbol: string;
  ws: WebSocketLike | null;
  usedFallbackWs: boolean;
  refCount: number;
  status: OrderflowStreamStatus;
  buffer: FootprintRingBuffer;
  listeners: Set<OrderflowStreamListener>;
  pendingTicks: AggTradeTick[];
  flushTimer: ReturnType<typeof setTimeout> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectAttempts: number;
  version: number;
  ticksProcessed: number;
  lastTickAt: number | null;
  backfilled: boolean;
  backfillInFlight: boolean;
  historyAbort: AbortController | null;
  historyProgress: OrderflowHistoryProgress;
  seenAggIds: Set<number>;
}

const DEFAULT_WS_FACTORY = (url: string): WebSocketLike => {
  return new WebSocket(url) as unknown as WebSocketLike;
};

export class OrderflowStreamManager {
  private channels = new Map<string, StreamChannel>();
  private backfilledSymbols = new Set<string>();
  private wsFactory: (url: string) => WebSocketLike;
  private fetchFn: ((url: string, init?: { signal?: AbortSignal }) => Promise<FetchResponseLike>) | null;
  private flushIntervalMs: number;
  private maxBars: number;
  private cache: OrderflowCacheAdapter;
  private sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
  private nowFn: () => number;

  constructor(deps: OrderflowStreamManagerDeps = {}) {
    this.wsFactory = deps.wsFactory ?? DEFAULT_WS_FACTORY;
    this.fetchFn =
      deps.fetchFn ??
      (typeof fetch === "function" ? (url: string, init?: { signal?: AbortSignal }) => fetch(url, init) : null);
    this.flushIntervalMs =
      deps.flushIntervalMs && deps.flushIntervalMs > 0
        ? deps.flushIntervalMs
        : ORDERFLOW_FLUSH_INTERVAL_MS;
    this.maxBars = deps.maxBars && deps.maxBars > 0 ? deps.maxBars : MAX_FOOTPRINT_BARS;
    this.cache = deps.cache ?? orderflowIdbCache;
    this.sleepFn = deps.sleepFn ?? defaultAbortableSleep;
    this.nowFn = deps.nowFn ?? (() => Date.now());
  }

  private normalizeSymbol(symbol: string): string {
    return symbol.trim().toUpperCase();
  }

  getRefCount(symbol: string): number {
    const ch = this.channels.get(this.normalizeSymbol(symbol));
    return ch ? ch.refCount : 0;
  }

  getActiveChannelCount(): number {
    return this.channels.size;
  }

  hasBackfilled(symbol: string): boolean {
    return this.backfilledSymbols.has(this.normalizeSymbol(symbol));
  }

  getSnapshot(symbol: string): OrderflowStreamSnapshot | null {
    const ch = this.channels.get(this.normalizeSymbol(symbol));
    if (!ch) return null;
    return this.buildSnapshot(ch);
  }

  /**
   * Subscribes to the shared real-time @aggTrade stream for a crypto symbol.
   * Multiple subscribers (e.g. Footprint + Volume Bubbles) share ONE WebSocket.
   * Calling the returned unsubscribe function decrements refCount and tears down
   * the WebSocket immediately when refCount hits 0.
   */
  subscribe(
    symbol: string,
    options: OrderflowStreamOptions,
    listener: OrderflowStreamListener
  ): () => void {
    const upper = this.normalizeSymbol(symbol);
    if (!upper) {
      return () => {};
    }

    let ch = this.channels.get(upper);
    if (!ch) {
      ch = {
        symbol: upper,
        ws: null,
        usedFallbackWs: false,
        refCount: 0,
        status: "idle",
        buffer: new FootprintRingBuffer({
          maxBars: this.maxBars,
          intervalMs: options.intervalMs,
          tickGroupMultiplier: options.tickGroupMultiplier,
          imbalanceRatio: options.imbalanceRatio,
          stackCount: options.stackCount,
        }),
        listeners: new Set(),
        pendingTicks: [],
        flushTimer: null,
        reconnectTimer: null,
        reconnectAttempts: 0,
        version: 0,
        ticksProcessed: 0,
        lastTickAt: null,
        backfilled: this.backfilledSymbols.has(upper),
        backfillInFlight: false,
        historyAbort: null,
        historyProgress: createIdleHistoryProgress(),
        seenAggIds: new Set(),
      };
      this.channels.set(upper, ch);
    } else {
      const prevInterval = ch.buffer.getIntervalMs();
      if (options.intervalMs && options.intervalMs > 0 && options.intervalMs !== prevInterval) {
        this.cancelHistoricalBackfill(upper);
      }
      ch.buffer.setOptions({
        intervalMs: options.intervalMs,
        tickGroupMultiplier: options.tickGroupMultiplier,
        imbalanceRatio: options.imbalanceRatio,
        stackCount: options.stackCount,
      });
    }

    ch.refCount += 1;
    ch.listeners.add(listener);

    if (!ch.ws && ch.status !== "connecting") {
      this.openSocket(ch);
    }

    if (options.backfillRecent) {
      void this.backfillRecent(upper);
    }

    // Emit initial snapshot immediately so subscribers know current status
    listener(this.buildSnapshot(ch));

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      const current = this.channels.get(upper);
      if (!current) return;
      current.listeners.delete(listener);
      current.refCount = Math.max(0, current.refCount - 1);
      if (current.refCount === 0) {
        this.teardownChannel(current);
      }
    };
  }

  /**
   * Opt-in single-shot backfill of the last 1000 real aggTrades for a symbol.
   * Strictly capped at 1 HTTP attempt per symbol per session; degrades gracefully on error.
   */
  async backfillRecent(symbol: string): Promise<number> {
    const upper = this.normalizeSymbol(symbol);
    const ch = this.channels.get(upper);
    if (!ch || !this.fetchFn) return 0;
    if (this.backfilledSymbols.has(upper) || ch.backfillInFlight) return 0;

    // Mark attempted BEFORE awaiting so concurrent callers cannot double-fetch
    this.backfilledSymbols.add(upper);
    ch.backfillInFlight = true;

    const urls = [
      buildAggTradesRestPrimaryUrl(upper, BACKFILL_LIMIT),
      buildAggTradesRestFallbackUrl(upper, BACKFILL_LIMIT),
    ];

    let loaded = 0;
    try {
      for (const url of urls) {
        try {
          const res = await this.fetchFn(url);
          if (!res.ok) continue;
          const payload = await res.json();
          if (!Array.isArray(payload)) continue;
          for (let i = 0; i < payload.length; i++) {
            const tick = parseBinanceAggTrade(payload[i]);
            if (tick) {
              this.enqueueTick(ch, tick);
              loaded++;
            }
          }
          break;
        } catch {
          // Try fallback endpoint; if both fail, degrade gracefully
        }
      }
    } finally {
      ch.backfillInFlight = false;
      ch.backfilled = loaded > 0 || ch.backfilled;
      if (loaded > 0 && ch.refCount > 0) {
        this.flushChannelNow(ch);
      }
    }
    return loaded;
  }

  /** Immediately aborts any active historical aggTrades backfill for a symbol. */
  cancelHistoricalBackfill(symbol: string): void {
    const upper = this.normalizeSymbol(symbol);
    const ch = this.channels.get(upper);
    if (!ch || !ch.historyAbort) return;

    const controller = ch.historyAbort;
    ch.historyAbort = null;
    ch.historyProgress = {
      ...ch.historyProgress,
      active: false,
      cancelled: true,
    };
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
    this.notifyListeners(ch);
  }

  /**
   * Fetches paginated historical Binance aggTrades (strictly $0 public endpoints)
   * covering `opts.lookbackMs`, hydrating IndexedDB cache first and persisting
   * newly built closed bars on completion.
   */
  async backfillHistoricalRange(
    symbol: string,
    opts: OrderflowHistoricalBackfillOptions
  ): Promise<number> {
    const upper = this.normalizeSymbol(symbol);
    const ch = this.channels.get(upper);
    if (!ch || !this.fetchFn || ch.refCount === 0) return 0;

    // Prevent concurrent duplicate backfill requests on the same symbol
    if (ch.historyAbort) return 0;

    const lookbackMs = Math.max(60_000, Number.isFinite(opts.lookbackMs) ? opts.lookbackMs : 2 * MAX_BINANCE_AGGTRADES_WINDOW_MS);
    const maxPages = Math.max(
      1,
      Math.min(DEFAULT_HISTORY_MAX_PAGES, Math.floor(opts.maxPages ?? DEFAULT_HISTORY_MAX_PAGES))
    );
    const pageDelayMs = Math.max(
      0,
      Number.isFinite(opts.pageDelayMs) ? opts.pageDelayMs! : DEFAULT_HISTORY_PAGE_DELAY_MS
    );

    const controller = new AbortController();
    ch.historyAbort = controller;
    const intervalMs = ch.buffer.getIntervalMs();
    const nowTs = this.nowFn();
    const targetFromTs = Math.max(0, nowTs - lookbackMs);

    ch.historyProgress = {
      active: true,
      pagesFetched: 0,
      maxPages,
      ticksLoaded: 0,
      oldestLoadedTs: null,
      cancelled: false,
      error: null,
    };
    this.notifyListeners(ch);

    const runSeenIds = new Set<number>();
    let totalTicksLoaded = 0;

    try {
      // 1. Hydrate cached FootprintBars first without clobbering newer live WS bars
      try {
        const cached = await this.cache.loadBars(upper, intervalMs, targetFromTs, nowTs);
        if (controller.signal.aborted || ch.refCount === 0) return totalTicksLoaded;
        if (cached.length > 0) {
          const added = ch.buffer.hydrateBars(cached);
          if (added > 0) {
            let oldest = ch.historyProgress.oldestLoadedTs;
            for (let i = 0; i < cached.length; i++) {
              const ts = cached[i].barTimestamp;
              if (oldest === null || ts < oldest) oldest = ts;
            }
            ch.version += 1;
            ch.historyProgress = {
              ...ch.historyProgress,
              oldestLoadedTs: oldest,
            };
            this.notifyListeners(ch);
          }
        }
      } catch {
        // Cache read failure degrades cleanly to network backfill
      }

      // 2. Paginate newest 1h window backwards to oldest, respecting Binance's 1h window limit
      let windowEnd = nowTs;
      let pagesFetched = 0;

      while (windowEnd > targetFromTs && pagesFetched < maxPages) {
        if (controller.signal.aborted || ch.refCount === 0) break;

        const windowStart = Math.max(targetFromTs, windowEnd - MAX_BINANCE_AGGTRADES_WINDOW_MS);
        let nextFromId: number | undefined;

        while (pagesFetched < maxPages) {
          if (controller.signal.aborted || ch.refCount === 0) break;

          if (pagesFetched > 0 && pageDelayMs > 0) {
            await this.sleepFn(pageDelayMs, controller.signal);
            if (controller.signal.aborted || ch.refCount === 0) break;
          }

          const pageResult = await this.fetchHistoryPage(
            upper,
            nextFromId !== undefined
              ? { limit: BACKFILL_LIMIT, fromId: nextFromId }
              : { limit: BACKFILL_LIMIT, startTime: windowStart, endTime: windowEnd },
            pageDelayMs,
            controller.signal
          );

          if (controller.signal.aborted || ch.refCount === 0) break;

          if (pageResult.error) {
            ch.historyProgress = {
              ...ch.historyProgress,
              error: pageResult.error,
            };
            windowEnd = targetFromTs; // Stop outer loop on fatal error / persistent 429/418
            break;
          }

          const rawItems = pageResult.items;
          pagesFetched += 1;

          let pageAdded = 0;
          let lastAggId = -1;
          let lastTs = -1;
          let oldest = ch.historyProgress.oldestLoadedTs;

          for (let i = 0; i < rawItems.length; i++) {
            const tick = parseBinanceAggTrade(rawItems[i]);
            if (!tick) continue;
            if (tick.aggId > lastAggId) lastAggId = tick.aggId;
            if (tick.timestamp > lastTs) lastTs = tick.timestamp;
            if (runSeenIds.has(tick.aggId) || ch.seenAggIds.has(tick.aggId)) continue;
            runSeenIds.add(tick.aggId);
            if (ch.buffer.ingestTick(tick) !== null) {
              pageAdded += 1;
              totalTicksLoaded += 1;
              ch.ticksProcessed += 1;
              if (oldest === null || tick.timestamp < oldest) {
                oldest = tick.timestamp;
              }
            }
          }

          if (pageAdded > 0) {
            ch.version += 1;
            ch.backfilled = true;
          }

          ch.historyProgress = {
            ...ch.historyProgress,
            pagesFetched,
            ticksLoaded: totalTicksLoaded,
            oldestLoadedTs: oldest,
          };
          this.notifyListeners(ch);

          // Advance forward within the same 1h window using fromId only if full page returned
          if (
            rawItems.length < BACKFILL_LIMIT ||
            lastAggId < 0 ||
            lastTs >= windowEnd
          ) {
            break;
          }
          nextFromId = lastAggId + 1;
        }

        windowEnd = windowStart;
      }

      // 3. Persist closed FootprintBars to IndexedDB cache
      if (!controller.signal.aborted && ch.refCount > 0) {
        try {
          const closedBars = ch.buffer.getClosedBars();
          if (closedBars.length > 0) {
            await this.cache.saveBars(upper, intervalMs, closedBars);
          }
        } catch {
          // Cache persistence failure must never break live stream
        }
      }
    } finally {
      const wasCancelled = controller.signal.aborted || ch.historyProgress.cancelled;
      if (ch.historyAbort === controller) {
        ch.historyAbort = null;
      }
      ch.historyProgress = {
        ...ch.historyProgress,
        active: false,
        cancelled: wasCancelled,
      };
      if (ch.refCount > 0) {
        this.notifyListeners(ch);
      }
    }

    return totalTicksLoaded;
  }

  private async fetchHistoryPage(
    symbol: string,
    params: { limit: number; startTime?: number; endTime?: number; fromId?: number },
    baseDelayMs: number,
    signal: AbortSignal
  ): Promise<{ items: unknown[]; error: string | null }> {
    if (!this.fetchFn) return { items: [], error: "fetch_unavailable" };

    const urls = [
      buildAggTradesRangeUrl(REST_PRIMARY_BASE, symbol, params),
      buildAggTradesRangeUrl(REST_FALLBACK_BASE, symbol, params),
    ];

    let lastRateLimitStatus: number | null = null;

    for (let u = 0; u < urls.length; u++) {
      const url = urls[u];
      for (let retry = 0; retry <= MAX_RATE_LIMIT_RETRIES; retry++) {
        if (signal.aborted) return { items: [], error: null };
        try {
          const res = await this.fetchFn(url, { signal });
          if (res.status === 429 || res.status === 418) {
            lastRateLimitStatus = res.status;
            if (retry < MAX_RATE_LIMIT_RETRIES) {
              const backoffMs = Math.min(8_000, Math.max(200, baseDelayMs || 200) * Math.pow(2, retry + 1));
              await this.sleepFn(backoffMs, signal);
              continue;
            }
            break;
          }
          if (!res.ok) {
            // Try fallback endpoint on non-OK HTTP status
            break;
          }
          const payload = await res.json();
          if (!Array.isArray(payload)) {
            break;
          }
          return { items: payload, error: null };
        } catch (err) {
          if (signal.aborted || (err instanceof Error && err.name === "AbortError")) {
            return { items: [], error: null };
          }
          // Network failure: fall through to fallback endpoint
          break;
        }
      }
    }

    if (lastRateLimitStatus !== null) {
      return { items: [], error: `HTTP ${lastRateLimitStatus}` };
    }
    return { items: [], error: "network_error" };
  }

  private openSocket(ch: StreamChannel): void {
    const url = ch.usedFallbackWs
      ? buildAggTradeWsFallbackUrl(ch.symbol)
      : buildAggTradeWsPrimaryUrl(ch.symbol);
    ch.status = "connecting";

    let opened = false;
    let ws: WebSocketLike;
    try {
      ws = this.wsFactory(url);
    } catch {
      ch.status = "error";
      this.scheduleReconnect(ch, false);
      return;
    }

    ch.ws = ws;

    ws.onopen = () => {
      if (ch.ws !== ws || ch.refCount === 0) return;
      opened = true;
      ch.status = "live";
      ch.reconnectAttempts = 0;
      this.notifyListeners(ch);
    };

    ws.onmessage = (ev) => {
      if (ch.ws !== ws || ch.refCount === 0) return;
      try {
        const parsed = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        const raw =
          parsed && typeof parsed === "object" && "data" in (parsed as Record<string, unknown>)
            ? (parsed as { data: unknown }).data
            : parsed;
        const tick = parseBinanceAggTrade(raw);
        if (!tick) return;
        this.enqueueTick(ch, tick);
        this.scheduleFlush(ch);
      } catch {
        // Ignore malformed WS frame
      }
    };

    ws.onerror = () => {
      if (ch.ws !== ws || ch.refCount === 0) return;
      ch.status = "error";
      if (!opened && !ch.usedFallbackWs) {
        ch.usedFallbackWs = true;
      }
    };

    ws.onclose = () => {
      if (ch.ws !== ws) return;
      ch.ws = null;
      if (ch.refCount === 0) {
        ch.status = "closed";
        return;
      }
      ch.status = "error";
      this.scheduleReconnect(ch, opened);
    };
  }

  private enqueueTick(ch: StreamChannel, tick: AggTradeTick): void {
    // Deduplicate overlapping REST backfill & live WS aggIds
    if (ch.seenAggIds.has(tick.aggId)) return;
    ch.seenAggIds.add(tick.aggId);
    if (ch.seenAggIds.size > 4000) {
      // Keep dedup window bounded
      const iter = ch.seenAggIds.values();
      for (let i = 0; i < 1000; i++) {
        const next = iter.next();
        if (next.done) break;
        ch.seenAggIds.delete(next.value);
      }
    }

    if (ch.pendingTicks.length >= MAX_RAW_TICKS_PER_FLUSH) {
      ch.pendingTicks.shift();
    }
    ch.pendingTicks.push(tick);
  }

  private scheduleFlush(ch: StreamChannel): void {
    if (ch.flushTimer !== null) return;
    ch.flushTimer = setTimeout(() => {
      ch.flushTimer = null;
      if (ch.refCount === 0) return;
      this.flushChannelNow(ch);
    }, this.flushIntervalMs);
  }

  private flushChannelNow(ch: StreamChannel): void {
    if (ch.flushTimer !== null) {
      clearTimeout(ch.flushTimer);
      ch.flushTimer = null;
    }
    if (ch.pendingTicks.length === 0) return;
    const batch = ch.pendingTicks.splice(0, ch.pendingTicks.length);
    for (let i = 0; i < batch.length; i++) {
      const t = batch[i];
      ch.buffer.ingestTick(t);
      ch.ticksProcessed += 1;
      ch.lastTickAt = t.timestamp;
    }
    ch.version += 1;
    this.notifyListeners(ch);
  }

  private scheduleReconnect(ch: StreamChannel, wasOpen: boolean): void {
    if (ch.reconnectTimer !== null || ch.refCount === 0) return;
    const delay = !wasOpen && ch.reconnectAttempts === 0
      ? 250
      : Math.min(30_000, 1000 * Math.pow(2, ch.reconnectAttempts));
    ch.reconnectAttempts += 1;
    ch.reconnectTimer = setTimeout(() => {
      ch.reconnectTimer = null;
      if (ch.refCount === 0) return;
      this.openSocket(ch);
    }, delay);
  }

  private buildSnapshot(ch: StreamChannel): OrderflowStreamSnapshot {
    return {
      symbol: ch.symbol,
      version: ch.version,
      status: ch.status,
      footprintBars: ch.buffer.getBarsMap(),
      bubbleClusters: ch.buffer.getBubbleClusters(0),
      barCount: ch.buffer.getBarCount(),
      ticksProcessed: ch.ticksProcessed,
      backfilled: ch.backfilled,
      lastTickAt: ch.lastTickAt,
      historyProgress: { ...ch.historyProgress },
    };
  }

  private notifyListeners(ch: StreamChannel): void {
    if (ch.listeners.size === 0) return;
    const snap = this.buildSnapshot(ch);
    for (const listener of ch.listeners) {
      listener(snap);
    }
  }

  private teardownChannel(ch: StreamChannel): void {
    if (ch.historyAbort) {
      const controller = ch.historyAbort;
      ch.historyAbort = null;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
    }
    if (ch.flushTimer !== null) {
      clearTimeout(ch.flushTimer);
      ch.flushTimer = null;
    }
    if (ch.reconnectTimer !== null) {
      clearTimeout(ch.reconnectTimer);
      ch.reconnectTimer = null;
    }
    const ws = ch.ws;
    ch.ws = null;
    ch.status = "closed";
    ch.pendingTicks.length = 0;
    ch.buffer.clear();
    ch.seenAggIds.clear();
    ch.listeners.clear();
    this.channels.delete(ch.symbol);
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  /** Teardown all active channels (useful for tests/cleanup). */
  reset(): void {
    for (const ch of Array.from(this.channels.values())) {
      this.teardownChannel(ch);
    }
    this.backfilledSymbols.clear();
  }
}

export const orderflowStreamManager = new OrderflowStreamManager();
