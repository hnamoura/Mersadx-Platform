"use client";

import * as React from "react";
import { ArrowUpRight, ArrowDownRight, Bell, Eye, EyeOff, PencilRuler, Play } from "lucide-react";
import type { AITradeSetup } from "@/lib/ai/types";

interface TradeSetupCardProps {
  setup: AITradeSetup;
  showOnChart?: boolean;
  onToggleChart?: () => void;
  onPromoteSetup: (setup: AITradeSetup) => void;
  onSendPaperTrade: (setup: AITradeSetup) => void;
  onAlertPrice: (price: number, label: string, direction: "above" | "below") => void;
  tx: (ar: string, en: string) => string;
  locale: "ar" | "en";
}

export function TradeSetupCard({
  setup,
  showOnChart = false,
  onToggleChart,
  onPromoteSetup,
  onSendPaperTrade,
  onAlertPrice,
  tx,
  locale,
}: TradeSetupCardProps) {
  const isLong = setup.direction === "long";
  const fmt = (p: number) => (p >= 100 ? p.toFixed(2) : p.toFixed(4));

  return (
    <div className="rounded-xl border border-border/80 bg-surface-2/70 p-2.5 space-y-2 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-bold text-[10px] uppercase ${
              isLong ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
            }`}
          >
            {isLong ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {isLong ? tx("صفقة شراء", "LONG SETUP") : tx("صفقة بيع", "SHORT SETUP")}
          </span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            R:R 1:{setup.riskReward}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {onToggleChart && (
            <button
              type="button"
              onClick={onToggleChart}
              className={`text-[10px] flex items-center gap-1 px-1.5 py-0.5 rounded border transition-colors ${
                showOnChart
                  ? "border-accent/50 bg-accent/15 text-accent"
                  : "border-border/70 bg-surface text-muted hover:text-text"
              }`}
              title={tx("إظهار/إخفاء مربع الصفقة على الشارت", "Toggle trade box on chart")}
            >
              {showOnChart ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{tx("على الشارت", "On Chart")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onPromoteSetup(setup)}
            className="text-[10px] text-muted hover:text-accent flex items-center gap-1 px-1.5 py-0.5 rounded border border-border/70 bg-surface"
            title={tx("تحويل إلى أداة صفقة", "Promote to editable Position drawing")}
          >
            <PencilRuler className="w-3 h-3" />
            <span>{tx("رسم", "Draw")}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
        <div className="rounded bg-bg/60 border border-border/50 px-1.5 py-1">
          <div className="text-[9px] text-cyan-400">{tx("دخول", "Entry")}</div>
          <div className="text-text font-semibold">{fmt(setup.entry)}</div>
        </div>
        <div className="rounded bg-rose-500/10 border border-rose-500/25 px-1.5 py-1">
          <div className="text-[9px] text-rose-400">{tx("وقف", "SL")}</div>
          <div className="text-rose-300 font-semibold">{fmt(setup.stopLoss)}</div>
        </div>
        <div className="rounded bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-1">
          <div className="text-[9px] text-emerald-400">TP1</div>
          <div className="text-emerald-300 font-semibold">{fmt(setup.tp1)}</div>
        </div>
        <div className="rounded bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-1">
          <div className="text-[9px] text-emerald-400">TP2</div>
          <div className="text-emerald-300 font-semibold">{fmt(setup.tp2)}</div>
        </div>
      </div>

      <p className="text-[11px] text-muted leading-snug">
        {locale === "ar" ? setup.rationaleAr : setup.rationaleEn}
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSendPaperTrade(setup)}
          className="flex-1 flex items-center justify-center gap-1 rounded-md bg-accent hover:bg-accent/90 text-white px-2.5 py-1 text-[10px] font-semibold transition-colors"
        >
          <Play className="w-3 h-3" />
          <span>{tx("تنفيذ ورقي فوري", "Send to Paper Trade")}</span>
        </button>
        <button
          type="button"
          onClick={() =>
            onAlertPrice(setup.tp1, `${isLong ? "Long" : "Short"} TP1`, isLong ? "above" : "below")
          }
          className="flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[10px] text-muted hover:text-text transition-colors"
          title={tx("تنبيه عند TP1", "Alert on TP1")}
        >
          <Bell className="w-3 h-3" />
          <span>TP1</span>
        </button>
      </div>
    </div>
  );
}
