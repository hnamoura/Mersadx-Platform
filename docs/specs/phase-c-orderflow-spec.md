# Phase C Architectural Build Spec — Native $0 Crypto Orderflow Suite

**Spec Date:** 2026-12-23  
**Source Audit:** [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md)  
**Scope:** 6 Actionable Orderflow Items — `G-03` (P0), `G-01` (P1), `G-02` (P1), `G-04` (P1), `G-05` (P1), `G-06` (P1)  
**Execution Slices:** **Slice C1** (`G-03`, `G-05`, `G-02`, `G-06`) · **Slice C2** (`OrderflowStreamManager`, `G-01`, `G-04`)  
**Cost & Data Policy:** Strictly **$0 recurring infrastructure cost** · **100% Real Binance Free Data — ZERO Synthetic/Fake Ticks**

---

## Mandatory Guardrails & Non-Negotiable Constraints

- **60fps Canvas Guardrails:** ZERO CSS `backdrop-filter` over the live KLineChart canvas, ZERO `ctx.shadowBlur` loops on historical bars, footprint cells, or bubbles.
- **Obsidian Liquid Glass, SSR & Test Safety:**
  - Strictly use canonical tokens (`glass-app-bg`, `glass-bar`, `glass-panel`, `glass-floating`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`), logical RTL/LTR spacing, `tabular-nums`, and 100% AR (RTL) / EN (LTR) + Dark/Light parity.
  - Hydrate `localStorage` / WebSocket subscriptions strictly inside `useEffect` (zero SSR hydration mismatches; keep `app/layout.tsx` a Server Component).
  - Preserve all existing `data-testid`, `aria-label`, and all **369+** existing Vitest tests.
- **Zero Synthetic Orderflow Policy:**
  - Never fabricate fake bid/ask prints, fake footprints, or fake volume bubbles from OHLC candles.
  - When viewing non-crypto symbols (Forex, Stocks, Metals, Indices, Crypto Indices) or historical bars older than the real `aggTrade` buffer, render an explicit bilingual badge: `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية` (or `No live ticks for historical bars` / `لا توجد صفقات حية للشموع التاريخية`).
- **Hard Memory & Tick-Flush Budget:**
  - Never call React `setState` per incoming trade tick.
  - All live streams flush on `requestAnimationFrame` or `100ms` batched timers.
  - Strict ring-buffer caps: max `200` footprint bars, max `150` DOM heatmap snapshots, max `200` volume-bubble bar buckets (`<= 24` price buckets/bar).

---

## 0. Verified Historical `kline` Telemetry Audit

Inspection of the existing data pipeline confirms:
1. **`packages/shared/src/binance.ts` (`toBinanceKline`, lines 123–137):** Already parses Binance REST `/api/v3/klines` fields `raw[8]` → `trades: number` and `raw[9]` → `takerBuyBaseVolume: number` onto `Kline`.
2. **`packages/shared/src/binance.adapter.ts` (`parseKlineWsMessage`, lines 199–214) & `KLineChartAdapter.tsx` (lines 1049–1050):** Already parse live WS `k.n` → `trades` and `k.V` → `takerBuyBaseVolume`.
3. **Two Critical Gaps Found in the Web Adapter Layer (Zero Extra HTTP Requests to Fix):**
   - `apps/web/components/chart/chart-adapter-utils.ts` (`toChartData`, lines 256–266) forwards `takerBuyBaseVolume` onto KLineCharts bars, **but omits `tradesCount` (`k.trades`)** and does not forward `takerBuyVolume`.
   - `apps/web/components/chart/KLineChartAdapter.tsx` (lines 1024, 1116, 1128) forwards `takerBuyBaseVolume` on live `callback(...)` updates, **but omits `tradesCount`**.
   - `apps/web/lib/market-data.ts` (`marketCandleToKline`, lines 555–572) currently sets `trades: 0` and `takerBuyBaseVolume: 0` on non-crypto / proxy candles. Because `MX_DELTA` checks `tbv >= 0`, a non-crypto candle with `takerBuyBaseVolume: 0` is misinterpreted as `delta = 2 * 0 - v = -v` (100% sell volume!).
   - **Fix:** Add optional `takerBuyVolume?: number` and `tradesCount?: number` on `OHLCV` / `OhlcBarInput` / `KLineData` bar objects; set `takerBuyVolume` & `tradesCount` **only** when the bar comes from real Binance Spot klines (`supportsWs === true` / `hasRealTakerData`), leaving them `undefined` on non-crypto and proxy feeds.

---

## 1. Verified File Map

### 1.1 Existing Files to Edit (Verified in Repo)

| File | Slice | Gap ID(s) | Purpose of Edit |
| :--- | :---: | :--- | :--- |
| `apps/web/lib/market-data.ts` | C1 | `G-03`, `G-05` | Add optional `takerBuyVolume?: number` and `tradesCount?: number` to `MarketCandle` / exported `OHLCV` alias; keep `takerBuyVolume` / `tradesCount` `undefined` (not fabricated `0`) for delayed/proxy non-crypto bars while keeping `Kline` backwards-compatible (`takerBuyBaseVolume: 0` on `Kline` plus `hasRealOrderflow?: boolean` or checking `desc.sourceKind === "binance_spot"`). |
| `apps/web/components/chart/chart-adapter-utils.ts` | C1 | `G-03`, `G-05` | Update `toChartData(klines, isCryptoRealFeed)` to attach `takerBuyVolume` (aliasing `takerBuyBaseVolume` when real), `takerBuyBaseVolume`, and `tradesCount: k.trades` onto every `KLineData` bar; export `isCryptoOrderflowSymbol(symbol)` helper wrapping `parseSymbolDescriptor`. |
| `apps/web/lib/quant-indicators.ts` | C1, C2 | `G-01`, `G-02`, `G-03` | Extend `OhlcBarInput` with `takerBuyVolume?: number` and `tradesCount?: number`. Upgrade `computeTpoSeries` (`G-02`) with Single Prints, Poor Highs/Lows, Initial Balance (`IB`), and `sessionMode: "split" \| "merged"`. Add `computeCvdSeries` (`G-03`) with session reset & divergence markers. Add pure real-tick `aggregateFootprintBar` / `detectStackedImbalances` / `detectUnfinishedAuctions` (`G-01`) while keeping legacy `computeFootprintSeries` signature backwards-compatible for existing tests. |
| `apps/web/lib/indicators.ts` | C1, C2 | `G-01`, `G-02`, `G-03`, `G-04` | Add `cvd` (`MX_CVD`) and `volume-bubbles` (`MX_VOL_BUBBLES`) definitions to `INDICATOR_DEFS` (category `"profile"`, `isNew: true`). Upgrade existing `tpo-profile` params (`showSinglePrints`, `showPoorExtremes`, `showIB`, `sessionMode`) and existing `footprint` params (`displayMode: "bid_ask" \| "delta" \| "total"`, `stackCount`, `tickGroupMultiplier`, `backfillRecent`). |
| `apps/web/lib/chart-indicators.ts` | C1, C2 | `G-01`, `G-02`, `G-03`, `G-04` | Register `MX_CVD` sub-pane indicator (`G-03`) and `MX_VOL_BUBBLES` overlay indicator (`G-04`). Upgrade existing `MX_TPO` `calc`/`draw` (`G-02`) and existing `MX_FOOTPRINT` `calc`/`draw` (`G-01`) with real-tick `Map<number, FootprintBar>` ingestion, adaptive `barWidth >= 36px` LOD, stacked imbalance bands, unfinished auction markers, and zero `ctx.shadowBlur`. Update `resolveIndicatorRegistration` & `resolveCalcParams`. |
| `apps/web/lib/stores/ui-store.ts` | C1 | `G-05` | Add `barStatsVisible: boolean` + `setBarStatsVisible: (v: boolean) => void` (hydrated from `localStorage` inside `useEffect`, default `false`). |
| `apps/web/components/chart/KLineChartAdapter.tsx` | C1, C2 | `G-01`, `G-03`, `G-04`, `G-05` | Forward `takerBuyVolume` & `tradesCount` in live WS `callback(...)`; mount `<BarStatsStrip />` directly beneath the KLineChart canvas synced to `chart.getVisibleRange()` and `xAxis.convertToPixel()` (`G-05`); wire `OrderflowStreamManager` subscription inside `useEffect` when `footprint` or `volume-bubbles` is active on a crypto symbol, flushing live tick buckets on `rAF`/`100ms` into indicator `extendData` (`G-01`, `G-04`); render bilingual `Crypto-Only · Live Binance Ticks` badge when crypto-only orderflow indicators are active on non-crypto symbols. |
| `apps/web/components/chart/OrderBookTape.tsx` | C1 | `G-06` | Reuse the existing `depth20@100ms` WS frame inside `OrderBookTape.tsx` (zero duplicate WS connections) to feed: (1) live Bid/Ask Depth Imbalance Gauge, (2) configurable Whale-Wall threshold highlights, and (3) a capped `150`-snapshot rolling L2 Liquidity Heatmap Canvas 2D strip (zero `backdrop-filter`, zero `shadowBlur`). |

### 1.2 New Files to Create

| File | Slice | Gap ID(s) | Responsibility |
| :--- | :---: | :--- | :--- |
| `apps/web/lib/orderflow-types.ts` | C1 | `G-01`–`G-06` | Canonical TypeScript interfaces: `OHLCV`, `AggTradeTick`, `FootprintBucket`, `FootprintBar`, `DomLevel`, `DomSnapshot`, `DomImbalanceMetrics`, `TpoProfile`, `TpoSessionRow`, `CvdPoint`, `CvdDivergence`, `CvdSeries`, `VolumeBubbleCluster`, `BarStatsRow`. |
| `apps/web/lib/dom-analytics.ts` | C1 | `G-06` | Pure-TS L2 DOM helpers: `computeDomImbalance`, `detectWhaleWalls`, and `DomHeatmapRingBuffer` (fixed cap `150` snapshots, O(1) push, zero-allocation typed-array extraction for Canvas 2D). |
| `apps/web/components/chart/DomHeatmapCanvas.tsx` | C1 | `G-06` | Lightweight Canvas 2D rolling L2 liquidity heatmap strip mounted inside `OrderBookTape.tsx` (zero `shadowBlur`, zero `backdrop-filter`, theme-aware Dark/Light palette, `tabular-nums` hover readout). |
| `apps/web/components/chart/BarStatsStrip.tsx` | C1 | `G-05` | Aligned bottom Bar Stats Grid Row (`Volume`, `Delta`, `Buy Vol`, `Sell Vol`, `Trades Count`) synced strictly to KLineCharts bar X-coordinates via `chart.convertToPixel` / `getVisibleRange`, virtualized to visible bars only, with adaptive column hiding when `barWidth < 28px`, RTL/LTR + Dark/Light + `tabular-nums`, and bilingual non-crypto badge. |
| `apps/web/lib/orderflow-stream-manager.ts` | C2 | `G-01`, `G-04` | Singleton ref-counted `OrderflowStreamManager` managing a single Binance `@aggTrade` WebSocket per symbol (`wss://data-stream.binance.vision/ws/<sym>@aggTrade` with `wss://stream.binance.com:9443/ws/<sym>@aggTrade` fallback), optional 1-shot opt-in `GET /api/v3/aggTrades?limit=1000` backfill, strict ring-buffer caps (`200` bars), `100ms` / `rAF` batched subscriber notification, and automatic WS teardown when `refCount === 0`. |
| `apps/web/lib/orderflow-footprint.ts` | C2 | `G-01`, `G-04` | Pure-TS real-tick aggregation engine: dynamic tick-step quantization, `FootprintBar` ring-buffer builder (`max 200 bars`), diagonal `>= 3:1` stacked imbalance run detector (`>= 3` consecutive levels), unfinished auction detector (non-zero bid at bar high / non-zero ask at bar low), per-bar POC, and `VolumeBubbleCluster` bucketer with min-size threshold filter. |
| `apps/web/tests/phase-c-cvd-tpo-stats.test.tsx` | C1 | `G-02`, `G-03`, `G-05` | Unit + component tests for `computeCvdSeries` (UTC-day reset, visible-range reset, bullish/bearish divergence), `computeTpoSeries` (single prints, poor high/low, IB, split vs. merged), `toChartData` (`takerBuyVolume`, `tradesCount`), and `<BarStatsStrip />` (X-alignment, non-crypto empty state, RTL/LTR). |
| `apps/web/tests/phase-c-dom-upgrades.test.tsx` | C1 | `G-06` | Unit + component tests for `computeDomImbalance`, `detectWhaleWalls`, `DomHeatmapRingBuffer` (150-snapshot cap & eviction), and `OrderBookTape.tsx` integration (single WS reuse, non-crypto badge, whale highlight). |
| `apps/web/tests/phase-c-stream-footprint-bubbles.test.ts` | C2 | `G-01`, `G-04` | Unit tests for `OrderflowStreamManager` (ref-count dedup, single WS for Footprint + Bubbles, auto-teardown, 1-shot backfill cap, batched flush, no per-tick React setState), real-tick `FootprintBar` aggregation (200-bar ring cap, diagonal 3:1 stacked imbalances, unfinished auctions, POC, 3 display modes, LOD threshold `barWidth >= 36px`), and `VolumeBubbleCluster` sizing & min-size filtering. |

---

## 2. Canonical Shared TypeScript Interfaces (`apps/web/lib/orderflow-types.ts`)

```ts
export interface OHLCV {
  timestamp: number;          // Epoch ms (bar open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyVolume?: number;    // Real Binance k[9] / ws k.V (undefined on non-crypto)
  tradesCount?: number;       // Real Binance k[8] / ws k.n (undefined on non-crypto)
}

export interface AggTradeTick {
  aggId: number;              // Binance `a`
  price: number;              // Binance `p`
  qty: number;                // Binance `q`
  timestamp: number;          // Binance `T` (epoch ms)
  isBuyerMaker: boolean;      // Binance `m`: true => aggressive SELL (hit bid), false => aggressive BUY (lifted ask)
}

export interface FootprintBucket {
  priceLevel: number;         // Quantized lower price of bucket
  priceMid: number;           // Center price for Y-axis mapping
  bidVol: number;             // Aggressive sells (isBuyerMaker === true)
  askVol: number;             // Aggressive buys  (isBuyerMaker === false)
  totalVol: number;           // bidVol + askVol
  delta: number;              // askVol - bidVol
  tradesCount: number;        // Number of aggTrade prints in this bucket
  isPoc: boolean;             // Highest totalVol bucket in bar
  imbalance: "buy" | "sell" | null; // Diagonal >= imbalanceRatio (default 3:1)
  isStackedImbalance: boolean;// Part of >= 3 consecutive same-side diagonal imbalances
}

export interface FootprintBar {
  barTimestamp: number;       // Aligned bar openTime (ms)
  tickStep: number;           // Bucket height in price units
  buckets: FootprintBucket[]; // Sorted ascending by priceLevel
  totalBidVol: number;
  totalAskVol: number;
  totalVol: number;
  delta: number;
  tradesCount: number;
  pocPrice: number;
  unfinishedHigh: boolean;    // Top bucket has non-zero bidVol (buyers/sellers still contesting high)
  unfinishedLow: boolean;     // Bottom bucket has non-zero askVol (contesting low)
  stackedBuyRuns: Array<{ startPrice: number; endPrice: number; count: number }>;
  stackedSellRuns: Array<{ startPrice: number; endPrice: number; count: number }>;
  isRealTickData: true;       // Discriminant guaranteeing zero synthetic bars
}

export interface DomLevel {
  price: number;
  qty: number;
  total: number;
  notionalUsd: number;
  isWhaleWall: boolean;
  wallRatio: number;          // qty / medianSideQty
}

export interface DomSnapshot {
  timestamp: number;          // Epoch ms of depth20 frame
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  bids: Array<[number, number]>; // [price, qty] sorted desc (max 20)
  asks: Array<[number, number]>; // [price, qty] sorted asc  (max 20)
  totalBidQty: number;
  totalAskQty: number;
  imbalanceRatio: number;     // (totalBidQty - totalAskQty) / (totalBidQty + totalAskQty) in [-1, 1]
}

export interface TpoSinglePrint {
  lowPrice: number;
  highPrice: number;
  letter: string;
}

export interface TpoProfile {
  sessionKey: string;         // UTC date "YYYY-MM-DD" or merged range key
  startIdx: number;
  endIdx: number;
  vah: number;
  poc: number;
  val: number;
  ibHigh: number;             // Initial Balance High (first 60m = slots A + B)
  ibLow: number;              // Initial Balance Low  (first 60m = slots A + B)
  poorHigh: boolean;          // >= 2 distinct TPO letters at session top bin
  poorLow: boolean;           // >= 2 distinct TPO letters at session bottom bin
  singlePrints: TpoSinglePrint[]; // Interior bins with exactly 1 TPO letter (excluding top/bottom extremes)
  lettersByBin: Array<{
    priceMid: number;
    lowPrice: number;
    highPrice: number;
    letters: string;
    count: number;
    isSinglePrint: boolean;
  }>;
  mergedCount: number;        // 1 in split mode; >= 2 when merged
}

export interface CvdPoint {
  timestamp: number;
  barDelta: number;           // 2 * takerBuyVolume - volume
  cvdOpen: number;
  cvdHigh: number;
  cvdLow: number;
  cvdClose: number;
  sessionReset: boolean;      // True on first bar of a new UTC day / reset boundary
  divergence: "bullish" | "bearish" | null;
}

export interface CvdSeries {
  resetMode: "utc_day" | "visible_range" | "none";
  isRealTakerData: boolean;
  points: CvdPoint[];
}

export interface VolumeBubbleCluster {
  barTimestamp: number;
  priceLevel: number;
  totalVol: number;
  buyVol: number;
  sellVol: number;
  delta: number;
  notionalUsd: number;
  side: "buy" | "sell";       // Aggressive dominance
  intensity: number;          // Normalized [0..1] vs visible max for radius & alpha
}
```

---

## 3. Per-Item Technical Design (`G-01` – `G-06`)

---

### 3.1 `G-03` — Cumulative Volume Delta (`MX_CVD`) Sub-Pane *(Crypto-Only Exact Taker Delta)*

#### Data Path (Zero Extra HTTP Requests)
- Uses Binance historical kline `takerBuyVolume` (`k[9]`) and live WS `k.V` already delivered by `fetchUnifiedKlines` and `klineWsUrl`.
- Exact per-bar taker delta:
  - `buyVol = bar.takerBuyVolume`
  - `sellVol = Math.max(0, bar.volume - buyVol)`
  - `barDelta = buyVol - sellVol = 2 * buyVol - bar.volume`
- **Crypto-Only Gate:** Check `isCryptoOrderflowSymbol(symbol)` (`desc.sourceKind === "binance_spot"`). On non-crypto symbols (or bars where `takerBuyVolume === undefined`), `MX_CVD` renders an empty series + a centered canvas/DOM notice badge: `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية` — **never** falls back to OHLC close-direction guesses.

#### Calculation (`computeCvdSeries` in `apps/web/lib/quant-indicators.ts`)
- **Reset Modes (`resetMode` param):**
  1. `"utc_day"` *(default)*: resets running CVD to `0` whenever `new Date(bar.timestamp).toISOString().slice(0, 10)` changes. Marks `sessionReset: true` so `draw()` renders a subtle vertical dashed reset divider.
  2. `"visible_range"`: anchors `cvd = 0` at `visibleFromIdx` (passed via `extendData.visibleFromIdx` on pan/zoom throttle) so traders see net cumulative aggression strictly within the current viewport.
  3. `"none"`: continuous cumulative sum from bar `0`.
- **CVD Candles & Line:** Tracks `cvdOpen = prevCvd`, `cvdClose = prevCvd + barDelta`, `cvdHigh = Math.max(cvdOpen, cvdClose)`, `cvdLow = Math.min(cvdOpen, cvdClose)`.
- **Price-vs-CVD Divergence Markers (`showDivergence: boolean`, default `true`, `pivotLookback: number`, default `5`):**
  - Detects confirmed swing highs/lows (`left = right = pivotLookback`) on both `bar.high`/`bar.low` and `cvdClose`.
  - **Bearish Divergence (`"bearish"`):** Price makes Higher High (`H2 > H1`) while CVD makes Lower High (`CVD2 < CVD1`) within `3..40` bars.
  - **Bullish Divergence (`"bullish"`):** Price makes Lower Low (`L2 < L1`) while CVD makes Higher Low (`CVD2 > CVD1`) within `3..40` bars.

#### Rendering (`MX_CVD` in `apps/web/lib/chart-indicators.ts`)
- Registered as a separate sub-pane indicator (`overlay: false`, `defId: "cvd"`, `kcName: "MX_CVD"`).
- Draws zero-line (`rgba(148, 163, 184, 0.25)` dashed), CVD line (or histogram/candle mode selectable via `style: "line" | "candles"`), UTC session-reset vertical hairline, and compact triangular divergence markers (`▲` emerald `#10b981` for bullish, `▼` rose `#f43f5e` for bearish) with zero `ctx.shadowBlur`.
- Bilingual tooltip legends (`CVD`, `Bar Δ`, `Reset`) using `tabular-nums`.

---

### 3.2 `G-05` — Bar Stats Grid Row Under Chart *(Crypto-Only)*

#### Data Path (Zero Extra HTTP Requests)
- Reads directly from `chart.getDataList()` (`volume`, `takerBuyVolume`, `tradesCount`) already populated by `toChartData` and live WS `callback(...)`.
- Per-bar derived metrics:
  - `Volume`: `bar.volume`
  - `Buy Vol`: `bar.takerBuyVolume`
  - `Sell Vol`: `Math.max(0, bar.volume - bar.takerBuyVolume)`
  - `Delta`: `2 * bar.takerBuyVolume - bar.volume`
  - `Trades`: `bar.tradesCount`

#### Strict X-Coordinate Alignment (`apps/web/components/chart/BarStatsStrip.tsx`)
- Mounted directly inside `KLineChartAdapter.tsx` below the chart canvas container when `barStatsVisible === true` (toggled via a compact `glass-chip` button in the chart footer/toolbar, persisted to `localStorage` inside `useEffect`).
- Subscribes to KLineCharts `onVisibleRangeChange`, `onZoom`, `onScroll`, and `ResizeObserver`, scheduling alignment reads on `requestAnimationFrame` (zero per-tick React thrashing).
- For each visible bar `i ∈ [range.from, range.to]`:
  - Computes exact pixel center `x = chart.convertToPixel([{ dataIndex: i }], { paneId: "candle_pane" })[0].x`.
  - Computes `barWidth = Math.abs(x(i+1) - x(i))`.
- **Adaptive Density (60fps + Legibility):**
  - Renders via a single lightweight `<canvas>` for the grid cells (120px tall, 5 rows × visible bars) + a fixed sticky HTML label column on the `inline-start` edge (`Volume` / `الحجم`, `Delta` / `الدلتا`, `Buy` / `شراء`, `Sell` / `بيع`, `Trades` / `الصفقات`). Using a Canvas 2D strip for cells avoids mounting 200+ DOM nodes on every pan/zoom frame!
  - When `barWidth >= 34px`: renders full compact formatted values (`1.2k`, `+420`, `385`) in `tabular-nums` monospace, color-coded by Delta sign (`#10b981` / `#f43f5e`) with soft row-normalized heat fills (no `shadowBlur`, no `backdrop-filter`).
  - When `14px <= barWidth < 34px`: renders color-coded heat bars per cell without cramped text; hovering any bar shows exact values in the sticky left header readout.
  - When `barWidth < 14px`: renders Delta heat strip + hover readout.
- **Non-Crypto Handling:** When `!isCryptoOrderflowSymbol(symbol)`, renders a compact 36px `glass-surface` bar with the bilingual badge `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية` and hides empty metric rows.
- **RTL/LTR & Dark/Light:** Uses `ms-*` / `me-*` / `border-e` logical Tailwind classes, `glass-panel` container, and reads resolved Light/Dark theme text/grid colors from `resolveCanvasPalette`.

---

### 3.3 `G-02` — TPO / Market Profile Upgrades *(All Markets)*

#### Upgrading Existing Code (`computeTpoSeries` & `MX_TPO`)
- Extends existing `TpoSessionRow` / `computeTpoSeries` in `apps/web/lib/quant-indicators.ts` and existing `MX_TPO` renderer in `apps/web/lib/chart-indicators.ts` (`defId: "tpo-profile"` — zero duplicate indicator IDs).
- Works on **All Markets** (Crypto, Forex, Stocks, Metals, Indices) using existing intraday OHLCV bars.

#### New TPO Analytics in `computeTpoSeries`
1. **Initial Balance (`IB`, first 1h):**
   - Collects all bars in the session whose 30-minute TPO slot index is `0` or `1` (first 60 minutes of the session, letters `A` and `B`).
   - `ibHigh = max(bar.high)`, `ibLow = min(bar.low)` over those bars (falls back to first bar's high/low on `>= 1h` timeframes).
2. **Single Prints (`singlePrints: TpoSinglePrint[]`):**
   - Scans interior price bins `b ∈ [1, bins - 2]` (strictly between the lowest and highest traded bins of the session).
   - Any bin with `counts[b] === 1` is flagged `isSinglePrint: true`; contiguous single-print bins are merged into `TpoSinglePrint` price bands `{ lowPrice, highPrice, letter }`.
3. **Poor Highs & Poor Lows (`poorHigh`, `poorLow`):**
   - Let `topBin` be the highest bin with `counts[b] > 0` and `botBin` be the lowest bin with `counts[b] > 0`.
   - `poorHigh = counts[topBin] >= 2` (two or more 30-min periods touched the session high without excess/rejection tail).
   - `poorLow = counts[botBin] >= 2` (two or more 30-min periods touched the session low without excess tail).
4. **Split vs. Merged Session Toggle (`sessionMode: "split" | "merged"`):**
   - `"split"` *(default)*: computes one independent `TpoProfile` per UTC day session (existing behavior, upgraded with IB/SP/Poor H/L).
   - `"merged"`: merges consecutive sessions whose Value Areas (`[val, vah]`) overlap by `>= 25%` (or merges the last `mergeDays` sessions, default `2`), recomputing composite POC, 70% VAH/VAL, single prints, poor extremes, and composite IB from the first session in the merged block.

#### Canvas 2D Rendering Upgrades (`MX_TPO` in `chart-indicators.ts`)
- **Initial Balance (`showIB`):** Vertical 2px cyan/indigo bracket bar (`#38bdf8`) along the session's `inline-start` edge from `ibHigh` to `ibLow` with tiny `IB` tag.
- **Single Prints (`showSinglePrints`):** Translucent amber highlight band (`rgba(245, 158, 11, 0.16)`) spanning the single-print price range across the session width, plus `SP` tag when `barStep >= 5px`.
- **Poor High / Poor Low (`showPoorExtremes`):** Dashed horizontal marker at session high (`PH`) or session low (`PL`) in `#f43f5e` (poor high) / `#10b981` (poor low) with crisp pill label.
- **Zero `ctx.shadowBlur`**, theme-aware contrast for Light & Dark modes.

---

### 3.4 `G-06` — Live L2 DOM / Order Book Upgrades (`OrderBookTape.tsx`) *(Crypto-Only)*

#### Zero Duplicate WebSocket Connections
- `OrderBookTape.tsx` already opens a single combined stream:
  `wss://data-stream.binance.vision/stream?streams=${lower}@depth20@100ms/${lower}@aggTrade`
  and flushes every `150ms` via `setInterval` (change flush cadence to `100ms` or `150ms` batched).
- All `G-06` upgrades consume the **exact same `pendingDepth` payload** inside `OrderBookTape.tsx`'s existing `onmessage` handler — **zero new WebSocket connections**.

#### Three New Capabilities
1. **Depth Imbalance Gauge (`computeDomImbalance` in `apps/web/lib/dom-analytics.ts`):**
   - Computes `totalBidQty`, `totalAskQty`, `bidPct = (totalBidQty / (totalBidQty + totalAskQty)) * 100`, `askPct = 100 - bidPct`, and `imbalanceRatio ∈ [-1, 1]`.
   - Renders a sleek horizontal split bar (`bg-up` vs `bg-down`) at the top of the Book view with bilingual labels (`Bid 62% · Ask 38%` / `شراء 62% · بيع 38%`), `tabular-nums`, and logical RTL/LTR flex direction.
2. **Whale-Wall Threshold Highlights (`detectWhaleWalls` in `apps/web/lib/dom-analytics.ts`):**
   - Configurable multiplier chip (`2.5×`, `4×` default, `6×` median level size, persisted in `localStorage` inside `useEffect`).
   - Any bid or ask level with `qty >= medianQty * whaleMultiplier` (and `notionalUsd >= 10_000`) receives `isWhaleWall: true`.
   - Highlighted in the DOM ladder with an amber/emerald/rose left-accent border (`border-s-2 border-amber-400`), subtle `bg-amber-500/12` row tint, and a compact `W` / `حوت` pill showing notional USD (`$420k`).
3. **Rolling L2 Liquidity Heatmap Buffer (`DomHeatmapRingBuffer` + `DomHeatmapCanvas.tsx`):**
   - Fixed-capacity ring buffer (`MAX_DOM_SNAPSHOTS = 150`, ~15–22 seconds of `100ms`–`150ms` live L2 history).
   - Stored in a `useRef<DomHeatmapRingBuffer>` inside `OrderBookTape.tsx` (never triggers React re-renders per frame); `DomHeatmapCanvas` redraws via `requestAnimationFrame` only when `buffer.version` increments.
   - Maps snapshot columns `0..149` horizontally (oldest → newest) and visible depth price range `[minBid, maxAsk]` vertically, coloring liquidity intensity with green (bids) / red (asks) / gold (whale walls) alpha steps — **zero `ctx.shadowBlur`, zero `backdrop-filter`**.
   - Collapsible toggle chip (`Heatmap` / `خريطة العمق`) in the `OrderBookTape` header using `glass-chip` / `glass-chip-active`.
- **Non-Crypto Handling:** Reuses and upgrades `OrderBookTape.tsx`'s existing `status === "unsupported"` view to display the canonical bilingual badge `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية`.

---

### 3.5 Shared `OrderflowStreamManager` (`apps/web/lib/orderflow-stream-manager.ts`) — Slice C2 Core

#### Singleton Ref-Counted Architecture
- Prevents duplicate WebSocket connections when both **`G-01` (Footprints)** and **`G-04` (Volume Bubbles)** (or multiple split chart panes on the same symbol) are active simultaneously.
- **Endpoints (100% Free Binance Public Data):**
  - Primary WS: `wss://data-stream.binance.vision/ws/${lower}@aggTrade`
  - Automatic Fallback WS (on initial connect error): `wss://stream.binance.com:9443/ws/${lower}@aggTrade`
  - Optional Opt-In Single-Shot Backfill (default `off` or 1 request max per symbol/session when enabled): `GET https://data-api.binance.vision/api/v3/aggTrades?symbol=${upper}&limit=1000` (with `https://api.binance.com/api/v3/aggTrades?symbol=${upper}&limit=1000` fallback). Strictly guarded by a `backfilledSymbols` cache so it fires **at most 1 HTTP request** per symbol.
- **Ref-Counting & Teardown:**
  - `subscribe(symbol, intervalMs, options, listener): () => void` increments `channel.refCount`.
  - When `unsubscribe()` decrements `channel.refCount` to `0`, immediately cancels pending reconnect/flush timers, closes the WebSocket, and frees the symbol's ring buffers after a short `2000ms` grace window (avoids churn on timeframe toggle).
- **Zero Per-Tick React `setState`:**
  - Incoming `aggTrade` frames are parsed and merged directly into mutable in-memory `FootprintBar` / `VolumeBubbleCluster` structures inside the manager.
  - A dirty flag schedules **one** batched flush every `100ms` (aligned with `requestAnimationFrame` when in browser) notifying subscribers with a lightweight version number / snapshot reference.
- **Strict Memory Caps:**
  - `MAX_FOOTPRINT_BARS = 200` (oldest `barTimestamp` evicted in O(1) when map size exceeds `200`).
  - `MAX_BUBBLE_BARS = 200` (`MAX_BUCKETS_PER_BAR = 24`).
  - `MAX_RAW_TICKS_PER_FLUSH = 2000` (safety guard during extreme liquidation cascades).

---

### 3.6 `G-01` — Real-Tick `aggTrade` Footprint Charts *(Crypto-Only)*

#### Upgrading Existing `MX_FOOTPRINT` (Zero Duplication, Zero Synthetic Ticks)
- Replaces the lower-TF OHLC / close-tilt heuristic in `KLineChartAdapter.tsx` (lines 1750–1815) for `MX_FOOTPRINT` with live real-tick `Map<number, FootprintBar>` fed from `OrderflowStreamManager`.
- **Important:** Keeps `computeFootprintSeries` in `quant-indicators.ts` exported so any existing unit tests stay green, while `MX_FOOTPRINT` on live charts consumes **only** `FootprintBar` entries with `isRealTickData: true`.
- **Historical Bars Without Ticks:** Any bar whose `timestamp` is not in the real-tick `FootprintBar` map is **never fabricated** — `MX_FOOTPRINT` skips drawing fake cells on those bars and displays a compact unobtrusive status pill in the chart legend: `Live Ticks: N bars` / `صفقات حية: N شمعة` (plus optional `"Backfill 1000 ticks"` / `"تحميل آخر 1000 صفقة"` 1-shot button). On non-crypto symbols, displays `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية`.

#### Real-Tick Aggregation (`apps/web/lib/orderflow-footprint.ts`)
- **Price Quantization (`computeTickStep`):** Derives clean bucket height from price magnitude × user `tickGroupMultiplier` (`1×`, `2×`, `5×`, `10×`, e.g., `$10` for BTCUSDT ~$90k, `$1` for ETHUSDT, auto-scaled for sub-$1 coins) so each bar stays within `6–24` readable levels.
- **Bid vs. Ask Assignment (100% Exact Binance Semantics):**
  - `tick.isBuyerMaker === true` → Seller aggressed into Bid → `bucket.bidVol += tick.qty`
  - `tick.isBuyerMaker === false` → Buyer aggressed into Ask → `bucket.askVol += tick.qty`
- **Diagonal Stacked Imbalances (`>= 3:1` across `>= 3` consecutive levels):**
  - For each bucket index `k` (sorted ascending by price):
    - **Buy Imbalance:** `buckets[k].askVol >= buckets[k - 1].bidVol * ratio` (default `ratio = 3.0`) and `buckets[k].askVol > 0`.
    - **Sell Imbalance:** `buckets[k].bidVol >= buckets[k + 1].askVol * ratio` and `buckets[k].bidVol > 0`.
  - Scans contiguous runs of same-side diagonal imbalances; any run with length `>= stackCount` (default `3`) marks every bucket in that run `isStackedImbalance = true` and emits a `stackedBuyRuns` / `stackedSellRuns` zone.
- **Unfinished Auctions:**
  - `unfinishedHigh = topBucket.bidVol > 0` (non-zero bid at bar high → buyers did not exhaust sellers at the top tick).
  - `unfinishedLow = bottomBucket.askVol > 0` (non-zero ask at bar low → sellers did not exhaust buyers at the bottom tick).
- **Per-Bar POC:** Bucket with maximum `totalVol` (`isPoc = true`).

#### Display Modes & Adaptive Zoom LOD (`MX_FOOTPRINT` `draw()`)
- **3 Selectable Display Modes (`displayMode` param):**
  1. `"bid_ask"` *(default)*: Left = `bidVol` (rose), Right = `askVol` (emerald), separated by `×` or hairline divider.
  2. `"delta"`: Signed bucket delta (`+14.2` / `-8.5`) with intensity-scaled green/red cell fill.
  3. `"total"`: Total bucket volume (`22.7`) with monochrome/accent heat gradient.
- **Hard 60fps Adaptive Zoom LOD:**
  - Compute `barWidth = Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from))`.
  - **`barWidth >= 36px`:** Full Footprint Cell Mode — renders background heat rect, POC gold outline (`#f59e0b`), stacked imbalance highlight band (`rgba(16,185,129,0.28)` / `rgba(244,63,94,0.28)`), unfinished auction horizontal tick (`#38bdf8` at high/low), and crisp monospace cell text (only when `cellH >= 10px`).
  - **`barWidth < 36px`:** Compact LOD Mode — skips all `ctx.fillText` calls and renders only compact delta heat bars + POC marker line + stacked imbalance accent ticks so panning/zooming stays locked at 60fps.
- **Zero `ctx.shadowBlur`**, **zero `backdrop-filter`** over canvas.

---

### 3.7 `G-04` — On-Chart Volume Bubbles *(Crypto-Only)*

#### Shared Real-Tick Source (Zero Extra WS)
- Subscribes to the exact same `OrderflowStreamManager` channel as `G-01`.
- Clusters incoming real `AggTradeTick` prints by `(barTimestamp, quantizedPriceLevel)` into `VolumeBubbleCluster` objects (capped at `200` bars).

#### Sizing, Color & Thresholds (`MX_VOL_BUBBLES` in `chart-indicators.ts`)
- Registered as price-pane overlay indicator (`defId: "volume-bubbles"`, `kcName: "MX_VOL_BUBBLES"`, `overlay: true`).
- **Configurable Params (`INDICATOR_DEFS`):**
  - `minSizeUsd` (number, default `25000`, min `1000`, max `5000000`, step `5000`): filters out noise; only clusters with `notionalUsd >= minSizeUsd` are drawn.
  - `maxRadius` (number, default `22`, min `8`, max `40`, step `2`): upper pixel radius cap.
  - `opacity` (number, default `0.45`, min `0.15`, max `0.85`, step `0.05`).
- **Radius Mapping:** Square-root area scaling `r = clamp(4, maxRadius, 4 + Math.sqrt(cluster.intensity) * (maxRadius - 4))` so bubble area is proportional to volume.
- **Aggression Color Coding:**
  - Buy-dominant (`cluster.delta >= 0`): fill `rgba(16, 185, 129, opacity)`, 1px stroke `#34d399`.
  - Sell-dominant (`cluster.delta < 0`): fill `rgba(244, 63, 94, opacity)`, 1px stroke `#fb7185`.
  - **Zero `ctx.shadowBlur`** (strictly solid/alpha fill + 1px stroke).
  - Compact notional label (`$120k`) rendered inside the bubble only when `r >= 13px`.
- **Non-Crypto Handling:** Renders zero bubbles and displays the canonical bilingual badge `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية`.

---

## 4. Atomic Implementation Checklist (Split into Slice C1 & Slice C2)

### Slice C1 — Historical Telemetry, CVD, Bar Stats, TPO Upgrades & Live L2 DOM (`G-03`, `G-05`, `G-02`, `G-06`)

- [x] **C1.1** Create `apps/web/lib/orderflow-types.ts` with canonical `OHLCV`, `AggTradeTick`, `FootprintBucket`, `FootprintBar`, `DomLevel`, `DomSnapshot`, `TpoProfile`, `CvdPoint`, `CvdSeries`, and `VolumeBubbleCluster` TypeScript interfaces.
- [x] **C1.2** Update `apps/web/lib/market-data.ts` and `apps/web/components/chart/chart-adapter-utils.ts` (`toChartData` + `isCryptoOrderflowSymbol`) so real Binance Spot klines propagate `takerBuyVolume` (`k[9]`) and `tradesCount` (`k[8]`) onto chart bars with zero extra HTTP requests, while non-crypto/proxy bars leave them `undefined`.
- [x] **C1.3** Update `apps/web/components/chart/KLineChartAdapter.tsx` live WS `callback(...)` to forward `takerBuyVolume` and `tradesCount` on every live kline tick.
- [x] **C1.4** Implement `computeCvdSeries` in `apps/web/lib/quant-indicators.ts` supporting `resetMode` (`"utc_day" | "visible_range" | "none"`), CVD OHLC tracking, and price-vs-CVD bullish/bearish divergence detection.
- [x] **C1.5** Register `MX_CVD` in `apps/web/lib/chart-indicators.ts` and add `cvd` to `INDICATOR_DEFS` in `apps/web/lib/indicators.ts` with zero `ctx.shadowBlur`, UTC reset dividers, divergence markers, and bilingual `Crypto-Only · Live Binance Ticks` gating on non-crypto symbols.
- [x] **C1.6** Upgrade `computeTpoSeries` in `apps/web/lib/quant-indicators.ts` to compute Initial Balance (`IB`), Single Prints (`singlePrints`), Poor Highs / Poor Lows (`poorHigh`, `poorLow`), and `sessionMode: "split" | "merged"`.
- [x] **C1.7** Upgrade `MX_TPO` in `apps/web/lib/chart-indicators.ts` and `tpo-profile` params in `apps/web/lib/indicators.ts` to render IB brackets, Single Print bands, Poor High/Low markers, and Split/Merged session toggle across all markets in Dark & Light modes.
- [x] **C1.8** Add `barStatsVisible` / `setBarStatsVisible` to `apps/web/lib/stores/ui-store.ts` (hydrated from `localStorage` inside `useEffect` only).
- [x] **C1.9** Create `apps/web/components/chart/BarStatsStrip.tsx` (Canvas 2D aligned cells + sticky RTL/LTR label column, `Volume` / `Delta` / `Buy Vol` / `Sell Vol` / `Trades Count`, `rAF`-synced X-coordinates, adaptive density `< 34px`, non-crypto bilingual badge) and mount it inside `KLineChartAdapter.tsx`.
- [x] **C1.10** Create `apps/web/lib/dom-analytics.ts` (`computeDomImbalance`, `detectWhaleWalls`, `DomHeatmapRingBuffer` capped at `150` snapshots) and `apps/web/components/chart/DomHeatmapCanvas.tsx` (zero `shadowBlur`, zero `backdrop-filter`).
- [x] **C1.11** Upgrade `apps/web/components/chart/OrderBookTape.tsx` to reuse its existing `depth20@100ms` WS frame for the live Bid/Ask Imbalance Gauge, configurable Whale-Wall highlights, collapsible L2 Heatmap strip, and canonical bilingual non-crypto badge.
- [x] **C1.12** Write and pass Slice C1 unit & component tests: `apps/web/tests/phase-c-cvd-tpo-stats.test.tsx` and `apps/web/tests/phase-c-dom-upgrades.test.tsx`.

### Slice C2 — Shared `OrderflowStreamManager`, Real-Tick Footprints & Volume Bubbles (`G-01`, `G-04`)

- [x] **C2.1** Create `apps/web/lib/orderflow-stream-manager.ts` implementing the ref-counted singleton `aggTrade` WebSocket manager (`data-stream.binance.vision` + `stream.binance.com:9443` fallback), optional 1-shot `/api/v3/aggTrades?limit=1000` backfill, strict ring-buffer caps (`200` bars), `100ms`/`rAF` batched flushes, and automatic teardown at `refCount === 0`.
- [x] **C2.2** Create `apps/web/lib/orderflow-footprint.ts` implementing real-tick `FootprintBar` bucketing, dynamic tick-step quantization, per-bar POC, diagonal `>= 3:1` stacked imbalance run detection (`>= 3` consecutive levels), unfinished auction detection (non-zero bid at high / non-zero ask at low), and `VolumeBubbleCluster` aggregation with `minSizeUsd` filtering.
- [x] **C2.3** Upgrade `MX_FOOTPRINT` in `apps/web/lib/chart-indicators.ts` and `footprint` params in `apps/web/lib/indicators.ts` to consume real-tick `Map<number, FootprintBar>`, support `displayMode` (`"bid_ask" | "delta" | "total"`), enforce adaptive zoom LOD (`barWidth >= 36px` full text vs. `< 36px` compact POC + imbalance bars), and never synthesize ticks for historical/non-crypto bars.
- [x] **C2.4** Register `MX_VOL_BUBBLES` in `apps/web/lib/chart-indicators.ts` and add `volume-bubbles` to `INDICATOR_DEFS` in `apps/web/lib/indicators.ts` with sqrt-area bubble sizing, buy/sell aggression colors, configurable `minSizeUsd` threshold, and zero `ctx.shadowBlur`.
- [x] **C2.5** Wire `OrderflowStreamManager` inside `apps/web/components/chart/KLineChartAdapter.tsx` (`useEffect` only) when `footprint` or `volume-bubbles` is active on a crypto symbol, flushing batched updates into indicator `extendData` without per-tick React `setState`, and showing the bilingual `Crypto-Only · Live Binance Ticks` badge on non-crypto symbols.
- [x] **C2.6** Write and pass Slice C2 unit tests: `apps/web/tests/phase-c-stream-footprint-bubbles.test.ts`.
- [x] **C2.7** Run full verification suite (`npm run typecheck`, `npx vitest run`, `npm run build`) and confirm all **369+** existing tests + new Phase C tests pass with zero hydration warnings or regressions.

---

## 5. Required Unit Tests & Final Verification

### 5.1 Test Files & Mandatory Test Cases

1. **`apps/web/tests/phase-c-cvd-tpo-stats.test.tsx`** *(Slice C1 — `G-03`, `G-02`, `G-05`)*
   - `toChartData`: preserves `takerBuyVolume` and `tradesCount` on Binance crypto bars; leaves them `undefined` on non-crypto bars (never fabricates `0` as real delta).
   - `computeCvdSeries`:
     - Exact delta math (`2 * takerBuyVolume - volume`) and cumulative continuity.
     - `resetMode: "utc_day"` resets CVD to `0` at UTC midnight boundary and flags `sessionReset: true`.
     - `resetMode: "visible_range"` anchors `0` at `visibleFromIdx`.
     - Detects bullish divergence (price lower low + CVD higher low) and bearish divergence (price higher high + CVD lower high).
     - Marks `isRealTakerData: false` and emits no fabricated delta when `takerBuyVolume` is absent.
   - `computeTpoSeries`:
     - Computes Initial Balance (`ibHigh`, `ibLow`) from first 60 minutes (slots `A` + `B`).
     - Detects interior Single Prints (`count === 1`) and excludes top/bottom extremes.
     - Detects Poor High (`counts[topBin] >= 2`) and Poor Low (`counts[botBin] >= 2`).
     - `sessionMode: "merged"` merges overlapping Value Area sessions (`mergedCount >= 2`) vs. `"split"` (`mergedCount === 1`).
   - `<BarStatsStrip />`:
     - Renders all 5 bilingual metric labels (`Volume`, `Delta`, `Buy`, `Sell`, `Trades`) in EN (LTR) and AR (RTL).
     - Renders `Crypto-Only · Live Binance Ticks` / `كريبتو فقط · صفقات بينانس الحية` on non-crypto symbols (e.g., `AAPL`, `EURUSD=X`).

2. **`apps/web/tests/phase-c-dom-upgrades.test.tsx`** *(Slice C1 — `G-06`)*
   - `computeDomImbalance`: exact `bidPct`, `askPct`, and `imbalanceRatio ∈ [-1, 1]` including empty/zero-volume edge case.
   - `detectWhaleWalls`: flags levels exceeding `medianQty * multiplier` and `$10k` notional floor; respects threshold updates.
   - `DomHeatmapRingBuffer`: enforces strict `150`-snapshot cap, evicting oldest frames in FIFO order without unbounded growth.
   - `<OrderBookTape />`: opens at most **1** WebSocket (`depth20@100ms` + `aggTrade`), updates imbalance gauge & whale highlight from mocked WS frames, and renders bilingual `Crypto-Only · Live Binance Ticks` badge on non-crypto symbols.

3. **`apps/web/tests/phase-c-stream-footprint-bubbles.test.ts`** *(Slice C2 — `G-01`, `G-04`)*
   - `OrderflowStreamManager`:
     - Concurrent subscriptions from Footprint + Volume Bubbles on `BTCUSDT` open **1** WebSocket (`refCount === 2`).
     - Unsubscribing one keeps WS alive (`refCount === 1`); unsubscribing the second closes WS cleanly (`refCount === 0`).
     - Batches 50 rapid incoming `aggTrade` ticks into a single `100ms` flush callback (never fires 50 notifications).
     - Enforces single-shot cap (`<= 1` fetch) on optional `/api/v3/aggTrades?limit=1000` backfill.
   - `orderflow-footprint.ts`:
     - Exact bid/ask assignment (`isBuyerMaker: true` → `bidVol`, `false` → `askVol`) and `isRealTickData: true`.
     - Strict `200`-bar ring-buffer cap evicting oldest `barTimestamp`.
     - Detects diagonal `>= 3:1` stacked buy and sell imbalances across `>= 3` consecutive price buckets.
     - Detects `unfinishedHigh` (non-zero `bidVol` at top bucket) and `unfinishedLow` (non-zero `askVol` at bottom bucket).
     - Identifies exact per-bar POC (`max totalVol`).
     - Verifies LOD threshold helper (`shouldRenderFootprintText(36) === true`, `shouldRenderFootprintText(35) === false`).
   - Volume Bubbles clustering:
     - Aggregates ticks by `(barTimestamp, priceLevel)`, computes buy/sell dominance, filters out clusters below `minSizeUsd`, and caps bar buckets at `200`.

### 5.2 Final Verification Commands

Run inside `apps/web` after each slice (C1 and C2):

```powershell
npm run typecheck
npx vitest run
npm run build
```

Verify zero `backdrop-filter` over KLineChart canvas, zero `ctx.shadowBlur` in new/edited Canvas 2D loops, zero SSR hydration mismatches, and all **369+** existing tests + new Phase C tests passing.
