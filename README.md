# MersadX (مرصاد إكس) — Arabic-First Crypto Charting Workbench

**MersadX** is a bilingual (Arabic-first RTL / English LTR), zero-cost-infrastructure multi-asset crypto charting, technical analysis, and market intelligence web platform. All market data is consumed live directly from **Binance Vision** — no mock data, no backend market-data costs.

## Live Routes

| Route | Purpose |
| :--- | :--- |
| `/` | Landing |
| `/intro` | Landing page & value proposition |
| `/chart` | Main KLineChart v10 workbench (20 chart types, 21 timeframes, 66+ quant indicators w/ 34 candle patterns, 6 Pivot types R1-R5, letter TPO & lower-TF Footprint, `1x1`–`4x2` 8-pane splits, Replay `1x–100x`, Paper Trading terminal, grouped pro drawing rail, Compare) |
| `/chart/script` | Standalone full-viewport MersadScript v2 + Pro JS WASM IDE Studio (`tool`, `paint`, `table`, Deep 20k Backtest, Bar Magnifier) |
| `/ai` | Interactive canvas & region-based AI chart analysis (SMC, ICT, S/R, Fibonacci) |
| `/markets` | Multi-asset market directory & live overview |
| `/market/[symbol]` | Individual asset detail, fundamentals & quick-chart page |
| `/screener` | Filterable/sortable multi-pair screener |
| `/heatmap` | Multi-asset squarified sector/flat heatmap (Crypto, US Stocks, Forex, Metals, Indices, EGX) |
| `/live` | Live Chart Broadcast Hub & real-time viewer room joiner |
| `/app` | Installable Desktop & Mobile PWA showcase + OS install guide |
| `/store` | Scripts & indicators marketplace (curated + Supabase public scripts & one-click chart insert) |
| `/developers/[id]` | Developer public profile & published scripts portfolio |
| `/challenges` | Blind candle ELO puzzle, 1v1 Duels (`?duel=`), Funded `$100K` Prop Challenge & Crowd Trade |
| `/library` | Open-source MersadScript studies with one-click `Try on Chart` launcher |
| `/docs` | Platform & MersadScript DSL documentation hub |
| `/features` | Categorized platform capabilities |
| `/plans` | Free / Pro / Premium feature-gating matrix & plan upgrade ticket requests |
| `/changelog` | Product changelog route (currently cleared/empty) |
| `/support` | Support, bug report & feature request ticket submission |
| `/privacy` | Privacy Policy |
| `/terms` | Terms of Service |
| `/admin` | Role-gated Admin Dashboard (`plan_tier` & `role` management, script moderation) |

## Tech Stack

