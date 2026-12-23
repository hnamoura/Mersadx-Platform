# Phase F Architectural Audit & Zero-Conflict Spec — MersadX AI Chat Copilot

**Date:** 2026-12-24  
**Scope:** Strictly `$0`-cost, bilingual (`ar`/`en` + RTL/LTR) persistent AI Assistant ("MersadX AI Chat") across all routes, with optional `<AgentGhostCursor />`, live chart reading + auto-drawing + 2 educational scenarios, Script Editor code injection/auto-repair/execution, date-cited News & Macro grounding, and Screener/Journal/Alert/Paper-Order confirmation workflows.  
**Audit Mode:** Read-only inspection of `apps/` and `packages/` (zero edits to application code).

---

## 1. Global Shell, Store & Action-Bus Integration Points (`apps/web`)

### 1.1 Persistent Global Mount Point (SSR/Hydration, RTL & Zero-Blur Safe)
- **Root Provider Hierarchy:** `apps/web/app/layout.tsx:108-129` mounts providers in the exact order:
  `ToastProvider` → `QueryProviders` → `LocaleProvider` → `SiteConfigProvider` → `ChartProvider` → `ThemeProvider` → `PwaInstallProvider` → `ServiceWorkerRegistration` → `AuthGate` → `PwaInstallBanner`.
- **Mount Location:** Mount `<GlobalAIChatMount />` (which dynamically imports `<MersadAIChat />` and `<AgentGhostCursor />` with `{ ssr: false }`) directly inside `<PwaInstallProvider>` right after `<AuthGate>{children}</AuthGate>` (`apps/web/app/layout.tsx:120-121`).
  - **Persistence:** Lives above Next.js page `{children}`, so chat history, open/minimized state, and active walkthroughs persist seamlessly across `/`, `/chart`, `/screener`, `/journal`, `/tools`, `/markets`, `/docs`, `/library`, and `/store`.
  - **SSR/Hydration Safety:** Inline `THEME_LOCALE_INIT_SCRIPT` (`apps/web/app/layout.tsx:66-86`) sets `lang`, `dir` (`rtl` for `ar`, `ltr` for `en`), `data-theme`, and `data-surface-style` before React hydrates. Mounting `<GlobalAIChatMount />` with `dynamic(..., { ssr: false })` and hydrating chat persistence (`localStorage` key `mersadx:ai-chat:v1`) only inside `useEffect` guarantees zero hydration mismatch.
  - **Canvas Performance & Zero-Blur Compliance:** `apps/web/app/globals.css:407-408` explicitly enforces: *"Never stack blur-on-blur. Never apply over KLineChart canvas."* Because `.glass-floating` (`apps/web/app/globals.css:446-448`) applies `backdrop-filter: blur(28px) saturate(160%)`, neither `<MersadAIChat />` nor `<AgentGhostCursor />` may use `.glass-floating` or any `backdrop-filter` / `ctx.shadowBlur`. Instead:
    - Chat shell uses opaque/high-alpha surface tokens (`bg-surface`, `bg-surface-2`, `border-border`, subtle CSS box-shadow only) with logical positioning (`end-4 bottom-4` so it auto-mirrors in RTL/LTR).
    - `<AgentGhostCursor />` renders as a `pointer-events-none fixed inset-0 z-[130]` lightweight SVG animated strictly via GPU-composited `transform: translate3d(x, y, 0)` and `opacity`, honoring `prefers-reduced-motion: reduce` (instant jump / fade instead of glide).

### 1.2 Global Keyboard Shortcut Conflict Audit (`Ctrl+K`)
- **Verified Conflict:** `Ctrl+K` / `Cmd+K` is **already bound** to open `SymbolSearchModal` (`setSymbolSearchOpen(true)`) in two places:
  1. `apps/web/components/auth/AuthGate.tsx:83-93` (all non-`/chart` routes).
  2. `apps/web/app/chart/page.tsx:594-596` (on `/chart`).
- **Resolution (Zero Conflict):**
  - Primary dedicated AI Chat shortcut: **`Ctrl+Shift+K` / `Cmd+Shift+K`** (and **`Alt+M`** fallback) globally across all routes, plus a persistent floating orb (`data-testid="ai-chat-fab"`).
  - Do **not** hijack `Ctrl+K` away from `SymbolSearchModal` so existing trader muscle memory remains intact. (Optionally in F3, add an "Ask MersadX AI…" footer action inside `SymbolSearchModal` that hands off the query to `useAIChatStore.getState().openWithPrompt(query)`.)

