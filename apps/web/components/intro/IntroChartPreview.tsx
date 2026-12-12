"use client";

import * as React from "react";
import Link from "next/link";
import { fetchIntroPreview, fetchUnifiedKlines, marketCandleToKline, type Kline } from "@/lib/market-data";
import { useLocale } from "@/lib/locale";
import { detectElliottWaves } from "@/lib/ai/elliott-engine";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { ArrowUpRight, Sparkles, Waves } from "lucide-react";

const PREVIEW_SYMBOLS = [
  { sym: "BTCUSDT", label: "BTC / USDT" },
  { sym: "ETHUSDT", label: "ETH / USDT" },
  { sym: "SOLUSDT", label: "SOL / USDT" },
  { sym: "BTC.D", label: "BTC.D %" },
  { sym: "TOTAL", label: "TOTAL" },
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
    symbol === "BTC.D"
      ? 57.4
      : symbol === "TOTAL"
        ? 3150
        : symbol === "ETHUSDT"
          ? 3420
          : symbol === "SOLUSDT"
            ? 218
            : symbol === "GC=F"
              ? 2680
              : symbol === "EURUSD=X"
                ? 1.084
                : 96200;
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
  livePrice,
  onSelectSymbol,
}: {
  symbol: string;
  livePrice?: number;
  onSelectSymbol: (sym: string) => void;
}) {
  const { tx } = useLocale();
  const [bars, setBars] = React.useState<Kline[]>(() => buildFallbackBars(symbol));
  const [loading, setLoading] = React.useState(true);
  const [showEma, setShowEma] = React.useState(true);
  const [showAiZones, setShowAiZones] = React.useState(true);
  const [showElliott, setShowElliott] = React.useState(true);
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

  // Apply real-time WebSocket live price onto active terminal candle
  const liveBars = React.useMemo(() => {
    if (!bars.length || typeof livePrice !== "number" || !Number.isFinite(livePrice) || livePrice <= 0) {
      return bars;
    }
    const last = bars[bars.length - 1];
    // Only merge live quote if within 25% sanity band of chart candle
    if (Math.abs(livePrice - last.close) / Math.max(1e-9, last.close) > 0.25) return bars;
    const nextLast: Kline = {
      ...last,
      close: livePrice,
      high: Math.max(last.high, livePrice),
      low: Math.min(last.low, livePrice),
    };
    return [...bars.slice(0, -1), nextLast];
  }, [bars, livePrice]);

  const W = 740;
  const H = 336;
  const PAD_L = 14;
  const PAD_R = 68;
  const PAD_T = 18;
  const PAD_B = 26;
  const usableW = W - PAD_L - PAD_R;
  const usableH = H - PAD_T - PAD_B;

  const {
    minP,
    maxP,
    maxVol,
    emaFast,
    emaSlow,
    supplyZone,
    demandZone,
    wavePoints,
  } = React.useMemo(() => {
    const closes = liveBars.map((b) => b.close);
    const lo = Math.min(...liveBars.map((b) => b.low));
    const hi = Math.max(...liveBars.map((b) => b.high));
    const pad = Math.max((hi - lo) * 0.1, lo * 0.001 || 0.0001);
    const minVal = lo - pad;
    const maxVal = hi + pad;
    const mVol = Math.max(1, ...liveBars.map((b) => b.volume || 0));
    const ef = computeEma(closes, 9);
    const es = computeEma(closes, 21);

    const midStart = Math.max(0, liveBars.length - 36);
    const midWindow = liveBars.slice(midStart);
    let swingHi = -Infinity;
    let swingHiIdx = midStart;
    let swingLo = Infinity;
    let swingLoIdx = midStart;
    midWindow.forEach((b, k) => {
      if (b.high > swingHi) {
        swingHi = b.high;
        swingHiIdx = midStart + k;
      }
      if (b.low < swingLo) {
        swingLo = b.low;
        swingLoIdx = midStart + k;
      }
    });
    const span = Math.max(swingHi - swingLo, pad);

    const ew = detectElliottWaves(
      liveBars.map((b) => ({
        timestamp: b.openTime,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }))
    );

    return {
      minP: minVal,
      maxP: maxVal,
      maxVol: mVol,
      emaFast: ef,
      emaSlow: es,
      supplyZone: { hi: swingHi, lo: swingHi - span * 0.12, startIdx: swingHiIdx },
      demandZone: { hi: swingLo + span * 0.12, lo: swingLo, startIdx: swingLoIdx },
      wavePoints: ew.primary?.points ?? [],
    };
  }, [liveBars]);

  const priceToY = (p: number) => {
    const span = Math.max(1e-9, maxP - minP);
    return PAD_T + (1 - (p - minP) / span) * usableH;
  };
  const idxToX = (i: number) => PAD_L + ((i + 0.5) / Math.max(1, liveBars.length)) * usableW;
  const candleW = Math.max(3.5, Math.min(9.5, usableW / Math.max(1, liveBars.length) - 2));

  const lastBar = liveBars[liveBars.length - 1];
  const firstBar = liveBars[0];
  const shownBar = hoverIdx !== null && liveBars[hoverIdx] ? liveBars[hoverIdx] : lastBar;
  const deltaPct =
    firstBar && lastBar && firstBar.open > 0
      ? ((lastBar.close - firstBar.open) / firstBar.open) * 100
      : 0;

  const formatPx = (v: number) => {
    if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
    if (v >= 10) return v.toFixed(2);
    return v.toFixed(4);
  };

  const emaFastPts = emaFast.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");
  const emaSlowPts = emaSlow.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");
  const wavePolyline = wavePoints
    .map((pt) => `${idxToX(pt.barIndex).toFixed(1)},${priceToY(pt.price).toFixed(1)}`)
    .join(" ");

  const lastY = lastBar ? priceToY(lastBar.close) : PAD_T + usableH / 2;
  const hoverX = hoverIdx !== null ? idxToX(hoverIdx) : null;
  const hoverY = shownBar ? priceToY(shownBar.close) : null;

  return (
    <div className="rounded-2xl border border-border liquid-panel shadow-2xl overflow-hidden">
      {/* Symbol & Layer Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border bg-surface/80">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
          {PREVIEW_SYMBOLS.map((item) => (
            <button
              key={item.sym}
              type="button"
              onClick={() => onSelectSymbol(item.sym)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold shrink-0 transition-all ${
                symbol === item.sym
                  ? "bg-accent text-white shadow-sm shadow-accent/30"
                  : "bg-surface-2/70 text-muted hover:text-text border border-border/60"
              }`}
            >
              <AssetIcon symbol={item.sym} size={15} />
              <span>{item.label}</span>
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
          <button
            type="button"
            onClick={() => setShowElliott((v) => !v)}
            className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${
              showElliott
                ? "border-violet-400/50 bg-violet-500/15 text-violet-300"
                : "border-border text-muted hover:text-text"
            }`}
          >
            <Waves className="w-3 h-3" />
            <span>{tx("إليوت", "Elliott")}</span>
          </button>
        </div>
      </div>

      {/* Live OHLC Telemetry Header */}
      <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-b border-border/50 bg-surface/40">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-bold text-text flex items-center gap-1.5">
            <AssetIcon symbol={symbol} size={18} />
            <span className="w-1.5 h-1.5 rounded-full bg-up animate-pulse" />
            {symbol} · 1H
          </span>
          {shownBar && (
            <span className="text-[11px] text-muted hidden sm:inline">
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
            className="inline-flex items-center gap-1 text-accent hover:underline font-sans font-semibold text-xs"
          >
            <span>{tx("فتح بالشارت الكامل", "Full Chart")}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div className="relative p-2 bg-bg/60">
        {loading && (
          <div className="absolute top-3 end-20 z-10 px-2 py-0.5 rounded-full bg-surface-2/90 border border-border text-[10px] text-muted">
            {tx("تحديث مباشر…", "Syncing live…")}
          </div>
        )}
        <svg
          key={symbol}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-60 sm:h-80 select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
            const idx = Math.floor(((relX - PAD_L) / usableW) * liveBars.length);
            if (idx >= 0 && idx < liveBars.length) setHoverIdx(idx);
          }}
        >
          {/* Horizontal gridlines + Y-axis price scale */}
          {[0.15, 0.38, 0.61, 0.84].map((t) => {
            const y = PAD_T + t * usableH;
            const pxVal = maxP - t * (maxP - minP);
            return (
              <g key={t}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={W - PAD_R}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.08}
                  strokeDasharray="4 4"
                />
                <text
                  x={W - PAD_R + 6}
                  y={y + 3}
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fill="var(--muted)"
                >
                  {formatPx(pxVal)}
                </text>
              </g>
            );
          })}

          {/* Bottom time ticks */}
          {[0.15, 0.45, 0.75, 0.95].map((t) => {
            const bi = Math.min(liveBars.length - 1, Math.floor(t * (liveBars.length - 1)));
            const bar = liveBars[bi];
            if (!bar) return null;
            const dt = new Date(bar.openTime);
            const label = `${String(dt.getUTCHours()).padStart(2, "0")}:00`;
            return (
              <text
                key={t}
                x={idxToX(bi)}
                y={H - 8}
                textAnchor="middle"
                fontSize="9"
                fontFamily="var(--font-mono)"
                fill="var(--muted)"
                opacity={0.75}
              >
                {label}
              </text>
            );
          })}

          {/* Subtle Volume Histogram (bottom 18%) */}
          {liveBars.map((b, i) => {
            const x = idxToX(i);
            const vh = ((b.volume || 0) / maxVol) * (usableH * 0.16);
            const isUp = b.close >= b.open;
            return (
              <rect
                key={`v-${i}`}
                x={x - candleW / 2}
                y={PAD_T + usableH - vh}
                width={candleW}
                height={Math.max(1, vh)}
                fill={isUp ? "var(--up)" : "var(--down)"}
                opacity={0.18}
              />
            );
          })}

          {/* Pivot-anchored Supply / Demand AI Zones */}
          {showAiZones && (
            <>
              <g>
                <rect
                  x={idxToX(supplyZone.startIdx)}
                  y={priceToY(supplyZone.hi)}
                  width={Math.max(40, W - PAD_R - idxToX(supplyZone.startIdx))}
                  height={Math.max(6, priceToY(supplyZone.lo) - priceToY(supplyZone.hi))}
                  fill="var(--down)"
                  fillOpacity={0.11}
                  stroke="var(--down)"
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
                <text
                  x={idxToX(supplyZone.startIdx) + 5}
                  y={priceToY(supplyZone.hi) + 11}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  fill="var(--down)"
                >
                  SUPPLY / OB
                </text>
              </g>
              <g>
                <rect
                  x={idxToX(demandZone.startIdx)}
                  y={priceToY(demandZone.hi)}
                  width={Math.max(40, W - PAD_R - idxToX(demandZone.startIdx))}
                  height={Math.max(6, priceToY(demandZone.lo) - priceToY(demandZone.hi))}
                  fill="var(--up)"
                  fillOpacity={0.11}
                  stroke="var(--up)"
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
                <text
                  x={idxToX(demandZone.startIdx) + 5}
                  y={priceToY(demandZone.lo) - 4}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  fill="var(--up)"
                >
                  DEMAND / OB
                </text>
              </g>
            </>
          )}

          {/* EMAs */}
          {showEma && emaSlow.length > 1 && (
            <polyline fill="none" stroke="#f59e0b" strokeWidth={1.5} points={emaSlowPts} opacity={0.85} />
          )}
          {showEma && emaFast.length > 1 && (
            <polyline fill="none" stroke="#38bdf8" strokeWidth={1.8} points={emaFastPts} opacity={0.95} />
          )}

          {/* Candlesticks */}
          {liveBars.map((b, i) => {
            const x = idxToX(i);
            const yH = priceToY(b.high);
            const yL = priceToY(b.low);
            const yO = priceToY(b.open);
            const yC = priceToY(b.close);
            const up = b.close >= b.open;
            const col = up ? "var(--up)" : "var(--down)";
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
                  opacity={hoverIdx === i ? 1 : 0.9}
                />
              </g>
            );
          })}

          {/* Auto Elliott Wave Overlay */}
          {showElliott && wavePoints.length >= 2 && (
            <g>
              <polyline
                fill="none"
                stroke="#8b5cf6"
                strokeWidth={2}
                strokeLinejoin="round"
                points={wavePolyline}
                opacity={0.92}
              />
              {wavePoints.map((pt, wi) => {
                const cx = idxToX(pt.barIndex);
                const cy = priceToY(pt.price);
                const isHigh = pt.kind === "high";
                return (
                  <g key={`ew-${wi}`}>
                    <circle cx={cx} cy={cy} r={3.5} fill="#8b5cf6" />
                    <rect
                      x={cx - 9}
                      y={isHigh ? cy - 21 : cy + 6}
                      width={18}
                      height={14}
                      rx={3}
                      fill="#7c3aed"
                    />
                    <text
                      x={cx}
                      y={isHigh ? cy - 11 : cy + 16}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                      fill="#ffffff"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Live Horizontal Price Line & Right-Axis Pill */}
          {lastBar && (
            <g>
              <line
                x1={PAD_L}
                y1={lastY}
                x2={W - PAD_R}
                y2={lastY}
                stroke={lastBar.close >= lastBar.open ? "var(--up)" : "var(--down)"}
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.7}
              />
              <rect
                x={W - PAD_R + 2}
                y={lastY - 9}
                width={62}
                height={18}
                rx={4}
                fill={lastBar.close >= lastBar.open ? "var(--up)" : "var(--down)"}
              />
              <text
                x={W - PAD_R + 33}
                y={lastY + 3}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="var(--font-mono)"
                fill="#ffffff"
              >
                {formatPx(lastBar.close)}
              </text>
            </g>
          )}

          {/* Interactive Dual Crosshair + Floating OHLC Tooltip */}
          {hoverIdx !== null && hoverX !== null && hoverY !== null && shownBar && (
            <g>
              <line
                x1={hoverX}
                y1={PAD_T}
                x2={hoverX}
                y2={H - PAD_B}
                stroke="#38bdf8"
                strokeOpacity={0.5}
                strokeDasharray="3 3"
              />
              <line
                x1={PAD_L}
                y1={hoverY}
                x2={W - PAD_R}
                y2={hoverY}
                stroke="#38bdf8"
                strokeOpacity={0.4}
                strokeDasharray="3 3"
              />
              <circle cx={hoverX} cy={hoverY} r={3.5} fill="#38bdf8" />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
