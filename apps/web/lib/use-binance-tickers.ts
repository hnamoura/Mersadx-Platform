"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  fetch24hTicker,
  filterUSDT,
  toTickerView,
  type Ticker24h,
  type TickerView,
} from "@mersadx/shared";
import { marketFeedBus } from "@/lib/market-feed-bus";

const TICKER_QUERY_KEY = ["binance", "tickers"];
const POLL_INTERVAL = 15000;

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
    const unsubscribe = marketFeedBus.subscribeMiniTickers((wsMap) => {
      queryClient.setQueryData<TickerView[]>(TICKER_QUERY_KEY, (old) => {
        if (!old) return old;
        return old.map((t) => {
          const patch = wsMap.get(t.symbol);
          return patch ? { ...t, ...patch } : t;
        });
      });
      setTick((n) => n + 1);
    });
    return unsubscribe;
  }, [queryClient]);

  const tickers = useMemo(() => {
    void tick;
    const wsPrices = marketFeedBus.getSnapshot();
    if (!restData.length) {
      if (wsPrices.size === 0) return restData;
      const wsOnly: TickerView[] = [];
      for (const [symbol, patch] of wsPrices.entries()) {
        if (!patch.lastPrice || !Number.isFinite(patch.lastPrice)) continue;
        wsOnly.push({
          symbol,
          lastPrice: patch.lastPrice,
          priceChange: patch.priceChange ?? 0,
          priceChangePercent: patch.priceChangePercent ?? 0,
          highPrice: patch.highPrice ?? patch.lastPrice,
          lowPrice: patch.lowPrice ?? patch.lastPrice,
          volume: patch.volume ?? 0,
          quoteVolume: patch.quoteVolume ?? 0,
        });
      }
      return wsOnly.sort((a, b) => b.quoteVolume - a.quoteVolume);
    }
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
