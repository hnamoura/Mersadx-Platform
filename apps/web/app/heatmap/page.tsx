"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search, Layers, BarChart2, ShieldOff, RotateCw } from "lucide-react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchMarketQuotes, fetchMarketHeatmap } from "@/lib/market-data";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { AssetIcon } from "@/components/ui/AssetIcon";
import {
  ASSET_CLASSES,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  getAssetDisplayName,
  getCryptoSector,
  squarifyTreemap,
  type AssetClass,
  type NonCryptoAssetClass,
} from "@mersadx/shared";

type HeatmapItem = {
  symbol: string;
  shortName: string;
  fullName: string;
  price: number;
  changePct: number;
  volumeUsd: number;
  area: number;
  sector: string;
  delayed?: boolean;
};

type SizeMetric = "marketCap" | "volume" | "volatility";
type HeatmapTf = "1h" | "4h" | "24h" | "7d";

const STABLE_BASES = new Set([
  "USDC",
  "FDUSD",
  "TUSD",
  "BUSD",
  "DAI",
  "USDE",
  "USD1",
  "RLUSD",
  "RWUSD",
  "USDP",
  "USDG",
  "BFUSD",
  "U",
  "EUR",
  "EURI",
  "AEUR",
]);

const SECTOR_L1 = new Set([
  "BTC", "ETH", "SOL", "BNB", "ADA", "AVAX", "DOT", "ATOM", "NEAR",
  "SUI", "TON", "APT", "SEI", "TRX", "XRP", "LTC", "BCH", "XLM", "ALGO", "ICP", "HBAR",
]);
const SECTOR_DEFI = new Set([
  "UNI", "AAVE", "LINK", "MKR", "LDO", "ARB", "OP", "POL", "MATIC",
  "INJ", "RUNE", "SNX", "PENDLE", "JUP", "ENA", "CRV", "COMP", "DYDX", "STX", "STRK",
]);
const SECTOR_AI = new Set([
  "FET", "RENDER", "RNDR", "TAO", "WLD", "AR", "FIL", "GRT", "THETA", "AKT", "PYTH", "ONDO",
]);
const SECTOR_MEME = new Set([
  "DOGE", "SHIB", "PEPE", "WIF", "BONK", "FLOKI", "BOME", "MEME", "ORDI", "SATS", "TRUMP",
]);

