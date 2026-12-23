"use client";

import * as React from "react";
import { parseSymbolDescriptor, formatAssetPrice } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import { formatAIPrice } from "@/lib/ai/format";
import { useChartStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import { Activity, BookOpen, RefreshCw } from "lucide-react";
import {
  MAX_DOM_SNAPSHOTS,
  DomHeatmapRingBuffer,
  buildDomSnapshot,
  computeDomImbalance,
  detectWhaleWalls,
  formatCompactNotionalUsd,
} from "@/lib/dom-analytics";
import { DomHeatmapCanvas } from "@/components/chart/DomHeatmapCanvas";
import { AssetIcon } from "@/components/ui/AssetIcon";
import {
  CRYPTO_ONLY_BADGE_AR,
  CRYPTO_ONLY_BADGE_EN,
} from "@/lib/orderflow-types";

interface BookLevel {
  price: number;
  qty: number;
  total: number;
}

interface TradePrint {
  id: number | string;
  price: number;
  qty: number;
  time: number;
  isBuyerMaker: boolean;
}

interface OrderBookTapeProps {
  symbol: string;
  compact?: boolean;
  maxLevels?: number;
}

function resolveBinanceSpotPair(rawSymbol: string): string | null {
  const desc = parseSymbolDescriptor(rawSymbol);
  if (desc.assetClass !== "crypto" || desc.isCryptoIndex) return null;
  const cleaned = desc.symbolWithoutPrefix.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!cleaned) return null;
  if (cleaned.endsWith("USDT") || cleaned.endsWith("USDC") || cleaned.endsWith("BTC") || cleaned.endsWith("ETH")) {
    return cleaned;
  }
  return `${desc.base}USDT`;
}

