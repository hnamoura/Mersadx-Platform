# MersadX (مرصاد إكس) — Arabic-First Crypto Charting Workbench

**MersadX** is a bilingual (Arabic-first RTL / English LTR), zero-cost-infrastructure multi-asset crypto charting, technical analysis, and market intelligence web platform. All market data is consumed live directly from **Binance Vision** — no mock data, no backend market-data costs.

## Live Routes

| Route | Purpose |
| :--- | :--- |
| `/` | Landing |
| `/intro` | Landing page & value proposition |
| `/chart` | Main KLineChart trading workbench (chart types, timeframes, compare, split layout, image export) |
| `/ai` | Region-based AI chart analysis (SMC, ICT, S/R, Fibonacci) |
| `/markets` | Multi-asset market directory & live overview |
| `/market/[symbol]` | Individual asset detail & quick-chart page |
| `/screener` | Filterable/sortable pair screener |
| `/heatmap` | Live volume/performance treemap |
| `/features` | Categorized platform capabilities |
| `/plans` | Free / Pro / Premium feature-gating matrix |
| `/changelog` | Product release notes |

## Tech Stack

- **Frontend:** Next.js 15 App Router, React 19, Tailwind CSS v4, TypeScript 5.7
- **Charting:** [klinecharts](https://github.com/liqiulin0521/klinecharts) v10.x (Canvas)
- **State:** Zustand v5 (React Context-based store)
- **Shared:** `@mersadx/shared` package (Binance Vision types, interval mappings, kline normalization)
- **Backend:** FastAPI (Render Docker), Supabase (PostgreSQL + Auth + RLS)
- **Scripting:** MersadScript DSL (TypeScript) + Pro JS Mode (`quickjs-emscripten` WASM in Web Worker)
- **Testing:** vitest + Playwright (smoke tests)
- **CI:** GitHub Actions (pytest backend + vitest + typecheck + lint + next build)

## Core Constraints

1. **Zero-Cost Infrastructure** — $0/month across Vercel (frontend), Render Free Docker (backend), Supabase Free (DB/auth), Binance Vision (market data).
2. **Zero Mock Data** — All OHLCV candles, tickers, screeners, and heatmaps consume live Binance Vision endpoints directly from the browser.
3. **RTL/LTR Support** — Native `dir="rtl"` (Arabic default) and `dir="ltr"` (English) with Tailwind logical properties.
4. **Client-Side Scripting Sandbox** — MersadScript DSL and Pro JS Mode run 100% inside browser Web Workers.

## Phase 6B — Chart Parity Features

- **6 Chart Types:** Filled candles, hollow candles, OHLC bars, area, line, Heikin Ashi — switchable via TopBar selector
- **15 Timeframes:** 1m through 1M (all Binance intervals) + custom interval aggregation
- **Compare Symbols:** Up to 3 symbols overlaid as normalized % change
- **Split Layout Panes:** `1x1`, `1x2`, `2x1`, `2x2` resizable panes via CSS grid
- **Chart Image Export:** High-res PNG download via `klinecharts.getConvertPictureUrl()` + copy to clipboard

## Project Structure

```
Mersadx-Platform/
├── apps/web/                  # Next.js 15 frontend (Vercel)
│   ├── app/                   # App Router routes
│   │   ├── chart/             # Main charting workbench
│   │   ├── market/[symbol]/   # Asset detail page
│   │   ├── ai/                # AI chart analysis
│   │   ├── screener/          # Pair screener
│   │   ├── heatmap/           # Volume/performance heatmap
│   │   ├── markets/           # Market directory
│   │   ├── features/          # Capabilities showcase
│   │   ├── plans/             # Feature-gating matrix
│   │   └── changelog/         # Release notes
│   ├── components/chart/      # KLineChart adapter, nav, overlays
│   ├── components/layout/     # TopBar, Watchlist, Footer, MobileNav
│   ├── lib/store.tsx          # Zustand chart store
│   ├── lib/scripting/         # QuickJS-WASM worker (sandboxed)
│   └── tests/                 # Playwright smoke tests
├── apps/api/                  # FastAPI backend (Render Docker)
│   ├── main.py                # AI analysis, script generation, health
│   ├── requirements.txt       # Backend deps incl. pytest
│   └── tests/test_api.py      # Backend tests
├── packages/shared/           # Shared Binance Vision types & helpers
│   └── src/binance.ts         # Kline types, interval map, WS helpers
├── docs/                      # Full architecture specification
│   ├── ARCHITECTURE.md        # System topology & zero-cost deployment
│   ├── TECH_STACK.md          # Locked tech stack
│   ├── DATA_MODELS.md         # Supabase schemas & RLS policies
│   ├── API_CONTRACTS.md       # Binance Vision + FastAPI contracts
│   ├── UI_INVENTORY.md        # Route map & UI components
│   ├── SCRIPTING_DSL.md       # MersadScript DSL & Pro JS Mode
│   └── SECURITY_AND_TESTING.md# Auth, RLS, sandboxing, test strategy
├── infra/supabase/            # Supabase migrations + RLS
├── .github/workflows/ci.yml   # GitHub Actions CI
└── package.json               # Root workspace (npm workspaces)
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

### CI

GitHub Actions runs on every push/PR to `main`:

1. **Backend job:** `pip install` + `pytest` on `apps/api`
2. **Frontend job:** `npm install` → build shared → `vitest run` → `tsc --noEmit` → `next lint` → `next build`

## Zero Mock Data Policy

Every chart candle, ticker, screener row, and heatmap cell comes from live Binance Vision endpoints:

- REST: `https://data-api.binance.vision/api/v3/...`
- WS: `wss://data-stream.binance.vision/...`

No synthetic or hardcoded market data is used anywhere in the frontend.

## License

Private / proprietary. See repository for details.
