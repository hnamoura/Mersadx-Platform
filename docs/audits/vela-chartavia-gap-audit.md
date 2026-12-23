# Live 3-Way Competitive Gap Audit: MersadX vs. Chartavia vs. Vela Pro

**Audit Date:** 2026-12-23  
**Mode:** Read-Only Audit (`apps/` strictly untouched; verified via `git status --short apps/`)  
**Cost Filter:** Strict **$0 recurring infrastructure cost** — 100% real data (zero mock/synthetic orderflow or hardcoded calendars)

## Sources Inspected (Live + Local Evidence)

- **Vela Pro (LuxAlgo):**
  - `https://vela.dev/pro/` — HTTP 200 (118,313 bytes)
  - `https://vela.dev/compare/` — HTTP 200 (31,463 chars extracted)
  - `https://vela.dev/` — HTTP 200 (119,643 bytes)
- **Chartavia:**
  - `https://chartavia.com/` & `https://chartavia.com/en` — HTTP 200 (83,775 / 83,777 bytes)
  - `https://chartavia.com/en/features` — HTTP 200 (418,562 bytes; 298 live features)
  - `https://chartavia.com/en/tools` — HTTP 200 (65,424 bytes)
  - `https://chartavia.com/en/radar` & `https://chartavia.com/en/early-warning` — HTTP 200 (60,520 / 60,468 bytes)
- **MersadX Live & Local Repository:**
  - `https://mersadx-platform.vercel.app/` — HTTP 200 (111,572 bytes)
  - Local `apps/web/{app,components,lib}/**` and `apps/api/*.py`
- **Live $0 Upstream Endpoint Verification (HTTP 200):**
  - `https://data-api.binance.vision/api/v3/aggTrades?symbol=BTCUSDT&limit=2` → `200 OK`
  - `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT` → `200 OK`
  - `https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT` → `200 OK`
  - `https://nfs.faireconomy.media/ff_calendar_thisweek.json` → `200 OK` (6,819 bytes)

---

## 1. Executive Summary

Across **31 audited feature items** spanning Categories 1–7 (plus **7 MersadX competitive moats** in Category 8 and **7 paid/license-blocked exclusions**):

| Bucket | Count | Details |
| :--- | :---: | :--- |
| **Built** | **8** | Volume Profiles (VPVR/Session/Fixed), Docked Bottom Terminal, Keyboard-First Quick Entry, Local Indicator Templates, Live Economic Calendar, Bilingual AR/EN `MersadScript`, Indicator vs. Expert/Strategy Separation, AR/EN RTL/LTR Parity |
| **Partial ($0 Feasible)** | **19** | `G-01`–`G-03`, `G-06`–`G-09`, `G-11`–`G-15`, `G-17`–`G-23` |
| **Missing ($0 Feasible)** | **4** | `G-04` (Volume Bubbles), `G-05` (Bar Stats Row), `G-10` (Radial Tool Wheel), `G-16` (Standalone Calculators & Sessions Hub) |
| **Total $0 Actionable Gaps** | **23** | **8 P0** · **12 P1** · **3 P2** |
| **Paid-Only / License-Blocked** | **7** | Excluded from roadmap (see Section 4) |

### Top 5 Highest-Leverage $0 Opportunities

1. **`G-16` — Standalone `/tools` Calculators & Global Sessions Clock Hub (P0, Phase A):** Pure client-side math reusing existing `paper-trading.ts` sizing and `quant-indicators.ts` pivot logic—zero backend/API cost, high SEO & daily trader retention value.
2. **`G-10` — `Alt`-Hold Radial Tool Wheel on Chart (P0, Phase A):** High-delight Vela Pro & Chartavia signature UX; lightweight DOM overlay over KLineChart canvas (0fps impact on Canvas 2D), full RTL/LTR & Dark/Light parity.
3. **`G-14` — Blind / Hidden-Date Replay Mode (P0, Phase A):** Already proven in Chartavia and MersadX's own `/challenges` puzzle; extending it to the main `ChartReplayBar` masks ticker, date axis, and price labels to eliminate hindsight bias.
4. **`G-07` + `G-08` + `G-09` — Execution & Journal Upgrade (P0, Phase B):** MersadX already has draggable `mxOrderLine` overlays, `paper-trading.ts` coaching, and `SETUP_TAGS`/`MISTAKE_TAGS`; adding pull-out TP/SL handles, `cash_value` / `cash_at_risk` / `equity_pct` sizing, a monthly P&L calendar heatmap, expectancy metric, and mistake/emotion tagging brings MersadX to full parity with Vela Pro's trading & journal add-ons.
5. **`G-03` + `G-01` + `G-04` + `G-05` — Real-Tick Crypto Orderflow Suite (P0/P1, Phase C):** Builds directly on MersadX's existing Binance `depth20@100ms` / `aggTrade` WebSocket in `OrderBookTape.tsx` and Canvas 2D renderers in `chart-indicators.ts`—100% real tick/book data for Crypto at $0, with honest gating for non-crypto markets.

---

## 2. Master Gap Table (`G-01` – `G-23`)