- **Frontend:** Next.js 15 App Router, React 19, Tailwind CSS v4, TypeScript 5.7
- **Charting:** [klinecharts](https://github.com/liqiulin0521/klinecharts) v10.x (Canvas)
- **State:** React Context store + debounced Supabase Cloud Sync
- **Shared:** `@mersadx/shared` package (Binance Vision types, 21 interval mappings, kline bucketing, multi-asset universe incl. `DX-Y.NYB`)
- **Backend:** FastAPI (Render Docker — AI chart analysis, market proxy `/api/v1/market/*` incl. crypto dominance indices `BTC.D`/`TOTAL`, SEC EDGAR fundamentals fallback, optional sanctioned real-time feeds, external 24/7 alerts evaluator `/api/v1/alerts/evaluate-due`, private MersadScript runner, SSRF-safe webhook relay `/api/v1/alerts/dispatch-webhook`, `/health-metrics` structured JSON observability), Supabase (PostgreSQL + Auth + RLS + Edge Cron + SECURITY DEFINER RPCs)
- **Scripting:** Bilingual AR/EN MersadScript DSL + Strategy Backtester + Pro JS Mode (`quickjs-emscripten` WASM in Web Worker)
- **Testing:** vitest (`apps/web`) + pytest (`apps/api`) + Playwright smoke/E2E checks
- **CI/CD:** GitHub Actions (`ci.yml` + `deploy-supabase.yml` automatic DB migration push)

## Core Constraints

1. **Zero-Cost Infrastructure** — $0/month across Vercel (frontend), Render Free Docker (backend), Supabase Free (DB/auth), Binance Vision (market data).
2. **Zero Mock Data** — All crypto OHLCV candles, tickers, screeners, and heatmaps consume live Binance Vision endpoints (and FastAPI market proxy for FX/Commodities/Indices/Fundamentals).
3. **RTL/LTR Support** — Native `dir="rtl"` (Arabic default) and `dir="ltr"` (English) with Tailwind logical properties.
4. **Client-Side Scripting Sandbox** — MersadScript DSL and Pro JS Mode run 100% inside browser Web Workers.

## v0.10.0 – v1.0.0 Platform Capabilities

- **Liquid UI Glass Architecture:** Frosted Liquid Glass navigation, rails, toolbars, modals, and adaptive cards across Dark and Light themes (`liquid-glass`, `liquid-panel`, `liquid-pill`, `liquid-card`) with crisp 60fps chart rendering
- **Multi-Pane `8`-Chart Grid, Shared `MarketFeedBus` & Replay `100x`:** Singleton Binance WebSocket multiplexer across `1x1` through `4x2` (8 panes desktop, 1–2 mobile) with draggable splitters, crosshair/range/drawing sync, multi-pane replay (`1x–100x`, Jump-to-Date, Blind Random, ATH/Crash), and `What-If` up to `5.0x` + Monte Carlo Equity Fan Chart
- **Quantitative Indicators & Pro Drawing Suite:** 34 bilingual Candlestick patterns with filters, 6 Pivot Point models (`Classic`, `Fibonacci`, `Camarilla`, `Woodie`, `Traditional`, `DM`, `R1-R5`, `1D–1Y`, NY 5pm boundary), 30-min letter TPO Market Profile, zoom-adaptive lower-TF Footprint (`>= 3x` imbalances + PoC box), duplicate indicator instances with drag-to-reorder `#1/#2` legend, Anchored VWAP (`±1σ`), Fixed Range VP, Gann Star, Rotated Rect, Polyline, Pin/Emoji/TableNote, Eraser & Spotlight cursors, Coordinate (`Price + Bar #`), Fib level editor, Save-as-Default templates, 4-state TF visibility, and collapsible Watchlist sections + `#WORKSPACE` symbol variants
- **24/7 Always-On External Alerts:** Supabase Edge Function `alerts-cron` → `POST /api/v1/alerts/evaluate-due` (secured by `X-Cron-Secret`) evaluating price, indicator-cross, compound `rules_json` (up to 4 AND/OR rules), watchlist-wide alerts, and MersadScript signals 24/7 across Telegram (`TELEGRAM_BOT_TOKEN`), Email (`RESEND_API_KEY`), Push, and SSRF-hardened Webhooks (`_PinnedIPBackend`) with exponential backoff
- **Unified Paper Trading & `/ai` Copilot:** StrictMode-safe paper trading engine (`market/limit/stop`, partial close, BE, trailing stops, risk-% sizing, draggable SL/TP brackets, Auto Execution Coach, Monte Carlo Fan Chart) plus Natural-Language Chart Copilot on `/ai` with 1-click Paper order execution and automated Store live previews, Verified Analyst Predictions ledger, and First-Week Onboarding checklist
- **MersadScript v2 Bilingual DSL + Pro JS WASM Parity:** Exact parity across client MersadScript, QuickJS WASM, and server Python runner (`roc=9`, `round(x, nd)`, backward-only binary-search `other()` alignment) plus custom `tool` scripts (`أدوات رسم`), candle `paint`, `table` HUD dashboards, `/chart/script` standalone Studio, Deep 20k Backtest, and lower-TF Bar Magnifier
- **Multi-Asset Universe & Sanctioned Feeds:** Crypto + Dominance indices (`BTC.D`, `ETH.D`, `USDT.D`, `TOTAL`, `TOTAL2`, `TOTAL3`), plus US Stocks, Forex, Metals, Indices & EGX through Yahoo Finance / SEC EDGAR fallbacks (and optional env-configured real-time keys: `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `ALPACA_API_KEY`)

## Project Structure

```
Mersadx-Platform/
├── apps/web/                         # Next.js 15 frontend (Vercel)
│   ├── app/                          # App Router pages (chart, ai, markets, screener, heatmap, store, challenges, library, docs, etc.)
│   ├── components/
│   │   ├── chart/                    # KLineChartAdapter, DrawingRail, DrawingPropertiesBar, PaperTradingPanel
│   │   ├── layout/                   # TopBar, Right Edge Rail, Footer, MobileNav, MarketingNav
│   │   └── scripting/                # ScriptEditor & Pro JS WASM runner UI
│   ├── lib/
│   │   ├── store.tsx                 # Chart state, multi-pane workspace, Paper Trading, Cloud Sync
│   │   ├── paper-trading.ts          # Position sizing, trade stats, Monte Carlo, What-If grid
│   │   ├── indicators.ts             # 66 built-in indicator definitions
│   │   ├── drawing-catalog.ts        # Categorized drawing tools metadata
│   │   ├── similar-moments.ts        # Historical candle similarity finder
│   │   ├── scripting/                # MersadScript lexer/parser/evaluator + QuickJS-WASM worker
│   │   └── supabase.ts               # Typed Supabase client & preference/workspace helpers
│   └── tests/                        # vitest unit/integration tests
├── apps/api/                         # FastAPI backend (Render Docker)
│   ├── main.py                       # /health-db, /api/v1/ai/*, /api/v1/scripts/execute-private, /api/v1/alerts/dispatch-webhook
│   ├── market.py                     # /api/v1/market/{ohlcv,quotes,quote-one,global,news,fundamentals,calendar}
│   ├── requirements.txt              # Backend deps incl. pytest
│   └── tests/test_api.py             # Backend API & security test suite
├── packages/shared/                  # Shared market types, 21 intervals, countdown formatters & multi-asset catalog
├── docs/                             # Full architecture specification
├── infra/
│   ├── docker/Dockerfile.api         # Render FastAPI image
│   └── supabase/migrations/          # Versioned SQL migrations + RLS policies (0001..0006)
└── .github/workflows/
    ├── ci.yml                        # Backend pytest + Frontend vitest, tsc, eslint, next build
    └── deploy-supabase.yml           # Automatic `supabase db push` on main when migrations change
```

## Getting Started

### Prerequisites

- Node.js 22+
- npm

### Install

```bash
git clone https://github.com/hnamoura/Mersadx-Platform.git
cd Mersadx-Platform
npm install
```

This builds the `@mersadx/shared` package during `postinstall`.

### Develop

```bash
npm run dev:web          # Start Next.js dev server (http://localhost:3000)
```

### Scripts (root)

| Script | Description |
| :--- | :--- |
| `npm run dev:web` | Start frontend dev server |
| `npm run build:web` | Production build frontend |
| `npm run lint:web` | ESLint frontend |
| `npm run typecheck:web` | TypeScript typecheck |

### Scripts (apps/web)

| Script | Description |
| :--- | :--- |
| `npm run dev` | Next.js dev |
| `npm run build` | Next.js production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | vitest unit tests |

### CI & Automated Database Migrations

GitHub Actions runs on every push/PR to `main`:

1. **Backend job (`ci.yml`):** `pip install` + `pytest` on `apps/api`
2. **Frontend job (`ci.yml`):** `npm install` → build `@mersadx/shared` → `vitest run` → `tsc --noEmit` → `next lint` → `next build` → Playwright Chromium `e2e` smoke job
3. **Database migration job (`deploy-supabase.yml`):** Runs SQL migration safety lint and then automatically runs `supabase db push --db-url "$SUPABASE_DB_URL" --yes` (from `infra/`) whenever pushes to `main` touch `infra/supabase/migrations/**`:
   - `20261201000001_init.sql` — Core tables (`profiles`, `invite_codes`, `workspaces`, `drawings`, `scripts`, `alerts`, `ai_analyses`) + RLS
   - `20261201000002_admin_role.sql` — Admin role column on `profiles`
   - `20261207000003_full_sync.sql` — Profile extensions, alert webhook/repeat/logs (`alert_logs`), `paper_accounts`, `paper_orders`, `symbol_notes`, `portfolio_entries`, and `user_preferences`
   - `20261207000004_ecosystem.sql` — `store_claims`, `crowd_votes`, and `challenge_scores` + RLS policies
   - `20261208000005_fixes.sql` — `scripts` Store metadata (`description`, `downloads`), `support_tickets` table + RLS, `redeem_invite_code` / `create_user_invite_code` / `increment_script_download` / `get_developer_public_profile` / `list_public_script_authors` RPCs, and cloud query indexes
   - `20261209000006_security_and_fixes.sql` — Adds `updated_at` column on `public.alerts`, restricts private-runtime script direct reads, and adds SECURITY DEFINER `list_public_scripts` & `list_developer_public_scripts` source-masking RPCs
   - `20261211000007_security_and_hardening.sql` — Guards `public.profiles` privileged columns against client updates, adds `service_role`-only `consume_ai_quota` / `refund_ai_quota` RPCs, ticket length constraints, and `public.portfolio_lots` multi-lot ledger
   - `20261211000008_alerts_worker_and_ecosystem.sql` — Adds `telegram_chat_id`, `push_subscription_json`, `rules_json`, `watchlist_wide`, alert retry logging columns, `first_week_progress`, `analyst_predictions`, and `tool` script kind support

### Optional Render / Supabase Edge Environment Variables

- `CRON_SECRET`: Shared secret authenticating Supabase Edge Function `infra/supabase/functions/alerts-cron` calls to `POST /api/v1/alerts/evaluate-due`
- `TELEGRAM_BOT_TOKEN`, `RESEND_API_KEY`: Optional overnight Telegram / email delivery channels for 24/7 triggered alerts
- `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `ALPACA_API_KEY`, `ALPACA_API_SECRET`: Optional sanctioned real-time non-crypto OHLCV providers (falls back cleanly to delayed Yahoo Finance when omitted)

## Zero Mock Data Policy

Every chart candle, ticker, screener row, and heatmap cell comes from live Binance Vision endpoints:

- REST: `https://data-api.binance.vision/api/v3/...`
- WS: `wss://data-stream.binance.vision/...`

No synthetic or hardcoded market data is used anywhere in the frontend.

## License

Private / proprietary. See repository for details.
