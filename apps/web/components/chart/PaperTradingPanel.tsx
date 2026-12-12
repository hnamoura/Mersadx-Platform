"use client";

import * as React from "react";
import { useChartStore, type PaperTerminalTab } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchMarketQuotes } from "@/lib/market-data";
import { detectAssetClass, formatAssetPrice, isDelayedSymbol, type NonCryptoAssetClass } from "@mersadx/shared";
import {
  calcOrderSizing,
  calcUnrealizedPnl,
  calcPaperStats,
  runMonteCarlo,
  runWhatIfGrid,
  type PaperOrderSide,
  type PaperOrderType,
  type SizingMode,
} from "@/lib/paper-trading";
import {
  ChevronUp,
  ChevronDown,
  Settings,
  Wallet,
  RotateCcw,
  Download,
  TrendingUp,
  Info,
} from "lucide-react";

export const PaperTradingPanel: React.FC<{ livePriceHint?: number }> = ({ livePriceHint }) => {
  const {
    symbol,
    paperTerminalOpen,
    setPaperTerminalOpen,
    paperTerminalTab,
    setPaperTerminalTab,
    quickTradeVisible,
    setQuickTradeVisible,
    paperAccount,
    paperOrders,
    placePaperOrder,
    updatePaperOrder,
    closePaperOrder,
    partialClosePaperOrder,
    cancelPaperOrder,
    resetPaperAccount,
    evaluatePaperTick,
    chartActionsRef,
  } = useChartStore();
  const { tx } = useLocale();
  const { tickers } = useBinanceTickers();

  const [height, setHeight] = React.useState(258);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const settingsRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [settingsOpen]);

  // Order ticket inputs
  const [side, setSide] = React.useState<PaperOrderSide>("buy");
  const [orderType, setOrderType] = React.useState<PaperOrderType>("market");
  const [sizingMode, setSizingMode] = React.useState<SizingMode>("risk_pct");
  const [riskPct, setRiskPct] = React.useState("1");
  const [fixedQty, setFixedQty] = React.useState("1");
  const [limitPrice, setLimitPrice] = React.useState("");
  const [slInput, setSlInput] = React.useState("");
  const [tpInput, setTpInput] = React.useState("");
  const [trailingStop, setTrailingStop] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [showMcGrid, setShowMcGrid] = React.useState(false);
  const [delayedMap, setDelayedMap] = React.useState<Record<string, number>>({});

  React.useEffect(() => {
    const delayedClasses = Array.from(
      new Set(
        paperOrders
          .filter((o) => (o.status === "open" || o.status === "pending") && isDelayedSymbol(o.symbol))
          .map((o) => detectAssetClass(o.symbol))
          .filter((cls): cls is NonCryptoAssetClass => cls !== "crypto")
      )
    );
    if (delayedClasses.length === 0) return;
    let active = true;
    const pollDelayed = async () => {
      const next: Record<string, number> = {};
      for (const cls of delayedClasses) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            if (Number.isFinite(q.price) && q.price > 0) next[q.symbol] = q.price;
          }
        } catch {
          // ignore offline proxy
        }
      }
      if (active && Object.keys(next).length > 0) {
        setDelayedMap((prev) => ({ ...prev, ...next }));
      }
    };
    void pollDelayed();
    const id = setInterval(() => void pollDelayed(), 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [paperOrders]);

  const tickerMap = React.useMemo(() => {
    const map: Record<string, number> = { ...delayedMap };
    for (const t of tickers) map[t.symbol] = t.lastPrice;
    return map;
  }, [tickers, delayedMap]);

  const activeLivePrice = React.useMemo(() => {
    const fromTick = tickerMap[symbol];
    if (fromTick && Number.isFinite(fromTick) && fromTick > 0) return fromTick;
    if (livePriceHint && Number.isFinite(livePriceHint) && livePriceHint > 0) return livePriceHint;
    const snap = chartActionsRef.current?.getSnapshot?.()?.bars;
    if (snap && snap.length > 0) return snap[snap.length - 1].close;
    return 0;
  }, [tickerMap, symbol, livePriceHint, chartActionsRef]);

  // Evaluate live open & pending paper orders against incoming ticks
  React.useEffect(() => {
    for (const o of paperOrders) {
      if (o.status !== "open" && o.status !== "pending") continue;
      const px = o.symbol === symbol ? activeLivePrice : tickerMap[o.symbol];
      if (px && px > 0) {
        evaluatePaperTick(o.symbol, px);
      }
    }
  }, [tickers, activeLivePrice, symbol, paperOrders, tickerMap, evaluatePaperTick]);

  // Pre-seed sensible default SL / TP (1% stop, 2:1 RR target) when switching symbol cleanly
  React.useEffect(() => {
    if (activeLivePrice <= 0) return;
    if (!limitPrice) {
      setLimitPrice(formatAssetPrice(activeLivePrice, symbol).replace(/,/g, ""));
    }
    if (!slInput && !tpInput) {
      const dec = activeLivePrice < 2 ? 4 : activeLivePrice < 200 ? 2 : 2;
      const defaultSl = side === "buy" ? activeLivePrice * 0.99 : activeLivePrice * 1.01;
      const defaultTp = side === "buy" ? activeLivePrice * 1.02 : activeLivePrice * 0.98;
      setSlInput(defaultSl.toFixed(dec));
      setTpInput(defaultTp.toFixed(dec));
    }
  }, [symbol, activeLivePrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const openOrders = React.useMemo(() => paperOrders.filter((o) => o.status === "open"), [paperOrders]);
  const pendingOrders = React.useMemo(() => paperOrders.filter((o) => o.status === "pending"), [paperOrders]);
  const closedOrders = React.useMemo(() => paperOrders.filter((o) => o.status === "closed"), [paperOrders]);

  const totalOpenPnl = React.useMemo(() => {
    return openOrders.reduce((sum, o) => {
      const px = o.symbol === symbol ? activeLivePrice : tickerMap[o.symbol] ?? o.entryPrice;
      return sum + calcUnrealizedPnl(o, px);
    }, 0);
  }, [openOrders, symbol, activeLivePrice, tickerMap]);

  const equity = paperAccount.balance + totalOpenPnl;
  const netPct = paperAccount.initialBalance > 0
    ? ((equity - paperAccount.initialBalance) / paperAccount.initialBalance) * 100
    : 0;

  const entryRef = orderType === "market" ? activeLivePrice : Number(limitPrice) || activeLivePrice;
  const parsedSl = slInput ? Number(slInput) : undefined;
  const parsedTp = tpInput ? Number(tpInput) : undefined;

  const sizing = React.useMemo(
    () =>
      calcOrderSizing({
        balance: paperAccount.balance,
        entryPrice: entryRef,
        sl: parsedSl,
        tp: parsedTp,
        side,
        sizingMode,
        riskPct: Number(riskPct),
        fixedQty: Number(fixedQty),
      }),
    [paperAccount.balance, entryRef, parsedSl, parsedTp, side, sizingMode, riskPct, fixedQty]
  );

  const stats = React.useMemo(
    () => calcPaperStats(paperOrders, paperAccount.initialBalance),
    [paperOrders, paperAccount.initialBalance]
  );
  const mc = React.useMemo(
    () => (showMcGrid ? runMonteCarlo(closedOrders, paperAccount.initialBalance) : null),
    [showMcGrid, closedOrders, paperAccount.initialBalance]
  );
  const whatIf = React.useMemo(() => (showMcGrid ? runWhatIfGrid(closedOrders) : []), [showMcGrid, closedOrders]);

  const applyRR = (ratio: number) => {
    if (entryRef <= 0) return;
    const dec = entryRef < 2 ? 4 : 2;
    let slVal = parsedSl;
    if (!slVal || slVal <= 0 || (side === "buy" ? slVal >= entryRef : slVal <= entryRef)) {
      slVal = side === "buy" ? entryRef * 0.99 : entryRef * 1.01;
      setSlInput(slVal.toFixed(dec));
    }
    const dist = Math.abs(entryRef - slVal);
    const tpVal = side === "buy" ? entryRef + dist * ratio : Math.max(0.0001, entryRef - dist * ratio);
    setTpInput(tpVal.toFixed(dec));
  };

  const handleSideSwitch = (nextSide: PaperOrderSide) => {
    setSide(nextSide);
    if (entryRef > 0) {
      const dec = entryRef < 2 ? 4 : 2;
      const dist = parsedSl && parsedSl > 0 ? Math.abs(entryRef - parsedSl) : entryRef * 0.01;
      const ratio = sizing.rr > 0 ? sizing.rr : 2;
      setSlInput((nextSide === "buy" ? entryRef - dist : entryRef + dist).toFixed(dec));
      setTpInput((nextSide === "buy" ? entryRef + dist * ratio : Math.max(0.0001, entryRef - dist * ratio)).toFixed(dec));
    }
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (entryRef <= 0 || sizing.qty <= 0) return;
    const id = placePaperOrder({
      symbol,
      side,
      orderType,
      qty: Number(sizing.qty.toFixed(entryRef > 100 ? 4 : 2)),
      marketPrice: activeLivePrice || entryRef,
      limitPrice: orderType === "market" ? undefined : entryRef,
      sl: parsedSl,
      tp: parsedTp,
      trailingStop,
      note,
    });
    if (id) {
      setNote("");
      setPaperTerminalTab(orderType === "market" ? "open" : "pending");
    }
  };

  const exportHistoryCsv = () => {
    if (closedOrders.length === 0) return;
    const header = "Symbol,Side,Qty,Entry,Exit,PnL,R,Note,ClosedAt\n";
    const body = closedOrders
      .map(
        (o) =>
          `${o.symbol},${o.side},${o.qty},${o.entryPrice},${o.exitPrice ?? ""},${(o.realizedPnl ?? 0).toFixed(2)},${o.rMultiple ?? ""},\"${(o.note ?? "").replace(/"/g, "'")}\",${o.closedAt ? new Date(o.closedAt).toISOString() : ""}`
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mersadx-paper-history-${symbol}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startDragResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(440, Math.max(190, startH + (startY - ev.clientY)));
      setHeight(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const TABS: Array<{ id: PaperTerminalTab; ar: string; en: string; count?: number }> = [
    { id: "order", ar: "صفقة جديدة", en: "New Order" },
    { id: "open", ar: "مفتوحة", en: "Open", count: openOrders.length },
    { id: "pending", ar: "أوامر معلقة", en: "Pending", count: pendingOrders.length },
    { id: "history", ar: "السجل", en: "History", count: closedOrders.length },
    { id: "stats", ar: "الإحصائيات", en: "Statistics" },
  ];

  return (
    <section
      className="border-t border-border liquid-glass text-text shrink-0 z-20 relative select-none"
      aria-label={tx("التداول التجريبي", "Paper Trading Terminal")}
    >
      {paperTerminalOpen && (
        <div
          onMouseDown={startDragResize}
          className="h-1 w-full cursor-row-resize hover:bg-accent/50 transition-colors"
          title={tx("اسحب لتغيير الارتفاع", "Drag to resize")}
        />
      )}

      {/* Header Strip */}
      <div className="h-9 px-3 flex items-center justify-between gap-2 bg-surface-2/60 border-b border-border/60 relative">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setPaperTerminalOpen(!paperTerminalOpen)}
            className="flex items-center gap-1.5 text-xs font-semibold text-text hover:text-accent transition-colors"
          >
            {paperTerminalOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            <Wallet className="w-3.5 h-3.5 text-accent" />
            <span>{tx("التداول التجريبي", "Paper Trading")}</span>
          </button>

          <div className="flex items-center gap-1 ms-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPaperTerminalTab(t.id);
                  if (!paperTerminalOpen) setPaperTerminalOpen(true);
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors flex items-center gap-1 ${
                  paperTerminalTab === t.id && paperTerminalOpen
                    ? "bg-accent/15 text-accent border border-accent/40"
                    : "text-muted hover:text-text"
                }`}
              >
                <span>{tx(t.ar, t.en)}</span>
                {typeof t.count === "number" && t.count > 0 && (
                  <span className="px-1 rounded-full bg-surface text-[10px] font-mono text-text border border-border">
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Account Strip + Settings */}
        <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
          <span className="text-muted hidden sm:inline">
            {tx("الرصيد", "Balance")}{" "}
            <strong dir="ltr" className="text-text">${paperAccount.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span className="text-muted">
            {tx("القيمة", "Equity")}{" "}
            <strong dir="ltr" className="text-text">${equity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span className="text-muted hidden md:inline">
            {tx("مفتوح", "Open")}{" "}
            <strong dir="ltr" className={totalOpenPnl >= 0 ? "text-up" : "text-down"}>
              {totalOpenPnl >= 0 ? "+" : ""}${totalOpenPnl.toFixed(2)}
            </strong>
          </span>
          <span className={netPct >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
            {tx("الصافي", "Net")}{" "}
            <strong dir="ltr">{netPct >= 0 ? "+" : ""}{netPct.toFixed(2)}%</strong>
          </span>
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((p) => !p)}
              className="p-1 rounded border border-border bg-surface text-muted hover:text-text"
              title={tx("إعدادات الحساب التجريبي", "Paper account settings")}
              aria-label={tx("إعدادات الحساب التجريبي", "Paper account settings")}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            {settingsOpen && (
              <div className="absolute end-0 bottom-8 z-50 w-56 rounded-lg border border-border bg-surface p-2.5 shadow-2xl space-y-2 text-xs font-sans">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{tx("أزرار شراء/بيع السريعة على الشارت", "Floating chart Buy/Sell")}</span>
                  <input
                    type="checkbox"
                    checked={quickTradeVisible}
                    onChange={(e) => setQuickTradeVisible(e.target.checked)}
                    className="accent-accent"
                  />
                </label>
                <div className="border-t border-border pt-2">
                  <div className="text-[11px] text-muted mb-1">{tx("إعادة ضبط الرصيد الأولي", "Reset starting balance")}</div>
                  <div className="grid grid-cols-2 gap-1">
                    {[1000, 10000, 50000, 100000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          resetPaperAccount(amt);
                          setSettingsOpen(false);
                        }}
                        className="px-2 py-1 rounded border border-border bg-surface-2 hover:border-accent font-mono text-[11px] flex items-center justify-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        ${(amt / 1000).toFixed(0)}k
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expanded Drawer Content */}
      {paperTerminalOpen && (
        <div style={{ height }} className="overflow-y-auto p-3 text-xs bg-surface">
          {paperTerminalTab === "order" && (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Column 1: Side, Order Type, SL / TP */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSideSwitch("buy")}
                    className={`py-1.5 rounded font-semibold transition-colors border ${
                      side === "buy"
                        ? "bg-up text-white border-up"
                        : "bg-surface-2 text-muted border-border hover:text-text"
                    }`}
                  >
                    {tx("شراء", "Buy")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSideSwitch("sell")}
                    className={`py-1.5 rounded font-semibold transition-colors border ${
                      side === "sell"
                        ? "bg-down text-white border-down"
                        : "bg-surface-2 text-muted border-border hover:text-text"
                    }`}
                  >
                    {tx("بيع", "Sell")}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "market", ar: "سوق", en: "Market" },
                      { id: "limit", ar: "محدد", en: "Limit" },
                      { id: "stop", ar: "إيقاف", en: "Stop" },
                    ] as const
                  ).map((ot) => (
                    <button
                      key={ot.id}
                      type="button"
                      onClick={() => setOrderType(ot.id)}
                      className={`py-1 rounded text-[11px] border transition-colors ${
                        orderType === ot.id
                          ? "border-accent bg-accent/15 text-accent font-medium"
                          : "border-border bg-surface-2 text-muted hover:text-text"
                      }`}
                    >
                      {tx(ot.ar, ot.en)}
                    </button>
                  ))}
                </div>

                {orderType !== "market" && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-muted">{tx("سعر التنفيذ", "Trigger Price")}</span>
                    <input
                      type="number"
                      step="any"
                      value={limitPrice}
                      onChange={(e) => setLimitPrice(e.target.value)}
                      className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted block">{tx("وقف الخسارة (SL)", "Stop Loss")}</span>
                    <input
                      type="number"
                      step="any"
                      value={slInput}
                      onChange={(e) => setSlInput(e.target.value)}
                      placeholder="--"
                      className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-down"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted block">{tx("جني الأرباح (TP)", "Take Profit")}</span>
                    <input
                      type="number"
                      step="any"
                      value={tpInput}
                      onChange={(e) => setTpInput(e.target.value)}
                      placeholder="--"
                      className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-up"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-muted">{tx("هدف بنسبة:", "R:R Target:")}</span>
                  {[1, 1.5, 2, 3].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyRR(r)}
                      className="px-2 py-0.5 rounded border border-border bg-surface-2 font-mono text-[11px] text-muted hover:text-text hover:border-accent"
                    >
                      1:{r}
                    </button>
                  ))}
                </div>
              </div>

              {/* Column 2: Sizing mode, Trailing stop, Journal */}
              <div className="lg:col-span-4 space-y-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSizingMode("risk_pct")}
                    className={`py-1.5 rounded text-[11px] border ${
                      sizingMode === "risk_pct"
                        ? "border-accent bg-accent/15 text-accent font-medium"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    {tx("حسب المخاطرة %", "By Risk %")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSizingMode("fixed_qty")}
                    className={`py-1.5 rounded text-[11px] border ${
                      sizingMode === "fixed_qty"
                        ? "border-accent bg-accent/15 text-accent font-medium"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    {tx("كمية ثابتة", "Fixed Qty")}
                  </button>
                </div>

                {sizingMode === "risk_pct" ? (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-muted">{tx("المخاطرة % من الحساب", "Account Risk %")}</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.1"
                      max="25"
                      value={riskPct}
                      onChange={(e) => setRiskPct(e.target.value)}
                      className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-muted">{tx("الكمية الثابتة", "Fixed Quantity")}</span>
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      value={fixedQty}
                      onChange={(e) => setFixedQty(e.target.value)}
                      className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                    />
                  </label>
                )}

                <label className="flex items-center gap-2 text-[11px] text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trailingStop}
                    onChange={(e) => setTrailingStop(e.target.checked)}
                    className="accent-accent"
                  />
                  <span>{tx("وقف خسارة متحرك (بمسافة الوقف نفسها)", "Trailing stop (by initial SL distance)")}</span>
                </label>

                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={tx("لماذا تدخل هذه الصفقة؟ (ملاحظة السجل)", "Why are you entering this trade? (Journal note)")}
                  className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
                />
              </div>

              {/* Column 3: Live Summary + Submit */}
              <div className="lg:col-span-3 rounded-lg border border-border bg-surface-2/60 p-2.5 flex flex-col justify-between gap-2">
                <div className="space-y-1 text-[11px] font-mono">
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("الكمية", "Qty")}</span>
                    <span dir="ltr" className="text-text">{sizing.qty.toFixed(entryRef > 100 ? 4 : 2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("قيمة الصفقة", "Order Value")}</span>
                    <span dir="ltr" className="text-text">${sizing.orderValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("المخاطرة", "Risk")}</span>
                    <span dir="ltr" className="text-down">
                      ${sizing.riskDollars.toFixed(2)} ({sizing.riskPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("الربح المتوقع", "Expected Profit")}</span>
                    <span dir="ltr" className="text-up">+${sizing.expectedProfit.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">R:R</span>
                    <span dir="ltr" className="text-accent font-semibold">1 : {sizing.rr.toFixed(2)}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="submit"
                    disabled={entryRef <= 0 || sizing.qty <= 0}
                    className={`w-full py-2 rounded font-semibold text-xs transition-colors disabled:opacity-40 ${
                      side === "buy"
                        ? "bg-up text-white hover:opacity-90"
                        : "bg-down text-white hover:opacity-90"
                    }`}
                  >
                    {side === "buy" ? tx("شراء", "Buy") : tx("بيع", "Sell")}{" "}
                    {sizing.qty.toFixed(entryRef > 100 ? 3 : 1)} @ {formatAssetPrice(entryRef, symbol)}
                  </button>
                  <div className="flex items-center gap-1 text-[10px] text-muted">
                    <Info className="w-3 h-3 shrink-0" />
                    <span>{tx("يمكنك سحب خطوط الوقف والهدف على الشارت.", "You can drag SL & TP lines directly on the chart.")}</span>
                  </div>
                </div>
              </div>
            </form>
          )}

          {paperTerminalTab === "open" && (
            <div className="overflow-x-auto">
              {openOrders.length === 0 ? (
                <div className="py-10 text-center text-muted">{tx("لا توجد صفقات مفتوحة حالياً.", "No open positions right now.")}</div>
              ) : (
                <table className="w-full text-start font-mono text-[11px]">
                  <thead className="border-b border-border text-muted font-sans">
                    <tr>
                      <th className="py-1.5 text-start">{tx("الرمز", "Symbol")}</th>
                      <th className="py-1.5 text-start">{tx("الاتجاه", "Side")}</th>
                      <th className="py-1.5 text-end">{tx("الكمية", "Qty")}</th>
                      <th className="py-1.5 text-end">{tx("الدخول", "Entry")}</th>
                      <th className="py-1.5 text-end">{tx("الحالي", "Mark")}</th>
                      <th className="py-1.5 text-end">SL / TP</th>
                      <th className="py-1.5 text-end">{tx("الربح/الخسارة", "Unrealized")}</th>
                      <th className="py-1.5 text-end">{tx("إجراء", "Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {openOrders.map((o) => {
                      const mark = o.symbol === symbol ? activeLivePrice || o.entryPrice : tickerMap[o.symbol] ?? o.entryPrice;
                      const pnl = calcUnrealizedPnl(o, mark);
                      const pnlPct = o.entryPrice > 0 ? (pnl / (o.entryPrice * o.qty)) * 100 : 0;
                      return (
                        <tr key={o.id} className="hover:bg-surface-2/40">
                          <td className="py-1.5 font-semibold text-text">{o.symbol}</td>
                          <td className={`py-1.5 font-semibold ${o.side === "buy" ? "text-up" : "text-down"}`}>
                            {o.side === "buy" ? tx("شراء", "LONG") : tx("بيع", "SHORT")}
                          </td>
                          <td dir="ltr" className="py-1.5 text-end">{o.qty}</td>
                          <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(o.entryPrice, o.symbol)}</td>
                          <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(mark, o.symbol)}</td>
                          <td dir="ltr" className="py-1.5 text-end text-muted">
                            {o.sl ? formatAssetPrice(o.sl, o.symbol) : "--"} / {o.tp ? formatAssetPrice(o.tp, o.symbol) : "--"}
                          </td>
                          <td dir="ltr" className={`py-1.5 text-end font-semibold ${pnl >= 0 ? "text-up" : "text-down"}`}>
                            {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} ({pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(2)}%)
                          </td>
                          <td className="py-1.5 text-end">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => updatePaperOrder(o.id, { sl: o.entryPrice })}
                                className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-[10px] hover:border-accent"
                                title={tx("نقل الوقف لنقطة الدخول", "Move SL to Breakeven")}
                              >
                                BE
                              </button>
                              <button
                                type="button"
                                onClick={() => partialClosePaperOrder(o.id, 0.5, mark)}
                                className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-[10px] text-amber-400 hover:border-amber-400"
                                title={tx("إغلاق 50% من الحجم", "Partial Close 50%")}
                              >
                                50%
                              </button>
                              <button
                                type="button"
                                onClick={() => closePaperOrder(o.id, mark)}
                                className="px-2 py-0.5 rounded bg-down/15 border border-down/40 text-down hover:bg-down hover:text-white text-[10px]"
                              >
                                {tx("إغلاق", "Close")}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {paperTerminalTab === "pending" && (
            <div className="overflow-x-auto">
              {pendingOrders.length === 0 ? (
                <div className="py-10 text-center text-muted">{tx("لا توجد أوامر معلقة.", "No pending limit or stop orders.")}</div>
              ) : (
                <table className="w-full text-start font-mono text-[11px]">
                  <thead className="border-b border-border text-muted font-sans">
                    <tr>
                      <th className="py-1.5 text-start">{tx("الرمز", "Symbol")}</th>
                      <th className="py-1.5 text-start">{tx("النوع", "Type")}</th>
                      <th className="py-1.5 text-end">{tx("السعر المستهدف", "Trigger")}</th>
                      <th className="py-1.5 text-end">{tx("الكمية", "Qty")}</th>
                      <th className="py-1.5 text-end">SL / TP</th>
                      <th className="py-1.5 text-end">{tx("إلغاء", "Cancel")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {pendingOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-1.5 font-semibold">{o.symbol}</td>
                        <td className={o.side === "buy" ? "text-up" : "text-down"}>
                          {o.side.toUpperCase()} {o.orderType.toUpperCase()}
                        </td>
                        <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(o.limitPrice ?? o.entryPrice, o.symbol)}</td>
                        <td dir="ltr" className="py-1.5 text-end">{o.qty}</td>
                        <td dir="ltr" className="py-1.5 text-end text-muted">
                          {o.sl ? formatAssetPrice(o.sl, o.symbol) : "--"} / {o.tp ? formatAssetPrice(o.tp, o.symbol) : "--"}
                        </td>
                        <td className="py-1.5 text-end">
                          <button
                            type="button"
                            onClick={() => cancelPaperOrder(o.id)}
                            className="px-2 py-0.5 rounded border border-border hover:border-down text-down text-[10px]"
                          >
                            {tx("إلغاء", "Cancel")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {paperTerminalTab === "history" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted text-[11px]">{tx("سجل الصفقات المغلقة والملاحظات", "Closed trades & journal notes")}</span>
                {closedOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={exportHistoryCsv}
                    className="flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 hover:border-accent text-[11px]"
                  >
                    <Download className="w-3 h-3" />
                    CSV
                  </button>
                )}
              </div>
              {closedOrders.length === 0 ? (
                <div className="py-8 text-center text-muted">{tx("لا يوجد سجل صفقات مغلقة بعد.", "No closed trade history yet.")}</div>
              ) : (
                <table className="w-full text-start font-mono text-[11px]">
                  <thead className="border-b border-border text-muted font-sans">
                    <tr>
                      <th className="py-1 text-start">{tx("الرمز", "Symbol")}</th>
                      <th className="py-1 text-end">{tx("الدخول", "Entry")}</th>
                      <th className="py-1 text-end">{tx("الخروج", "Exit")}</th>
                      <th className="py-1 text-end">{tx("الربح", "PnL")}</th>
                      <th className="py-1 text-end">R</th>
                      <th className="py-1 text-start ps-3">{tx("الملاحظة", "Journal")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {closedOrders.slice(0, 50).map((o) => (
                      <tr key={o.id}>
                        <td className="py-1 font-semibold">
                          {o.symbol}{" "}
                          <span className={o.side === "buy" ? "text-up" : "text-down"}>
                            ({o.side === "buy" ? "L" : "S"})
                          </span>
                        </td>
                        <td dir="ltr" className="py-1 text-end">{formatAssetPrice(o.entryPrice, o.symbol)}</td>
                        <td dir="ltr" className="py-1 text-end">{o.exitPrice ? formatAssetPrice(o.exitPrice, o.symbol) : "--"}</td>
                        <td dir="ltr" className={`py-1 text-end font-semibold ${(o.realizedPnl ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                          {(o.realizedPnl ?? 0) >= 0 ? "+" : ""}${(o.realizedPnl ?? 0).toFixed(2)}
                        </td>
                        <td dir="ltr" className="py-1 text-end text-accent">{o.rMultiple !== undefined ? `${o.rMultiple}R` : "--"}</td>
                        <td className="py-1 text-start ps-3 text-muted font-sans truncate max-w-[180px]">{o.note || "--"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {paperTerminalTab === "stats" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 font-mono">
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("نسبة النجاح", "Win Rate")}</div>
                  <div className="text-sm font-bold text-text">{stats.winRate.toFixed(1)}%</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("معامل الربح", "Profit Factor")}</div>
                  <div className="text-sm font-bold text-accent">{stats.profitFactor.toFixed(2)}</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("متوسط R", "Average R")}</div>
                  <div className="text-sm font-bold text-text">{stats.avgR.toFixed(2)}R</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("أقصى تراجع", "Max Drawdown")}</div>
                  <div className="text-sm font-bold text-down">{stats.maxDrawdownPct.toFixed(2)}%</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("عدد الصفقات", "Closed Trades")}</div>
                  <div className="text-sm font-bold text-text">{stats.totalTrades}</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-[10px] text-muted font-sans">{tx("صافي العائد", "Net PnL")}</div>
                  <div dir="ltr" className={`text-sm font-bold ${stats.netPnl >= 0 ? "text-up" : "text-down"}`}>
                    {stats.netPnl >= 0 ? "+" : ""}${stats.netPnl.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Equity Curve SVG */}
                <div className="p-2.5 rounded border border-border bg-surface-2/60">
                  <div className="flex items-center justify-between mb-1.5 text-[11px] font-semibold">
                    <span className="flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-accent" />
                      {tx("منحنى حقوق الملكية", "Equity Curve")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMcGrid((p) => !p)}
                      className="text-[10px] px-2 py-0.5 rounded border border-accent/40 text-accent hover:bg-accent/10"
                    >
                      {showMcGrid ? tx("إخفاء مونت كارلو", "Hide Monte Carlo / What-If") : tx("تشغيل مونت كارلو (1000) & ماذا لو؟", "Run Monte Carlo (1,000) & What-If")}
                    </button>
                  </div>
                  {(() => {
                    const pts = stats.equityCurve;
                    const min = Math.min(...pts);
                    const max = Math.max(...pts);
                    const span = Math.max(1, max - min);
                    const poly = pts
                      .map((v, i) => {
                        const x = pts.length <= 1 ? 150 : (i / (pts.length - 1)) * 300;
                        const y = 55 - ((v - min) / span) * 45;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(" ");
                    return (
                      <svg viewBox="0 0 300 64" className="w-full h-16">
                        <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={poly} />
                      </svg>
                    );
                  })()}
                </div>

                {/* Automatic Coach */}
                <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-1.5">
                  <div className="text-[11px] font-semibold text-text">{tx("المدرب التلقائي للسلوك", "Automatic Execution Coach")}</div>
                  <ul className="space-y-1 text-[11px] text-muted leading-relaxed">
                    {stats.coachNotesAr.map((n, i) => (
                      <li key={i}>• {tx(n, stats.coachNotesEn[i] ?? n)}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {showMcGrid && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {mc && mc.runs > 0 ? (
                    <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-1 font-mono text-[11px]">
                      <div className="font-sans font-semibold text-text">{tx("محاكاة مونت كارلو (1,000 سيناريو)", "Monte Carlo (1,000 Runs)")}</div>
                      {mc.samplePaths.length > 0 && mc.samplePaths[0].length > 1 && (() => {
                        const allVals = mc.samplePaths.flat();
                        const minV = Math.min(...allVals);
                        const maxV = Math.max(...allVals, minV + 1);
                        const steps = Math.max(1, mc.samplePaths[0].length - 1);
                        return (
                          <svg viewBox="0 0 220 56" className="w-full h-14 rounded bg-surface border border-border/50 p-1">
                            {mc.samplePaths.map((p, pIdx) => {
                              const pts = p
                                .map((v, si) => `${((si / steps) * 212 + 4).toFixed(1)},${(52 - ((v - minV) / (maxV - minV)) * 46).toFixed(1)}`)
                                .join(" ");
                              return (
                                <polyline
                                  key={pIdx}
                                  fill="none"
                                  stroke={pIdx === 0 ? "#22c55e" : "rgba(124, 58, 237, 0.42)"}
                                  strokeWidth={pIdx === 0 ? "1.6" : "1"}
                                  points={pts}
                                />
                              );
                            })}
                          </svg>
                        );
                      })()}
                      <div className="flex justify-between">
                        <span className="text-muted font-sans">P50 (Median)</span>
                        <span>${mc.medianEquity.toFixed(0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted font-sans">P5 (Adverse) / P95 (Best)</span>
                        <span>${mc.p5Equity.toFixed(0)} / ${mc.p95Equity.toFixed(0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted font-sans">{tx("تراجع 95% / احتمال الخسارة", "95% Max DD / Loss Odds")}</span>
                        <span className="text-down">{mc.worstDrawdownP95.toFixed(1)}% / {mc.ruinOrLossOddsPct.toFixed(1)}%</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded border border-border bg-surface-2/60 text-muted text-[11px]">
                      {tx("يلزم صفقات مغلقة لحساب مونت كارلو.", "Closed trades required for Monte Carlo simulation.")}
                    </div>
                  )}

                  <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-1.5">
                    <div className="font-semibold text-[11px] text-text">{tx("شبكة ماذا لو؟ (مضاعفات الوقف والهدف)", "What-If SL/TP Multiplier Matrix")}</div>
                    {whatIf.length === 0 ? (
                      <div className="text-muted text-[11px]">{tx("لا توجد بيانات صفقات.", "No closed trade data.")}</div>
                    ) : (
                      <div className="grid grid-cols-6 gap-1 font-mono text-[10px]">
                        {whatIf.map((c, idx) => (
                          <div
                            key={idx}
                            className={`p-1 rounded border text-center ${
                              c.netPnl >= 0 ? "border-up/40 bg-up/10 text-up" : "border-down/40 bg-down/10 text-down"
                            }`}
                          >
                            <div>SL{c.slMult} TP{c.tpMult}</div>
                            <div className="font-bold">${c.netPnl.toFixed(0)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
