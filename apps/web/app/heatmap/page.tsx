"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { MobileNav } from "@/components/layout/MobileNav";
import { ArrowRight, Sun, Moon } from "lucide-react";

const COLOR_UP = "#22c55e";
const COLOR_DOWN = "#ef4444";
const SCALE = 8;

type SectorKey = "all" | "l1" | "defi" | "ai" | "meme";

const SECTOR_OPTIONS: { key: SectorKey; ar: string; en: string }[] = [
  { key: "all", ar: "الكل", en: "All" },
  { key: "l1", ar: "الطبقة الأولى L1", en: "Layer 1" },
  { key: "defi", ar: "تمويل لا مركزي DeFi", en: "DeFi" },
  { key: "ai", ar: "الذكاء الاصطناعي AI", en: "AI" },
  { key: "meme", ar: "عملات الميم Meme", en: "Meme" },
];

const SECTOR_SYMBOLS: Record<Exclude<SectorKey, "all">, Set<string>> = {
  l1: new Set([
    "BTC", "ETH", "SOL", "BNB", "ADA", "AVAX", "TRX", "TON", "DOT",
    "NEAR", "SUI", "APT", "ATOM", "ALGO", "SEI", "INJ", "KAS", "FTM", "XRP",
  ]),
  defi: new Set([
    "UNI", "AAVE", "LINK", "MKR", "LDO", "CRV", "SNX", "COMP", "DYDX",
    "GMX", "PENDLE", "JUP", "RUNE", "CAKE", "SUSHI", "1INCH", "ENA",
  ]),
  ai: new Set([
    "TAO", "FET", "RENDER", "RNDR", "NEAR", "WLD", "ARKM", "AKT",
    "GRT", "THETA", "IO", "PHB", "NFP",
  ]),
  meme: new Set([
    "DOGE", "SHIB", "PEPE", "WIF", "BONK", "FLOKI", "BOME", "MEME",
    "TURBO", "PEOPLE", "NEIRO", "POPCAT", "NOT",
  ]),
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function interpolateColor(frac: number, neutralHex: string): string {
  const n = hexToRgb(neutralHex);
  const c = hexToRgb(frac >= 0 ? COLOR_UP : COLOR_DOWN);
  const f = Math.abs(frac);
  const r = Math.round(n[0] + (c[0] - n[0]) * f);
  const g = Math.round(n[1] + (c[1] - n[1]) * f);
  const b = Math.round(n[2] + (c[2] - n[2]) * f);
  return `rgb(${r},${g},${b})`;
}

interface TreeNode {
  area: number;
  symbol: string;
  change: number;
  price: number;
}

interface TreeRect extends TreeNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Balanced binary-split treemap layout by quote volume
function layoutTreemap(
  nodes: TreeNode[],
  x: number,
  y: number,
  w: number,
  h: number
): TreeRect[] {
  if (nodes.length === 0 || w <= 0 || h <= 0) return [];
  if (nodes.length === 1) {
    return [{ ...nodes[0], x, y, w, h }];
  }

  const total = nodes.reduce((s, n) => s + n.area, 0);
  if (total <= 0) return [];

  let acc = 0;
  let splitIdx = 1;
  const half = total / 2;
  for (let i = 0; i < nodes.length - 1; i++) {
    acc += nodes[i].area;
    splitIdx = i + 1;
    if (acc >= half) break;
  }

  const left = nodes.slice(0, splitIdx);
  const right = nodes.slice(splitIdx);
  const leftSum = left.reduce((s, n) => s + n.area, 0);
  const ratio = leftSum / total;

  if (w >= h) {
    const lw = w * ratio;
    return [
      ...layoutTreemap(left, x, y, lw, h),
      ...layoutTreemap(right, x + lw, y, w - lw, h),
    ];
  }
  const lh = h * ratio;
  return [
    ...layoutTreemap(left, x, y, w, lh),
    ...layoutTreemap(right, x, y + lh, w, h - lh),
  ];
}

export default function HeatmapPage() {
  const router = useRouter();
  const { tickers, isLoading, dataUpdatedAt } = useBinanceTickers();
  const { theme, setTheme } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const [topN, setTopN] = React.useState<50 | 100 | 200>(50);
  const [sector, setSector] = React.useState<SectorKey>("all");
  const [hovered, setHovered] = React.useState<TreeRect | null>(null);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const secsAgo = dataUpdatedAt ? Math.max(0, Math.floor((nowMs - dataUpdatedAt) / 1000)) : null;

  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const rectsRef = React.useRef<TreeRect[]>([]);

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

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const neutralHex = theme === "light" ? "#334155" : "#1c1c1f";

    const draw = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = parent.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const nodes: TreeNode[] = topTickers.map((t) => ({
        area: t.quoteVolume,
        symbol: t.symbol.replace(/USDT$/, ""),
        change: t.priceChangePercent,
        price: t.lastPrice,
      }));
      const rects = layoutTreemap(nodes, 0, 0, rect.width, rect.height);
      rectsRef.current = rects;

      for (const r of rects) {
        if (r.w < 2 || r.h < 2) continue;
        const frac = Math.max(-1, Math.min(1, r.change / SCALE));
        ctx.fillStyle = interpolateColor(frac, neutralHex);
        ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);

        if (r.w > 46 && r.h > 26) {
          ctx.fillStyle = "#ffffff";
          ctx.font = "600 11px system-ui, sans-serif";
          ctx.fillText(r.symbol, r.x + 6, r.y + 16);
          ctx.fillStyle = "rgba(255,255,255,0.88)";
          ctx.font = "10px monospace";
          ctx.fillText(
            `${r.change >= 0 ? "+" : ""}${r.change.toFixed(2)}%`,
            r.x + 6,
            r.y + 30
          );
        }
      }
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [topTickers, theme]);

  const hitTest = (e: React.MouseEvent<HTMLCanvasElement>): TreeRect | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return (
      rectsRef.current.find(
        (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
      ) ?? null
    );
  };

  const up = topTickers.filter((t) => t.priceChangePercent > 0).length;
  const down = topTickers.filter((t) => t.priceChangePercent < 0).length;
  const flat = topTickers.length - up - down;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/chart"
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
            aria-label={tx("رجوع", "Back")}
            title={tx("العودة للرسم البياني", "Back to Chart")}
          >
            <ArrowRight className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
          </Link>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-text text-sm truncate">
              {tx("خريطة الحرارة", "Heatmap")}
            </span>
            <span className="text-[11px] text-muted hidden sm:block truncate">
              {tx(
                "المساحة = حجم التداول 24س · اللون = نسبة التغير",
                "Tile area = 24h Volume · Color = % Change"
              )}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {[50, 100, 200].map((n) => (
            <button
              key={n}
              onClick={() => setTopN(n as 50 | 100 | 200)}
              className={`px-2 sm:px-2.5 h-8 rounded border flex items-center justify-center text-xs font-mono transition-colors ${
                topN === n
                  ? "bg-accent text-white border-accent"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
            >
              Top {n}
            </button>
          ))}
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
        </div>
      </header>

      <div className="flex items-center gap-1.5 px-4 py-1.5 border-b border-border bg-surface-2/60 overflow-x-auto shrink-0">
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

      <div className="flex-1 flex overflow-hidden">
        <main className="flex-1 min-w-0 bg-surface relative">
          <canvas
            ref={canvasRef}
            className="w-full h-full cursor-pointer"
            onMouseMove={(e) => setHovered(hitTest(e))}
            onMouseLeave={() => setHovered(null)}
            onClick={(e) => {
              const hit = hitTest(e);
              if (hit) {
                router.push(`/chart?symbol=${encodeURIComponent(hit.symbol + "USDT")}`);
              }
            }}
          />
          {hovered && (
            <div className="pointer-events-none absolute top-3 start-3 z-20 px-3 py-2 rounded-lg border border-border bg-surface/95 backdrop-blur text-xs shadow-lg">
              <div className="font-mono font-bold text-text">{hovered.symbol}USDT</div>
              <div className="font-mono text-muted">
                ${hovered.price.toFixed(hovered.price >= 1 ? 2 : 5)} ·{" "}
                <span className={hovered.change >= 0 ? "text-up" : "text-down"}>
                  {hovered.change >= 0 ? "+" : ""}
                  {hovered.change.toFixed(2)}%
                </span>
              </div>
              <div className="text-[10px] text-muted font-mono">
                {tx("الحجم:", "Vol:")} $
                {hovered.area.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
            </div>
          )}
          {isLoading && topTickers.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
              {tx("يتم تحميل خريطة الحرارة…", "Loading live heatmap…")}
            </div>
          )}
        </main>
      </div>

      <footer className="h-10 border-t border-border bg-surface flex items-center justify-between px-4 text-xs text-muted shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-up"></span>
            <span className="text-up">{tx(`${up} صاعد`, `${up} Up`)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-down"></span>
            <span className="text-down">{tx(`${down} هابط`, `${down} Down`)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-muted"></span>
            <span className="text-muted">{tx(`${flat} مستقر`, `${flat} Flat`)}</span>
          </div>
        </div>
        <span>{tx("مباشر من باينانس فيجن", "Live Binance Vision")}</span>
      </footer>
      <MobileNav />
    </div>
  );
}