### 1.3 Verified Store Actions, URL Params & Custom Events

| Capability | Verified Store / API / Event Hook | Exact File & Line |
|---|---|---|
| **Navigate routes** | `useRouter().push(path)` (Next.js App Router) | `apps/web/components/layout/TopBar.tsx:207` |
| **Switch active symbol** | `useMarketStore.getState().setSymbol(normalized)` (mirrored in `useChartStore`) + `/chart?symbol=XAUUSD` | `apps/web/lib/stores/market-store.ts:242`, `apps/web/app/chart/page.tsx:271` |
| **Change timeframe** | `useMarketStore.getState().setTimeframe(tf)` + `/chart?interval=4h` | `apps/web/lib/stores/market-store.ts:243`, `apps/web/app/chart/page.tsx:272-298` |
| **Change chart type** | `useMarketStore.getState().setChartType(type)` + `/chart?chartType=...` | `apps/web/lib/stores/market-store.ts:244`, `apps/web/app/chart/page.tsx:303` |
| **Toggle theme / locale** | `useChartStore().setTheme("dark" \| "light")`, `useChartStore().setLocale("ar" \| "en")` (delegates to `LocaleContext`) | `apps/web/lib/store.tsx:220-231, 2398, 2436`, `apps/web/lib/store-types.ts:317, 323` |
| **Add / toggle / remove indicators** | `useChartStore().addIndicator(defId)` / `useIndicatorStore.getState().addIndicatorInstance / toggleIndicator / removeIndicator` | `apps/web/lib/stores/indicator-store.ts:177-215`, `apps/web/app/chart/page.tsx:314-320` |
| **Toggle orderflow modes** | Add/toggle `defId: "footprint"` or `"volume-bubbles"` via `useIndicatorStore`; toggle Bar Stats strip via `useUIStore.getState().setBarStatsVisible(bool)` | `apps/web/components/chart/KLineChartAdapter.tsx:1889-1898`, `apps/web/lib/stores/ui-store.ts:154` |
| **Show / hide / clear drawings** | `useDrawingStore.getState().setDrawingsVisible(bool)`, `addDrawing(...)`, `clearDrawings()` (clear requires confirmation!) | `apps/web/lib/store.tsx:301-355`, `apps/web/lib/stores/drawing-store.ts:1` |
| **Open modals & panels** | `useUIStore.getState().setIndicatorsModalOpen / setAlertsModalOpen / setScriptEditorOpen / setSymbolSearchOpen / setRightRailCollapsed` | `apps/web/lib/stores/ui-store.ts:138-157` |
| **Apply `/screener` filters** | URL params: `?filter=<val>&sort=<key>&order=<asc\|desc>&minVol=<num>&sector=<key>&mode=<ta\|script>` (parsed on mount); add `window.dispatchEvent(new CustomEvent("mersadx:screener-apply-filter", { detail }))` for live in-page updates | `apps/web/app/screener/page.tsx:56-98, 150-217` |

### 1.4 Symbol & Timeframe Bilingual Normalization Table (Tier 1 + Bus)
- **Symbols:**
  - `"gold"` / `"الذهب"` / `"ذهب"` / `"xau"` → `XAUUSD`
  - `"silver"` / `"الفضة"` / `"فضة"` / `"xag"` → `XAGUSD`
  - `"oil"` / `"النفط"` / `"نفط"` / `"wti"` → `USOIL`
  - `"btc"` / `"bitcoin"` / `"البيتكوين"` / `"بيتكوين"` → `BTCUSDT`
  - `"eth"` / `"ethereum"` / `"الإيثريوم"` / `"ايثريوم"` → `ETHUSDT`
  - `"sol"` / `"solana"` / `"سولانا"` → `SOLUSDT`
  - `"eurusd"` / `"اليورو"` / `"يورو دولار"` → `EURUSD`
  - `"spx"` / `"sp500"` / `"اس اند بي"` → `SPX`
  - `"nasdaq"` / `"ناسداك"` / `"ndx"` → `NDX`
  - `"dxy"` / `"الدولار"` / `"مؤشر الدولار"` → `DXY`
  - `"aramco"` / `"أرامكو"` / `"ارامكو"` → `2222.SR`
