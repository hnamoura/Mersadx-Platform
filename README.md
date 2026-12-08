# MersadX (مرصاد إكس) — Arabic-First Crypto Charting Workbench

**MersadX** is a bilingual (Arabic-first RTL / English LTR), zero-cost-infrastructure multi-asset crypto charting, technical analysis, and market intelligence web platform. All market data is consumed live directly from **Binance Vision** — no mock data, no backend market-data costs.

## Live Routes

| Route | Purpose |
| :--- | :--- |
| `/` | Landing |
| `/intro` | Landing page & value proposition |
| `/chart` | Main KLineChart v10 workbench (20 chart types, 21 timeframes, 66 indicators, Paper Trading terminal, grouped drawing rail, compare, split layout, image export) |
| `/ai` | Interactive canvas & region-based AI chart analysis (SMC, ICT, S/R, Fibonacci) |
| `/markets` | Multi-asset market directory & live overview |
| `/market/[symbol]` | Individual asset detail, fundamentals & quick-chart page |
| `/screener` | Filterable/sortable multi-pair screener |
| `/heatmap` | Live volume/performance treemap |
| `/store` | Scripts & indicators marketplace (claim & one-click chart insert) |
| `/challenges` | Daily Crowd Trade Sentiment poll & blind historical ELO challenge arena |
| `/library` | Technical indicators reference (66 built-in studies) & MersadScript specs |
| `/docs` | Platform & MersadScript DSL documentation hub |
| `/features` | Categorized platform capabilities |
| `/plans` | Free / Pro / Premium feature-gating matrix |
| `/changelog` | Product release notes (`v0.7.0`) |
| `/support` | Support & FAQ portal |
| `/privacy` | Privacy Policy |
| `/terms` | Terms of Service |
| `/admin` | Role-gated Admin Dashboard |

## Tech Stack

