"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  SECTOR_OPTIONS,
  SECTOR_SYMBOLS,
  squarifyTreemap,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  getAssetDisplayName,
  type SectorKey,
} from "@mersadx/shared";
import { MobileNav } from "@/components/layout/MobileNav";
import { ArrowRight, Sun, Moon } from "lucide-react";

const SCALE = 8;

interface HeatmapNode {
  area: number;
  base: string;
  symbol: string;
  name: string;
  change: number;
  price: number;
}

function getTileColor(changePct: number, theme: "dark" | "light"): string {
  const clamped = Math.max(-SCALE, Math.min(SCALE, changePct));
  const frac = Math.abs(clamped) / SCALE;
  const zeroRgb = theme === "light" ? [71, 85, 105] : [39, 39, 46];
  // Deeper saturation on the mid-band, vivid peak near +/-8%
  const targetRgb = clamped >= 0 ? [22, 163, 74] : [220, 38, 38];
  const eased = Math.pow(frac, 0.72);
  const r = Math.round(zeroRgb[0] + (targetRgb[0] - zeroRgb[0]) * eased);
  const g = Math.round(zeroRgb[1] + (targetRgb[1] - zeroRgb[1]) * eased);
  const b = Math.round(zeroRgb[2] + (targetRgb[2] - zeroRgb[2]) * eased);
  return `rgb(${r}, ${g}, ${b})`;
}

