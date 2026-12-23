"use client";

import * as React from "react";
import { useLocale } from "@/lib/locale";
import { isCryptoOrderflowSymbol } from "@/components/chart/chart-adapter-utils";
import {
  CRYPTO_ONLY_BADGE_AR,
  CRYPTO_ONLY_BADGE_EN,
  type BarStatsRow,
  type OrderflowHistoryProgress,
} from "@/lib/orderflow-types";
import { orderflowStreamManager } from "@/lib/orderflow-stream-manager";

interface ChartBarLike {
  timestamp: number;
  volume?: number;
  takerBuyVolume?: number;
  takerBuyBaseVolume?: number;
  tradesCount?: number;
}

interface BarStatsStripProps {
  chart: any;
  symbol: string;
  theme?: "dark" | "light";
  visible?: boolean;
  barsTick?: number;
}

export const BAR_STATS_ROW_HEIGHT = 24;
export const BAR_STATS_ROW_COUNT = 5;
export const BAR_STATS_LOOKBACK_HEIGHT = 28;
export const BAR_STATS_STRIP_HEIGHT =
  BAR_STATS_ROW_HEIGHT * BAR_STATS_ROW_COUNT + BAR_STATS_LOOKBACK_HEIGHT;
export const BAR_STATS_UNSUPPORTED_HEIGHT = 36;
const ROW_HEIGHT = BAR_STATS_ROW_HEIGHT;
const ROW_COUNT = BAR_STATS_ROW_COUNT;
const CANVAS_HEIGHT = BAR_STATS_ROW_HEIGHT * BAR_STATS_ROW_COUNT;
const STRIP_HEIGHT = BAR_STATS_STRIP_HEIGHT;
const LABEL_COL_WIDTH = 92;

const LOOKBACK_PRESETS: ReadonlyArray<{ key: "2h" | "6h" | "24h"; label: string; ms: number }> = [
  { key: "2h", label: "2h", ms: 2 * 60 * 60 * 1000 },
  { key: "6h", label: "6h", ms: 6 * 60 * 60 * 1000 },
  { key: "24h", label: "24h", ms: 24 * 60 * 60 * 1000 },
];

