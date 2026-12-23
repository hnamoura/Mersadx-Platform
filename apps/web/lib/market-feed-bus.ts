"use client";

import type { TickerView } from "@mersadx/shared";
import { allMiniTickerWsUrl, isSupportedBinanceQuote } from "@mersadx/shared";
import {
  shouldTriggerGapRecovery,
  type GapRecoveryReason,
} from "@/lib/chart-gap-recovery";

export type MiniTickerListener = (tickers: Map<string, Partial<TickerView>>) => void;
export type RecoveryListener = (reason: GapRecoveryReason, hiddenMs: number) => void;

type KlineSubscriber = {
  onMessage: (data: any) => void;
  onStatus?: (status: "connected" | "reconnecting") => void;
};

type KlineChannel = {
  ws: WebSocket | null;
  subscribers: Set<KlineSubscriber>;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  delayMs: number;
  lastStatus: "connected" | "reconnecting";
};

/**
 * Shared client-side WebSocket multiplexer so Watchlist, Screener, Heatmap,
 * Portfolio, and multi-pane KLineChart instances share a single !miniTicker@arr
 * connection and deduplicate identical @kline_* channels.
 */
class MarketFeedBus {
  private miniPrices = new Map<string, Partial<TickerView>>();
  private miniListeners = new Set<MiniTickerListener>();
  private miniWs: WebSocket | null = null;
  private miniReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private miniFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private miniDelayMs = 1000;

  private klineChannels = new Map<string, KlineChannel>();
  private recoveryListeners = new Set<RecoveryListener>();
  private lifecycleBound = false;
  private hiddenAtMs: number | null = null;

  private readonly onVisibilityChange = () => {
    if (typeof document === "undefined") return;
    if (document.visibilityState === "hidden") {
      if (this.hiddenAtMs === null) {
        this.hiddenAtMs = Date.now();
      }
      return;
    }
    if (document.visibilityState === "visible") {
      const hiddenMs = this.hiddenAtMs !== null ? Math.max(0, Date.now() - this.hiddenAtMs) : 0;
      this.hiddenAtMs = null;
      if (shouldTriggerGapRecovery(hiddenMs, "visibility")) {
        this.triggerRecovery("visibility", hiddenMs);
      }
    }
  };