- **Timeframes:**
  - `"1m"` / `"دقيقة"` / `"1 minute"` → `"1m"`
  - `"5m"` / `"5 دقائق"` → `"5m"`
  - `"15m"` / `"ربع ساعة"` / `"15 دقيقة"` → `"15m"`
  - `"1h"` / `"ساعة"` / `"1 hour"` → `"1h"`
  - `"4h"` / `"4 ساعات"` / `"4 hours"` → `"4h"`
  - `"1d"` / `"يومي"` / `"يوم"` / `"daily"` → `"1d"`
  - `"1w"` / `"أسبوعي"` / `"weekly"` → `"1w"`

### 1.5 DOM Anchors (`data-testid`) for `<AgentGhostCursor />`
- **Existing Verified Anchors:**
  - `TopBar.tsx`: `mobile-symbol-pill` (`:636`), `mobile-tf-chip` (`:667`), `mobile-ai-btn` (`:677`), `mobile-overflow-btn` (`:688`), `topbar-pwa-install` (`:1853`).
  - `RightRail.tsx`: `right-rail-dock-toggle` (`:423`), `right-rail-resizer` (`:571`), `rail-overflow-popover` (`:683`).
  - `DrawingRail.tsx`: `drawing-trash-flyout` (`:615`).
  - `ChartAIInspector.tsx`: `ai-auto-draw-btn` (`:1470`).
  - `ScriptEditor.tsx`: `open-pine-import-btn` (`:1275`), `script-inputs-panel` (`:1637`), `script-auto-repair-btn` (`:1691`), `script-undo-repair-btn` (`:1727`).
- **New Minimal `data-testid` Anchors to Add (Zero Visual Change):**
  - `TopBar.tsx` (F1): `topbar-symbol-btn`, `topbar-tf-bar`, `topbar-indicators-btn`, `topbar-alerts-btn`, `topbar-script-editor-btn`, `topbar-ai-btn`, `topbar-theme-btn`, `topbar-locale-btn`.
  - `RightRail.tsx` (F1): `right-rail-tab-${btn.id}` on rail tab buttons (`watchlist`, `news`, `calendar`, `alerts`, `screener`, `ai`, etc.).
  - `DrawingRail.tsx` (F1): `drawing-rail-tool-${toolId}`, `drawing-rail-visibility-btn`.
  - `ScriptEditor.tsx` (F2): `script-lang-mersadscript`, `script-lang-js-wasm`, `script-run-btn`, `script-add-to-chart-btn`.
- **Execution Modes:** `executionMode: "guided" | "instant"` stored in `useAIChatStore` (persisted to `localStorage`). When `"guided"` and `!prefersReducedMotion`, `<AgentGhostCursor />` queries `[data-testid="<anchor>"]`, glides over 320–480ms with an eased cubic curve, triggers a subtle ring ripple, and then dispatches the typed Zustand/Router action. If the anchor is off-screen/unmounted or mode is `"instant"`, the action dispatches immediately with zero delay.

---

## 2. Chart Reading, Auto-Draw & Script Editor Execution Hooks (`apps/web`)

