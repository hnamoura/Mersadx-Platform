# Phase A Architectural Build Spec — High-Impact Quick Wins

**Spec Date:** 2026-12-23  
**Source Audit:** [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md)  
**Scope:** 7 Actionable Items (`G-10`, `G-11`, `G-14`, `G-16`, `G-17`, `G-21`, `G-23`)  
**Cost & Data Policy:** Strictly **$0 recurring cost** · **Zero mock/synthetic data** · **Zero duplicate polling loops**

---

## Mandatory Guardrails

- **60fps Canvas:** ZERO CSS `backdrop-filter` over the live KLineChart canvas, ZERO `ctx.shadowBlur` loops on historical bars.
- **Obsidian Liquid Glass:** Strictly use canonical tokens (`glass-app-bg`, `glass-bar`, `glass-panel`, `glass-floating`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`) — zero hardcoded `bg-[#...]`, zero low-opacity dropdowns, zero bright default browser scrollbars.
- **100% AR (RTL) & EN (LTR) + Dark/Light parity** + `tabular-nums` on all prices, scores, and clock/calculator outputs.
- **Test safety:** Preserve all existing `data-testid`, `aria-label`, and all 284 existing Vitest tests.

---

## 1. Verified File Map

### 1.1 Existing Files to Edit (Verified in Repo)

| File | Gap ID(s) | Purpose of Edit |
| :--- | :--- | :--- |
| `apps/web/lib/stores/ui-store.ts` | `G-14` | Add `replayBlindMode: boolean`, `setReplayBlindMode: (blind: boolean) => void` to `UIStoreState` and `INITIAL_UI_STATE`. |
| `apps/web/lib/store-types.ts` | `G-11`, `G-14`, `G-17` | Export `ReplaySpeed` union (`0.1 \| 0.25 \| 0.5 \| 1 \| 2 \| 5 \| 10 \| 25 \| 50 \| 100`), add `replayBlindMode` / `setReplayBlindMode` to `ChartState`, add `"radar"` to `RightRailTabId`. |
| `apps/web/lib/store.tsx` | `G-11`, `G-14` | Update `replaySpeed` state & localStorage hydration validation to accept `ReplaySpeed`; mirror `replayBlindMode` & `setReplayBlindMode` from `useUIStore`; reset `replayBlindMode` to `false` when exiting `replayMode`. |
| `apps/web/components/chart/ChartReplayBar.tsx` | `G-11`, `G-14` | Update `replaySpeed` prop to `ReplaySpeed` and render `0.1x`, `0.25x`, `0.5x` chips; add Blind Mode toggle + "Reveal" button; mask date input when `replayBlindMode` is active. |
| `apps/web/components/chart/KLineChartAdapter.tsx` | `G-14` | Mask symbol in `ohlc-status-line`, watermark, `offsetCrosshair` timestamp, `syncedCrosshairX` label, and KLineCharts v10 X-axis/crosshair/tooltip dates via `chart.setFormatter({ formatDate })` while `replayMode && replayBlindMode`. |
| `apps/web/app/chart/page.tsx` | `G-10`, `G-11`, `G-14` | Mount `<RadialToolWheel />` over chart canvas; update replay timer interval math for sub-1x speeds (`0.1x`→6000ms, `0.25x`→2400ms, `0.5x`→1200ms); mask browser URL (`?symbol=` stripped/masked via `window.history.replaceState`) and `document.title` while `replayMode && replayBlindMode`, restoring on Reveal/exit; pass blind props to `ChartReplayBar`. |
| `apps/web/components/chart/ShortcutsModal.tsx` | `G-10` | Document `Alt (Hold)` → Radial Tool Wheel in `SHORTCUT_ITEMS`. |
| `apps/web/components/layout/TopBar.tsx` | `G-11`, `G-14`, `G-16`, `G-21` | Mask symbol badge & quote pill when `replayMode && replayBlindMode`; include sub-1x presets in Replay menu; add `/tools` quick link in `moreTopOpen` menu; render compact one-tap PWA install button when eligible. |
| `apps/web/components/layout/Footer.tsx` | `G-14` | Mask `sourceLabel · symbol` and live bar countdown when `replayMode && replayBlindMode` (show `BLIND REPLAY · ••••`). |
| `apps/web/components/layout/MarketingNav.tsx` | `G-16` | Add `{ href: "/tools", ar: "الأدوات والحاسبات", en: "Tools & Clock", icon: Calculator }` into `ECOSYSTEM_NAV` (`المزيد` 2-column menu & mobile grid). |
| `apps/web/components/layout/MobileNav.tsx` | `G-16`, `G-21` | Add `/tools` tile to mobile "More & Workspace" grid; render compact dismissible PWA install CTA (or iOS Safari Share-sheet hint) inside the mobile sheet when eligible. |
| `apps/web/app/sitemap.ts` | `G-16` | Add `"/tools"` to `STATIC_ROUTES`. |
| `apps/web/components/layout/RightRail.tsx` | `G-17` | Register `"radar"` tab in `RAIL_BUTTONS` (using `Radar` icon from `lucide-react`) and mount `<RadarRailTab />` passing shared `allTickers` and `activeSymbol` / `setSymbol`. |
| `apps/web/app/layout.tsx` | `G-21` | Mount `<PwaInstallProvider>` inside `<LocaleProvider>` / `<ChartProvider>` and render `<PwaInstallBanner />` globally. |
| `apps/web/app/app/page.tsx` | `G-21` | Consume shared `usePwaInstall()` hook instead of duplicating `beforeinstallprompt` / `appinstalled` listeners. |
| `apps/web/components/chart/SymbolSearchModal.tsx` | `G-23` | Add venue/exchange filter chips (`ALL`, `BINANCE`, `BYBIT`, `OKX`, `YAHOO`, `INDEX`) and desktop right-side debounced live quote + alternative listings preview pane. |

### 1.2 New Files to Create

| File | Gap ID(s) | Responsibility |
| :--- | :--- | :--- |
| `apps/web/lib/radial-wheel.ts` | `G-10` | Pure geometry & tool-resolution helpers (`resolveRadialTools`, `computeRadialSlotCoords`, `pickRadialSliceIndex`, viewport clamp). |
| `apps/web/components/chart/RadialToolWheel.tsx` | `G-10` | Lightweight DOM/SVG radial wheel overlay triggered by `Alt`-hold over the chart canvas; zero `backdrop-filter` over canvas. |
| `apps/web/lib/tools-calculators.ts` | `G-16` | Pure client-side math for Position Size (wrapping `calcOrderSizing`), Risk-to-Reward, Pivot Points (wrapping `computePivotLevels`), Compound Growth, and UTC Global Sessions Clock (`SYD`/`TYO`/`LDN`/`NYC` + overlap detector). |
| `apps/web/components/tools/GlobalSessionsClock.tsx` | `G-16` | Live 24-hour UTC timeline + overlap badges (`Tokyo–London`, `London–NY`), local/UTC toggle, and countdowns. |
| `apps/web/app/tools/page.tsx` | `G-16` | Standalone `/tools` Calculators Hub + Global Sessions Clock page with AR/EN RTL/LTR & Dark/Light parity. |
| `apps/web/lib/market-radar.ts` | `G-17` | Pure anomaly detector reusing `computeScreenerTA` (`screener-ta.ts`) + cached tickers + Binance futures funding rates (`premiumIndex`) to produce typed `RadarSignal[]`. |
| `apps/web/components/layout/RadarRailTab.tsx` | `G-17` | Unified Early Warning / Market Radar RightRail tab with category filter chips (`All`, `RVOL`, `Squeeze`, `Breakout`, `Funding · Crypto-Only`) and click-to-open symbol. |
| `apps/web/lib/pwa-install.tsx` | `G-21` | Global `PwaInstallProvider` + `usePwaInstall()` hook capturing `beforeinstallprompt`, `appinstalled`, iOS Safari detection, standalone detection, and dismiss persistence (`localStorage`). |
| `apps/web/components/pwa/PwaInstallBanner.tsx` | `G-21` | Compact, dismissible global install banner + iOS Safari "Add to Home Screen" modal/sheet instructions. |
| `apps/web/lib/symbol-search-helpers.ts` | `G-23` | Pure exchange normalization (`normalizeVenue`), venue chip filtering, base-asset extraction, and alternative-listings grouping across `items` + `remoteResults`. |
| `apps/web/tests/phase-a-radial-wheel.test.tsx` | `G-10` | Unit + component tests for `G-10`. |
| `apps/web/tests/phase-a-blind-replay.test.tsx` | `G-11`, `G-14` | Unit + component tests for `G-11` & `G-14`. |
| `apps/web/tests/phase-a-tools-hub.test.tsx` | `G-16` | Unit + component tests for `G-16`. |
| `apps/web/tests/phase-a-market-radar.test.tsx` | `G-17` | Unit + component tests for `G-17`. |
| `apps/web/tests/phase-a-pwa-install.test.tsx` | `G-21` | Unit + component tests for `G-21`. |
| `apps/web/tests/phase-a-symbol-search.test.tsx` | `G-23` | Unit + component tests for `G-23`. |

---

## 2. Per-Item Technical Design

---

### 2.1 `G-10` — `Alt`-Hold Radial Tool Wheel

#### Core Requirements
- Holding `Alt` for `>= 180ms` while the pointer is inside the `/chart` canvas container fans out the user's favorite drawing tools from `useDrawingStore((s) => s.favoriteDrawingTools)` around the current pointer coordinates.
- If `favoriteDrawingTools` is empty, fall back to `DEFAULT_FAVORITE_DRAWING_TOOLS.slice(0, 6)` (`["trendline", "horizontal-line", "parallel-channel", "fib-retracement", "rectangle", "long-short"]`). Cap displayed slices at `8` (min `1`, max `8`) so labels stay legible.
- Moving the pointer toward a slice highlights it; releasing `Alt` while a slice is aimed activates `useDrawingStore.getState().setSelectedTool(tool)` and closes the wheel. Releasing inside the deadzone radius (`< 24px` from center) cancels without changing the active tool.
- **Zero conflict with `Alt+<key>` shortcuts (`Alt+T/H/J/V/C/F/E/A/L/P/I/W/S/G`, `Alt+Shift+R/M`, `Ctrl+Alt+H`):**
  - On `keydown` with `e.key === "Alt"` (ignoring `e.repeat`, ignoring when `e.ctrlKey || e.metaKey`, ignoring when focus is inside `INPUT | TEXTAREA | SELECT | [contenteditable]` or any `[role="dialog"]` modal is open, and ignoring if pointer is outside the chart container): start a `180ms` hold timer.
  - On **any** other `keydown` while the timer is pending or the wheel is open (e.g., `f` for `Alt+F`, `Shift`, `Escape`, `Control`): immediately `clearTimeout(holdTimer)` and close/cancel the wheel (`setWheelState(null)`), letting existing `ChartPage` shortcut handlers run untouched.
  - On `window` `blur`, `visibilitychange`, or `contextmenu`: cancel timer and close wheel immediately so it can never get stuck open on `Alt+Tab`.

#### TypeScript Interfaces (`apps/web/lib/radial-wheel.ts`)
```ts
import type { DrawingTool } from "@/lib/stores/drawing-store";

export interface RadialWheelAnchor {
  x: number;
  y: number;
}

export interface RadialSliceSlot {
  index: number;
  tool: DrawingTool;
  angleRad: number;     // Center angle in radians (-PI/2 = top)
  x: number;            // Relative offset from center (px)
  y: number;            // Relative offset from center (px)
}

export function resolveRadialTools(
  favorites: readonly DrawingTool[],
  maxSlots = 8
): DrawingTool[];

export function clampWheelAnchor(
  anchor: RadialWheelAnchor,
  viewport: { width: number; height: number },
  outerRadius = 112,
  padding = 16
): RadialWheelAnchor;

export function computeRadialSlotCoords(
  tools: readonly DrawingTool[],
  ringRadius = 78
): RadialSliceSlot[];

export function pickRadialSliceIndex(
  dx: number,
  dy: number,
  count: number,
  deadzonePx = 24
): number | null;
```

#### Rendering & Guardrails
- **60fps Canvas Compliance:** The radial wheel renders as a `fixed pointer-events-none z-[95]` DOM/SVG overlay positioned via `transform: translate3d(x, y, 0)`. **Do NOT apply `backdrop-filter` / `glass-floating` over the live KLineChart canvas** — use opaque/high-contrast theme-aware surfaces (`bg-surface border border-border shadow-xl` with `text-text` and `bg-accent/15 border-accent text-accent` on the active slice) so GPU compositing stays locked at 60fps.
- **RTL & Dark/Light Parity:** Slice angle math is screen-coordinate-based (`atan2(dy, dx)`), independent of `dir`. Center pill displays localized `getDrawingToolMeta(tool)` (`ar` or `en` via `useLocale()`) with `dir={dir}` so Arabic labels render cleanly without clipping.
- **Mouse/Pointer Tracking:** Track last known `(clientX, clientY)` and `isOverCanvas: boolean` via a `ref` (never React state on `pointermove` when closed) attached to the chart split container (`splitContainerRef` in `apps/web/app/chart/page.tsx`) so idle mouse movement triggers **zero** React re-renders.
- **Accessibility / Test Hooks:** `data-testid="radial-tool-wheel"`, `role="menu"`, `aria-label={tx("عجلة أدوات الرسم السريعة", "Quick Drawing Tool Wheel")}`, and `data-testid={`radial-slice-${tool}`}` on each slice.

---

### 2.2 `G-14` + `G-11` — Blind Replay & Sub-1x Speeds

#### Sub-1x Replay Speeds (`G-11`)
- Define canonical union in `apps/web/lib/store-types.ts`:
  ```ts
  export const REPLAY_SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100] as const;
  export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
  ```
- Update `useState<ReplaySpeed>(1)` and localStorage hydration check (`REPLAY_SPEEDS.includes(p.replaySpeed)`) in `apps/web/lib/store.tsx`.
- Update timer calculation in `apps/web/app/chart/page.tsx` (lines 660–676):
  ```ts
  export function computeReplayTickParams(speed: ReplaySpeed): { stepBars: number; intervalMs: number } {
    const stepBars = speed >= 50 ? Math.floor(speed / 12) : speed >= 25 ? 2 : 1;
    // 1x = 600ms/bar; 0.5x = 1200ms/bar; 0.25x = 2400ms/bar; 0.1x = 6000ms/bar
    const intervalMs = Math.max(40, Math.round(600 / speed));
    return { stepBars, intervalMs };
  }
  ```
- Update `ChartReplayBar.tsx` speed selector to render all `REPLAY_SPEEDS` (grouping sub-1x `0.1x`, `0.25x`, `0.5x` seamlessly in the existing strip with `tabular-nums`, and updating `TopBar.tsx` quick replay menu to include `[0.25, 0.5, 1, 5, 10, 25]`).
- Multi-chart sync: Because `replayCutoffTs` is updated in `KLineChartAdapter.tsx` whenever `replayVisibleCount` advances on the primary pane, sub-1x speeds automatically stay 100% synced across all split panes with zero extra timers.

#### Blind / Hidden-Date Replay Mode (`G-14`)
- **State (`apps/web/lib/stores/ui-store.ts` & mirrored in `store.tsx`):**
  ```ts
  replayBlindMode: boolean;
  setReplayBlindMode: (blind: boolean) => void;
  ```
  - Defaults to `false`.
  - Automatically resets to `false` when `setReplayMode(false)` is called.
- **Masking Surface Matrix (active strictly when `const isBlind = replayMode && replayBlindMode`):**

| Surface | File | Masked Output (`isBlind === true`) | Restored on Reveal / Exit |
| :--- | :--- | :--- | :--- |
| **TopBar Symbol Button** | `TopBar.tsx` | Replace `<AssetIcon>` + `{symbol}` with `EyeOff` icon + `tx("رمز مخفي", "HIDDEN")` (`data-testid="blind-symbol-mask"`); hide `headerQuote` and delayed badge; keep `aria-label="Symbol search"` intact. | Original `<AssetIcon>`, `{symbol}`, and live quote pill. |
| **OHLC Header Pill** | `KLineChartAdapter.tsx` | Replace `{cleanDisplaySymbol}` inside `data-testid="ohlc-status-line"` with `tx("مخفي", "BLIND")` while keeping timeframe + O/H/L/C/V/% visible for price-action reading. | Original `{cleanDisplaySymbol}`. |
| **Chart Watermark** | `KLineChartAdapter.tsx` | Suppress `watermarkLogo` and replace watermark text with `tx("وضع الإعادة العمياء", "BLIND REPLAY")`. | Original watermark text/logo. |
| **X-Axis & Crosshair Dates** | `KLineChartAdapter.tsx` | Call `chart.setFormatter({ formatDate: ({ type }) => (type === "xAxis" ? "••••" : "••/•• ••:••") })` in a `React.useEffect` watching `[replayMode, replayBlindMode, chartReadyTick]`. Also mask `offsetCrosshair.metrics.timestamp` and `syncedCrosshairX.label` to `"••••"`. | Restore default KLineCharts v10 formatter via `utils.formatDate(params.dateTimeFormat, params.timestamp, params.template)`. |
| **Footer** | `Footer.tsx` | Replace `{sourceLabel} · {symbol} ({timeframe})` with `tx("وضع الإعادة العمياء", "Blind Replay")} · •••• ({timeframe})` and hide live bar close countdown. | Original `{sourceLabel} · {symbol} ({timeframe})` and countdown. |
| **ChartReplayBar** | `ChartReplayBar.tsx` | Hide/disable the `<input type="date">` value (render masked pill `••••-••-••`), show Blind toggle chip (`data-testid="replay-blind-toggle"`), and when active render a high-visibility **"Reveal" / "كشف الرمز والتاريخ"** button (`data-testid="replay-blind-reveal"`). | Normal date picker and unmasked state. |
| **Browser URL & Tab Title** | `app/chart/page.tsx` | Capture current `window.location.search` + `document.title` in a ref on entering blind mode; call `window.history.replaceState(null, "", "/chart?mode=blind")` and set `document.title = "Blind Replay | MersadX"`. | On Reveal or Replay exit, restore original URL query string and `document.title`. |

- **Edge Cases:**
  - Opening Symbol Search while in Blind Mode: allow user to switch symbols, or keep masked until they click Reveal (switching symbol still loads data while remaining masked if `replayBlindMode` stays `true`).
  - Clicking **Reveal** sets `setReplayBlindMode(false)` while keeping `replayMode === true` so the trader can inspect the exact symbol, date, and subsequent bars without losing their replay position.
  - Exiting Replay (`X` button) sets both `setReplayBlindMode(false)` and `setReplayMode(false)`.

---

### 2.3 `G-16` — Standalone `/tools` Calculators Hub + Global Sessions Clock

#### Architecture & Pure Math (`apps/web/lib/tools-calculators.ts`)
Zero backend/API calls; 100% deterministic client-side TypeScript reusing existing library functions:

1. **Position Size Calculator** (reuses `calcOrderSizing` from `apps/web/lib/paper-trading.ts`):
   - Inputs: Account Balance, Risk `%`, Entry Price, Stop Loss Price, Side (`buy` / `sell`), Optional Take Profit Price, Optional Leverage (`1x–20x`).
   - Outputs (`tabular-nums`): Position Size (units), Position Notional Value, Dollar Risk, Effective Risk %, Required Margin (`calcPaperMarginRequired`), Expected Profit, and R:R Ratio.
2. **Risk-to-Reward Calculator**:
   - Inputs: Entry, Stop Loss, Take Profit (up to 3 partial targets TP1/TP2/TP3 optional or single TP), Side (`long`/`short`), Optional Win Rate `%`.
   - Outputs (`tabular-nums`): Risk distance (`$` & `%`), Reward distance (`$` & `%`), R:R ratio (`1 : X.XX`), **Break-even Win Rate** (`100 / (1 + rr)`), and Expected Value per trade (`EV = WR * R - (1 - WR) * 1`).
3. **Pivot Points Calculator** (reuses `computePivotLevels` from `apps/web/lib/quant-indicators.ts`):
   - Inputs: Previous High, Previous Low, Previous Close, Method (`classic` [Standard], `fibonacci`, `camarilla`, `woodie`).
   - Outputs (`tabular-nums`): Table of `R5..R1`, `PP`, `S1..S5` (showing `R1..R4`/`S1..S4` for Camarilla and `R1..R3`/`S1..S3` + optional R4/R5 toggle), with one-click copy-all-levels button.
4. **Compound Growth Calculator**:
   - Inputs: Starting Capital, Return per Period `%`, Number of Periods (`1–500`), Period Unit (`trades` | `days` | `weeks` | `months`), Optional Periodic Contribution.
   - Outputs (`tabular-nums`): Final Equity, Total Net Profit, Total Return `%`, Growth Multiplier (`Nx`), plus a compact SVG growth curve and collapsible period-by-period schedule table.
5. **Live Global Sessions & Overlap Clock** (`apps/web/components/tools/GlobalSessionsClock.tsx`):
   - Pure UTC helper `computeGlobalSessionsState(now: Date)` returning:
     - Four canonical sessions:
       - **Sydney (`SYD`)**: `22:00–07:00 UTC` (wrap-around)
       - **Tokyo (`TYO`)**: `00:00–09:00 UTC`
       - **London (`LDN`)**: `08:00–17:00 UTC`
       - **New York (`NYC`)**: `13:00–22:00 UTC`
     - Weekend market-closed detection (`Sat`, `Fri >= 22:00 UTC`, `Sun < 22:00 UTC`).
     - Active **Overlaps**:
       - `Sydney–Tokyo` (`00:00–07:00 UTC`)
       - `Tokyo–London` (`08:00–09:00 UTC`)
       - `London–New York` (`13:00–17:00 UTC`, highlighted as Peak Liquidity)
     - Per-session `isOpen`, `nextTransitionMs` (countdown to close if open, or countdown to open if closed), and `progressPct` (`0–100`).
   - Ticks once per second (`1000ms` interval, cleaned up on unmount); supports displaying times in `UTC` or user's selected `timeZone` from `useChartStore`.
   - Visual 24h horizontal timeline bar with current-time marker (respects `dir="ltr"` on the 00–24h axis so hours always read left-to-right even in RTL Arabic mode).

#### TypeScript Interfaces (`apps/web/lib/tools-calculators.ts`)
```ts
export interface RiskRewardInput {
  side: "long" | "short";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  winRatePct?: number;
}

export interface RiskRewardResult {
  valid: boolean;
  riskAmount: number;
  riskPct: number;
  rewardAmount: number;
  rewardPct: number;
  rr: number;
  breakevenWinRatePct: number;
  expectancyR: number | null;
}

export interface CompoundGrowthInput {
  startingCapital: number;
  ratePerPeriodPct: number;
  periods: number;
  contributionPerPeriod?: number;
}

export interface CompoundGrowthRow {
  period: number;
  startBalance: number;
  profit: number;
  contribution: number;
  endBalance: number;
  cumulativeReturnPct: number;
}

export interface CompoundGrowthResult {
  finalBalance: number;
  totalProfit: number;
  totalContributions: number;
  totalReturnPct: number;
  multiplier: number;
  rows: CompoundGrowthRow[];
}

export type MarketSessionId = "sydney" | "tokyo" | "london" | "new_york";

export interface MarketSessionStatus {
  id: MarketSessionId;
  code: "SYD" | "TYO" | "LDN" | "NYC";
  nameAr: string;
  nameEn: string;
  openHourUtc: number;
  closeHourUtc: number;
  isOpen: boolean;
  nextTransitionMs: number;
  progressPct: number;
}

export interface SessionOverlapStatus {
  id: "syd-tyo" | "tyo-ldn" | "ldn-nyc";
  labelAr: string;
  labelEn: string;
  windowUtc: string;
  active: boolean;
  peakLiquidity?: boolean;
}

export interface GlobalSessionsSnapshot {
  utcNowIso: string;
  isWeekendClosed: boolean;
  utcHourFloat: number;
  sessions: MarketSessionStatus[];
  overlaps: SessionOverlapStatus[];
}
```

#### Navigation & Styling Wiring
- **`MarketingNav.tsx`:** Add `{ href: "/tools", ar: "الأدوات والحاسبات", en: "Tools & Clock", icon: Calculator }` to `ECOSYSTEM_NAV` so it appears cleanly in the 2-column `المزيد` / `Explore` dropdown and mobile menu.
- **`/chart` Quick Access (`TopBar.tsx`):** Add a `<Link href="/tools">` item (`Calculator` icon, `tx("الأدوات والحاسبات", "Trading Calculators")`) inside the `moreTopOpen` popover menu (and in `MobileNav.tsx` "More & Workspace" grid).
- **Obsidian Liquid Glass & RTL/Light Parity:** Use `glass-app-bg`, `glass-panel`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`, and `tabular-nums` on every numeric output. Use logical spacing (`ms-`, `me-`, `ps-`, `pe-`, `text-start`) and `dir="ltr"` on numeric inputs/ratios (`1 : 2.50`).

---

### 2.4 `G-17` — Unified Early Warning / Market Radar Rail Tab

#### Zero Duplicate Polling & Zero Mock Data Architecture
- **Price & Volume Feed:** Reuse `allTickers` already passed down from `RightRail.tsx` (sourced from `useBinanceTickers()` → single shared React Query key `["binance", "tickers"]` + `marketFeedBus` WebSocket).
- **OHLCV TA Scan (`screener-ta.ts`):** Reuse React Query with a shared cache key `["radar-ta-scan", timeframe]` (`staleTime: 60_000`, `refetchOnWindowFocus: false`, **no** background `setInterval` when the Radar tab is closed because `RadarRailTab` only mounts when `tab === "radar"`). Scan top `16` liquid USDT symbols from `allTickers` (concurrency-limited batch of 4 via `fetchUnifiedKlines(sym, timeframe, 80)`), feeding bars directly into `computeScreenerTA(bars)` from `apps/web/lib/screener-ta.ts`.
- **Funding Extremes (Explicitly Crypto-Only):** Fetch Binance's single bulk public endpoint `https://fapi.binance.com/fapi/v1/premiumIndex` (returns all USDT-M perpetual funding rates in **1 HTTP request**, verified HTTP 200, $0 cost) under React Query key `["radar-binance-funding"]` with `staleTime: 60_000`. Filter to USDT perpetuals with `|lastFundingRate| >= 0.0005` (`±0.05%` per 8h, i.e., `>= ~54.75%` annualized).
  - Every funding signal **must** carry `cryptoOnly: true` and render an explicit badge: `tx("كريبتو فقط", "Crypto-Only")`.
  - If the upstream funding request fails (e.g. offline/blocked), degrade gracefully to empty funding signals without fabricating alerts.

#### Anomaly Detection Rules (`apps/web/lib/market-radar.ts`)
```ts
export type RadarSignalKind = "rvol" | "squeeze" | "breakout" | "funding";
export type RadarSeverity = "high" | "medium";
export type RadarDirection = "bull" | "bear" | "neutral";

export interface RadarSignal {
  id: string;                 // `${symbol}:${kind}`
  symbol: string;
  kind: RadarSignalKind;
  direction: RadarDirection;
  severity: RadarSeverity;
  score: number;              // 0..100 for deterministic sorting
  metricLabel: string;        // e.g. "2.8x RVOL", "BB+KC", "+0.082% / 8h"
  detailAr: string;
  detailEn: string;
  price: number;
  changePct: number;
  cryptoOnly: boolean;        // true for funding extremes
  detectedAt: number;
}
```
- **`rvol` (RVOL Spike):** Triggered when `ta.rvol !== null && ta.rvol >= 1.8`. Severity `"high"` if `>= 2.5`, else `"medium"`. Direction from latest bar close vs open (or `ta.score >= 0 ? "bull" : "bear"`).
- **`squeeze` (BB / Keltner Squeeze):** Triggered when `ta.bbSqueeze || ta.keltnerSqueeze`. Severity `"high"` if `ta.keltnerSqueeze` (BB inside Keltner), else `"medium"`. Direction from `ta.superTrendDir`.
- **`breakout` (20-Bar Range Breakout):** Triggered when latest bar `close > max(high of prior 20 bars)` (`bull`) or `close < min(low of prior 20 bars)` (`bear`), confirmed by `ta.adx14 === null || ta.adx14 >= 18`. Severity `"high"` if `ta.rvol !== null && ta.rvol >= 1.5`, else `"medium"`.
- **`funding` (Funding Extreme — Crypto-Only):** Triggered when `Math.abs(lastFundingRate) >= 0.0005` (`0.05%`). Severity `"high"` if `>= 0.001` (`0.10%`). Direction `"bear"` (crowded longs / positive funding squeeze risk) when `lastFundingRate > 0`, `"bull"` (crowded shorts / negative funding) when `< 0`. `cryptoOnly: true`.

#### UI (`apps/web/components/layout/RadarRailTab.tsx` & `RightRail.tsx`)
- Add `{ id: "radar", icon: Radar, ar: "رادار السوق والإنذار المبكر", en: "Market Radar" }` to `RAIL_BUTTONS` in `RightRail.tsx`.
- Header inside `RadarRailTab`:
  - Timeframe chips (`15m`, `1h`, `4h`) using `glass-chip` / `glass-chip-active`.
  - Category filter chips: `All`, `RVOL`, `Squeeze`, `Breakout`, `Funding` (with subtle crypto badge).
  - Manual refresh button (`RefreshCw`, invalidates query cache) + last-updated timestamp (`tabular-nums`).
- Signal cards (`glass-surface`):
  - `AssetIcon`, `symbol`, price & 24h `%` (`tabular-nums`, `dir="ltr"`), signal kind pill, metric pill (`2.8x RVOL`, `+0.08%`), and `Crypto-Only` badge on funding cards.
  - Clicking a card calls `setSymbol(sig.symbol)` + `onCloseMobile?.()` so the trader jumps straight to the chart.
- Empty / Loading states: Clear bilingual message ("No active anomalies on this timeframe" — never show fake placeholder signals).

---

### 2.5 `G-21` — Global One-Tap PWA Install Prompt

#### Shared Hook & Provider (`apps/web/lib/pwa-install.tsx`)
```ts
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

export interface PwaInstallContextValue {
  canPromptInstall: boolean;      // true when Chromium beforeinstallprompt is captured & not installed
  isIosSafari: boolean;           // true on iOS Safari (non-standalone, non-CriOS/FxiOS)
  isInstalled: boolean;           // true when display-mode: standalone or navigator.standalone or appinstalled
  dismissed: boolean;             // persisted dismissal in localStorage
  iosGuideOpen: boolean;
  setIosGuideOpen: (open: boolean) => void;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismissBanner: () => void;
  resetDismissal: () => void;
}
```
- **Persistence Key:** `mersadx:pwa-install-dismissed-at` (stores epoch ms). A dismissal suppresses the floating banner for **14 days** (`14 * 86_400_000 ms`), while the explicit `/app` page and TopBar install button remain usable if the user wants to install manually.
- **Detection Helpers (pure functions exported for unit testing):**
  - `detectIosSafari(userAgent: string, maxTouchPoints?: number): boolean` — detects iPhone/iPad/iPod + Safari while excluding `CriOS`, `FxiOS`, `EdgiOS`, `OPiOS`.
  - `isStandaloneDisplayMode(): boolean` — checks `window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true`.
  - `isDismissalActive(storedTs: string | null, nowMs?: number, ttlMs?: number): boolean`.
- **Event Lifecycle:**
  - Single global `window.addEventListener("beforeinstallprompt", ...)` and `window.addEventListener("appinstalled", ...)` inside `PwaInstallProvider` mounted in `apps/web/app/layout.tsx`.
  - `apps/web/app/app/page.tsx` removes its local `beforeinstallprompt` listener and consumes `usePwaInstall()` directly.

#### Global UI Surfaces
1. **`PwaInstallBanner.tsx` (mounted in `app/layout.tsx`):**
   - Renders only when `!isInstalled && !dismissed && (canPromptInstall || isIosSafari)` and not on `/app` (which already has a full hero CTA).
   - Compact bottom-floating `glass-floating` bar (above `MobileNav` on mobile via `bottom-16 md:bottom-4`, positioned cleanly at `end-4`, never covering the chart center).
   - Chromium/Android/Desktop: one-tap **"تثبيت التطبيق" / "Install App"** button calling `promptInstall()`, plus dismiss `X` button.
   - iOS Safari: **"تثبيت على iOS" / "Add to Home Screen"** button opening a clean `glass-floating` modal/sheet with 3-step visual instructions (`Share ⬆` → `"Add to Home Screen"` → `"Add"`), plus dismiss `X` button.
2. **`TopBar.tsx` & `MobileNav.tsx`:**
   - When `canPromptInstall && !isInstalled`, show a compact `glass-chip` Download icon button in `TopBar` (`data-testid="topbar-pwa-install"`) and an install row in `MobileNav` "More & Workspace" sheet.

---

### 2.6 `G-23` — Symbol Search Upgrades (Venue Filter Chips + Live Quote & Alternative Listings Preview)

#### Pure Helpers (`apps/web/lib/symbol-search-helpers.ts`)
```ts
export type VenueFilterId = "ALL" | "BINANCE" | "BYBIT" | "OKX" | "YAHOO" | "INDEX";

export const VENUE_FILTER_CHIPS: ReadonlyArray<{
  id: VenueFilterId;
  labelAr: string;
  labelEn: string;
}> = [
  { id: "ALL", labelAr: "كل المنصات", labelEn: "ALL" },
  { id: "BINANCE", labelAr: "بينانس", labelEn: "BINANCE" },
  { id: "BYBIT", labelAr: "بايبت", labelEn: "BYBIT" },
  { id: "OKX", labelAr: "OKX", labelEn: "OKX" },
  { id: "YAHOO", labelAr: "ياهو", labelEn: "YAHOO" },
  { id: "INDEX", labelAr: "مؤشرات", labelEn: "INDEX" },
];

export function normalizeVenue(row: {
  symbol: string;
  exchange?: string;
  isIndex?: boolean;
}): VenueFilterId | string;

export function filterRowsByVenue<T extends { symbol: string; exchange?: string; isIndex?: boolean }>(
  rows: readonly T[],
  venue: VenueFilterId
): T[];

export function extractBaseAsset(symbol: string): string;

export function findAlternativeListings<T extends { symbol: string; exchange?: string; isIndex?: boolean }>(
  target: T,
  pool: readonly T[],
  maxAlternatives?: number
): T[];
```
- **Venue Normalization Rules:**
  - `isIndex` or `parseSymbolDescriptor(symbol).isCryptoIndex` → `"INDEX"`.
  - Uppercase `exchange` containing `"BINANCE"` → `"BINANCE"`; `"BYBIT"` → `"BYBIT"`; `"OKX"` → `"OKX"`; `"YAHOO"` or `"NASDAQ"`/`"NYSE"`/`"TADAWUL"`/`"EGX"`/`"FOREX"`/`"COMEX"` (when delayed Yahoo source) → `"YAHOO"`.
  - Preserves existing exchange badges (`MEXC`, `KUCOIN`, `GATE`, `COINGECKO`, etc.) when `venue === "ALL"`.
- **Base Asset Extraction & Alternative Listings:**
  - Uses `parseSymbolDescriptor(row.symbol).base` (falling back to stripping common quote suffixes `USDT`, `USDC`, `FDUSD`, `USD`, `BTC`, `ETH`, `=F`, `=X`, `.SR`, `.CA`).
  - Groups all rows in the combined `allCandidates` pool (curated + `allTickers` + `remoteResults`) that share the same normalized `base` but have a different `symbol` or `exchange` (e.g., highlighting `BTCUSDT` on `BINANCE` shows `BYBIT:BTCUSDT`, `OKX:BTCUSDT`, `BTCUSDC`, `BTC-USD`, `BTC.D` when present in pool).

#### Modal Layout & Debounced Live Preview (`apps/web/components/chart/SymbolSearchModal.tsx`)
- **Desktop Layout (`!isMobileViewport`):**
  - Expand modal container from `max-w-lg` to `max-w-3xl` when `!isCommandMode` (keep `max-w-lg` in `>` command mode).
  - Add horizontal venue filter chip row (`data-testid="symbol-search-venue-chips"`) directly beneath the asset-class tabs using `glass-chip` / `glass-chip-active`.
  - Split results area into a 2-column grid (`grid-cols-1 md:grid-cols-[1fr_260px]`):
    - **Start column:** Existing scrollable symbol list (preserving all keyboard navigation `ArrowUp`/`ArrowDown`/`Enter`, `data-kbd-idx`, and Watchlist star buttons). Hovering a row updates `previewSymbol` (or falls back to keyboard-focused `items[commandIdx]`).
    - **End column (`data-testid="symbol-search-preview-pane"`):** Sticky right-side (or left-side in RTL via logical CSS) inspector panel (`glass-surface` border-s border-border p-3):
      - Displays `AssetIcon`, canonical symbol, localized name, exchange & live/delayed badge.
      - **Debounced Live Quote (200ms debounce):**
        1. First checks `tickerMap.get(previewRow.symbol)` (0ms, zero network).
        2. Else checks in-memory quote cache `Map<string, { price: number; pct: number; ts: number }>` (30s TTL).
        3. Else after `200ms` debounce calls existing `fetchUnifiedQuote(previewRow.symbol)` (free endpoint, abort-safe via `cancelled` flag).
      - Displays formatted price (`formatAssetPrice`) and signed `%` (`formatSignedPercent`) with `tabular-nums` and `dir="ltr"`, plus quick **"Open Chart"** and **"Watchlist"** buttons.
      - **Alternative Listings Section:** Lists up to `5` alternative venue/quote listings from `findAlternativeListings(previewRow, allCandidateRows)` with exchange badge and live price (if in `tickerMap`); clicking any alternative switches to that listing immediately.
- **Mobile Layout (`isMobileViewport`):**
  - Keep compact single-column list inside `MobileBottomSheet` (`data-testid="mobile-symbol-search-sheet"` preserved) with the venue filter chips row scrollable horizontally.
- **Test Safety:** Preserve `aria-label="Symbol Search Modal"`, `data-testid="mobile-symbol-search-sheet"`, `data-kbd-idx`, and all existing command palette (`>`) behaviors.

---

## 3. Atomic Implementation Checklist

### `G-10` — `Alt`-Hold Radial Tool Wheel
- [x] Create `apps/web/lib/radial-wheel.ts` with `resolveRadialTools`, `clampWheelAnchor`, `computeRadialSlotCoords`, and `pickRadialSliceIndex`.
- [x] Create `apps/web/components/chart/RadialToolWheel.tsx` reading `favoriteDrawingTools` from `useDrawingStore` (fallback to top 6 `DEFAULT_FAVORITE_DRAWING_TOOLS`), with `180ms` hold threshold, `24px` deadzone, instant cancel on any second key / `Alt+key` / `Escape` / `blur`, and zero `backdrop-filter` over canvas.
- [x] Mount `<RadialToolWheel containerRef={splitContainerRef} />` in `apps/web/app/chart/page.tsx` and confirm `Alt+F`, `Alt+T`, `Alt+H`, `Alt+Shift+R` continue firing without opening the wheel.
- [x] Add `Alt (Hold)` entry to `SHORTCUT_ITEMS` in `apps/web/components/chart/ShortcutsModal.tsx`.

### `G-11` + `G-14` — Sub-1x Replay Speeds & Blind Replay Mode
- [x] Add `REPLAY_SPEEDS` and `ReplaySpeed` (`0.1 | 0.25 | 0.5 | 1 | 2 | 5 | 10 | 25 | 50 | 100`) to `apps/web/lib/store-types.ts`, plus `replayBlindMode` / `setReplayBlindMode` on `ChartState`.
- [x] Add `replayBlindMode` and `setReplayBlindMode` to `apps/web/lib/stores/ui-store.ts`.
- [x] Wire `ReplaySpeed` validation/hydration and `replayBlindMode` mirroring (with auto-reset on `setReplayMode(false)`) in `apps/web/lib/store.tsx`.
- [x] Update replay timer interval in `apps/web/app/chart/page.tsx` for sub-1x speeds (`0.1x`→6000ms, `0.25x`→2400ms, `0.5x`→1200ms) and add URL + `document.title` masking/restoration when `replayMode && replayBlindMode`.
- [x] Update `apps/web/components/chart/ChartReplayBar.tsx` with `0.1x / 0.25x / 0.5x` speed chips, Blind Mode toggle (`data-testid="replay-blind-toggle"`), masked date input, and "Reveal" button (`data-testid="replay-blind-reveal"`).
- [x] Mask symbol in `ohlc-status-line`, watermark, `offsetCrosshair` / `syncedCrosshairX` labels, and KLineCharts v10 X-axis/crosshair/tooltip dates via `chart.setFormatter({ formatDate })` in `apps/web/components/chart/KLineChartAdapter.tsx` (restoring `utils.formatDate` on Reveal/exit).
- [x] Mask symbol badge & live quote in `apps/web/components/layout/TopBar.tsx` (and include sub-1x speeds in Replay dropdown) and mask source/symbol/countdown in `apps/web/components/layout/Footer.tsx` during Blind Replay.

### `G-16` — Standalone `/tools` Calculators Hub + Global Sessions Clock
- [x] Create `apps/web/lib/tools-calculators.ts` with Position Size (reusing `calcOrderSizing`), Risk-to-Reward, Pivot Points (reusing `computePivotLevels` for Standard/Fib/Camarilla/Woodie), Compound Growth, and `computeGlobalSessionsState` (`SYD`/`TYO`/`LDN`/`NYC` + overlaps).
- [x] Create `apps/web/components/tools/GlobalSessionsClock.tsx` with 1-second tick, 24h UTC timeline (`dir="ltr"`), overlap badges, and `tabular-nums` countdowns.
- [x] Create `apps/web/app/tools/page.tsx` with tabbed/card layout for all 4 calculators + Global Sessions Clock, full AR/EN RTL/LTR & Dark/Light parity, and Obsidian Liquid Glass tokens.
- [x] Wire `/tools` into `ECOSYSTEM_NAV` in `apps/web/components/layout/MarketingNav.tsx`, into `moreTopOpen` in `apps/web/components/layout/TopBar.tsx`, into `MobileNav.tsx`, and into `STATIC_ROUTES` in `apps/web/app/sitemap.ts`.

### `G-17` — Unified Early Warning / Market Radar Rail Tab
- [x] Create `apps/web/lib/market-radar.ts` reusing `computeScreenerTA` from `screener-ta.ts` + Binance bulk `premiumIndex` (`fapi.binance.com/fapi/v1/premiumIndex`) to emit `rvol`, `squeeze`, `breakout`, and `funding` (`cryptoOnly: true`) signals with zero mock data.
- [x] Create `apps/web/components/layout/RadarRailTab.tsx` consuming shared `allTickers` from `RightRail` + React Query cached TA/funding queries (no duplicate polling loops), category filter chips, `Crypto-Only` badges on funding items, and click-to-open symbol.
- [x] Add `"radar"` to `RightRailTabId` in `apps/web/lib/store-types.ts` and register `RadarRailTab` in `apps/web/components/layout/RightRail.tsx`.

### `G-21` — Global One-Tap PWA Install Prompt
- [x] Create `apps/web/lib/pwa-install.tsx` with `PwaInstallProvider`, `usePwaInstall()`, `detectIosSafari`, `isStandaloneDisplayMode`, `isDismissalActive`, and 14-day `localStorage` dismiss persistence.
- [x] Create `apps/web/components/pwa/PwaInstallBanner.tsx` with one-tap Chromium install CTA and iOS Safari "Add to Home Screen" step-by-step fallback modal/sheet.
- [x] Mount `<PwaInstallProvider>` and `<PwaInstallBanner />` in `apps/web/app/layout.tsx`.
- [x] Refactor `apps/web/app/app/page.tsx` to consume `usePwaInstall()` and add compact install buttons in `apps/web/components/layout/TopBar.tsx` and `apps/web/components/layout/MobileNav.tsx`.

### `G-23` — Symbol Search Upgrades
- [x] Create `apps/web/lib/symbol-search-helpers.ts` with `VENUE_FILTER_CHIPS`, `normalizeVenue`, `filterRowsByVenue`, `extractBaseAsset`, and `findAlternativeListings`.
- [x] Update `apps/web/components/chart/SymbolSearchModal.tsx` with venue filter chips (`ALL / BINANCE / BYBIT / OKX / YAHOO / INDEX`) and desktop right-side debounced live quote (`200ms` via `tickerMap` → 30s cache → `fetchUnifiedQuote`) + alternative-listings preview pane while preserving mobile sheet layout and all existing `data-testid` / `aria-label` attributes.

### Verification & Test Suite
- [x] Add all 6 Phase A unit/component test suites under `apps/web/tests/phase-a-*.test.tsx`.
- [x] Run `npm run typecheck`, `npx vitest run`, and `npm run build` inside `apps/web` with zero errors and zero regressions across all 284+ existing tests.

---

## 4. Required Unit Tests & Final Verification

### 4.1 Test Files & Cases

1. **`apps/web/tests/phase-a-radial-wheel.test.tsx` (`G-10`)**
   - `resolveRadialTools` returns user favorites capped at 8, and falls back to top 6 `DEFAULT_FAVORITE_DRAWING_TOOLS` when favorites array is empty.
   - `pickRadialSliceIndex` returns `null` inside the `24px` deadzone and maps cardinal/diagonal pointer vectors to the exact slice index.
   - `clampWheelAnchor` keeps the radial wheel inside viewport bounds near corners.
   - Holding `Alt` over canvas for `>= 180ms` opens `data-testid="radial-tool-wheel"`; releasing `Alt` while aimed at a slice activates that tool in `useDrawingStore`.
   - Pressing `Alt+F` (or any second key before or after opening) immediately cancels/closes the wheel without selecting a radial slice.
   - `window` `blur` closes an open wheel cleanly.

2. **`apps/web/tests/phase-a-blind-replay.test.tsx` (`G-11`, `G-14`)**
   - `computeReplayTickParams` returns `intervalMs: 6000` for `0.1x`, `2400` for `0.25x`, `1200` for `0.5x`, `600` for `1x`, and `stepBars >= 2` for `25x+`.
   - `ChartReplayBar` renders `0.1x`, `0.25x`, `0.5x` speed buttons and invokes `setReplaySpeed` with the exact numeric value.
   - Toggling `data-testid="replay-blind-toggle"` sets `replayBlindMode = true`, hides the date input value, and renders `data-testid="replay-blind-reveal"`.
   - Clicking `Reveal` sets `replayBlindMode = false` while keeping `replayMode = true`.
   - Exiting replay resets `replayBlindMode` to `false`.
   - `Footer` and `TopBar` mask symbol name and countdown while `replayMode && replayBlindMode` is active, and restore them when revealed.

3. **`apps/web/tests/phase-a-tools-hub.test.tsx` (`G-16`)**
   - Position Size calculator matches `calcOrderSizing` (`$10,000` balance, `1%` risk, entry `100`, SL `95` → `qty = 20`, `riskDollars = 100`).
   - Risk-to-Reward calculator computes exact `rr`, `breakevenWinRatePct` (`1:2` → `33.33%`), and `expectancyR`.
   - Pivot Points calculator delegates to `computePivotLevels` and returns accurate `P/R1/S1` across `classic`, `fibonacci`, `camarilla`, and `woodie`.
   - Compound Growth calculator computes exact multi-period balance, profit, and multiplier with and without periodic contributions.
   - `computeGlobalSessionsState` accurately identifies open sessions and `London–New York` overlap at `14:00 UTC` (weekday), `Tokyo–London` at `08:30 UTC`, and `isWeekendClosed = true` on Saturday `12:00 UTC`.
   - `/tools` page renders in both AR (`dir="rtl"`) and EN (`dir="ltr"`) with `tabular-nums` outputs.

4. **`apps/web/tests/phase-a-market-radar.test.tsx` (`G-17`)**
   - Detects `rvol` spike (`rvol >= 1.8`), `squeeze` (`bbSqueeze` / `keltnerSqueeze`), and 20-bar `breakout` from real OHLCV arrays via `computeScreenerTA`.
   - Detects `funding` extremes (`|rate| >= 0.0005`), tags every funding signal with `cryptoOnly: true`, and renders the `Crypto-Only` / `كريبتو فقط` badge in `RadarRailTab`.
   - Returns empty array (zero mock/placeholder alerts) when no thresholds are met or when funding fetch rejects.
   - Clicking a radar card calls `setSymbol(sig.symbol)`.

5. **`apps/web/tests/phase-a-pwa-install.test.tsx` (`G-21`)**
   - Captures `beforeinstallprompt`, exposes `canPromptInstall: true`, and triggers `event.prompt()` on one-tap install click.
   - Dismissing the banner persists timestamp to `localStorage` and suppresses the banner within the 14-day window; expired timestamps re-enable it.
   - `detectIosSafari` returns `true` for iPhone/iPad Safari UA and `false` for Chrome/Firefox iOS (`CriOS`/`FxiOS`) and desktop Chrome.
   - Renders iOS Safari "Add to Home Screen" instructions when `isIosSafari && !isInstalled`.

6. **`apps/web/tests/phase-a-symbol-search.test.tsx` (`G-23`)**
   - `normalizeVenue` and `filterRowsByVenue` filter `ALL`, `BINANCE`, `BYBIT`, `OKX`, `YAHOO`, and `INDEX` rows accurately.
   - `findAlternativeListings` groups alternative venues/quotes for the same base asset (e.g., `BTCUSDT` → `BYBIT:BTCUSDT`, `BTCUSDC`) excluding the active row itself.
   - Desktop `SymbolSearchModal` renders venue filter chips and `data-testid="symbol-search-preview-pane"` with debounced live quote (`tickerMap` hit + `fetchUnifiedQuote` fallback) and clickable alternative listings.
   - Existing `>` Command Palette and `aria-label="Symbol Search Modal"` remain intact.

### 4.2 Final Verification Commands (Run in `apps/web`)

```powershell
cd c:\Mersadx-Platform\apps\web
npm run typecheck
npx vitest run
npm run build
```

All three commands must exit with code `0`, with all 284 existing tests + all new Phase A tests passing.
