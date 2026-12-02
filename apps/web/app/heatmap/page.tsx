"use client";

import * as React from "react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { PanelLeft } from "lucide-react";

const COLOR_NEUTRAL = "#131315";
const COLOR_UP = "#22c55e";
const COLOR_DOWN = "#ef4444";
const SCALE = 8; // percent for full red/green

function interpolateColor(frac: number): string {
  // frac in [-1, 1]; -1 = down, 0 = neutral, 1 = up
  if (frac >= 0) {
    const c = COLOR_UP.match(/\d+/g)!.map(Number);
    const n = COLOR_NEUTRAL.match(/\d+/g)!.map(Number);
    const r = Math.round(n[0] + (c[0] - n[0]) * frac);
    const g = Math.round(n[1] + (c[1] - n[1]) * frac);
    const b = Math.round(n[2] + (c[2] - n[2]) * frac);
    return `rgb(${r},${g},${b})`;
  }
  const f = -frac;
  const c = COLOR_DOWN.match(/\d+/g)!.map(Number);
  const n = COLOR_NEUTRAL.match(/\d+/g)!.map(Number);
  const r = Math.round(n[0] + (c[0] - n[0]) * f);
  const g = Math.round(n[1] + (c[1] - n[1]) * f);
  const b = Math.round(n[2] + (c[2] - n[2]) * f);
  return `rgb(${r},${g},${b})`;
}

// Simple slice-and-dice treemap layout by quote volume
function squarify(nodes: { area: number }[], width: number, height: number) {
  const result: { x: number; y: number; w: number; h: number }[] = [];
  let cx = 0;
  let cy = 0;
  let cw = width;
  let ch = height;
  const total = nodes.reduce((s, n) => s + n.area, 0);
  for (const n of nodes) {
    const frac = n.area / total;
    if (cw >= ch) {
      const w = cw * frac;
      result.push({ x: cx, y: cy, w, h: ch });
      cx += w;
      cw -= w;
    } else {
      const h = ch * frac;
      result.push({ x: cx, y: cy, w: cw, h });
      cy += h;
      ch -= h;
    }
  }
  return result;
}

export default function HeatmapPage() {
  const { tickers } = useBinanceTickers();
  const [topN, setTopN] = React.useState<50 | 100 | 200>(50);

  const canvasRef = React.useRef<HTMLCanvasElement>(null);

  const topTickers = React.useMemo(() => {
    return [...tickers].sort((a, b) => b.quoteVolume - a.quoteVolume).slice(0, topN);
  }, [tickers, topN]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.parentElement!.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const totalVol = topTickers.reduce((s, t) => s + t.quoteVolume, 0);
      if (totalVol <= 0) return;

      const nodes = topTickers.map((t) => ({ area: t.quoteVolume, symbol: t.symbol, change: t.priceChangePercent }));
      const rects = squarify(nodes as any, rect.width, rect.height);

      nodes.forEach((node, i) => {
        const r = rects[i];
        if (r.w < 2 || r.h < 2) return;
        const frac = Math.max(-1, Math.min(1, node.change / SCALE));
        ctx.fillStyle = interpolateColor(frac);
        ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);

        // Label for larger tiles
        if (r.w > 60 && r.h > 20) {
          ctx.fillStyle = "rgba(0,0,0,0.35)";
          ctx.font = "11px system-ui";
          ctx.fillText(node.symbol, r.x + 4, r.y + 14);
          ctx.fillStyle = "rgba(255,255,255,0.7)";
          ctx.fillText(node.change.toFixed(1) + "%", r.x + 4, r.y + 26);
        }
      });
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [topTickers]);

  const up = topTickers.filter((t) => t.priceChangePercent > 0).length;
  const down = topTickers.filter((t) => t.priceChangePercent < 0).length;
  const flat = topTickers.length - up - down;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-2">
          <button
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            onClick={() => {
              window.location.href = "/";
            }}
            aria-label="رجوع / Back"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <div className="flex flex-col">
            <span className="font-bold text-text font-mono">خريطة الحرارة / Heatmap</span>
            <span className="text-xs text-muted">مساحة = حجم التداول 24س &middot; اللون = التغير</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {[50, 100, 200].map((n) => (
            <button
              key={n}
              onClick={() => setTopN(n as 50 | 100 | 200)}
              className={`w-8 h-8 rounded border border-border flex items-center justify-center text-xs transition-colors ${topN === n ? "bg-accent text-white border-accent" : "bg-surface-2 text-muted hover:text-text"}`}
            >
              {n}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <main className="flex-1 min-w-0 bg-surface relative">
          <div className="absolute inset-0 flex items-center justify-center">
            <canvas ref={canvasRef} className="w-full h-full" />
          </div>
        </main>
      </div>

      <footer className="h-10 border-t border-border bg-surface flex items-center justify-between px-4 text-xs text-muted">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-up"></span>
            <span className="text-up">{up} صاعد</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-down"></span>
            <span className="text-down">{down} هابط</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-neutral"></span>
            <span className="text-muted">{flat} مستقر</span>
          </div>
        </div>
        <span>محدث كل ~5 ثوانٍ / Updates ~5s &middot; بينايس فيجن</span>
      </footer>
    </div>
  );
}