### 2.1 Low-Token Chart Reading & Auto-Draw Bridge (~350–500 Tokens)
- **Never send raw candle arrays (`500 × OHLCV`) to the LLM.**
- **Client-Side Pipeline (`apps/web/lib/ai-chat/chart-snapshot.ts`):**
  1. Read loaded candles from `useChartStore().chartActionsRef.current?.getSnapshot?.()` (`apps/web/components/chart/KLineChartAdapter.tsx:789-835`), which returns `bars` (up to 500 bars), `visibleTimeRange`, and active `indicators`.
  2. Run the existing 15-school client engine synchronously: `analyzeChartLocally(bars, selectedSchools, symbol, timeframe)` (`apps/web/lib/ai/structural-engine.ts:601`) — which internally invokes `runMultiSchoolConsensus()` (`apps/web/lib/ai/consensus-engine.ts:63`) and `detectLiquidityAndOrderFlow()` (`apps/web/lib/ai/liquidity-engine.ts:22`).
  3. Compress the resulting `AIAnalysisPayload` into a strict **~350–500 token `CompactChartSnapshot`**:
     ```ts
     export interface CompactChartSnapshot {
       symbol: string;
       timeframe: string;
       lastPrice: number;
       changePct24h?: number;
       bias: "bullish" | "bearish" | "neutral" | "mixed";
       confidence: number;
       trend: "bullish" | "bearish";
       topLevels: Array<{ kind: string; price: number; high?: number; low?: number; label: string }>; // max 6
       liquidity: Array<{ kind: string; price: number }>; // max 4
       consensusSummary: { bullVotes: number; bearVotes: number; neutralVotes: number };
       bullCase: { trigger: number; target: number; invalidation: number } | null;
       bearCase: { trigger: number; target: number; invalidation: number } | null;
       activeIndicators: string[]; // names only, max 6
     }
     ```
  4. **Auto-Draw Execution:** When the user asks to "analyze & draw" (or backend returns `{ type: "auto_draw_analysis" }`), invoke `buildAutoDrawingsFromAI(payload, payload.zones, useDrawingStore.getState().drawings, symbol)` (`apps/web/lib/ai/auto-draw.ts:20-266`) and commit each deduplicated drawing via `useDrawingStore.getState().addDrawing({ ...p, id: "draw-auto-..." })` (mirroring `ChartAIInspector.tsx:776-795`). All plotted levels are standard editable drawings with `source: "ai-promoted"`.
  5. **2 Educational Scenarios (Non-Advice):** The LLM receives only `CompactChartSnapshot` and returns a structured response containing:
     - **Scenario A (Bullish Educational Case)** with trigger, target zone, and invalidation anchored strictly to `CompactChartSnapshot` numbers.
     - **Scenario B (Bearish Educational Case)** with trigger, target zone, and invalidation anchored strictly to `CompactChartSnapshot` numbers.
     - Mandatory bilingual educational disclaimer (`disclaimer` field).

### 2.2 Script Editor Code Injection, Self-Healing & Execution Bridge
- **Existing Verified Primitives:**
  - Open editor: `useUIStore.getState().setScriptEditorOpen(true)` (`apps/web/lib/stores/ui-store.ts:147`).
  - Local validation: `parse(code)` (`apps/web/lib/scripting/mersadscript/parser.ts:1358`) + `check(ast)` (`apps/web/lib/scripting/mersadscript/check.ts:301`).
  - Deterministic auto-repair: `autoRepairMersadScript(code, errorMsg, language)` (`apps/web/lib/scripting/script-auto-repair.ts:344`). Note: preserves `:=`, `#` comments, `keep`/`let`, and leaves `js_wasm` untouched.
  - Execution workers: `scriptEngine.run(language, source, opts)` (`apps/web/lib/scripting/engine.ts:144-156`) dispatching to `mersadscript/worker.ts` or `quickjs/worker.ts` (`apps/web/lib/scripting/quickjs/worker.ts:1-38`, QuickJS-WASM sandbox).
  - Chart attachment: `useCustomScriptsStore.getState().addCustomScriptToChart(...)` (`apps/web/lib/stores/custom-scripts-store.ts:127`) or `ScriptEditor.tsx`'s `handleRun` (`:522`) & `handleAddToChart` (`:936`).
- **Injection & Self-Heal Flow (`apps/web/lib/ai-chat/script-injector.ts`):**
  1. If `language === "mersadscript"`, run `parse()` + `check()` locally before opening the editor.
  2. If diagnostics contain errors, run `autoRepairMersadScript(code, diagMsg, "mersadscript")` and re-check.
  3. If errors still remain, perform up to **2 silent self-heal retries** (sending only the broken snippet + exact diagnostic lines to `POST /api/v1/ai/chat` with `mode: "script_repair"`, max 600 output tokens, **without consuming extra user quota** via an internal `repair_attempt` flag capped at 2 per turn).
  4. Open `ScriptEditor` (`setScriptEditorOpen(true)`), dispatch `window.dispatchEvent(new CustomEvent("mersadx:ai-script-inject", { detail: { title, language, code, isOverlay, autoRun: true, autoAddToChart: true } }))`.
  5. `ScriptEditor.tsx` handles `mersadx:ai-script-inject` by switching language (`mersadscript` vs `js_wasm`), setting `title`/`source`/`isOverlay`, running `handleRun()`, and upon `res.ok && res.result`, invoking `handleAddToChart()`.

