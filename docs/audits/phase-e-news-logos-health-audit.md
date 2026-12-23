# Phase E Platform Quality & Launch-Readiness Audit

**Date:** 2026-12-24  
**Mode:** Strict Read-Only Code-Verified Audit (no edits to `apps/` or `README.md`)  
**Scope:** `apps/web`, `apps/api`, `packages/shared`, and root/repo documentation across 4 areas:
1. News Pipeline, Financial Arabic Translation & RTL News Panel Clipping
2. Universal Original Coin & Asset Logo Coverage
3. Full Platform Bug, Wiring, RTL/Contrast & Test Stability Sweep
4. Intro / Landing Screen, Onboarding, `/docs` & GitHub `README.md` Sync

---

## 1. News Pipeline & Financial Arabic Translation Quality

### 1.1 Exact Root Causes

#### A. Exclusive `Yahoo Finance` Fallback & Equity Leakage into Crypto Charts
1. **Missing `asset_class` contract (`apps/api/market.py:1368-1384`):** `GET /api/v1/market/news` only accepts `q: str` and `lang: str`. There is no `asset_class` parameter, no source selector, and no post-fetch relevance or deduplication pass.
2. **Mixed default ticker list (`apps/api/market.py:1276-1296`):** `_to_yahoo_news_tickers()` strips tags/prefixes and maps `*USDT` or 10 hardcoded coins to `{BASE}-USD`, but falls back to `"BTC-USD,ETH-USD,EURUSD=X,GC=F,^GSPC"` (`L1279, L1285, L1296`) whenever `query` is empty (e.g. `apps/web/app/markets/page.tsx:98`) or contains index tokens (`TOTAL`, `BTC.D`, `USDT.D`, `OTHERS`).
3. **Single-source Yahoo RSS & dead Google News fallback (`apps/api/market.py:1299-1360`):**
   - `fetch_market_news()` calls only `https://feeds.finance.yahoo.com/rss/2.0/headline?s={yahoo_syms}&region=US&lang=en-US` (`L1308-1330`).
   - Yahoo RSS `<item>` nodes omit `<source>`, so `(item.findtext("source") or "Yahoo Finance").strip()` (`L1326`) labels every card `"Yahoo Finance"`.
   - The Google News RSS block (`L1332-1355`) is gated by `if not articles:`, making it effectively dead code because Yahoo almost always returns 14 items.
   - Yahoo's `BTC-USD` feed syndicates broad equity/options articles (MSTR, COIN, NVDA, S&P 500, earnings) tagged with `BTC-USD` as a secondary ticker. Because `fetch_market_news` applies zero asset-class or keyword relevance filtering and zero deduplication, unrelated equity headlines bleed directly into crypto charts.
   - `<description>` is never extracted into `summary` (`L1317-1330`).
4. **Next.js fallback route mirrors the same defect (`apps/web/app/api/market/news/route.ts:18-53`):** Called by `fetchMarketNewsPayload` (`apps/web/lib/market-data.ts:431-440`) on FastAPI failure/empty payload; calls only Yahoo Finance RSS, hardcodes `"Yahoo Finance"`, does no filtering, and sets `translated: false` (`market-data.ts:437-438`).
5. **Frontend omits asset class & raw-passes workspace symbols (`apps/web/components/layout/NewsRailTab.tsx:52-58`):** Passes `activeSymbol || "BTCUSDT"` without stripping `#tags` or exchange prefixes (`BINANCE:`) and without passing `detectAssetClass(activeSymbol)`.

