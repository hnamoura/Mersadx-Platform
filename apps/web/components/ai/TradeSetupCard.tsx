"use client";

import * as React from "react";
import { ArrowUpRight, ArrowDownRight, Bell, Eye, EyeOff, PencilRuler, Play } from "lucide-react";
import type { AITradeSetup } from "@/lib/ai/types";
import { formatAIPrice } from "@/lib/ai/format";

interface TradeSetupCardProps {
  symbol?: string;
  setup: AITradeSetup;
  showOnChart?: boolean;
  onToggleChart?: () => void;
  onPromoteSetup: (setup: AITradeSetup) => void;
  onSendPaperTrade: (setup: AITradeSetup) => void;
  onAlertPrice: (price: number, label: string, direction: "above" | "below") => void;
  onAlertBundle?: (setup: AITradeSetup) => void;
  tx: (ar: string, en: string) => string;
  locale: "ar" | "en";
}

export function TradeSetupCard({
  symbol,
  setup,
  showOnChart = false,
  onToggleChart,
  onPromoteSetup,
  onSendPaperTrade,
  onAlertPrice,
  onAlertBundle,
  tx,
  locale,
}: TradeSetupCardProps) {
  const isLong = setup.direction === "long";
  const fmt = (p: number) => formatAIPrice(p, symbol);

  return (
    <div className="rounded-xl border border-border/80 bg-surface-2/70 p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-bold text-xs ${
              isLong ? "bg-emerald-500/15 text-up" : "bg-rose-500/15 text-down"
            }`}
          >
            {isLong ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
            {isLong ? tx("صفقة شراء", "LONG SETUP") : tx("صفقة بيع", "SHORT SETUP")}
          </span>
          <span className="font-mono text-xs px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30">
            R:R 1:{setup.riskReward}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {onToggleChart && (
            <button
              type="button"
              onClick={onToggleChart}
              className={`min-h-7 text-xs flex items-center gap-1 px-2 py-1 rounded border transition-colors ${
                showOnChart
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : "border-border/70 bg-surface text-muted hover:text-text"
              }`}
              title={tx("إظهار/إخفاء مربع الصفقة على الشارت", "Toggle trade box on chart")}
            >
              {showOnChart ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{tx("على الشارت", "On Chart")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onPromoteSetup(setup)}
            className="min-h-7 text-xs text-muted hover:text-accent flex items-center gap-1 px-2 py-1 rounded border border-border/70 bg-surface"
            title={tx("تحويل إلى أداة صفقة", "Promote to editable Position drawing")}
          >
            <PencilRuler className="w-3.5 h-3.5" />
            <span>{tx("رسم", "Draw")}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 font-mono text-xs">
        <div className="rounded-lg bg-bg/60 border border-border/50 px-2.5 py-1.5">
          <div className="text-xs text-cyan-700 dark:text-cyan-300 font-sans font-medium">{tx("الدخول", "Entry")}</div>
          <div dir="ltr" className="text-text font-semibold mt-0.5">{fmt(setup.entry)}</div>
        </div>
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-2.5 py-1.5">
          <div className="text-xs text-down font-sans font-medium">{tx("وقف الخسارة", "SL")}</div>
          <div dir="ltr" className="text-down font-semibold mt-0.5">{fmt(setup.stopLoss)}</div>
        </div>
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5">
          <div className="text-xs text-up font-sans font-medium">TP1</div>
          <div dir="ltr" className="text-up font-semibold mt-0.5">{fmt(setup.tp1)}</div>
        </div>
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5">
          <div className="text-xs text-up font-sans font-medium">TP2</div>
          <div dir="ltr" className="text-up font-semibold mt-0.5">{fmt(setup.tp2)}</div>
        </div>
      </div>

      <p className="text-[13px] text-text/85 leading-relaxed">
        {locale === "ar" ? setup.rationaleAr : setup.rationaleEn}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSendPaperTrade(setup)}
          className="flex-1 min-h-8 flex items-center justify-center gap-1.5 rounded-md bg-accent hover:bg-accent/90 text-white px-2.5 py-1 text-xs font-semibold transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{tx("تنفيذ ورقي فوري", "Send to Paper Trade")}</span>
        </button>
        <button
          type="button"
          onClick={() =>
            onAlertPrice(setup.tp1, `${isLong ? "Long" : "Short"} TP1`, isLong ? "above" : "below")
          }
          className="min-h-8 flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
          title={tx("تنبيه عند TP1", "Alert on TP1")}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>TP1</span>
        </button>
        {onAlertBundle && (
          <button
            type="button"
            onClick={() => onAlertBundle(setup)}
            className="min-h-8 flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent/20 transition-colors"
            title={tx("حزمة تنبيهات (الدخول + الوقف + الهدف 1)", "1-Click Alert Bundle (Entry + SL + TP1)")}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{tx("حزمة تنبيهات", "Alert Bundle")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