### 2.3 Journal Edge Coach, Alerts & Paper Order Confirmation Drafts
- **Journal Edge Coaching (Local, 0 Raw Trade Leakage):**
  - Read `useJournalStore.getState().manualEntries` + `overridesByOrderId` (`apps/web/lib/stores/journal-store.ts:37-42`) and `usePaperStore.getState().paperOrders` (`apps/web/lib/stores/paper-store.ts:13`).
  - Project unified entries via `projectJournalEntries(...)` (`apps/web/lib/trade-journal.ts:106`), compute `computeEdgeStats(normalizedTrades)` (`apps/web/lib/edge-whatif-analytics.ts:204`), and run `buildDeterministicHabitCoach(...)` (`apps/web/lib/trade-journal.ts:489`).
  - Send only a compact (~200-token) aggregated summary (win rate, profit factor, best/worst UTC hour, hold-time bucket edge, top 3 habit-coach findings) to Tier 2 when the user asks for journal coaching — or answer directly in Tier 1 for simple stat queries.
- **Alerts Draft (Confirm-Before-Commit):**
  - Never auto-create alerts silently. Render `<ConfirmationCard kind="create_alert" />` showing symbol, condition, price, and channel.
  - On user click **Confirm**, call `setPrefillSymbol(sym)`, `setPrefillAlertPrice(price)`, and `setAlertsModalOpen(true)` (`apps/web/lib/store.tsx:3320-3325`, `apps/web/lib/stores/ui-store.ts:148`), or commit directly via `addAlert(...)` after explicit confirmation.
- **Paper Order Draft (Confirm-Before-Commit):**
  - Never auto-place trades. Render `<ConfirmationCard kind="place_paper_order" />` showing symbol, side (`buy`/`sell`), notional/size, order type, SL/TP, and simulated leverage.
  - On user click **Confirm**, call `useChartStore().placePaperOrder(...)` (`apps/web/lib/store.tsx:4071`) and open `usePaperStore.getState().setPaperTerminalOpen(true)` (`apps/web/lib/stores/paper-store.ts:68`).
- **Destructive Actions (`clear_drawings`, `reset_paper_account`):**
  - Always gated behind `<ConfirmationCard kind="destructive" />` — never executed automatically by either Tier 1 or Tier 2.

---

## 3. `$0` Backend LLM Router, News/Macro Grounding & Quota Design (`apps/api`)

### 3.1 Existing Verified Backend Infrastructure
- **Free LLM Router:** `build_free_llm_router()` (`apps/api/llm.py:665-690`) chains `GroqProvider` (`apps/api/llm.py:185`, auto-discovering chat models & rotating on 404/429/503) → `GeminiFlashProvider` → `OpenRouterFreeProvider`, wrapped in `FallbackRouterProvider` (`apps/api/llm.py:585`) with 60s circuit-breaker cooldowns and `parse_llm_json()` (`apps/api/llm.py:86-119`).
- **Existing AI Endpoints:** `/api/v1/ai/chart-analyze` (`apps/api/main.py:1463`), `/api/v1/ai/generate-script` (`:1510`), `/api/v1/ai/copilot` (`:1691`), `/api/v1/ai/copilot/stream` (`:1756`), `/api/v1/ai/briefing` (`:1829`).
- **Atomic Quota & Rate Limiting:**
  - Plan limits in `PLAN_ENTITLEMENTS` (`apps/api/main.py:220-242`): `free: 10/day`, `pro: 50/day`, `premium: ∞`.
  - Sliding-window rate limiter: `check_sliding_window(AI_RATE_BUCKETS, f"ai:{user_id}", 20, 60.0, ...)` (`apps/api/main.py:1702`).
  - Atomic Postgres RPCs: `public.consume_ai_quota(p_user_id uuid)` and `public.refund_ai_quota(p_user_id uuid)` (`infra/supabase/migrations/20261211000007_security_and_hardening.sql:36-111`, hardened in `20261213000010_access_admin_and_platform_control.sql:405-487`), invoked via `reserve_ai_quota()` (`apps/api/main.py:885`) and `_refund_reserved_quota()` (`apps/api/main.py:878`) with in-memory fallback `_FALLBACK_QUOTA_USED` (`apps/api/main.py:138`).
