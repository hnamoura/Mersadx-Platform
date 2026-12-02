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
const POLL_INTERVAL = 5000;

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
    staleTime: 0,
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

  // WebSocket live updates for all miniTickers
  useEffect(() => {
    if (typeof window === "undefined") return;
    const ws = new WebSocket(allMiniTickerWsUrl());
    let active = true;

    ws.onmessage = (event: MessageEvent) => {
      if (!active) return;
      try {
        const arr: any[] = JSON.parse(event.data);
        for (const item of arr) {
          const symbol = item.s;
          if (!symbol || !symbol.endsWith("USDT")) continue;
          wsPricesRef.current.set(symbol, {
            lastPrice: Number(item.c),
            priceChange: Number(item.P ?? 0),
            priceChangePercent: Number(item.P ?? 0),
          });
        }
        if (active) {
          queryClient.setQueryData<TickerView[]>(TICKER_QUERY_KEY, (old) => {
            if (!old) return old;
            return old.map((t) => {
              const ws = wsPricesRef.current.get(t.symbol);
              if (!ws) return t;
              return { ...t, ...ws };
            });
          });
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // silent; REST polling keeps data fresh
    };

    return () => {
      active = false;
      ws.close();
    };
  }, [queryClient]);

  const tickers = mergeTickers();

  return {
    tickers,
    isLoading,
    error,
  };
}