export function OrderBookTape({ symbol, compact = false, maxLevels = 12 }: OrderBookTapeProps) {
  const { tx } = useLocale();
  const { placePaperOrder, theme } = useChartStore();
  const { add: addToast } = useToast();
  const [subTab, setSubTab] = React.useState<"book" | "tape" | "both">(compact ? "book" : "both");
  const [domNotionalUsd, setDomNotionalUsd] = React.useState<number>(500);
  const [whaleMultiplier, setWhaleMultiplier] = React.useState<number>(4);
  const [showHeatmap, setShowHeatmap] = React.useState<boolean>(true);
  const [asks, setAsks] = React.useState<BookLevel[]>([]);
  const [bids, setBids] = React.useState<BookLevel[]>([]);
  const [trades, setTrades] = React.useState<TradePrint[]>([]);
  const [status, setStatus] = React.useState<"idle" | "live" | "unsupported" | "error">("idle");
  const heatmapBufferRef = React.useRef<DomHeatmapRingBuffer>(
    new DomHeatmapRingBuffer(MAX_DOM_SNAPSHOTS)
  );

  // Hydrate whale wall multiplier strictly inside useEffect (zero SSR mismatch)
  React.useEffect(() => {
    try {
      const savedMult = Number(window.localStorage.getItem("mersadx:domWhaleMult"));
      if ([2.5, 4, 6].includes(savedMult)) {
        setWhaleMultiplier(savedMult);
      }
      const savedHeat = window.localStorage.getItem("mersadx:domShowHeatmap");
      if (savedHeat === "0" || savedHeat === "false") {
        setShowHeatmap(false);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSetWhaleMultiplier = (mult: number) => {
    setWhaleMultiplier(mult);
    try {
      window.localStorage.setItem("mersadx:domWhaleMult", String(mult));
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleHeatmap = () => {
    setShowHeatmap((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("mersadx:domShowHeatmap", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const spotPair = React.useMemo(() => resolveBinanceSpotPair(symbol), [symbol]);

  const applyDepth = React.useCallback(
    (rawAsks: Array<[string, string]>, rawBids: Array<[string, string]>) => {
      const snap = buildDomSnapshot(rawAsks, rawBids, Date.now());
      if (snap) {
        heatmapBufferRef.current.push(snap);
      }

      const slicedAsks = rawAsks
        .slice(0, maxLevels)
        .map(([p, q]) => ({ price: Number(p), qty: Number(q), total: 0 }))
        .filter((r) => Number.isFinite(r.price) && r.qty > 0);
      let cumAsk = 0;
      for (const a of slicedAsks) {
        cumAsk += a.qty;
        a.total = cumAsk;
      }

      const slicedBids = rawBids
        .slice(0, maxLevels)
        .map(([p, q]) => ({ price: Number(p), qty: Number(q), total: 0 }))
        .filter((r) => Number.isFinite(r.price) && r.qty > 0);
      let cumBid = 0;
      for (const b of slicedBids) {
        cumBid += b.qty;
        b.total = cumBid;
      }

      setAsks(slicedAsks.reverse());
      setBids(slicedBids);
    },
    [maxLevels]
  );

  React.useEffect(() => {
    heatmapBufferRef.current.clear();
    if (!spotPair) {
      setStatus("unsupported");
      setAsks([]);
      setBids([]);
      setTrades([]);
      return;
    }

    let active = true;
    setStatus("idle");

    // 1) Initial keyless REST snapshot (data-api.binance.vision)
    void Promise.allSettled([
      fetch(`https://data-api.binance.vision/api/v3/depth?symbol=${encodeURIComponent(spotPair)}&limit=${maxLevels}`).then((r) =>
        r.ok ? r.json() : null
      ),
      fetch(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${encodeURIComponent(spotPair)}&limit=24`).then((r) =>
        r.ok ? r.json() : null
      ),
    ]).then(([depthRes, tradesRes]) => {
      if (!active) return;
      if (depthRes.status === "fulfilled" && depthRes.value?.asks && depthRes.value?.bids) {
        applyDepth(depthRes.value.asks, depthRes.value.bids);
        setStatus("live");
      }
      if (tradesRes.status === "fulfilled" && Array.isArray(tradesRes.value)) {
        const mapped = tradesRes.value
          .slice(-24)
          .reverse()
          .map((t: any) => ({
            id: t.a ?? `${t.T}-${t.p}`,
            price: Number(t.p),
            qty: Number(t.q),
            time: Number(t.T || Date.now()),
            isBuyerMaker: Boolean(t.m),
          }));
        setTrades(mapped);
      }
    });

    // 2) Live keyless WS stream (throttled every 150ms for smooth rendering)
    const lower = spotPair.toLowerCase();
    let pendingDepth: { asks: Array<[string, string]>; bids: Array<[string, string]> } | null = null;
    const pendingTrades: TradePrint[] = [];
    let flushTimer: ReturnType<typeof setInterval> | null = null;
    let ws: WebSocket | null = null;

    if (typeof WebSocket !== "undefined") {
      try {
        ws = new WebSocket(
          `wss://data-stream.binance.vision/stream?streams=${lower}@depth20@100ms/${lower}@aggTrade`
        );
        ws.onmessage = (ev) => {
          if (!active) return;
          try {
            const msg = JSON.parse(String(ev.data || "{}"));
            const streamName = String(msg?.stream || "");
            const d = msg?.data;
            if (!d) return;
            if (streamName.endsWith("@depth20@100ms") && Array.isArray(d.asks) && Array.isArray(d.bids)) {
              pendingDepth = { asks: d.asks, bids: d.bids };
              setStatus("live");
            } else if (streamName.endsWith("@aggTrade") && d.p) {
              pendingTrades.unshift({
                id: d.a ?? `${d.T}-${Math.random()}`,
                price: Number(d.p),
                qty: Number(d.q),
                time: Number(d.T || Date.now()),
                isBuyerMaker: Boolean(d.m),
              });
              if (pendingTrades.length > 30) pendingTrades.length = 30;
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onerror = () => {
          if (active && asks.length === 0) setStatus("error");
        };
        flushTimer = setInterval(() => {
          if (!active) return;
          if (pendingDepth) {
            const nextD = pendingDepth;
            pendingDepth = null;
            applyDepth(nextD.asks, nextD.bids);
          }
          if (pendingTrades.length > 0) {
            const incoming = pendingTrades.splice(0, pendingTrades.length);
            setTrades((prev) => [...incoming, ...prev].slice(0, 32));
          }
        }, 100);
      } catch {
        setStatus("error");
      }
    }

    return () => {
      active = false;
      if (flushTimer) clearInterval(flushTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotPair, maxLevels, applyDepth]);

  const bestAsk = asks.length > 0 ? asks[asks.length - 1].price : 0;
  const bestBid = bids.length > 0 ? bids[0].price : 0;
  const midPrice = bestAsk > 0 && bestBid > 0 ? (bestAsk + bestBid) / 2 : bestAsk || bestBid;
  const spread = bestAsk > 0 && bestBid > 0 ? Math.max(0, bestAsk - bestBid) : 0;
  const spreadPct = bestAsk > 0 ? (spread / bestAsk) * 100 : 0;
  const maxAskTot = Math.max(1e-9, ...asks.map((a) => a.total));
  const maxBidTot = Math.max(1e-9, ...bids.map((b) => b.total));

  const domAsks = React.useMemo(
    () => detectWhaleWalls(asks, whaleMultiplier),
    [asks, whaleMultiplier]
  );
  const domBids = React.useMemo(
    () => detectWhaleWalls(bids, whaleMultiplier),
    [bids, whaleMultiplier]
  );
  const imbalance = React.useMemo(
    () =>
      computeDomImbalance(
        bids.map((b) => [b.price, b.qty]),
        asks.map((a) => [a.price, a.qty])
      ),
    [bids, asks]
  );

  const handleDomClickOrder = (side: "buy" | "sell", price: number) => {
    if (!Number.isFinite(price) || price <= 0) return;
    const qty = Number((domNotionalUsd / price).toFixed(price >= 100 ? 4 : 2));
    placePaperOrder({
      symbol,
      side,
      orderType: "limit",
      qty: Math.max(0.0001, qty),
      marketPrice: midPrice > 0 ? midPrice : price,
      limitPrice: price,
      note: "DOM Click Limit",
    });
    addToast({
      title: side === "buy" ? tx("أمر شراء معلق (DOM)", "DOM Limit Buy") : tx("أمر بيع معلق (DOM)", "DOM Limit Sell"),
      description: `${symbol} @ ${formatAssetPrice(price, symbol)} ($${domNotionalUsd})`,
      type: side === "buy" ? "success" : "info",
      duration: 2400,
    });
  };

  if (status === "unsupported") {
    return (
      <div className="p-4 text-xs text-muted space-y-2 text-center">
        <BookOpen className="w-5 h-5 mx-auto text-muted/70" />
        <div className="font-semibold text-text">{tx("دفتر الأوامر وصفقات السوق (DOM)", "Order Book & Trades Tape")}</div>
        <div>
          <span
            data-testid="dom-crypto-only-badge"
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-amber-500/15 border border-amber-400/35 text-amber-400"
          >
            {tx(CRYPTO_ONLY_BADGE_AR, CRYPTO_ONLY_BADGE_EN)}
          </span>
        </div>
        <p className="leading-relaxed">
          {tx(
            "بث دفتر الأوامر المباشر متاح مجاناً لأزواج العملات الرقمية الفورية (مثل BTCUSDT / ETHUSDT).",
            "Live Level-2 order book & trades tape is available through a keyless stream for spot crypto pairs (e.g. BTCUSDT, ETHUSDT)."
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full text-xs">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3 py-2 border-b border-border/70 glass-surface shrink-0">
        <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              status === "live" ? "bg-up animate-pulse" : status === "error" ? "bg-down" : "bg-amber-400"
            }`}
          />
          <AssetIcon symbol={symbol} size={16} />
          <span className="font-semibold text-text font-mono whitespace-nowrap shrink-0">{spotPair}</span>
          <span className="text-muted text-[11px] whitespace-nowrap shrink-0">{status === "live" ? tx("مباشر", "Live") : tx("جاري الاتصال", "Connecting")}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
          <button
            type="button"
            data-testid="dom-heatmap-toggle"
            aria-pressed={showHeatmap}
            onClick={handleToggleHeatmap}
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              showHeatmap ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
            }`}
          >
            {tx("خريطة العمق", "Heatmap")}
          </button>
          {compact && (
            <div className="flex items-center rounded border border-border bg-surface p-0.5 gap-0.5 shrink-0 whitespace-nowrap">
              <button
                type="button"
                onClick={() => setSubTab("book")}
                className={`px-2 py-0.5 rounded text-xs whitespace-nowrap ${
                  subTab === "book" ? "bg-accent text-white font-semibold" : "text-muted hover:text-text"
                }`}
              >
                {tx("العمق", "Book")}
              </button>
              <button
                type="button"
                onClick={() => setSubTab("tape")}
                className={`px-2 py-0.5 rounded text-xs whitespace-nowrap ${
                  subTab === "tape" ? "bg-accent text-white font-semibold" : "text-muted hover:text-text"
                }`}
              >
                {tx("الصفقات", "Tape")}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className={`flex-1 min-h-0 overflow-y-auto ${!compact ? "grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x rtl:md:divide-x-reverse divide-border" : ""}`}>
        {(subTab === "book" || subTab === "both") && (
          <div className={`${compact ? "px-0.5 py-1.5" : "p-2"} space-y-1.5 font-mono`}>
            {/* Depth Imbalance Gauge */}
            <div data-testid="dom-imbalance-gauge" className="space-y-1 font-sans">
              <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums">
                <span className="text-up">
                  {tx(`شراء ${imbalance.bidPct.toFixed(0)}%`, `Bid ${imbalance.bidPct.toFixed(0)}%`)}
                </span>
                <span className="text-down">
                  {tx(`بيع ${imbalance.askPct.toFixed(0)}%`, `Ask ${imbalance.askPct.toFixed(0)}%`)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-surface-2">
                <div
                  className="bg-up transition-all duration-150"
                  style={{ width: `${imbalance.bidPct.toFixed(1)}%` }}
                />
                <div
                  className="bg-down transition-all duration-150"
                  style={{ width: `${imbalance.askPct.toFixed(1)}%` }}
                />
              </div>
            </div>

            {/* Collapsible Rolling L2 Liquidity Heatmap (reuses same depth20@100ms WS) */}
            {showHeatmap && (
              <DomHeatmapCanvas
                bufferRef={heatmapBufferRef}
                whaleMultiplier={whaleMultiplier}
                theme={theme}
                height={64}
                symbol={symbol}
              />
            )}

            <div className="flex items-center justify-between gap-1 pb-0.5 font-sans flex-wrap">
              <div className="flex items-center gap-0.5">
                <span className="text-[10px] text-muted me-0.5">{tx("حوت", "Whale")}:</span>
                {[2.5, 4, 6].map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    data-testid={`dom-whale-${mult}`}
                    onClick={() => handleSetWhaleMultiplier(mult)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums transition-colors ${
                      whaleMultiplier === mult
                        ? "glass-chip-active"
                        : "glass-chip text-muted hover:text-text"
                    }`}
                  >
                    {mult}×
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5">
                {[250, 500, 1000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDomNotionalUsd(amt)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                      domNotionalUsd === amt
                        ? "border-accent bg-accent text-white"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    ${amt === 1000 ? "1k" : amt}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] gap-x-2 text-muted text-[11px] px-0.5 pb-1 border-b border-border/50 font-sans">
              <span>{tx("السعر", "Price")}</span>
              <span className="text-end">{tx("الكمية", "Size")}</span>
              <span className="text-end">{tx("التراكمي", "Total")}</span>
            </div>
            {domAsks.length === 0 && (
              <div className="py-6 text-center text-muted font-sans flex items-center justify-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>{tx("تحميل دفتر الأوامر…", "Loading depth…")}</span>
              </div>
            )}
            <div className="space-y-0.5">
              {domAsks.map((lvl, idx) => {
                const wPct = Math.min(100, (lvl.total / maxAskTot) * 100);
                const compactNotional = formatCompactNotionalUsd(lvl.notionalUsd);
                return (
                  <button
                    key={`a-${idx}`}
                    type="button"
                    dir="ltr"
                    data-whale-wall={lvl.isWhaleWall ? "true" : undefined}
                    onClick={() => handleDomClickOrder("sell", lvl.price)}
                    title={
                      lvl.isWhaleWall
                        ? tx(
                            `أمر بيع معلق @ ${lvl.price} • جدار حوت ${compactNotional}`,
                            `Place Limit Sell @ ${lvl.price} • Whale Wall ${compactNotional}`
                          )
                        : tx(`أمر بيع معلق @ ${lvl.price}`, `Place Limit Sell @ ${lvl.price}`)
                    }
                    className={`w-full text-start relative grid grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] gap-x-2 items-center min-h-[22px] px-0.5 py-0.5 text-[11px] rounded overflow-hidden hover:bg-down/15 transition-colors cursor-pointer group tabular-nums ${
                      lvl.isWhaleWall ? "border-s-2 border-amber-400 bg-amber-500/12" : ""
                    }`}
                  >
                    <div
                      className="absolute inset-y-0 end-0 bg-down/15 pointer-events-none"
                      style={{ width: `${wPct.toFixed(1)}%` }}
                    />
                    <span className="relative z-[1] min-w-0 overflow-hidden pe-1.5 text-down group-hover:underline inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="whitespace-nowrap shrink-0 tabular-nums">{formatAIPrice(lvl.price, symbol)}</span>
                      {lvl.isWhaleWall && (
                        <span
                          data-testid="dom-whale-badge"
                          aria-label={tx(`جدار حوت ${compactNotional}`, `Whale wall ${compactNotional}`)}
                          className={`inline-flex items-center shrink-0 whitespace-nowrap leading-none text-[9.5px] px-1 py-px rounded font-sans font-semibold tabular-nums border ${
                            theme === "light"
                              ? "bg-amber-500/18 text-amber-700 border-amber-500/40"
                              : "bg-amber-500/22 text-amber-300 border-amber-400/35"
                          }`}
                        >
                          {compactNotional}
                        </span>
                      )}
                    </span>
                    <span className="relative z-[1] shrink-0 ps-1 text-end text-text tabular-nums whitespace-nowrap">{lvl.qty.toFixed(lvl.qty >= 10 ? 2 : 4)}</span>
                    <span className="relative z-[1] shrink-0 ps-1 text-end text-muted tabular-nums whitespace-nowrap">{lvl.total.toFixed(lvl.total >= 10 ? 2 : 3)}</span>
                  </button>
                );
              })}
            </div>

            {spread > 0 && (
              <div dir="ltr" className="my-1 px-2 py-1 rounded bg-surface-2/80 border border-border/60 flex items-center justify-between text-xs tabular-nums">
                <span className="text-muted font-sans">{tx("الفارق السعري", "Spread")}</span>
                <span className="font-semibold text-text">
                  {formatAIPrice(spread, symbol)} ({spreadPct.toFixed(3)}%)
                </span>
              </div>
            )}

            <div className="space-y-0.5">
              {domBids.map((lvl, idx) => {
                const wPct = Math.min(100, (lvl.total / maxBidTot) * 100);
                const compactNotional = formatCompactNotionalUsd(lvl.notionalUsd);
                return (
                  <button
                    key={`b-${idx}`}
                    type="button"
                    dir="ltr"
                    data-whale-wall={lvl.isWhaleWall ? "true" : undefined}
                    onClick={() => handleDomClickOrder("buy", lvl.price)}
                    title={
                      lvl.isWhaleWall
                        ? tx(
                            `أمر شراء معلق @ ${lvl.price} • جدار حوت ${compactNotional}`,
                            `Place Limit Buy @ ${lvl.price} • Whale Wall ${compactNotional}`
                          )
                        : tx(`أمر شراء معلق @ ${lvl.price}`, `Place Limit Buy @ ${lvl.price}`)
                    }
                    className={`w-full text-start relative grid grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] gap-x-2 items-center min-h-[22px] px-0.5 py-0.5 text-[11px] rounded overflow-hidden hover:bg-up/15 transition-colors cursor-pointer group tabular-nums ${
                      lvl.isWhaleWall ? "border-s-2 border-amber-400 bg-amber-500/12" : ""
                    }`}
                  >
                    <div
                      className="absolute inset-y-0 end-0 bg-up/15 pointer-events-none"
                      style={{ width: `${wPct.toFixed(1)}%` }}
                    />
                    <span className="relative z-[1] min-w-0 overflow-hidden pe-1.5 text-up group-hover:underline inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="whitespace-nowrap shrink-0 tabular-nums">{formatAIPrice(lvl.price, symbol)}</span>
                      {lvl.isWhaleWall && (
                        <span
                          data-testid="dom-whale-badge"
                          aria-label={tx(`جدار حوت ${compactNotional}`, `Whale wall ${compactNotional}`)}
                          className={`inline-flex items-center shrink-0 whitespace-nowrap leading-none text-[9.5px] px-1 py-px rounded font-sans font-semibold tabular-nums border ${
                            theme === "light"
                              ? "bg-amber-500/18 text-amber-700 border-amber-500/40"
                              : "bg-amber-500/22 text-amber-300 border-amber-400/35"
                          }`}
                        >
                          {compactNotional}
                        </span>
                      )}
                    </span>
                    <span className="relative z-[1] shrink-0 ps-1 text-end text-text tabular-nums whitespace-nowrap">{lvl.qty.toFixed(lvl.qty >= 10 ? 2 : 4)}</span>
                    <span className="relative z-[1] shrink-0 ps-1 text-end text-muted tabular-nums whitespace-nowrap">{lvl.total.toFixed(lvl.total >= 10 ? 2 : 3)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(subTab === "tape" || subTab === "both") && (
          <div className="p-2 space-y-1 font-mono">
            <div className="flex items-center justify-between text-muted text-xs pb-1 border-b border-border/50 font-sans">
              <span className="inline-flex items-center gap-1 font-semibold text-text">
                <Activity className="w-3.5 h-3.5 text-accent" />
                {tx("سجل الصفقات اللحظية", "Trades Tape")}
              </span>
              <span>{tx("الوقت", "Time")}</span>
            </div>
            {trades.length === 0 ? (
              <div className="py-6 text-center text-muted font-sans">{tx("بانتظار الصفقات المباشرة…", "Waiting for live prints…")}</div>
            ) : (
              <div className="space-y-0.5">
                {trades.slice(0, maxLevels * 2).map((tr) => {
                  const buySide = !tr.isBuyerMaker;
                  return (
                    <div key={tr.id} dir="ltr" className="grid grid-cols-3 items-center px-1 py-0.5 rounded hover:bg-surface-2/60">
                      <span className={buySide ? "text-up" : "text-down"}>{formatAIPrice(tr.price, symbol)}</span>
                      <span className="text-end text-text">{tr.qty.toFixed(tr.qty >= 10 ? 2 : 4)}</span>
                      <span className="text-end text-muted">
                        {new Date(tr.time).toLocaleTimeString("en-GB", { hour12: false })}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
