"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useCallback } from "react";
import {
  fetch24hTicker,
  filterUSDT,
  toTickerView,
  type Ticker24h,
  type TickerView,
  allMiniTickerWsUrl,
} from "@mersadx/shared";

const TICKER_QUERY_KEY = ["binance", "tickers"];
const POLL_INTERVAL = 10000;

function connectTickerWs(
  url: string,
  onMessage: (data: any) => void,
  maxDelayMs = 30000
) {
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let active = true;
  let delay = 1000;

  const connect = () => {
    if (!active) return;
    ws = new WebSocket(url);

    ws.onopen = () => {
      delay = 1000;
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        onMessage(JSON.parse(event.data));
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      ws = null;
      if (!active) return;
      reconnectTimer = setTimeout(() => {
        delay = Math.min(delay * 2, maxDelayMs);
        connect();
      }, delay);
    };

    ws.onerror = () => {
      // silent; onclose will trigger reconnect
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) ws.close();
  };
}

export function useBinanceTickers() {
  const queryClient = useQueryClient();

  const {
    data: restData = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: TICKER_QUERY_KEY,
    queryFn: async () => {
      const raw: Ticker24h[] = (await fetch24hTicker()) as Ticker24h[];
      return filterUSDT(raw).map(toTickerView);
    },
    refetchInterval: POLL_INTERVAL,
    staleTime: 2000,
  });

  // Latest WS price updates keyed by symbol
  const wsPricesRef = useRef<Map<string, Partial<TickerView>>>(new Map());

  const mergeTickers = useCallback(() => {
    if (!restData.length) return restData;
    return restData.map((t) => {
      const ws = wsPricesRef.current.get(t.symbol);
      if (!ws) return t;
      return { ...t, ...ws };
    });
  }, [restData]);

  // WebSocket live updates for !miniTicker@arr with auto-reconnect
  useEffect(() => {
    if (typeof window === "undefined") return;
    const cleanup = connectTickerWs(allMiniTickerWsUrl(), (arr: any) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        const symbol = item?.s;
        if (!symbol || !symbol.endsWith("USDT")) continue;
        const close = Number(item.c);
        const open = Number(item.o);
        if (!Number.isFinite(close)) continue;
        const priceChange = Number.isFinite(open) && open > 0 ? close - open : undefined;
        const priceChangePercent =
          Number.isFinite(open) && open > 0 ? ((close - open) / open) * 100 : undefined;

        const patch: Partial<TickerView> = {
          lastPrice: close,
        };
        if (priceChange !== undefined) patch.priceChange = priceChange;
        if (priceChangePercent !== undefined) patch.priceChangePercent = priceChangePercent;
        if (item.h !== undefined) patch.highPrice = Number(item.h);
        if (item.l !== undefined) patch.lowPrice = Number(item.l);
        if (item.v !== undefined) patch.volume = Number(item.v);
        if (item.q !== undefined) patch.quoteVolume = Number(item.q);

        wsPricesRef.current.set(symbol, patch);
      }
      queryClient.setQueryData<TickerView[]>(TICKER_QUERY_KEY, (old) => {
        if (!old) return old;
        return old.map((t) => {
          const ws = wsPricesRef.current.get(t.symbol);
          if (!ws) return t;
          return { ...t, ...ws };
        });
      });
    });
    return cleanup;
  }, [queryClient]);

  const tickers = mergeTickers();

  return {
    tickers,
    isLoading,
    error,
  };
}
