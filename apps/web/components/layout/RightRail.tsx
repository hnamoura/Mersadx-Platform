"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  Activity, Bell, Briefcase, Calendar, Filter, HelpCircle, Layers, List,
  Newspaper, PencilRuler, Pin, Plus, Radar, Sparkles, Table2, X,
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
  fetchCryptoIndicesQuotes,
  fetchUnifiedQuote,
} from "@/lib/market-data";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import { resolvePortfolioQuote } from "@/lib/portfolio-utils";
import { useChartStore, type RightRailTabId } from "@/lib/store";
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
  } = useChartStore();
  const { dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const { allTickers } = useBinanceTickers();
  const [tab, setTab] = React.useState<RightRailTabId>("watchlist");
  const [railMoreOpen, setRailMoreOpen] = React.useState(false);
  const railMoreRef = React.useRef<HTMLDivElement>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(true);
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
      await Promise.all(
        uncurated.map(async (sym) => {
          try {
            const q = await fetchUnifiedQuote(sym);
            if (q) {
              const clean = stripSymbolWorkspaceTag(sym);
              next[sym] = { lastPrice: q.price, priceChangePercent: q.pct };
              next[clean] = { lastPrice: q.price, priceChangePercent: q.pct };
              next[clean.toUpperCase()] = { lastPrice: q.price, priceChangePercent: q.pct };
            }
          } catch {
            // ignore
          }
        })
      );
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

  const asideElement = (drawerOpen || mobileOpen) ? (
        <aside
          dir={dir}
          className={
            isMobileViewport && mobileOpen
              ? "w-full flex-1 min-h-0 flex flex-col p-3 overflow-hidden"
              : "w-[260px] lg:w-[276px] min-h-0 border-s border-border glass-panel shrink-0 flex flex-col p-2 overflow-hidden"
          }
          aria-label="Watchlist"
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <div className={isMobileViewport && mobileOpen ? "hidden" : "flex items-center justify-between gap-2 mb-2 border-b border-border pb-1.5 text-xs"}>
            <span className="font-semibold text-text">
              {tx(
                RAIL_BUTTONS.find((b) => b.id === tab)?.ar ?? "",
                RAIL_BUTTONS.find((b) => b.id === tab)?.en ?? ""
              )}
            </span>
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

  return (
    <div className="hidden md:flex shrink-0 h-full bg-transparent">
      {asideElement}

      {/* Right Vertical Pinned Edge Rail (44px-48px) + "+" Overflow Customization */}
      <nav
        className="relative w-11 md:w-12 border-s border-border glass-panel shrink-0 flex flex-col items-center py-1.5 gap-1 no-select overflow-y-auto overflow-x-hidden no-scrollbar"
        aria-label={tx("شريط الأدوات الجانبي", "Right Icon Rail")}
      >
        {RAIL_BUTTONS.filter((btn) => pinnedRightRailTabs.includes(btn.id)).map((btn) => {
          const Icon = btn.icon;
          const active = drawerOpen && tab === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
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
                className="fixed end-14 top-14 z-[90] w-64 max-h-[75vh] overflow-y-auto rounded-xl glass-floating p-2 space-y-1 text-xs"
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
    </div>
  );
};
