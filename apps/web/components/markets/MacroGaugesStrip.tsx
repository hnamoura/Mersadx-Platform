"use client";

import * as React from "react";
import Link from "next/link";
import {
  fetchCryptoDominance,
  fetchMarketMacro,
  type CryptoDominanceSnapshot,
  type MacroGaugesPayload,
} from "@/lib/market-data";
import {
  CHARTABLE_DOMINANCE_SYMBOLS,
  formatDominancePct,
} from "@/lib/crypto-dominance";
import { LocaleContext } from "@/lib/locale";
import { formatCompactUsd } from "@mersadx/shared";

interface MacroGaugesStripProps {
  compact?: boolean;
  className?: string;
  /** Optional externally provided dominance snapshot (e.g. from TanStack Query on /markets). */
  dominance?: CryptoDominanceSnapshot | null;
}

export const MacroGaugesStrip: React.FC<MacroGaugesStripProps> = ({
  compact = false,
  className = "",
  dominance: externalDominance,
}) => {
  const localeCtx = React.useContext(LocaleContext);
  const tx = React.useCallback(
    (ar: string, en: string) =>
      localeCtx
        ? localeCtx.tx(ar, en)
        : typeof document !== "undefined" && document.documentElement.dir === "rtl"
          ? ar
          : en,
    [localeCtx]
  );
  const [data, setData] = React.useState<MacroGaugesPayload | null>(null);
  const [fetchedDom, setFetchedDom] = React.useState<CryptoDominanceSnapshot | null>(null);

  React.useEffect(() => {
    let active = true;
    const loadMacro = () => {
      void fetchMarketMacro().then((res) => {
        if (active && res) setData(res);
      });
    };
    loadMacro();
    const id = setInterval(loadMacro, 60_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  React.useEffect(() => {
    if (externalDominance !== undefined) return;
    let active = true;
    const loadDom = () => {
      void fetchCryptoDominance().then((res) => {
        if (active && res) setFetchedDom(res);
      });
    };
    loadDom();
    const id = setInterval(loadDom, 90_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [externalDominance]);

  const dom = externalDominance !== undefined ? externalDominance : fetchedDom;
  const dxy = data?.gauges?.DXY ?? null;
  const fallbackBtcD = data?.gauges?.["BTC.D"] ?? null;
  const fallbackTotal = data?.gauges?.TOTAL ?? null;

  if (!dxy && !dom && !fallbackBtcD && !fallbackTotal) return null;

  const chipCls = compact
    ? "inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-2/80 border border-border/50 text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0"
    : "inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-2 border border-border text-xs font-mono tabular-nums whitespace-nowrap shrink-0";

  const interactiveCls = `${chipCls} hover:border-accent/60 hover:text-text transition-colors`;

  const renderDomChip = (
    ticker: "BTC.D" | "ETH.D" | "SOL.D" | "USDT.D" | "OTHERS.D",
    labelAr: string,
    labelEn: string,
    fallbackVal?: number | null
  ) => {
    const metric = dom?.dominance?.[ticker];
    const value = metric?.value ?? fallbackVal ?? null;
    if (value == null || !Number.isFinite(value)) return null;
    const relDelta = metric?.change24hRelPct ?? null;
    const ppDelta = metric?.change24hPp ?? null;
    const deltaSuffix =
      relDelta != null && Math.abs(relDelta) >= 0.01
        ? ` (${relDelta >= 0 ? "+" : ""}${relDelta.toFixed(2)}% rel${ppDelta != null ? ` · ${ppDelta >= 0 ? "+" : ""}${ppDelta.toFixed(2)} pp` : ""})`
        : "";
    const titleText = tx(
      `${labelAr} — أعلى 125 عملة أصلية بدون المغلفة${deltaSuffix}`,
      `${labelEn} — TV Top-125 Native (Ex-Wrapped)${deltaSuffix}`
    );
    const content = (
      <>
        <span className="text-muted">{ticker}</span>
        <strong dir="ltr" className="text-text">
          {formatDominancePct(value, 1)}
        </strong>
        {!compact && relDelta != null && Math.abs(relDelta) >= 0.01 && (
          <span
            dir="ltr"
            className={relDelta >= 0 ? "text-up" : "text-down"}
          >
            {relDelta >= 0 ? "+" : ""}
            {relDelta.toFixed(2)}%
          </span>
        )}
      </>
    );

    if (CHARTABLE_DOMINANCE_SYMBOLS.has(ticker)) {
      return (
        <Link
          key={ticker}
          href={`/chart?symbol=${encodeURIComponent(ticker)}`}
          className={interactiveCls}
          title={titleText}
        >
          {content}
        </Link>
      );
    }

    return (
      <span
        key={ticker}
        className={chipCls}
        title={titleText}
      >
        {content}
      </span>
    );
  };

  const totalUsd = dom?.totalUsd ?? fallbackTotal?.value ?? null;
  const totalChg = dom?.totalChange24hPct ?? fallbackTotal?.changePct ?? null;
  const total3Usd = dom?.total3Usd ?? null;
  const total3Chg = dom?.total3Change24hPct ?? null;

  return (
    <div
      data-testid="macro-gauges-strip"
      className={`flex items-center gap-1.5 min-w-0 ${
        compact ? "flex-nowrap overflow-x-auto no-scrollbar" : "flex-wrap"
      } ${className}`}
    >
      {dxy && (
        <span className={chipCls} title={tx("مؤشر الدولار الأمريكي (DXY)", "US Dollar Index (DXY)")}>
          <span className="text-muted">DXY</span>
          <strong dir="ltr" className="text-text">
            {dxy.value.toFixed(2)}
          </strong>
          {dxy.changePct != null && (
            <span
              dir="ltr"
              className={dxy.changePct >= 0 ? "text-up" : "text-down"}
            >
              {dxy.changePct >= 0 ? "+" : ""}
              {dxy.changePct.toFixed(2)}%
            </span>
          )}
        </span>
      )}
      {renderDomChip("BTC.D", "هيمنة البيتكوين", "Bitcoin Dominance", fallbackBtcD?.value ?? null)}
      {renderDomChip("ETH.D", "هيمنة الإيثريوم", "Ethereum Dominance")}
      {renderDomChip("SOL.D", "هيمنة سولانا", "Solana Dominance")}
      {renderDomChip("USDT.D", "هيمنة التيثر USDT", "Tether Dominance")}
      {renderDomChip("OTHERS.D", "هيمنة العملات الأخرى (خارج أعلى 10)", "Others Dominance (Ex. Top 10)")}
      {totalUsd != null && totalUsd > 0 && (
        <Link
          href="/chart?symbol=TOTAL"
          className={interactiveCls}
          title={tx(
            "إجمالي القيمة السوقية للكريبتو — أعلى 125 عملة أصلية بدون المغلفة (TOTAL)",
            "Total Crypto Market Cap — TV Top-125 Native Ex-Wrapped (TOTAL)"
          )}
        >
          <span className="text-muted">TOTAL</span>
          <strong dir="ltr" className="text-text">
            {formatCompactUsd(totalUsd)}
          </strong>
          {totalChg != null && (
            <span
              dir="ltr"
              className={totalChg >= 0 ? "text-up" : "text-down"}
            >
              {totalChg >= 0 ? "+" : ""}
              {totalChg.toFixed(2)}%
            </span>
          )}
        </Link>
      )}
      {total3Usd != null && total3Usd > 0 && (
        <Link
          href="/chart?symbol=TOTAL3"
          className={interactiveCls}
          title={tx(
            "القيمة السوقية باستثناء BTC وETH — أعلى 125 عملة أصلية بدون المغلفة (TOTAL3)",
            "Total Market Cap Excl. BTC & ETH — TV Top-125 Native Ex-Wrapped (TOTAL3)"
          )}
        >
          <span className="text-muted">TOTAL3</span>
          <strong dir="ltr" className="text-text">
            {formatCompactUsd(total3Usd)}
          </strong>
          {!compact && total3Chg != null && (
            <span
              dir="ltr"
              className={total3Chg >= 0 ? "text-up" : "text-down"}
            >
              {total3Chg >= 0 ? "+" : ""}
              {total3Chg.toFixed(2)}%
            </span>
          )}
        </Link>
      )}
    </div>
  );
};