const STOCK_TECH = new Set(["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "NFLX", "AMD", "AVGO", "INTC", "ORCL", "CRM", "TSM"]);
const STOCK_FINANCE = new Set(["JPM", "V", "MA", "BAC", "GS", "BRK-B", "WFC", "C", "PYPL", "SQ"]);
const STOCK_HEALTH = new Set(["LLY", "UNH", "JNJ", "PFE", "ABBV", "MRK", "TMO", "AMGN"]);
const STOCK_ENERGY = new Set(["XOM", "CVX", "COP", "SLB", "OXY", "EOG"]);

const SECTOR_LABELS: Record<string, { ar: string; en: string }> = {
  "Layer 1": { ar: "الطبقة الأولى L1", en: "Layer 1" },
  "DeFi & L2": { ar: "التمويل اللامركزي وL2", en: "DeFi & L2" },
  "AI & Infra": { ar: "الذكاء الاصطناعي والبنية", en: "AI & Infra" },
  "Meme & Alt": { ar: "عملات الميم والبديلة", en: "Meme & Alt" },
  "Other Cap": { ar: "أصول أخرى", en: "Other Cap" },
  "Tech & Semis": { ar: "التقنية والرقائق", en: "Tech & Semis" },
  Financials: { ar: "القطاع المالي", en: "Financials" },
  Healthcare: { ar: "الرعاية الصحية", en: "Healthcare" },
  Energy: { ar: "الطاقة", en: "Energy" },
  "Consumer & Ind": { ar: "الاستهلاك والصناعة", en: "Consumer & Ind" },
  "USD Majors": { ar: "الأزواج الرئيسية", en: "USD Majors" },
  "Cross Pairs": { ar: "الأزواج التقاطعية", en: "Cross Pairs" },
  Metals: { ar: "المعادن", en: "Metals" },
  "Global Indices": { ar: "المؤشرات العالمية", en: "Global Indices" },
  Advancers: { ar: "الرابحون", en: "Advancers" },
  Decliners: { ar: "الخاسرون", en: "Decliners" },
};

function classifySector(
  symbol: string,
  assetClass: AssetClass,
  changePct: number,
  locale: "en" | "ar" = "en"
): string {
  const base = symbol.replace(/USDT$/i, "").toUpperCase();
  let key = "Other Cap";
  if (assetClass === "crypto") {
    const sharedSec = getCryptoSector(symbol);
    if (sharedSec === "l1") key = "Layer 1";
    else if (sharedSec === "defi" || sharedSec === "infra") key = "DeFi & L2";
    else if (sharedSec === "ai") key = "AI & Infra";
    else if (sharedSec === "meme") key = "Meme & Alt";
    else if (SECTOR_L1.has(base)) key = "Layer 1";
    else if (SECTOR_DEFI.has(base)) key = "DeFi & L2";
    else if (SECTOR_AI.has(base)) key = "AI & Infra";
    else if (SECTOR_MEME.has(base)) key = "Meme & Alt";
    else key = "Other Cap";
  } else if (assetClass === "us") {
    key = STOCK_TECH.has(base)
      ? "Tech & Semis"
      : STOCK_FINANCE.has(base)
        ? "Financials"
        : STOCK_HEALTH.has(base)
          ? "Healthcare"
          : STOCK_ENERGY.has(base)
            ? "Energy"
            : "Consumer & Ind";
  } else if (assetClass === "forex") {
    key = base.includes("USD") ? "USD Majors" : "Cross Pairs";
  } else if (assetClass === "metals") {
    key = "Metals";
  } else if (assetClass === "indices") {
    key = "Global Indices";
  } else {
    key = changePct >= 0 ? "Advancers" : "Decliners";
  }
  const entry = SECTOR_LABELS[key];
  return entry ? (locale === "ar" ? entry.ar : entry.en) : key;
}

function getHeatColor(pct: number, isDark: boolean): { bg: string; text: string; border: string } {
  const clamped = Math.max(-8, Math.min(8, pct));
  const abs = Math.abs(clamped);
  const ratio = Math.sqrt(abs / 8);

  if (abs < 0.12) {
    return isDark
      ? { bg: "#1c222e", text: "#9ca3af", border: "#2a3142" }
      : { bg: "#e2e8f0", text: "#475569", border: "#cbd5e1" };
  }

  if (clamped > 0) {
    if (isDark) {
      const r = Math.round(14 + (22 - 14) * (1 - ratio));
      const g = Math.round(70 + (175 - 70) * ratio);
      const b = Math.round(45 + (95 - 45) * ratio * 0.45);
      return {
        bg: `rgb(${r}, ${g}, ${b})`,
        text: "#ffffff",
        border: "rgba(34, 197, 94, 0.3)",
      };
    }
    const r = Math.round(220 - 190 * ratio);
    const g = Math.round(245 - 85 * ratio);
    const b = Math.round(225 - 150 * ratio);
    return {
      bg: `rgb(${r}, ${g}, ${b})`,
      text: ratio > 0.42 ? "#ffffff" : "#064e3b",
      border: "rgba(22, 163, 74, 0.35)",
    };
  }

  if (isDark) {
    const r = Math.round(80 + (222 - 80) * ratio);
    const g = Math.round(22 + (46 - 22) * (1 - ratio));
    const b = Math.round(28 + (58 - 28) * (1 - ratio));
    return {
      bg: `rgb(${r}, ${g}, ${b})`,
      text: "#ffffff",
      border: "rgba(239, 68, 68, 0.3)",
    };
  }
  const r = Math.round(252 - 52 * ratio);
  const g = Math.round(220 - 178 * ratio);
  const b = Math.round(220 - 172 * ratio);
  return {
    bg: `rgb(${r}, ${g}, ${b})`,
    text: ratio > 0.42 ? "#ffffff" : "#7f1d1d",
    border: "rgba(220, 38, 38, 0.35)",
  };
}

export default function HeatmapPage() {
  const router = useRouter();
  const { setSymbol, theme } = useChartStore();
  const { locale, dir, tx } = useLocale();
  const { tickers, isLoading } = useBinanceTickers();

  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [heatmapTf, setHeatmapTf] = React.useState<HeatmapTf>("24h");
  const [displayMode, setDisplayMode] = React.useState<"treemap" | "bubble">("treemap");
  const [focusedSector, setFocusedSector] = React.useState<string | null>(null);
  const [mobilePicked, setMobilePicked] = React.useState<HeatmapItem | null>(null);
  const [topN, setTopN] = React.useState<30 | 50 | 100 | 200>(50);
  const [sizeMetric, setSizeMetric] = React.useState<SizeMetric>("marketCap");
  const [groupBySector, setGroupBySector] = React.useState<boolean>(true);
  const [includeStables, setIncludeStables] = React.useState<boolean>(false);
  const [search, setSearch] = React.useState("");
  const [hovered, setHovered] = React.useState<{
    item: HeatmapItem;
    x: number;
    y: number;
  } | null>(null);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ w: 1200, h: 680 });

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const w = Math.floor(e.contentRect.width);
        const h = Math.floor(e.contentRect.height);
        if (w > 0 && h > 0) setSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCrypto = activeClass === "crypto";
  const quotesQuery = useQuery({
    queryKey: ["heatmap-quotes", activeClass],
    queryFn: () => fetchMarketQuotes(activeClass as NonCryptoAssetClass),
    enabled: !isCrypto,
    refetchInterval: 60000,
    retry: 1,
  });

  const backendHeatmapQuery = useQuery({
    queryKey: ["heatmap-backend", heatmapTf, topN],
    queryFn: () => fetchMarketHeatmap(heatmapTf, Math.min(100, Math.max(30, topN))),
    enabled: isCrypto && (heatmapTf !== "24h" || sizeMetric === "marketCap"),
    staleTime: 120_000,
    retry: 1,
  });

  const items: HeatmapItem[] = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    let list: HeatmapItem[];

    if (isCrypto && backendHeatmapQuery.data && backendHeatmapQuery.data.length > 0 && (heatmapTf !== "24h" || sizeMetric === "marketCap")) {
      list = backendHeatmapQuery.data.map((m) => {
        const shortName = m.symbol.replace(/USDT$/i, "");
        const baseWeight =
          sizeMetric === "marketCap"
            ? Math.sqrt(Math.max(m.marketCap, 1e6))
            : sizeMetric === "volume"
              ? Math.sqrt(Math.max(m.volume24h, 1))
              : Math.max(0.25, Math.abs(m.changePct)) * Math.pow(Math.max(m.volume24h, 1), 0.15);
        return {
          symbol: m.symbol,
          shortName,
          fullName: m.name || getAssetDisplayName(m.symbol, locale),
          price: m.price,
          changePct: m.changePct,
          volumeUsd: m.volume24h,
          area: Math.max(1, baseWeight),
          sector: m.sector,
        };
      });
    } else if (isCrypto) {
      list = tickers
        .filter((t) => {
          const base = t.symbol.replace(/USDT$/i, "").toUpperCase();
          if (!includeStables && STABLE_BASES.has(base)) return false;
          return true;
        })
        .map((t) => {
          const shortName = t.symbol.replace(/USDT$/i, "");
          const baseVol = Math.max(t.quoteVolume, 1);
          const volWeight =
            sizeMetric === "volume"
              ? Math.sqrt(baseVol)
              : sizeMetric === "marketCap"
                ? Math.sqrt(baseVol)
                : Math.max(0.25, Math.abs(t.priceChangePercent)) * Math.pow(baseVol, 0.15);
          return {
            symbol: t.symbol,
            shortName,
            fullName: getAssetDisplayName(t.symbol, locale),
            price: t.lastPrice,
            changePct: t.priceChangePercent,
            volumeUsd: t.quoteVolume,
            area: Math.max(1, volWeight),
            sector: classifySector(t.symbol, "crypto", t.priceChangePercent, locale),
          };
        });
    } else {
      list = (quotesQuery.data ?? []).map((mq) => {
        const baseVol = Math.max(mq.volume * Math.max(mq.price, 1), 1e5);
        const w =
          sizeMetric === "volatility"
            ? Math.max(0.25, Math.abs(mq.changePercent)) * 100
            : Math.sqrt(baseVol);
        return {
          symbol: mq.symbol,
          shortName: mq.symbol.replace(/=X$|\^|\.CA$/i, ""),
          fullName: locale === "ar" ? mq.nameAr : mq.nameEn,
          price: mq.price,
          changePct: mq.changePercent,
          volumeUsd: mq.volume * mq.price,
          area: Math.max(1, w),
          sector: classifySector(mq.symbol, activeClass, mq.changePercent, locale),
          delayed: true,
        };
      });
    }

    if (focusedSector) {
      list = list.filter((it) => it.sector === focusedSector);
    }

    if (q) {
      list = list.filter(
        (it) =>
          it.symbol.toLowerCase().includes(q) ||
          it.shortName.toLowerCase().includes(q) ||
          it.fullName.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => b.area - a.area);
    return list.slice(0, topN);
  }, [tickers, quotesQuery.data, backendHeatmapQuery.data, heatmapTf, focusedSector, isCrypto, activeClass, topN, sizeMetric, includeStables, search, locale]);

  const stats = React.useMemo(() => {
    let up = 0;
    let down = 0;
    let flat = 0;
    for (const it of items) {
      if (it.changePct > 0.12) up += 1;
      else if (it.changePct < -0.12) down += 1;
      else flat += 1;
    }
    return { up, down, flat };
  }, [items]);

  const layout = React.useMemo(() => {
    if (items.length === 0) {
      return { kind: "flat" as const, tiles: [] as ReturnType<typeof squarifyTreemap<HeatmapItem>> };
    }
    if (!groupBySector) {
      return {
        kind: "flat" as const,
        tiles: squarifyTreemap(items, 0, 0, size.w, size.h),
      };
    }

    const sectorMap = new Map<string, HeatmapItem[]>();
    for (const it of items) {
      const arr = sectorMap.get(it.sector) ?? [];
      arr.push(it);
      sectorMap.set(it.sector, arr);
    }

    const sectorGroups = Array.from(sectorMap.entries()).map(([name, tiles]) => {
      const areaSum = tiles.reduce((acc, t) => acc + t.area, 0);
      const avgPct = areaSum > 0 ? tiles.reduce((acc, t) => acc + t.changePct * t.area, 0) / areaSum : 0;
      return { name, tiles, area: areaSum, avgPct };
    });

    const sectorNodes = squarifyTreemap(sectorGroups, 0, 0, size.w, size.h);
    const sectors = sectorNodes.map((sn) => {
      const pad = 2;
      const headerH = sn.h >= 46 && sn.w >= 72 ? 20 : 0;
      const innerW = Math.max(1, sn.w - pad * 2);
      const innerH = Math.max(1, sn.h - headerH - pad * 2);
      const childTiles = squarifyTreemap(sn.item.tiles, 0, 0, innerW, innerH);
      return {
        name: sn.item.name,
        avgPct: sn.item.avgPct,
        x: sn.x,
        y: sn.y,
        width: sn.w,
        height: sn.h,
        headerH,
        pad,
        children: childTiles,
      };
    });

    return { kind: "grouped" as const, sectors };
  }, [items, groupBySector, size.w, size.h]);

  const isDark = theme === "dark";

  const minStageHeight =
    topN >= 200 ? "min-h-[960px]" : topN >= 100 ? "min-h-[760px]" : "min-h-[580px]";

  const renderTile = (
    item: HeatmapItem,
    x: number,
    y: number,
    w: number,
    h: number,
    keyPrefix: string
  ) => {
    const color = getHeatColor(item.changePct, isDark);
    const showDetailed = w >= 92 && h >= 62;
    const showMedium = !showDetailed && w >= 56 && h >= 38;
    const showCompact = !showDetailed && !showMedium && w >= 48 && h >= 22;

    return (
      <button
        key={`${keyPrefix}-${item.symbol}`}
        type="button"
        onClick={() => {
          if (typeof window !== "undefined" && window.innerWidth < 768) {
            setMobilePicked(item);
            return;
          }
          setSymbol(item.symbol);
          router.push(`/chart?symbol=${encodeURIComponent(item.symbol)}`);
        }}
        onMouseEnter={(e) => {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect) {
            setHovered({
              item,
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
          }
        }}
        onMouseMove={(e) => {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect) {
            setHovered({
              item,
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
          }
        }}
        onMouseLeave={() => setHovered(null)}
        style={{
          left: x + 1,
          top: y + 1,
          width: Math.max(2, w - 2),
          height: Math.max(2, h - 2),
          backgroundColor: color.bg,
          color: color.text,
          borderColor: color.border,
        }}
        className="absolute border rounded-[4px] overflow-hidden flex flex-col items-center justify-center text-center transition-transform duration-150 hover:z-20 hover:brightness-110 hover:ring-1 hover:ring-white/60 cursor-pointer p-1"
      >
        {showDetailed && (
          <div className="flex flex-col items-center justify-center max-w-full leading-tight gap-0.5">
            {h >= 82 && w >= 110 && <AssetIcon symbol={item.symbol} size={20} />}
            <span
              className="font-bold tracking-tight truncate max-w-full"
              style={{ fontSize: Math.min(20, Math.max(11, Math.floor(Math.min(w / 5, h / 3.8)))) }}
            >
              {item.shortName}
            </span>
            <span
              dir="ltr"
              className="font-mono font-semibold opacity-95 mt-0.5"
              style={{ fontSize: Math.min(13, Math.max(10, Math.floor(Math.min(w / 7.5, h / 5.5)))) }}
            >
              {formatSignedPercent(item.changePct)}
            </span>
            <span className="font-mono text-xs opacity-80 truncate max-w-full mt-0.5" dir="ltr">
              {isCrypto || activeClass === "us" || activeClass === "metals" ? "$" : ""}
              {formatAssetPrice(item.price, item.symbol)}
            </span>
          </div>
        )}
        {showMedium && (
          <div className="flex flex-col items-center justify-center max-w-full leading-none">
            <span className="text-xs font-bold truncate max-w-full">{item.shortName}</span>
            <span dir="ltr" className="text-xs font-mono opacity-95 mt-0.5">
              {formatSignedPercent(item.changePct)}
            </span>
          </div>
        )}
        {showCompact && (
          <span
            dir="ltr"
            className="text-xs font-bold font-mono leading-none truncate max-w-full px-0.5"
          >
            {item.shortName} {item.changePct >= 0 ? "+" : ""}
            {item.changePct.toFixed(1)}%
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg/95 text-text selection:bg-accent/30">
      <MarketingNav activePath="/heatmap" />

      {/* Control Strip */}
      <div className="border-b border-border liquid-glass px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0 z-20">
        {/* Asset classes + Search */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-border bg-surface-2/70 p-0.5">
            {ASSET_CLASSES.map((c) => {
              const active = activeClass === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setActiveClass(c.value)}
                  className={`whitespace-nowrap px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    active ? "bg-accent text-white shadow-sm" : "text-muted hover:text-text"
                  }`}
                >
                  {locale === "ar" ? c.labelAr : c.labelEn}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx("بحث رمز…", "Filter ticker…")}
              aria-label={tx("تصفية الرموز", "Filter heatmap tickers")}
              className="w-32 sm:w-44 ps-8 pe-2.5 py-1 rounded-lg border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent"
            />
          </div>
        </div>

        {/* Grouping, Metric, Timeframe, View, Stablecoins, Top N */}
        <div className="flex flex-wrap items-center gap-2">
          {focusedSector && (
            <button
              type="button"
              onClick={() => setFocusedSector(null)}
              className="px-2 py-1 rounded-lg border border-accent bg-accent/15 text-accent text-xs font-medium"
            >
              ← {tx("كل القطاعات", "All Sectors")} ({focusedSector})
            </button>
          )}
          {isCrypto && (
            <div className="flex items-center rounded-lg border border-border bg-surface-2/80 p-0.5 text-xs font-mono">
              {(["1h", "4h", "24h", "7d"] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setHeatmapTf(tf)}
                  className={`px-2 py-1 rounded transition-colors ${
                    heatmapTf === tf ? "bg-accent text-white" : "text-muted hover:text-text"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center rounded-lg border border-border bg-surface-2/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDisplayMode((m) => (m === "treemap" ? "bubble" : "treemap"))}
              className={`px-2 py-1 rounded transition-colors ${
                displayMode === "bubble" ? "bg-accent text-white" : "text-muted hover:text-text"
              }`}
            >
              {displayMode === "bubble" ? tx("فقاعات", "Bubbles") : tx("خريطة", "Treemap")}
            </button>
          </div>
          <div className="flex items-center rounded-lg border border-border bg-surface-2/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGroupBySector((v) => !v)}
              className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
                groupBySector ? "bg-accent text-white" : "text-muted hover:text-text"
              }`}
              title={tx("تجميع حسب القطاع", "Toggle Sector Grouping")}
            >
              <Layers className="w-3 h-3" />
              <span>{tx("القطاعات", "Sectors")}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setSizeMetric((m) => (m === "marketCap" ? "volume" : m === "volume" ? "volatility" : "marketCap"))
              }
              className="flex items-center gap-1 px-2 py-1 rounded text-muted hover:text-text"
              title={tx("مقياس حجم المربعات", "Tile sizing metric")}
            >
              <BarChart2 className="w-3 h-3" />
              <span>
                {sizeMetric === "marketCap"
                  ? tx("القيمة السوقية", "Market Cap")
                  : sizeMetric === "volume"
                    ? tx("بالحجم", "Volume")
                    : tx("بالتذبذب", "Volatility")}
              </span>
            </button>
          </div>

          {isCrypto && (
            <button
              type="button"
              onClick={() => setIncludeStables((s) => !s)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                includeStables
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
              title={tx("إظهار/إخفاء العملات المستقرة", "Include/Exclude stablecoins")}
            >
              <ShieldOff className="w-3 h-3" />
              <span>{includeStables ? tx("+ مستقرة", "+ Stables") : tx("بدون مستقرة", "No Stables")}</span>
            </button>
          )}

          {isCrypto && (
            <div className="flex items-center rounded-lg border border-border bg-surface-2/80 p-0.5 text-xs">
              {([30, 50, 100, 200] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTopN(n)}
                  className={`px-2 py-1 rounded font-mono transition-colors ${
                    topN === n ? "bg-accent text-white" : "text-muted hover:text-text"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Market breadth & Color scale bar */}
      <div className="border-b border-border/60 bg-surface-2/40 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono">
          <span className="px-2 py-0.5 rounded-full bg-up/15 text-up font-semibold">
            ▲ {stats.up} {tx("صاعد", "Up")}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-down/15 text-down font-semibold">
            ▼ {stats.down} {tx("هابط", "Down")}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-surface-2 text-muted">
            • {stats.flat} {tx("محايد", "Flat")}
          </span>
          {!isCrypto && (
            <span className="text-xs text-amber-400">
              {tx("بيانات يومية متأخرة", "Delayed Market Feed")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-xs text-muted" dir="ltr">
          <span>-8%</span>
          <div
            className="w-28 h-2.5 rounded-full border border-border/60"
            style={{ background: "linear-gradient(to right, #dc2626, #374151, #16a34a)" }}
          />
          <span>+8%</span>
        </div>
      </div>

      {/* Main Squarified Treemap Stage */}
      <main className="flex-1 min-h-0 p-2 sm:p-3 overflow-auto">
        <div
          ref={containerRef}
          dir="ltr"
          className={`relative w-full ${minStageHeight} h-full rounded-2xl border border-border bg-surface-2/40 overflow-hidden select-none shadow-inner`}
        >
          {(isCrypto ? isLoading && items.length === 0 : quotesQuery.isLoading && items.length === 0) ? (
            <div className="absolute inset-0 grid grid-cols-2 sm:grid-cols-4 gap-2 p-3">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={`hsk-${idx}`} className="rounded-xl mx-skeleton h-full min-h-[110px]" />
              ))}
            </div>
          ) : !isCrypto && quotesQuery.isError && items.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm p-4 text-center">
              <span className="text-down font-medium">
                {tx("تعذر تحميل بيانات الخريطة الحرارية من الخادم.", "Failed to load heatmap quotes from the server.")}
              </span>
              <button
                type="button"
                onClick={() => void quotesQuery.refetch()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>{tx("إعادة المحاولة", "Retry")}</span>
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-muted text-sm">
              {tx("لا توجد رموز مطابقة للبحث", "No matching tickers found")}
            </div>
          ) : displayMode === "bubble" ? (
            <div className="w-full h-full p-4 overflow-y-auto flex flex-wrap items-center justify-center gap-3">
              {items.slice(0, 48).map((item) => {
                const maxArea = Math.max(items[0]?.area ?? 1, 1);
                const px = Math.round(52 + Math.sqrt(item.area / maxArea) * 86);
                const col = getHeatColor(item.changePct, isDark);
                return (
                  <button
                    key={`bub-${item.symbol}`}
                    type="button"
                    onClick={() => {
                      if (typeof window !== "undefined" && window.innerWidth < 768) {
                        setMobilePicked(item);
                        return;
                      }
                      setSymbol(item.symbol);
                      router.push(`/chart?symbol=${encodeURIComponent(item.symbol)}`);
                    }}
                    style={{ width: px, height: px, backgroundColor: col.bg, borderColor: col.border, color: col.text }}
                    className="rounded-full border-2 flex flex-col items-center justify-center text-center p-1 transition-transform hover:scale-105 shadow-md"
                  >
                    <span className="font-bold text-xs truncate max-w-[90%]">{item.shortName}</span>
                    <span dir="ltr" className="font-mono text-xs">{formatSignedPercent(item.changePct)}</span>
                  </button>
                );
              })}
            </div>
          ) : layout.kind === "flat" ? (
            layout.tiles.map((t) => renderTile(t.item, t.x, t.y, t.w, t.h, "flat"))
          ) : (
            layout.sectors.map((sec) => (
              <div
                key={`sec-${sec.name}`}
                style={{
                  left: sec.x,
                  top: sec.y,
                  width: sec.width,
                  height: sec.height,
                }}
                className="absolute border border-border/70 bg-surface/40 overflow-hidden"
              >
                {sec.headerH > 0 && (
                  <button
                    type="button"
                    onClick={() => setFocusedSector((cur) => (cur === sec.name ? null : sec.name))}
                    style={{ height: sec.headerH }}
                    className="w-full px-2 flex items-center justify-between text-xs font-bold text-text/90 bg-surface-2/90 hover:bg-accent/15 border-b border-border/60 truncate"
                    title={tx("اضغط للتركيز على القطاع", "Click to drill down sector")}
                  >
                    <span className="truncate">{sec.name}</span>
                    <span dir="ltr" className={`font-mono ${sec.avgPct >= 0 ? "text-up" : "text-down"}`}>
                      {formatSignedPercent(sec.avgPct)}
                    </span>
                  </button>
                )}
                {sec.children.map((ch) =>
                  renderTile(
                    ch.item,
                    sec.pad + ch.x,
                    sec.headerH + sec.pad + ch.y,
                    ch.w,
                    ch.h,
                    sec.name
                  )
                )}
              </div>
            ))
          )}

          {hovered && (
            <div
              dir={dir}
              style={{
                left: Math.min(Math.max(8, size.w - 220), Math.max(8, hovered.x + 14)),
                top: Math.min(Math.max(8, size.h - 110), Math.max(8, hovered.y + 14)),
              }}
              className="pointer-events-none absolute z-30 w-52 rounded-xl liquid-panel p-2.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-text">{hovered.item.symbol}</span>
                <span
                  dir="ltr"
                  className={`font-mono font-bold ${
                    hovered.item.changePct >= 0 ? "text-up" : "text-down"
                  }`}
                >
                  {formatSignedPercent(hovered.item.changePct)}
                </span>
              </div>
              <div className="text-xs text-muted truncate">
                {hovered.item.fullName} · {hovered.item.sector}
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-border/60">
                <span className="text-muted">{tx("السعر", "Price")}</span>
                <span dir="ltr" className="font-mono text-text font-semibold">
                  {isCrypto || activeClass === "us" || activeClass === "metals" ? "$" : ""}
                  {formatAssetPrice(hovered.item.price, hovered.item.symbol)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{tx("حجم 24س", "24h Vol")}</span>
                <span dir="ltr" className="font-mono text-text">
                  {(() => {
                    const v = hovered.item.volumeUsd;
                    if (isCrypto || activeClass === "us" || activeClass === "metals") return formatCompactUsd(v);
                    const abs = Math.abs(v);
                    if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
                    if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
                    if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
                    return v.toFixed(0);
                  })()}
                </span>
              </div>
            </div>
          )}
        </div>
      </main>

      {mobilePicked && (
        <div
          className="md:hidden fixed inset-x-0 bottom-14 z-50 mx-3 rounded-2xl border border-border bg-surface/95 backdrop-blur p-3.5 shadow-2xl space-y-2.5"
          dir={dir}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono font-bold text-sm text-text">{mobilePicked.symbol}</div>
              <div className="text-xs text-muted">{mobilePicked.fullName} · {mobilePicked.sector}</div>
            </div>
            <button type="button" onClick={() => setMobilePicked(null)} className="px-2 py-1 text-muted">×</button>
          </div>
          <div className="flex items-center justify-between text-xs font-mono">
            <span>{formatAssetPrice(mobilePicked.price, mobilePicked.symbol)}</span>
            <span className={mobilePicked.changePct >= 0 ? "text-up font-bold" : "text-down font-bold"}>
              {formatSignedPercent(mobilePicked.changePct)}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSymbol(mobilePicked.symbol);
                router.push(`/chart?symbol=${encodeURIComponent(mobilePicked.symbol)}`);
              }}
              className="flex-1 py-2 rounded-lg bg-accent text-white text-xs font-semibold"
            >
              {tx("فتح الشارت", "Open Chart")}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/market/${encodeURIComponent(mobilePicked.symbol)}`)}
              className="flex-1 py-2 rounded-lg border border-border bg-surface-2 text-text text-xs font-semibold"
            >
              {tx("تفاصيل الأصل", "Asset Overview")}
            </button>
          </div>
        </div>
      )}

      <MobileNav />
    </div>
  );
}