#### B. Literal / Awkward Arabic Translations (`"قصة إظهار"`, `"انتهاء خيارات"`)
1. **Translation architecture (`apps/api/news_translate.py:1-125`):** Invoked from `apps/api/market.py:1376-1384` when `lang == "ar"`. Uses `build_free_llm_router()` (`apps/api/llm.py:669-690`: Groq → Gemini Flash → OpenRouter Free), with an ephemeral process-local dict `_cache` (`TTL = 6h`, `MAX_CACHE = 2000`, `sha1(title + "\n" + summary)`) and single-batch `MAX_BATCH = 14` (`temperature=0.1`).
2. **Bare 3-sentence prompt with zero financial glossary (`apps/api/news_translate.py:22-27`):** No Arabic financial terminology glossary, no idiomatic style guidelines, and no few-shot examples. Small free LLMs translate financial compounds word-for-word (`"options expiry"` → `"انتهاء خيارات"`, `"Show Story"` → `"قصة إظهار"`).
3. **No RSS boilerplate pre-cleaning:** Prefixes/suffixes like `"Show Story"`, `"WATCH:"`, `"LIVE:"`, `"- Yahoo Finance"`, `"| Reuters"` are sent raw to the LLM and translated literally.
4. **No post-validation or deterministic glossary pass (`apps/api/news_translate.py:109-119`):** Unlike macro events (`_translate_macro_title_ar` at `apps/api/market.py:1616`), news translation only checks `if not t_ar: continue` with no calque guard.

#### C. RTL News Panel Floating Element Clip (`إجر...`) & Overlay Collisions
1. **Chart Y-axis Quick-Action (`إجراء سريع عند ...`) dropdown clipping (`apps/web/components/chart/KLineChartAdapter.tsx:5477-5505`):**
   - Line `5494` renders the `+` quick-action button with `title={tx(\`إجراء سريع عند ${hoverAxis.price}\`, ...)}` positioned at `right: canvasPalette.yAxisWidth + 2` inside `<main dir="rtl">` (`apps/web/app/chart/page.tsx:1149-1150`) — directly against the left edge of the right-docked News panel.
   - Its dropdown (`L5500-5502`) uses logical `end-0`, which in `dir="rtl"` resolves to `left: 0` and expands rightwards into the News panel's left border where `<main className="overflow-hidden">` clips it.
2. **`OnboardingChecklist` collides directly over the RTL News panel (`apps/web/components/chart/OnboardingChecklist.tsx:127-131`):**
   - Uses `<div dir={dir} className="fixed bottom-12 start-14 z-30 w-64 ...">`. With `lockTerminalRails=true` (`apps/web/lib/store.tsx:285`) and `dir="rtl"`, logical `start-14` resolves to `right: 56px` (`right: 56px..312px`), sitting directly on top of the right-docked News panel (`right: 48px..324px`).
3. **`RightRail` overflow popover opens on the opposite viewport edge in RTL (`apps/web/components/layout/RightRail.tsx:681-686`):**
   - Uses `dir={dir}` + `isStartDocked ? "start-14" : "end-14"`. When `lockTerminalRails=true` and `dir="rtl"`, `isStartDocked` is `false`, so `end-14` resolves to `left: 56px` instead of `right: 56px`.
4. **Bidi & truncation defects in `NewsRailTab.tsx` (`apps/web/components/layout/NewsRailTab.tsx:153-163`):**
   - Line `159`: `dir={newsLang === "ar" && art.titleAr ? "rtl" : undefined}` leaves untranslated English headlines inheriting `dir="rtl"` from `<aside>`, scrambling tickers/punctuation. Must explicitly set `"ltr"`.
   - Line `154`: Source `<span className="inline-flex items-center gap-1 text-accent truncate">` lacks `min-w-0` in the flex row, risking clipping at `RIGHT_RAIL_MIN_WIDTH = 220px`.

### 1.2 $0-Cost Architecture Upgrade Design (Slice E1)
1. **Multi-Source Free RSS/JSON Aggregator (`apps/api/news_feeds.py`):**
   - **Crypto (EN):** CoinDesk RSS, Cointelegraph RSS, Decrypt RSS, The Block RSS, CryptoPanic public RSS/feed.
   - **Crypto / Finance Native Arabic (AR mode, zero translation latency & 100% natural phrasing):** Cointelegraph Arabic RSS (`ar.cointelegraph.com/rss`), Investing.com Arabic RSS, Asharq Business / Al Arabiya Economy RSS (with strict timeout & per-feed circuit breaker).
   - **FX / Commodities / Macro (EN):** FXStreet RSS, Investing.com Commodities/Forex RSS, MarketWatch Top Stories RSS.
   - **Equities (US / Tadawul / EGX):** Yahoo Finance RSS (scoped strictly to `asset_class in {"us", "sa", "eg", "index"}`), Mubasher / Argaam RSS for `.SR`/`.CA` in AR mode.
