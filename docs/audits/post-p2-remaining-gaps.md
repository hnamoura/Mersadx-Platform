# Post-Phase-P2 Competitive Gap Audit: MersadX vs. Vela (LuxAlgo) & Chartavia

**Audit Date:** 2026-12-23  
**Mode:** Strictly Read-Only (`apps/` untouched)  
**Scope:** Code-verified audit of all 23 original gaps (`G-01`–`G-23`) in [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md), all 5 completed build specs (`Phase A`, `Phase B1`, `Phase B2`, `Phase C`, `Phase P2`), and current benchmark capabilities on **Chartavia** & **Vela (LuxAlgo)**.  
**Cost Filter:** Every remaining gap is explicitly tagged as **$0 Buildable** vs. **Requires Paid Third-Party Feed / Regulated Scope**.

---

## 1. Scorecard Summary (Original Audit `G-01` – `G-23`)

Across all **23 original actionable gaps** (`G-01` through `G-23`) audited directly against `apps/web` and `apps/api`:

| Status | Count | Gap IDs |
| :--- | :---: | :--- |
| **DONE (Live & Verified)** | **19** | `G-02`, `G-03`, `G-05`, `G-06`, `G-07`, `G-08`, `G-09`, `G-10`, `G-11`, `G-13`, `G-14`, `G-15`, `G-17`, `G-18`, `G-19`, `G-20`, `G-21`, `G-22`, `G-23` |
| **PARTIAL** | **4** | `G-01`, `G-04`, `G-12`, `G-16` |
| **NOT IMPLEMENTED** | **0** | — |
| **Total Original Gaps** | **23** | **19 Done / 4 Partial / 0 Not Implemented (82.6% Full Completion)** |

---

## 2. Full Code Verification of Original Gaps (`G-01` – `G-23`)

### Table 1 — Remaining Original Audit Gaps (`PARTIAL` / `NOT IMPLEMENTED`)