- **Frontend:** Next.js 15 App Router, React 19, Tailwind CSS v4, TypeScript 5.7
- **Charting:** [klinecharts](https://github.com/liqiulin0521/klinecharts) v10.x (Canvas)
- **State:** React Context store + debounced Supabase Cloud Sync
- **Shared:** `@mersadx/shared` package (Binance Vision types, 21 interval mappings, kline bucketing, multi-asset universe incl. `DX-Y.NYB`)
- **Backend:** FastAPI (Render Docker — AI chart analysis, market proxy `/api/v1/market/*`, SSRF-safe webhook relay `/api/v1/alerts/dispatch-webhook`), Supabase (PostgreSQL + Auth + RLS)
- **Scripting:** Bilingual AR/EN MersadScript DSL + Strategy Backtester + Pro JS Mode (`quickjs-emscripten` WASM in Web Worker)
- **Testing:** vitest (`apps/web`) + pytest (`apps/api`) + Playwright smoke/E2E checks
- **CI/CD:** GitHub Actions (`ci.yml` + `deploy-supabase.yml` automatic DB migration push)

## Core Constraints

1. **Zero-Cost Infrastructure** — $0/month across Vercel (frontend), Render Free Docker (backend), Supabase Free (DB/auth), Binance Vision (market data).
2. **Zero Mock Data** — All crypto OHLCV candles, tickers, screeners, and heatmaps consume live Binance Vision endpoints (and FastAPI market proxy for FX/Commodities/Indices/Fundamentals).
3. **RTL/LTR Support** — Native `dir="rtl"` (Arabic default) and `dir="ltr"` (English) with Tailwind logical properties.
4. **Client-Side Scripting Sandbox** — MersadScript DSL and Pro JS Mode run 100% inside browser Web Workers.

## v0.7.0 Platform Capabilities

- **20 Chart Types:** Filled/hollow candles, hollow up/down, OHLC bars, area, line, line-with-markers, HLC area, columns, Heikin Ashi, hollow Heikin Ashi, baseline, step-line, smooth-line, histogram-bar, range-bar, Kagi, Renko, and Line-Break
- **21 Timeframes:** Sub-minute (`1s`, `5s`, `10s`, `15s`, `30s`) through `1Y`, including client-side interval aggregation and stacked bar-close + session countdowns
- **66 Built-In Indicators + Volume MA:** Trend, momentum, volatility, volume, ICT/SMC helpers, plus overlaid Volume MA(5/10/20) curves and chart-synced indicator templates
- **Docked Paper Trading Terminal:** Account balance/equity header, Risk-% & fixed sizing calculator, draggable on-chart SL/TP brackets, Order Journal/Stats, Monte Carlo risk simulator, and What-If leverage/risk grid
- **Grouped Drawing Rail & Favorites:** Category flyouts (Channels, Pitchforks, Gann, Fibonacci, Harmonics, Elliott 15 degrees), per-tool star pinning into Floating Favorites toolbar, Lock All, and Drawing Properties bar
- **10-Icon Right Edge Rail & Chart Intelligence:** Watchlist, Asset Fundamentals, Macro Calendar, Symbol Notes, In-Chart Mini Screener, Ask-the-Chart Q&A (`Similar Moments` pattern matcher & `Go Live` camera overlay), and Multi-Condition Alerts (w/ optional webhook delivery)
- **Bilingual Scripting & Strategy Backtester:** AR/EN MersadScript keywords, `fn ... return`, `other()` multi-symbol series loader, `symbol()`/`symbol_has()`, `moon_phase()`, strategy metrics (`Win Rate`, `Profit Factor`, `Max DD`), and AI Prompt Spec export
- **Split Layout & Cloud Sync:** `1x1`, `1x2`, `2x1`, `2x2` resizable panes, Compare Symbols (% overlay), high-res PNG export, and debounced per-user Supabase sync across workspaces, drawings, scripts, alerts, paper trading, store claims, and crowd votes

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
│   ├── market.py                     # /api/v1/market/{ohlcv,quotes,global,news,fundamentals}
│   ├── requirements.txt              # Backend deps incl. pytest
│   └── tests/test_api.py             # Backend API & security test suite
├── packages/shared/                  # Shared market types, 21 intervals, countdown formatters & multi-asset catalog
├── docs/                             # Full architecture specification
├── infra/
│   ├── docker/Dockerfile.api         # Render FastAPI image
│   └── supabase/migrations/          # Versioned SQL migrations + RLS policies (0001..0004)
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

This builds the `@mersadx/shared` package via `postinstall`.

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
2. **Frontend job (`ci.yml`):** `npm install` → build `@mersadx/shared` → `vitest run` → `tsc --noEmit` → `next lint` → `next build`
3. **Database migration job (`deploy-supabase.yml`):** Automatically runs `supabase db push --db-url "$SUPABASE_DB_URL" --yes` (from `infra/`) whenever pushes to `main` touch `infra/supabase/migrations/**`:
   - `20261201000001_init.sql` — Core tables (`profiles`, `invite_codes`, `workspaces`, `drawings`, `scripts`, `alerts`, `ai_analyses`) + RLS
   - `20261201000002_admin_role.sql` — Admin role column on `profiles`
   - `20261207000003_full_sync.sql` — Profile extensions, alert webhook/repeat/logs (`alert_logs`), `paper_accounts`, `paper_orders`, `symbol_notes`, `portfolio_entries`, and `user_preferences`
   - `20261207000004_ecosystem.sql` — `store_claims`, `crowd_votes`, and `challenge_scores` + RLS policies

## Zero Mock Data Policy

Every chart candle, ticker, screener row, and heatmap cell comes from live Binance Vision endpoints:

- REST: `https://data-api.binance.vision/api/v3/...`
- WS: `wss://data-stream.binance.vision/...`

No synthetic or hardcoded market data is used anywhere in the frontend.

## License

Private / proprietary. See repository for details.
