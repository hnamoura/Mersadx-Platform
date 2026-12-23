# Phase B1 Architectural Build Spec — Execution & Trade Journal

**Spec Date:** 2026-12-23  
**Source Audit:** [vela-chartavia-gap-audit.md](file:///c:/Mersadx-Platform/docs/audits/vela-chartavia-gap-audit.md)  
**Scope:** 3 P0 Actionable Items (`G-07`, `G-08`, `G-09`)  
**Cost & Data Policy:** Strictly **$0 recurring cost** · **Zero LLM API calls** · **Zero fake/sample trades or placeholder insights**

---

## Mandatory Guardrails

- **60fps Canvas:** ZERO CSS `backdrop-filter` over the live KLineChart canvas, ZERO `ctx.shadowBlur` loops.
- **Obsidian Liquid Glass:** Strictly use canonical tokens (`glass-app-bg`, `glass-bar`, `glass-panel`, `glass-floating`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`) — zero hardcoded `bg-[#...]`, zero low-opacity dropdowns, zero bright default scrollbars.
- **SSR Hydration Safety:** Any `localStorage` or `new Date()` calendar reads must hydrate safely inside `useEffect` (keep `app/layout.tsx` a Server Component).
- **100% AR (RTL) & EN (LTR) + Dark/Light parity** + `tabular-nums` on all prices, PnL, R-multiples, and calendar figures.
- **Test safety:** Preserve all existing `data-testid`, `aria-label`, and all 322 existing Vitest tests.

---

## 1. Verified File Map

### 1.1 Existing Files to Edit (Verified in Repo)

| File | Gap ID(s) | Purpose of Edit |
| :--- | :--- | :--- |
| `apps/web/lib/paper-trading.ts` | `G-08` | Extend `SizingMode` with `"units" \| "cash_value" \| "equity_pct" \| "cash_at_risk"` while preserving `"risk_pct" \| "fixed_qty"` as backwards-compatible aliases; extend `calcOrderSizing` to compute all modes, reuse `calcPaperMarginRequired`, accept optional `equity`/`leverage`/`cashValue`/`equityPct`/`cashAtRisk`/`units`, and return `requiredMargin`, `valid`, and `validationError`. |
| `apps/web/lib/store-types.ts` | `G-07`, `G-09` | Ensure `updatePaperOrder` patch accepts `setupTag`, `mistakeTag`, `note`, `sl`, `tp`, `entryPrice`, `limitPrice` (already typed at line 755); no breaking changes to existing `ChartState` keys. |
| `apps/web/lib/store.tsx` | `G-07`, `G-09` | Set explicit `closeReason: "manual"` in `closePaperOrder` and `closeReason: "reverse"` in `reversePaperOrder`; persist `setupTag` and `mistakeTag` updates in `updatePaperOrder` Supabase patch (tolerating pre-migration DBs); keep `mersadx:paper` `localStorage` key backwards-compatible. |
| `apps/web/components/chart/KLineChartAdapter.tsx` | `G-07` | Destructure `closePaperOrder`, `reversePaperOrder`, and `cancelPaperOrder` from `useChartStore()`; enforce `validateBracketPrice` on existing `mxOrderLine` drag (`onPressedMoveEnd`, lines 2570–2598) with reject-and-resync toast; upgrade the `data-testid="position-bracket-handles"` overlay (lines 5932–6052) to always render for active `open`/`pending` orders, use Pointer Events with `setPointerCapture` (plus guarded `onMouseDown` fallback for existing tests), display live projected PnL (`$`, `%`, `R`) + invalid-side warning on drag, and render inline `[BE]`, `[Rev]`, `[×]` quick-action pills with zero `backdrop-filter` over the canvas. |
| `apps/web/components/chart/PaperTradingPanel.tsx` | `G-08`, `G-09` | Upgrade Order Ticket column 2 & 3 (lines 735–870) to the 4 sizing modes (`units`, `cash_value`, `equity_pct`, `cash_at_risk`), quick preset chips (`25%/50%/75%/100%` or `0.5%/1%/2%` risk), `tabular-nums` live Qty / Notional / Margin / Risk `$` / R:R readouts, and inline SL validation when `cash_at_risk` has no valid SL; add `mistakeTag` / `emotionTag` selectors in Order & History tabs; add a compact Journal summary + `/journal` Full View link in the History tab; use Obsidian Liquid Glass tokens (`glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`). |
| `apps/web/components/layout/TopBar.tsx` | `G-09` | Add `/journal` link (`سجل الصفقات` / `Trade Journal`) in `moreTopOpen` menu alongside `/tools` (near line 1692). |
| `apps/web/components/layout/MarketingNav.tsx` | `G-09` | Add `{ href: "/journal", ar: "سجل الصفقات", en: "Trade Journal", icon: BookOpen }` into `ECOSYSTEM_NAV` alongside `/tools` (near line 42). |
| `apps/web/components/layout/MobileNav.tsx` | `G-09` | Add `/journal` tile to mobile "More & Workspace" grid alongside `/tools` (near line 264). |
| `apps/web/app/sitemap.ts` | `G-09` | Add `"/journal"` to `STATIC_ROUTES` (near line 10). |

### 1.2 New Files to Create

| File | Gap ID(s) | Responsibility |
| :--- | :--- | :--- |
| `apps/web/lib/chart-order-brackets.ts` | `G-07` | Pure-TS bracket geometry validation (`validateBracketPrice`), live drag PnL/R preview math (`computeBracketDragPreview`), and Break-Even eligibility guard (`canMoveToBreakEven`). |
| `apps/web/lib/trade-journal.ts` | `G-09` | Canonical bilingual tag taxonomies (`SETUP_TAG_OPTIONS`, `EMOTION_TAG_OPTIONS`, `MISTAKE_TAG_OPTIONS`), unified `JournalTradeEntry` projection from `PaperOrder[]` + manual entries + metadata overrides, pure-TS analytics (`computeJournalAnalytics`), Monthly P&L Calendar Heatmap builder (`buildMonthlyCalendarHeatmap`), and 100% deterministic zero-LLM Habit Coach (`buildDeterministicHabitCoach`). |
| `apps/web/lib/stores/journal-store.ts` | `G-09` | Focused Zustand store for manual journal trades & per-order metadata overrides (`setupTags`, `emotionTags`, `mistakeTags`, `notes`, `rating`), with SSR-safe `hydrateFromStorage()` (`useEffect`-driven) and versioned `localStorage["mersadx:journal:v1"]` persistence designed for Phase B2 (`G-22`) Supabase sync. |
| `apps/web/components/journal/MonthlyPnlHeatmap.tsx` | `G-09` | Interactive Monthly P&L Calendar Heatmap grid (AR/EN weekday headers, month navigation, intensity buckets, daily net PnL + trade count in `tabular-nums`, click-day filter toggle). |
| `apps/web/components/journal/JournalAnalyticsCards.tsx` | `G-09` | KPI summary strip (`Expectancy $`, `Expectancy R`, `Profit Factor`, `Win Rate`, `Avg Win / Avg Loss`, `Max Win / Loss Streak`) + grouped tag performance tables (Setup, Emotion, Mistake). |
| `apps/web/components/journal/HabitCoachPanel.tsx` | `G-09` | Deterministic Habit Coach UI rendering real-trade insights with severity badges and sample-size counts; renders honest empty state (zero sample trades/insights) when journal is empty. |
| `apps/web/components/journal/JournalTradeFormModal.tsx` | `G-09` | Modal for logging a new manual trade OR editing metadata (`setupTags`, `emotionTags`, `mistakeTags`, `notes`, `rating`) on any closed paper or manual trade. |
| `apps/web/components/journal/JournalFullView.tsx` | `G-09` | Full Trade Journal dashboard orchestrating hydration, filters (symbol, outcome, setup/emotion/mistake tag, selected calendar day), Monthly P&L Heatmap, Analytics, Habit Coach, Trade Log table, CSV export, and Manual Trade modal. |
| `apps/web/app/journal/page.tsx` | `G-09` | Standalone Next.js App Router page `/journal` mounting `MarketingNav`, `JournalFullView`, and `MobileNav` inside `glass-app-bg`. |
| `apps/web/tests/phase-b1-chart-brackets.test.tsx` | `G-07` | Unit + component tests for `chart-order-brackets.ts`, pull-out TP/SL pointer drag, side-geometry rejection, live PnL/R preview, and `[BE]`/`[Rev]`/`[×]` inline pills. |
| `apps/web/tests/phase-b1-order-sizing.test.tsx` | `G-08` | Unit + component tests for all 4 sizing modes (`units`, `cash_value`, `equity_pct`, `cash_at_risk`), legacy aliases, preset chips, margin calculation, and missing-SL validation. |
| `apps/web/tests/phase-b1-trade-journal.test.tsx` | `G-09` | Unit + component tests for `trade-journal.ts` analytics, Monthly P&L Calendar Heatmap, deterministic Habit Coach (including empty-state guarantee), `useJournalStore` persistence, and `/journal` Full View. |

---

## 2. Per-Item Technical Design

---

### 2.1 `G-07` — On-Chart Pull-Out TP/SL Handles & Inline `[BE]` / `[Rev]` / `[×]` Pills

#### Existing Baseline (Verified in Repo)
- `apps/web/lib/chart-drawing-overlays.ts:3608-3663` registers `mxOrderLine` (Canvas 2D horizontal line + right-aligned label).
- `apps/web/components/chart/KLineChartAdapter.tsx:2522-2599` syncs `paperOrders` (`open` & `pending` for active `symbol`) into `groupId: "paper-positions"` overlays, allowing drag edits on pending entry, existing TP, and existing SL via `onPressedMoveEnd`.
- `apps/web/components/chart/KLineChartAdapter.tsx:5932-6052` renders a `data-testid="position-bracket-handles"` DOM container anchored at `orderEntryPixels[ord.id]` (synced on `onZoom` / `onScroll` at lines 1366–1379). Currently:
  1. It returns `null` when both SL & TP exist (`if (!missingSl && !missingTp) return null;`).
  2. It uses `onMouseDown` + `window` listeners without `setPointerCapture`.
  3. It performs **no side-geometry validation** (accepts invalid TP below entry on a Long).
  4. Its drag preview line displays only `TP @ price` without projected `$`, `%`, or `R`.
  5. It has no `[BE]`, `[Rev]`, or `[×]` inline action pills.

#### Pure-TS Geometry & Preview Helpers (`apps/web/lib/chart-order-brackets.ts`)
```ts
import type { PaperOrder, PaperOrderSide } from "@/lib/paper-trading";

export type BracketKind = "tp" | "sl";

export interface BracketValidationResult {
  valid: boolean;
  reasonCode?: "NON_POSITIVE" | "TP_WRONG_SIDE" | "SL_WRONG_SIDE";
  reasonAr?: string;
  reasonEn?: string;
}

export interface BracketDragPreview {
  valid: boolean;
  reasonAr?: string;
  reasonEn?: string;
  projectedPnlDollars: number;
  projectedPnlPct: number;
  projectedR: number | null;
}

export interface BreakEvenEligibility {
  enabled: boolean;
  reasonAr?: string;
  reasonEn?: string;
}

export function validateBracketPrice(
  side: PaperOrderSide,
  kind: BracketKind,
  entryPrice: number,
  candidatePrice: number
): BracketValidationResult;

export function computeBracketDragPreview(params: {
  side: PaperOrderSide;
  kind: BracketKind;
  entryPrice: number;
  targetPrice: number;
  qty: number;
  existingSl?: number;
}): BracketDragPreview;

export function canMoveToBreakEven(
  order: Pick<PaperOrder, "status" | "side" | "entryPrice" | "sl">,
  livePrice: number | null | undefined
): BreakEvenEligibility;
```

#### Strict Side-Geometry Rules
- **Long (`side === "buy"`):**
  - Valid `tp`: `candidatePrice > entryPrice` (`TP > Entry`)
  - Valid `sl`: `candidatePrice > 0 && candidatePrice < entryPrice` (`Entry > SL > 0`)
- **Short (`side === "sell"`):**
  - Valid `tp`: `candidatePrice > 0 && candidatePrice < entryPrice` (`Entry > TP > 0`)
  - Valid `sl`: `candidatePrice > entryPrice` (`SL > Entry`)
- **Projected PnL & R Calculation:**
  - `signedDelta = side === "buy" ? targetPrice - entryPrice : entryPrice - targetPrice`
  - `projectedPnlDollars = signedDelta * qty`
  - `projectedPnlPct = entryPrice > 0 ? (signedDelta / entryPrice) * 100 : 0`
  - `projectedR`:
    - When `kind === "tp"` and `existingSl` is valid (`slDist = Math.abs(entryPrice - existingSl) > 0`): `signedDelta / slDist` (e.g., `+2.40R`). If no SL exists yet: `null`.
    - When `kind === "sl"`: `-1.0` when valid (defines 1R risk), `null` when invalid.

#### Break-Even (`[BE]`) Eligibility Rules (`canMoveToBreakEven`)
- Returns `{ enabled: false }` when:
  1. `order.status !== "open"` (pending orders cannot move to BE).
  2. `livePrice` is missing, non-finite, or `<= 0`.
  3. **Already at or past break-even** (using relative epsilon `eps = Math.max(1e-9, entryPrice * 1e-6)`):
     - Long: `typeof order.sl === "number" && order.sl >= order.entryPrice - eps`
     - Short: `typeof order.sl === "number" && order.sl <= order.entryPrice + eps`
  4. **Wrong side of live price (position is not in profit):**
     - Long: `livePrice <= order.entryPrice`
     - Short: `livePrice >= order.entryPrice`
- When `enabled === true`, clicking `[BE]` calls `updatePaperOrder(order.id, { sl: order.entryPrice })` and shows a brief confirmation toast.

#### Pointer-Drag State Machine (Zero Chart Pan During Drag)
```text
IDLE
  ├─ pointerdown on [+TP] or [+SL] handle (primary button / touch)
  │    • e.preventDefault(); e.stopPropagation()
  │    • e.currentTarget.setPointerCapture?.(e.pointerId)
  │    • transition -> DRAGGING { orderId, kind, pointerId, entryPrice, side, qty, existingSl, currentY, targetPrice, preview }
  │    • (Also bind guarded onMouseDown fallback when no pointer session is active, preserving existing jsdom mouseDown/mouseUp tests)
  │
DRAGGING
  ├─ pointermove (or mousemove fallback)
  │    • e.stopPropagation()
  │    • clamp relY to [8, candlePaneHeight - 8]
  │    • convert pixel Y -> price via chartRef.current.convertFromPixel([{ x: rect.width / 2, y: relY }], { paneId: "candle_pane" })
  │    • round via roundAssetValue(price, symbol)
  │    • recompute preview = computeBracketDragPreview(...)
  │    • update bracketDrag state (renders horizontal dashed preview line + floating PnL/R badge)
  │
  ├─ keydown "Escape" | pointercancel
  │    • releasePointerCapture
  │    • transition -> IDLE (no mutation)
  │
  └─ pointerup (or mouseup fallback)
       • releasePointerCapture
       • if preview.valid && finalPrice !== entryPrice:
           call updatePaperOrder(orderId, kind === "tp" ? { tp: finalPrice } : { sl: finalPrice })
           toast success
       • else if finalPrice !== entryPrice (invalid side):
           DO NOT call updatePaperOrder
           toast warning with preview.reasonAr / preview.reasonEn
       • transition -> IDLE
```
- **Existing `mxOrderLine` Drag Validation:** Inside `KLineChartAdapter.tsx:2570-2598` (`onPressedMoveEnd` for existing TP and SL overlays), validate with `validateBracketPrice(o.side, "tp" | "sl", entryP, rounded)`. If invalid, emit a warning toast and trigger an overlay resync (re-render `paper-positions` overlays at the persisted valid price) instead of calling `updatePaperOrder`.

#### Inline Entry-Line Pill Bar UX & 60fps Safety
- Container keeps `data-testid="position-bracket-handles"` and is positioned along the entry line (`top = clamp(yPx - 12, 8, candlePaneHeight - 28)`), horizontally offset from the price axis (`priceAxisPosition === "left" ? left : right` by `canvasPalette.yAxisWidth + 8`).
- **60fps Canvas Guardrail:** Use opaque/solid high-contrast classes (`bg-surface border border-border shadow-md`, `bg-blue-600`, `bg-down`, `bg-up`) — **ZERO `backdrop-filter` / `glass-bar` / `glass-floating` over the live KLineChart canvas** and **ZERO `ctx.shadowBlur`**.
- **Pills rendered per order:**
  - `+TP` pull handle (shown when `!ord.tp || ord.tp <= 0`) — `aria-label={tx("سحب لإنشاء هدف TP", "Drag to create TP")}`, `cursor-ns-resize`.
  - `+SL` pull handle (shown when `!ord.sl || ord.sl <= 0`) — `aria-label={tx("سحب لإنشاء وقف خسارة SL", "Drag to create SL")}`, `cursor-ns-resize`.
  - `[BE]` pill (shown for `ord.status === "open"`) — disabled with tooltip when `!beCheck.enabled`, `data-testid={`order-pill-be-${ord.id}`}`, `aria-label={tx("نقل الوقف لنقطة الدخول", "Move SL to Break-Even")}`.
  - `[Rev]` pill (shown for `ord.status === "open"`) — calls `reversePaperOrder(ord.id, liveMarkPrice)`, `data-testid={`order-pill-rev-${ord.id}`}`, `aria-label={tx("عكس الصفقة", "Reverse position")}`.
  - `[×]` pill (shown for `ord.status === "open"` → `closePaperOrder(ord.id, liveMarkPrice)`; for `ord.status === "pending"` → `cancelPaperOrder(ord.id)`), `data-testid={`order-pill-close-${ord.id}`}`, `aria-label={ord.status === "open" ? tx("إغلاق الصفقة", "Close position") : tx("إلغاء الأمر", "Cancel order")}`.
- **Live Drag Preview Badge:**
  - Valid TP/SL: `TP @ 66,400.00 · +$140.00 (+2.15%) · 2.15R` (or `SL @ 64,200.00 · -$80.00 (-1.23%) · -1.00R`), styled with `tabular-nums`, solid `bg-blue-600` (TP) or `bg-down` (SL).
  - Invalid side: dashed line switches to `border-amber-500`, badge switches to `bg-amber-600 text-white` showing `⚠ ${tx(preview.reasonAr, preview.reasonEn)}`.
- **Store & Journal Sync:** `closePaperOrder` sets `closeReason: "manual"`, `reversePaperOrder` sets `closeReason: "reverse"`, and both produce closed `PaperOrder` records with `exitPrice`, `realizedPnl`, `rMultiple`, `closedAt` — immediately visible in the upgraded Trade Journal (`G-09`).

---

### 2.2 `G-08` — Unified Smart Order Ticket Sizing

#### Single Source of Truth (`apps/web/lib/paper-trading.ts`)
Zero duplicated sizing math: extend `SizingMode`, `OrderSizingPreview`, and `calcOrderSizing` in `apps/web/lib/paper-trading.ts`, reusing `calcPaperMarginRequired` directly.

```ts
export type SizingMode =
  | "units"
  | "cash_value"
  | "equity_pct"
  | "cash_at_risk"
  | "risk_pct"    // backwards-compatible alias (account risk %)
  | "fixed_qty";  // backwards-compatible alias (same math as "units")

export type SizingValidationError =
  | "INVALID_ENTRY"
  | "SL_REQUIRED_FOR_RISK_SIZING"
  | "INVALID_AMOUNT";

export interface OrderSizingPreview {
  qty: number;
  orderValue: number;       // Notional = qty * entryPrice
  requiredMargin: number;   // calcPaperMarginRequired(entryPrice, qty, leverage)
  riskDollars: number;
  riskPct: number;          // Effective % of equity at risk
  expectedProfit: number;
  rr: number;
  valid: boolean;
  validationError?: SizingValidationError;
}

export function calcOrderSizing(params: {
  balance: number;
  equity?: number;          // Defaults to balance; pass balance + unrealizedPnl for equity_pct
  entryPrice: number;
  sl?: number;
  tp?: number;
  side: PaperOrderSide;
  sizingMode: SizingMode;
  leverage?: number;        // Defaults to 1 (1..20)
  riskPct?: number;         // Used by legacy "risk_pct"
  fixedQty?: number;        // Used by "units" / legacy "fixed_qty"
  units?: number;           // Preferred alias for fixedQty
  cashValue?: number;       // Target notional $ for "cash_value"
  equityPct?: number;       // 0.1..100 % of equity deployed as margin for "equity_pct"
  cashAtRisk?: number;      // Target $ loss at SL for "cash_at_risk"
}): OrderSizingPreview;
```

#### Exact Sizing Math per Mode
Let `baseEquity = Number.isFinite(params.equity) && (params.equity ?? 0) > 0 ? params.equity! : Math.max(0, params.balance)` and `lev = Math.max(1, Math.min(20, Math.round(params.leverage ?? 1)))`.

| Mode | Formula | Validation / Edge Cases |
| :--- | :--- | :--- |
| `units` (and legacy `fixed_qty`) | `qty = max(0, units ?? fixedQty ?? 0)` | `valid = qty > 0`, else `INVALID_AMOUNT`. |
| `cash_value` | `notional = max(0, cashValue ?? 0)` → `qty = notional / entryPrice` | `valid = notional > 0`, else `INVALID_AMOUNT`. |
| `equity_pct` | `pct = clamp(equityPct ?? 0, 0, 100)` → `margin = baseEquity * (pct / 100)` → `qty = (margin * lev) / entryPrice` | `valid = pct > 0 && baseEquity > 0`, else `INVALID_AMOUNT`. At `1×`, `100%` deploys `100%` of equity; at `5×`, `25%` locks `25%` of equity as margin (`125%` notional). |
| `cash_at_risk` | Requires `hasValidSl` (`slDist > 0`). `qty = cashAtRisk / slDist` | If `!hasValidSl`: return `qty = 0, valid = false, validationError = "SL_REQUIRED_FOR_RISK_SIZING"` (strictly never guesses a 1% fallback). If `!(cashAtRisk > 0)`: `INVALID_AMOUNT`. |
| `risk_pct` *(legacy)* | Preserves exact existing formula (`desiredRisk = max(1, balance * safePct/100)`, `qty = slDist > 0 ? desiredRisk / slDist : desiredRisk / (entryPrice * 0.01)`) | 100% backwards-compatible with `paper-trading.test.ts` and `tools-calculators.ts`. |

Common derived outputs for all modes:
- `orderValue = qty * entryPrice`
- `requiredMargin = calcPaperMarginRequired(entryPrice, qty, lev)`
- `riskDollars = hasValidSl ? qty * slDist : 0`
- `riskPct = baseEquity > 0 && riskDollars > 0 ? (riskDollars / baseEquity) * 100 : 0`
- `expectedProfit = hasValidTp ? qty * tpDist : 0`
- `rr = hasValidSl && hasValidTp ? tpDist / slDist : 0`

#### Order Ticket UI (`apps/web/components/chart/PaperTradingPanel.tsx`)
- Replace the 2-button `risk_pct` / `fixed_qty` toggle with a 4-mode segmented control using `glass-chip` / `glass-chip-active`:
  - `units` (`وحدات` / `Units`)
  - `cash_value` (`قيمة $` / `Cash $`)
  - `equity_pct` (`% الرصيد` / `Equity %`)
  - `cash_at_risk` (`مخاطرة $` / `Risk $`)
- **Quick Preset Chips** (immediately below the active input):
  - For `equity_pct`: `25%`, `50%`, `75%`, `100%`.
  - For `cash_value`: `25%`, `50%`, `75%`, `100%` (fills `$` = `equity * pct`, rounded to 2 decimals).
  - For `cash_at_risk`: `0.5%`, `1%`, `2%` (fills `$` = `equity * riskPct`, showing both `%` and `$` tooltip).
  - For `units`: quick multiplier chips (`0.1`, `0.5`, `1`, `5`).
- **Inline Validation:** When `sizingMode === "cash_at_risk"` and `sizing.validationError === "SL_REQUIRED_FOR_RISK_SIZING"`, display a crisp inline alert banner (`border-amber-500/40 bg-amber-500/10 text-amber-400`) instructing:
  - AR: `"أدخل وقف خسارة (SL) صالح في الاتجاه الصحيح لحساب الحجم حسب المخاطرة $."`
  - EN: `"Enter a valid Stop Loss on the correct side of entry to size by Cash at Risk."`
  and disable the Submit button.
- **Live Readouts (`tabular-nums`, `dir="ltr"`):** Qty, Notional (`orderValue`), Required Margin (`requiredMargin` + `${paperLeverage}×`), Free Margin, Risk `$` & `%`, Expected Profit `$`, and `R:R` (`1 : X.XX`).

---

### 2.3 `G-09` — Upgraded Trade Journal, Monthly P&L Heatmap, Habit Coach & Full View

#### Audit of Existing Journal Surface (Verified in Repo)
- `PaperTradingPanel.tsx` has a `history` tab with symbol/outcome filters, CSV export, `setupTag` badge, `mistakeTag` `<select>`, and inline note editing, plus a `stats` tab with equity curve and basic `coachNotesAr/En`.
- No `/journal` route exists yet; no `emotionTags`, `rating`, `expectancy$`, `expectancyR`, `avgWin`, `avgLoss`, streaks, Monthly P&L Calendar Heatmap, manual trade logging, or dedicated full-screen journal exist yet.

#### Data Model & Phase B2-Ready Persistence (`apps/web/lib/trade-journal.ts` & `apps/web/lib/stores/journal-store.ts`)
```ts
export type JournalTradeSource = "paper" | "manual";

export interface JournalMetadata {
  setupTags: string[];     // Multi-tag support (e.g., ["Breakout", "SMC"])
  emotionTags: string[];   // e.g., ["Calm", "Disciplined"] or ["FOMO", "Revenge"]
  mistakeTags: string[];   // e.g., ["Early Exit", "Moved SL"]
  notes: string;
  rating?: 1 | 2 | 3 | 4 | 5;
}

export interface JournalTradeEntry extends JournalMetadata {
  id: string;
  source: JournalTradeSource;
  paperOrderId?: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  entryPrice: number;
  exitPrice: number;
  sl?: number;
  tp?: number;
  realizedPnl: number;
  rMultiple?: number;
  openedAt: number;        // Unix ms
  closedAt: number;        // Unix ms
  closeReason?: string;
}

export interface JournalPersistenceEnvelopeV1 {
  version: 1;
  updatedAt: number;       // Unix ms — ready for Phase B2 (G-22) Supabase conflict/sync
  manualEntries: JournalTradeEntry[];
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>;
}
```
- **Storage Key:** `localStorage["mersadx:journal:v1"]`.
- **SSR Hydration Safety:** `useJournalStore` initializes empty (`hydrated: false, manualEntries: [], overridesByOrderId: {}`) during SSR and hydrates strictly inside a `useEffect` calling `hydrateFromStorage()`. Never reads `window.localStorage` or `new Date()` in render bodies or store initializers.
- **Auto-Capture Projection (`projectJournalEntries(paperOrders, manualEntries, overridesByOrderId)`):**
  - Projects every `PaperOrder` with `status === "closed"` and finite `realizedPnl` into a `JournalTradeEntry` (`source: "paper"`, `paperOrderId: o.id`), merging `o.setupTag`/`o.mistakeTag`/`o.note` with any richer `overridesByOrderId[o.id]` (`setupTags`, `emotionTags`, `mistakeTags`, `notes`, `rating`).
  - Merges `manualEntries` (`source: "manual"`) and sorts descending by `closedAt`.
  - Editing tags/notes on a paper trade updates `overridesByOrderId[orderId]` AND mirrors primary `setupTag[0]`, `mistakeTag[0]`, and `notes` back to `updatePaperOrder` so `PaperTradingPanel` and `/journal` stay 100% in sync.

#### Canonical Bilingual Tag Taxonomies
- **Setup Tags (`SETUP_TAG_OPTIONS`):** `Breakout` (`اختراق`), `Pullback` (`تصحيح`), `Reversal` (`انعكاس`), `SMC` (`SMC`), `Elliott` (`إليوت`), `Scalp` (`سكالبينج`), `Range` (`نطاق`), `Trend` (`اتجاه`).
- **Emotion Tags (`EMOTION_TAG_OPTIONS`):** `Calm` (`هادئ`), `Disciplined` (`منضبط`), `FOMO` (`خوف فوات الفرصة`), `Anxious` (`قلق`), `Greedy` (`طمع`), `Revenge` (`انتقام`), `Hesitant` (`متردد`), `Overconfident` (`ثقة مفرطة`).
- **Mistake Tags (`MISTAKE_TAG_OPTIONS`):** `FOMO` (`تسرع FOMO`), `Early Exit` (`خروج مبكر`), `Moved SL` (`تحريك الوقف`), `Over-sized` (`حجم زائد`), `Revenge` (`تداول انتقامي`), `No SL` (`بدون وقف`), `Chased Entry` (`مطاردة السعر`), `Ignored Plan` (`تجاهل الخطة`).

#### Pure-TS Analytics (`computeJournalAnalytics`)
```ts
export interface TagPerformanceRow {
  tag: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;        // 0..100
  netPnl: number;
  avgR: number | null;
}

export interface JournalAnalytics {
  totalTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number;            // 0..100
  netPnl: number;
  grossProfit: number;
  grossLoss: number;          // positive magnitude
  profitFactor: number | null;// null when 0 trades; Infinity when grossProfit > 0 && grossLoss === 0
  avgWin: number;             // >= 0
  avgLoss: number;            // >= 0 (magnitude)
  expectancyDollars: number;  // (winRate/100)*avgWin - (lossRate/100)*avgLoss
  expectancyR: number | null; // arithmetic mean of finite rMultiple values, null if none
  maxWinStreak: number;
  maxLossStreak: number;
  avgRating: number | null;
  bySetup: TagPerformanceRow[];
  byEmotion: TagPerformanceRow[];
  byMistake: TagPerformanceRow[];
}
```
- Streaks are computed in chronological order (`closedAt` ascending): `pnl > 0` increments win streak and resets loss streak; `pnl < 0` increments loss streak and resets win streak; `pnl === 0` resets both.

#### Monthly P&L Calendar Heatmap (`buildMonthlyCalendarHeatmap`)
```ts
export type HeatmapIntensity = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export interface CalendarDayCell {
  dateKey: string;            // "YYYY-MM-DD" (local calendar date)
  dayOfMonth: number;
  inMonth: boolean;
  netPnl: number;
  tradeCount: number;
  wins: number;
  losses: number;
  intensity: HeatmapIntensity;
}

export interface MonthlyHeatmapData {
  year: number;
  month: number;              // 0..11
  cells: CalendarDayCell[];   // 35 or 42 cells aligned to full weeks (Sun..Sat)
  monthNetPnl: number;
  monthTradeCount: number;
  tradingDays: number;
  greenDays: number;
  redDays: number;
  maxAbsDayPnl: number;
}
```
- **Intensity Buckets:** For any day with `tradeCount > 0` and `maxAbsDayPnl > 0`, let `ratio = Math.abs(netPnl) / maxAbsDayPnl`:
  - `ratio === 0` → `0`
  - `0 < ratio <= 0.33` → `±1`
  - `0.33 < ratio <= 0.66` → `±2`
  - `ratio > 0.66` → `±3`
- **SSR & RTL Details:**
  - `MonthlyPnlHeatmap` initializes `viewYear` / `viewMonth` to `null` on server and sets `new Date()` inside `useEffect` (rendering a stable skeleton until mounted).
  - Weekday headers render in AR (`أحد`, `إثنين`, `ثلاثاء`, `أربعاء`, `خميس`, `جمعة`, `سبت`) or EN (`Sun`, `Mon`, `Tue`, `Wed`, `Thu`, `Fri`, `Sat`), respecting `dir="rtl"` naturally via CSS Grid (`grid-cols-7`).
  - Clicking a cell toggles `selectedDateKey` (highlighted with `ring-2 ring-accent`), filtering the Journal trade table to that day with a one-click clear chip.

#### 100% Deterministic, Zero-LLM Habit Coach (`buildDeterministicHabitCoach`)
```ts
export interface HabitCoachInsight {
  id: string;
  severity: "positive" | "warning" | "critical";
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  metricBadge: string;        // e.g. "-$420 · 25% WR"
  sampleSize: number;
}

export function buildDeterministicHabitCoach(
  entries: readonly JournalTradeEntry[]
): HabitCoachInsight[];
```
- **Strict Zero-Fake-Data Guarantee:** If `entries.length === 0`, return `[]`. Never fabricate sample trades or canned insights.
- **Deterministic Rules (evaluated strictly on real `entries` sorted chronologically):**
  1. **`revenge-clustering` (`critical`):** Identify trades whose `openedAt - prevClosedAt <= 30 * 60_000` (30 min) immediately after a losing trade (`prev.realizedPnl < 0`). Triggers when `count >= 2` and their win rate `< baselineWinRate - 10` OR their combined `netPnl < 0`.
  2. **`post-loss-streak` (`warning`):** Trades taken immediately after `>= 2` consecutive losses. Triggers when `count >= 2` and loss rate `>= 60%`.
  3. **`costliest-mistake` (`critical`):** Mistake tag with lowest negative `netPnl` and `trades >= 2`. Surfaces exact dollar cost and trade count.
  4. **`emotion-wr-delta` (`warning`):** Compares negative emotions (`FOMO`, `Revenge`, `Anxious`, `Greedy`) vs. positive emotions (`Calm`, `Disciplined`) when both groups have `>= 2` trades and `positiveWR - negativeWR >= 15`.
  5. **`best-setup` (`positive`):** Setup tag with highest positive `netPnl` and `trades >= 2` and `winRate >= 50%`.
  6. **`worst-setup` (`warning`):** Setup tag with lowest negative `netPnl` and `trades >= 2` (distinct from `best-setup`).
  7. **`early-winner-cut` (`warning`):** When `>= 3` trades have finite `rMultiple` and `> 45%` of winning trades with a `tp` exited below `0.8R`.

#### Full View & Navigation Integration
- **`/journal` (`apps/web/app/journal/page.tsx`):**
  - Uses `MarketingNav`, `MobileNav`, `glass-app-bg`, `glass-panel`, `glass-surface`, `glass-chip`, `glass-chip-active`, `glass-input`.
  - Sections: Top action bar (`+ Log Manual Trade`, `Export CSV`, filter chips for Symbol / Outcome / Setup / Emotion / Mistake / Active Day), `JournalAnalyticsCards`, 2-column grid (`MonthlyPnlHeatmap` + `HabitCoachPanel`), and full interactive Trade Log table with inline Edit Metadata button & delete button (manual entries only).
- **Compact Journal Tab (`PaperTradingPanel.tsx`):**
  - Adds a `"Full View"` (`العرض الكامل`) `<Link href="/journal">` button in the History tab header, plus compact `Expectancy $` / `PF` badges and quick emotion/mistake tag selectors so chart traders can tag immediately or jump to `/journal` in one click.

---

## 3. Atomic Implementation Checklist

- [x] **1. Create `apps/web/lib/chart-order-brackets.ts`** — implement `validateBracketPrice`, `computeBracketDragPreview`, and `canMoveToBreakEven` with strict Long/Short geometry and break-even guards.
- [x] **2. Extend `apps/web/lib/paper-trading.ts` (`G-08`)** — add `"units" | "cash_value" | "equity_pct" | "cash_at_risk"` to `SizingMode` (keeping `"risk_pct" | "fixed_qty"`), extend `calcOrderSizing` to reuse `calcPaperMarginRequired` and return `requiredMargin`, `valid`, and `validationError`.
- [x] **3. Update `apps/web/lib/store.tsx` (`G-07`, `G-09`)** — set `closeReason: "manual"` in `closePaperOrder` and `closeReason: "reverse"` in `reversePaperOrder`, and mirror `setup_tag`/`mistake_tag` updates in `updatePaperOrder` Supabase patch.
- [x] **4. Upgrade `apps/web/components/chart/KLineChartAdapter.tsx` (`G-07`)** — destructure `closePaperOrder`, `reversePaperOrder`, `cancelPaperOrder`; validate existing `mxOrderLine` TP/SL drag in `onPressedMoveEnd`; upgrade `position-bracket-handles` with Pointer Events + `setPointerCapture` (plus guarded `onMouseDown` fallback), live projected PnL (`$`/`%`/`R`) & invalid-side warning preview, and inline `[BE]`/`[Rev]`/`[×]` pills with zero `backdrop-filter` over canvas.
- [x] **5. Upgrade `apps/web/components/chart/PaperTradingPanel.tsx` (`G-08`, `G-09`)** — wire all 4 sizing modes (`units`, `cash_value`, `equity_pct`, `cash_at_risk`), preset chips, `tabular-nums` readouts, missing-SL validation banner, mistake/emotion tag selectors, and a `/journal` Full View link in the History tab.
- [x] **6. Create `apps/web/lib/trade-journal.ts` (`G-09`)** — implement bilingual tag taxonomies, `projectJournalEntries`, `computeJournalAnalytics`, `buildMonthlyCalendarHeatmap`, and zero-LLM `buildDeterministicHabitCoach` (returning `[]` when empty).
- [x] **7. Create `apps/web/lib/stores/journal-store.ts` (`G-09`)** — implement Zustand slice with `manualEntries`, `overridesByOrderId`, CRUD actions, and SSR-safe `hydrateFromStorage()` persisted to `localStorage["mersadx:journal:v1"]`.
- [x] **8. Create `apps/web/components/journal/MonthlyPnlHeatmap.tsx` (`G-09`)** — implement SSR-safe calendar grid with AR/EN weekday headers, month navigation, intensity buckets, `tabular-nums` PnL/counts, and click-day filter.
- [x] **9. Create `apps/web/components/journal/JournalAnalyticsCards.tsx` (`G-09`)** — implement Expectancy `$`/`R`, Profit Factor, Win Rate, Avg Win/Loss, Streaks KPI cards and Setup/Emotion/Mistake grouped tables.
- [x] **10. Create `apps/web/components/journal/HabitCoachPanel.tsx` (`G-09`)** — render deterministic insights with severity badges and honest empty state when zero trades exist.
- [x] **11. Create `apps/web/components/journal/JournalTradeFormModal.tsx` (`G-09`)** — implement Manual Trade creation and metadata editing (`setupTags`, `emotionTags`, `mistakeTags`, `notes`, `rating`) using Liquid Glass tokens.
- [x] **12. Create `apps/web/components/journal/JournalFullView.tsx` & `apps/web/app/journal/page.tsx` (`G-09`)** — assemble the standalone `/journal` route with AR/EN RTL/LTR & Dark/Light parity, filters, CSV export, and full keyboard/a11y support.
- [x] **13. Wire `/journal` navigation links (`G-09`)** — add `/journal` to `TopBar.tsx`, `MarketingNav.tsx`, `MobileNav.tsx`, and `apps/web/app/sitemap.ts`.
- [x] **14. Add unit & component tests** — create `phase-b1-chart-brackets.test.tsx`, `phase-b1-order-sizing.test.tsx`, and `phase-b1-trade-journal.test.tsx`.
- [x] **15. Run full verification gate** — execute `npm run typecheck`, `npx vitest run` (all 322 existing + new Phase B1 tests green), and `npm run build`.

---

## 4. Required Unit Tests & Verification Gate

### 4.1 New Test Suites

1. **`apps/web/tests/phase-b1-chart-brackets.test.tsx` (`G-07`)**
   - `validateBracketPrice`: accepts Long `TP > Entry > SL` and Short `SL > Entry > TP`; rejects inverted TP/SL and non-positive prices.
   - `computeBracketDragPreview`: computes exact projected `$`, `%`, and `R` for valid Long/Short TP & SL drags; returns `valid: false` with bilingual reason on wrong-side drags.
   - `canMoveToBreakEven`: disables `[BE]` when order is `pending`, already at/past BE, or losing (live price on wrong side of entry); enables when in profit and SL is behind entry.
   - Component test: verifies `position-bracket-handles` renders `+TP`, `+SL`, `[BE]`, `[Rev]`, `[×]`; pointer drag commits valid TP and rejects invalid TP without calling `updatePaperOrder`; clicking `[BE]`/`[Rev]`/`[×]` invokes the exact store actions; preserves `data-testid="position-bracket-handles"` and `aria-label="Drag to create TP"`.

2. **`apps/web/tests/phase-b1-order-sizing.test.tsx` (`G-08`)**
   - `calcOrderSizing` unit tests for all 4 modes:
     - `units`: exact qty, notional, leveraged `requiredMargin`, risk `$`, and `rr`.
     - `cash_value`: `$2,500` notional at `$100` entry → `qty = 25`.
     - `equity_pct`: `50%` of `$12,000` equity (incl. unrealized PnL) at `2×` leverage → `margin = $6,000`, `notional = $12,000`.
     - `cash_at_risk`: `$150` risk with `$3` SL distance → `qty = 50`; returns `valid: false`, `qty: 0`, `validationError: "SL_REQUIRED_FOR_RISK_SIZING"` when SL is missing or on the wrong side.
     - Legacy aliases `"risk_pct"` and `"fixed_qty"` continue matching existing expectations.
   - Component test (`PaperTradingPanel`): switching modes, clicking preset chips (`25%/50%/75%/100%` and `0.5%/1%/2%`), verifying inline SL validation disables submit when `cash_at_risk` lacks a valid SL.

3. **`apps/web/tests/phase-b1-trade-journal.test.tsx` (`G-09`)**
   - `computeJournalAnalytics`: verifies exact `expectancyDollars`, `expectancyR`, `profitFactor`, `winRate`, `avgWin`, `avgLoss`, `maxWinStreak`, `maxLossStreak`, and grouping by `bySetup` / `byEmotion` / `byMistake`.
   - `buildMonthlyCalendarHeatmap`: aggregates multiple trades per day, assigns symmetric intensity buckets (`-3..+3`), and aligns calendar grid cells.
   - `buildDeterministicHabitCoach`: returns `[]` for empty journal (zero fake insights); fires revenge-clustering (`<= 30m` after loss), costliest mistake, emotion win-rate delta, and best/worst setup insights strictly from real trade inputs.
   - `useJournalStore`: verifies SSR-safe hydration from `localStorage["mersadx:journal:v1"]`, manual trade CRUD, and metadata overrides merged cleanly over closed paper orders.
   - Component test (`JournalFullView`): verifies honest empty state with zero trades, manual trade creation flow, calendar day click filtering, and AR/RTL rendering.

### 4.2 Final Verification Commands (Run in `apps/web`)
```powershell
npm run typecheck
npx vitest run
npm run build
```
All 322 existing Vitest tests plus all new Phase B1 tests must pass with zero TypeScript errors and a clean production build.
