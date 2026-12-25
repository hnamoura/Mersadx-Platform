"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  Activity, Bell, Briefcase, Calendar, Filter, HelpCircle, Layers, List,
  Newspaper, PanelLeft, PanelRight, PencilRuler, Pin, Plus, Radar, Sparkles, Table2, X,
} from "lucide-react";
import {
  detectAssetClass,
  isDelayedSymbol,
  isWatchlistSectionEntry,
  parseSymbolDescriptor,
  stripSymbolWorkspaceTag,
} from "@mersadx/shared";
import { OrderBookTape } from "@/components/chart/OrderBookTape";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { WatchlistRailTab } from "@/components/layout/WatchlistRailTab";
import { AIHistoryRailTab } from "@/components/layout/AIHistoryRailTab";
import { QARailTab } from "@/components/layout/QARailTab";
import { DataWindowRailTab } from "@/components/layout/DataWindowRailTab";
import { NewsRailTab } from "@/components/layout/NewsRailTab";
import { CalendarRailTab } from "@/components/layout/CalendarRailTab";
import { AlertsRailTab } from "@/components/layout/AlertsRailTab";
import { ObjectsRailTab } from "@/components/layout/ObjectsRailTab";
import { DrawingsManagerTab } from "@/components/layout/DrawingsManagerTab";
import { isDrawingOnSymbol } from "@/lib/drawing-helpers";
import { ScreenerRailTab } from "@/components/layout/ScreenerRailTab";
import { RadarRailTab } from "@/components/layout/RadarRailTab";
import { PortfolioRailTab } from "@/components/layout/PortfolioRailTab";
import { useLocale } from "@/lib/locale";
import {
  fetchMarketQuotes,
  fetchMarketQuotesBatch,
  fetchCryptoIndicesQuotes,
  isDocumentHidden,
} from "@/lib/market-data";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import { resolvePortfolioQuote } from "@/lib/portfolio-utils";
import { useChartStore, type RightRailTabId } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import {
  RIGHT_RAIL_DEFAULT_WIDTH,
  RIGHT_RAIL_MAX_WIDTH,
  RIGHT_RAIL_MIN_WIDTH,
  useUIStore,
} from "@/lib/stores/ui-store";
import { useBinanceTickers } from "@/lib/use-binance-tickers";

interface WatchlistProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Watchlist: React.FC<WatchlistProps> = ({ mobileOpen = false, onCloseMobile }) => {
  const {
    symbol: activeSymbol,
    setSymbol,
    watchlist,
    watchlists,
    activeWatchlistId,
    setActiveWatchlistId,
    createWatchlist,
    renameWatchlist,
    deleteWatchlist,
    importWatchlistSymbols,
    removeFromWatchlist,
    reorderWatchlist,
    symbolFlags,
    toggleSymbolFlag,
    setSymbolSearchOpen,
    alerts,
    toggleAlert,
    removeAlert,
    setAlertsModalOpen,
    setPrefillAlertPrice,
    hoveredCandle,
    drawings,
    aiZones,
    aiSummaryAr,
    aiSummaryEn,
    aiHistory,
    setAIAnalysis,
    setAIAnalysisPayload,
    setAIBannerVisible,
    chartActionsRef,
    symbolNotes,
    setSymbolNote,
    portfolioEntries: portfolio,
    pinnedRightRailTabs,
    togglePinnedRightRailTab,
    lockTerminalRails,
  } = useChartStore();
  const rightRailWidth = useUIStore((s) => s.rightRailWidth);
  const rightRailCollapsed = useUIStore((s) => s.rightRailCollapsed);
  const rightRailSide = useUIStore((s) => s.rightRailSide);
  const dockLayoutHydrated = useUIStore((s) => s.dockLayoutHydrated);
  const setRightRailWidth = useUIStore((s) => s.setRightRailWidth);
  const setRightRailCollapsed = useUIStore((s) => s.setRightRailCollapsed);
  const toggleRightRailSide = useUIStore((s) => s.toggleRightRailSide);
  const hydrateDockLayout = useUIStore((s) => s.hydrateDockLayout);
  const persistDockLayout = useUIStore((s) => s.persistDockLayout);

