"use client";

import * as React from "react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import type { TickerView } from "@mersadx/shared";

export function AlertsChecker() {
  const { tickers } = useBinanceTickers();
  const { alerts, checkAlerts } = useChartStore();
  const { add } = useToast();
  const [lastTriggered, setLastTriggered] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    const tickerMap: Record<string, TickerView> = {};
    for (const t of tickers) {
      tickerMap[t.symbol] = t;
    }
    checkAlerts(tickerMap);

    const ids = new Set(alerts.filter((a) => a.triggered).map((a) => a.id));
    const newTriggered = [...ids].filter((id) => !lastTriggered.has(id));
    if (newTriggered.length > 0) {
      setLastTriggered(ids);
      for (const id of newTriggered) {
        const a = alerts.find((x) => x.id === id);
        if (a) {
          add({
            title: "تنبيه تفعيل / Alert Triggered",
            description: `${a.symbol} ${a.condition} ${a.value}`,
            type: "success",
            duration: 0,
          });
        }
      }
    } else if (ids.size === 0) {
      setLastTriggered(new Set());
    }
  }, [tickers, alerts, checkAlerts, add, lastTriggered]);

  return null;
}