| ID | Feature | Source | Status | Exact Missing Piece (+ File Path) | $0 Buildable? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **G-01** | Native Footprint charts (real live ticks, stacked imbalances, unfinished auctions, per-bar POC, delta/avg-size modes) | Vela Pro + Chartavia | **PARTIAL** | Live Binance `@aggTrade` stream (`OrderflowStreamManager`), 200-bar ring buffer (`orderflow-footprint.ts`), stacked 3:1 imbalances, unfinished auctions, and `MX_FOOTPRINT` (`chart-indicators.ts`) are live. **Missing:** (1) `avg_size` display mode (only `bid_ask`, `delta`, `total` exist in [indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicators.ts) & [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts)); (2) multi-day historical tick lookback beyond the live session + single 1,000-trade backfill (`BACKFILL_LIMIT = 1000` in [orderflow-stream-manager.ts](file:///c:/Mersadx-Platform/apps/web/lib/orderflow-stream-manager.ts#L15)); (3) non-crypto markets remain gated (by $0 design). | **Yes (Crypto-Only)** — avg-size mode & paginated historical aggTrades/IndexedDB cache at $0; **No (Paid)** for CME/Forex/Stocks |
| **G-04** | Volume Bubbles directly on price bars | Vela Pro | **PARTIAL** | `MX_VOL_BUBBLES` (`chart-indicators.ts`), `volume-bubbles` (`indicators.ts`), and `VolumeBubbleCluster` (`orderflow-footprint.ts`) are live on `/chart`. **Missing:** Historical lookback beyond live session WS ticks + single 1,000-trade backfill ([orderflow-stream-manager.ts](file:///c:/Mersadx-Platform/apps/web/lib/orderflow-stream-manager.ts#L15)), and non-crypto support (by $0 design). | **Yes (Crypto-Only)** — paginated free Binance aggTrades lookback; **No (Paid)** for non-crypto |
| **G-12** | Modular widget / panel docking ergonomics (pop-out / standalone placement for Order Book, Ticket, Journal) | Vela Pro | **PARTIAL** | Phase P2 delivered resizable RightRail (`220–480px`), dock-side swap (`end` ↔ `start`), collapse persistence, and bottom dock height persistence ([ui-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/ui-store.ts), [RightRail.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/RightRail.tsx), [PaperTradingPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/PaperTradingPanel.tsx)). **Missing:** True pop-out / detachable floating widgets or drag-to-reorder workspace panels for Order Book, Order Ticket, and Journal. | **Yes (100% $0)** |
| **G-16** | Standalone `/tools` Hub: Position Size, R:R, Pip Value, Margin, P&L, Compound Growth, Drawdown Recovery, Risk of Ruin, Pivot Points & Global Sessions Clock | Chartavia | **PARTIAL** | `/tools` ([apps/web/app/tools/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/tools/page.tsx)), [tools-calculators.ts](file:///c:/Mersadx-Platform/apps/web/lib/tools-calculators.ts), and [GlobalSessionsClock.tsx](file:///c:/Mersadx-Platform/apps/web/components/tools/GlobalSessionsClock.tsx) ship **5 of 10** originally scoped tools: Position Size, R:R, Pivot Points, Compound Growth, and Global Sessions Clock. **Missing:** Dedicated **Pip Value**, **Drawdown Recovery**, **Risk of Ruin**, and standalone **Margin** / **P&L** calculators. | **Yes (100% $0)** |

### Verified `DONE (Live & Verified)` Original Gaps (19 Items)

| ID | Feature | Verified Code Proof |
| :--- | :--- | :--- |
| **G-02** | TPO / Market Profile (Single Prints, Poor Highs/Lows, IB, Split/Merged) | [quant-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/quant-indicators.ts), [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts), [indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicators.ts) |
| **G-03** | Cumulative Volume Delta (`MX_CVD`, resets, divergences) | [quant-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/quant-indicators.ts), [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts) |
| **G-05** | Bar Stats grid row under chart | [BarStatsStrip.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/BarStatsStrip.tsx), [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L4115-L4128), [ui-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/ui-store.ts) |
| **G-06** | DOM Imbalance, Whale Walls & L2 Heatmap Strip | [OrderBookTape.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/OrderBookTape.tsx), [dom-analytics.ts](file:///c:/Mersadx-Platform/apps/web/lib/dom-analytics.ts), [DomHeatmapCanvas.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/DomHeatmapCanvas.tsx) |
| **G-07** | Pull-out TP/SL handles & inline `[BE]`/`[Rev]`/`[×]` pills | [chart-order-brackets.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-order-brackets.ts), [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx) |
| **G-08** | Smart order ticket sizing (`units`, `cash_value`, `equity_pct`, `cash_at_risk`) | [paper-trading.ts](file:///c:/Mersadx-Platform/apps/web/lib/paper-trading.ts), [PaperTradingPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/PaperTradingPanel.tsx) |
| **G-09** | Enhanced Trade Journal (Calendar Heatmap, Expectancy, Tags, Habit Coach, `/journal`) | [trade-journal.ts](file:///c:/Mersadx-Platform/apps/web/lib/trade-journal.ts), [journal-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/journal-store.ts), [MonthlyPnlHeatmap.tsx](file:///c:/Mersadx-Platform/apps/web/components/journal/MonthlyPnlHeatmap.tsx), [JournalFullView.tsx](file:///c:/Mersadx-Platform/apps/web/components/journal/JournalFullView.tsx), [journal/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/journal/page.tsx) |
| **G-10** | `Alt`-Hold Radial Tool Wheel | [radial-wheel.ts](file:///c:/Mersadx-Platform/apps/web/lib/radial-wheel.ts), [RadialToolWheel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/RadialToolWheel.tsx), [chart/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/chart/page.tsx) |
| **G-11** | Sub-1x Replay Speeds (`0.1x`, `0.25x`, `0.5x`) | [store-types.ts](file:///c:/Mersadx-Platform/apps/web/lib/store-types.ts#L40-L49), [ChartReplayBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartReplayBar.tsx), [store.tsx](file:///c:/Mersadx-Platform/apps/web/lib/store.tsx) |
| **G-13** | Strategy Tester L/S Table, PnL/R Histogram & B&H Benchmark | [strategy-analytics.ts](file:///c:/Mersadx-Platform/apps/web/lib/strategy-analytics.ts), [TradeDistributionHistogram.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/TradeDistributionHistogram.tsx), [StrategyTesterView.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/StrategyTesterView.tsx), [StrategyEquityDock.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/StrategyEquityDock.tsx) |
| **G-14** | Blind / Hidden-Date Replay on main chart | [ChartReplayBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartReplayBar.tsx), [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx), [TopBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/TopBar.tsx), [Footer.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/Footer.tsx), [chart/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/chart/page.tsx) |
| **G-15** | Prop-Firm Challenge (Daily UTC DD, Trailing/Static, Min Days) & Seeded MC | [prop-challenge.ts](file:///c:/Mersadx-Platform/apps/web/lib/prop-challenge.ts), [PropChallengeSimulator.tsx](file:///c:/Mersadx-Platform/apps/web/components/challenges/PropChallengeSimulator.tsx), [challenges/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/challenges/page.tsx), [main.py](file:///c:/Mersadx-Platform/apps/api/main.py#L2719-L2960) |
| **G-17** | Unified Early Warning / Market Radar RightRail Tab | [market-radar.ts](file:///c:/Mersadx-Platform/apps/web/lib/market-radar.ts), [RadarRailTab.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/RadarRailTab.tsx), [RightRail.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/RightRail.tsx) |
| **G-18** | Gold Map & Rolling Macro Correlation Matrix | [gold-correlations.ts](file:///c:/Mersadx-Platform/apps/web/lib/gold-correlations.ts), [GoldMapPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/markets/GoldMapPanel.tsx), [markets/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/markets/page.tsx) |
| **G-19** | Deterministic Pine Script v5/v6 → `MersadScript` Importer | [pine-transpiler.ts](file:///c:/Mersadx-Platform/apps/web/lib/scripting/pine-transpiler.ts), [PineImportModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/PineImportModal.tsx), [ScriptEditor.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/ScriptEditor.tsx#L1871) |
| **G-20** | Indicator Library Sub-Families, Fuzzy Aliases & "New" Badges | [indicator-discovery.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicator-discovery.ts), [indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicators.ts), [IndicatorsModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/indicators/IndicatorsModal.tsx) |
| **G-21** | Global One-Tap PWA Install Prompt | [pwa-install.tsx](file:///c:/Mersadx-Platform/apps/web/lib/pwa-install.tsx), [PwaInstallBanner.tsx](file:///c:/Mersadx-Platform/apps/web/components/pwa/PwaInstallBanner.tsx), [layout.tsx](file:///c:/Mersadx-Platform/apps/web/app/layout.tsx), [TopBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/TopBar.tsx), [MobileNav.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/MobileNav.tsx) |
| **G-22** | Cross-Device Supabase Sync for Templates & Journal | [cloud-sync-merge.ts](file:///c:/Mersadx-Platform/apps/web/lib/cloud-sync-merge.ts), [store.tsx](file:///c:/Mersadx-Platform/apps/web/lib/store.tsx), [supabase.ts](file:///c:/Mersadx-Platform/apps/web/lib/supabase.ts), [20261223000013_templates_journal_sync.sql](file:///c:/Mersadx-Platform/infra/supabase/migrations/20261223000013_templates_journal_sync.sql) |
| **G-23** | Symbol Search Venue Filter Chips & Live Quote / Alternatives Pane | [symbol-search-helpers.ts](file:///c:/Mersadx-Platform/apps/web/lib/symbol-search-helpers.ts), [SymbolSearchModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/SymbolSearchModal.tsx) |

---

## 3. New Benchmark Audit: Chartavia & Vela (LuxAlgo) Capabilities

### Already Built & Verified (No New Gap Needed)
- **Simple vs. Advanced Mobile Chart Mode (Chartavia):** **DONE** — [mobile-chart-ux.ts](file:///c:/Mersadx-Platform/apps/web/lib/mobile-chart-ux.ts) wired across 13 chart/nav components.
- **Alerts on Drawings (Chartavia):** **DONE** — `drawingTouch` wired end-to-end in [AlertsModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/indicators/AlertsModal.tsx), [AlertsChecker.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/AlertsChecker.tsx), and server-side trendline interpolation in [alerts_worker.py](file:///c:/Mersadx-Platform/apps/api/alerts_worker.py#L263-L347).
- **Up to 8-Chart Synced Grid (Chartavia):** **DONE** — `SplitLayout` supports up to `4x2` (8 charts) in [market-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/market-store.ts#L51) and [TopBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/TopBar.tsx#L1112).
- **Object Tree for Drawings & Indicators (Vela):** **DONE** — [ObjectsRailTab.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/ObjectsRailTab.tsx) & [DrawingsManagerTab.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/DrawingsManagerTab.tsx).
- **Multi-Asset Screener & Stock/Crypto Heatmap (Chartavia + Vela):** **DONE** — [screener/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/screener/page.tsx) & [heatmap/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/heatmap/page.tsx).
- **Economic Calendar (Chartavia):** **DONE** — [CalendarRailTab.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/CalendarRailTab.tsx) + [market.py](file:///c:/Mersadx-Platform/apps/api/market.py).
- **Script Store & Open Library (Chartavia):** **DONE** — [store/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/store/page.tsx) & [library/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/library/page.tsx).

### Table 2 — New High-Value Gaps from Chartavia & Vela Not in Original Audit

| Feature | Source | Current MersadX State (+ Code Proof) | $0 Buildable? | Impact |
| :--- | :--- | :--- | :---: | :---: |
| **Gapless Candle Recovery After Tab Sleep / Disconnect** | Chartavia | **NOT IMPLEMENTED** — [market-feed-bus.ts](file:///c:/Mersadx-Platform/apps/web/lib/market-feed-bus.ts) reconnects WS with backoff on `onclose`, but neither it nor [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx) listens to `visibilitychange`/`online` to REST-backfill missed candles after laptop/tab sleep. | **Yes** | **P0** |
| **Trade Relay (Alerts → Paper Orders + Webhook Payload Templates)** | Vela | **PARTIAL** — Custom SSRF-hardened webhooks exist in [AlertsModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/indicators/AlertsModal.tsx) & [alerts_worker.py](file:///c:/Mersadx-Platform/apps/api/alerts_worker.py), but there is no alert-to-order relay (auto-executing a paper order on trigger) or JSON payload template builder (`{{ticker}}`, `{{close}}`, `{{strategy.order.action}}`). | **Yes** | **P0** |
| **Live Price in Browser Tab Title** | Chartavia | **NOT IMPLEMENTED** — [chart/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/chart/page.tsx#L706-L727) only mutates `document.title` for Blind Replay; normal charting does not show live `SYMBOL · PRICE (Δ%)` in the tab title. | **Yes** | **P1** |
| **OS-Level Floating Document PiP Price Window** | Chartavia | **PARTIAL** — [ChartFloatingPip.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartFloatingPip.tsx) is an in-page fixed overlay (`fixed bottom-12 end-6`), not an always-on-top browser `Document Picture-in-Picture` window visible across other tabs/apps. | **Yes** | **P1** |
| **Edge Stats (MAE/MFE, Time-of-Day Heatmap, Hold-Time Scatter)** | Vela | **PARTIAL** — [JournalAnalyticsCards.tsx](file:///c:/Mersadx-Platform/apps/web/components/journal/JournalAnalyticsCards.tsx) has Expectancy/PF/WR/streaks & Monthly PnL calendar, but lacks MAE/MFE tracking, Day×Hour edge matrix, and hold-duration vs. R-multiple analytics. | **Yes** | **P1** |
| **Interactive "What-If" Backtest & Journal Simulator** | Chartavia | **NOT IMPLEMENTED** — Monte Carlo exists ([PropChallengeSimulator.tsx](file:///c:/Mersadx-Platform/apps/web/components/challenges/PropChallengeSimulator.tsx)), but no interactive What-If filter ("remove worst 5%", "skip Fridays", "cap daily loss at -2R", "shift R:R") re-simulating equity curves on closed trades. | **Yes** | **P1** |
| **Multi-Day Historical Orderflow Lookback (Crypto)** | Vela | **NOT IMPLEMENTED** — [orderflow-stream-manager.ts](file:///c:/Mersadx-Platform/apps/web/lib/orderflow-stream-manager.ts#L15) caps backfill at 1,000 recent `aggTrades` (~1–5 min on BTC). No paginated historical `aggTrades` fetcher + IndexedDB cache for multi-hour/multi-day Crypto footprints/bubbles. | **Yes (Crypto-Only)** *(Paid for CME/FX/Stocks)* | **P1** |
| **Chart-Region Snip-to-AI & Script Auto-Repair** | Vela | **PARTIAL** — [ChartAIInspector.tsx](file:///c:/Mersadx-Platform/apps/web/components/ai/ChartAIInspector.tsx#L1311) has `bars`/`visible`/`custom` region modes and [ScriptEditor.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/ScriptEditor.tsx#L647) has AI generation, but lacks drag-box region snip on chart and one-click deterministic/AI script auto-repair on lint/compile errors. | **Yes** *(deterministic repair + local 15-school box AI)* | **P1** |
| **TradingView Importer (Watchlist `.txt` & Layout Presets)** | Vela | **PARTIAL** — Pine v5/v6 importer is done (`G-19`), and [WatchlistRailTab.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/WatchlistRailTab.tsx#L237) splits raw text, but lacks TV `.txt` exchange-prefix normalization (`NASDAQ:AAPL`, `OANDA:XAUUSD`, `###SECTION` headers) and layout/indicator JSON import. | **Yes** | **P1** |
| **Auto-Drawing Mode (One-Click Editable S/R, Channels & Trendlines)** | Chartavia | **NOT IMPLEMENTED** — AI overlays exist in [AIOverlay.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/AIOverlay.tsx), but no one-click "Auto-Draw" converting detected trendlines/channels/key levels into editable `Drawing` objects. | **Yes** | **P1** |
| **Up to 16 Synced Charts (`4x4` Grid)** | Vela | **PARTIAL** — Max grid is `4x2` (8 charts) in [market-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/market-store.ts#L51). | **Yes** | **P2** |
| **Trading Challenge: "You vs. the Expert / AI" & Scheduled Contests** | Chartavia | **PARTIAL** — [challenges/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/challenges/page.tsx) has Blind Puzzle, 1v1 Duel, Funded Sim, and Leaderboard, but no scored "You vs. 15-School AI Expert" head-to-head replay challenge or weekly contests. | **Yes** | **P2** |
| **Academy & Interactive Trading Glossary** | Chartavia | **NOT IMPLEMENTED** — [docs/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/docs/page.tsx) only documents `MersadScript`; no bilingual trading academy or searchable glossary. | **Yes** | **P2** |
| **Community Crowd Trade Sentiment & Polls** | Chartavia | **PARTIAL** — [ideas/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/ideas/page.tsx) has verified Trade Ideas & analyst stats, but no live Crowd Bull/Bear sentiment voting or symbol polls. | **Yes** | **P2** |
| **Earnings, IPO, Dividends & Splits Calendars** | Vela | **NOT IMPLEMENTED** — Only Macro Economic Calendar exists. | **No (Paid Feed)** | **P2** |
| **Live Multi-Broker Order Execution** | Vela | **NOT IMPLEMENTED** — Paper trading only (no IBKR/Alpaca/cTrader/Binance live routing). | **No (Paid / Regulated)** | **P2** |

---

## 4. Live UX & Responsive Polish Gaps Verified in Code

1. **Narrow / Split-Screen OHLC Bar vs. `Indicators (N)` Pill Overlap ([KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L4040-L4160), [L5440-L5460](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L5440-L5460), [L5796-L5815](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L5796-L5815)):**
   - `ohlc-status-line` uses `shrink-0 min-w-fit` with `whitespace-nowrap` on the O/H/L/C/V/% values, forcing the header strip to wrap or clip on narrow split panes (`2x2`, `3x2`, `4x2`) when `Stats`, `Live Ticks`, and `paneControls` are present.
   - `chart-legend-rows` (`absolute top-2`, `max-w-[230px]`) and `mobile-legend-pill` (`absolute top-7 start-2`) can collide with top-of-canvas badges / 1-Click Buy-Sell pills on narrow screens. Fix: make `ohlc-status-line` compact/collapsible in narrow panes (`@container` or pane width observer) and offset legend pills cleanly.
2. **Non-Draggable Floating PiP Card ([ChartFloatingPip.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartFloatingPip.tsx#L38)):**
   - Hardcoded `fixed bottom-12 end-6` can sit over the bottom-right corner of `PaperTradingPanel` or `BarStatsStrip`; should support pointer-drag repositioning + optional browser `Document PiP` pop-out.

---

## 5. Top 5 Highest-ROI Next Features ($0 Data Cost)

1. **Gapless Candle Recovery + Live Browser Tab Price + OS-Level Document PiP (`P0/P1`):**
   - Immediate daily-driver reliability & stickiness: `visibilitychange`/`online` REST gap-fill in `MarketFeedBus` & `KLineChartAdapter` prevents stale/gapped charts after laptop sleep; live `document.title` ticker price + `window.documentPictureInPicture` multi-symbol floating window keeps MersadX visible while traders work in other tabs.
2. **Trade Relay (Alerts → Auto Paper Orders & Webhook Payload Builder) (`P0`):**
   - Turns MersadX's existing 24/7 alerts engine (`AlertsModal.tsx`, `alerts_worker.py`) into an end-to-end automation hub: auto-fire paper trades on price/drawing/script alerts and generate ready-to-paste JSON webhook templates (`{{ticker}}`, `{{close}}`, `{{side}}`) for external bots—100% $0.
3. **Complete `/tools` Hub (`G-16` Closure) + Narrow-Screen OHLC/Indicators Polish (`P0/P1`):**
   - Close the last 5 missing calculators (`Pip Value`, `Drawdown Recovery`, `Risk of Ruin`, standalone `Margin` & `P&L`) in `tools-calculators.ts` + `/tools` and fix the narrow/split-screen OHLC bar & `Indicators (N)` pill overlap in `KLineChartAdapter.tsx`.
4. **Edge Stats (MAE/MFE + Day×Hour Matrix) & Interactive "What-If" Simulator (`P1`):**
   - Upgrades `/journal` and `StrategyTesterView` to full Vela + Chartavia analytical depth: compute MAE/MFE, Day-of-Week × Hour edge heatmaps, and live What-If scenario toggles ("skip worst 5%", "cap daily DD", "filter by session") over existing trade history at $0.
5. **TradingView Watchlist `.txt` Importer + One-Click Script Auto-Repair (`P1`):**
   - Removes switching friction for TradingView/Vela migrants: parse TV `.txt` exports (`EXCHANGE:SYMBOL` + `###SECTION` groups) directly into `WatchlistRailTab`, and add one-click deterministic auto-repair for common `MersadScript` / transpiled Pine syntax errors in `ScriptEditor.tsx`.