  const { dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const { allTickers } = useBinanceTickers();
  const [tab, setTab] = React.useState<RightRailTabId>("watchlist");
  const [railMoreOpen, setRailMoreOpen] = React.useState(false);
  const railMoreRef = React.useRef<HTMLDivElement>(null);
  const dragStateRef = React.useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    isVisuallyRight: boolean;
  } | null>(null);

  React.useEffect(() => {
    if (!dockLayoutHydrated) hydrateDockLayout();
  }, [dockLayoutHydrated, hydrateDockLayout]);

  const drawerOpen = !rightRailCollapsed;
  const setDrawerOpen = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const currentOpen = !useUIStore.getState().rightRailCollapsed;
      const resolved = typeof next === "function" ? next(currentOpen) : next;
      setRightRailCollapsed(!resolved);
      persistDockLayout();
    },
    [setRightRailCollapsed, persistDockLayout]
  );

  // Allow AI Chat action bus to open ANY right-rail tab, including unpinned tabs (news, calendar, portfolio, ai)
  const validRightRailTabs = React.useMemo(
    () =>
      new Set<RightRailTabId>([
        "watchlist",
        "dom",
        "screener",
        "radar",
        "qa",
        "drawings",
        "objects",
        "alerts",
        "data",
        "portfolio",
        "calendar",
        "news",
        "ai",
      ]),
    []
  );

  React.useEffect(() => {
    const onOpenTab = (ev: Event) => {
      const requested = String(
        (ev as CustomEvent<{ tab?: string }>).detail?.tab ?? ""
      )
        .trim()
        .toLowerCase() as RightRailTabId;
      if (!validRightRailTabs.has(requested)) return;
      setTab(requested);
      setDrawerOpen(true);
    };
    window.addEventListener("mersadx:right-rail-open-tab", onOpenTab);
    return () => window.removeEventListener("mersadx:right-rail-open-tab", onOpenTab);
  }, [setDrawerOpen, validRightRailTabs]);

  // Consume any queued right-rail tab requested before navigating to /chart
  const pendingRightRailTab = useAIChatStore((s) => s.pendingRightRailTab);
  React.useEffect(() => {
    if (!pendingRightRailTab) return;
    const consumed = useAIChatStore.getState().consumePendingRightRailTab();
    if (!consumed) return;
    const requested = consumed.trim().toLowerCase() as RightRailTabId;
    if (!validRightRailTabs.has(requested)) return;
    setTab(requested);
    setDrawerOpen(true);
  }, [pendingRightRailTab, setDrawerOpen, validRightRailTabs]);

  const effectiveRtl = lockTerminalRails ? false : dir === "rtl";
  const isVisuallyRight =
    (rightRailSide === "end" && !effectiveRtl) ||
    (rightRailSide === "start" && effectiveRtl);

  const handleResizePointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startWidth: useUIStore.getState().rightRailWidth,
        isVisuallyRight,
      };
    },
    [isVisuallyRight]
  );

  const handleResizePointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      const delta = st.isVisuallyRight ? st.startX - e.clientX : e.clientX - st.startX;
      setRightRailWidth(st.startWidth + delta);
    },
    [setRightRailWidth]
  );

  const handleResizePointerUp = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore if already released
      }
      dragStateRef.current = null;
      persistDockLayout();
    },
    [persistDockLayout]
  );

  const handleResizeDoubleClick = React.useCallback(() => {
    setRightRailWidth(RIGHT_RAIL_DEFAULT_WIDTH);
    persistDockLayout();
  }, [setRightRailWidth, persistDockLayout]);

  const handleResizeKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = 16;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const delta = isVisuallyRight ? step : -step;
        setRightRailWidth(useUIStore.getState().rightRailWidth + delta);
        persistDockLayout();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const delta = isVisuallyRight ? -step : step;
        setRightRailWidth(useUIStore.getState().rightRailWidth + delta);
        persistDockLayout();
      } else if (e.key === "Home") {
        e.preventDefault();
        setRightRailWidth(RIGHT_RAIL_DEFAULT_WIDTH);
        persistDockLayout();
      }
    },
    [isVisuallyRight, setRightRailWidth, persistDockLayout]
  );

  // Fallback cleanup if pointer release occurs outside the captured element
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
  const [delayedQuotesMap, setDelayedQuotesMap] = React.useState<
    Record<string, { lastPrice: number; priceChangePercent: number }>
  >({});

  React.useEffect(() => {
    const activeItems = [
      ...watchlist.filter((w) => !isWatchlistSectionEntry(w.symbol)),
      ...portfolio.map((p) => ({ symbol: p.symbol, order: 0 })),
    ];
    if (activeItems.length === 0) return;

    const binanceSet = new Set(allTickers.map((t) => t.symbol));
    const delayedClasses = Array.from(
      new Set(
        activeItems
          .filter((w) => isDelayedSymbol(w.symbol))
          .map((w) => detectAssetClass(w.symbol))
          .filter((cls): cls is Exclude<ReturnType<typeof detectAssetClass>, "crypto"> => cls !== "crypto")
      )
    );
    const hasCryptoIndices = activeItems.some((w) => parseSymbolDescriptor(w.symbol).isCryptoIndex);
    const missingForSingleQuote = activeItems
      .filter((w) => {
        const desc = parseSymbolDescriptor(w.symbol);
        if (desc.isCryptoIndex) return false;
        if (desc.sourceKind === "binance_spot" && binanceSet.has(desc.symbolWithoutPrefix.toUpperCase())) {
          return false;
        }
        return !binanceSet.has(stripSymbolWorkspaceTag(w.symbol).toUpperCase());
      })
      .map((w) => w.symbol)
      .slice(0, 16);

    if (delayedClasses.length === 0 && !hasCryptoIndices && missingForSingleQuote.length === 0) return;
    let active = true;
    const loadExtraQuotes = async () => {
      if (isDocumentHidden()) return;
      const next: Record<string, { lastPrice: number; priceChangePercent: number }> = {};
      for (const cls of delayedClasses) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            next[q.symbol] = { lastPrice: q.price, priceChangePercent: q.changePercent };
          }
        } catch {
          // ignore offline API cleanly
        }
      }
      if (hasCryptoIndices) {
        try {
          const idxRows = await fetchCryptoIndicesQuotes();
          for (const q of idxRows) {
            next[q.symbol] = { lastPrice: q.price, priceChangePercent: q.changePercent };
          }
        } catch {
          // ignore
        }
      }
      const uncurated = missingForSingleQuote.filter((sym) => {
        const clean = stripSymbolWorkspaceTag(sym).toUpperCase();
        return !next[clean] && !next[sym];
      });
      if (uncurated.length > 0) {
        try {
          const batchQuotes = await fetchMarketQuotesBatch(uncurated);
          for (const [sym, q] of Object.entries(batchQuotes)) {
            if (!q || !Number.isFinite(q.price)) continue;
            const clean = stripSymbolWorkspaceTag(sym);
            const row = { lastPrice: q.price, priceChangePercent: q.changePercent };
            next[sym] = row;
            next[clean] = row;
            next[clean.toUpperCase()] = row;
          }
        } catch {
          // ignore
        }
      }
      if (active && Object.keys(next).length > 0) {
        setDelayedQuotesMap((prev) => ({ ...prev, ...next }));
      }
    };
    void loadExtraQuotes();
    const id = setInterval(() => void loadExtraQuotes(), 30000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watchlist, portfolio, allTickers]);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { lastPrice: number; priceChangePercent: number }>();
    for (const t of allTickers) m.set(t.symbol, t);
    for (const [sym, q] of Object.entries(delayedQuotesMap)) {
      if (!m.has(sym)) m.set(sym, q);
    }
    return m;
  }, [allTickers, delayedQuotesMap]);

  const getRailQuote = React.useCallback(
    (sym: string) => resolvePortfolioQuote(sym, tickerMap),
    [tickerMap]
  );

  const navWatchlist = React.useMemo(
    () => watchlist.filter((w) => !isWatchlistSectionEntry(w.symbol)),
    [watchlist]
  );

  React.useEffect(() => {
    if (tab !== "watchlist" || (!drawerOpen && !mobileOpen) || navWatchlist.length === 0) return;
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }
      e.preventDefault();
      const idx = navWatchlist.findIndex((w) => w.symbol === activeSymbol);
      const safeIdx = idx < 0 ? 0 : idx;
      if (e.key === "ArrowDown") {
        const next = navWatchlist[(safeIdx + 1) % navWatchlist.length];
        if (next) setSymbol(next.symbol);
      } else {
        const prev = navWatchlist[(safeIdx - 1 + navWatchlist.length) % navWatchlist.length];
        if (prev) setSymbol(prev.symbol);
      }
    };
    window.addEventListener("keydown", onDocKey);
    return () => window.removeEventListener("keydown", onDocKey);
  }, [tab, drawerOpen, mobileOpen, navWatchlist, activeSymbol, setSymbol]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (tab !== "watchlist" || navWatchlist.length === 0) return;
    const idx = navWatchlist.findIndex((w) => w.symbol === activeSymbol);
    const safeIdx = idx < 0 ? 0 : idx;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = navWatchlist[(safeIdx + 1) % navWatchlist.length];
      if (next) setSymbol(next.symbol);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = navWatchlist[(safeIdx - 1 + navWatchlist.length) % navWatchlist.length];
      if (prev) setSymbol(prev.symbol);
    }
  };

  const activeSymbolDrawingsCount = React.useMemo(
    () => drawings.filter((d) => isDrawingOnSymbol(d, activeSymbol)).length,
    [drawings, activeSymbol]
  );

  const RAIL_BUTTONS: Array<{
    id: typeof tab;
    icon: React.ElementType;
    ar: string;
    en: string;
    badge?: number;
  }> = [
    { id: "watchlist", icon: List, ar: "قائمة المراقبة", en: "Watchlist" },
    { id: "dom", icon: Activity, ar: "دفتر الأوامر والصفقات", en: "Order Book & Tape" },
    { id: "screener", icon: Filter, ar: "فرز السوق المباشر", en: "In-Chart Screener" },
    { id: "radar", icon: Radar, ar: "رادار السوق والإنذار المبكر", en: "Market Radar" },
    { id: "qa", icon: HelpCircle, ar: "اسأل الشارت", en: "Ask the Chart" },
    { id: "drawings", icon: PencilRuler, ar: "إدارة الرسومات", en: "Drawings Manager", badge: activeSymbolDrawingsCount },
    { id: "objects", icon: Layers, ar: "شجرة الرسومات", en: "Object Tree", badge: drawings.length },
    { id: "alerts", icon: Bell, ar: "التنبيهات", en: "Alerts", badge: alerts.length },
    { id: "data", icon: Table2, ar: "نافذة البيانات", en: "Data Window" },
    { id: "portfolio", icon: Briefcase, ar: "محفظتي", en: "Portfolio" },
    { id: "calendar", icon: Calendar, ar: "المفكرة الاقتصادية", en: "Macro Calendar" },
    { id: "news", icon: Newspaper, ar: "الأخبار", en: "News" },
    { id: "ai", icon: Sparkles, ar: "سجل AI", en: "AI History" },
  ];

  const isStartDocked = rightRailSide === "start";
  const drawerBorderClass = isStartDocked ? "border-e" : "border-s";
  const navBorderClass = isStartDocked ? "border-e" : "border-s";

  const asideElement = (drawerOpen || mobileOpen) ? (
        <aside
          dir={dir}
          style={isMobileViewport && mobileOpen ? undefined : { width: rightRailWidth }}
          className={
            isMobileViewport && mobileOpen
              ? "w-full flex-1 min-h-0 flex flex-col p-3 overflow-hidden"
              : `min-h-0 ${drawerBorderClass} border-border glass-panel shrink-0 flex flex-col p-2 overflow-hidden`
          }
          aria-label="Watchlist"
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <div className={isMobileViewport && mobileOpen ? "hidden" : "flex items-center justify-between gap-2 mb-2 border-b border-border pb-1.5 text-xs"}>
            <span className="font-semibold text-text truncate">
              {tx(
                RAIL_BUTTONS.find((b) => b.id === tab)?.ar ?? "",
                RAIL_BUTTONS.find((b) => b.id === tab)?.en ?? ""
              )}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="right-rail-dock-toggle"
                onClick={() => {
                  toggleRightRailSide();
                  persistDockLayout();
                }}
                className="w-7 h-7 rounded-md glass-chip flex items-center justify-center shrink-0 text-muted hover:text-text"
                title={tx("نقل اللوحة للجهة المقابلة", "Swap panel dock side")}
                aria-label={tx("نقل اللوحة للجهة المقابلة", "Swap panel dock side")}
              >
                {isVisuallyRight ? (
                  <PanelLeft className="w-3.5 h-3.5" />
                ) : (
                  <PanelRight className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mobileOpen && onCloseMobile) onCloseMobile();
                  else setDrawerOpen(false);
                }}
                className="w-7 h-7 rounded-md glass-chip flex items-center justify-center shrink-0"
                aria-label={tx("إغلاق", "Close")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

      {tab === "watchlist" && (
        <WatchlistRailTab
          activeSymbol={activeSymbol}
          setSymbol={setSymbol}
          watchlist={watchlist}
          watchlists={watchlists}
          activeWatchlistId={activeWatchlistId}
          setActiveWatchlistId={setActiveWatchlistId}
          createWatchlist={createWatchlist}
          renameWatchlist={renameWatchlist}
          deleteWatchlist={deleteWatchlist}
          importWatchlistSymbols={importWatchlistSymbols}
          removeFromWatchlist={removeFromWatchlist}
          reorderWatchlist={reorderWatchlist}
          symbolFlags={symbolFlags}
          toggleSymbolFlag={toggleSymbolFlag}
          setSymbolSearchOpen={setSymbolSearchOpen}
          symbolNotes={symbolNotes}
          setSymbolNote={setSymbolNote}
          tickerMap={tickerMap}
          allTickers={allTickers}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "dom" && (
        <div className="flex-1 overflow-y-auto">
          <OrderBookTape symbol={activeSymbol} compact maxLevels={10} />
        </div>
      )}

      {tab === "alerts" && (
        <AlertsRailTab
          alerts={alerts}
          setSymbol={setSymbol}
          setAlertsModalOpen={setAlertsModalOpen}
          setPrefillAlertPrice={setPrefillAlertPrice}
          toggleAlert={toggleAlert}
          removeAlert={removeAlert}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "ai" && (
        <AIHistoryRailTab
          aiZones={aiZones}
          aiSummaryAr={aiSummaryAr}
          aiSummaryEn={aiSummaryEn}
          aiHistory={aiHistory}
          setSymbol={setSymbol}
          setAIAnalysis={setAIAnalysis}
          setAIAnalysisPayload={setAIAnalysisPayload}
          setAIBannerVisible={setAIBannerVisible}
          onCloseMobile={onCloseMobile}
        />
      )}
      {tab === "drawings" && <DrawingsManagerTab />}
      {tab === "objects" && <ObjectsRailTab />}

      {tab === "screener" && (
        <ScreenerRailTab
          allTickers={allTickers}
          activeSymbol={activeSymbol}
          setSymbol={setSymbol}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "radar" && (
        <RadarRailTab
          allTickers={allTickers}
          activeSymbol={activeSymbol}
          setSymbol={setSymbol}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "qa" && (
        <QARailTab activeSymbol={activeSymbol} chartActionsRef={chartActionsRef} />
      )}

      {tab === "data" && (
        <DataWindowRailTab
          activeSymbol={activeSymbol}
          hoveredCandle={hoveredCandle}
          chartActionsRef={chartActionsRef}
        />
      )}

      {tab === "news" && <NewsRailTab activeSymbol={activeSymbol} />}

      {tab === "calendar" && <CalendarRailTab />}

      {tab === "portfolio" && (
        <PortfolioRailTab activeSymbol={activeSymbol} getQuote={getRailQuote} />
      )}
        </aside>
  ) : null;

  if (isMobileViewport && mobileOpen) {
    return (
      <MobileBottomSheet
        open={mobileOpen}
        onClose={() => onCloseMobile?.()}
        title={tx(
          RAIL_BUTTONS.find((b) => b.id === tab)?.ar ?? "قائمة المراقبة",
          RAIL_BUTTONS.find((b) => b.id === tab)?.en ?? "Watchlist"
        )}
        fullHeight
        testId="mobile-watchlist-sheet"
        dir={dir}
      >
        {asideElement}
      </MobileBottomSheet>
    );
  }

  const resizerElement = drawerOpen ? (
    <div
      data-testid="right-rail-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={RIGHT_RAIL_MIN_WIDTH}
      aria-valuemax={RIGHT_RAIL_MAX_WIDTH}
      aria-valuenow={rightRailWidth}
      aria-label={tx("تغيير عرض اللوحة الجانبية", "Resize side panel")}
      tabIndex={0}
      onPointerDown={handleResizePointerDown}
      onPointerMove={handleResizePointerMove}
      onPointerUp={handleResizePointerUp}
      onPointerCancel={handleResizePointerUp}
      onDoubleClick={handleResizeDoubleClick}
      onKeyDown={handleResizeKeyDown}
      title={tx("اسحب لتغيير العرض · نقر مزدوج لإعادة الضبط", "Drag to resize · Double-click to reset")}
      className="w-1.5 shrink-0 cursor-col-resize glass-resizer touch-none focus:outline-none focus:bg-accent/50"
    />
  ) : null;

  const navElement = (
      <nav
        className={`relative w-11 md:w-12 ${navBorderClass} border-border glass-panel shrink-0 flex flex-col items-center py-1.5 gap-1 no-select overflow-y-auto overflow-x-hidden no-scrollbar`}
        aria-label={tx("شريط الأدوات الجانبي", "Right Icon Rail")}
      >
        {RAIL_BUTTONS.filter((btn) => pinnedRightRailTabs.includes(btn.id)).map((btn) => {
          const Icon = btn.icon;
          const active = drawerOpen && tab === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              data-testid={`right-rail-tab-${btn.id}`}
              onClick={() => {
                setRailMoreOpen(false);
                if (tab === btn.id) {
                  setDrawerOpen((o) => !o);
                } else {
                  setTab(btn.id);
                  setDrawerOpen(true);
                }
              }}
              className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                active
                  ? "glass-chip-active"
                  : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
              }`}
              title={tx(btn.ar, btn.en)}
              aria-label={tx(btn.ar, btn.en)}
            >
              <Icon className="w-4 h-4" />
              {typeof btn.badge === "number" && btn.badge > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-xs leading-none font-mono flex items-center justify-center">
                  {btn.badge > 99 ? "99+" : btn.badge}
                </span>
              )}
            </button>
          );
        })}

        {!pinnedRightRailTabs.includes(tab) && (() => {
          const activeExtra = RAIL_BUTTONS.find((b) => b.id === tab);
          if (!activeExtra) return null;
          const Icon = activeExtra.icon;
          return (
            <button
              key={activeExtra.id}
              type="button"
              data-testid={`right-rail-tab-${activeExtra.id}`}
              onClick={() => setDrawerOpen((o) => !o)}
              className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                drawerOpen
                  ? "glass-chip-active"
                  : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
              }`}
              title={tx(activeExtra.ar, activeExtra.en)}
              aria-label={tx(activeExtra.ar, activeExtra.en)}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })()}

        <div ref={railMoreRef} className="mt-1 pt-1 border-t border-border/60">
          <button
            type="button"
            onClick={() => setRailMoreOpen((p) => !p)}
            aria-expanded={railMoreOpen}
            aria-label={tx("المزيد وتخصيص الشريط", "More rail tabs & customize")}
            title={tx("المزيد وتخصيص الشريط", "More rail tabs & customize")}
            className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
              railMoreOpen
                ? "bg-accent text-white"
                : "text-muted hover:text-text hover:bg-surface-2"
            }`}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {railMoreOpen &&
          typeof document !== "undefined" &&
          createPortal(
            <>
              <div
                data-popover-backdrop="true"
                className="fixed inset-0 z-[88] bg-transparent"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setRailMoreOpen(false);
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <div
                dir={dir}
                data-testid="rail-overflow-popover"
                className={`fixed ${isVisuallyRight ? "right-14" : "left-14"} top-14 z-[90] w-64 max-h-[75vh] overflow-y-auto rounded-xl glass-floating p-2 space-y-1 text-xs`}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-1.5 pb-1 border-b border-border/60">
                  <span className="font-semibold text-text">{tx("تخصيص الأدوات الجانبية", "Right Rail & Overflow")}</span>
                  <button
                    type="button"
                    onClick={() => setRailMoreOpen(false)}
                    className="text-muted hover:text-text"
                    aria-label={tx("إغلاق", "Close")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {RAIL_BUTTONS.map((btn) => {
                  const Icon = btn.icon;
                  const isPinned = pinnedRightRailTabs.includes(btn.id);
                  const isCurrent = drawerOpen && tab === btn.id;
                  return (
                    <div
                      key={`more-${btn.id}`}
                      className={`flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 ${
                        isCurrent ? "bg-accent/10 text-accent" : "hover:bg-surface-2 text-text"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setTab(btn.id);
                          setDrawerOpen(true);
                          setRailMoreOpen(false);
                        }}
                        className="flex-1 flex items-center gap-2 text-start min-w-0"
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tx(btn.ar, btn.en)}</span>
                        {typeof btn.badge === "number" && btn.badge > 0 && (
                          <span className="px-1 rounded-full bg-accent/20 text-accent font-mono text-[10px]">
                            {btn.badge}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePinnedRightRailTab(btn.id)}
                        aria-pressed={isPinned}
                        aria-label={
                          isPinned
                            ? tx(`إلغاء تثبيت ${btn.ar}`, `Unpin ${btn.en}`)
                            : tx(`تثبيت ${btn.ar}`, `Pin ${btn.en}`)
                        }
                        title={isPinned ? tx("مثبت في الأعلى", "Pinned") : tx("تثبيت في الأعلى", "Pin to top")}
                        className={`w-6 h-6 rounded flex items-center justify-center shrink-0 transition-colors ${
                          isPinned ? "text-accent bg-accent/15" : "text-muted hover:text-text"
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>,
            document.body
          )}
      </nav>
  );

  return (
    <div className="hidden md:flex shrink-0 h-full bg-transparent">
      {isStartDocked ? (
        <>
          {navElement}
          {asideElement}
          {resizerElement}
        </>
      ) : (
        <>
          {resizerElement}
          {asideElement}
          {navElement}
        </>
      )}
    </div>
  );
};
