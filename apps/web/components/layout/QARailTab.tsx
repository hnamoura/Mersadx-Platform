"use client";

import * as React from "react";
import { formatAssetPrice } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import type { ChartControllerActions } from "@/lib/store";

interface QARailTabProps {
  activeSymbol: string;
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

export const QARailTab: React.FC<QARailTabProps> = ({ activeSymbol, chartActionsRef }) => {
  const { tx } = useLocale();
  const [qaOutput, setQaOutput] = React.useState<string>("");

  const runInChartQA = (mode: "trend" | "sr" | "rsi" | "plan") => {
    const snap = chartActionsRef.current?.getSnapshot?.();
    const bars = snap?.bars ?? [];
    if (bars.length < 15) {
      setQaOutput(tx("يتم تحميل الشموع الكافية للقراءة...", "Waiting for enough bars to read..."));
      return;
    }
    const last = bars[bars.length - 1];
    const closes = bars.map((b) => b.close);
    const sma20 = closes.slice(-20).reduce((s, v) => s + v, 0) / Math.min(20, closes.length);
    const sma50 = closes.slice(-50).reduce((s, v) => s + v, 0) / Math.min(50, closes.length);
    const recent = bars.slice(-30);
    const sup = Math.min(...recent.map((b) => b.low));
    const res = Math.max(...recent.map((b) => b.high));
    let gains = 0;
    let losses = 0;
    for (let i = Math.max(1, bars.length - 14); i < bars.length; i++) {
      const d = bars[i].close - bars[i - 1].close;
      if (d > 0) gains += d;
      else losses -= d;
    }
    const rsi = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
    if (mode === "trend") {
      const st =
        last.close >= sma20 && sma20 >= sma50
          ? tx("صاعد", "Bullish")
          : last.close < sma20 && sma20 < sma50
            ? tx("هابط", "Bearish")
            : tx("عرضي", "Range");
      setQaOutput(
        tx(
          `الاتجاه (${activeSymbol}): ${st} | الإغلاق ${formatAssetPrice(last.close, activeSymbol)} | SMA20 ${formatAssetPrice(sma20, activeSymbol)} | SMA50 ${formatAssetPrice(sma50, activeSymbol)}`,
          `Trend (${activeSymbol}): ${st} | Close ${formatAssetPrice(last.close, activeSymbol)} | SMA20 ${formatAssetPrice(sma20, activeSymbol)} | SMA50 ${formatAssetPrice(sma50, activeSymbol)}`
        )
      );
    } else if (mode === "sr") {
      setQaOutput(
        tx(
          `الدعم (30 شمعة): ${formatAssetPrice(sup, activeSymbol)} | المقاومة: ${formatAssetPrice(res, activeSymbol)}`,
          `30-bar Support: ${formatAssetPrice(sup, activeSymbol)} | Resistance: ${formatAssetPrice(res, activeSymbol)}`
        )
      );
    } else if (mode === "rsi") {
      setQaOutput(
        `RSI(14) = ${rsi.toFixed(1)} (${rsi >= 70 ? tx("تشبع شرائي", "Overbought") : rsi <= 30 ? tx("تشبع بيعي", "Oversold") : tx("متوازن", "Neutral")})`
      );
    } else {
      const sl = sup;
      const tp = res + (res - last.close) * 0.5;
      const risk = Math.max(0.0001, Math.abs(last.close - sl));
      const rew = Math.abs(tp - last.close);
      setQaOutput(
        tx(
          `خطة دخول: سعر ${formatAssetPrice(last.close, activeSymbol)} | وقف مقترح ${formatAssetPrice(sl, activeSymbol)} | هدف ${formatAssetPrice(tp, activeSymbol)} (R:R ${(rew / risk).toFixed(2)}:1)`,
          `Entry Idea: ${formatAssetPrice(last.close, activeSymbol)} | Stop ${formatAssetPrice(sl, activeSymbol)} | Target ${formatAssetPrice(tp, activeSymbol)} (${(rew / risk).toFixed(2)}:1 R:R)`
        )
      );
    }
  };

  return (
    <div className="flex-1 overflow-y-auto space-y-2 text-xs">
      <div className="p-2 rounded border border-border bg-surface-2 space-y-1.5">
        <div className="font-semibold text-text">{tx("اسأل الشارت مجاناً", "Ask the Chart Q&A")}</div>
        <p className="text-xs text-muted">
          {tx("تحليل فوري مباشر من الشموع المعروضة على الشارت.", "Instant technical read directly from visible bars.")}
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => runInChartQA("trend")}
            className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
          >
            {tx("ما هو الاتجاه؟", "Trend Direction?")}
          </button>
          <button
            type="button"
            onClick={() => runInChartQA("sr")}
            className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
          >
            {tx("الدعوم والمقاومات", "Key S/R Levels")}
          </button>
          <button
            type="button"
            onClick={() => runInChartQA("rsi")}
            className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
          >
            {tx("قراءة الزخم RSI", "RSI Momentum")}
          </button>
          <button
            type="button"
            onClick={() => runInChartQA("plan")}
            className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
          >
            {tx("خطة الدخول والهدف", "Entry Plan (R:R)")}
          </button>
        </div>
      </div>
      {qaOutput && (
        <div className="p-2.5 rounded border border-accent/40 bg-accent/10 font-mono text-[13px] text-text leading-relaxed">
          {qaOutput}
        </div>
      )}
    </div>
  );
};