2. **Strict Asset-Class & Symbol Relevance Filter:**
   - Accept `asset_class` (`crypto | forex | metals | us | sa | eg | index`) on `GET /api/v1/market/news` and Next.js `/api/market/news`.
   - In `crypto` mode: route exclusively to crypto-native feeds + symbol-matched items; reject equity/earnings/options-expiry articles unless they explicitly mention the target coin or crypto keywords (`BTC`, `Bitcoin`, `ETH`, `ETF`, `SEC`, `DeFi`, `exchange`, etc.).
3. **Headline Sanitization & Deduplication:**
   - Strip boilerplate (`Show Story`, `WATCH:`, `LIVE:`, `UPDATE 1-`, trailing `- Yahoo Finance` / `| Reuters`) before caching/translating.
   - Deduplicate via normalized token Jaccard similarity (`>= 0.72`) and canonical URL, preserving the highest-priority source attribution.
4. **Financial-Glossary-Enhanced Cached Translation (`apps/api/news_translate.py`):**
   - Native AR feeds bypass LLM translation entirely (`titleAr = title`, `translated = True`, `nativeAr = True`).
   - For EN→AR headlines: inject a curated 40+ term Arabic financial glossary into `_SYSTEM` (e.g., `options expiry` → `انتهاء صلاحية عقود الخيارات`, `short squeeze` → `ضغط البيع على المكشوف`, `funding rate` → `معدل التمويل`, `open interest` → `الفائدة المفتوحة`, `spot ETF` → `صندوق مؤشر فوري`, `liquidation` → `تصفية المراكز`, `halving` → `التنصيف`, `rally` → `ارتفاع قوي`, `pullback` → `تراجع تصحيحي`, `hawkish/dovish` → `متشدد/متساهل نقدياً`), add 3 few-shot financial examples, apply deterministic post-regex calque guard, and support multi-batch chunking (`<= 14` per call).
5. **RTL Clipping & Positioning Fixes:**
   - `KLineChartAdapter.tsx:5500-5502`: Use physical `left-0` / `right-0` based on `priceAxisPosition` so the quick-action menu always opens inward into the chart canvas.
   - `OnboardingChecklist.tsx:127`: Anchor using visual rail side (`left-14` when `DrawingRail` is visually left) instead of logical `start-14`.
   - `RightRail.tsx:683`: Anchor `rail-overflow-popover` via `isVisuallyRight ? "right-14" : "left-14"`.
   - `NewsRailTab.tsx:154,159`: Explicit `dir="ltr"` for untranslated English titles and `min-w-0` on source badges.

---

## 2. Universal Original Coin & Asset Logo Coverage

### 2.1 Exact Root Causes
1. **Stale 2-URL Crypto CDN Cascade (`packages/shared/src/assets.ts:620-628`):**
   - Crypto icons only try `assets.coincap.io/assets/icons/${symLow}@2x.png` followed by `spothq/cryptocurrency-icons` (~450 frozen ~2021 coins). Almost all post-2022 tokens (SUI, PEPE, WIF, BONK, SEI, TIA, ARB, OP, JUP, ENA, ONDO, TAO, HYPE, TRUMP, PENGU, TON, APT, STRK, ZK, PENDLE, WLD, PYTH, VIRTUAL, etc.) 404 on both and fall back to a 3-letter monogram.
   - `apps/api/market.py:2032` already fetches CoinGecko `coins/markets` for `/heatmap` — whose payload includes `image` (`https://coin-images.coingecko.com/...`) — and currently **discards** it.
