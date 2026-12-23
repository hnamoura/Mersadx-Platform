"use client";

import * as React from "react";
import type { DomHeatmapRingBuffer } from "@/lib/dom-analytics";
import { useLocale } from "@/lib/locale";

interface DomHeatmapCanvasProps {
  bufferRef: React.MutableRefObject<DomHeatmapRingBuffer>;
  whaleMultiplier?: number;
  theme?: "dark" | "light";
  height?: number;
  symbol?: string;
}

export function DomHeatmapCanvas({
  bufferRef,
  whaleMultiplier = 4,
  theme = "dark",
  height = 68,
}: DomHeatmapCanvasProps) {
  const { tx } = useLocale();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const lastVersionRef = React.useRef<number>(-1);
  const priceRangeRef = React.useRef<{ minP: number; maxP: number }>({ minP: 0, maxP: 0 });
  const [hoverPrice, setHoverPrice] = React.useState<number | null>(null);

  const isLight = theme === "light";

  React.useEffect(() => {
    let active = true;
    let rafId: number | null = null;

    const renderFrame = () => {
      if (!active) return;
      const buf = bufferRef.current;
      if (buf && buf.version !== lastVersionRef.current) {
        lastVersionRef.current = buf.version;
        const canvas = canvasRef.current;
        const host = hostRef.current;
        if (canvas && host) {
          const width = Math.max(1, Math.floor(host.clientWidth));
          const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
          if (
            canvas.width !== Math.floor(width * dpr) ||
            canvas.height !== Math.floor(height * dpr)
          ) {
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
          }
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const snapshots = buf.getOrderedSnapshots();
            if (snapshots.length > 0) {
              let minP = Infinity;
              let maxP = -Infinity;
              let maxQty = 1e-9;

              for (const snap of snapshots) {
                for (const [p, q] of snap.bids) {
                  if (p < minP) minP = p;
                  if (p > maxP) maxP = p;
                  if (q > maxQty) maxQty = q;
                }
                for (const [p, q] of snap.asks) {
                  if (p < minP) minP = p;
                  if (p > maxP) maxP = p;
                  if (q > maxQty) maxQty = q;
                }
              }

              const span = Math.max(1e-9, maxP - minP);
              priceRangeRef.current = { minP, maxP };

              const cap = buf.capacity;
              const colW = width / cap;
              const xOffset = (cap - snapshots.length) * colW;
              const bandH = Math.max(2, height / 24);

              // Subtle mid-price path (no shadowBlur)
              for (let i = 0; i < snapshots.length; i++) {
                const snap = snapshots[i];
                const x = xOffset + i * colW;
                const drawW = Math.max(1, colW + 0.35);

                const allQtys = [
                  ...snap.bids.map((l) => l[1]),
                  ...snap.asks.map((l) => l[1]),
                ].sort((a, b) => a - b);
                const medianQty =
                  allQtys.length > 0 ? allQtys[Math.floor(allQtys.length / 2)] : 0;
                const whaleThresh = medianQty > 0 ? medianQty * whaleMultiplier : Infinity;

                for (const [p, q] of snap.bids) {
                  const y = height - ((p - minP) / span) * height;
                  const norm = Math.min(1, Math.sqrt(q / maxQty));
                  const isWhale = q >= whaleThresh && p * q >= 10_000;
                  ctx.fillStyle = isWhale
                    ? `rgba(245, 158, 11, ${Math.min(0.9, 0.35 + norm * 0.55)})`
                    : `rgba(16, 185, 129, ${Math.min(0.75, 0.1 + norm * 0.65)})`;
                  ctx.fillRect(x, y - bandH / 2, drawW, bandH);
                }

                for (const [p, q] of snap.asks) {
                  const y = height - ((p - minP) / span) * height;
                  const norm = Math.min(1, Math.sqrt(q / maxQty));
                  const isWhale = q >= whaleThresh && p * q >= 10_000;
                  ctx.fillStyle = isWhale
                    ? `rgba(245, 158, 11, ${Math.min(0.9, 0.35 + norm * 0.55)})`
                    : `rgba(244, 63, 94, ${Math.min(0.75, 0.1 + norm * 0.65)})`;
                  ctx.fillRect(x, y - bandH / 2, drawW, bandH);
                }
              }

              ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.65)" : "rgba(248, 250, 252, 0.6)";
              ctx.lineWidth = 1;
              ctx.beginPath();
              for (let i = 0; i < snapshots.length; i++) {
                const x = xOffset + (i + 0.5) * colW;
                const y = height - ((snapshots[i].midPrice - minP) / span) * height;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
          }
        }
      }

      if (typeof requestAnimationFrame !== "undefined") {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    const host = hostRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && host) {
      ro = new ResizeObserver(() => {
        lastVersionRef.current = -1;
      });
      ro.observe(host);
    }

    return () => {
      active = false;
      if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafId);
      }
      ro?.disconnect();
    };
  }, [bufferRef, whaleMultiplier, height, isLight]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    const { minP, maxP } = priceRangeRef.current;
    if (!host || maxP <= minP) return;
    const rect = host.getBoundingClientRect();
    const relY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const p = maxP - (relY / Math.max(1, rect.height)) * (maxP - minP);
    setHoverPrice(p);
  };

  return (
    <div
      ref={hostRef}
      data-testid="dom-heatmap-strip"
      className="relative w-full rounded-lg glass-surface border border-border/60 overflow-hidden"
      style={{ height }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverPrice(null)}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full pointer-events-none"
      />
      <div className="pointer-events-none absolute top-1 start-1.5 flex items-center gap-1.5 text-[9px] text-muted">
        <span className="font-sans font-semibold">{tx("خريطة العمق", "L2 Heatmap")}</span>
        <span dir="ltr" className="font-mono tabular-nums opacity-75">
          150s max
        </span>
      </div>
      {hoverPrice !== null && (
        <div
          dir="ltr"
          className="pointer-events-none absolute top-1 end-1.5 rounded px-1.5 py-0.5 text-[9px] font-mono tabular-nums bg-surface/90 text-text border border-border/60"
        >
          {hoverPrice >= 100 ? hoverPrice.toFixed(2) : hoverPrice.toFixed(4)}
        </div>
      )}
    </div>
  );
}
