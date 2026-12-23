// Singleton Ref-Counted Binance @aggTrade Stream Manager (Slice C2)
// Shares ONE WebSocket across MX_FOOTPRINT, MX_VOL_BUBBLES, and split panes per symbol.
// Zero per-tick React setState: flushes batched snapshots every 100ms.
// Strictly $0 free public Binance endpoints; graceful degradation on network errors.

import type { AggTradeTick, FootprintBar, VolumeBubbleCluster } from "@/lib/orderflow-types";
import {
  FootprintRingBuffer,
  MAX_FOOTPRINT_BARS,
  parseBinanceAggTrade,
} from "@/lib/orderflow-footprint";

export const ORDERFLOW_FLUSH_INTERVAL_MS = 100;
export const MAX_RAW_TICKS_PER_FLUSH = 2000;
export const BACKFILL_LIMIT = 1000;

export function buildAggTradeWsPrimaryUrl(symbol: string): string {
  return `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@aggTrade`;
}

export function buildAggTradeWsFallbackUrl(symbol: string): string {
  return `wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@aggTrade`;
}

export function buildAggTradesRestPrimaryUrl(symbol: string, limit = BACKFILL_LIMIT): string {
  return `https://api.binance.com/api/v3/aggTrades?symbol=${encodeURIComponent(symbol.toUpperCase())}&limit=${limit}`;
}

export function buildAggTradesRestFallbackUrl(symbol: string, limit = BACKFILL_LIMIT): string {
  return `https://data-api.binance.vision/api/v3/aggTrades?symbol=${encodeURIComponent(symbol.toUpperCase())}&limit=${limit}`;
}

export type OrderflowStreamStatus = "idle" | "connecting" | "live" | "error" | "closed";

export interface OrderflowStreamOptions {
  intervalMs?: number;
  tickGroupMultiplier?: number;
  imbalanceRatio?: number;
  stackCount?: number;
  backfillRecent?: boolean;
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

export interface OrderflowStreamManagerDeps {
  wsFactory?: (url: string) => WebSocketLike;
  fetchFn?: (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
  flushIntervalMs?: number;
  maxBars?: number;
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
  seenAggIds: Set<number>;
}

const DEFAULT_WS_FACTORY = (url: string): WebSocketLike => {
  return new WebSocket(url) as unknown as WebSocketLike;
};

export class OrderflowStreamManager {
  private channels = new Map<string, StreamChannel>();
  private backfilledSymbols = new Set<string>();
  private wsFactory: (url: string) => WebSocketLike;
  private fetchFn: ((url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>) | null;
  private flushIntervalMs: number;
  private maxBars: number;

  constructor(deps: OrderflowStreamManagerDeps = {}) {
    this.wsFactory = deps.wsFactory ?? DEFAULT_WS_FACTORY;
    this.fetchFn =
      deps.fetchFn ??
      (typeof fetch === "function" ? (url: string) => fetch(url) : null);
    this.flushIntervalMs =
      deps.flushIntervalMs && deps.flushIntervalMs > 0
        ? deps.flushIntervalMs
        : ORDERFLOW_FLUSH_INTERVAL_MS;
    this.maxBars = deps.maxBars && deps.maxBars > 0 ? deps.maxBars : MAX_FOOTPRINT_BARS;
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
        seenAggIds: new Set(),
      };
      this.channels.set(upper, ch);
    } else {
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
