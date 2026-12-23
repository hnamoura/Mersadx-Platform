# Phase D Architectural Spec — Chartavia & Vela $0-Cost Parity (Slices D1–D4)

**Status:** Implementation-Ready Spec  
**Date:** 2026-12-23  
**Baseline:** Post-Phase-P2 (`416` passing Vitest tests, `19/23` original audit gaps done)  
**Source Audit:** [post-p2-remaining-gaps.md](file:///c:/Mersadx-Platform/docs/audits/post-p2-remaining-gaps.md)  
**Parallelism Guarantee:** Slices **D1, D2, D3, D4** have **zero overlapping files** so each slice can be executed in its own fresh thread without merge conflicts.

---

## Mandatory Guardrails (Apply to All Slices D1–D4)

- **Strict $0 Data Cost:** Zero paid APIs, zero fabricated/synthetic data.
- **60fps Canvas:** ZERO `ctx.shadowBlur` loops and ZERO CSS `backdrop-filter` over the live KLineChart canvas.
- **Obsidian Liquid Glass & Bilingual Parity:** Canonical glass tokens, logical RTL/LTR spacing (`ms-`, `me-`, `ps-`, `pe-`, `text-start`), `tabular-nums`, 100% AR/EN + Dark/Light parity, SSR-safe `useEffect` storage/DOM access.
- **Test Safety:** Preserve all existing **416** Vitest tests, all `data-testid`/`aria-label` selectors, and use standard Vitest assertions only.

---

## Slice Ownership Matrix (Zero File Conflicts)

| Slice | Existing Files Edited | New Files Created | Vitest File Added |
| :--- | :---: | :---: | :--- |
| **D1** — Live Reliability, Tab Price, Document PiP & Split-Screen Fix | 4 | 2 | `apps/web/tests/phase-d1-reliability-pip.test.ts` |
| **D2** — Trade Relay (Alerts → Paper Orders & Webhooks) + `/tools` Hub (`G-16`) | 7 | 2 | `apps/web/tests/phase-d2-trade-relay-tools.test.ts` |
| **D3** — Historical Crypto Orderflow Lookback & `avg_size` Footprint (`G-01`, `G-04`) | 6 | 2 | `apps/web/tests/phase-d3-orderflow-history.test.ts` |
| **D4** — Edge Stats, What-If Simulator, TV `.txt` Importer, Auto-Repair & Auto-Draw | 6 | 5 | `apps/web/tests/phase-d4-analytics-importers-autodraw.test.ts` |

---

## Slice D1 — Live Reliability, Tab Price, Document PiP & Split-Screen Fix

### 1. Verified Exact File Map

**Existing files to edit (4):**
- `apps/web/lib/market-feed-bus.ts`
- `apps/web/components/chart/KLineChartAdapter.tsx`
- `apps/web/app/chart/page.tsx`
- `apps/web/components/chart/ChartFloatingPip.tsx`

**New files to create (2):**
- `apps/web/lib/chart-gap-recovery.ts`
- `apps/web/tests/phase-d1-reliability-pip.test.ts`

### 2. Concise Technical Contract

1. **Gapless Candle Recovery (`market-feed-bus.ts`, `chart-gap-recovery.ts`, `KLineChartAdapter.tsx`):**
   - `MarketFeedBus` registers singleton `document.visibilitychange` and `window.online` listeners (SSR-guarded inside browser init). Track `hiddenAtMs: number | null`. On `visibilityState === "visible"` with `Date.now() - hiddenAtMs >= 15_000`, or on `window.online`, force-reconnect stale WS sockets and notify subscribers via `subscribeRecovery(cb: (reason: "visibility" | "online", hiddenMs: number) => void): () => void`.
   - Pure helpers in `chart-gap-recovery.ts`:
     ```ts
     export const WAKE_GAP_THRESHOLD_MS = 15_000;
     export function shouldTriggerGapRecovery(hiddenDurationMs: number, reason: "visibility" | "online"): boolean;
     export function mergeBackfilledKlines(existing: readonly Kline[], incoming: readonly Kline[]): {
       merged: Kline[];
       appendedOrUpdated: Kline[];
     };
     ```
   - `KLineChartAdapter.tsx` subscribes to `marketFeedBus.subscribeRecovery(...)` inside its live `subscribeBar` lifecycle (skipped during `delayed` or `replayMode`). On recovery, fetch missed bars via `fetchUnifiedKlines(symbol, interval, limit)` (calculating `limit` from `(now - lastBar.openTime) / intervalMs + 4`, clamped `[10, 500]`), merge into `allKlinesRef.current` with `mergeBackfilledKlines`, and feed only `appendedOrUpdated` bars sequentially through the existing `callback(...)` / `stepTransformedTick(...)` path—preserving zoom, scroll position, drawings, and active indicators without calling `applyNewData`.

2. **Live Browser Tab Title (`chart-gap-recovery.ts`, `app/chart/page.tsx`):**
   - Pure helper:
     ```ts
     export function formatLiveTabTitle(params: {
       symbol: string;
       price: number | null;
       changePct: number | null;
       isBlindReplay: boolean;
     }): string;
     // Returns "Blind Replay | MersadX" when isBlindReplay === true
     // Otherwise "BTCUSDT · 95,420.50 (+2.14%) — MersadX" (or "MersadX" if price is null)
     ```
   - `app/chart/page.tsx` updates `document.title` on a throttled interval (`1500ms`) during live mode, never overwriting the Blind Replay masked title (`Blind Replay | MersadX`), and restores the base title on unmount.

3. **OS-Level Document PiP + Draggable Fallback (`ChartFloatingPip.tsx`, `app/chart/page.tsx`):**
   - Storage key: `mersadx.floating_pip.pos.v1` (`{ x: number; y: number }`), read/written strictly inside `useEffect` (SSR-safe) and clamped to viewport bounds (`[8, window.innerWidth - width - 8]`, `[8, window.innerHeight - height - 8]`).
   - Feature-detect `typeof window !== "undefined" && "documentPictureInPicture" in window`. Provide a pop-out button (`aria-label` bilingual) that calls `window.documentPictureInPicture.requestWindow({ width: 290, height: 240 })`, safely copies `<style>` / same-origin `<link rel="stylesheet">` nodes + `data-theme`/`dir` attributes to the PiP document, and renders the live symbol list via a React Portal (`createPortal`) so updates stay reactive without `innerHTML` string interpolation.
   - When Document PiP is unsupported or closed, fall back to the pointer-draggable in-page `data-testid="floating-pip-card"` overlay (preserve existing `data-testid` and symbol add/remove behavior).

4. **Narrow / Split-Screen OHLC Overlap Fix (`KLineChartAdapter.tsx`):**
   - Attach a `ResizeObserver` on the pane root container to compute `isNarrowPane` (`width < 520`) and `isCompactPane` (`width < 360`).
   - In narrow/split panes, collapse `ohlc-status-line` to `SYMBOL · TF · C · Δ%` with an expandable toggle for full `O/H/L/V`, removing rigid `min-w-fit` overflow.
   - Offset `chart-legend-rows` (`top-2`) and `mobile-legend-pill` dynamically below any wrapped header height and away from the 1-Click Buy/Sell pill so zero collision occurs across `1x1`–`4x2` split layouts and mobile viewports.

### 3. Atomic Checklist (7 items)

- [x] Create `apps/web/lib/chart-gap-recovery.ts` with `shouldTriggerGapRecovery`, `mergeBackfilledKlines`, and `formatLiveTabTitle`.
- [x] Add `visibilitychange` (≥ 15s) and `online` recovery listeners + `subscribeRecovery` to `apps/web/lib/market-feed-bus.ts`.
- [x] Wire gapless REST backfill & non-destructive bar merge into `apps/web/components/chart/KLineChartAdapter.tsx` (skipping `replayMode` and `delayed`).
- [x] Fix narrow/split-screen `ohlc-status-line` vs. `chart-legend-rows` / `mobile-legend-pill` collision in `apps/web/components/chart/KLineChartAdapter.tsx`.
- [x] Add throttled (~1.5s) live `document.title` updates in `apps/web/app/chart/page.tsx` while preserving Blind Replay masking.
- [x] Upgrade `apps/web/components/chart/ChartFloatingPip.tsx` with `documentPictureInPicture.requestWindow()` portal + stylesheet/theme copy and `localStorage`-persisted pointer-draggable fallback.
- [x] Add `apps/web/tests/phase-d1-reliability-pip.test.ts` and verify all existing `416` + new Vitest tests pass.

---

## Slice D2 — Trade Relay (Alerts → Paper Orders & Webhooks) + Complete `/tools` Hub (`G-16`)

### 1. Verified Exact File Map

**Existing files to edit (7):**
- `apps/web/lib/store-types.ts`
- `apps/web/components/indicators/AlertsModal.tsx`
- `apps/web/components/chart/AlertsChecker.tsx` *(verified path: `components/chart/`, not `components/indicators/`)*
- `apps/api/alerts_worker.py`
- `apps/api/main.py`
- `apps/web/lib/tools-calculators.ts`
- `apps/web/app/tools/page.tsx`

**New files to create (2):**
- `apps/web/lib/trade-relay.ts`
- `apps/web/tests/phase-d2-trade-relay-tools.test.ts`

### 2. Concise Technical Contract

1. **Trade Relay Data Contract (`store-types.ts`, `trade-relay.ts`):**
   - Extend `Alert` in `apps/web/lib/store-types.ts`:
     ```ts
     export interface AlertPaperRelayConfig {
       enabled: boolean;
       side: "buy" | "sell";
       sizingMode: "fixed_qty" | "risk_pct";
       qty?: number;          // when sizingMode === "fixed_qty"
       riskPct?: number;      // when sizingMode === "risk_pct" (e.g. 1 = 1% equity)
       slPct?: number;        // optional SL distance % from trigger price
       tpPct?: number;        // optional TP distance % from trigger price
       cooldownSec?: number;  // default 60s idempotency guard
     }
     // On Alert:
     paperRelay?: AlertPaperRelayConfig;
     webhookPayloadTemplate?: string; // JSON string with {{ticker}}, {{close}}, {{interval}}, {{side}}, {{time}}, {{alert_name}}
     ```
   - Pure helpers in `apps/web/lib/trade-relay.ts`:
     - `renderWebhookPayloadTemplate(template: string, ctx: WebhookTemplateContext): { ok: boolean; raw: string; parsed?: Record<string, unknown>; error?: string }` — safely JSON-escapes substituted string values (`{{ticker}}`, `{{close}}`, `{{interval}}`, `{{side}}`, `{{time}}`, `{{alert_name}}`) and validates `JSON.parse`.
     - `canExecutePaperRelay(alertId: string, nowMs: number, cooldownSec: number, lastExecMap: Map<string, number>): boolean` — deterministic idempotent cooldown guard preventing double-fills on re-renders or duplicate ticks.
     - `buildRelayPaperOrderParams(alert: Alert, triggerPrice: number, accountBalance: number)` — computes `side`, `qty`, `entryPrice`, `sl`, `tp` using `calcOrderSizing` from `paper-trading.ts`.
   - Storage key for client relay cooldown persistence across tab refreshes: `mersadx.trade_relay.cooldowns.v1` (SSR-safe inside `useEffect`).

2. **Trade Relay UI & Execution (`AlertsModal.tsx`, `AlertsChecker.tsx`, `alerts_worker.py`, `main.py`):**
   - `AlertsModal.tsx`: Collapsible **Trade Relay** section with (a) Auto Paper Order toggle + side, sizing mode (`Fixed Qty` / `Risk %`), SL %, TP %, Cooldown (s), and (b) Webhook JSON Payload Template editor with clickable token chips (`{{ticker}}`, `{{close}}`, `{{interval}}`, `{{side}}`, `{{time}}`, `{{alert_name}}`) + live formatted JSON preview and syntax error badge.
   - `AlertsChecker.tsx`: When an alert triggers, (1) if `alert.paperRelay?.enabled` and `canExecutePaperRelay(...)` passes, call `placePaperOrder(...)` once and record execution timestamp; (2) if `alert.webhookUrl` is set and `alert.webhookPayloadTemplate` is valid JSON, pass `custom_payload` to `POST /api/v1/alerts/dispatch-webhook`.
   - `apps/api/main.py`: Add `custom_payload: Optional[Dict[str, Any]] = None` (max serialized size 8 KB) to `WebhookAlertRequest`; merge/send via existing `_send_ssrf_safe_webhook` without weakening SSRF IP-pinning or ownership checks.
   - `apps/api/alerts_worker.py`: Extend `interpolate_alert_template` with `{{side}}` and `{{alert_name}}`; add `render_webhook_json_payload(...)` so background 24/7 alerts also deliver templated JSON webhooks via `_send_ssrf_safe_webhook`, and add idempotent cooldown check for server-side `paper_relay` metadata when present.

3. **Complete `/tools` Hub — Close `G-16` (`tools-calculators.ts`, `app/tools/page.tsx`):**
   - Add 5 pure-TS calculators to `apps/web/lib/tools-calculators.ts`:
     1. `calculatePipValue({ pairType: "fx_major" | "fx_jpy" | "gold" | "crypto", lotSize, contractSize?, pipSize?, price, quoteToAccountRate? })` → `{ valid, pipSize, pipValuePerLot, positionPipValue, valuePer10Pips }`.
     2. `calculateDrawdownRecovery({ drawdownPct, balance?, avgMonthlyReturnPct? })` → `{ valid, gainNeededPct, remainingCapital, lossAmount, monthsToRecover }`.
     3. `calculateRiskOfRuin({ winRatePct, avgWinR, avgLossR, riskPerTradePct, drawdownThresholdPct? })` → `{ valid, edgePerTradeR, riskOfRuinPct, consecutiveLossesToThreshold, kellyPct }`.
     4. `calculateStandaloneMargin({ price, qty, leverage, contractMultiplier? })` → `{ valid, notionalValue, requiredMargin, marginPct, freeMarginAfter? }`.
     5. `calculateStandalonePnl({ side: "long" | "short", entryPrice, exitPrice, qty, feePct?, leverage? })` → `{ valid, grossPnl, totalFees, netPnl, returnPct, roePct }`.
   - Wire all 5 calculators into `apps/web/app/tools/page.tsx` as tabs alongside existing 4 tabs + `GlobalSessionsClock` (10/10 complete), with full AR/EN labels, `tabular-nums`, and `dir="ltr"` on signed numeric outputs.

### 3. Atomic Checklist (8 items)

- [x] Extend `Alert` in `apps/web/lib/store-types.ts` with `AlertPaperRelayConfig` and `webhookPayloadTemplate`.
- [x] Create `apps/web/lib/trade-relay.ts` with JSON webhook template renderer/validator, paper order sizing resolver, and idempotent cooldown guard.
- [x] Add Trade Relay UI (Auto Paper Order + Webhook JSON Template Builder & live preview) to `apps/web/components/indicators/AlertsModal.tsx`.
- [x] Wire idempotent Paper Order auto-execution and `custom_payload` webhook dispatch in `apps/web/components/chart/AlertsChecker.tsx`.
- [x] Extend `apps/api/main.py` (`WebhookAlertRequest.custom_payload` ≤ 8 KB) and `apps/api/alerts_worker.py` (`{{side}}`, `{{alert_name}}`, templated JSON webhook + idempotent relay guard).
- [x] Add `calculatePipValue`, `calculateDrawdownRecovery`, `calculateRiskOfRuin`, `calculateStandaloneMargin`, and `calculateStandalonePnl` to `apps/web/lib/tools-calculators.ts`.
- [x] Add the 5 new calculator tabs to `apps/web/app/tools/page.tsx` with AR/EN parity, `tabular-nums`, and `dir="ltr"` signed outputs (`G-16` 10/10).
- [x] Add `apps/web/tests/phase-d2-trade-relay-tools.test.ts` and verify all existing `416` + new Vitest tests pass.

---

## Slice D3 — Historical Crypto Orderflow Lookback & `avg_size` Footprint (`G-01`, `G-04`)

### 1. Verified Exact File Map

**Existing files to edit (6):**
- `apps/web/lib/orderflow-types.ts`
- `apps/web/lib/orderflow-footprint.ts`
- `apps/web/lib/orderflow-stream-manager.ts`
- `apps/web/lib/indicators.ts`
- `apps/web/lib/chart-indicators.ts`
- `apps/web/components/chart/BarStatsStrip.tsx`

**New files to create (2):**
- `apps/web/lib/orderflow-idb-cache.ts`
- `apps/web/tests/phase-d3-orderflow-history.test.ts`

### 2. Concise Technical Contract

1. **Client IndexedDB Cache (`orderflow-idb-cache.ts`):**
   - DB name: `mersadx_orderflow_v1`, object store: `footprint_bars` keyed by `${symbol}:${intervalMs}:${barTimestamp}`.
   - Strict limits: `MAX_CACHE_ENTRIES = 1_500`, `CACHE_TTL_MS = 24 * 60 * 60 * 1000` (24h). Evicts expired entries first, then oldest `cachedAt` (LRU/FIFO) whenever count exceeds cap.
   - SSR-safe & resilient: if `typeof indexedDB === "undefined"` or opening throws (private browsing / restricted storage), degrades silently to an in-memory/no-op adapter returning `[]` on reads and resolving cleanly on writes.
   - API:
     ```ts
     export interface OrderflowCacheAdapter {
       loadBars(symbol: string, intervalMs: number, fromTs: number, toTs: number): Promise<FootprintBar[]>;
       saveBars(symbol: string, intervalMs: number, bars: readonly FootprintBar[]): Promise<void>;
       evictExpiredAndExcess(nowMs?: number): Promise<number>;
       clearSymbol(symbol: string): Promise<void>;
     }
     ```

2. **Paginated Historical `aggTrades` Fetcher (`orderflow-types.ts`, `orderflow-stream-manager.ts`):**
   - Add `OrderflowHistoryProgress` to `orderflow-types.ts`:
     ```ts
     export interface OrderflowHistoryProgress {
       active: boolean;
       pagesFetched: number;
       maxPages: number;
       ticksLoaded: number;
       oldestLoadedTs: number | null;
       cancelled: boolean;
       error: string | null;
     }
     ```
   - Include `historyProgress: OrderflowHistoryProgress` in `OrderflowStreamSnapshot`.
   - Add `backfillHistoricalRange(symbol: string, opts: { lookbackMs: number; maxPages?: number; pageDelayMs?: number }): Promise<number>` and `cancelHistoricalBackfill(symbol: string): void` to `OrderflowStreamManager`:
     - Uses strictly $0 Binance public endpoints (`api.binance.com/api/v3/aggTrades` with `data-api.binance.vision` fallback) via `startTime`/`endTime` (1-hour windows max per Binance API rules) or `fromId` pagination (`limit=1000`).
     - Hydrates cached `FootprintBar`s from `orderflow-idb-cache.ts` first so repeated views avoid redundant HTTP calls.
     - Rate-limit safe: default `pageDelayMs = 180ms`, `maxPages = 20` cap per request, exponential backoff on HTTP `429`/`418`, and immediate abort via `AbortController` when cancelled or unsubscribed.
     - Persists newly built closed bars into IndexedDB on completion.

3. **`avg_size` Footprint Display Mode (`orderflow-types.ts`, `orderflow-footprint.ts`, `indicators.ts`, `chart-indicators.ts`):**
   - Define `export type FootprintDisplayMode = "bid_ask" | "delta" | "total" | "avg_size";` in `orderflow-types.ts`.
   - Add pure helper `computeBucketAvgSize(bucket: Pick<FootprintBucket, "totalVol" | "tradesCount">): number` in `orderflow-footprint.ts` (`tradesCount > 0 ? totalVol / tradesCount : 0`).
   - Add `{ label: "متوسط الحجم", labelEn: "Avg Size", value: "avg_size" }` to `footprint.params.displayMode.options` in `apps/web/lib/indicators.ts`.
   - In `apps/web/lib/chart-indicators.ts` (`MX_FOOTPRINT`), widen `FootprintBarExtData.displayMode` to `FootprintDisplayMode` and render `avg_size` cells using per-bar max `avgSize` intensity normalization (amber/violet heatmap tint, `compactVol(avgSize)` centered text at LOD ≥ 36px, zero `ctx.shadowBlur`).

4. **On-Demand Crypto History UI (`BarStatsStrip.tsx`):**
   - Render a compact, bilingual historical lookback strip inside `BarStatsStrip.tsx` (strictly when `isCryptoOrderflowSymbol(symbol)` is true; non-crypto keeps the existing `Crypto-Only` badge unchanged): quick lookback buttons (`2h`, `6h`, `24h`), live progress pill (`pagesFetched/maxPages · ticksLoaded`), and `Cancel` button calling `orderflowStreamManager.cancelHistoricalBackfill(symbol)`.

### 3. Atomic Checklist (7 items)

- [ ] Add `FootprintDisplayMode` (`"avg_size"`) and `OrderflowHistoryProgress` to `apps/web/lib/orderflow-types.ts`.
- [ ] Add `computeBucketAvgSize` and cache hydration/export methods (`hydrateBars`, `getClosedBars`) to `FootprintRingBuffer` in `apps/web/lib/orderflow-footprint.ts`.
- [ ] Create `apps/web/lib/orderflow-idb-cache.ts` with 24h TTL + 1,500-entry eviction and graceful fallback when `indexedDB` is unavailable.
- [ ] Extend `apps/web/lib/orderflow-stream-manager.ts` with paginated $0 Binance `aggTrades` lookback (`backfillHistoricalRange`, `cancelHistoricalBackfill`, rate-limit pacing, progress tracking, IndexedDB hydration).
- [ ] Add `avg_size` option to `apps/web/lib/indicators.ts` and implement 60fps `avg_size` cell rendering in `MX_FOOTPRINT` (`apps/web/lib/chart-indicators.ts`).
- [ ] Add on-demand Crypto historical lookback controls (`2h`/`6h`/`24h`, progress, cancel) to `apps/web/components/chart/BarStatsStrip.tsx` preserving the non-crypto `Crypto-Only` badge.
- [ ] Add `apps/web/tests/phase-d3-orderflow-history.test.ts` and verify all existing `416` + new Vitest tests pass.

---

## Slice D4 — Edge Stats, Interactive "What-If" Simulator, TV `.txt` Importer, Script Auto-Repair & Auto-Draw

### 1. Verified Exact File Map

**Existing files to edit (6):**
- `apps/web/components/journal/JournalAnalyticsCards.tsx`
- `apps/web/components/journal/JournalFullView.tsx`
- `apps/web/components/scripting/StrategyTesterView.tsx`
- `apps/web/components/layout/WatchlistRailTab.tsx`
- `apps/web/components/scripting/ScriptEditor.tsx`
- `apps/web/components/ai/ChartAIInspector.tsx` *(verified: `AIOverlay.tsx` delegates directly to `ChartAIInspector.tsx`, which already uses `useDrawingStore`, keeping D4 zero-conflict with D1's `KLineChartAdapter.tsx`)*

**New files to create (5):**
- `apps/web/lib/edge-whatif-analytics.ts`
- `apps/web/lib/tv-watchlist-parser.ts`
- `apps/web/lib/scripting/script-auto-repair.ts`
- `apps/web/lib/ai/auto-draw.ts`
- `apps/web/tests/phase-d4-analytics-importers-autodraw.test.ts`

### 2. Concise Technical Contract

1. **Edge Stats & Interactive "What-If" Simulator (`edge-whatif-analytics.ts`, `JournalAnalyticsCards.tsx`, `JournalFullView.tsx`, `StrategyTesterView.tsx`):**
   - Unified normalized trade input so both `/journal` (`JournalTradeEntry`) and `StrategyTesterView` (`StrategyTrade`) share one pure-TS engine:
     ```ts
     export interface NormalizedAnalyticsTrade {
       id: string;
       pnl: number;
       rMultiple?: number;
       openedAt: number;
       closedAt: number;
       maeR?: number; // Adverse excursion in R (or derived from sl/entry/exit when present)
       mfeR?: number; // Favorable excursion in R
     }
     export interface WhatIfFilters {
       skipWeekdays?: number[]; // 0=Sun..6=Sat (UTC)
       removeWorstPct?: number; // 0..25
       dailyLossCapR?: number | null; // e.g. 2 => cap daily loss at -2R (skip rest of day)
       session?: "all" | "asia" | "london" | "new_york";
     }
     ```
   - `computeEdgeStats(trades)` returns:
     - `maeMfe`: `{ avgMaeR, avgMfeR, captureRatio, sampleCount }` (uses real trade fields; returns `null` when unavailable—zero fabricated values).
     - `dayHourMatrix`: 7×24 UTC cells `{ day, hour, trades, netPnl, winRate }`.
     - `holdTimeBuckets`: `["<15m", "15m–1h", "1h–4h", "4h–1d", ">1d"]` with `{ trades, avgR, netPnl, winRate }`.
   - `simulateWhatIf(trades, filters, startingEquity)` returns `{ baselineEquity, simulatedEquity, removedCount, baselineNetPnl, simulatedNetPnl, deltaPnl, simulatedWinRate, simulatedMaxDdPct }`.
   - Render compact bilingual Edge Stats + What-If filter bar + dual-line SVG equity comparison in `JournalAnalyticsCards.tsx` (fed via optional `entries` prop from `JournalFullView.tsx`) and in a new `"edge"` / What-If section inside `StrategyTesterView.tsx`.

2. **TradingView `.txt` Watchlist Importer (`tv-watchlist-parser.ts`, `WatchlistRailTab.tsx`):**
   - Pure parser `parseTradingViewWatchlistText(raw: string): { items: string[]; sectionsCount: number; symbolsCount: number }`:
     - Recognizes `###SECTION NAME` headers and emits canonical `=== SECTION NAME ===` watchlist section markers.
     - Normalizes `EXCHANGE:SYMBOL` entries: strips exchange prefixes (`BINANCE:BTCUSDT` → `BTCUSDT`, `NASDAQ:AAPL` → `AAPL`, `OANDA:XAUUSD` → `XAUUSD`, `FX:EURUSD` → `EURUSD=X` or canonical MersadX alias, strips `.P` perp suffix cleanly), deduplicates while preserving section order.
   - `WatchlistRailTab.tsx` routes `.txt`/`.csv` file imports through `parseTradingViewWatchlistText` and passes `items` to `importWatchlistSymbols(items)`.

3. **1-Click Script Auto-Repair (`script-auto-repair.ts`, `ScriptEditor.tsx`):**
   - Pure deterministic repair engine `autoRepairMersadScript(source: string, errorMessage?: string | null): { repairedCode: string; fixesApplied: Array<{ id: string; labelEn: string; labelAr: string; line?: number }>; changed: boolean }`:
     - Fixes common `MersadScript` / transpiled Pine errors: (a) Pine `:=` reassignment → `=`, (b) leftover `var ` / `varip ` / `const ` declarations → `let `, (c) redefined `let x = ...` in same scope → `x = ...`, (d) unsupported `style=...` / `linewidth=...` / `transp=...` kwargs stripped cleanly, (e) missing `let` on undeclared identifier assignments flagged by lint/eval error, (f) unclosed parentheses/brackets on single-line calls.
   - `ScriptEditor.tsx`: When `error` is active, show a 1-click **Auto-Repair** button. Clicking previews the line-level diff summary and applies the fix while storing `lastRepairSnapshotRef` so a 1-click **Undo Repair** button restores the exact pre-repair source.

4. **1-Click Auto-Draw Mode (`auto-draw.ts`, `ChartAIInspector.tsx`):**
   - Pure converter `buildAutoDrawingsFromAI(payload: AIAnalysisPayload | null, zones: readonly AIZone[], existingDrawings: readonly Drawing[], symbol: string): Array<Omit<Drawing, "id">>` that converts detected S/R levels (`horizontal` rays/lines) and trendlines/channels (`trendline` 2-point segments from `payload.patterns` / `payload.structureBreaks` / `zones`) into standard editable `Drawing` payloads, filtered through `isDrawingDuplicate` so repeated clicks never stack duplicate drawings.
   - `ChartAIInspector.tsx`: Add a 1-click **Auto-Draw** button (`data-testid="ai-auto-draw-btn"`) next to existing AI scan controls that adds all deduplicated drawings to `useDrawingStore` and shows a bilingual toast with the count added (all immediately selectable, draggable, and editable via existing drawing tools).

### 3. Atomic Checklist (8 items)

- [ ] Create `apps/web/lib/edge-whatif-analytics.ts` with `computeEdgeStats` (MAE/MFE, Day×Hour matrix, Hold-Time vs. R) and `simulateWhatIf` equity re-simulator.
- [ ] Integrate Edge Stats & Interactive What-If Simulator into `apps/web/components/journal/JournalAnalyticsCards.tsx` and pass `entries` from `apps/web/components/journal/JournalFullView.tsx`.
- [ ] Integrate Edge Stats & Interactive What-If Simulator into `apps/web/components/scripting/StrategyTesterView.tsx`.
- [ ] Create `apps/web/lib/tv-watchlist-parser.ts` and upgrade `.txt`/`.csv` import in `apps/web/components/layout/WatchlistRailTab.tsx` (`EXCHANGE:SYMBOL` + `###SECTION`).
- [ ] Create `apps/web/lib/scripting/script-auto-repair.ts` with deterministic repair rules and wire 1-click Auto-Repair + diff summary + Undo in `apps/web/components/scripting/ScriptEditor.tsx`.
- [ ] Create `apps/web/lib/ai/auto-draw.ts` converting AI S/R & trendlines into deduplicated editable `Drawing` objects.
- [ ] Add 1-click **Auto-Draw** button (`data-testid="ai-auto-draw-btn"`) in `apps/web/components/ai/ChartAIInspector.tsx`.
- [ ] Add `apps/web/tests/phase-d4-analytics-importers-autodraw.test.ts` and verify all existing `416` + new Vitest tests pass.