- **News & Macro Feeds:**
  - `fetch_aggregated_news(query, asset_class, lang)` (`apps/api/news_feeds.py:863-931`) — `$0` public RSS/Atom aggregator with 5-min cache (`NEWS_CACHE_TTL = 300.0`), circuit breakers, Jaccard dedup, returning `{ articles: [{ title, source, publishedAt, summary, url, ... }] }`.
  - `market_calendar()` (`apps/api/market.py:1621-1695`) — cached weekly macro calendar (`cache_key = "macro_calendar_v1"`) returning `{ events: [{ id, currency, titleEn, titleAr, impact, dateMs, forecast, previous, actual }] }`.

### 3.2 Two-Tier `$0` Hybrid Architecture

| Tier | Execution Path | Token / Cost | Latency | Scope |
|---|---|---|---|---|
| **Tier 1: Client Local Fast-Path** | Deterministic bilingual AR/EN parser (`apps/web/lib/ai-chat/tier1-parser.ts`) | **0 LLM tokens, \$0, unlimited turns** | `< 5 ms` | Open symbol (`"افتح الذهب 4 ساعات"`, `"open BTC 1h"`), switch timeframe, navigate any route (`/screener`, `/journal`, `/tools`, `/markets`, `/docs`, `/chart`), switch theme (`dark`/`light`) or language (`ar`/`en`), toggle panels/modals/indicators/orderflow, show/hide drawings, start walkthrough tour, local journal stat lookup. |
| **Tier 2: Backend `POST /api/v1/ai/chat`** | `apps/api/ai_chat.py` → `build_free_llm_router()` (`Groq` → `Gemini Flash` → `OpenRouter Free`) | **\$0 free-tier APIs**, compact prompt (~900–1,400 input tokens, max 900 output tokens) | `0.8–2.5 s` | Multi-step reasoning, Chart Snapshot analysis + Auto-Draw + 2 Educational Scenarios, MersadScript / Pro JS (WASM) code generation & self-heal repair, News & Macro Q&A with exact date citations, Screener intent translation, Journal Edge coaching, Alert/Paper-Order draft creation. |

### 3.3 Site News & Macro Grounding Tool (Server-Side)
- When the user message matches news/macro intent (e.g., `news`, `fed`, `fomc`, `cpi`, `nfp`, `inflation`, `rate`, `أخبار`, `الفيدرالي`, `التضخم`, `الفائدة`, `الذهب`, `بيتكوين`, or `context.includeNews === true`):
  1. Server calls `fetch_aggregated_news(query=topic_or_symbol, lang=req.locale)` (`apps/api/news_feeds.py:863`) and `market_calendar()` (`apps/api/market.py:1622`) concurrently via `asyncio.gather`. Both hit existing in-memory caches (zero redundant upstream calls).
  2. Filter and rank top **6–8 items** (up to 5 news articles + up to 3 relevant macro events) formatted with exact UTC ISO dates (`YYYY-MM-DD HH:MM UTC`), `title`, `source`, `publishedAt`, `summary` (≤180 chars), and `url`.
  3. System prompt strictly enforces: *"Ground every news/macro claim ONLY in the provided `GROUNDED_ITEMS`. Cite exact `[title — source, YYYY-MM-DD]` and populate `citations[]`. If no returned item answers the question, state clearly that no recent matching release was found on MersadX feeds — never fabricate headlines, dates, or figures."*

### 3.4 Quota, Cost Protection & BYOK Compatibility
- **Tier 1 Local Commands:** Unlimited, zero server calls, zero quota deduction.
- **Tier 2 LLM Turns:** Reuses existing `reserve_ai_quota()` / `_refund_reserved_quota()` (`free: 10/day`, `pro: 50/day`, `premium: ∞`) + `check_sliding_window` (20 req/min). No new Supabase migration required.
- **Rolling Window & Token Caps:**
  - Client sends at most the **last 6 turns** (`history[-6:]`, each truncated to ≤400 chars).
  - Server enforces `max_completion_tokens <= 900` (or `1400` when `scriptPayload` is requested).
  - Compact chart snapshot capped at ~500 tokens; news/macro grounding capped at 8 items (~450 tokens).
- **Optional BYOK Hook:** Accept optional `X-MersadX-BYOK-Provider` (`groq | gemini | openrouter`) and `X-MersadX-BYOK-Key` headers (validated in-memory, never logged or persisted). When valid BYOK headers are provided, construct a request-scoped provider via `build_free_llm_router(...)` and skip platform daily quota deduction while still enforcing the 20/min anti-abuse sliding window.

