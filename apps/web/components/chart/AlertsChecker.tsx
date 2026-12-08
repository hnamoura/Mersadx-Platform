"use client";

import * as React from "react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore, type AlertCondition } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { fetchMarketQuotes } from "@/lib/market-data";
import { getSupabaseClient } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { detectAssetClass, isDelayedSymbol, type TickerView } from "@mersadx/shared";

const CONDITION_TEXT: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر أعلى من", en: "Price above" },
  priceBelow: { ar: "السعر أقل من", en: "Price below" },
  cross: { ar: "اختراق السعر", en: "Crossing" },
  changeAbove: { ar: "التغيير أعلى من", en: "Change above" },
  changeBelow: { ar: "التغيير أقل من", en: "Change below" },
  drawingTouch: { ar: "ملامسة خط الرسم", en: "Drawing line touch" },
  indicatorCross: { ar: "تقاطع المؤشر", en: "Indicator cross" },
  scriptAlert: { ar: "تنبيه السكربت", en: "Script alert" },
};

function playAlertChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore autoplay restriction
  }
}

export function AlertsChecker() {
  const { tickers } = useBinanceTickers();
  const { alerts, customScripts, drawings, chartActionsRef, checkAlerts, recordAlertTrigger } = useChartStore();
  const { locale, tx } = useLocale();
  const { add } = useToast();
  const notifiedIdsRef = React.useRef<Set<string>>(new Set());
  const [delayedMap, setDelayedMap] = React.useState<Record<string, TickerView>>({});

  React.useEffect(() => {
    const delayedClasses = Array.from(
      new Set(
        alerts
          .filter((a) => a.active && isDelayedSymbol(a.symbol))
          .map((a) => detectAssetClass(a.symbol))
          .filter((c): c is Exclude<ReturnType<typeof detectAssetClass>, "crypto"> => c !== "crypto")
      )
    );
    if (delayedClasses.length === 0) return;
    let active = true;
    const load = async () => {
      const next: Record<string, TickerView> = {};
      for (const cls of delayedClasses) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            next[q.symbol] = {
              symbol: q.symbol,
              lastPrice: q.price,
              priceChange: q.change,
              priceChangePercent: q.changePercent,
              highPrice: q.high,
              lowPrice: q.low,
              volume: q.volume,
              quoteVolume: q.volume,
            };
          }
        } catch {
          // ignore offline API
        }
      }
      if (active) setDelayedMap(next);
    };
    void load();
    const id = setInterval(() => void load(), 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [alerts]);

  React.useEffect(() => {
    if (alerts.length === 0) return;
    if (tickers.length === 0 && Object.keys(delayedMap).length === 0) return;
    const tickerMap: Record<string, TickerView> = { ...delayedMap };
    for (const t of tickers) {
      tickerMap[t.symbol] = t;
    }
    const snap = chartActionsRef.current?.getSnapshot?.();
    const indicatorsBySymbol = snap ? { [snap.symbol]: snap.indicators } : {};
    const scriptAlertsBySymbol: Record<string, Set<string>> = {};
    if (snap?.symbol) {
      for (const s of customScripts) {
        if ((s.result.alerts?.length ?? 0) > 0) {
          if (!scriptAlertsBySymbol[snap.symbol]) scriptAlertsBySymbol[snap.symbol] = new Set();
          scriptAlertsBySymbol[snap.symbol].add(s.id);
        }
      }
    }
    checkAlerts(tickerMap, { indicatorsBySymbol, scriptAlertsBySymbol });
  }, [tickers, delayedMap, alerts.length, customScripts, drawings, chartActionsRef, checkAlerts]);

  React.useEffect(() => {
    const tickerPriceMap = new Map<string, number>();
    for (const t of tickers) tickerPriceMap.set(t.symbol, t.lastPrice);
    for (const [sym, q] of Object.entries(delayedMap)) {
      if (!tickerPriceMap.has(sym)) tickerPriceMap.set(sym, q.lastPrice);
    }

    for (const a of alerts) {
      if (a.triggered && !notifiedIdsRef.current.has(a.id)) {
        notifiedIdsRef.current.add(a.id);
        const body = `${a.symbol} · ${CONDITION_TEXT[a.condition][locale]} ${a.value}`;
        const triggerPrice = tickerPriceMap.get(a.symbol) ?? a.value;
        add({
          title: tx("تم تفعيل التنبيه", "Alert Triggered"),
          description: body,
          type: "success",
          duration: 8000,
        });
        playAlertChime();
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try {
            new Notification("MersadX Alert", { body });
          } catch {
            // ignore notification errors
          }
        }
        if (a.webhookUrl) {
          void (async () => {
            let status: number | null = null;
            try {
              const sb = getSupabaseClient();
              const session = sb ? (await sb.auth.getSession()).data.session : null;
              if (session?.access_token) {
                const res = await fetch(`${getApiBaseUrl()}/api/v1/alerts/dispatch-webhook`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                  },
                  body: JSON.stringify({
                    webhook_url: a.webhookUrl,
                    symbol: a.symbol,
                    price: triggerPrice,
                    message: body,
                    alert_id: a.id,
                  }),
                });
                const json = await res.json().catch(() => null);
                status = typeof json?.status === "number" ? json.status : res.status;
              }
            } catch {
              status = 0;
            }
            recordAlertTrigger({
              alertId: a.id,
              symbol: a.symbol,
              triggerPrice,
              message: body,
              webhookStatus: status,
            });
          })();
        } else {
          recordAlertTrigger({
            alertId: a.id,
            symbol: a.symbol,
            triggerPrice,
            message: body,
            webhookStatus: null,
          });
        }
      } else if (!a.triggered && notifiedIdsRef.current.has(a.id)) {
        notifiedIdsRef.current.delete(a.id);
      }
    }
  }, [alerts, tickers, delayedMap, recordAlertTrigger, add, tx, locale]);

  return null;
}
