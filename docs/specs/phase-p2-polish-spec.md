# Phase P2 Polish Architectural Build Spec — Gold Map Correlations, Indicator Sub-Families, Modular Panel Docking & OrderBook Badge Spacing

**Spec Date:** 2026-12-23  
**Source Audit:** [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md)  
**Scope:** 3 Remaining P2 Roadmap Items (`G-18`, `G-20`, `G-12`) + 1 Live QA Micro-Fix (`OrderBookTape.tsx` Whale-Badge Gap)  
**Cost & Data Policy:** Strictly **$0 recurring infrastructure cost** · **100% Real Fetched Candles — ZERO Fake/Hardcoded Correlation Matrices**

---

## Mandatory Guardrails

- **60fps Canvas:** ZERO CSS `backdrop-filter` over the live KLineChart canvas, ZERO `ctx.shadowBlur` loops.
- **Obsidian Liquid Glass:** Strictly use canonical tokens (`glass-app-bg`, `glass-bar`, `glass-panel`, `glass-floating`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`), logical RTL/LTR spacing (`ms-`, `me-`, `ps-`, `pe-`, `text-start`), `tabular-nums`, and 100% AR (RTL) / EN (LTR) + Dark/Light parity.
- **SSR Safety:** Hydrate `localStorage` / `ResizeObserver` strictly inside `useEffect`; keep `app/layout.tsx` a Server Component.
- **Test Safety:** Preserve all existing `data-testid`, `aria-label`, and all **395** existing Vitest tests (no untyped `jest-dom` matchers that break `tsc --noEmit`).

---

## 1. Verified File Map

### 1.1 Existing Files to Edit (Verified in Repo)

| File | Item | Purpose of Edit |
| :--- | :---: | :--- |
| [apps/web/app/markets/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/markets/page.tsx) | `G-18` | Upgrade the `"correlation"` `viewMode` (lines 433–484) to mount `<GoldMapPanel />` alongside the existing multi-asset correlation matrix with a clean sub-toggle (`Gold & Macro Map` / `Multi-Asset Matrix`) and `openInChart` click-through. |
| [apps/web/lib/stores/indicator-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/indicator-store.ts) | `G-20` | Add optional `aliases?: string[]` and `subFamilies?: IndicatorSubFamily[]` fields to `IndicatorDef` (preserving all existing required fields and `IndicatorCategory` union unchanged). |
| [apps/web/lib/indicators.ts](file:///c:/Mersadx-Platform/apps/web/lib/indicators.ts) | `G-20` | Mark recent Phase C additions (`footprint`, `tpo-profile`, alongside existing `cvd` and `volume-bubbles`) with `isNew: true` without altering `INDICATOR_DEFS.length` (`63`) or any indicator's `category`. |
| [apps/web/components/indicators/IndicatorsModal.tsx](file:///c:/Mersadx-Platform/apps/web/components/indicators/IndicatorsModal.tsx) | `G-20` | Add horizontal **Sub-Family Filter Chips** strip (`All`, `Trend`, `Momentum / Oscillators`, `Volatility`, `Orderflow & Profile`, `Smart Money / Structure`, `Quant & AI`, `Favorites`, `New`), wire bilingual AR/EN fuzzy alias search via `filterAndRankIndicators()`, and render crisp `"New"` / `"جديد"` pill badges. |
| [apps/web/lib/stores/ui-store.ts](file:///c:/Mersadx-Platform/apps/web/lib/stores/ui-store.ts) | `G-12` | Add dock layout state (`rightRailWidth`, `rightRailCollapsed`, `rightRailSide`, `bottomDockHeight`) with safe clamp constants, setters, `hydrateDockLayout()`, and `resetDockLayout()` (hydrated strictly inside `useEffect`, never during module init/SSR). |
| [apps/web/components/layout/RightRail.tsx](file:///c:/Mersadx-Platform/apps/web/components/layout/RightRail.tsx) | `G-12` | Replace hardcoded `w-[260px] lg:w-[276px]` with store-backed resizable width (`[220, 480]` px), add RTL/LTR-aware vertical drag-resize handle (`role="separator"`), double-click reset, dock-side toggle (`end` ↔ `start`), and persist collapse/expand state to `localStorage` inside `useEffect`. |
| [apps/web/app/chart/page.tsx](file:///c:/Mersadx-Platform/apps/web/app/chart/page.tsx) | `G-12` | Hydrate dock layout once inside `useEffect`; honor `rightRailSide` (`"end"` vs. `"start"`) in the main flex container (`DrawingRail` + `<main>` + `<Watchlist />`) without overlapping the KLineChart canvas or `BarStatsStrip`. |
| [apps/web/components/chart/PaperTradingPanel.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/PaperTradingPanel.tsx) | `G-12` | Connect bottom panel drag-resize (`startDragResize`, lines 409–422) to `useUIStore.bottomDockHeight` (clamped `[180, 460]` px), persist to `localStorage` on drag end, and support double-click to reset to `258px`. |
| [apps/web/components/chart/OrderBookTape.tsx](file:///c:/Mersadx-Platform/apps/web/components/chart/OrderBookTape.tsx) | QA Fix | Fix whale-badge collision with the `Size` column (lines 422–520) by widening column separation (`gap-x-2`), rebalancing grid tracks, adding `overflow-hidden pe-1.5` on the Price+Badge cell, and keeping `Size`/`Total` right-aligned with `shrink-0 ps-1 tabular-nums`. |

### 1.2 New Files to Create

| File | Item | Responsibility |
| :--- | :---: | :--- |
| `apps/web/lib/gold-correlations.ts` | `G-18` | Pure-TS rolling Pearson correlation engine: canonical Gold/Macro universe (`GC=F`, `SI=F`, `DX-Y.NYB`, `^TNX`, `BTCUSDT`, `^GSPC`, `EURUSD=X`), UTC-day close alignment, daily return calculation, `30` / `60` / `90`-bar Pearson matrix, Gold/Silver ratio calculation, and deterministic bilingual AR/EN macro regime classifier. |
| `apps/web/components/markets/GoldMapPanel.tsx` | `G-18` | Client UI component fetching real daily candles via `fetchUnifiedKlines(..., "1d", 140)` in parallel (`Promise.allSettled`), rendering the `30` / `60` / `90` bar window selector, bilingual AR/EN Regime Summary badge + Gold/Silver ratio readout (`tabular-nums`), XAU highlight cards, and interactive `N×N` heatmap table. |
| `apps/web/lib/indicator-discovery.ts` | `G-20` | Pure-TS sub-family taxonomy mapping for all `63` `INDICATOR_DEFS`, bilingual alias dictionary (`CVD`, `FP`, `BUB`, `TPO`, `RSI`, `EMA`, `SMC`, `ICT`, etc.), Arabic text normalizer, and ranked fuzzy search matcher `filterAndRankIndicators()`. |
| `apps/web/tests/phase-p2-gold-correlations.test.tsx` | `G-18` | Unit & component tests for Pearson correlation math, UTC-day alignment across Crypto + Metals/FX, insufficient-overlap `null` handling (zero fake numbers), Gold/Silver ratio & AR/EN regime classifier, and `<GoldMapPanel />` window switching (`30` / `60` / `90`). |
| `apps/web/tests/phase-p2-indicator-discovery.test.tsx` | `G-20` | Unit & component tests verifying `INDICATOR_DEFS.length === 63` preservation, complete sub-family coverage, AR/EN alias & fuzzy search ranking (`CVD`, `FP`, `BUB`, `TPO`, `SMC`, `المتوسط`), `"New"` badge visibility, and `<IndicatorsModal />` chip filtering. |
| `apps/web/tests/phase-p2-docking-and-dom-gap.test.tsx` | `G-12` + QA Fix | Unit & component tests for `useUIStore` dock clamping/hydration/reset, RightRail width resize & dock-side swap (RTL/LTR safe), PaperTradingPanel bottom dock persistence, and `OrderBookTape.tsx` whale-badge non-overlap spacing in Dark/Light & AR/EN. |

---

## 2. Per-Item Technical Design

### 2.1 `G-18` — Gold Map / Macro Correlations Upgrades

#### Canonical Universe (100% Real Free Feeds Already Wired in Repo)
All symbols are verified in `packages/shared/src/curated-assets.json` and supported by `fetchUnifiedKlines(symbol, "1d", 140)`:

| Symbol | Display Ticker | Label (EN) | Label (AR) | Feed Source |
| :--- | :--- | :--- | :--- | :--- |
| `GC=F` | `XAUUSD` | Gold | الذهب | Yahoo OHLCV proxy |
| `DX-Y.NYB` | `DXY` | US Dollar Index | مؤشر الدولار | Yahoo OHLCV proxy |
| `^TNX` | `US10Y` | US 10Y Yield | عائد السندات 10 سنوات | Yahoo OHLCV proxy |
| `BTCUSDT` | `BTC` | Bitcoin | بيتكوين | Binance Spot REST |
| `^GSPC` | `SPX` | S&P 500 | إس آند بي 500 | Yahoo OHLCV proxy |
| `EURUSD=X` | `EURUSD` | EUR / USD | يورو / دولار | Yahoo OHLCV proxy |
| `SI=F` | `XAGUSD` | Silver | الفضة | Yahoo OHLCV proxy |

#### Pure-TS Math Engine (`apps/web/lib/gold-correlations.ts`)

```ts
export type CorrelationWindow = 30 | 60 | 90;

export interface DailyClosePoint {
  timestamp: number; // epoch ms
  close: number;
}

export interface GoldRegimeSummary {
  dxyCorr: number | null;
  us10yCorr: number | null;
  btcCorr: number | null;
  spxCorr: number | null;
  silverCorr: number | null;
  goldPrice: number | null;
  silverPrice: number | null;
  goldSilverRatio: number | null;
  dxyRegimeTone: "strong-inverse" | "moderate-inverse" | "neutral" | "positive" | "insufficient";
  dxyRegimeEn: string;
  dxyRegimeAr: string;
  gsrLabelEn: string;
  gsrLabelAr: string;
}

export interface CorrelationMatrixResult {
  symbols: string[];
  window: CorrelationWindow;
  /** NxN matrix; diagonal is 1 (when series has data) or null; off-diagonal is null if aligned returns < minOverlap */
  matrix: Array<Array<number | null>>;
  /** Number of aligned return observations used for each cell */
  sampleCounts: number[][];
  regime: GoldRegimeSummary;
}
```

- **UTC Date Key Alignment:** Convert each candle's `openTime` to `YYYY-MM-DD` UTC (`new Date(ts).toISOString().slice(0, 10)`). Keep the last valid finite `close > 0` per date.
- **Pairwise Inner-Join Returns:** For any pair `(A, B)`, intersect sorted date keys present in both series (automatically excluding crypto weekend bars when comparing `BTCUSDT` vs. `GC=F`). Compute percentage returns $r_i = (C_i - C_{i-1}) / C_{i-1}$ over consecutive aligned dates, then slice the trailing `window` (`30` / `60` / `90`) return pairs.
- **Strict Zero-Fake Guard:**
  - Minimum aligned returns: `MIN_OVERLAP = 10`. If `n < 10`, return `null` (UI renders `—`).
  - Standard Pearson formula:
    $$r = \frac{\sum (x_i - \bar{x})(y_i - \bar{y})}{\sqrt{\sum (x_i - \bar{x})^2 \cdot \sum (y_i - \bar{y})^2}}$$
  - If denominator `<= 1e-12` or non-finite, return `null`. Clamp finite result to `[-1, 1]`.
- **Gold/Silver Ratio & Bilingual Regime Classifier:**
  - `goldSilverRatio = goldPrice && silverPrice > 0 ? goldPrice / silverPrice : null`.
  - DXY correlation regime thresholds (`r = corr(GC=F, DX-Y.NYB)`):
    - `r === null` → `"insufficient"` (`Insufficient DXY Data` / `بيانات الدولار غير كافية`)
    - `r <= -0.50` → `"strong-inverse"` (`Strong Inverse DXY` / `ارتباط عكسي قوي مع الدولار`)
    - `r <= -0.25` → `"moderate-inverse"` (`Moderate Inverse DXY` / `ارتباط عكسي متوسط مع الدولار`)
    - `r >= 0.35` → `"positive"` (`Positive DXY Co-Movement` / `حركة طردية مع الدولار`)
    - otherwise → `"neutral"` (`Decoupled from DXY` / `انفصال عن مؤشر الدولار`)
  - Gold/Silver Ratio zone:
    - `> 80`: `Silver Discounted (>80)` / `الفضة مقومة بأقل من الذهب (>80)`
    - `< 65`: `Silver Leading (<65)` / `تفوق نسبي للفضة (<65)`
    - `65–80`: `Historical Balance` / `توازن تاريخي`

#### UI Component (`apps/web/components/markets/GoldMapPanel.tsx`)
- Uses `useQuery` (`queryKey: ["gold-map-candles"]`, `staleTime: 300_000`) to fetch all 7 daily series once via `Promise.allSettled(GOLD_MAP_ASSETS.map(a => fetchUnifiedKlines(a.symbol, "1d", 140)))`.
- Switching `30` / `60` / `90` recalculates the Pearson matrix instantaneously in `React.useMemo` with **zero extra network requests**.
- Layout uses canonical Obsidian Liquid Glass tokens (`glass-panel`, `glass-surface`, `glass-chip`, `glass-chip-active`), `tabular-nums`, logical spacing (`ms-`, `me-`, `ps-`, `pe-`, `text-start`), and full Dark/Light + AR/EN parity:
  1. **Header Strip:** Title + `30` / `60` / `90` bar window chips (`data-testid="gold-map-window-30"`, `...-60`, `...-90`).
  2. **Regime Summary Strip (`data-testid="gold-map-regime-badge"`):** Bilingual DXY correlation badge + Gold/Silver Ratio readout (`XAU/XAG 84.2×` with `tabular-nums`) + Gold spot price.
  3. **XAU Key Drivers Cards:** 4–6 compact cards showing `XAU vs DXY`, `XAU vs US10Y`, `XAU vs BTC`, `XAU vs SPX`, `XAU vs EURUSD`, `XAU vs XAG` with signed `r` value (`-0.68`, `+0.82`) and strength bar; clicking any card opens that symbol in `/chart`.
  4. **Rolling Correlation Matrix Table (`data-testid="gold-map-matrix"`):** `dir="ltr"` numeric grid with color-coded cells (`val >= 0.5` green `bg-up/25 text-up`, `val <= -0.35` red `bg-down/25 text-down`, `null` muted `—` with tooltip showing sample count `n`).

---

### 2.2 `G-20` — Indicator Library Sub-Families & Discovery UX

#### Sub-Family Taxonomy (`apps/web/lib/indicator-discovery.ts`)
Zero breaking changes to `INDICATOR_DEFS.length` (`63`) or existing `IndicatorCategory` (`trend`, `momentum`, `volatility`, `volume`, `profile`, `patterns`):

```ts
export type IndicatorSubFamily =
  | "all"
  | "trend"
  | "momentum"
  | "volatility"
  | "orderflow"
  | "smart-money"
  | "quant-ai"
  | "favorites"
  | "new";
```

| Chip ID | Label (EN) | Label (AR) | Matched Indicator IDs / Rules |
| :--- | :--- | :--- | :--- |
| `all` | All | الكل | All `63` built-ins |
| `trend` | Trend | الاتجاه | `ma`, `ema`, `sma`, `wma`, `bbi`, `sar`, `ichimoku`, `supertrend`, `adx`, `aroon`, `hma`, `alma`, `vwma`, `kama`, `mcginley`, `vortex` |
| `momentum` | Momentum / Oscillators | الزخم والمذبذبات | `rsi`, `macd`, `kdj`, `stochastic`, `cci`, `williams`, `roc`, `mom`, `tsi`, `ultimate`, `cmf`, `mfi`, `stoch-rsi`, `fisher`, `stc`, `connors-rsi`, `coppock`, `dpo`, `elder-ray` |
| `volatility` | Volatility | التذبذب | `bollinger`, `atr`, `keltner`, `donchian`, `chandelier`, `vol-stop`, `choppiness` |
| `orderflow` | Orderflow & Profile | تدفق الأوامر والبروفايل | `vol`, `obv`, `vwap`, `pvt`, `volume-profile`, `session-vp`, `delta`, `force-index`, `eom`, `kvo`, `footprint`, `volume-bubbles`, `cvd`, `tpo-profile` |
| `smart-money` | Smart Money / Structure | السيولة والهيكل | `key-levels`, `pivot`, `pivot-hl`, `zigzag`, `auto-fib`, `candlestick`, `chart-patterns`, `session-vp`, `volume-profile` |
| `quant-ai` | Quant & AI | كمّي وذكي | `alma`, `kama`, `mcginley`, `fisher`, `stc`, `connors-rsi`, `choppiness`, `footprint`, `cvd`, `tpo-profile`, `volume-bubbles`, `chart-patterns` |
| `favorites` | Favorites | المفضلة | `favoriteIndicatorIds.includes(def.id)` |
| `new` | New | جديد | `def.isNew === true` (`cvd`, `volume-bubbles`, `footprint`, `tpo-profile`) |

*(Note: Every single one of the `63` IDs in `INDICATOR_DEFS` is guaranteed to belong to at least one functional sub-family, verified by a unit test.)*

#### Bilingual Fuzzy & Alias Search (`filterAndRankIndicators`)
- **Alias Map (`INDICATOR_ALIASES: Record<string, string[]>`):** Covers common trader shorthand & bilingual terms, including:
  - `cvd`: `["cvd", "delta", "cumulative", "taker", "orderflow", "دلتا تراكمية"]`
  - `footprint`: `["fp", "footprint", "imbalance", "cluster", "orderflow", "فوت برنت", "اختلال"]`
  - `volume-bubbles`: `["bub", "bubbles", "whale", "prints", "فقاعات"]`
  - `tpo-profile`: `["tpo", "market profile", "ib", "poc", "vah", "val", "بروفايل"]`
  - `key-levels`: `["smc", "ict", "pdh", "pdl", "liquidity", "structure", "هيكل", "سيولة"]`
  - `pivot-hl` / `zigzag` / `auto-fib`: `["smc", "swing", "bos", "choch", "fib", "فيبو", "قمم"]`
  - `rsi`, `ema`, `sma`, `macd`, `bollinger` (`bb`), `supertrend` (`st`), `vwap`, `ichimoku` (`cloud`, `سحابة`), etc.
- **Arabic Normalization:** Normalize `أ إ آ` → `ا`, `ة` → `ه`, `ى` → `ي`, and strip Arabic diacritics (`[\u064B-\u065F]`) so typing `المتوسط` or `اسى` matches seamlessly.
- **Scoring & Subsequence Fuzzy Match:**
  - `100`: exact `abbr` or `id` match
  - `85`: exact alias match
  - `70`: `abbr` / alias / `name` / `nameAr` startsWith query
  - `50`: substring match in `name`, `nameAr`, `aliases`, `description`, `descriptionEn`
  - `25`: ordered subsequence fuzzy match (e.g., `"bbnd"` → `"Bollinger Bands"`, `"vprf"` → `"Volume Profile"`)
  - Sort matches descending by score, preserving original `INDICATOR_DEFS` order on ties.

#### UI Integration (`apps/web/components/indicators/IndicatorsModal.tsx`)
- Add local state `activeSubFamily: IndicatorSubFamily` (default `"all"`).
- Render a clean horizontal scrollable chip strip (`data-testid="indicator-subfamily-chips"`) directly beneath the header search bar using `glass-chip` / `glass-chip-active`, logical spacing (`px-3 py-2 gap-1.5`), and `tabular-nums` counts.
- Clicking `"favorites"` chip syncs cleanly with `favoriteIndicatorIds` without breaking the existing `VIEW_OPTIONS` (`all` / `on-chart` / `favorites`) buttons.
- Clicking a sidebar `CATEGORY_ORDER` item resets `activeSubFamily` to `"all"` (and clicking a functional sub-family chip clears `indicatorCategory` to `null`) so filters never silently produce empty intersections.
- Render a crisp bilingual `"New"` / `"جديد"` badge (`data-testid="indicator-new-badge"`) on indicator rows where `def.isNew === true`, styled with high-contrast Obsidian accent pill (`bg-accent/15 text-accent border border-accent/35 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0`).

---

### 2.3 `G-12` — Modular Side/Bottom Panel Docking & Resizing

#### Store Slice Extension (`apps/web/lib/stores/ui-store.ts`)
Add dock constants, clamp helpers, and fields to `UIStoreState`:

```ts
export type RightRailSide = "end" | "start";

export const RIGHT_RAIL_MIN_WIDTH = 220;
export const RIGHT_RAIL_MAX_WIDTH = 480;
export const RIGHT_RAIL_DEFAULT_WIDTH = 276;

export const BOTTOM_DOCK_MIN_HEIGHT = 180;
export const BOTTOM_DOCK_MAX_HEIGHT = 460;
export const BOTTOM_DOCK_DEFAULT_HEIGHT = 258;

export const DOCK_LAYOUT_STORAGE_KEY = "mersadx:dockLayout:v1";

export function clampRightRailWidth(w: number): number {
  if (!Number.isFinite(w)) return RIGHT_RAIL_DEFAULT_WIDTH;
  return Math.round(Math.min(RIGHT_RAIL_MAX_WIDTH, Math.max(RIGHT_RAIL_MIN_WIDTH, w)));
}

export function clampBottomDockHeight(h: number): number {
  if (!Number.isFinite(h)) return BOTTOM_DOCK_DEFAULT_HEIGHT;
  return Math.round(Math.min(BOTTOM_DOCK_MAX_HEIGHT, Math.max(BOTTOM_DOCK_MIN_HEIGHT, h)));
}
```

New fields on `UIStoreState`:
- `rightRailWidth: number` (initial `276`)
- `rightRailCollapsed: boolean` (initial `false`)
- `rightRailSide: RightRailSide` (initial `"end"`)
- `bottomDockHeight: number` (initial `258`)
- `dockLayoutHydrated: boolean` (initial `false`)
- Setters: `setRightRailWidth(w)`, `setRightRailCollapsed(c)`, `setRightRailSide(s)`, `toggleRightRailSide()`, `setBottomDockHeight(h)`, `hydrateDockLayout()`, `persistDockLayout()`, `resetDockLayout()`.
- `resetUI()` resets all dock fields to their safe defaults.
- **SSR Guarantee:** `useUIStore` initializes with deterministic defaults (`276`, `false`, `"end"`, `258`). `hydrateDockLayout()` is called **exclusively inside `useEffect`** in `apps/web/app/chart/page.tsx` (and guarded inside `RightRail.tsx` if mounted standalone in tests).

#### Right-Rail Drag Resize & Dock-Side Swap (`RightRail.tsx` & `chart/page.tsx`)
1. **Width & Collapse Sync:**
   - Replace local `drawerOpen` in `RightRail.tsx` with `rightRailCollapsed` from `useUIStore` (`const drawerOpen = !rightRailCollapsed; const setDrawerOpen = (open) => { setRightRailCollapsed(!open); persistDockLayout(); };`).
   - Apply inline `style={{ width: isMobileViewport && mobileOpen ? undefined : rightRailWidth }}` on the desktop `<aside aria-label="Watchlist">`. Keep `dir={dir}` and `aria-label="Watchlist"` intact.
2. **Drag-Resize Handle (`data-testid="right-rail-resizer"`):**
   - Rendered on the inner edge of the desktop `<aside>` (between `<main>` and `<aside>`) using `cursor-col-resize glass-resizer w-1.5 shrink-0` with `role="separator"`, `aria-orientation="vertical"`, `aria-label={tx("تغيير عرض اللوحة الجانبية", "Resize side panel")}`.
   - **RTL/LTR + Side-Aware Drag Math:**
     - Compute effective visual side: `const effectiveRtl = lockTerminalRails ? false : dir === "rtl";`
     - Whether the rail is visually on the right or left of the screen:
       `const isVisuallyRight = (rightRailSide === "end" && !effectiveRtl) || (rightRailSide === "start" && effectiveRtl);`
     - On pointer drag: `delta = isVisuallyRight ? (startX - ev.clientX) : (ev.clientX - startX);`
     - Update `setRightRailWidth(startWidth + delta)` smoothly during `mousemove`; call `persistDockLayout()` on `mouseup`.
     - Double-click on the handle resets `rightRailWidth` to `276` and persists.
     - Keyboard accessibility: `ArrowLeft` / `ArrowRight` nudges width by `±16px`, `Home` resets to `276px`.
3. **Dock-Side Toggle (`data-testid="right-rail-dock-toggle"`):**
   - Compact icon button (`PanelLeft` / `PanelRight` from `lucide-react`) in the desktop `<aside>` header next to the Close `X` button, toggling `rightRailSide` between `"end"` and `"start"` and persisting immediately.
   - In `apps/web/app/chart/page.tsx`, inside the main flex container (`<div className="flex-1 flex overflow-hidden relative" dir={lockTerminalRails ? "ltr" : dir}>`):
     - When `rightRailSide === "end"`: render `<DrawingRail />`, `<main>...</main>`, `<Watchlist />` (existing default order).
     - When `rightRailSide === "start"`: render `<DrawingRail />`, `<Watchlist />`, `<main>...</main>`.
     - Inside `RightRail.tsx`, when `rightRailSide === "start"`, flip the internal order of `{asideElement}` and `<nav>` (icon strip on the outer edge, drawer `<aside>` next to `<main>`) and use `border-e` instead of `border-s`, so the icon rail always hugs the viewport edge and the resize handle always faces the chart canvas.
     - Because `<main className="flex-1 min-w-0 relative ...">` owns both the KLineChart container and `<BarStatsStrip />`, flexing `<Watchlist />` cleanly triggers KLineChart's existing `ResizeObserver` without ever overlapping the canvas or `BarStatsStrip`.
4. **Bottom Dock Resize Persistence (`PaperTradingPanel.tsx`):**
   - Read `bottomDockHeight` and `setBottomDockHeight` + `persistDockLayout` from `useUIStore` instead of local `useState(258)`.
   - Clamp drag to `[180, 460]` px, persist on `mouseup`, and add `onDoubleClick` to reset to `258px`.

---

### 2.4 Live QA Micro-Fix — `OrderBookTape.tsx` Whale-Badge Gap

#### Root Cause Verified in `apps/web/components/chart/OrderBookTape.tsx` (lines 422–520)
Currently:
- Header & Ask/Bid rows use `grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] gap-x-1`.
- The first grid cell (`Price` + Whale Badge) has `min-w-0 inline-flex items-center gap-1 whitespace-nowrap` **without `overflow-hidden` or trailing padding (`pe-1.5`)**.
- At default right-rail width (`260px–276px`), a 6-digit BTC price (`65,020.00`) plus a wide whale badge (`W $198k` / `W $228k` / `حوت $198k`) exceeds the `1.6fr` track width and bleeds directly into the adjacent `Size` column (`W $198k4.1398`).

#### Exact Surgical Fix
Update the header row (line 422), asks row (lines 440–469), and bids row (lines 490–519) in `apps/web/components/chart/OrderBookTape.tsx`:

1. **Grid Tracks & Column Separation:**
   - Change header & row grid classes from:
     `grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] gap-x-1`
     to:
     `grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] gap-x-2`
2. **Price + Whale Badge Cell (Column 1):**
   - Add `overflow-hidden pe-1.5` to the cell container:
     `className="relative z-[1] min-w-0 overflow-hidden pe-1.5 text-down group-hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"` (and `text-up` for bids).
   - Keep the price span `whitespace-nowrap shrink-0 tabular-nums`.
   - Give the whale badge `data-testid="dom-whale-badge"` and compact non-wrapping styling:
     `inline-flex items-center shrink-0 whitespace-nowrap leading-none text-[10px] px-1.5 py-0.5 rounded font-sans font-semibold tabular-nums border`
     preserving Dark/Light contrast (`amber-700` on light, `amber-300` on dark).
3. **Size & Total Cells (Columns 2 & 3):**
   - Add `relative z-[1] shrink-0 ps-1 text-end tabular-nums whitespace-nowrap` so `Size` never collides with the Price+Badge cell in either LTR (`EN`) or RTL (`AR`) or Dark/Light modes.

---

## 3. Atomic Implementation Checklist

> **Recommended Execution Strategy:** Execute in **1 Helium thread** (single cohesive PR/pass). All 4 items are client-side UI/math polish with zero backend migrations, zero overlapping file edits between items, and ~15 atomic steps total. *(If strict parallelization is preferred, Thread 1 can own `G-18` + `G-20` and Thread 2 can own `G-12` + `OrderBookTape` QA fix with zero file conflicts.)*

### `G-18` — Gold Map / Macro Correlations
- [x] Create `apps/web/lib/gold-correlations.ts` with `GOLD_MAP_ASSETS`, UTC-day alignment, `30` / `60` / `90`-bar Pearson correlation matrix (`MIN_OVERLAP = 10`, `null` on insufficient data), Gold/Silver ratio, and bilingual AR/EN regime classifier.
- [x] Create `apps/web/components/markets/GoldMapPanel.tsx` with `fetchUnifiedKlines(..., "1d", 140)` via React Query (`Promise.allSettled`), `30` / `60` / `90` window chips, bilingual Regime Summary badge + Gold/Silver ratio readout (`tabular-nums`), XAU driver cards, and interactive `N×N` heatmap table.
- [x] Wire `<GoldMapPanel />` into `apps/web/app/markets/page.tsx` under `viewMode === "correlation"` with a clean sub-toggle between **Gold & Macro Map** and **Multi-Asset Matrix**.

### `G-20` — Indicator Library Sub-Families & Discovery UX
- [x] Update `IndicatorDef` in `apps/web/lib/stores/indicator-store.ts` with optional `aliases?: string[]` and `subFamilies?: IndicatorSubFamily[]`.
- [x] Mark Phase C additions (`footprint`, `tpo-profile`, alongside existing `cvd`, `volume-bubbles`) with `isNew: true` in `apps/web/lib/indicators.ts` while keeping `INDICATOR_DEFS.length === 63` and existing categories untouched.
- [x] Create `apps/web/lib/indicator-discovery.ts` mapping all 63 built-in indicators to sub-families, bilingual aliases (`CVD`, `FP`, `BUB`, `TPO`, `RSI`, `EMA`, `SMC`, etc.), Arabic normalization, and ranked fuzzy search `filterAndRankIndicators()`.
- [x] Upgrade `apps/web/components/indicators/IndicatorsModal.tsx` with the horizontal **Sub-Family Filter Chips** strip, fuzzy alias search integration, and bilingual `"New"` / `"جديد"` pill badges (`data-testid="indicator-new-badge"`).

### `G-12` — Modular Side/Bottom Panel Docking & Resizing
- [x] Extend `apps/web/lib/stores/ui-store.ts` with `rightRailWidth`, `rightRailCollapsed`, `rightRailSide`, `bottomDockHeight`, clamp helpers (`[220, 480]` and `[180, 460]`), `hydrateDockLayout()`, `persistDockLayout()`, and `resetDockLayout()`.
- [x] Update `apps/web/components/layout/RightRail.tsx` to use store-backed width & collapse state, add RTL/LTR-aware vertical drag-resize handle (`data-testid="right-rail-resizer"`), double-click reset, and dock-side toggle button (`data-testid="right-rail-dock-toggle"`).
- [x] Update `apps/web/app/chart/page.tsx` to hydrate dock layout strictly inside `useEffect` and render `<Watchlist />` on `"end"` or `"start"` without overlapping the KLineChart canvas or `BarStatsStrip`.
- [x] Update `apps/web/components/chart/PaperTradingPanel.tsx` to bind bottom dock height to `useUIStore.bottomDockHeight`, persist on drag-end, and reset on double-click.

### Live QA Micro-Fix — `OrderBookTape.tsx` Whale-Badge Gap
- [x] Update `apps/web/components/chart/OrderBookTape.tsx` (header + asks + bids rows) to use `grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)] gap-x-2`, `overflow-hidden pe-1.5` on the Price+Badge cell, `data-testid="dom-whale-badge"`, and `shrink-0 ps-1 text-end tabular-nums` on `Size` and `Total`.

### Verification & Tests
- [x] Add `apps/web/tests/phase-p2-gold-correlations.test.tsx`, `apps/web/tests/phase-p2-indicator-discovery.test.tsx`, and `apps/web/tests/phase-p2-docking-and-dom-gap.test.tsx`.
- [x] Run `npm run typecheck`, `npx vitest run`, and `npm run build` in `apps/web` and confirm zero TypeScript errors, all `395+` tests passing, and clean production build.

---

## 4. Required Unit Tests & Final Verification Checks

### 4.1 `apps/web/tests/phase-p2-gold-correlations.test.tsx` (`G-18`)
1. **Exact Pearson Math:** Perfectly positively correlated series yields `1.0`, perfectly negatively correlated series yields `-1.0`, constant series yields `null` (no `NaN`).
2. **Heterogeneous UTC-Day Alignment:** Aligns 7-day `BTCUSDT` candles against 5-day `GC=F` candles cleanly by UTC date without weekend misalignment.
3. **Zero Fake Fallback:** Series with `< 10` overlapping return bars yields `null` (rendered as `—`), never a hardcoded fallback number.
4. **Gold/Silver Ratio & Bilingual Regime Classifier:** Computes `goldSilverRatio` accurately and returns expected AR/EN regime labels for strong inverse (`r <= -0.50`), moderate inverse, decoupled, and positive DXY regimes.
5. **`<GoldMapPanel />` Component:** Switches between `30` / `60` / `90` bar windows without re-fetching, displays `tabular-nums` Gold/Silver ratio & regime badge in both AR (`rtl`) and EN (`ltr`), and degrades gracefully when one symbol fetch rejects.

### 4.2 `apps/web/tests/phase-p2-indicator-discovery.test.tsx` (`G-20`)
1. **Catalog Safety:** Asserts `INDICATOR_DEFS.length === 63` and every `IndicatorDef.id` maps to at least one functional sub-family in `indicator-discovery.ts`.
2. **Alias & Fuzzy Search (AR/EN):** Searching `CVD`, `FP`, `BUB`, `TPO`, `SMC`, `RSI`, `EMA`, and Arabic queries (`المتوسط`, `فقاعات`, `الدلتا`) returns the exact expected indicator at rank #1.
3. **`New` Badge & Chip Filtering:** Clicking `"New"` chip inside `<IndicatorsModal />` filters to `isNew === true` indicators and renders `data-testid="indicator-new-badge"` in both AR (`جديد`) and EN (`New`).
4. **Sub-Family Chips:** Clicking `Orderflow & Profile`, `Smart Money / Structure`, `Quant & AI`, and `Favorites` filters the list accurately while preserving existing `VIEW_OPTIONS` and `CATEGORY_ORDER` behavior.

### 4.3 `apps/web/tests/phase-p2-docking-and-dom-gap.test.tsx` (`G-12` + QA Fix)
1. **Dock Clamping & Reset (`useUIStore`):** `clampRightRailWidth` clamps to `[220, 480]`, `clampBottomDockHeight` clamps to `[180, 460]`, and `resetUI()` / `resetDockLayout()` restore defaults (`276`, `false`, `"end"`, `258`).
2. **SSR-Safe Hydration & Persistence:** Persisting dock state to `localStorage` and calling `hydrateDockLayout()` restores saved width, collapsed flag, dock side, and bottom height; malformed JSON falls back safely to defaults.
3. **RightRail Resize & Dock-Side Swap:** Renders `data-testid="right-rail-resizer"` and `data-testid="right-rail-dock-toggle"`, updates `<aside aria-label="Watchlist">` width on drag and resets on double-click, and toggles `"end"` ↔ `"start"` cleanly in both RTL (`ar`) and LTR (`en`).
4. **`OrderBookTape.tsx` Whale-Badge Spacing:** With a wide whale wall (`W $198k` / `حوت $198k`) rendered in both Dark/Light and AR/EN modes, asserts the row uses `gap-x-2`, the Price+Badge cell has `overflow-hidden` and `pe-1.5`, the badge has `data-testid="dom-whale-badge"` + `shrink-0`, and the adjacent `Size` cell has `shrink-0`, `ps-1`, and `text-end`.

### 4.4 Final Verification Commands (Run inside `apps/web`)
```powershell
npm run typecheck
npx vitest run
npm run build
```
- **Pass Criteria:** `0` TypeScript errors (`tsc --noEmit`), **all 395 existing + new Phase P2 Vitest tests passing**, and green `next build` with zero SSR hydration warnings.
