"use client";

import * as React from "react";
import Link from "next/link";
import { fetchIntroPreview, fetchUnifiedKlines, marketCandleToKline, type Kline } from "@/lib/market-data";
import { useLocale } from "@/lib/locale";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { Activity, ArrowUpRight, Layers, Sparkles, Waves } from "lucide-react";

const PREVIEW_SYMBOLS = [
  { sym: "BTCUSDT", label: "BTC / USDT" },
  { sym: "ETHUSDT", label: "ETH / USDT" },
  { sym: "SOLUSDT", label: "SOL / USDT" },
  { sym: "BTC.D", label: "BTC.D %" },
  { sym: "TOTAL", label: "TOTAL" },
  { sym: "GC=F", label: "GOLD" },
  { sym: "EURUSD=X", label: "EUR / USD" },
];

const PREVIEW_TIMEFRAMES = ["15m", "1h", "4h", "1d"] as const;
type PreviewTf = (typeof PREVIEW_TIMEFRAMES)[number];

function computeEma(vals: number[], period: number): number[] {
  if (!vals.length) return [];
  const k = 2 / (period + 1);
  const out = [vals[0]];
  for (let i = 1; i < vals.length; i++) {
    out.push(vals[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function buildFallbackBars(symbol: string, tf: PreviewTf = "1h"): Kline[] {
  const base =
    symbol === "BTC.D"
      ? 57.4
      : symbol === "TOTAL"
        ? 3150
        : symbol === "ETHUSDT"
          ? 3420
          : symbol === "SOLUSDT"
            ? 218
            : symbol === "BNBUSDT"
              ? 645
              : symbol === "GC=F"
                ? 2680
                : symbol === "EURUSD=X"
                  ? 1.084
                  : 96200;
  const tfStepMs =
    tf === "15m" ? 900_000 : tf === "4h" ? 14_400_000 : tf === "1d" ? 86_400_000 : 3_600_000;
  const step = base * 0.0045;
  const now = Math.floor(Date.now() / tfStepMs) * tfStepMs;
  const rows: Kline[] = [];
  let px = base * 0.962;
  for (let i = 0; i < 56; i++) {
    const wave =
      Math.sin(i * 0.38) * step * 1.45 +
      Math.cos(i * 0.16) * step * 0.9 +
      step * 0.12;
    const open = px;
    const close = Number((open + wave).toPrecision(6));
    const high = Number((Math.max(open, close) + step * 0.65).toPrecision(6));
    const low = Number((Math.min(open, close) - step * 0.55).toPrecision(6));
    const vol = 1200 + (i % 7) * 280;
    rows.push({
      openTime: now - (55 - i) * tfStepMs,
      open,
      high,
      low,
      close,
      volume: vol,
      closeTime: now - (54 - i) * tfStepMs,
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
  const { tx, locale } = useLocale();
  const [timeframe, setTimeframe] = React.useState<PreviewTf>("1h");
  const [bars, setBars] = React.useState<Kline[]>(() => buildFallbackBars(symbol, "1h"));
  const [loading, setLoading] = React.useState(true);
  const [showEma, setShowEma] = React.useState(true);
  const [showAiZones, setShowAiZones] = React.useState(true);
  const [showSmc, setShowSmc] = React.useState(false);
  const [showElliott, setShowElliott] = React.useState(true);
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);

  // Direct sub-second Binance @aggTrade live stream for crypto pairs (throttled for 0 UI jank)
  const [streamPrice, setStreamPrice] = React.useState<number | null>(null);
  const [tickPulse, setTickPulse] = React.useState<"up" | "down" | null>(null);
  const [buyFlowPct, setBuyFlowPct] = React.useState<number | null>(null);
  const prevStreamRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    setStreamPrice(null);
    setTickPulse(null);
    setBuyFlowPct(null);
    prevStreamRef.current = null;

    if (typeof WebSocket === "undefined") return;
    const isCryptoPair = /^[A-Z0-9]{2,12}USDT$/i.test(symbol);
    if (!isCryptoPair) return;

    let ws: WebSocket | null = null;
    let closed = false;
    let pulseTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingPrice: number | null = null;
    let pendingRatio: number | null = null;
    const recentBuys: number[] = [];

    const flushTick = () => {
      flushTimer = null;
      if (closed || pendingPrice === null) return;
      const px = pendingPrice;
      const prev = prevStreamRef.current;
      if (prev !== null && prev !== px) {
        setTickPulse(px > prev ? "up" : "down");
        if (pulseTimer) clearTimeout(pulseTimer);
        pulseTimer = setTimeout(() => {
          if (!closed) setTickPulse(null);
        }, 280);
      }
      prevStreamRef.current = px;
      setStreamPrice(px);
      if (pendingRatio !== null) setBuyFlowPct(pendingRatio);
    };

    try {
      ws = new WebSocket(`wss://data-stream.binance.vision/ws/${symbol.toLowerCase()}@aggTrade`);
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { p?: string; m?: boolean };
          const px = Number(msg.p);
          if (!Number.isFinite(px) || px <= 0) return;
          recentBuys.push(msg.m ? 0 : 1);
          if (recentBuys.length > 25) recentBuys.shift();
          pendingPrice = px;
          pendingRatio = Math.round(
            (recentBuys.reduce((a, b) => a + b, 0) / recentBuys.length) * 100
          );
          if (!flushTimer) {
            flushTimer = setTimeout(flushTick, 150);
          }
        } catch {
          // ignore malformed tick frames
        }
      };
    } catch {
      ws = null;
    }

    return () => {
      closed = true;
      if (pulseTimer) clearTimeout(pulseTimer);
      if (flushTimer) clearTimeout(flushTimer);
      try {
        ws?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [symbol]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setHoverIdx(null);
    setBars(buildFallbackBars(symbol, timeframe));
    const loadPreview = async () => {
      try {
        if (typeof fetchIntroPreview === "function") {
          const prev = await fetchIntroPreview(symbol, timeframe);
          if (active && prev?.candles && prev.candles.length >= 16) {
            setBars(prev.candles.slice(-60).map(marketCandleToKline));
            return;
          }
        }
        if (typeof fetchUnifiedKlines === "function") {
          const res = await fetchUnifiedKlines(symbol, timeframe, 72);
          if (active && res.klines.length >= 16) {
            setBars(res.klines.slice(-60));
            return;
          }
        }
        if (active) setBars(buildFallbackBars(symbol, timeframe));
      } catch {
        if (active) setBars(buildFallbackBars(symbol, timeframe));
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadPreview();
    return () => {
      active = false;
    };
  }, [symbol, timeframe]);

  // Apply real-time WebSocket live price (stream @aggTrade preferred over miniTicker)
  const effectiveLivePrice = streamPrice ?? livePrice;
  const liveBars = React.useMemo(() => {
    if (
      !bars.length ||
      typeof effectiveLivePrice !== "number" ||
      !Number.isFinite(effectiveLivePrice) ||
      effectiveLivePrice <= 0
    ) {
      return bars;
    }
    const last = bars[bars.length - 1];
    if (Math.abs(effectiveLivePrice - last.close) / Math.max(1e-9, last.close) > 0.25) {
      return bars;
    }
    const nextLast: Kline = {
      ...last,
      close: effectiveLivePrice,
      high: Math.max(last.high, effectiveLivePrice),
      low: Math.min(last.low, effectiveLivePrice),
    };
    return [...bars.slice(0, -1), nextLast];
  }, [bars, effectiveLivePrice]);

  const W = 740;
  const H = 342;
  const PAD_L = 14;
  const PAD_R = 70;
  const PAD_T = 20;
  const PAD_B = 26;
  const usableW = W - PAD_L - PAD_R;
  const usableH = H - PAD_T - PAD_B;

  const { ictZones, smcZones, smcBreaks, elliottPayload } = React.useMemo(() => {
    const simple = bars.map((b) => ({
      timestamp: b.openTime,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
    const ict = analyzeChartLocally(simple, "ict", symbol, timeframe);
    const smc = analyzeChartLocally(simple, "smc", symbol, timeframe);
    const elliott = analyzeChartLocally(simple, "elliott", symbol, timeframe);
    return {
      ictZones: ict.zones.slice(0, 2),
      smcZones: smc.zones.slice(0, 2),
      smcBreaks: smc.structureBreaks.slice(-3),
      elliottPayload: elliott,
    };
  }, [bars, symbol, timeframe]);

  const {
    minP,
    maxP,
    maxVol,
    emaFast,
    emaSlow,
    candleFlowPct,
  } = React.useMemo(() => {
    const closes = liveBars.map((b) => b.close);
    const lo = Math.min(...liveBars.map((b) => b.low));
    const hi = Math.max(...liveBars.map((b) => b.high));
    const pad = Math.max((hi - lo) * 0.11, lo * 0.001 || 0.0001);
    const minVal = lo - pad;
    const maxVal = hi + pad;
    const mVol = Math.max(1, ...liveBars.map((b) => b.volume || 0));
    const ef = computeEma(closes, 9);
    const es = computeEma(closes, 21);

    let bullVol = 0;
    let totalVol = 0;
    for (const b of liveBars.slice(-24)) {
      const v = Math.max(1, b.volume || 1);
      totalVol += v;
      if (b.close >= b.open) bullVol += v;
    }
    const flowRatio = Math.min(82, Math.max(18, Math.round((bullVol / Math.max(1, totalVol)) * 100)));

    return {
      minP: minVal,
      maxP: maxVal,
      maxVol: mVol,
      emaFast: ef,
      emaSlow: es,
      candleFlowPct: flowRatio,
    };
  }, [liveBars]);

  const effectiveBuyFlowPct = buyFlowPct ?? candleFlowPct;

  const priceToY = (p: number) => {
    const span = Math.max(1e-9, maxP - minP);
    return PAD_T + (1 - (p - minP) / span) * usableH;
  };
  const idxToX = (i: number) => PAD_L + ((i + 0.5) / Math.max(1, liveBars.length)) * usableW;
  const tsToX = (ts: number) => {
    const idx = liveBars.findIndex((b) => b.openTime >= ts);
    return idx >= 0 ? idxToX(idx) : idxToX(0);
  };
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

  const wavePoints = elliottPayload.primaryWave?.points ?? [];
  const waveRulesPassed =
    elliottPayload.primaryWave?.cardinalRules.filter((r) => r.passed).length ?? 0;
  const waveRulesTotal = elliottPayload.primaryWave?.cardinalRules.length ?? 0;
  const waveInvalidation = elliottPayload.primaryWave?.invalidationPrice ?? null;

  const emaFastPts = emaFast.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");
  const emaSlowPts = emaSlow.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(" ");
  const wavePolyline = wavePoints
    .map((pt) => `${idxToX(pt.barIndex).toFixed(1)},${priceToY(pt.price).toFixed(1)}`)
    .join(" ");

  const lastY = lastBar ? priceToY(lastBar.close) : PAD_T + usableH / 2;
  const hoverX = hoverIdx !== null ? idxToX(hoverIdx) : null;
  const hoverY = shownBar ? priceToY(shownBar.close) : null;

  const activeFlashCls =
    tickPulse === "up"
      ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
      : tickPulse === "down"
        ? "bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40"
        : "bg-surface-2/80 text-text border-border/70";

  const updateHoverFromPointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
    const idx = Math.floor(((relX - PAD_L) / usableW) * liveBars.length);
    if (idx >= 0 && idx < liveBars.length) setHoverIdx(idx);
  };

  return (
    <div className="rounded-2xl border border-border liquid-panel shadow-2xl overflow-hidden">
      {/* Top Toolbar: Terminal Chrome + Quick Symbols + AI Method Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border bg-surface/85">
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

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            className={`px-2 py-1 rounded-md border transition-colors ${
              showEma
                ? "border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-sky-400"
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
            onClick={() => setShowSmc((v) => !v)}
            className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${
              showSmc
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-border text-muted hover:text-text"
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>SMC</span>
          </button>
          <button
            type="button"
            onClick={() => setShowElliott((v) => !v)}
            className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${
              showElliott
                ? "border-violet-500/50 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                : "border-border text-muted hover:text-text"
            }`}
          >
            <Waves className="w-3 h-3" />
            <span>{tx("إليوت", "Elliott")}</span>
          </button>
        </div>
      </div>

      {/* Live OHLC + Timeframe Telemetry Header */}
      <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-b border-border/50 bg-surface/40">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-bold text-text flex items-center gap-1.5">
            <AssetIcon symbol={symbol} size={18} />
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-up opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-up" />
            </span>
            <span>
              {symbol} · {timeframe.toUpperCase()}
            </span>
          </span>

          {lastBar && (
            <span
              dir="ltr"
              className={`px-2 py-0.5 rounded border text-[11px] font-bold transition-colors ${activeFlashCls}`}
            >
              {formatPx(lastBar.close)}
            </span>
          )}

          {shownBar && (
            <span dir="ltr" className="text-[11px] text-muted hidden sm:inline">
              O <span className="text-text">{formatPx(shownBar.open)}</span> · H{" "}
              <span className="text-up">{formatPx(shownBar.high)}</span> · L{" "}
              <span className="text-down">{formatPx(shownBar.low)}</span> · C{" "}
              <span className="text-text font-semibold">{formatPx(shownBar.close)}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Interactive Timeframe Pills */}
          <div className="flex items-center rounded-md border border-border/70 bg-bg/50 p-0.5 text-[10px]">
            {PREVIEW_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-1.5 py-0.5 rounded uppercase transition-colors ${
                  timeframe === tf
                    ? "bg-accent text-white font-semibold"
                    : "text-muted hover:text-text"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <span dir="ltr" className={deltaPct >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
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

      {/* Interactive SVG Chart Stage */}
      <div className="relative p-2 bg-bg/65">
        {loading && (
          <div className="absolute top-3 end-20 z-10 px-2.5 py-0.5 rounded-full bg-surface-2/90 border border-border text-[10px] text-muted">
            {tx("تحديث مباشر…", "Syncing live…")}
          </div>
        )}

        {/* Active Elliott Wave Rule Pill */}
        {showElliott && waveRulesTotal > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 absolute top-3 start-3 z-10 px-2.5 py-1 rounded-lg bg-surface/85 backdrop-blur border border-violet-500/35 text-[10px] font-mono">
            <Waves className="w-3 h-3 text-violet-500 dark:text-violet-400" />
            <span className="text-violet-700 dark:text-violet-300 font-semibold">
              {elliottPayload.primaryWave?.activeWave}
            </span>
            <span className="text-up">
              {waveRulesPassed}/{waveRulesTotal} {tx("قواعد", "Rules")}
            </span>
          </div>
        )}

        {/* Floating Interactive OHLC Tooltip Card on Pointer/Touch Hover */}
        {hoverIdx !== null && shownBar && (
          <div
            dir={locale === "ar" ? "rtl" : "ltr"}
            className={`pointer-events-none absolute top-3 z-20 rounded-xl border border-border/90 bg-surface/92 backdrop-blur-md px-2.5 py-1.5 text-[10px] font-mono shadow-lg space-y-0.5 ${
              hoverIdx > liveBars.length * 0.55 ? "start-3" : "end-20"
            }`}
          >
            <div className="text-[9px] text-muted">
              {new Date(shownBar.openTime).toISOString().slice(0, 16).replace("T", " ")} UTC
            </div>
            <div dir="ltr" className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
              <span className="text-muted">O: <strong className="text-text">{formatPx(shownBar.open)}</strong></span>
              <span className="text-muted">H: <strong className="text-up">{formatPx(shownBar.high)}</strong></span>
              <span className="text-muted">L: <strong className="text-down">{formatPx(shownBar.low)}</strong></span>
              <span className="text-muted">C: <strong className="text-text">{formatPx(shownBar.close)}</strong></span>
            </div>
          </div>
        )}

        <svg
          key={`${symbol}-${timeframe}`}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-64 sm:h-80 select-none touch-pan-y"
          onPointerLeave={() => setHoverIdx(null)}
          onPointerMove={(e) => updateHoverFromPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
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
            const label =
              timeframe === "1d"
                ? `${String(dt.getUTCMonth() + 1).padStart(2, "0")}/${String(dt.getUTCDate()).padStart(2, "0")}`
                : `${String(dt.getUTCHours()).padStart(2, "0")}:00`;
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

          {/* Volume Histogram */}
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

          {/* AI Zones Layer (ICT FVG / OTE from algorithmic engine) */}
          {showAiZones &&
            ictZones.map((z, idx) => {
              const xStart = tsToX(z.time_start);
              const w = Math.max(44, W - PAD_R - xStart);
              const yTop = priceToY(z.price_high);
              const yBot = priceToY(z.price_low);
              const rectH = Math.max(8, yBot - yTop);
              const col = z.color || "#a855f7";
              return (
                <g key={z.id || idx}>
                  <rect
                    x={xStart}
                    y={yTop}
                    width={w}
                    height={rectH}
                    fill={col}
                    fillOpacity={0.09}
                    stroke={col}
                    strokeOpacity={0.45}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={W - PAD_R - 6}
                    y={yTop + 10}
                    textAnchor="end"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                    fill={col}
                  >
                    {z.type} · {z.status === "fresh" ? "FRESH" : "TESTED"}
                  </text>
                </g>
              );
            })}

          {/* SMC Order Blocks + BOS / CHoCH Breaks Layer */}
          {showSmc && (
            <g>
              {smcZones.map((z, idx) => {
                const xStart = tsToX(z.time_start);
                const w = Math.max(44, W - PAD_R - xStart);
                const yTop = priceToY(z.price_high);
                const yBot = priceToY(z.price_low);
                const col = z.color || "#22c55e";
                return (
                  <g key={`smc-z-${idx}`}>
                    <rect
                      x={xStart}
                      y={yTop}
                      width={w}
                      height={Math.max(7, yBot - yTop)}
                      fill={col}
                      fillOpacity={0.08}
                      stroke={col}
                      strokeOpacity={0.5}
                    />
                    <text
                      x={xStart + 5}
                      y={yTop + 10}
                      fontSize="8.5"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                      fill={col}
                    >
                      OB
                    </text>
                  </g>
                );
              })}
              {smcBreaks.map((brk) => {
                const x1 = tsToX(brk.fromTime);
                const x2 = tsToX(brk.toTime);
                const y = priceToY(brk.price);
                const col = brk.direction === "bullish" ? "#22c55e" : "#ef4444";
                return (
                  <g key={brk.id}>
                    <line
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      stroke={col}
                      strokeWidth={1.2}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={(x1 + x2) / 2}
                      y={brk.direction === "bullish" ? y - 4 : y + 10}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                      fill={col}
                    >
                      {brk.kind}
                    </text>
                  </g>
                );
              })}
            </g>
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

          {/* Animated Algorithmic Elliott Wave Overlay + Invalidation */}
          {showElliott && wavePoints.length >= 2 && (
            <g>
              {waveInvalidation && waveInvalidation >= minP && waveInvalidation <= maxP && (
                <g>
                  <line
                    x1={PAD_L}
                    y1={priceToY(waveInvalidation)}
                    x2={W - PAD_R}
                    y2={priceToY(waveInvalidation)}
                    stroke="#ef4444"
                    strokeOpacity={0.65}
                    strokeWidth={1}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={W - PAD_R - 6}
                    y={priceToY(waveInvalidation) - 4}
                    textAnchor="end"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                    fill="#ef4444"
                  >
                    INV {formatPx(waveInvalidation)}
                  </text>
                </g>
              )}
              <polyline
                fill="none"
                stroke="#8b5cf6"
                strokeWidth={2.1}
                strokeLinejoin="round"
                points={wavePolyline}
                className="mx-wave-draw"
                opacity={0.95}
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

          {/* Live Price Line & Pulsing Beacon */}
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
              <circle
                cx={idxToX(liveBars.length - 1)}
                cy={lastY}
                r={5.5}
                fill={lastBar.close >= lastBar.open ? "var(--up)" : "var(--down)"}
                opacity={0.28}
              />
              <circle
                cx={idxToX(liveBars.length - 1)}
                cy={lastY}
                r={2.8}
                fill={lastBar.close >= lastBar.open ? "var(--up)" : "var(--down)"}
              />
              <rect
                x={W - PAD_R + 2}
                y={lastY - 9}
                width={64}
                height={18}
                rx={4}
                fill={lastBar.close >= lastBar.open ? "var(--up)" : "var(--down)"}
              />
              <text
                x={W - PAD_R + 34}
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

          {/* Dual Crosshair */}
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

      {/* Live Orderflow Aggressor Meter Footer */}
      <div className="px-3.5 py-2 border-t border-border/60 bg-surface/50 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
        <div className="flex items-center gap-2 text-muted">
          <Activity className="w-3.5 h-3.5 text-accent" />
          <span>{tx("توازن التدفق اللحظي", "Live Orderflow Pulse")}</span>
        </div>
        <div className="flex items-center gap-2 flex-1 max-w-xs">
          <span className="text-up font-semibold">{effectiveBuyFlowPct}% {tx("شراء", "BUY")}</span>
          <div className="flex-1 h-1.5 rounded-full bg-rose-500/35 overflow-hidden">
            <div
              className="h-full bg-up transition-all duration-300"
              style={{ width: `${effectiveBuyFlowPct}%` }}
            />
          </div>
          <span className="text-down font-semibold">{100 - effectiveBuyFlowPct}% {tx("بيع", "SELL")}</span>
        </div>
      </div>
    </div>
  );
}