2. **Symbol Normalization Gaps (`packages/shared/src/assets.ts:181-295, 557-630`):**
   - **Perpetual `.P` suffix:** `parseSymbolDescriptor` does not strip `.P` (`BTCUSDT.P` / `BINANCE:SOLUSDT.P` leaves `base = "BTCUSDT.P"`, misclassifies unprefixed `BTCUSDT.P` as `"us"` stock).
   - **Multiplier prefixes:** `1000PEPE`, `1000SHIB`, `1000BONK`, `1000FLOKI`, `1000SATS`, `1000000MOG`, `1MBABYDOGE` keep their numeric prefix and request `1000pepe@2x.png` (404) instead of `pepe`.
   - **3-part swap suffixes:** `splitBaseQuotePair` (`L181-186`) only splits `parts.length === 2`, failing on `OKX:BTC-USDT-SWAP` or `ETH-USDT-PERP` (backend `apps/api/crypto_providers.py:124-126` handles `>= 3`, frontend does not).
   - **`CG:` / `GT:` & ephemeral `logoUrl`:** Only `SymbolSearchModal.tsx:636, 707` passes `logoUrl` to `<AssetIcon />`. Once selected into Watchlist/TopBar/Chart, `logoUrl` is lost; `CG:bitcoin` requests `bitcoin@2x.png` (404) and `GT:solana/0x...` requests `solana0x...@2x.png` (404).
   - **Un-suffixed FX & Spot Metals:** `EURUSD`, `FX:EURUSD`, `XAUUSD`, `XAGUSD`, `USOIL`, `UKOIL` fall through `detectAssetClass` (`L304-314`) as `"us"` stocks instead of `forex` / `metals`.
   - **Indices:** `INDEX_TO_COUNTRY_ISO2` (`L535-547`) only maps 11 indices; missing `^TASI.SR`, `^STOXX50E`, `^HSI`, `SPX`, `NDX`, `DJI`, `DXY`.
3. **Forex Dual-Flag Error Bug (`apps/web/components/ui/AssetIcon.tsx:84-124`):** If one flag errors, `setAttemptIdx(2)` drops both flags, and initial `FAILED_LOGO_URLS` checks can advance `attemptIdx` to `1` while still rendering `urls[0]` and `urls[1]`.
4. **7 Symbol Surfaces Missing `<AssetIcon />` Completely:**
   - `apps/web/components/chart/ChartFloatingPip.tsx:405-412`
   - `apps/web/components/journal/JournalFullView.tsx:408`
   - `apps/web/components/chart/PaperTradingPanel.tsx:1192, 1325, 1505, 1792`
   - `apps/web/components/layout/AlertsRailTab.tsx:141`
   - `apps/web/components/layout/AIHistoryRailTab.tsx:123`
   - `apps/web/components/markets/CryptoDominanceCard.tsx:124, 212`
   - `apps/web/components/chart/OrderBookTape.tsx` (pair header)

### 2.2 $0-Cost Multi-Tier Logo Pipeline Design (Slice E2)
1. **Universal Symbol Normalization (`packages/shared/src/assets.ts`):**
   - Strip `#tags`, exchange prefixes (`BINANCE:`, `MEXC:`, `BYBIT:`, `OKX:`, `GATE:`, `FX:`, `OANDA:`), perpetual suffixes (`.P`, `-SWAP`, `-PERP`, `_PERP`), and quote currencies (`USDT`, `USDC`, `USD`, `FDUSD`, `BUSD`).
   - Compute `iconTicker` by stripping leading multiplier prefixes `^(1000000|10000|1000|1M)` for crypto icon lookups while preserving display symbol.
   - Recognize standard 6-letter FX pairs (`EURUSD`, `GBPUSD`, etc.) and spot commodities (`XAUUSD`, `XAGUSD`, `XPTUSD`, `USOIL`, `UKOIL`).
2. **Daily Server-Cached Logo Manifest (`apps/api/logo_manifest.py`, new router mounted in `apps/api/main.py`):**
   - `GET /api/v1/market/logo-manifest`: fetches top ~750–1,000 coins from CoinGecko `/api/v3/coins/markets` (3–4 pages, spaced with backoff, 1x per 24h) + CoinPaprika fallback, returning a compact `{ updatedAt, tickers: { "BTC": "https://coin-images.coingecko.com/...", ... }, ids: { "bitcoin": "..." } }` (~120 KB JSON, cached 24h in memory with stale-while-revalidate fallback so CoinGecko rate limits never break clients).
   - `apps/api/crypto_providers.py`: enrich Binance/MEXC/Bybit/OKX/Gate catalog search hits from the manifest and strip `.P`.