function formatCompactStat(val: number | undefined, signed = false): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "--";
  const abs = Math.abs(val);
  const sign = signed ? (val > 0 ? "+" : val < 0 ? "-" : "") : val < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}`;
  if (abs >= 1) return `${sign}${abs.toFixed(1)}`;
  return `${sign}${abs.toFixed(2)}`;
}

function toBarStatsRow(bar: ChartBarLike, isCryptoReal: boolean): BarStatsRow {
  const volume = Math.max(0, Number(bar.volume ?? 0));
  if (!isCryptoReal) {
    return { timestamp: bar.timestamp, volume, hasRealTakerData: false };
  }
  const rawTbv =
    typeof bar.takerBuyVolume === "number" && Number.isFinite(bar.takerBuyVolume)
      ? bar.takerBuyVolume
      : typeof bar.takerBuyBaseVolume === "number" && Number.isFinite(bar.takerBuyBaseVolume)
        ? bar.takerBuyBaseVolume
        : undefined;
  const hasRealTakerData = rawTbv !== undefined;
  const buyVol = hasRealTakerData ? Math.max(0, Math.min(volume, rawTbv)) : undefined;
  const sellVol = buyVol !== undefined ? Math.max(0, volume - buyVol) : undefined;
  const delta = buyVol !== undefined && sellVol !== undefined ? buyVol - sellVol : undefined;
  const tradesCount =
    typeof bar.tradesCount === "number" && Number.isFinite(bar.tradesCount)
      ? bar.tradesCount
      : undefined;

  return {
    timestamp: bar.timestamp,
    volume,
    buyVol,
    sellVol,
    delta,
    tradesCount,
    hasRealTakerData,
  };
}

export function BarStatsStrip({
  chart,
  symbol,
  theme = "dark",
  visible = true,
  barsTick = 0,
}: BarStatsStripProps) {
  const { dir, tx } = useLocale();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const lastHoverIdxRef = React.useRef<number>(-1);
  const barCoordsRef = React.useRef<Array<{ idx: number; x: number; row: BarStatsRow }>>([]);
  const streamUnsubRef = React.useRef<(() => void) | null>(null);
  const [hoverRow, setHoverRow] = React.useState<BarStatsRow | null>(null);
  const [historyProgress, setHistoryProgress] = React.useState<OrderflowHistoryProgress | null>(null);

  const isCryptoReal = React.useMemo(() => isCryptoOrderflowSymbol(symbol), [symbol]);
  const isLight = theme === "light";

  // Attach listener only when a shared stream channel already exists for this symbol
  // (avoids opening idle WebSockets when user hasn't requested history or orderflow).
  React.useEffect(() => {
    streamUnsubRef.current?.();
    streamUnsubRef.current = null;
    if (!visible || !isCryptoReal || !symbol) {
      setHistoryProgress(null);
      return;
    }
    const existing = orderflowStreamManager.getSnapshot(symbol);
    if (!existing) {
      setHistoryProgress(null);
      return;
    }
    setHistoryProgress(existing.historyProgress);
    const unsub = orderflowStreamManager.subscribe(symbol, {}, (snap) => {
      setHistoryProgress(snap.historyProgress);
    });
    streamUnsubRef.current = unsub;
    return () => {
      unsub();
      if (streamUnsubRef.current === unsub) {
        streamUnsubRef.current = null;
      }
    };
  }, [symbol, visible, isCryptoReal]);

  const handleRequestLookback = React.useCallback(
    (lookbackMs: number) => {
      if (!isCryptoReal || !symbol) return;
      if (!orderflowStreamManager.getSnapshot(symbol) && !streamUnsubRef.current) {
        const unsub = orderflowStreamManager.subscribe(symbol, {}, (snap) => {
          setHistoryProgress(snap.historyProgress);
        });
        streamUnsubRef.current = unsub;
      }
      void orderflowStreamManager.backfillHistoricalRange(symbol, { lookbackMs });
    },
    [isCryptoReal, symbol]
  );

  const handleCancelLookback = React.useCallback(() => {
    if (!symbol) return;
    orderflowStreamManager.cancelHistoricalBackfill(symbol);
  }, [symbol]);

  const drawStrip = React.useCallback(() => {
    if (!visible || !isCryptoReal || !chart) return;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    const width = Math.max(1, Math.floor(host.clientWidth));
    const height = CANVAS_HEIGHT;
    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const dataList = (typeof chart.getDataList === "function" ? chart.getDataList() : []) as ChartBarLike[];
    const range = typeof chart.getVisibleRange === "function" ? chart.getVisibleRange() : null;
    if (!dataList.length || !range) return;

    const from = Math.max(0, Math.floor(range.from ?? 0));
    const to = Math.min(dataList.length - 1, Math.ceil(range.to ?? dataList.length - 1));
    if (to < from) return;

    const coords: Array<{ idx: number; x: number; row: BarStatsRow }> = [];
    let maxVol = 1e-9;
    let maxAbsDelta = 1e-9;
    let maxTrades = 1;

    for (let i = from; i <= to; i++) {
      const px = chart.convertToPixel?.([{ dataIndex: i }], { paneId: "candle_pane" });
      const pt = Array.isArray(px) ? px[0] : px;
      const x = typeof pt?.x === "number" && Number.isFinite(pt.x) ? pt.x : NaN;
      if (!Number.isFinite(x)) continue;
      const row = toBarStatsRow(dataList[i], true);
      coords.push({ idx: i, x, row });
      if (row.volume > maxVol) maxVol = row.volume;
      if (typeof row.delta === "number" && Math.abs(row.delta) > maxAbsDelta) {
        maxAbsDelta = Math.abs(row.delta);
      }
      if (typeof row.tradesCount === "number" && row.tradesCount > maxTrades) {
        maxTrades = row.tradesCount;
      }
    }

    barCoordsRef.current = coords;
    if (coords.length === 0) return;

    const barWidth =
      coords.length >= 2
        ? Math.max(2, Math.abs(coords[1].x - coords[0].x))
        : Math.max(8, width / Math.max(1, to - from + 1));

    const gridColor = isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.06)";
    const textMuted = isLight ? "#475569" : "#94a3b8";
    const textUp = isLight ? "#059669" : "#34d399";
    const textDown = isLight ? "#e11d48" : "#fb7185";
    const isRtl = dir === "rtl";
    const clipX = isRtl ? 0 : LABEL_COL_WIDTH;
    const clipW = Math.max(0, width - LABEL_COL_WIDTH);

    // Clip canvas data region strictly outside the sticky label column (LTR & RTL parity)
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX, 0, clipW, height);
    ctx.clip();

    // Horizontal row dividers (no shadowBlur)
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let r = 1; r < ROW_COUNT; r++) {
      const y = r * ROW_HEIGHT + 0.5;
      ctx.beginPath();
      ctx.moveTo(clipX, y);
      ctx.lineTo(clipX + clipW, y);
      ctx.stroke();
    }

    ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const cellW = Math.max(1.5, barWidth - 1);
    const drawText = barWidth >= 34;
    const drawFullHeat = barWidth >= 14;

    for (const { x, row } of coords) {
      if (x + barWidth < clipX || x - barWidth > clipX + clipW) continue;
      const left = x - cellW / 2;

      const deltaAlpha =
        typeof row.delta === "number"
          ? Math.min(0.45, 0.08 + (Math.abs(row.delta) / maxAbsDelta) * 0.37)
          : 0;

      if (!drawFullHeat) {
        // Ultra-compact (<14px): Delta heat strip only
        if (typeof row.delta === "number") {
          ctx.fillStyle =
            row.delta >= 0
              ? `rgba(16, 185, 129, ${Math.max(0.18, deltaAlpha)})`
              : `rgba(244, 63, 94, ${Math.max(0.18, deltaAlpha)})`;
          ctx.fillRect(left, ROW_HEIGHT + 2, cellW, ROW_HEIGHT - 4);
        }
        continue;
      }

      // Row 0: Volume
      const volAlpha = Math.min(0.32, 0.05 + (row.volume / maxVol) * 0.27);
      ctx.fillStyle = isLight
        ? `rgba(100, 116, 139, ${volAlpha})`
        : `rgba(148, 163, 184, ${volAlpha})`;
      ctx.fillRect(left, 1, cellW, ROW_HEIGHT - 2);

      // Row 1: Delta
      if (typeof row.delta === "number") {
        ctx.fillStyle =
          row.delta >= 0
            ? `rgba(16, 185, 129, ${deltaAlpha})`
            : `rgba(244, 63, 94, ${deltaAlpha})`;
        ctx.fillRect(left, ROW_HEIGHT + 1, cellW, ROW_HEIGHT - 2);
      }

      // Row 2: Buy Vol
      if (typeof row.buyVol === "number") {
        const buyAlpha = Math.min(0.36, 0.05 + (row.buyVol / maxVol) * 0.31);
        ctx.fillStyle = `rgba(16, 185, 129, ${buyAlpha})`;
        ctx.fillRect(left, ROW_HEIGHT * 2 + 1, cellW, ROW_HEIGHT - 2);
      }

      // Row 3: Sell Vol
      if (typeof row.sellVol === "number") {
        const sellAlpha = Math.min(0.36, 0.05 + (row.sellVol / maxVol) * 0.31);
        ctx.fillStyle = `rgba(244, 63, 94, ${sellAlpha})`;
        ctx.fillRect(left, ROW_HEIGHT * 3 + 1, cellW, ROW_HEIGHT - 2);
      }

      // Row 4: Trades Count
      if (typeof row.tradesCount === "number") {
        const trAlpha = Math.min(0.3, 0.04 + (row.tradesCount / maxTrades) * 0.26);
        ctx.fillStyle = `rgba(56, 189, 248, ${trAlpha})`;
        ctx.fillRect(left, ROW_HEIGHT * 4 + 1, cellW, ROW_HEIGHT - 2);
      }

      if (drawText) {
        ctx.fillStyle = textMuted;
        ctx.fillText(formatCompactStat(row.volume), x, ROW_HEIGHT * 0.5);

        if (typeof row.delta === "number") {
          ctx.fillStyle = row.delta >= 0 ? textUp : textDown;
          ctx.fillText(formatCompactStat(row.delta, true), x, ROW_HEIGHT * 1.5);
        }

        if (typeof row.buyVol === "number") {
          ctx.fillStyle = textUp;
          ctx.fillText(formatCompactStat(row.buyVol), x, ROW_HEIGHT * 2.5);
        }

        if (typeof row.sellVol === "number") {
          ctx.fillStyle = textDown;
          ctx.fillText(formatCompactStat(row.sellVol), x, ROW_HEIGHT * 3.5);
        }

        if (typeof row.tradesCount === "number") {
          ctx.fillStyle = isLight ? "#0284c7" : "#38bdf8";
          ctx.fillText(formatCompactStat(row.tradesCount), x, ROW_HEIGHT * 4.5);
        }
      }
    }
    ctx.restore();
  }, [chart, dir, isCryptoReal, isLight, visible]);

  const scheduleDraw = React.useCallback(() => {
    if (rafRef.current !== null) return;
    if (typeof requestAnimationFrame === "undefined") {
      drawStrip();
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      drawStrip();
    });
  }, [drawStrip]);

  React.useEffect(() => {
    if (!visible || !isCryptoReal) return;
    scheduleDraw();

    const host = hostRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && host) {
      ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(host);
    }

    const actions = ["onVisibleRangeChange", "onZoom", "onScroll"];
    const subscribed: string[] = [];
    if (chart && typeof chart.subscribeAction === "function") {
      for (const act of actions) {
        try {
          chart.subscribeAction(act, scheduleDraw);
          subscribed.push(act);
        } catch {
          // ignore unsupported action name
        }
      }
    }

    return () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      ro?.disconnect();
      if (chart && typeof chart.unsubscribeAction === "function") {
        for (const act of subscribed) {
          try {
            chart.unsubscribeAction(act, scheduleDraw);
          } catch {
            // ignore
          }
        }
      }
    };
  }, [chart, visible, isCryptoReal, scheduleDraw, barsTick]);

  if (!visible) return null;

  if (!isCryptoReal) {
    return (
      <div
        data-testid="bar-stats-strip"
        className="glass-surface border-t border-border/70 h-9 px-3 flex items-center justify-between gap-2 text-[11px] shrink-0"
      >
        <span className="text-muted font-medium text-start">
          {tx("صف إحصائيات الشموع", "Bar Stats Strip")}
        </span>
        <span
          data-testid="bar-stats-crypto-only-badge"
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-amber-500/15 border border-amber-400/35 text-amber-400"
        >
          {tx(CRYPTO_ONLY_BADGE_AR, CRYPTO_ONLY_BADGE_EN)}
        </span>
      </div>
    );
  }

  const rows: Array<{
    key: string;
    labelAr: string;
    labelEn: string;
    value: string;
    colorClass: string;
  }> = [
    {
      key: "volume",
      labelAr: "الحجم",
      labelEn: "Volume",
      value: hoverRow ? formatCompactStat(hoverRow.volume) : "",
      colorClass: "text-text",
    },
    {
      key: "delta",
      labelAr: "الدلتا",
      labelEn: "Delta",
      value: hoverRow ? formatCompactStat(hoverRow.delta, true) : "",
      colorClass:
        hoverRow?.delta !== undefined
          ? hoverRow.delta >= 0
            ? "text-up"
            : "text-down"
          : "text-muted",
    },
    {
      key: "buy",
      labelAr: "شراء",
      labelEn: "Buy",
      value: hoverRow ? formatCompactStat(hoverRow.buyVol) : "",
      colorClass: "text-up",
    },
    {
      key: "sell",
      labelAr: "بيع",
      labelEn: "Sell",
      value: hoverRow ? formatCompactStat(hoverRow.sellVol) : "",
      colorClass: "text-down",
    },
    {
      key: "trades",
      labelAr: "الصفقات",
      labelEn: "Trades",
      value: hoverRow ? formatCompactStat(hoverRow.tradesCount) : "",
      colorClass: "text-sky-400",
    },
  ];

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    if (!host || barCoordsRef.current.length === 0) return;
    const rect = host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    let best = barCoordsRef.current[0];
    let bestDist = Math.abs(best.x - x);
    for (let i = 1; i < barCoordsRef.current.length; i++) {
      const cand = barCoordsRef.current[i];
      const d = Math.abs(cand.x - x);
      if (d < bestDist) {
        best = cand;
        bestDist = d;
      }
    }
    if (best.idx !== lastHoverIdxRef.current) {
      lastHoverIdxRef.current = best.idx;
      setHoverRow(best.row);
    }
  };

  const handleMouseLeave = () => {
    lastHoverIdxRef.current = -1;
    setHoverRow(null);
  };

  const showProgressPill =
    historyProgress !== null &&
    (historyProgress.active ||
      historyProgress.pagesFetched > 0 ||
      historyProgress.cancelled ||
      historyProgress.error !== null);

  return (
    <div
      data-testid="bar-stats-strip"
      className="bg-surface border-t border-border/80 relative flex flex-col shrink-0 select-none overflow-hidden"
      style={{ height: STRIP_HEIGHT }}
    >
      {/* Compact bilingual Crypto-only historical orderflow lookback bar (solid surface, zero backdrop-filter) */}
      <div
        data-testid="bar-stats-lookback-bar"
        className="flex items-center justify-between gap-2 px-2 bg-surface border-b border-border/60 shrink-0"
        style={{ height: BAR_STATS_LOOKBACK_HEIGHT }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-medium text-muted text-start shrink-0">
            {tx("السجل", "History")}
          </span>
          <div className="flex items-center gap-1">
            {LOOKBACK_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                data-testid={`bar-stats-lookback-${preset.key}`}
                disabled={Boolean(historyProgress?.active)}
                onClick={() => handleRequestLookback(preset.ms)}
                className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-semibold bg-surface-2 hover:bg-accent/20 text-text border border-border/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                dir="ltr"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          {showProgressPill && historyProgress && (
            <span
              data-testid="bar-stats-history-progress"
              dir="ltr"
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-mono tabular-nums bg-sky-500/12 border border-sky-400/30 text-sky-400 whitespace-nowrap"
            >
              {historyProgress.pagesFetched}/{historyProgress.maxPages} · {historyProgress.ticksLoaded}
            </span>
          )}
          {historyProgress?.cancelled && !historyProgress.active && (
            <span className="text-[10px] text-amber-400 shrink-0">
              {tx("ملغى", "Cancelled")}
            </span>
          )}
          {historyProgress?.error && !historyProgress.active && (
            <span className="text-[10px] text-down truncate max-w-[110px]" title={historyProgress.error}>
              {historyProgress.error}
            </span>
          )}
          {historyProgress?.active && (
            <button
              type="button"
              data-testid="bar-stats-history-cancel"
              onClick={handleCancelLookback}
              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-down/15 hover:bg-down/25 border border-down/40 text-down transition-colors shrink-0"
            >
              {tx("إلغاء", "Cancel")}
            </button>
          )}
        </div>
      </div>

      {/* Main 5-row aligned Canvas 2D stats grid + opaque sticky label column */}
      <div className="relative flex w-full overflow-hidden" style={{ height: CANVAS_HEIGHT }}>
        {/* Aligned Canvas 2D cells container (matches KLineCharts LTR x-axis coordinates) */}
        <div
          ref={hostRef}
          dir="ltr"
          className="relative flex-1 min-w-0 h-full overflow-hidden"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />
        </div>

        {/* Sticky inline-start label column with opaque solid surface (zero backdrop-filter) */}
        <div
          data-testid="bar-stats-label-col"
          className="absolute inset-y-0 start-0 z-10 flex flex-col bg-surface border-e border-border text-[10px] font-medium"
          style={{ width: LABEL_COL_WIDTH }}
        >
          {rows.map((r, idx) => (
            <div
              key={r.key}
              className={`flex items-center justify-between gap-1 px-2 text-start ${
                idx > 0 ? "border-t border-border/40" : ""
              }`}
              style={{ height: ROW_HEIGHT }}
            >
              <span className="text-muted truncate">{tx(r.labelAr, r.labelEn)}</span>
              {r.value && (
                <span
                  dir="ltr"
                  className={`font-mono tabular-nums text-[9.5px] font-semibold shrink-0 ${r.colorClass}`}
                >
                  {r.value}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
