"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  fetch24hTicker,
  filterUSDT,
  toTickerView,
  type Ticker24h,
  type TickerView,
  allMiniTickerWsUrl,
} from "@mersadx/shared";

const TICKER_QUERY_KEY = ["binance", "tickers"];
const POLL_INTERVAL = 15000;

// Shared singleton WebSocket state so multiple mounted consumers reuse 1 WS connection.
const wsPrices = new Map<string, Partial<TickerView>>();
const listeners = new Set<() => void>();
let wsSubscribers = 0;
let wsInstance: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
let sharedQueryClient: QueryClient | null = null;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (sharedQueryClient) {
      sharedQueryClient.setQueryData<TickerView[]>(TICKER_QUERY_KEY, (old) => {
        if (!old) return old;
        return old.map((t) => {
          const patch = wsPrices.get(t.symbol);
          return patch ? { ...t, ...patch } : t;
        });
      });
    }
    for (const cb of listeners) cb();
  }, 500);
}

function startSharedWs() {
  if (typeof window === "undefined" || wsInstance || wsSubscribers <= 0) return;
  const ws = new WebSocket(allMiniTickerWsUrl());
  wsInstance = ws;

  ws.onopen = () => {
    reconnectDelay = 1000;
  };

  ws.onmessage = (event: MessageEvent) => {
    try {
      const arr = JSON.parse(event.data);
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        const symbol = item?.s;
        if (!symbol || !symbol.endsWith("USDT")) continue;
        const close = Number(item.c);
        const open = Number(item.o);
        if (!Number.isFinite(close)) continue;

        const patch: Partial<TickerView> = { lastPrice: close };
        if (Number.isFinite(open) && open > 0) {
          patch.priceChange = close - open;
          patch.priceChangePercent = ((close - open) / open) * 100;
        }
        if (item.h !== undefined) patch.highPrice = Number(item.h);
        if (item.l !== undefined) patch.lowPrice = Number(item.l);
        if (item.v !== undefined) patch.volume = Number(item.v);
        if (item.q !== undefined) patch.quoteVolume = Number(item.q);

        wsPrices.set(symbol, patch);
      }
      scheduleFlush();
    } catch {
      // ignore malformed WS frames
    }
  };

  ws.onclose = () => {
    wsInstance = null;
    if (wsSubscribers <= 0) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelay = Math.min(reconnectDelay * 2, 30000);
      startSharedWs();
    }, reconnectDelay);
  };

  ws.onerror = () => {
    // onclose handles reconnect
  };
}

function stopSharedWsIfUnused() {
  if (wsSubscribers > 0) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (wsInstance) {
    wsInstance.close();
    wsInstance = null;
  }
}

export function useBinanceTickers() {
  const queryClient = useQueryClient();
  const [tick, setTick] = useState(0);

  const {
    data: restData = [],
    isLoading,
    error,
    dataUpdatedAt,
  } = useQuery({
    queryKey: TICKER_QUERY_KEY,
    queryFn: async () => {
      const raw: Ticker24h[] = (await fetch24hTicker()) as Ticker24h[];
      return filterUSDT(raw).map(toTickerView);
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 4000,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    sharedQueryClient = queryClient;
    wsSubscribers += 1;
    const onFlush = () => setTick((n) => n + 1);
    listeners.add(onFlush);
    startSharedWs();

    return () => {
      listeners.delete(onFlush);
      wsSubscribers = Math.max(0, wsSubscribers - 1);
      stopSharedWsIfUnused();
    };
  }, [queryClient]);

  const tickers = useMemo(() => {
    void tick;
    if (!restData.length) return restData;
    return restData.map((t) => {
      const ws = wsPrices.get(t.symbol);
      return ws ? { ...t, ...ws } : t;
    });
  }, [restData, tick]);

  return {
    tickers,
    isLoading,
    error,
    dataUpdatedAt,
  };
}