3. **Client Singleton + Runtime Registry (`apps/web/lib/logo-manifest.ts`):**
   - Fetches `/api/v1/market/logo-manifest` once per 24h (persisted in `localStorage` with TTL).
   - Exposes `registerRuntimeLogoUrl(symbol, url)` called by `SymbolSearchModal.tsx` when `CG:` / `GT:` / search results return a `logoUrl`, so Watchlist/TopBar/Chart retain the original logo immediately.
4. **Ordered Multi-CDN Cascade in `getAssetIconSpec` + `AssetIcon.tsx`:**
   - Tier 1: Explicit `overrideLogoUrl` or runtime-registered `CG:`/`GT:` URL
   - Tier 2: Daily server manifest URL (`coin-images.coingecko.com/...`)
   - Tier 3: `https://assets.coincap.io/assets/icons/${ticker}@2x.png`
   - Tier 4: `https://cdn.jsdelivr.net/gh/atomiclabs/cryptocurrency-icons@master/128/color/${ticker}.png` (or `spothq/cryptocurrency-icons` SVG)
   - Tier 5: Clean deterministic monogram badge (`getAssetBadgeInfo`).
   - Wire `<AssetIcon />` across all 7 missing surfaces (`ChartFloatingPip`, `JournalFullView`, `PaperTradingPanel`, `AlertsRailTab`, `AIHistoryRailTab`, `CryptoDominanceCard`, `OrderBookTape`).

---

## 3. Full Platform Bug, Wiring, RTL & Test Health Sweep

Audit verified **0 P0** blockers (no `onClick={() => {}}`, no `href="#"`, no `TODO/FIXME/HACK`, no stubbed `501` endpoints, and all `/docs` public assets exist). Concrete **P1** and **P2** defects found:

| Severity | Area | Exact File & Line | Verified Issue / Defect |
| :--- | :--- | :--- | :--- |
| **P1** | Admin Mutations | `apps/web/components/admin/AdminModerationTabs.tsx:117-121, 154-157, 195-200, 213-216, 292-297, 332-335` | 6 inline `async` `apiFetch` handlers lack `try/catch` (unhandled promise rejections, no error UI) and destructive DELETEs lack confirmation guards. |
| **P1** | Admin Mutations | `apps/web/components/admin/AdminAlertsTicketsTabs.tsx:104-110, 245-251, 278-284, 292-298` | 4 inline `async` `apiFetch` handlers lack `try/catch` and `setError` feedback. |
| **P1** | RTL / Viewport Clip | `apps/web/components/layout/TopBar.tsx:1119-1121, 1255-1257, 1369-1371, 1390, 1500-1502, 1592-1594, 1613` | `aiMenuOpen` (`w-72`, 288px) clamps to `innerWidth - 256` (clips 32px off-screen); `moreTopOpen` (`w-60`) has 0px margin; all 5 fixed portals align via LTR `rect.left` instead of `rect.right - width` in RTL. |
| **P1** | RTL Popover Flip | `apps/web/components/layout/RightRail.tsx:681-686` | `rail-overflow-popover` uses logical `start-14`/`end-14` inside `dir="rtl"`, jumping to the left viewport edge when `lockTerminalRails=true` keeps the rail on the right. |
| **P1** | RTL News Clip | `apps/web/components/chart/KLineChartAdapter.tsx:5477-5505` | Y-axis quick-action (`إجراء سريع عند ...`) dropdown uses `end-0` under `<main dir="rtl">`, expanding rightwards into the News panel's left border and clipping. |
| **P1** | RTL News Overlap | `apps/web/components/chart/OnboardingChecklist.tsx:127-131` | `fixed bottom-12 start-14` resolves to `right: 56px` in `dir="rtl"`, floating directly over the right-docked News panel when `lockTerminalRails=true`. |
| **P1** | Light-Mode Contrast | `apps/web/components/tools/GlobalSessionsClock.tsx:218` | `text-white` session labels render over full-width `bg-border/30` light-gray track (unreadable in light mode). |
| **P1** | Light-Mode Contrast | `apps/web/app/screener/page.tsx:1513`, `apps/web/components/chart/DrawingRail.tsx:748`, `apps/web/components/chart/KLineChartAdapter.tsx:5202, 5209`, `apps/web/components/admin/AdminModerationTabs.tsx:98,109,112,299`, `apps/web/components/admin/AdminUsersInvitesTabs.tsx:202,296` | Bare `text-amber-300` without `dark:` variant fails WCAG contrast on light surfaces (needs `text-amber-700 dark:text-amber-300`). |
| **P1** | Flaky / Slow E2E | `apps/web/tests/chart.spec.ts:13-205` | 20 hardcoded `waitForTimeout(300..3000)` calls (~39.3s dead sleep), 10 silent-pass `if (count > 0)` guards, late `page.on("pageerror")` listeners registered after click (`L145, L175`), and unmocked live Binance network calls. |
| **P2** | AR Localization | `apps/web/components/admin/AdminModerationTabs.tsx:140-305`, `AdminAlertsTicketsTabs.tsx:128,254-258,325`, `AdminUsersInvitesTabs.tsx:138-153` | Hardcoded English table headers, `<option>` labels, and empty-state strings in Arabic mode. |
| **P2** | AR Tooltips & A11y | `apps/web/components/markets/MacroGaugesStrip.tsx:140-186`, `apps/web/app/chart/page.tsx:1397`, `apps/web/components/layout/TopBar.tsx:760-1765` | Hardcoded English `title` tooltips and `aria-label`s in Arabic mode. |
| **P2** | Native Confirm | `apps/web/components/admin/AdminUsersInvitesTabs.tsx:102-109` | Uses blocking browser `window.confirm()` instead of themed in-app confirm dialog. |
| **P2** | Silent Fetch Catch | `apps/web/app/ideas/page.tsx:72`, `apps/web/components/chart/SymbolSearchModal.tsx:150` | Swallows quote/search fetch errors silently without toast or retry indicator. |
| **P2** | Routing Consistency | `apps/web/app/admin/page.tsx:135` | Redirects non-admins to `/intro` instead of canonical `/`. |
| **P2** | Light-Mode Badges | `apps/web/components/journal/HabitCoachPanel.tsx:74-79`, `JournalFullView.tsx:451,459`, `PropChallengeSimulator.tsx:369`, `apps/web/app/screener/page.tsx:116,146` | Bare `text-*-400` badges have low contrast in light mode. |
| **P2** | Silent Backend Except | `apps/api/alerts_worker.py:897,910,998,1256,1339,1350,1881` | Bare `except Exception: pass` hides upstream diagnostics (needs `logger.debug`). |

---

## 4. Intro / Landing Screen, Onboarding, `/docs` & GitHub `README.md` Sync

### 4.1 Verified Codebase Truth vs. Stale Claims