### 3.5 Strict Pydantic & TypeScript Contracts (`POST /api/v1/ai/chat`)

```python
# apps/api/ai_chat.py
class ChatHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=600)

class AIChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1200)
    locale: Literal["ar", "en"] = "ar"
    route: str = Field("/chart", max_length=64)
    symbol: Optional[str] = Field(None, max_length=32)
    timeframe: Optional[str] = Field(None, max_length=8)
    history: List[ChatHistoryTurn] = Field(default_factory=list, max_length=6)
    chart_snapshot: Optional[Dict[str, Any]] = None
    journal_summary: Optional[Dict[str, Any]] = None
    mode: Literal["chat", "script_repair"] = "chat"
    repair_attempt: int = Field(0, ge=0, le=2)

class ChatCitation(BaseModel):
    title: str
    source: str
    published_at: str  # ISO-8601 UTC
    url: Optional[str] = None
    kind: Literal["news", "macro"] = "news"

class ChatAction(BaseModel):
    type: Literal[
        "navigate", "set_symbol", "set_timeframe", "set_theme", "set_locale",
        "toggle_indicator", "toggle_orderflow", "auto_draw_analysis",
        "open_script_editor", "apply_screener_filter", "start_tour",
        "draft_alert", "draft_paper_order", "request_clear_drawings"
    ]
    target_anchor: Optional[str] = None  # data-testid for AgentGhostCursor
    params: Dict[str, Any] = Field(default_factory=dict)

class ScriptPayload(BaseModel):
    title: str
    language: Literal["mersadscript", "js_wasm"] = "mersadscript"
    code: str
    overlay: bool = True
    auto_run: bool = True
    auto_add_to_chart: bool = True

class ConfirmationPayload(BaseModel):
    kind: Literal["create_alert", "place_paper_order", "destructive"]
    title_ar: str
    title_en: str
    summary_ar: str
    summary_en: str
    action: ChatAction

class AIChatResponse(BaseModel):
    reply: str
    disclaimer: Optional[str] = None
    actions: List[ChatAction] = Field(default_factory=list, max_length=6)
    citations: List[ChatCitation] = Field(default_factory=list, max_length=8)
    script_payload: Optional[ScriptPayload] = None
    confirmation_required: Optional[ConfirmationPayload] = None
    quota_remaining: int
    provider: Optional[str] = None
```

---

## 4. Safety, UX & Zero-Conflict 3-Slice Plan (F1–F3)

### 4.1 Safety & UX Guardrails
1. **Educational Non-Advice Enforcement:** Every market analysis / scenario response MUST include a bilingual educational disclaimer (`"تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول."` / `"Educational analysis only — not financial advice."`) and present **2 balanced scenarios** (Bullish & Bearish with explicit invalidation levels).
2. **Confirm-Before-Commit:** Paper orders (`placePaperOrder`), alert creation (`addAlert`), and destructive wipes (`clearDrawings`, `resetPaperAccount`) are NEVER auto-executed; they render an explicit `<ConfirmationCard />` with Confirm / Cancel buttons.
3. **Zero-Blur Canvas Rule:** `<MersadAIChat />` and `<AgentGhostCursor />` strictly forbid `backdrop-filter` and `ctx.shadowBlur` (`globals.css:407-408`).
4. **Full RTL & Accessibility:** All chat components use CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), `dir={dir}` from `useLocale()`, keyboard navigation (`Escape` closes drawer), and `prefers-reduced-motion` compliance.
5. **Zero-Overlap Extension Registry:** F1's `apps/web/lib/ai-chat/action-bus.ts` exposes `registerTier2Transport()`, `registerActionExecutor()`, and `registerChatSlot()` so F2 and F3 plug in cleanly without editing any F1 file.

### 4.2 Zero-Conflict F1–F3 File Ownership Matrix