> Architecture baseline for **all** proposed items: preserve KLineChart **60fps Canvas 2D** (no canvas `backdrop-filter`, no `ctx.shadowBlur` loops; use Web Workers / throttled `requestAnimationFrame` flushes), reuse **Obsidian Liquid Glass** tokens for DOM chrome only, and enforce **100% AR (RTL) / EN (LTR) + Dark/Light parity**.

| ID | Category | Feature | Source | MersadX Status (+ Exact File Proof) | $0 Feasible? | Exact Free Data / Tech Path | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **G-01** | 1. Orderflow | Native Footprint charts (real live ticks, stacked imbalances, unfinished auctions, per-bar POC, delta/avg-size modes) | Vela Pro + Chartavia | **Partial** — `MX_FOOTPRINT` in [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts#L3304-L3380) & `computeFootprintSeries` in [quant-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/quant-indicators.ts#L323-L450) use lower-TF OHLC bars or close-tilt heuristic instead of real ticks; no stacked imbalances or unfinished auctions. | **Yes (Crypto-Only)** | Binance keyless `wss://data-stream.binance.vision` (`@aggTrade`) + `data-api.binance.vision/api/v3/aggTrades` ring buffer aggregated in Web Worker; Canvas 2D cells without `shadowBlur`. Gate Forex/Stocks honestly (no synthetic ticks). | **P1** |
| **G-02** | 1. Orderflow | TPO / Market Profile enhancements (single prints, poor highs/lows, Initial Balance, split & merged sessions) | Vela Pro | **Partial** — `MX_TPO` in [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts#L2862-L2912) & `computeTpoSeries` in [quant-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/quant-indicators.ts#L207-L298) render UTC 30m letters, POC, 70% VAH/VAL; missing single prints, poor highs/lows, IB, and split/merge toggle. | **Yes (All Markets)** | Pure client-side calculation on existing intraday OHLCV bars (`computeTpoSeries`). Render letters/markers cleanly in Canvas 2D `draw()`. | **P1** |
| **G-03** | 1. Orderflow | Cumulative Volume Delta (CVD) running series, session reset & divergence markers | Vela Pro + Chartavia | **Partial** — `MX_DELTA` in [chart-indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/chart-indicators.ts#L1153-L1178) plots per-bar delta using Binance `takerBuyBaseVolume` (or OHLC fallback), but has no CVD cumulative line/candles or session reset. (Grepped `apps/web` for `cvd`/`cumulative volume delta`: 0 hits.) | **Yes (Crypto-Only)** *(exact taker delta; OHLC fallback labeled on non-crypto)* | Real Binance kline `takerBuyBaseVolume` (`2 * tbv - v`) + live `aggTrade` updates; register `MX_CVD` sub-pane indicator in `chart-indicators.ts`. | **P0** |
| **G-04** | 1. Orderflow | Volume Bubbles directly on price bars (sized by trade/bucket volume) | Vela Pro | **Missing** — Grepped `apps/web` for `volume bubble`/`trade bubble`/`فقاعات الحجم`: 0 hits. | **Yes (Crypto-Only)** | Aggregate real Binance `@aggTrade` prints by `(barTs, priceBucket)` into circular Canvas 2D glyphs inside KLineChart overlay/indicator `draw()`, opacity-graded (no `shadowBlur`). | **P1** |
| **G-05** | 1. Orderflow | Bar Stats grid row under chart (Volume, Delta, Buy Vol, Sell Vol, Trades Count per bar) | Vela Pro | **Missing** — Grepped `apps/web` for `bar stats`/`Trades Count`/`إحصائيات الشمعة`: 0 hits. | **Yes (Crypto-Only)** | Binance kline payload already supplies volume, `takerBuyBaseVolume`, and trade count `n`; render aligned virtualized HTML/Canvas strip synced to `chart.getVisibleRange()`. | **P1** |
| **G-06** | 1. Orderflow | Order Book / DOM Ladder depth imbalance ratio, whale wall highlight & L2 heatmap ring buffer | Vela Pro + Chartavia | **Partial** — [OrderBookTape.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/OrderBookTape.tsx#L1-L395) already streams live Binance `depth20@100ms` + `aggTrade` tape with click-to-place Limit Orders; missing bid/ask imbalance bar, wall flagging, and time-series depth heatmap buffer. | **Yes (Crypto-Only)** | Reuse existing `depth20@100ms` WS inside `OrderBookTape.tsx`; store rolling snapshots in typed ring buffer for lightweight Canvas 2D heatmap strip (DOM/Canvas zero blur). | **P1** |
| **G-07** | 2. Trading & Journal | Drag-on-chart orders: pull new TP & SL handles directly out of an entry line + quick close/reverse badges on line | Vela Pro + Chartavia | **Partial** — [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L2490-L2567) draws draggable `mxOrderLine` overlays for pending entries, SL, and TP; missing handle-pulling to *create* SL/TP from an entry without one, open-position inline close/BE buttons, and drag preview R:R badge. | **Yes (All Markets)** | Extend `mxOrderLine` overlay in `chart-drawing-overlays.ts` & `KLineChartAdapter.tsx` with `[TP]`, `[SL]`, `[×]` hitboxes calling `updatePaperOrder` / `closePaperOrder`. | **P0** |
| **G-08** | 2. Trading & Journal | Smart order ticket sizing: `units`, `cash_value`, `equity_pct`, and `cash_at_risk` | Vela Pro | **Partial** — [paper-trading.ts](file:///c:/Mersadx-Platform/apps/web/lib/paper-trading.ts#L4) defines `SizingMode = "risk_pct" | "fixed_qty"` only. Missing notional cash (`$`), `% of equity` (incl. unrealized PnL), and fixed `$ at risk` (derived from SL distance). | **Yes (All Markets)** | Extend `SizingMode` & `calcOrderSizing()` in `paper-trading.ts` and mode selector in [PaperTradingPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/PaperTradingPanel.tsx#L735-L780). Pure client math. | **P0** |
| **G-09** | 2. Trading & Journal | Enhanced Trade Journal: monthly P&L calendar heatmap, expectancy metric, mistake/emotion tag inputs & dedicated view | Vela Pro + Chartavia | **Partial** — [PaperTradingPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/PaperTradingPanel.tsx#L39-L40) & [paper-trading.ts](file:///c:/Mersadx-Platform/apps/web/lib/paper-trading.ts#L168-L299) include `setupTag`, `mistakeTag` (type only; no `<select>` in order form), journal note, hourly/per-symbol PnL, and `coachNotesAr/En`. Missing monthly P&L calendar heatmap, expectancy (`E = WR*AvgW - LR*AvgL`), emotion tag, and standalone journal page/modal. | **Yes (All Markets)** | Compute locally from `paperOrders` in `paper-trading.ts` (already synced to Supabase); add calendar grid + tag selectors + `/journal` (or full-height panel view) with AR/EN RTL parity. | **P0** |
| **G-10** | 3. Chart UX | Radial Tool Wheel (hold `Alt` over chart → favorite drawing tools fan out around cursor: aim, release, draw) | Vela Pro + Chartavia | **Missing** — Grepped `apps/web` for `radial wheel`/`quick wheel`/`alt.*wheel`/`wheel.*tool`: 0 hits. | **Yes (All Markets)** | Lightweight SVG/DOM radial ring anchored at pointer coordinates on `Alt` keydown/hold (disambiguated from `Alt+T/H/F` chords via short timer/tap guard); reads favorites from `useDrawingStore`. Zero canvas impact. | **P0** |
| **G-11** | 3. Chart UX | Sub-1x Replay speeds (`0.1x`, `0.25x`, `0.5x`) in synced multi-chart bar replay | Vela Pro | **Partial** — [ChartReplayBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartReplayBar.tsx#L12-L13) & [KLineChartAdapter.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/KLineChartAdapter.tsx#L1498-L1503) already sync `replayCutoffTs` across split panes with `1x–100x` speed, step, and date jump. Missing slow-motion `0.1x / 0.25x / 0.5x` rates. | **Yes (All Markets)** | Update `replaySpeed` union & timer interval calculation in `ChartReplayBar.tsx` and store. | **P1** |
| **G-12** | 3. Chart UX | Modular widget / panel docking ergonomics (pop-out / standalone placement for Order Book, Ticket, Journal) | Vela Pro | **Partial** — Fixed RightRail tabs, resizable bottom `PaperTradingPanel`, and `DerivativesSubPanes`. Panels cannot be popped out/reordered or mounted flexibly across workspace layouts. | **Yes (All Markets)** | Client-side layout slot config persisted to `localStorage` + CSS Grid/flex container (Liquid Glass chrome, zero canvas overhead). | **P2** |
| **G-13** | 4. Backtest & Practice | Full Strategy Tester UI additions: Long vs. Short performance table & Trade Results PnL/R distribution histogram | Vela Pro + Chartavia | **Partial** — [StrategyTesterView.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/StrategyTesterView.tsx#L1-L390) already has Equity vs. B&H, Underwater DD%, clickable Trades Log (`onJumpToTime`), Sharpe/Sortino/Calmar/PF/Max DD, Monthly Returns, Monte Carlo, and 2D Optimizer. [evaluator.ts](file:///c:/Mersadx-Platform/apps/web/lib/scripting/mersadscript/evaluator.ts#L133-L136) **already computes** `longTrades`, `longWinRate`, `shortTrades`, `shortWinRate`, but the UI does not render them or a Trade Results histogram. | **Yes (All Markets)** | Pure SVG/DOM visualization in `StrategyTesterView.tsx` reading existing `StrategyReport` fields + binned `trades[].pnlPct` histogram. Zero backend cost. | **P0** |
| **G-14** | 4. Backtest & Practice | Blind / Hidden-Date Replay on main chart (mask symbol ticker, time-axis dates & optionally prices) | Chartavia | **Partial** — [challenges/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/challenges/page.tsx#L105-L214) has a Blind Puzzle mini-game on 38+12 bars, but main [ChartReplayBar.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/ChartReplayBar.tsx) has no Blind Mode toggle to mask symbol/date during full chart replay. (Grepped `apps/web`: no blind flag in replay bar.) | **Yes (All Markets)** | Add `replayBlindMode` boolean in `useUIStore` → mask symbol badge, X-axis date formatter in `KLineChartAdapter`, and title bar while active; reveal on exit or button toggle. | **P0** |
| **G-15** | 4. Backtest & Practice | Prop-Firm Challenge tiers, daily drawdown limit & Monte Carlo pass/ruin target probability | Chartavia | **Partial** — [main.py](file:///c:/Mersadx-Platform/apps/api/main.py#L2741-L3015) has a server-persisted $100k funded run (`equity <= 96000` static 4% DD, `equity >= 108000` target 8%), and [paper-trading.ts](file:///c:/Mersadx-Platform/apps/web/lib/paper-trading.ts#L317-L389) has `runMonteCarlo`. Missing: **daily loss limit (per UTC day)**, selectable **trailing vs. static DD** & custom profit target presets, and MC **pass/ruin threshold probability**. | **Yes (All Markets)** | Extend `state_json` inside existing Supabase `challenge_runs` table & `runMonteCarlo(orders, init, risk, runs, targetPct, maxDdPct)`. Free tier Supabase. | **P1** |
| **G-16** | 5. Tools & Intel | Standalone `/tools` Hub: Position Size, R:R, Pip Value, Margin, P&L, Compound Growth, Drawdown Recovery, Risk of Ruin, Pivot Points & Global Sessions Clock | Chartavia | **Missing** — Grepped `apps/web` for `sessions clock`/`compound growth`/`drawdown recovery`/`risk of ruin`/`pip value`: 0 hits. (Underlying sizing & pivot math already exist in `paper-trading.ts` and `quant-indicators.ts`.) | **Yes (All Markets)** | Pure client-side Next.js route `/tools` with interactive AR/EN calculators + live UTC-anchored Sydney/Tokyo/London/NY overlap clock. Reuse `computePivotLevels()` & `calcOrderSizing()`. Zero API cost. | **P0** |
| **G-17** | 5. Tools & Intel | Unified Early Warning Center / Market Radar (live anomaly feed: RVOL spikes, BB squeezes, breakouts, extreme funding rates) | Chartavia | **Partial** — [screener/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/screener/page.tsx#L70-L412) already scans `high-rvol`, `bb-squeeze`, regimes & TA, and [markets/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/markets/page.tsx#L386-L412) shows Perpetual Futures Pulse (`fundingRate`, OI, L/S). Missing a unified cross-market anomaly ticker / RightRail "Radar" tab flagging extremes in one glance. | **Yes (All Markets)** *(funding extremes Crypto-Only)* | Aggregate existing `useBinanceTickers`, `screener-ta.ts`, and `fapi.binance.com/fapi/v1/premiumIndex` (HTTP 200 verified) client-side with zero new paid feeds. | **P1** |
| **G-18** | 5. Tools & Intel | Gold Map / Precious Metals & Macro Correlation Overview | Chartavia | **Partial** — [market.py](file:///c:/Mersadx-Platform/apps/api/market.py#L451-L458) already provides `BTC.D`, `ETH.D`, `USDT.D`, `TOTAL`, `TOTAL2`, `TOTAL3`; [MacroGaugesStrip.tsx](file:///c:/Mersadx-Platform/apps/web/components/markets/MacroGaugesStrip.tsx#L35-L51) shows `DXY`, `BTC.D`, `TOTAL`; [DerivativesSubPanes.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/DerivativesSubPanes.tsx#L1-L342) charts `OI`/`Funding`/`L/S`. Missing dedicated Gold (`GC=F`) vs. Silver (`SI=F`), `DXY`, `EURUSD=X`, `CL=F`, SPX/NDX correlation matrix view. | **Yes (All Markets)** | Client-side Pearson rolling correlation over existing `/api/v1/market/ohlcv` Yahoo free quotes rendered as clean heatmap cards on `/markets` (or `/tools`). | **P2** |
| **G-19** | 6. Scripting | Deterministic Pine Script v5/v6 → `MersadScript` converter / importer | Vela Pro (alternative to AGPL PineTS) | **Partial** — [codemirror-mersadscript.ts](file:///c:/Mersadx-Platform/apps/web/lib/scripting/codemirror-mersadscript.ts#L2-L307) has autocompletion, hover tooltips, and real-time linter; [ScriptEditor.tsx](file:///c:/Mersadx-Platform/apps/web/components/scripting/ScriptEditor.tsx#L662-L667) strips ` ```pine ` fences only when AI generates code. Grepped `apps/web` for `pine.*convert`/`importPine`: 0 hits. | **Yes (All Markets)** | Pure TypeScript AST/regex transpiler converting common Pine constructs (`ta.ema`, `ta.rsi`, `input.int`, `plot`, `strategy.entry`, `crossover`) into valid `MersadScript` with structured warnings for unsupported calls. Zero AGPL/paid dependency. | **P1** |
| **G-20** | 6. Scripting | Indicator Library UX: finer family taxonomy & "New" badges | Vela Pro | **Partial** — [indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicators.ts) has 61 built-ins across 6 categories (`trend`, `momentum`, `volatility`, `volume`, `profile`, `patterns`) with bilingual descriptions, search & favorites in [IndicatorsModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/indicators/IndicatorsModal.tsx). Missing "New" tags and finer sub-family pills (e.g., Moving Averages, Oscillators, Orderflow, Channels, Breadth). | **Yes (All Markets)** | Add optional `tags?: string[]` and `isNew?: boolean` metadata fields to `IndicatorDef` and render filter pills/badges in `IndicatorsModal.tsx`. | **P2** |
| **G-21** | 7. Platform & UX | Persistent one-tap "Install App" PWA prompt across main app chrome | Chartavia | **Partial** — [manifest.webmanifest](file:///c:/Mersadx-Platform/apps/web/app/manifest.webmanifest), [sw.js](file:///c:/Mersadx-Platform/apps/web/public/sw.js), [sw-registration.tsx](file:///c:/Mersadx-Platform/apps/web/lib/sw-registration.tsx) are complete, and [app/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/app/page.tsx#L12-L39) handles `beforeinstallprompt`, **but only on `/app`**. Missing global install CTA in TopBar / MobileNav when browser emits `beforeinstallprompt`. | **Yes (All Markets)** | Lift `beforeinstallprompt` listener into a shared client hook/provider and expose a compact dismissible Install button in `TopBar`/`MobileNav` & iOS share-sheet hint. | **P1** |
| **G-22** | 7. Platform & UX | Cross-device Supabase sync for Indicator & Drawing Templates | Chartavia | **Partial** — Paper orders, drawings, scripts & watchlists sync to Supabase (`store.tsx:178-179`, `drawing-persistence.ts`), whereas `indicatorTemplates` and `drawingTemplates` ([store.tsx](file:///c:/Mersadx-Platform/apps/web/lib/store.tsx#L774-L824)) persist **only in `localStorage`**. | **Yes (All Markets)** | Sync JSON arrays into a lightweight `user_preferences` / `templates` JSONB column on existing Supabase free tier with debounced upsert on change. | **P1** |
| **G-23** | 7. Platform & UX | Symbol Search venue/exchange filter chips + right-side live quote & alternative listings inspector | Vela Pro | **Partial** — [SymbolSearchModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/SymbolSearchModal.tsx#L1-L399) has market tabs, remote multi-venue search (Binance, Yahoo, CoinGecko, GeckoTerminal), live quotes, and Command Palette (`>`). Missing venue filter chips (`ALL / BINANCE / BYBIT / OKX / YAHOO / INDEX`) and right-hand preview pane showing live quote + other listings for the same base asset. | **Yes (All Markets)** | Filter & group existing `items` + `remoteResults` by `row.exchange` and base ticker inside `SymbolSearchModal.tsx` (desktop side-pane; mobile keeps compact list). | **P1** |

### Verified `Built` Items (No Gap ID Required)

| Category | Feature | Exact File Proof |
| :--- | :--- | :--- |
| 1. Orderflow | Volume Profiles: Visible Range, Session VP, Fixed Range VP (VAH/VAL/POC) | `apps/web/lib/indicators.ts` (`volume-profile`, `session-vp`), `apps/web/lib/chart-indicators.ts:1953` (`MX_SESSION_VP`), `apps/web/lib/drawing-catalog.ts:59` (`fixed-vp`), `apps/web/lib/ai/volume-profile-engine.ts` |
| 2. Trading & Journal | Resizable docked bottom terminal panel (Positions, Orders, History, Stats, Strategy) | `apps/web/components/chart/PaperTradingPanel.tsx` (`startDragResize`, 6 tabs) |
| 3. Chart UX | Keyboard-First Quick Entry (`Just Type` symbol/TF, `?` shortcuts modal, `Alt+T/H/J/V/F/Shift+R`) | `apps/web/components/chart/ShortcutsModal.tsx`, `apps/web/components/chart/SymbolSearchModal.tsx` (`symbolSearchPrefill`) |
| 3. Chart UX | Local Indicator Templates (save/apply/delete bundles) | `apps/web/lib/stores/indicator-store.ts:67-238`, `apps/web/components/indicators/IndicatorsModal.tsx` *(cross-device sync tracked as `G-22`)* |
| 5. Tools & Intel | Live Economic Calendar (verified HTTP 200 JSON + XML fallback, timezone-aware, countdown, filters) | `apps/web/components/layout/CalendarRailTab.tsx`, `apps/api/market.py:1640-1735` (`nfs.faireconomy.media`) |
| 6. Scripting | Bilingual Arabic + English keyword syntax in `MersadScript` | `apps/web/lib/scripting/mersadscript/lexer.ts:27-196` |
| 6. Scripting | Strict separation between Indicators (`indicator`/`مؤشر`), Experts/Strategies (`strategy`/`expert`/`استراتيجية`/`خبير`), and Drawing Tools (`tool`/`أداة`) | `apps/web/lib/scripting/mersadscript/lexer.ts:27-120`, `apps/web/components/scripting/ScriptEditor.tsx:87-285` |
| 7. Platform & UX | Full Arabic-first RTL / English LTR + Dark/Light UX parity | `apps/web/lib/locale.tsx`, `apps/web/app/globals.css`, bilingual strings across `apps/web/components/**` |

---

## 3. Partial Features Deep-Dive

- **`G-01` Native Footprint Charts:**
  - *Already has:* `MX_FOOTPRINT` Canvas 2D renderer (`chart-indicators.ts:3304`) with zoom-adaptive numeric cells vs. heat bars, PoC outline, and diagonal imbalance coloring computed in `computeFootprintSeries()` (`quant-indicators.ts:323`).
  - *Exact gap remaining:* Currently feeds lower-TF OHLC bars or a close-tilt heuristic—not real `aggTrade` ticks; lacks live streaming updates inside the active bar, stacked imbalance run highlighting (3+ consecutive levels), unfinished auction markers, and selectable modes (Bid×Ask, Delta, Absolute Delta, Avg Trade Size).
- **`G-02` TPO / Market Profile:**
  - *Already has:* `MX_TPO` (`chart-indicators.ts:2862`) & `computeTpoSeries()` (`quant-indicators.ts:207`) grouping UTC daily sessions into 30-minute letters (`A–Z`, `a–z`) with POC and 70% VAH/VAL bands.
  - *Exact gap remaining:* Missing single-prints highlighting, poor highs / poor lows detection (≥2 TPOs at session extreme), Initial Balance (first 60m A+B range), and toggleable **split vs. merged** session profiles.
- **`G-03` Volume Delta & CVD:**
  - *Already has:* `MX_DELTA` (`chart-indicators.ts:1153`) using real Binance `takerBuyBaseVolume` when supplied by klines, plus bullish/bearish coloring.
  - *Exact gap remaining:* No cumulative running line/candle (`CVD`), no per-session reset option, and no CVD vs. price divergence marker overlay.
- **`G-06` Live Order Book / DOM Ladder:**
  - *Already has:* `OrderBookTape.tsx` streams real keyless Binance `depth20@100ms` WS + `aggTrade` tape with spread display, cumulative bars, and one-click Limit Order placement ($250/$500/$1k presets).
  - *Exact gap remaining:* No live bid/ask depth imbalance gauge, no whale-wall size threshold highlights, and no rolling L2 depth heatmap strip.
- **`G-07` Drag-on-Chart Paper Orders:**
  - *Already has:* `KLineChartAdapter.tsx:2490-2567` renders `mxOrderLine` overlays allowing drag edits on pending entry price, SL, and TP with dollar & R:R labels.
  - *Exact gap remaining:* Cannot drag/pull a *new* TP or SL out of an entry line that lacks one; open-position line lacks inline `[BE]`, `[Rev]`, `[×]` quick-action pills directly on the chart.
- **`G-08` Smart Order Ticket Sizing:**
  - *Already has:* `risk_pct` and `fixed_qty` modes in `paper-trading.ts` + live margin/liquidation/fee/R:R preview in `PaperTradingPanel.tsx`.
  - *Exact gap remaining:* Missing `cash_value` (notional `$`), `equity_pct` (% of total equity), and `cash_at_risk` (fixed `$` loss derived from SL distance).
- **`G-09` Trade Journal & Habit Coach:**
  - *Already has:* Trade capture, `setupTag` dropdown, journal note editor, CSV export, hourly & per-symbol PnL, and automatic `coachNotesAr/En` (early exits <0.8R, post-2-loss cooldown).
  - *Exact gap remaining:* `mistakeTag` exists in the data model but has no input selector in the order form; missing separate emotion tags, expectancy (`E`), monthly **P&L calendar heatmap**, and dedicated full-screen Journal tab/route.
- **`G-11` Synced Multi-Chart Bar Replay:**
  - *Already has:* `replayCutoffTs` syncing across split chart panes, step back/forward, scrubber, date jump, ATH/Low jump, pick start bar, random bar, and `1x–100x` speeds (`ChartReplayBar.tsx`, `KLineChartAdapter.tsx:1498-1503`).
  - *Exact gap remaining:* Missing sub-1x slow-motion speeds (`0.1x`, `0.25x`, `0.5x`).
- **`G-12` Modular Panel Docking:**
  - *Already has:* RightRail tabs, resizable bottom `PaperTradingPanel`, and `DerivativesSubPanes`.
  - *Exact gap remaining:* No standalone pop-out / rearrangeable widget layout configuration.
- **`G-13` Strategy Tester Under Chart:**
  - *Already has:* `StrategyTesterView.tsx` renders Overview, Equity vs. B&H, Underwater DD%, clickable Trades Log (`onJumpToTime`), Monte Carlo, 2D Parameter Optimizer, Monthly Returns, CSV/JSON export. `evaluator.ts:133-136` computes `longTrades`, `longWinRate`, `shortTrades`, `shortWinRate`.
  - *Exact gap remaining:* Long vs. Short breakdown table is not surfaced in UI, and there is no Trade Results PnL/R distribution histogram.
- **`G-14` Blind / Hidden-Date Replay:**
  - *Already has:* Isolated 38+12-bar Blind Puzzle in `apps/web/app/challenges/page.tsx`.
  - *Exact gap remaining:* No Blind Mode switch inside main chart `ChartReplayBar.tsx` to mask symbol ticker, date axis labels, and prices during full replay practice.
- **`G-15` Prop-Firm Challenge Simulator & Monte Carlo:**
  - *Already has:* Server-persisted $100k challenge in `apps/api/main.py:2741-3015` (4% static DD, 8% profit target, Supabase storage) + `runMonteCarlo()` in `paper-trading.ts`.
  - *Exact gap remaining:* No daily UTC drawdown breach rule, no trailing vs. static DD toggle or multi-phase preset selector, and no pass/ruin target probability inside Monte Carlo.
- **`G-17` Early Warning Center / Market Radar:**
  - *Already has:* Screener filters (`high-rvol`, `bb-squeeze`, regimes) in `apps/web/app/screener/page.tsx` and Perpetual Futures Pulse in `apps/web/app/markets/page.tsx`.
  - *Exact gap remaining:* No consolidated real-time anomaly feed combining RVOL spikes, BB squeezes, breakouts, and extreme funding rates in one alertable panel/rail tab.
- **`G-18` Gold Map / Macro Correlations:**
  - *Already has:* `BTC.D`/`ETH.D`/`USDT.D`/`TOTAL`/`TOTAL2`/`TOTAL3` (`market.py:451-458`), `MacroGaugesStrip.tsx`, and `DerivativesSubPanes.tsx`.
  - *Exact gap remaining:* No dedicated Gold/Metals correlation matrix (`GC=F`, `SI=F`, `DXY`, `EURUSD=X`, `CL=F`, SPX/NDX).
- **`G-19` Script Editor & Pine Converter:**
  - *Already has:* CodeMirror autocompletion, hover tooltips, real-time lint diagnostics (`codemirror-mersadscript.ts`), and `MersadScript` + `QuickJS-WASM` workers.
  - *Exact gap remaining:* No deterministic offline Pine Script v5/v6 → `MersadScript` transpiler/importer UI.
- **`G-20` Indicator Library Organization:**
  - *Already has:* 61 built-in indicators in 6 categories with bilingual descriptions, search, and favorites (`IndicatorsModal.tsx`, `indicators.ts`).
  - *Exact gap remaining:* No "New" release badges or finer sub-family filter pills.
- **`G-21` PWA Install App Experience:**
  - *Already has:* Complete manifest, service worker, update toast, and `/app` install page with `beforeinstallprompt`.
  - *Exact gap remaining:* Install CTA is only wired on `/app`, not surfaced globally in `TopBar` / `MobileNav` for eligible browsers.
- **`G-22` Cross-Device Template Sync:**
  - *Already has:* Paper orders, drawings, scripts, and watchlists sync to Supabase.
  - *Exact gap remaining:* `indicatorTemplates` and `drawingTemplates` are currently `localStorage`-only (`store.tsx:774,824`).
- **`G-23` Symbol Search Power Features:**
  - *Already has:* Market tabs, remote multi-provider search, live quote columns, and `>` Command Palette (`SymbolSearchModal.tsx`).
  - *Exact gap remaining:* No venue/exchange filter chips and no right-side live preview showing alternative venue listings for the same base asset.

---

## 4. Excluded / Paid-Only & License-Blocked List

Intentionally excluded from the $0 build roadmap to honor strict cost, license, and zero-mock-data rules:

1. **Real L2/Tick Orderflow for Forex, Stocks, Metals & CME Futures (Databento / Polygon / Rithmic):** Requires licensed commercial exchange market-data agreements ($hundreds–$thousands/mo); cannot be obtained legitimately at $0.
2. **Synthetic / Simulated Footprints for Non-Crypto Assets:** Excluded under the Zero Mock Data Policy unless clearly labeled as OHLC approximation—never presented as real bid/ask execution orderflow.
3. **PineTS / Vela-PineTS Runtime:** AGPL-3.0 open-source copyleft or commercial license ($1,199/dev/yr in Vela Pro); incompatible with closed-source free deployment (use deterministic Pine→`MersadScript` transpiler `G-19` instead).
4. **LuxAlgo 800+ Proprietary Indicator Library:** Commercial licensed IP exclusive to Vela Pro seats.
5. **Corporate Actions Calendars (Earnings, Dividends, Splits, IPOs) & Paid Macro/News APIs:** Requires paid Polygon/FMP/TradingEconomics/Finnhub tiers beyond free limits.
6. **Live Multi-Broker Order Routing / Execution (IBKR/Alpaca/cTrader live trading bridges):** Requires regulated brokerage API integrations, compliance/KYC handling, and hosted execution reliability outside $0 scope.
7. **Autonomous Paid LLM Charting Agent (`Quant`-style continuous tool-calling):** Recurring token cost per user turn violates strict $0 recurring cost; MersadX already beats zero-cost baselines with its local deterministic 15-school AI consensus engine.

---

## 5. MersadX Competitive Moats (Keep & Protect)

Where MersadX **already matches or beats** Vela Pro and Chartavia at $0—future phases must reinforce rather than dilute these advantages:

- **15-School Local AI Consensus Engine (<100ms, $0 API cost):** Runs Elliott Wave, 10 Harmonic patterns, Wyckoff, SMC, ICT, Liquidity, Divergence, Volume Profile, Regime, Gann Cycles, Price Action, Patterns, Fib, S/R, and MTF locally in [consensus-engine.ts](file:///c:/Mersadx-Platform/apps/web/lib/ai/consensus-engine.ts), plus A–F Setup Review (`setup-review-engine.ts`). Neither Vela Pro nor Chartavia ships a deterministic multi-school consensus engine at $0.
- **Obsidian Liquid Glass Aesthetic & 60fps Canvas 2D Discipline:** Adaptive Glass / Solid / OLED themes (`apps/web/app/globals.css`) paired with crisp KLineChart Canvas 2D rendering without GPU-killing canvas blur loops.
- **4-Pillar Regime-Aware Multi-Asset Screener:** Built-in RVOL, BB Squeeze, regime classification, and TA scan (`apps/web/app/screener/page.tsx`, `apps/web/lib/screener-ta.ts`).
- **50 Pro Drawing Tools + Object Tree / Drawings Manager:** Complete catalog incl. XABCD/ABCD harmonics, Elliott 12345/ABC/WXY, Gann Box/Star, Anchored VWAP, Fixed Range VP (`apps/web/lib/drawing-catalog.ts`) with groups, visibility, lock, reorder, and bulk delete (`apps/web/components/layout/DrawingsManagerTab.tsx`, `ObjectsRailTab.tsx`).
- **Dual-Engine Zero-Cost Scripting Sandbox:** Bilingual Arabic/English `MersadScript` DSL **plus** isolated `QuickJS-WASM` JavaScript worker (`apps/web/lib/scripting/mersadscript/`, `apps/web/lib/scripting/quickjs/`).
- **Regional & Macro Breadth + Infrastructure:** Live Saudi Tadawul (`.SR`), Egyptian stocks, US equities, Forex, Metals, Crypto dominance (`BTC.D`, `TOTAL`, `TOTAL2`, `TOTAL3`), 24/7 server-side alerts worker (`apps/api/alerts_worker.py`), TOTP 2FA, and free WebRTC live voice rooms.

---

## 6. Prioritized 3-Phase $0 Implementation Roadmap

### Phase A — High-Impact Quick Wins (1–2 Sessions)
Lowest engineering risk, immediate daily UX leap across **all markets** at $0:
- **`G-10` (P0):** `Alt`-hold Radial Tool Wheel over chart (favorites from `useDrawingStore`)
- **`G-14` (P0):** Blind / Hidden-Date Replay mode in `ChartReplayBar` & `KLineChartAdapter`
- **`G-16` (P0):** Standalone `/tools` Hub (Position Size, R:R, Pip Value, Margin, P&L, Compound Growth, DD Recovery, Risk of Ruin, Pivot Calculator + Live Global Sessions Clock)
- **`G-11` (P1):** Sub-1x Replay speeds (`0.1x`, `0.25x`, `0.5x`)
- **`G-17` (P1):** Unified Early Warning / Market Radar rail tab (RVOL spikes, BB squeezes, breakouts, funding extremes)
- **`G-21` (P1):** Global one-tap PWA "Install App" button (`beforeinstallprompt` lifted from `/app`)
- **`G-23` (P1):** Symbol Search venue filter chips + right-side live quote & alternative listings preview
- **`G-18` (P2):** Gold & Precious Metals Correlation Map (`GC=F`, `SI=F`, `DXY`, `EURUSD=X`, `CL=F`, SPX/NDX)
- **`G-20` (P2):** Indicator Library "New" release badges & sub-family filter pills

### Phase B — Execution, Strategy Tester & Trade Journal
Elevates MersadX's trading workflow to full Vela Pro + Chartavia parity across **all markets**:
- **`G-07` (P0):** Pull-out TP & SL handles directly from chart entry line + inline `[BE]/[Rev]/[×]` actions on `mxOrderLine`
- **`G-08` (P0):** Order ticket sizing modes: `units`, `cash_value`, `equity_pct`, `cash_at_risk`
- **`G-09` (P0):** Trade Journal upgrades: monthly P&L calendar heatmap, expectancy metric, `mistakeTag`/emotion selectors, and full-view journal tab/route
- **`G-13` (P0):** Strategy Tester Long vs. Short breakdown table + Trade Results PnL/R histogram (reading existing `evaluator.ts` fields)
- **`G-15` (P1):** Prop-Firm Challenge daily UTC drawdown limit, trailing vs. static DD presets, and Monte Carlo target/ruin probability
- **`G-19` (P1):** Deterministic Pine Script v5/v6 → `MersadScript` transpiler/importer with structured warnings
- **`G-22` (P1):** Cross-device Supabase sync for `indicatorTemplates` & `drawingTemplates`
- **`G-12` (P2):** Flexible panel layout / pop-out docking ergonomics

### Phase C — Native $0 Crypto Orderflow Suite
True real-tick & L2 execution analytics via free Binance public WebSockets (**Crypto-Only**, honestly gated on non-crypto symbols):
- **`G-03` (P0):** Cumulative Volume Delta (`MX_CVD`) sub-pane with session reset & divergence markers
- **`G-01` (P1):** Real-tick `aggTrade` Footprint charts (Web Worker ring buffer, stacked imbalances, unfinished auctions, delta/avg-size modes)
- **`G-02` (P1):** TPO / Market Profile additions (single prints, poor highs/lows, Initial Balance, split vs. merged sessions) *(All Markets via OHLCV)*
- **`G-04` (P1):** On-chart Volume Bubbles sized by real bucketed prints
- **`G-05` (P1):** Aligned Bar Stats row under chart (Volume, Delta, Buy Vol, Sell Vol, Trades Count)
- **`G-06` (P1):** DOM depth imbalance gauge, whale-wall highlights & rolling L2 heatmap buffer in `OrderBookTape.tsx`