| Metric / Capability | Verified Codebase Truth | Stale / Missing Locations |
| :--- | :--- | :--- |
| **Automated Tests** | **71 test files / 574+ tests** (`472` Vitest across 66 files + `89` Pytest across 4 files + `13` Playwright E2E) | Omitted from `README.md` and landing; `README.md:84` only lists `test_api.py`. |
| **Built-in Indicators** | **63** (`INDICATOR_DEFS` in `apps/web/lib/indicators.ts`) | `README.md:11,72`, `IntroShowcase.tsx:534`, `features/page.tsx:48,52` claim **66 / 66+**. |
| **Chart Types** | **22** (`ChartType` in `apps/web/lib/stores/market-store.ts:5-27`) | `README.md:11`, `features/page.tsx:21` claim **20**. |
| **Drawing Tools** | **50** (`DRAWING_CATEGORIES` in `apps/web/lib/drawing-catalog.ts`) | `features/page.tsx:38` claims **38+**. |
| **AI Analysis Schools** | **15** (`SELECTABLE_SCHOOLS` in `apps/web/lib/ai/types.ts:24-40`) + 1-Click Auto-Draw (`auto-draw.ts`) | `README.md:13` lists only 4 schools (`SMC, ICT, S/R, Fibonacci`) and omits 1-Click Auto-Draw; `IntroShowcase.tsx` omits 1-Click Auto-Draw. |
| **Supabase Migrations** | **13** (`0001..0013` in `infra/supabase/migrations/`), deployed via Python `apps/api/migrator.py` (`.github/workflows/deploy-supabase.yml:39-57`) | `README.md:89` says `0001..0006`; `README.md:143-151` lists `0001..0008` and wrongly claims `supabase db push`. |
| **Live Routes** | Includes `/tools`, `/journal`, `/portfolio`, `/ideas`, `/symbols/[symbol]`, `/offline`; `/changelog` has `v2.5` & `v2.4` | `README.md:8-29` omits all 6 routes and falsely calls `/changelog` `(currently cleared/empty)`. |
| **State & Data Layer** | **Zustand 5** (`apps/web/lib/stores/*.ts`) + **TanStack Query 5** + keyless multi-exchange waterfall (Binance, MEXC, Bybit, OKX, Gate.io, CoinGecko, GeckoTerminal) + Tadawul `.SR` / EGX `.CA` | `README.md:36,44,159-166` omits Zustand 5, React Query, multi-exchange waterfall, and Tadawul/EGX. |
| **Phase A–D Capabilities** | All 11 implemented: (1) Footprint `avg_size` + historical `aggTrades` lookback, (2) Volume Bubbles, (3) Trade Relay + JSON Webhooks, (4) 10/10 `/tools` Hub + Global Sessions Clock, (5) Edge Stats + What-If Simulator, (6) Prop Firm Monte Carlo, (7) Document PiP, (8) Gapless Wake-Up, (9) TV `.txt` Watchlist & Pine Importers, (10) MersadScript Auto-Repair + Pro JS WASM, (11) 15-School AI Consensus + 1-Click Auto-Draw | Missing from `README.md:51-59` (stuck at `v0.10.0–v1.0.0`), mostly absent from `IntroShowcase.tsx`, `features/page.tsx`, and `/docs`. |
| **Landing AR/EN Parity & Links** | `IntroShowcase.tsx:725-734, 937-940, 981` have English-only chips in AR; `L788-790` has asymmetric AR vs EN copy; `L967` Card 6 ("Alerts, Voice Rooms & 2FA") links to `/store`. `MarketingFooter.tsx` omits `/tools` and `/journal`. | Needs bilingual parity cleanup & accurate routing in E4. |
| **`/docs` Scope** | `apps/web/app/docs/page.tsx` covers only MersadScript DSL & Pro JS WASM; `docs.json` meanings/categories are English-only; omits Platform Guides, Auto-Repair, and Pine Importer. | Add bilingual Platform & Phase A–D Quick Reference section in E4. |

---

## 5. Zero-Conflict 4-Slice Execution Plan (E1–E4)

All 4 slices are engineered with **strictly disjoint file ownership** (`E1 ∩ E2 = E1 ∩ E3 = E1 ∩ E4 = E2 ∩ E3 = E2 ∩ E4 = E3 ∩ E4 = ∅`) so they can be executed sequentially or in parallel with zero merge conflicts.