  private readonly onOnline = () => {
    const hiddenMs = this.hiddenAtMs !== null ? Math.max(0, Date.now() - this.hiddenAtMs) : 0;
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      this.hiddenAtMs = null;
    }
    if (shouldTriggerGapRecovery(hiddenMs, "online")) {
      this.triggerRecovery("online", hiddenMs);
    }
  };

  private ensureLifecycleListeners() {
    if (this.lifecycleBound) return;
    if (typeof window === "undefined" || typeof document === "undefined") return;
    this.lifecycleBound = true;
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("online", this.onOnline);
    if (document.visibilityState === "hidden" && this.hiddenAtMs === null) {
      this.hiddenAtMs = Date.now();
    }
  }

  private reconnectStaleSockets() {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;

    if (this.miniListeners.size > 0) {
      if (this.miniReconnectTimer) {
        clearTimeout(this.miniReconnectTimer);
        this.miniReconnectTimer = null;
      }
      this.miniDelayMs = 1000;
      if (this.miniWs) {
        const oldMini = this.miniWs;
        this.miniWs = null;
        oldMini.onopen = null;
        oldMini.onmessage = null;
        oldMini.onclose = null;
        oldMini.onerror = null;
        try {
          oldMini.close();
        } catch {
          // ignore close errors on stale sockets
        }
      }
      this.ensureMiniWs();
    }

    for (const [url, ch] of this.klineChannels.entries()) {
      if (ch.subscribers.size === 0) continue;
      if (ch.reconnectTimer) {
        clearTimeout(ch.reconnectTimer);
        ch.reconnectTimer = null;
      }
      ch.delayMs = 1000;
      ch.lastStatus = "reconnecting";
      for (const sub of ch.subscribers) sub.onStatus?.("reconnecting");
      if (ch.ws) {
        const oldWs = ch.ws;
        ch.ws = null;
        oldWs.onopen = null;
        oldWs.onmessage = null;
        oldWs.onclose = null;
        oldWs.onerror = null;
        try {
          oldWs.close();
        } catch {
          // ignore close errors on stale sockets
        }
      }
      this.connectKlineChannel(url, ch);
    }
  }

  private triggerRecovery(reason: GapRecoveryReason, hiddenMs: number) {
    this.reconnectStaleSockets();
    for (const listener of Array.from(this.recoveryListeners)) {
      try {
        listener(reason, hiddenMs);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  subscribeRecovery(cb: RecoveryListener): () => void {
    this.ensureLifecycleListeners();
    this.recoveryListeners.add(cb);
    return () => {
      this.recoveryListeners.delete(cb);
    };
  }

  getSnapshot(): Map<string, Partial<TickerView>> {
    return this.miniPrices;
  }

  private scheduleMiniFlush() {
    if (this.miniFlushTimer) return;
    this.miniFlushTimer = setTimeout(() => {
      this.miniFlushTimer = null;
      for (const cb of this.miniListeners) {
        cb(this.miniPrices);
      }
    }, 450);
  }

  private ensureMiniWs() {
    if (typeof window === "undefined" || this.miniWs || this.miniListeners.size === 0) return;
    if (typeof WebSocket === "undefined") return;
    const ws = new WebSocket(allMiniTickerWsUrl());
    this.miniWs = ws;

    ws.onopen = () => {
      this.miniDelayMs = 1000;
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const arr = JSON.parse(event.data);
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
          const symbol = item?.s;
          if (!symbol || !isSupportedBinanceQuote(symbol)) continue;
          const close = Number(item.c);
          const open = Number(item.o);
          if (!Number.isFinite(close)) continue;

          const priceChange = Number.isFinite(open) && open > 0 ? close - open : 0;
          const priceChangePercent = Number.isFinite(open) && open > 0 ? ((close - open) / open) * 100 : 0;
          this.miniPrices.set(symbol, {
            symbol,
            lastPrice: close,
            priceChange,
            priceChangePercent,
            highPrice: item.h !== undefined ? Number(item.h) : close,
            lowPrice: item.l !== undefined ? Number(item.l) : close,
            volume: item.v !== undefined ? Number(item.v) : 0,
            quoteVolume: item.q !== undefined ? Number(item.q) : 0,
          });
        }
        this.scheduleMiniFlush();
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.miniWs = null;
      if (this.miniListeners.size === 0) return;
      if (this.miniReconnectTimer) clearTimeout(this.miniReconnectTimer);
      this.miniReconnectTimer = setTimeout(() => {
        this.miniReconnectTimer = null;
        this.miniDelayMs = Math.min(this.miniDelayMs * 2, 30000);
        this.ensureMiniWs();
      }, this.miniDelayMs);
    };

    ws.onerror = () => {
      // onclose triggers exponential backoff
    };
  }

  subscribeMiniTickers(listener: MiniTickerListener): () => void {
    this.ensureLifecycleListeners();
    this.miniListeners.add(listener);
    this.ensureMiniWs();
    if (this.miniPrices.size > 0) {
      listener(this.miniPrices);
    }
    return () => {
      this.miniListeners.delete(listener);
      if (this.miniListeners.size === 0) {
        if (this.miniReconnectTimer) {
          clearTimeout(this.miniReconnectTimer);
          this.miniReconnectTimer = null;
        }
        if (this.miniFlushTimer) {
          clearTimeout(this.miniFlushTimer);
          this.miniFlushTimer = null;
        }
        if (this.miniWs) {
          this.miniWs.close();
          this.miniWs = null;
        }
      }
    };
  }

  private connectKlineChannel(url: string, ch: KlineChannel) {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;
    if (ch.ws || ch.subscribers.size === 0) return;

    const ws = new WebSocket(url);
    ch.ws = ws;

    ws.onopen = () => {
      ch.delayMs = 1000;
      ch.lastStatus = "connected";
      for (const sub of ch.subscribers) sub.onStatus?.("connected");
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data);
        for (const sub of ch.subscribers) {
          sub.onMessage(parsed);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      ch.ws = null;
      if (ch.subscribers.size === 0) return;
      ch.lastStatus = "reconnecting";
      for (const sub of ch.subscribers) sub.onStatus?.("reconnecting");
      if (ch.reconnectTimer) clearTimeout(ch.reconnectTimer);
      ch.reconnectTimer = setTimeout(() => {
        ch.reconnectTimer = null;
        ch.delayMs = Math.min(ch.delayMs * 2, 30000);
        this.connectKlineChannel(url, ch);
      }, ch.delayMs);
    };

    ws.onerror = () => {
      // onclose triggers reconnect
    };
  }

  subscribeKlineStream(
    wsUrl: string,
    onMessage: (data: any) => void,
    onStatus?: (status: "connected" | "reconnecting") => void
  ): () => void {
    this.ensureLifecycleListeners();
    let ch = this.klineChannels.get(wsUrl);
    if (!ch) {
      ch = {
        ws: null,
        subscribers: new Set(),
        reconnectTimer: null,
        delayMs: 1000,
        lastStatus: "reconnecting",
      };
      this.klineChannels.set(wsUrl, ch);
    }
    const sub: KlineSubscriber = { onMessage, onStatus };
    ch.subscribers.add(sub);
    if (ch.ws && ch.lastStatus === "connected") {
      onStatus?.("connected");
    }
    this.connectKlineChannel(wsUrl, ch);

    return () => {
      const current = this.klineChannels.get(wsUrl);
      if (!current) return;
      current.subscribers.delete(sub);
      if (current.subscribers.size === 0) {
        if (current.reconnectTimer) {
          clearTimeout(current.reconnectTimer);
          current.reconnectTimer = null;
        }
        if (current.ws) {
          current.ws.close();
          current.ws = null;
        }
        this.klineChannels.delete(wsUrl);
      }
    };
  }
}

export const marketFeedBus = new MarketFeedBus();
