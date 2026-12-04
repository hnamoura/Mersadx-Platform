"use client";

import * as React from "react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import type { TickerView } from "@mersadx/shared";

export function AlertsChecker() {
  const { tickers } = useBinanceTickers();
  const { alerts, checkAlerts } = useChartStore();
  const { tx } = useLocale();
  const { add } = useToast();
  const notifiedIdsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    if (tickers.length === 0 || alerts.length === 0) return;
    const tickerMap: Record<string, TickerView> = {};
    for (const t of tickers) {
      tickerMap[t.symbol] = t;
    }
    checkAlerts(tickerMap);
  }, [tickers, alerts.length, checkAlerts]);

  React.useEffect(() => {
    for (const a of alerts) {
      if (a.triggered && !notifiedIdsRef.current.has(a.id)) {
        notifiedIdsRef.current.add(a.id);
        add({
          title: tx("تم تفعيل التنبيه", "Alert Triggered"),
          description: `${a.symbol} ${a.condition} ${a.value}`,
          type: "success",
          duration: 0,
        });
      }
    }
  }, [alerts, add, tx]);

  return null;
}
