"use client";

import * as React from "react";
import Link from "next/link";
import { fetchIntroPreview, fetchUnifiedKlines, marketCandleToKline, type Kline } from "@/lib/market-data";
import { useLocale } from "@/lib/locale";
import { Activity, ArrowUpRight, Sparkles } from "lucide-react";

const PREVIEW_SYMBOLS = [
  { sym: "BTCUSDT", label: "BTC / USDT" },
  { sym: "BTC.D", label: "BTC.D %" },
  { sym: "GC=F", label: "GOLD" },
  { sym: "EURUSD=X", label: "EUR / USD" },
];

function computeEma(vals: number[], period: number): number[] {
  if (!vals.length) return [];
  const k = 2 / (period + 1);
  const out = [vals[0]];
  for (let i = 1; i < vals.length; i++) {
    out.push(vals[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function buildFallbackBars(symbol: string): Kline[] {
  const base =
    symbol === "BTC.D" ? 57.4 : symbol === "GC=F" ? 2680 : symbol === "EURUSD=X" ? 1.084 : 96200;
  const step = base * 0.0045;
  const now = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const rows: Kline[] = [];
  let px = base * 0.965;
  for (let i = 0; i < 48; i++) {
    const wave = Math.sin(i * 0.42) * step * 1.4 + Math.cos(i * 0.17) * step * 0.8 + step * 0.14;
    const open = px;
    const close = Number((open + wave).toPrecision(6));
    const high = Number((Math.max(open, close) + step * 0.65).toPrecision(6));
    const low = Number((Math.min(open, close) - step * 0.55).toPrecision(6));
    const vol = 1200 + (i % 7) * 280;
    rows.push({
      openTime: now - (47 - i) * 3_600_000,
      open,
      high,
      low,
      close,
      volume: vol,
      closeTime: now - (46 - i) * 3_600_000,
      quoteVolume: vol * close,
      trades: 120 + (i % 5) * 15,
      takerBuyBaseVolume: vol * 0.52,
      takerBuyQuoteVolume: vol * close * 0.52,
    });
    px = close;
  }
  return rows;
}

export function IntroChartPreview({
  symbol,
  onSelectSymbol,
}: {
  symbol: string;
  onSelectSymbol: (sym: string) => void;
}) {
  const { tx } = useLocale();
  const [bars, setBars] = React.useState<Kline[]>(() => buildFallbackBars(symbol));
  const [loading, setLoading] = React.useState(true);
  const [showEma, setShowEma] = React.useState(true);
  const [showAiZones, setShowAiZones] = React.useState(true);
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setHoverIdx(null);
    const loadPreview = async () => {
      try {
        if (typeof fetchIntroPreview === "function") {
          const prev = await fetchIntroPreview(symbol);
          if (active && prev?.candles && prev.candles.length >= 16) {
            setBars(prev.candles.slice(-60).map(marketCandleToKline));
            return;
          }
        }
        if (typeof fetchUnifiedKlines === "function") {
          const res = await fetchUnifiedKlines(symbol, "1h", 72);
          if (active && res.klines.length >= 16) {
            setBars(res.klines.slice(-60));
            return;
          }
        }
        if (active) setBars(buildFallbackBars(symbol));
      } catch {
        if (active) setBars(buildFallbackBars(symbol));
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadPreview();
    return () => {
      active = false;
    };
  }, [symbol]);

  const W = 720;
  const H = 310;
  const PAD_X = 16;
  const PAD_Y = 22;
  const usableW = W - PAD_X * 2;
  const usableH = H - PAD_Y * 2;

  const { minP, maxP, emaFast, emaSlow, supplyZone, demandZone } = React.useMemo(() => {
    const closes = bars.map((b) => b.close);
    const lo = Math.min(...bars.map((b) => b.low));
    const hi = Math.max(...bars.map((b) => b.high));
    const pad = Math.max((hi - lo) * 0.08, lo * 0.001 || 0.0001);
    const minVal = lo - pad;
    const maxVal = hi + pad;
    const ef = computeEma(closes, 9);
    const es = computeEma(closes, 21);
    const midWindow = bars.slice(Math.max(0, bars.length - 36));
    const swingHi = Math.max(...midWindow.map((b) => b.high));
    const swingLo = Math.min(...midWindow.map((b) => b.low));
    const span = Math.max(swingHi - swingLo, pad);
    return {
      minP: minVal,
      maxP: maxVal,
      emaFast: ef,
      emaSlow: es,
      supplyZone: { hi: swingHi, lo: swingHi - span * 0.14 },
      demandZone: { hi: swingLo + span * 0.14, lo: swingLo },
    };
  }, [bars]);

  const priceToY = (p: number) => {
    const span = Math.max(1e-9, maxP - minP);
    return PAD_Y + (1 - (p - minP) / span) * usableH;
  };
  const idxToX = (i: number) => PAD_X + ((i + 0.5) / Math.max(1, bars.length)) * usableW;
  const candleW = Math.max(4, Math.min(10, usableW / Math.max(1, bars.length) - 2));

  const lastBar = bars[bars.length - 1];
  const firstBar = bars[0];
  const shownBar = hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : lastBar;
  const deltaPct =
    firstBar && lastBar && firstBar.open > 0
      ? ((lastBar.close - firstBar.open) / firstBar.open) * 100
      : 0;

  const formatPx = (v: number) => {
    if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (v >= 10) return v.toFixed(2);
    return v.toFixed(4);
  };

  const emaFastPts = emaFast.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");
  const emaSlowPts = emaSlow.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");

  return (
    <div className="rounded-2xl border border-border bg-surface-2/85 backdrop-blur-xl shadow-2xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border bg-surface/80">
        <div className="flex flex-wrap items-center gap-1.5">
          {PREVIEW_SYMBOLS.map((item) => (
            <button
              key={item.sym}
              type="button"
              onClick={() => onSelectSymbol(item.sym)}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-colors ${
                symbol === item.sym
                  ? "bg-accent text-white shadow-sm"
                  : "bg-surface-2 text-muted hover:text-text border border-border/60"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            className={`px-2 py-1 rounded-md border transition-colors ${
              showEma
                ? "border-sky-400/50 bg-sky-500/15 text-sky-400"
                : "border-border text-muted hover:text-text"
            }`}
          >
            EMA 9/21
          </button>
          <button
            type="button"
            onClick={() => setShowAiZones((v) => !v)}
            className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${
              showAiZones
                ? "border-accent/50 bg-accent/15 text-accent"
                : "border-border text-muted hover:text-text"
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{tx("مناطق AI", "AI Zones")}</span>
          </button>
        </div>
      </div>

      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-b border-border/50 bg-surface/40">
        <div className="flex items-center gap-3">
          <span className="font-bold text-text flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-accent" />
            {symbol} · 1H
          </span>
          {shownBar && (
            <span className="text-muted">
              O <span className="text-text">{formatPx(shownBar.open)}</span> · H{" "}
              <span className="text-up">{formatPx(shownBar.high)}</span> · L{" "}
              <span className="text-down">{formatPx(shownBar.low)}</span> · C{" "}
              <span className="text-text font-semibold">{formatPx(shownBar.close)}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className={deltaPct >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
            {deltaPct >= 0 ? "+" : ""}
            {deltaPct.toFixed(2)}%
          </span>
          <Link
            href={`/chart?symbol=${encodeURIComponent(symbol)}`}
            className="inline-flex items-center gap-1 text-accent hover:underline font-sans font-medium"
          >
            <span>{tx("فتح بالشارت الكامل", "Full Chart")}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <div className="relative p-2 bg-surface/50">
        {loading && (
          <div className="absolute top-3 end-4 z-10 px-2 py-0.5 rounded-full bg-surface-2/90 border border-border text-[10px] text-muted">
            {tx("تحديث مباشر…", "Syncing live…")}
          </div>
        )}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-56 sm:h-72 select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
            const idx = Math.floor(((relX - PAD_X) / usableW) * bars.length);
            if (idx >= 0 && idx < bars.length) setHoverIdx(idx);
          }}
        >
          {[0.2, 0.4, 0.6, 0.8].map((t) => {
            const y = PAD_Y + t * usableH;
            return (
              <line
                key={t}
                x1={PAD_X}
                y1={y}
                x2={W - PAD_X}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.08}
                strokeDasharray="4 4"
              />
            );
          })}

          {showAiZones && (
            <>
              <rect
                x={PAD_X}
                y={priceToY(supplyZone.hi)}
                width={usableW}
                height={Math.max(4, priceToY(supplyZone.lo) - priceToY(supplyZone.hi))}
                fill="#ef4444"
                fillOpacity={0.1}
                stroke="#ef4444"
                strokeOpacity={0.28}
                strokeDasharray="3 3"
              />
              <rect
                x={PAD_X}
                y={priceToY(demandZone.hi)}
                width={usableW}
                height={Math.max(4, priceToY(demandZone.lo) - priceToY(demandZone.hi))}
                fill="#22c55e"
                fillOpacity={0.1}
                stroke="#22c55e"
                strokeOpacity={0.28}
                strokeDasharray="3 3"
              />
            </>
          )}

          {showEma && emaSlow.length > 1 && (
            <polyline fill="none" stroke="#f59e0b" strokeWidth={1.6} points={emaSlowPts} opacity={0.85} />
          )}
          {showEma && emaFast.length > 1 && (
            <polyline fill="none" stroke="#38bdf8" strokeWidth={1.8} points={emaFastPts} opacity={0.95} />
          )}

          {bars.map((b, i) => {
            const x = idxToX(i);
            const yH = priceToY(b.high);
            const yL = priceToY(b.low);
            const yO = priceToY(b.open);
            const yC = priceToY(b.close);
            const up = b.close >= b.open;
            const col = up ? "#22c55e" : "#ef4444";
            return (
              <g key={`${b.openTime}-${i}`}>
                <line x1={x} y1={yH} x2={x} y2={yL} stroke={col} strokeWidth={1.3} opacity={0.85} />
                <rect
                  x={x - candleW / 2}
                  y={Math.min(yO, yC)}
                  width={candleW}
                  height={Math.max(2, Math.abs(yC - yO))}
                  rx={1}
                  fill={col}
                  opacity={hoverIdx === i ? 1 : 0.88}
                />
              </g>
            );
          })}

          {hoverIdx !== null && bars[hoverIdx] && (
            <line
              x1={idxToX(hoverIdx)}
              y1={PAD_Y}
              x2={idxToX(hoverIdx)}
              y2={H - PAD_Y}
              stroke="#38bdf8"
              strokeOpacity={0.45}
              strokeDasharray="3 3"
            />
          )}
        </svg>
      </div>
    </div>
  );
}