| Slice | Scope | Files Created / Modified | Overlap Check |
|---|---|---|---|
| **F1** | Persistent Bilingual Chat Shell (`Ctrl+Shift+K` / `Alt+M` + floating orb), `<AgentGhostCursor />` animator (`Instant` vs `Guided`, `prefers-reduced-motion`), Typed Global Action Bus + Extension Registry, Tier 1 (0-token AR/EN) Local Command Parser + Unit Tests | **New:**<br>`apps/web/lib/stores/ai-chat-store.ts`<br>`apps/web/lib/ai-chat/types.ts`<br>`apps/web/lib/ai-chat/action-bus.ts`<br>`apps/web/lib/ai-chat/tier1-parser.ts`<br>`apps/web/components/ai-chat/MersadAIChat.tsx`<br>`apps/web/components/ai-chat/AgentGhostCursor.tsx`<br>`apps/web/components/ai-chat/GlobalAIChatMount.tsx`<br>`apps/web/lib/ai-chat/__tests__/tier1-parser.test.ts`<br>`apps/web/lib/ai-chat/__tests__/action-bus.test.ts`<br>**Edit:**<br>`apps/web/app/layout.tsx`<br>`apps/web/components/layout/TopBar.tsx` (testids only)<br>`apps/web/components/layout/RightRail.tsx` (testids only)<br>`apps/web/components/chart/DrawingRail.tsx` (testids only) | **0 overlaps** with F2 & F3 |
| **F2** | Backend `POST /api/v1/ai/chat` (`$0` Free LLM Router + Strict JSON Action Schema + Site News/Macro Grounding + Quotas + BYOK hook), Client Tier-2 Transport, Chart Snapshot + `buildAutoDrawingsFromAI` + 2 Educational Scenarios, ScriptEditor Code Injection + `parse`/`check`/`autoRepairMersadScript` (≤2 self-heal retries) + Run/Add to Chart, News Citation Cards + Pytest & Vitest | **New:**<br>`apps/api/ai_chat.py`<br>`apps/api/tests/test_ai_chat.py`<br>`apps/web/lib/ai-chat/chart-snapshot.ts`<br>`apps/web/lib/ai-chat/script-injector.ts`<br>`apps/web/lib/ai-chat/tier2-client.ts`<br>`apps/web/components/ai-chat/NewsCitationCard.tsx`<br>`apps/web/lib/ai-chat/__tests__/chart-snapshot.test.ts`<br>`apps/web/lib/ai-chat/__tests__/script-injector.test.ts`<br>**Edit:**<br>`apps/api/main.py` (`include_router`)<br>`apps/web/components/scripting/ScriptEditor.tsx` (`mersadx:ai-script-inject` listener + testids) | **0 overlaps** with F1 & F3 |
| **F3** | Screener Filter Bridge, Journal Edge Coach (`computeEdgeStats` + `buildDeterministicHabitCoach`), Alert & Paper Order Confirmation Cards, Interactive Feature Walkthrough Tours, Free Browser Voice Input (`SpeechRecognition` AR/EN), and E2E Verification Tests | **New:**<br>`apps/web/lib/ai-chat/journal-coach.ts`<br>`apps/web/lib/ai-chat/screener-bridge.ts`<br>`apps/web/lib/ai-chat/f3-extensions.ts`<br>`apps/web/components/ai-chat/ConfirmationCard.tsx`<br>`apps/web/components/ai-chat/WalkthroughTour.tsx`<br>`apps/web/components/ai-chat/VoiceInputButton.tsx`<br>`apps/web/lib/ai-chat/__tests__/journal-coach.test.ts`<br>`apps/web/e2e/ai-chat-copilot.spec.ts`<br>**Edit:**<br>`apps/web/app/screener/page.tsx` (`mersadx:screener-apply-filter` listener) | **0 overlaps** with F1 & F2 |

### 4.3 Verification Gates per Slice
- **F1:** `vitest` passes `tier1-parser.test.ts` (AR/EN symbol/timeframe/route/theme/locale/indicator parsing, 0 network calls) and `action-bus.test.ts` (guided vs instant cursor dispatch, reduced-motion fallback); `tsc --noEmit` green.
- **F2:** `pytest apps/api/tests/test_ai_chat.py` passes (mocked free LLM router, news/macro date grounding, quota reserve/refund on error, BYOK header bypass); `vitest` passes `chart-snapshot.test.ts` (≤500 token budget, `buildAutoDrawingsFromAI` dedup) and `script-injector.test.ts` (`parse`+`check`+`autoRepairMersadScript` self-heal cap at 2 retries).
- **F3:** `vitest` passes `journal-coach.test.ts`; Playwright `ai-chat-copilot.spec.ts` verifies persistent chat across `/chart` → `/screener` → `/journal`, confirm-before-commit on Alert/Paper Order cards, RTL layout, zero `backdrop-filter` over canvas, and mocked `SpeechRecognition` voice input.