| Slice | Scope | Exact Files Touched | Zero-Overlap Verified |
| :--- | :--- | :--- | :--- |
| **E1** | Multi-Source News Aggregator (EN + native AR RSS), Asset-Class Filtering, Deduplication, Financial-Glossary AR Translation & RTL News Clip/Overlap Fix | `apps/api/news_feeds.py` *(new)*, `apps/api/market.py`, `apps/api/news_translate.py`, `apps/api/tests/test_news_pipeline.py` *(new)*, `apps/web/app/api/market/news/route.ts`, `apps/web/lib/market-data.ts`, `apps/web/components/layout/NewsRailTab.tsx`, `apps/web/app/markets/page.tsx`, `apps/web/components/chart/KLineChartAdapter.tsx`, `apps/web/components/layout/RightRail.tsx`, `apps/web/components/chart/OnboardingChecklist.tsx`, `apps/web/tests/rail-tabs-and-inputs.test.tsx` | **YES** (0 shared files with E2/E3/E4) |
| **E2** | Universal Original Coin & Asset Logo Pipeline (24h Server Manifest, Symbol Normalization for `.P`/`1000*`/`-SWAP`/`FX`/`XAUUSD`, Multi-CDN Cascade, Runtime `CG:`/`GT:` Registry & 7 Missing Surfaces) | `apps/api/logo_manifest.py` *(new)*, `apps/api/main.py`, `apps/api/crypto_providers.py`, `apps/api/tests/test_logo_manifest.py` *(new)*, `packages/shared/src/assets.ts`, `apps/web/lib/logo-manifest.ts` *(new)*, `apps/web/components/ui/AssetIcon.tsx`, `apps/web/components/chart/SymbolSearchModal.tsx`, `apps/web/components/chart/ChartFloatingPip.tsx`, `apps/web/components/journal/JournalFullView.tsx`, `apps/web/components/chart/PaperTradingPanel.tsx`, `apps/web/components/layout/AlertsRailTab.tsx`, `apps/web/components/layout/AIHistoryRailTab.tsx`, `apps/web/components/markets/CryptoDominanceCard.tsx`, `apps/web/components/chart/OrderBookTape.tsx`, `apps/web/tests/ai-elliott-logos.test.tsx`, `apps/web/tests/assets.test.ts` | **YES** (0 shared files with E1/E3/E4) |
| **E3** | Platform Bug Fixes, Admin Error Handling & Confirm Dialogs, TopBar RTL/Viewport Clamping, Light-Mode Contrast Fixes, AR Tooltips & Playwright Flake Elimination | `apps/web/components/layout/TopBar.tsx`, `apps/web/components/admin/AdminModerationTabs.tsx`, `apps/web/components/admin/AdminAlertsTicketsTabs.tsx`, `apps/web/components/admin/AdminUsersInvitesTabs.tsx`, `apps/web/app/admin/page.tsx`, `apps/web/components/tools/GlobalSessionsClock.tsx`, `apps/web/app/screener/page.tsx`, `apps/web/components/chart/DrawingRail.tsx`, `apps/web/components/journal/HabitCoachPanel.tsx`, `apps/web/components/challenges/PropChallengeSimulator.tsx`, `apps/web/app/ideas/page.tsx`, `apps/web/components/markets/MacroGaugesStrip.tsx`, `apps/web/app/chart/page.tsx`, `apps/api/alerts_worker.py`, `apps/web/tests/chart.spec.ts` | **YES** (0 shared files with E1/E2/E4) |
| **E4** | Bilingual Intro / Landing Screen Phase A–D Refresh, `/features` & `/docs` Sync, Footer Discoverability & Full GitHub `README.md` Overhaul | `README.md`, `apps/web/components/intro/IntroShowcase.tsx`, `apps/web/app/features/page.tsx`, `apps/web/app/docs/page.tsx`, `apps/web/components/layout/MarketingFooter.tsx`, `apps/web/app/changelog/page.tsx`, `apps/web/tests/hardening-and-intro.test.tsx` | **YES** (0 shared files with E1/E2/E3) |

### Key Separation Decisions Ensuring Zero Conflict
- **Backend split (`market.py` vs `logo_manifest.py`):** E1 owns `apps/api/market.py` + `apps/api/news_feeds.py`; E2 introduces a standalone `apps/api/logo_manifest.py` router mounted in `apps/api/main.py` so E1 and E2 never touch the same backend file.
- **Chart/Rail RTL ownership:** E1 owns `KLineChartAdapter.tsx`, `RightRail.tsx`, and `OnboardingChecklist.tsx` (fixing all RTL News clipping/overlap + the 2-line `KLineChartAdapter.tsx` amber contrast); E3 owns `TopBar.tsx` and `DrawingRail.tsx`.
- **Search & Journal ownership:** E2 owns `SymbolSearchModal.tsx` (logo registry + search error feedback) and `JournalFullView.tsx` (`<AssetIcon />` + light-mode badge contrast).
- **Isolated test suites:** E1 adds `test_news_pipeline.py` + updates `rail-tabs-and-inputs.test.tsx`; E2 adds `test_logo_manifest.py` + updates `ai-elliott-logos.test.tsx` / `assets.test.ts`; E3 stabilizes `chart.spec.ts`; E4 updates `hardening-and-intro.test.tsx`.
