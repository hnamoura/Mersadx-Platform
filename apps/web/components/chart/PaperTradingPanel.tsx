"use client";

import * as React from "react";
import Link from "next/link";
import { useChartStore, type PaperTerminalTab } from "@/lib/store";
import { StrategyTesterView } from "@/components/scripting/StrategyTesterView";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchMarketQuotes } from "@/lib/market-data";
import { detectAssetClass, formatAssetPrice, isDelayedSymbol, type NonCryptoAssetClass } from "@mersadx/shared";
import {
  calcOrderSizing,
  calcOpenMarginUsed,
  calcUnrealizedPnl,
  calcPaperStats,
  runMonteCarlo,
  runWhatIfGrid,
  type PaperOrderSide,
  type PaperOrderType,
  type SizingMode,
} from "@/lib/paper-trading";
import {
  EMOTION_TAG_OPTIONS,
  MISTAKE_TAG_OPTIONS,
  SETUP_TAG_OPTIONS,
  computeJournalAnalytics,
  getTagLabel,
  projectJournalEntries,
} from "@/lib/trade-journal";
import { useJournalStore } from "@/lib/stores/journal-store";
import {
  BOTTOM_DOCK_DEFAULT_HEIGHT,
  BOTTOM_DOCK_MAX_HEIGHT,
  BOTTOM_DOCK_MIN_HEIGHT,
  useUIStore,
} from "@/lib/stores/ui-store";
import {
  ChevronUp,
  ChevronDown,
  Settings,
  Wallet,
  RotateCcw,
  Download,
  TrendingUp,
  Info,
  Pencil,
  Check,
  X,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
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
    paperLeverage,
    setPaperLeverage,
    paperCommissionPct,
    setPaperCommissionPct,
    paperSpreadBps,
    setPaperSpreadBps,
    paperSlippageBps,
    setPaperSlippageBps,
    placePaperOrder,
    updatePaperOrder,
    closePaperOrder,
    partialClosePaperOrder,
    reversePaperOrder,
    closeAllPaperOrders,
    cancelPaperOrder,
    resetPaperAccount,
    evaluatePaperTick,
    chartActionsRef,
    customScripts,
    toggleScriptAutoPaper,
    updateCustomScriptInputs,
    setPrefillSymbol,
    setAlertsModalOpen,
    setScriptEditorOpen,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();
  const journalHydrated = useJournalStore((s) => s.hydrated);
  const manualJournalEntries = useJournalStore((s) => s.manualEntries);
  const journalOverrides = useJournalStore((s) => s.overridesByOrderId);
  const hydrateJournal = useJournalStore((s) => s.hydrateFromStorage);
  const setOrderOverride = useJournalStore((s) => s.setOrderOverride);

  React.useEffect(() => {
    if (!journalHydrated) hydrateJournal();
  }, [journalHydrated, hydrateJournal]);

  const height = useUIStore((s) => s.bottomDockHeight);
  const dockLayoutHydrated = useUIStore((s) => s.dockLayoutHydrated);
  const setBottomDockHeight = useUIStore((s) => s.setBottomDockHeight);
  const hydrateDockLayout = useUIStore((s) => s.hydrateDockLayout);
  const persistDockLayout = useUIStore((s) => s.persistDockLayout);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const settingsRef = React.useRef<HTMLDivElement>(null);
  const dragStateRef = React.useRef<{
    pointerId: number;
    startY: number;
    startH: number;
  } | null>(null);

  React.useEffect(() => {
    if (!dockLayoutHydrated) hydrateDockLayout();
  }, [dockLayoutHydrated, hydrateDockLayout]);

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
  const [sizingMode, setSizingMode] = React.useState<SizingMode>("equity_pct");
  const [unitsInput, setUnitsInput] = React.useState("1");
  const [cashValueInput, setCashValueInput] = React.useState("1000");
  const [equityPctInput, setEquityPctInput] = React.useState("25");
  const [cashAtRiskInput, setCashAtRiskInput] = React.useState("100");
  const [limitPrice, setLimitPrice] = React.useState("");
  const [slInput, setSlInput] = React.useState("");
  const [tpInput, setTpInput] = React.useState("");
  const [trailingStop, setTrailingStop] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [setupTag, setSetupTag] = React.useState("");
  const [emotionTag, setEmotionTag] = React.useState("");
  const [mistakeTag, setMistakeTag] = React.useState("");
  const [editingOrderId, setEditingOrderId] = React.useState<string | null>(null);
  const [editSl, setEditSl] = React.useState("");
  const [editTp, setEditTp] = React.useState("");
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [editNoteText, setEditNoteText] = React.useState("");
  const [historySymbolFilter, setHistorySymbolFilter] = React.useState("all");
  const [historyOutcomeFilter, setHistoryOutcomeFilter] = React.useState<"all" | "wins" | "losses">("all");
  const [eqHoverIdx, setEqHoverIdx] = React.useState<number | null>(null);
  const [showMcGrid, setShowMcGrid] = React.useState(false);
  const [orderError, setOrderError] = React.useState<string | null>(null);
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
        equity: equity > 0 ? equity : paperAccount.balance,
        entryPrice: entryRef,
        sl: parsedSl,
        tp: parsedTp,
        side,
        sizingMode,
        leverage: paperLeverage,
        units: Number(unitsInput),
        fixedQty: Number(unitsInput),
        cashValue: Number(cashValueInput),
        equityPct: Number(equityPctInput),
        cashAtRisk: Number(cashAtRiskInput),
      }),
    [
      paperAccount.balance,
      equity,
      entryRef,
      parsedSl,
      parsedTp,
      side,
      sizingMode,
      paperLeverage,
      unitsInput,
      cashValueInput,
      equityPctInput,
      cashAtRiskInput,
    ]
  );

  const journalEntries = React.useMemo(
    () => projectJournalEntries(paperOrders, manualJournalEntries, journalOverrides),
    [paperOrders, manualJournalEntries, journalOverrides]
  );

  const journalAnalytics = React.useMemo(
    () => computeJournalAnalytics(journalEntries),
    [journalEntries]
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
    setOrderError(null);
    if (!sizing.valid || entryRef <= 0 || sizing.qty <= 0) return;
    const qtyRounded = Number(sizing.qty.toFixed(entryRef > 100 ? 4 : 2));
    const reqMargin = sizing.requiredMargin;
    const freeMargin = Math.max(0, paperAccount.balance - calcOpenMarginUsed(paperOrders));
    if (orderType === "market" && reqMargin > freeMargin + 1e-6) {
      setOrderError(
        tx(
          `الهامش غير كافٍ: المطلوب $${reqMargin.toFixed(2)} والمتاح $${freeMargin.toFixed(2)}`,
          `Insufficient margin: need $${reqMargin.toFixed(2)}, free $${freeMargin.toFixed(2)}`
        )
      );
      return;
    }
    const id = placePaperOrder({
      symbol,
      side,
      orderType,
      qty: qtyRounded,
      marketPrice: activeLivePrice || entryRef,
      limitPrice: orderType === "market" ? undefined : entryRef,
      sl: parsedSl,
      tp: parsedTp,
      trailingStop,
      note,
      setupTag: setupTag || undefined,
      mistakeTag: mistakeTag || undefined,
      leverage: paperLeverage,
      commissionPct: paperCommissionPct,
      spreadBps: paperSpreadBps,
      slippageBps: paperSlippageBps,
    });
    if (id) {
      if (setupTag || emotionTag || mistakeTag || note.trim()) {
        setOrderOverride(id, {
          ...(setupTag ? { setupTags: [setupTag] } : {}),
          ...(emotionTag ? { emotionTags: [emotionTag] } : {}),
          ...(mistakeTag ? { mistakeTags: [mistakeTag] } : {}),
          ...(note.trim() ? { notes: note.trim() } : {}),
        });
      }
      setNote("");
      setSetupTag("");
      setEmotionTag("");
      setMistakeTag("");
      setPaperTerminalTab(orderType === "market" ? "open" : "pending");
    } else {
      setOrderError(tx("تعذر تنفيذ الأمر. تحقق من الهامش والكمية.", "Order rejected. Check margin and quantity."));
    }
  };

  const openInlineSlTp = (orderId: string, curSl?: number, curTp?: number) => {
    setEditingOrderId(orderId);
    setEditSl(curSl !== undefined ? String(curSl) : "");
    setEditTp(curTp !== undefined ? String(curTp) : "");
  };

  const saveInlineSlTp = (orderId: string) => {
    const slVal = editSl.trim() === "" ? undefined : Number(editSl);
    const tpVal = editTp.trim() === "" ? undefined : Number(editTp);
    updatePaperOrder(orderId, {
      sl: slVal !== undefined && Number.isFinite(slVal) && slVal > 0 ? slVal : undefined,
      tp: tpVal !== undefined && Number.isFinite(tpVal) && tpVal > 0 ? tpVal : undefined,
    });
    setEditingOrderId(null);
  };

  const handleCloseAll = () => {
    const prices: Record<string, number> = { ...tickerMap };
    if (activeLivePrice > 0) prices[symbol] = activeLivePrice;
    closeAllPaperOrders(prices);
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

  const startDragResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startH: useUIStore.getState().bottomDockHeight,
    };
  };

  const onDragResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    setBottomDockHeight(st.startH + (st.startY - e.clientY));
  };

  const endDragResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore if already released
    }
    dragStateRef.current = null;
    persistDockLayout();
  };

  const resetBottomDockHeight = () => {
    setBottomDockHeight(BOTTOM_DOCK_DEFAULT_HEIGHT);
    persistDockLayout();
  };

  React.useEffect(() => {
    const cleanup = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        persistDockLayout();
      }
    };
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
    return () => {
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
  }, [persistDockLayout]);

  const TABS: Array<{ id: PaperTerminalTab; ar: string; en: string; count?: number }> = [
    { id: "order", ar: "صفقة جديدة", en: "New Order" },
    { id: "open", ar: "مفتوحة", en: "Open", count: openOrders.length },
    { id: "pending", ar: "أوامر معلقة", en: "Pending", count: pendingOrders.length },
    { id: "history", ar: "السجل", en: "History", count: closedOrders.length },
    { id: "stats", ar: "الإحصائيات", en: "Statistics" },
    {
      id: "strategy",
      ar: "مختبر الاستراتيجيات",
      en: "Strategy Tester",
      count: customScripts.filter((s) => Boolean(s.result?.strategy)).length,
    },
  ];

  return (
    <section
      className="border-t border-border glass-bar text-text shrink-0 z-20 relative select-none"
      aria-label={tx("التداول التجريبي", "Paper Trading Terminal")}
    >
      {paperTerminalOpen && (
        <div
          data-testid="bottom-dock-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-valuemin={BOTTOM_DOCK_MIN_HEIGHT}
          aria-valuemax={BOTTOM_DOCK_MAX_HEIGHT}
          aria-valuenow={height}
          aria-label={tx("تغيير ارتفاع اللوحة السفلية", "Resize bottom panel")}
          onPointerDown={startDragResize}
          onPointerMove={onDragResizeMove}
          onPointerUp={endDragResize}
          onPointerCancel={endDragResize}
          onDoubleClick={resetBottomDockHeight}
          className="h-1.5 w-full cursor-row-resize glass-resizer touch-none hover:bg-accent/50 transition-colors"
          title={tx("اسحب لتغيير الارتفاع · نقر مزدوج لإعادة الضبط", "Drag to resize · Double-click to reset")}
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
                className={`px-2 py-1 rounded text-xs font-medium transition-colors flex items-center gap-1 ${
                  paperTerminalTab === t.id && paperTerminalOpen
                    ? "bg-accent/15 text-accent border border-accent/40"
                    : "text-muted hover:text-text"
                }`}
              >
                <span>{tx(t.ar, t.en)}</span>
                {typeof t.count === "number" && t.count > 0 && (
                  <span className="px-1 rounded-full bg-surface text-xs font-mono text-text border border-border">
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Account Strip + Settings */}
        <div className="flex items-center gap-3 text-xs font-mono shrink-0">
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
          {(paperLeverage > 1 || paperCommissionPct > 0) && (
            <span dir="ltr" className="hidden xl:inline px-1.5 py-0.5 rounded bg-surface border border-border text-xs text-muted">
              {paperLeverage}×{paperCommissionPct > 0 ? ` · ${paperCommissionPct}%` : ""}
            </span>
          )}
          {openOrders.length > 0 && (
            <button
              type="button"
              onClick={handleCloseAll}
              className="px-2 py-0.5 rounded border border-down/40 bg-down/10 text-down hover:bg-down hover:text-white font-sans text-xs transition-colors"
              title={tx("إغلاق جميع الصفقات المفتوحة", "Close all open positions")}
            >
              {tx("إغلاق الكل", "Close All")}
            </button>
          )}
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
              <div className="absolute end-0 bottom-8 z-50 w-64 rounded-lg border border-border bg-surface p-3 shadow-2xl space-y-2.5 text-xs font-sans">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{tx("أزرار شراء/بيع السريعة على الشارت", "Floating chart Buy/Sell")}</span>
                  <input
                    type="checkbox"
                    checked={quickTradeVisible}
                    onChange={(e) => setQuickTradeVisible(e.target.checked)}
                    className="accent-accent"
                  />
                </label>
                <div className="border-t border-border pt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>{tx("الرافعة المالية", "Leverage")}</span>
                    <span dir="ltr" className="font-mono text-text font-semibold">{paperLeverage}×</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[1, 2, 5, 10, 20].map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setPaperLeverage(lv)}
                        className={`py-1 rounded border font-mono text-xs ${
                          paperLeverage === lv
                            ? "border-accent bg-accent/15 text-accent font-semibold"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {lv}×
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-border pt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>{tx("عمولة التنفيذ", "Commission %")}</span>
                    <span dir="ltr" className="font-mono text-text font-semibold">{paperCommissionPct.toFixed(2)}%</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[0, 0.02, 0.05, 0.1, 0.2].map((fee) => (
                      <button
                        key={fee}
                        type="button"
                        onClick={() => setPaperCommissionPct(fee)}
                        className={`py-1 rounded border font-mono text-xs ${
                          Math.abs(paperCommissionPct - fee) < 0.001
                            ? "border-accent bg-accent/15 text-accent font-semibold"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {fee}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-border pt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>{tx("السبريد (نقاط أساس)", "Spread (bps)")}</span>
                    <span dir="ltr" className="font-mono text-text font-semibold">{paperSpreadBps} bps</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[0, 2, 5, 10, 25].map((bps) => (
                      <button
                        key={bps}
                        type="button"
                        onClick={() => setPaperSpreadBps(bps)}
                        className={`py-1 rounded border font-mono text-xs ${
                          paperSpreadBps === bps
                            ? "border-accent bg-accent/15 text-accent font-semibold"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {bps}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-border pt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>{tx("الانزلاق (نقاط أساس)", "Slippage (bps)")}</span>
                    <span dir="ltr" className="font-mono text-text font-semibold">{paperSlippageBps} bps</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[0, 2, 5, 10, 25].map((bps) => (
                      <button
                        key={bps}
                        type="button"
                        onClick={() => setPaperSlippageBps(bps)}
                        className={`py-1 rounded border font-mono text-xs ${
                          paperSlippageBps === bps
                            ? "border-accent bg-accent/15 text-accent font-semibold"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {bps}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-border pt-2">
                  <div className="text-xs text-muted mb-1">{tx("إعادة ضبط الرصيد الأولي", "Reset starting balance")}</div>
                  <div className="grid grid-cols-2 gap-1">
                    {[1000, 10000, 50000, 100000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          resetPaperAccount(amt);
                          setSettingsOpen(false);
                        }}
                        className="px-2 py-1 rounded border border-border bg-surface-2 hover:border-accent font-mono text-xs flex items-center justify-center gap-1"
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
                      className={`py-1 rounded text-xs border transition-colors ${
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
                    <span className="text-xs text-muted">{tx("سعر التنفيذ", "Trigger Price")}</span>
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
                    <span className="text-xs text-muted block">{tx("وقف الخسارة (SL)", "Stop Loss")}</span>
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
                    <span className="text-xs text-muted block">{tx("جني الأرباح (TP)", "Take Profit")}</span>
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
                  <span className="text-xs text-muted">{tx("هدف بنسبة:", "R:R Target:")}</span>
                  {[1, 1.5, 2, 3].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyRR(r)}
                      className="px-2 py-0.5 rounded border border-border bg-surface-2 font-mono text-xs text-muted hover:text-text hover:border-accent"
                    >
                      1:{r}
                    </button>
                  ))}
                </div>
              </div>

              {/* Column 2: Unified 4-Mode Sizing, Presets, Trailing Stop, Journal Tags */}
              <div className="lg:col-span-4 space-y-2">
                <div className="grid grid-cols-4 gap-1" role="tablist" aria-label={tx("وضع تحديد الحجم", "Order sizing mode")}>
                  {(
                    [
                      { id: "units", ar: "وحدات", en: "Units" },
                      { id: "cash_value", ar: "قيمة $", en: "Cash $" },
                      { id: "equity_pct", ar: "% الرصيد", en: "Equity %" },
                      { id: "cash_at_risk", ar: "مخاطرة $", en: "Risk $" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={sizingMode === m.id}
                      data-testid={`sizing-mode-${m.id}`}
                      onClick={() => setSizingMode(m.id)}
                      className={`py-1.5 px-1 rounded text-[11px] font-medium transition-colors ${
                        sizingMode === m.id
                          ? "glass-chip-active"
                          : "glass-chip text-muted hover:text-text"
                      }`}
                    >
                      {tx(m.ar, m.en)}
                    </button>
                  ))}
                </div>

                {sizingMode === "units" && (
                  <div className="space-y-1.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-muted">{tx("الكمية (وحدات)", "Units (Quantity)")}</span>
                      <input
                        type="number"
                        step="any"
                        min="0.0001"
                        dir="ltr"
                        data-testid="sizing-input-units"
                        value={unitsInput}
                        onChange={(e) => setUnitsInput(e.target.value)}
                        className="w-full rounded px-2.5 py-1.5 font-mono tabular-nums text-text outline-none glass-input"
                      />
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[0.1, 0.5, 1, 5].map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setUnitsInput(String(u))}
                          className={`px-2 py-0.5 rounded font-mono tabular-nums text-[11px] ${
                            Number(unitsInput) === u ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {sizingMode === "cash_value" && (
                  <div className="space-y-1.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-muted">{tx("قيمة الصفقة الاسمية ($)", "Notional Cash Value ($)")}</span>
                      <input
                        type="number"
                        step="any"
                        min="1"
                        dir="ltr"
                        data-testid="sizing-input-cash_value"
                        value={cashValueInput}
                        onChange={(e) => setCashValueInput(e.target.value)}
                        className="w-full rounded px-2.5 py-1.5 font-mono tabular-nums text-text outline-none glass-input"
                      />
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[25, 50, 75, 100].map((pct) => {
                        const baseEq = equity > 0 ? equity : paperAccount.balance;
                        const fillVal = Number((baseEq * (pct / 100)).toFixed(2));
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setCashValueInput(String(fillVal))}
                            title={`$${fillVal.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                            className="px-2 py-0.5 rounded font-mono tabular-nums text-[11px] glass-chip text-muted hover:text-text"
                          >
                            {pct}%
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sizingMode === "equity_pct" && (
                  <div className="space-y-1.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-muted">{tx("نسبة الرصيد كهامش (%)", "Equity % (Margin Deployed)")}</span>
                      <input
                        type="number"
                        step="1"
                        min="0.1"
                        max="100"
                        dir="ltr"
                        data-testid="sizing-input-equity_pct"
                        value={equityPctInput}
                        onChange={(e) => setEquityPctInput(e.target.value)}
                        className="w-full rounded px-2.5 py-1.5 font-mono tabular-nums text-text outline-none glass-input"
                      />
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[25, 50, 75, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setEquityPctInput(String(pct))}
                          className={`px-2 py-0.5 rounded font-mono tabular-nums text-[11px] ${
                            Number(equityPctInput) === pct ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {sizingMode === "cash_at_risk" && (
                  <div className="space-y-1.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-muted">{tx("المخاطرة النقدية عند الوقف ($)", "Cash at Risk at SL ($)")}</span>
                      <input
                        type="number"
                        step="any"
                        min="1"
                        dir="ltr"
                        data-testid="sizing-input-cash_at_risk"
                        value={cashAtRiskInput}
                        onChange={(e) => setCashAtRiskInput(e.target.value)}
                        className="w-full rounded px-2.5 py-1.5 font-mono tabular-nums text-text outline-none glass-input"
                      />
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[0.5, 1, 2].map((rp) => {
                        const baseEq = equity > 0 ? equity : paperAccount.balance;
                        const fillRisk = Number((baseEq * (rp / 100)).toFixed(2));
                        return (
                          <button
                            key={rp}
                            type="button"
                            onClick={() => setCashAtRiskInput(String(fillRisk))}
                            title={`$${fillRisk.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                            className="px-2 py-0.5 rounded font-mono tabular-nums text-[11px] glass-chip text-muted hover:text-text"
                          >
                            {rp}%
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sizingMode === "cash_at_risk" && sizing.validationError === "SL_REQUIRED_FOR_RISK_SIZING" && (
                  <div
                    role="alert"
                    data-testid="sizing-sl-warning"
                    className="flex items-start gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-400 leading-snug"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {tx(
                        "أدخل وقف خسارة (SL) صالح في الاتجاه الصحيح لحساب الحجم حسب المخاطرة $.",
                        "Enter a valid Stop Loss on the correct side of entry to size by Cash at Risk."
                      )}
                    </span>
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trailingStop}
                    onChange={(e) => setTrailingStop(e.target.checked)}
                    className="accent-accent"
                  />
                  <span>{tx("وقف خسارة متحرك (بمسافة الوقف نفسها)", "Trailing stop (by initial SL distance)")}</span>
                </label>

                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={setupTag}
                    onChange={(e) => setSetupTag(e.target.value)}
                    aria-label={tx("نموذج الإعداد", "Setup Tag")}
                    className="rounded px-1.5 py-1.5 text-[11px] text-text outline-none glass-input"
                  >
                    <option value="">{tx("الإعداد", "Setup")}</option>
                    {SETUP_TAG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {locale === "ar" ? opt.labelAr : opt.labelEn}
                      </option>
                    ))}
                  </select>
                  <select
                    value={emotionTag}
                    onChange={(e) => setEmotionTag(e.target.value)}
                    aria-label={tx("الحالة النفسية", "Emotion Tag")}
                    className="rounded px-1.5 py-1.5 text-[11px] text-text outline-none glass-input"
                  >
                    <option value="">{tx("المشاعر", "Emotion")}</option>
                    {EMOTION_TAG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {locale === "ar" ? opt.labelAr : opt.labelEn}
                      </option>
                    ))}
                  </select>
                  <select
                    value={mistakeTag}
                    onChange={(e) => setMistakeTag(e.target.value)}
                    aria-label={tx("وسم الخطأ", "Mistake Tag")}
                    className="rounded px-1.5 py-1.5 text-[11px] text-text outline-none glass-input"
                  >
                    <option value="">{tx("الخطأ", "Mistake")}</option>
                    {MISTAKE_TAG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {locale === "ar" ? opt.labelAr : opt.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-1.5 items-center">
                  <select
                    value={paperLeverage}
                    onChange={(e) => setPaperLeverage(Number(e.target.value))}
                    aria-label={tx("الرافعة", "Leverage")}
                    className="rounded px-1.5 py-1.5 font-mono tabular-nums text-[11px] text-text outline-none glass-input"
                  >
                    {[1, 2, 3, 5, 10, 20].map((lv) => (
                      <option key={lv} value={lv}>
                        {tx(`رافعة ${lv}×`, `Lev ${lv}×`)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={tx("ملاحظة سبب الدخول...", "Why enter? (Journal note)")}
                    className="col-span-2 rounded px-2.5 py-1.5 text-xs text-text outline-none glass-input"
                  />
                </div>
              </div>

              {/* Column 3: Live Summary + Submit */}
              <div className="lg:col-span-3 rounded-lg glass-surface p-2.5 flex flex-col justify-between gap-2">
                <div className="space-y-1 text-xs font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("الكمية", "Qty")}</span>
                    <span dir="ltr" className="text-text">{sizing.qty.toFixed(entryRef > 100 ? 4 : 2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("القيمة الاسمية", "Notional")}</span>
                    <span dir="ltr" className="text-text">
                      ${sizing.orderValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("الهامش", "Margin")}</span>
                    <span dir="ltr" className="text-text">
                      ${sizing.requiredMargin.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({paperLeverage}×)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted font-sans">{tx("الهامش المتاح", "Free Margin")}</span>
                    <span dir="ltr" className="text-muted">
                      ${Math.max(0, paperAccount.balance - calcOpenMarginUsed(paperOrders)).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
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
                  {paperCommissionPct > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted font-sans">{tx("العمولة المقدرة", "Est. Fee")}</span>
                      <span dir="ltr" className="text-muted">
                        ${(sizing.orderValue * (paperCommissionPct / 100)).toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  {orderError && (
                    <div className="rounded border border-down/50 bg-down/10 px-2 py-1 text-xs text-down">
                      {orderError}
                    </div>
                  )}
                  <button
                    type="submit"
                    data-testid="paper-submit-order"
                    disabled={!sizing.valid || entryRef <= 0 || sizing.qty <= 0}
                    className={`w-full py-2 rounded font-semibold text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      side === "buy"
                        ? "bg-up text-white hover:opacity-90"
                        : "bg-down text-white hover:opacity-90"
                    }`}
                  >
                    {side === "buy" ? tx("شراء", "Buy") : tx("بيع", "Sell")}{" "}
                    {sizing.qty.toFixed(entryRef > 100 ? 3 : 1)} @ {formatAssetPrice(entryRef, symbol)}
                  </button>
                  <div className="flex items-center gap-1 text-xs text-muted">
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
                <table className="w-full text-start font-mono text-xs">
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
                          <td className="py-1.5 font-semibold text-text">
                            <span className="inline-flex items-center gap-1.5">
                              <AssetIcon symbol={o.symbol} size={16} />
                              <span>{o.symbol}</span>
                              {o.leverage && o.leverage > 1 && (
                                <span className="text-xs text-accent">{o.leverage}×</span>
                              )}
                            </span>
                            {o.liquidationPrice && (
                              <div dir="ltr" className="text-[10px] font-normal text-down/80">
                                Liq {formatAssetPrice(o.liquidationPrice, o.symbol)}
                              </div>
                            )}
                          </td>
                          <td className={`py-1.5 font-semibold ${o.side === "buy" ? "text-up" : "text-down"}`}>
                            {o.side === "buy" ? tx("شراء", "LONG") : tx("بيع", "SHORT")}
                          </td>
                          <td dir="ltr" className="py-1.5 text-end">{o.qty}</td>
                          <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(o.entryPrice, o.symbol)}</td>
                          <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(mark, o.symbol)}</td>
                          <td dir="ltr" className="py-1.5 text-end text-muted">
                            {editingOrderId === o.id ? (
                              <div className="inline-flex items-center gap-1 justify-end">
                                <input
                                  type="number"
                                  step="any"
                                  value={editSl}
                                  onChange={(e) => setEditSl(e.target.value)}
                                  placeholder="SL"
                                  className="w-20 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
                                />
                                <input
                                  type="number"
                                  step="any"
                                  value={editTp}
                                  onChange={(e) => setEditTp(e.target.value)}
                                  placeholder="TP"
                                  className="w-20 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
                                />
                                <button
                                  type="button"
                                  onClick={() => saveInlineSlTp(o.id)}
                                  className="p-0.5 text-up hover:opacity-80"
                                  title={tx("حفظ", "Save")}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingOrderId(null)}
                                  className="p-0.5 text-muted hover:text-down"
                                  title={tx("إلغاء", "Cancel")}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openInlineSlTp(o.id, o.sl, o.tp)}
                                className="inline-flex items-center gap-1 hover:text-text"
                                title={tx("تعديل الوقف والهدف", "Edit SL / TP")}
                              >
                                <span>
                                  {o.sl ? formatAssetPrice(o.sl, o.symbol) : "--"} / {o.tp ? formatAssetPrice(o.tp, o.symbol) : "--"}
                                </span>
                                <Pencil className="w-3 h-3 opacity-60" />
                              </button>
                            )}
                          </td>
                          <td dir="ltr" className={`py-1.5 text-end font-semibold ${pnl >= 0 ? "text-up" : "text-down"}`}>
                            {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} ({pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(2)}%)
                          </td>
                          <td className="py-1.5 text-end">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => updatePaperOrder(o.id, { sl: o.entryPrice })}
                                className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs hover:border-accent"
                                title={tx("نقل الوقف لنقطة الدخول", "Move SL to Breakeven")}
                              >
                                BE
                              </button>
                              <button
                                type="button"
                                onClick={() => partialClosePaperOrder(o.id, 0.5, mark)}
                                className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs text-amber-400 hover:border-amber-400"
                                title={tx("إغلاق 50% من الحجم", "Partial Close 50%")}
                              >
                                50%
                              </button>
                              <button
                                type="button"
                                onClick={() => reversePaperOrder(o.id, mark)}
                                className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent inline-flex items-center gap-0.5"
                                title={tx("عكس الاتجاه فوراً", "Reverse Position")}
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>{tx("عكس", "Rev")}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => closePaperOrder(o.id, mark)}
                                className="px-2 py-0.5 rounded bg-down/15 border border-down/40 text-down hover:bg-down hover:text-white text-xs"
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
                <table className="w-full text-start font-mono text-xs">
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
                        <td className="py-1.5 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <AssetIcon symbol={o.symbol} size={16} />
                            <span>{o.symbol}</span>
                          </span>
                        </td>
                        <td className={o.side === "buy" ? "text-up" : "text-down"}>
                          {o.side.toUpperCase()} {o.orderType.toUpperCase()}
                        </td>
                        <td dir="ltr" className="py-1.5 text-end">{formatAssetPrice(o.limitPrice ?? o.entryPrice, o.symbol)}</td>
                        <td dir="ltr" className="py-1.5 text-end">{o.qty}</td>
                        <td dir="ltr" className="py-1.5 text-end text-muted">
                          {editingOrderId === o.id ? (
                            <div className="inline-flex items-center gap-1 justify-end">
                              <input
                                type="number"
                                step="any"
                                value={editSl}
                                onChange={(e) => setEditSl(e.target.value)}
                                placeholder="SL"
                                className="w-20 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
                              />
                              <input
                                type="number"
                                step="any"
                                value={editTp}
                                onChange={(e) => setEditTp(e.target.value)}
                                placeholder="TP"
                                className="w-20 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
                              />
                              <button
                                type="button"
                                onClick={() => saveInlineSlTp(o.id)}
                                className="p-0.5 text-up hover:opacity-80"
                                title={tx("حفظ", "Save")}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingOrderId(null)}
                                className="p-0.5 text-muted hover:text-down"
                                title={tx("إلغاء", "Cancel")}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openInlineSlTp(o.id, o.sl, o.tp)}
                              className="inline-flex items-center gap-1 hover:text-text"
                              title={tx("تعديل الوقف والهدف", "Edit SL / TP")}
                            >
                              <span>
                                {o.sl ? formatAssetPrice(o.sl, o.symbol) : "--"} / {o.tp ? formatAssetPrice(o.tp, o.symbol) : "--"}
                              </span>
                              <Pencil className="w-3 h-3 opacity-60" />
                            </button>
                          )}
                        </td>
                        <td className="py-1.5 text-end">
                          <button
                            type="button"
                            onClick={() => cancelPaperOrder(o.id)}
                            className="px-2 py-0.5 rounded border border-border hover:border-down text-down text-xs"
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

          {paperTerminalTab === "history" && (() => {
            const historySymbols = Array.from(new Set(closedOrders.map((o) => o.symbol)));
            const filteredClosed = closedOrders.filter((o) => {
              if (historySymbolFilter !== "all" && o.symbol !== historySymbolFilter) return false;
              if (historyOutcomeFilter === "wins" && (o.realizedPnl ?? 0) <= 0) return false;
              if (historyOutcomeFilter === "losses" && (o.realizedPnl ?? 0) >= 0) return false;
              return true;
            });
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted text-xs me-1">{tx("سجل الصفقات والمراجعة", "Trade Journal")}</span>
                    {historySymbols.length > 1 && (
                      <select
                        value={historySymbolFilter}
                        onChange={(e) => setHistorySymbolFilter(e.target.value)}
                        aria-label={tx("فلتر الرمز", "Symbol Filter")}
                        className="rounded border border-border bg-surface-2 px-2 py-0.5 text-xs text-text font-mono"
                      >
                        <option value="all">{tx("كل الرموز", "All Symbols")}</option>
                        {historySymbols.map((sym) => (
                          <option key={sym} value={sym}>
                            {sym}
                          </option>
                        ))}
                      </select>
                    )}
                    {(["all", "wins", "losses"] as const).map((out) => (
                      <button
                        key={out}
                        type="button"
                        onClick={() => setHistoryOutcomeFilter(out)}
                        className={`px-2 py-0.5 rounded border text-xs ${
                          historyOutcomeFilter === out
                            ? "border-accent bg-accent/15 text-accent font-semibold"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {out === "all" ? tx("الكل", "All") : out === "wins" ? tx("رابحة", "Wins") : tx("خاسرة", "Losses")}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {journalAnalytics.totalTrades > 0 && (
                      <div className="hidden sm:flex items-center gap-1.5 me-1 font-mono tabular-nums text-[11px]">
                        <span
                          dir="ltr"
                          className={`px-1.5 py-0.5 rounded glass-chip ${
                            journalAnalytics.expectancyDollars >= 0 ? "text-up" : "text-down"
                          }`}
                        >
                          Exp {journalAnalytics.expectancyDollars >= 0 ? "+" : "-"}$
                          {Math.abs(journalAnalytics.expectancyDollars).toFixed(0)}
                        </span>
                        <span dir="ltr" className="px-1.5 py-0.5 rounded glass-chip text-accent">
                          PF{" "}
                          {journalAnalytics.profitFactor === null
                            ? "--"
                            : journalAnalytics.profitFactor === Infinity
                            ? "∞"
                            : journalAnalytics.profitFactor.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <Link
                      href="/journal"
                      className="flex items-center gap-1 px-2 py-1 rounded glass-chip-active text-xs font-medium hover:opacity-90"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{tx("العرض الكامل", "Full View")}</span>
                    </Link>
                    {closedOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={exportHistoryCsv}
                        className="flex items-center gap-1 px-2 py-1 rounded glass-chip hover:text-text text-xs"
                      >
                        <Download className="w-3 h-3" />
                        CSV
                      </button>
                    )}
                  </div>
                </div>
                {filteredClosed.length === 0 ? (
                  <div className="py-8 text-center text-muted">
                    {closedOrders.length === 0
                      ? tx("لا يوجد سجل صفقات مغلقة بعد.", "No closed trade history yet.")
                      : tx("لا توجد صفقات مطابقة للفلتر.", "No trades match current filter.")}
                  </div>
                ) : (
                  <table className="w-full text-start font-mono text-xs">
                    <thead className="border-b border-border text-muted font-sans">
                      <tr>
                        <th className="py-1 text-start">{tx("الرمز", "Symbol")}</th>
                        <th className="py-1 text-end">{tx("الدخول", "Entry")}</th>
                        <th className="py-1 text-end">{tx("الخروج", "Exit")}</th>
                        <th className="py-1 text-end">{tx("الربح", "PnL")}</th>
                        <th className="py-1 text-end">R</th>
                        <th className="py-1 text-start ps-2">{tx("الإعداد / الخطأ", "Tags")}</th>
                        <th className="py-1 text-start ps-2">{tx("الملاحظة", "Journal")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {filteredClosed.slice(0, 50).map((o) => (
                        <tr key={o.id}>
                          <td className="py-1 font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <AssetIcon symbol={o.symbol} size={16} />
                              <span>{o.symbol}</span>
                              <span className={o.side === "buy" ? "text-up" : "text-down"}>
                                ({o.side === "buy" ? "L" : "S"})
                              </span>
                            </span>
                          </td>
                          <td dir="ltr" className="py-1 text-end">{formatAssetPrice(o.entryPrice, o.symbol)}</td>
                          <td dir="ltr" className="py-1 text-end">{o.exitPrice ? formatAssetPrice(o.exitPrice, o.symbol) : "--"}</td>
                          <td dir="ltr" className={`py-1 text-end font-semibold ${(o.realizedPnl ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                            {(o.realizedPnl ?? 0) >= 0 ? "+" : ""}${(o.realizedPnl ?? 0).toFixed(2)}
                          </td>
                          <td dir="ltr" className="py-1 text-end text-accent">{o.rMultiple !== undefined ? `${o.rMultiple}R` : "--"}</td>
                          <td className="py-1 ps-2 font-sans">
                            <div className="flex items-center gap-1 flex-wrap">
                              {o.setupTag && (
                                <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-xs">
                                  {getTagLabel(o.setupTag, SETUP_TAG_OPTIONS, locale)}
                                </span>
                              )}
                              <select
                                value={journalOverrides[o.id]?.emotionTags?.[0] ?? ""}
                                onChange={(e) =>
                                  setOrderOverride(o.id, {
                                    emotionTags: e.target.value ? [e.target.value] : [],
                                  })
                                }
                                aria-label={tx("الحالة النفسية", "Emotion Tag")}
                                className="rounded glass-input px-1 py-0.5 text-[11px] text-muted hover:text-text outline-none"
                              >
                                <option value="">{tx("+ شعور", "+ Emotion")}</option>
                                {EMOTION_TAG_OPTIONS.map((em) => (
                                  <option key={em.value} value={em.value}>
                                    {locale === "ar" ? em.labelAr : em.labelEn}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={journalOverrides[o.id]?.mistakeTags?.[0] ?? o.mistakeTag ?? ""}
                                onChange={(e) => {
                                  const val = e.target.value || undefined;
                                  updatePaperOrder(o.id, { mistakeTag: val });
                                  setOrderOverride(o.id, {
                                    mistakeTags: val ? [val] : [],
                                  });
                                }}
                                aria-label={tx("وسم الخطأ", "Mistake Tag")}
                                className="rounded glass-input px-1 py-0.5 text-[11px] text-muted hover:text-text outline-none"
                              >
                                <option value="">{tx("+ خطأ", "+ Mistake")}</option>
                                {MISTAKE_TAG_OPTIONS.map((m) => (
                                  <option key={m.value} value={m.value}>
                                    {locale === "ar" ? m.labelAr : m.labelEn}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="py-1 text-start ps-2 text-muted font-sans max-w-[200px]">
                            {editingNoteId === o.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const cleanNote = editNoteText.trim();
                                  updatePaperOrder(o.id, { note: cleanNote || undefined });
                                  setOrderOverride(o.id, { notes: cleanNote });
                                  setEditingNoteId(null);
                                }}
                                className="flex items-center gap-1"
                              >
                                <input
                                  type="text"
                                  value={editNoteText}
                                  onChange={(e) => setEditNoteText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Escape") setEditingNoteId(null);
                                  }}
                                  placeholder={tx("أضف ملاحظة…", "Add journal note…")}
                                  aria-label={tx("تحرير الملاحظة", "Edit journal note")}
                                  autoFocus
                                  className="w-32 rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text outline-none focus:border-accent"
                                />
                                <button
                                  type="submit"
                                  className="p-0.5 text-up hover:opacity-80"
                                  title={tx("حفظ الملاحظة", "Save note")}
                                  aria-label={tx("حفظ الملاحظة", "Save note")}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="p-0.5 text-muted hover:text-down"
                                  title={tx("إلغاء", "Cancel")}
                                  aria-label={tx("إلغاء", "Cancel")}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(o.id);
                                  setEditNoteText(o.note ?? "");
                                }}
                                className="inline-flex items-center gap-1 max-w-full text-start hover:text-text"
                                title={tx("تعديل الملاحظة", "Edit journal note")}
                              >
                                <span className="truncate">{o.note || tx("إضافة ملاحظة", "Add note")}</span>
                                <Pencil className="w-3 h-3 shrink-0 opacity-60" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })()}

          {paperTerminalTab === "stats" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 font-mono">
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("نسبة النجاح", "Win Rate")}</div>
                  <div className="text-sm font-bold text-text">{stats.winRate.toFixed(1)}%</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("معامل الربح", "Profit Factor")}</div>
                  <div className="text-sm font-bold text-accent">{stats.profitFactor.toFixed(2)}</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("متوسط R", "Average R")}</div>
                  <div className="text-sm font-bold text-text">{stats.avgR.toFixed(2)}R</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("أقصى تراجع", "Max Drawdown")}</div>
                  <div className="text-sm font-bold text-down">{stats.maxDrawdownPct.toFixed(2)}%</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("عدد الصفقات", "Closed Trades")}</div>
                  <div className="text-sm font-bold text-text">{stats.totalTrades}</div>
                </div>
                <div className="p-2 rounded border border-border bg-surface-2">
                  <div className="text-xs text-muted font-sans">{tx("صافي العائد", "Net PnL")}</div>
                  <div dir="ltr" className={`text-sm font-bold ${stats.netPnl >= 0 ? "text-up" : "text-down"}`}>
                    {stats.netPnl >= 0 ? "+" : ""}${stats.netPnl.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Equity Curve SVG */}
                <div className="p-2.5 rounded border border-border bg-surface-2/60">
                  <div className="flex items-center justify-between mb-1.5 text-xs font-semibold">
                    <span className="flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-accent" />
                      {tx("منحنى حقوق الملكية", "Equity Curve")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMcGrid((p) => !p)}
                      className="text-xs px-2 py-0.5 rounded border border-accent/40 text-accent hover:bg-accent/10"
                    >
                      {showMcGrid ? tx("إخفاء مونت كارلو", "Hide Monte Carlo / What-If") : tx("تشغيل مونت كارلو (1000) & ماذا لو؟", "Run Monte Carlo (1,000) & What-If")}
                    </button>
                  </div>
                  {(() => {
                    const pts = stats.equityCurve;
                    const base = paperAccount.initialBalance;
                    const min = Math.min(...pts, base);
                    const max = Math.max(...pts, base);
                    const span = Math.max(1, max - min);
                    const W = 320;
                    const H = 88;
                    const padTop = 10;
                    const padBot = 14;
                    const mapY = (v: number) =>
                      H - padBot - ((v - min) / span) * (H - padTop - padBot);
                    const mapX = (i: number) =>
                      pts.length <= 1 ? W / 2 : 12 + (i / (pts.length - 1)) * (W - 24);

                    const coords = pts.map((v, i) => ({ x: mapX(i), y: mapY(v), v }));
                    const poly = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
                    const baseY = mapY(base);

                    // Compute peak-to-valley drawdown fill path
                    let runningPeak = pts[0] ?? base;
                    const peakCoords = pts.map((v, i) => {
                      if (v > runningPeak) runningPeak = v;
                      return { x: mapX(i), y: mapY(runningPeak), peak: runningPeak, v };
                    });
                    const ddAreaPath =
                      coords.length > 1
                        ? [
                            `M ${coords[0].x.toFixed(1)} ${peakCoords[0].y.toFixed(1)}`,
                            ...coords.slice(1).map((p, idx) => `L ${p.x.toFixed(1)} ${peakCoords[idx + 1].y.toFixed(1)}`),
                            ...[...coords].reverse().map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
                            "Z",
                          ].join(" ")
                        : "";

                    const hoverPt =
                      eqHoverIdx !== null && eqHoverIdx >= 0 && eqHoverIdx < coords.length
                        ? { ...coords[eqHoverIdx], ...peakCoords[eqHoverIdx], idx: eqHoverIdx }
                        : null;
                    const hoverDdPct =
                      hoverPt && hoverPt.peak > 0
                        ? Math.max(0, ((hoverPt.peak - hoverPt.v) / hoverPt.peak) * 100)
                        : 0;

                    return (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono text-muted" dir="ltr">
                          <span>Min: ${min.toFixed(0)}</span>
                          {hoverPt ? (
                            <span className="text-text font-semibold">
                              #{hoverPt.idx}: ${hoverPt.v.toFixed(2)} (DD -{hoverDdPct.toFixed(1)}%)
                            </span>
                          ) : (
                            <span>Max: ${max.toFixed(0)}</span>
                          )}
                        </div>
                        <svg
                          viewBox={`0 0 ${W} ${H}`}
                          className="w-full h-24 overflow-visible"
                          onMouseLeave={() => setEqHoverIdx(null)}
                          onMouseMove={(e) => {
                            if (coords.length === 0) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                            const idx = Math.round(relX * (coords.length - 1));
                            setEqHoverIdx(idx);
                          }}
                        >
                          <line
                            x1={12}
                            y1={baseY}
                            x2={W - 12}
                            y2={baseY}
                            stroke="currentColor"
                            strokeOpacity="0.25"
                            strokeDasharray="3 3"
                          />
                          {ddAreaPath && <path d={ddAreaPath} fill="rgba(244,63,94,0.16)" />}
                          <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={poly} />
                          {hoverPt && (
                            <>
                              <line
                                x1={hoverPt.x}
                                y1={padTop}
                                x2={hoverPt.x}
                                y2={H - padBot}
                                stroke="var(--accent)"
                                strokeOpacity="0.45"
                                strokeDasharray="2 2"
                              />
                              <circle cx={hoverPt.x} cy={hoverPt.y} r="3.5" fill="var(--accent)" />
                            </>
                          )}
                        </svg>
                      </div>
                    );
                  })()}
                </div>

                {/* Automatic Coach + Per-Symbol PnL Breakdown */}
                <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-2.5">
                  <div>
                    <div className="text-xs font-semibold text-text mb-1">{tx("المدرب التلقائي للسلوك", "Automatic Execution Coach")}</div>
                    <ul className="space-y-1 text-xs text-muted leading-relaxed">
                      {stats.coachNotesAr.map((n, i) => (
                        <li key={i}>• {tx(n, stats.coachNotesEn[i] ?? n)}</li>
                      ))}
                    </ul>
                  </div>
                  {stats.perSymbolPnl.length > 0 && (
                    <div className="border-t border-border pt-2">
                      <div className="text-xs font-semibold text-text mb-1">
                        {tx("الأداء حسب الرمز", "Per-Symbol Breakdown")}
                      </div>
                      <div className="space-y-1 font-mono text-xs max-h-24 overflow-y-auto">
                        {stats.perSymbolPnl.map((row) => (
                          <div key={row.symbol} className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-text font-semibold min-w-0">
                              <AssetIcon symbol={row.symbol} size={15} />
                              <span className="truncate">{row.symbol}</span>
                              <span className="text-muted font-normal shrink-0">
                                ({row.wins}/{row.trades})
                              </span>
                            </span>
                            <span dir="ltr" className={row.netPnl >= 0 ? "text-up" : "text-down"}>
                              {row.netPnl >= 0 ? "+" : ""}${row.netPnl.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {showMcGrid && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {mc && mc.runs > 0 ? (
                    <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-1 font-mono text-xs">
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
                    <div className="p-2.5 rounded border border-border bg-surface-2/60 text-muted text-xs">
                      {tx("يلزم صفقات مغلقة لحساب مونت كارلو.", "Closed trades required for Monte Carlo simulation.")}
                    </div>
                  )}

                  <div className="p-2.5 rounded border border-border bg-surface-2/60 space-y-1.5">
                    <div className="font-semibold text-xs text-text">{tx("شبكة ماذا لو؟ (مضاعفات الوقف والهدف)", "What-If SL/TP Multiplier Matrix")}</div>
                    {whatIf.length === 0 ? (
                      <div className="text-muted text-xs">{tx("لا توجد بيانات صفقات.", "No closed trade data.")}</div>
                    ) : (
                      <div className="grid grid-cols-6 gap-1 font-mono text-xs">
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

          {paperTerminalTab === "strategy" && (() => {
            const strategyScripts = customScripts.filter((s) => Boolean(s.result?.strategy));
            const activeScr = strategyScripts[0];
            if (!activeScr || !activeScr.result?.strategy) {
              return (
                <div className="p-4 flex flex-col items-center justify-center text-center gap-2 text-xs text-muted">
                  <p>{tx("لا توجد استراتيجية نشطة على الشارت حالياً.", "No active strategy script on chart yet.")}</p>
                  <button
                    type="button"
                    onClick={() => setScriptEditorOpen(true)}
                    className="px-3 py-1.5 rounded bg-accent text-white font-medium hover:bg-accent-hover"
                  >
                    {tx("فتح محرر مرصاد لتشغيل استراتيجية", "Open MersadScript Editor")}
                  </button>
                </div>
              );
            }
            const snapBars = chartActionsRef.current?.getSnapshot?.()?.bars ?? [];
            return (
              <div className="p-3">
                <StrategyTesterView
                  compact
                  strategy={activeScr.result.strategy}
                  scriptTitle={activeScr.title}
                  symbol={symbol}
                  candles={snapBars}
                  source={activeScr.source}
                  language={activeScr.language}
                  inputs={activeScr.inputs}
                  inputDefs={activeScr.inputDefs}
                  autoForwardPaper={Boolean(activeScr.autoForwardPaper)}
                  onToggleAutoForward={() => toggleScriptAutoPaper(activeScr.id)}
                  onCreateAlertFromScript={() => {
                    setPrefillSymbol(symbol);
                    setAlertsModalOpen(true);
                  }}
                  onJumpToTime={(ts) => chartActionsRef.current?.scrollToTimestamp?.(ts)}
                  onApplyOptimizedInputs={(patch) => updateCustomScriptInputs(activeScr.id, patch)}
                />
              </div>
            );
          })()}
        </div>
      )}
    </section>
  );
};