export default function HeatmapPage() {
  const router = useRouter();
  const { tickers, isLoading, dataUpdatedAt } = useBinanceTickers();
  const { theme, setTheme } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const [topN, setTopN] = React.useState<50 | 100 | 200>(50);
  const [sector, setSector] = React.useState<SectorKey>("all");
  const [hovered, setHovered] = React.useState<HeatmapNode | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const stageRef = React.useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = React.useState<{ w: number; h: number }>({ w: 0, h: 0 });

  React.useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ w: rect.width, h: rect.height });
      }
    };
    measure();
    const obs = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    obs?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      obs?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const secsAgo = dataUpdatedAt ? Math.max(0, Math.floor((nowMs - dataUpdatedAt) / 1000)) : null;

  const topTickers = React.useMemo(() => {
    return [...tickers]
      .filter((t) => {
        if (t.quoteVolume <= 0) return false;
        if (sector === "all") return true;
        const base = t.symbol.replace(/USDT$/, "");
        return SECTOR_SYMBOLS[sector].has(base);
      })
      .sort((a, b) => b.quoteVolume - a.quoteVolume)
      .slice(0, topN);
  }, [tickers, topN, sector]);

  const rects = React.useMemo(() => {
    if (stageSize.w <= 0 || stageSize.h <= 0 || topTickers.length === 0) return [];
    // Softly compress ultra-dominant stablecoin/BTC ratios slightly so altcoins remain readable
    const nodes: HeatmapNode[] = topTickers.map((t) => {
      const base = t.symbol.replace(/USDT$/, "");
      return {
        area: Math.pow(Math.max(1, t.quoteVolume), 0.85),
        base,
        symbol: t.symbol,
        name: getAssetDisplayName(t.symbol, locale),
        change: t.priceChangePercent,
        price: t.lastPrice,
      };
    });
    return squarifyTreemap(nodes, 0, 0, stageSize.w, stageSize.h);
  }, [topTickers, stageSize, locale]);

  // Real unweighted quote volumes stored in lookup for exact tooltip readout
  const rawVolumeBySym = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const t of topTickers) map.set(t.symbol, t.quoteVolume);
    return map;
  }, [topTickers]);

  const up = topTickers.filter((t) => t.priceChangePercent > 0).length;
  const down = topTickers.filter((t) => t.priceChangePercent < 0).length;
  const flat = topTickers.length - up - down;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="min-h-12 border-b border-border bg-surface flex flex-wrap items-center justify-between px-3 sm:px-4 py-1.5 shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/chart"
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
            aria-label={tx("رجوع", "Back")}
            title={tx("العودة للرسم البياني", "Back to Chart")}
          >
            <ArrowRight className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
          </Link>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-text text-sm whitespace-nowrap">
              {tx("خريطة الحرارة", "Heatmap")}
            </span>
            <span className="text-[11px] text-muted hidden sm:block truncate">
              {tx(
                "المساحة = حجم التداول 24س · اللون = نسبة التغير (-8% إلى +8%)",
                "Tile area = 24h Volume · Color = % Change (-8% to +8%)"
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ms-auto">
          <div className="flex items-center gap-1" role="group" aria-label={tx("عدد العملات", "Coin count")}>
            {[50, 100, 200].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setTopN(n as 50 | 100 | 200)}
                className={`px-2 sm:px-2.5 h-7 sm:h-8 rounded border flex items-center justify-center text-[11px] sm:text-xs font-mono transition-colors ${
                  topN === n
                    ? "bg-accent text-white border-accent"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                <span dir="ltr">Top {n}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
        </div>
      </header>

      <div className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 border-b border-border bg-surface-2/60 overflow-x-auto shrink-0">
        {SECTOR_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setSector(opt.key)}
            className={`whitespace-nowrap px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              sector === opt.key
                ? "bg-accent text-white"
                : "bg-surface border border-border text-muted hover:text-text"
            }`}
          >
            {locale === "ar" ? opt.ar : opt.en}
          </button>
        ))}
        {secsAgo !== null && (
          <span className="ms-auto text-[11px] font-mono text-muted whitespace-nowrap">
            {tx(`محدّث منذ ${secsAgo}ث`, `Updated ${secsAgo}s ago`)}
          </span>
        )}
      </div>

      <main className="flex-1 min-w-0 min-h-0 bg-surface p-1.5 sm:p-2 relative overflow-hidden">
        <div
          ref={stageRef}
          dir="ltr"
          className="relative w-full h-full overflow-hidden rounded-lg"
          onMouseLeave={() => setHovered(null)}
        >
          {rects.map(({ item, x, y, w, h }) => {
            const tileW = Math.max(0, w - 2);
            const tileH = Math.max(0, h - 2);
            if (tileW < 3 || tileH < 3) return null;

            const isLarge = tileW >= 140 && tileH >= 96;
            const isMedium = tileW >= 78 && tileH >= 56;
            const isSmall = tileW >= 38 && tileH >= 28;
            const bg = getTileColor(item.change, theme);

            return (
              <button
                key={item.symbol}
                type="button"
                onMouseEnter={() => setHovered(item)}
                onFocus={() => setHovered(item)}
                onClick={() => router.push(`/chart?symbol=${encodeURIComponent(item.symbol)}`)}
                title={`${item.symbol} · ${formatAssetPrice(item.price, item.symbol)} · ${formatSignedPercent(item.change)}`}
                style={{
                  left: `${x + 1}px`,
                  top: `${y + 1}px`,
                  width: `${tileW}px`,
                  height: `${tileH}px`,
                  backgroundColor: bg,
                }}
                className="group absolute rounded-[5px] border border-white/10 text-white flex flex-col items-center justify-center p-1 overflow-hidden text-center transition-[filter,transform] hover:brightness-110 hover:z-10 focus:outline-none focus:ring-2 focus:ring-white/80 cursor-pointer select-none"
              >
                {isSmall && (
                  <>
                    <span
                      className={`font-bold leading-tight tracking-tight drop-shadow-sm truncate max-w-full ${
                        isLarge
                          ? "text-xl sm:text-2xl"
                          : isMedium
                          ? "text-sm sm:text-base"
                          : "text-[11px]"
                      }`}
                    >
                      {item.base}
                    </span>
                    {isLarge && item.name.toLowerCase() !== item.base.toLowerCase() && (
                      <span className="text-[11px] text-white/80 font-medium truncate max-w-full">
                        {item.name}
                      </span>
                    )}
                    <span
                      dir="ltr"
                      className={`font-mono font-semibold leading-tight drop-shadow-sm ${
                        isLarge
                          ? "text-sm sm:text-base mt-0.5"
                          : isMedium
                          ? "text-xs mt-0.5"
                          : "text-[10px]"
                      }`}
                    >
                      {formatSignedPercent(item.change)}
                    </span>
                    {isMedium && (
                      <span className="text-[10px] sm:text-[11px] font-mono text-white/85 truncate max-w-full mt-0.5">
                        ${formatAssetPrice(item.price, item.symbol)}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </div>

        {hovered && (
          <div className="pointer-events-none absolute top-3 start-3 z-20 px-3 py-2 rounded-lg border border-border bg-surface/95 backdrop-blur text-xs shadow-xl">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-text">{hovered.symbol}</span>
              <span className="text-[11px] text-muted">{hovered.name}</span>
            </div>
            <div className="font-mono text-muted mt-0.5 flex items-center gap-2" dir="ltr">
              <span className="text-text font-semibold">
                ${formatAssetPrice(hovered.price, hovered.symbol)}
              </span>
              <span className={hovered.change >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                {formatSignedPercent(hovered.change)}
              </span>
            </div>
            <div className="text-[10px] text-muted font-mono mt-0.5">
              {tx("الحجم 24س:", "24h Vol:")}{" "}
              {formatCompactUsd(rawVolumeBySym.get(hovered.symbol) ?? hovered.area)}
            </div>
          </div>
        )}

        {isLoading && topTickers.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
            {tx("يتم تحميل خريطة الحرارة…", "Loading live heatmap…")}
          </div>
        )}
      </main>

      <footer className="min-h-10 border-t border-border bg-surface flex flex-wrap items-center justify-between px-3 sm:px-4 py-1.5 gap-2 text-xs text-muted shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-up" />
            <span className="text-up font-medium">{tx(`${up} صاعد`, `${up} Up`)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-down" />
            <span className="text-down font-medium">{tx(`${down} هابط`, `${down} Down`)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-muted" />
            <span>{tx(`${flat} مستقر`, `${flat} Flat`)}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px]" dir="ltr">
          <span className="text-down font-semibold">-8%</span>
          <div
            className="w-28 sm:w-40 h-2.5 rounded-full border border-border/60"
            style={{
              background:
                "linear-gradient(90deg, #dc2626 0%, #7f1d1d 32%, #3f3f46 50%, #14532d 68%, #16a34a 100%)",
            }}
          />
          <span className="text-up font-semibold">+8%</span>
        </div>

        <span className="hidden md:inline">{tx("مباشر من باينانس فيجن", "Live Binance Vision")}</span>
      </footer>
      <MobileNav />
    </div>
  );
}
