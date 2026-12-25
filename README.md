# MersadX (مرصاد إكس)

**Bilingual (Arabic-first RTL / English LTR) multi-asset charting workbench, orderflow terminal, AI consensus analyzer, and dual-engine scripting platform — engineered on $0/month core infrastructure.**

[![Live App](https://img.shields.io/badge/Live-mersadx--platform.vercel.app-7c3aed?style=flat-square)](https://mersadx-platform.vercel.app)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react)](https://react.dev)
[![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-Render%20Docker-009688?style=flat-square&logo=fastapi)](https://fastapi.tiangolo.com)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20RLS-3ecf8e?style=flat-square&logo=supabase)](https://supabase.com)
[![Tests](https://img.shields.io/badge/Tests-630%20Passing-22c55e?style=flat-square)](#verified-test-suite)
[![i18n](https://img.shields.io/badge/i18n-AR%20RTL%20%7C%20EN%20LTR-f59e0b?style=flat-square)](#architecture--tech-stack)

---

## Live Production

| Surface | Host | Details |
| :--- | :--- | :--- |
| **Web Terminal** | [mersadx-platform.vercel.app](https://mersadx-platform.vercel.app) | Next.js 15 App Router deployed on Vercel |
| **API & Workers** | Render Free Docker (`apps/api`) | FastAPI proxy, AI consensus, 24/7 alert evaluator, news & logo manifest |
| **Database & Auth** | Supabase Free (`infra/supabase`) | PostgreSQL, RLS, Auth, TOTP 2FA, Edge Cron (`alerts-cron`), 13 migrations |

> **Zero Mock Data Policy:** All crypto candles, orderflow trades, dominance indices, screeners, and heatmaps stream from live public market endpoints. Optional paid keys (`TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `ALPACA_API_KEY`) only upgrade non-crypto equity/FX latency when configured.

---

## Platform Capabilities & Verified Metrics

| Metric / Capability | Verified Count / Spec | Implementation |
| :--- | :--- | :--- |
| **Built-in Indicators** | **63** | `INDICATOR_DEFS` in `apps/web/lib/indicators.ts` (incl. VRP, Vortex, Fisher, ZigZag, Auto Fib, 34 candlestick patterns, 6 pivot models) |
| **Chart Types** | **22** | `ChartType` in `apps/web/lib/stores/market-store.ts` (Candles, Hollow, Heikin-Ashi, Range, Renko, Kagi, Line Break, Point & Figure, etc.) |
| **Timeframes** | **21** | `1s`–`30s` live crypto bars through `1Y` |
| **Pro Drawing Tools** | **50** | `DRAWING_CATEGORIES` in `apps/web/lib/drawing-catalog.ts` (Channels, Fib/Gann, Elliott, Harmonics, Shapes, Anchored VWAP, Fixed VP, Spotlight, Eraser) |
| **AI Analysis Schools** | **15 + 1-Click Auto-Draw** | `SELECTABLE_SCHOOLS` in `apps/web/lib/ai/types.ts` (Elliott, Harmonic, Wyckoff, Patterns, Price Action, Liquidity, Divergence, Volume Profile, MTF, Regime, Gann/Cycles, SMC, ICT, Fibonacci, S/R) + A–F Setup Review |
| **Tools Hub (`/tools`)** | **10 / 10** | 9 calculators (Position Size, Risk/Reward, Pivot Points, Compound Growth, Pip Value, Drawdown Recovery, Risk of Ruin, Margin, P/L) + Global Sessions Clock |
| **Database Migrations** | **13** (`0001..0013`) | Managed by `apps/api/migrator.py` (CI + startup auto-apply) |
| **Automated Tests** | **73 files / 630 tests** | Vitest (`apps/web/tests`) + Pytest (`apps/api/tests`) + Playwright E2E (`chart.spec.ts`) |

### Phase A–G Feature Matrix

- **Adaptive Quant Screener & Multi-Exchange Derivatives Engine (Phase G · `v2.8.0`):** Self-calibrating quant backend (`/api/v1/screener/intelligence`, `/api/v1/screener/intelligence/{symbol}`, `/api/v1/screener/engine-health`) with keyless **Binance → Bybit → OKX** derivatives waterfall (OI velocity `1h/4h/24h`, current & annualized funding, Basis `%`, Spot/Perp volume ratio, 3-tier L/S ratios & whale–retail log divergence), zero hardcoded trading thresholds (Median/MAD Z-scores, soft 4-regime simplex `Coil`/`Trend`/`Squeeze Stress`/`Chop`, online Spearman IC + masked Cosine KNN EV/MFE/MAE), 4 view presets, `EngineHealthStrip` & `ScreenerRowDrawer`, **Live Signal Transition Feed** (`NEW`/`FLIP`/`EXIT` + optional Web Audio chime), **Hybrid MersadScript × Quant Scanner**, **1-Click Quant-to-AI-Chat Handoff**, and voice/text screener command bridge + direct in-chat derivatives lookup.
- **MersadX AI Chat Copilot (Phase F):** Persistent cross-route voice & text assistant (`Ctrl+Shift+K` / `Alt+M`) with a **2-tier architecture** (0-token deterministic local actions + `$0` Groq/Gemini/OpenRouter reasoning), **all 15 canonical AI schools** (single & multi-school combos + zero-bluff auto-draw), **hands-free Groq Whisper voice control** (`whisper-large-v3-turbo`, Arabic phonetic acronym recognition, `"أوكي أرسل"` / `"OK send"` trigger, smart silence auto-send, instant delete & undo), **Ghost Cursor Guided Mode**, **MersadScript v2 / Pro JS WASM code generation + self-healing auto-repair + live injection**, `/screener` filter bridge, `/journal` Edge Coach, and date-cited live news/macro Q&A.
- **TradingView `CRYPTOCAP`-Aligned Top-125 Dominance & Indices:** `TOTAL`, `TOTAL2`, `TOTAL3`, `OTHERS`, `BTC.D`, `ETH.D`, `SOL.D`, `USDT.D`, `USDC.D`, `BNB.D`, `XRP.D`, `STABLE.D`, and `OTHERS.D` sum the exact **Top 125 native coins** after filtering wrapped, liquid-staked, restaked, yield-bearing stablecoin wrappers, and private-credit RWA tokens (`stETH`, `wstETH`, `WBTC`, `WETH`, `weETH`, `cbBTC`, `rETH`, `sUSDe`, `sUSDS`, `sDAI`, `USYC`, `BUIDL`, `figr_heloc`, etc.) with exact relative 24h `%` parity across top ribbon, footer, and `/markets` sidebar.
- **Real-Time & Historical Crypto Orderflow:** Live Footprint with `Avg Size` mode, `$0` paginated historical `aggTrades` lookback cache, Volume Bubbles, Cumulative Volume Delta (CVD), 30-min letter TPO Market Profile, and Bar Stats directly on the candle pane.
- **Multi-Pane Grid, Replay & Document PiP:** Up to `4x2` (8 synchronized panes) powered by a singleton `MarketFeedBus`, `1x–100x` multi-pane Replay with Indicator Tester equity curve, gapless wake-up candle recovery, live tab price ticker, and floating Document Picture-in-Picture mini-chart.
- **Dual Scripting Engine & Importers:**
  - **MersadScript v2 (AR/EN DSL):** Full client/server parity (`expert`, `tool`, `keep/:=`, `fn`, `other()`, `htf()`, `panel`/`cell_in`, planetary astro), **deterministic 1-click Auto-Repair**, and **Pine Script v5/v6 importer**.
  - **Pro JS Mode (`quickjs-emscripten` WASM):** Sandboxed browser Web Worker runtime with Deep 20k Backtest and lower-TF Bar Magnifier.
- **24/7 Alerts & Trade Relay:** Always-on worker (`POST /api/v1/alerts/evaluate-due`, `X-Cron-Secret`) over Telegram, Email, Web Push, and SSRF-hardened IP-pinned JSON Webhooks (`{{ticker}}`, `{{symbol}}`, `{{close}}`, `{{side}}`, `{{action}}`, `{{timeframe}}`, `{{alert_name}}`, `{{condition}}`, `{{change_pct}}`, `{{time}}`, etc.) plus automated Paper Trading **Trade Relay**.
- **Edge Stats, What-If & Paper Trading Pro:** Market/Limit/Stop orders, draggable SL/TP brackets, leverage/spread/slippage modeling, Prop Firm Monte Carlo equity simulation, `/journal` **Edge Stats & What-If Simulator**, and **TradingView `.txt` Watchlist Importer**.
- **Multi-Source News & Native Arabic Translation:** Asset-class-filtered aggregator (`apps/api/news_feeds.py`) across crypto, FX, macro, and equity RSS feeds with deduplication, **native Arabic feeds**, and financial-glossary-enhanced EN→AR translation (`apps/api/news_translate.py`).
- **Universal Coin & Asset Logo Coverage:** 24h server-cached manifest (`apps/api/logo_manifest.py` — CoinGecko + CoinPaprika fallback), universal symbol normalization (`.P`, `1000*` multipliers, `-SWAP`/`-PERP`, FX pairs, metals), runtime `CG:`/`GT:` registry, multi-CDN cascade, and `<AssetIcon />` coverage across chart, rails, PiP, journal, alerts, AI history, and dominance cards.
- **Bilingual Glass / OLED Design & Security:** Adaptive Dark/Light Obsidian Liquid Glass, Solid, and OLED themes, strict RTL/LTR logical layouts, WCAG light-mode contrast tuning, TOTP 2FA, session revocation, and role-gated 8-tab `/admin` control center.

---

## Complete Route Directory

| Route | Purpose |
| :--- | :--- |
| `/` | Primary landing showcase (`IntroShowcase`) |
| `/intro` | Alternate marketing & onboarding showcase route |
| `/chart` | KLineChart v10 workbench (`22` chart types, `21` TFs, `63` indicators, `50` drawings, Orderflow, `8`-pane splits, Replay `100x`, Paper Trading) |
| `/chart/script` | Standalone full-viewport MersadScript v2 + Pro JS WASM IDE Studio (Auto-Repair, Pine importer, Deep 20k Backtest) |
| `/ai` | 15-school AI Consensus Analyzer, Copilot, 1-Click Auto-Draw & A–F Setup Review |
| `/markets` | Multi-asset directory, global overview, macro gauges & dominance suite (`BTC.D`, `TOTAL`, `TOTAL2`, `TOTAL3`, `USDT.D`, `OTHERS`) |
| `/market/[symbol]` | Asset detail, fundamentals & quick-chart view |
| `/symbols/[symbol]` | Dedicated symbol profile, metrics & chart deep-link |
| `/screener` | Multi-pair filterable/sortable screener with MersadScript conditions |
| `/heatmap` | Multi-asset squarified sector heatmap (Crypto, US Stocks, FX, Metals, Indices, Tadawul, EGX) |
| `/tools` | **10/10 Tools Hub** (9 calculators + Global Sessions Clock) |
| `/journal` | Cloud-synced Trade Journal, **Edge Stats**, Habit Coach & **What-If Simulator** |
| `/portfolio` | Multi-lot portfolio tracker & PnL breakdown |
| `/ideas` | Community trading ideas & published setups |
| `/live` | Live Chart Broadcast Hub & free WebRTC voice rooms |
| `/app` | Installable Desktop & Mobile PWA showcase + OS install guide |
| `/store` | Community scripts & indicators marketplace with 1-click chart insert |
| `/developers/[id]` | Developer public profile & published scripts portfolio |
| `/challenges` | Blind Candle ELO puzzle, 1v1 Duels (`?duel=`), Funded `$100K` Prop Challenge & Crowd Trade |
| `/library` | Open-source MersadScript studies with 1-click `Try on Chart` launcher |
| `/docs` | Interactive MersadScript DSL, Pro JS WASM & Platform/Tools Quick Reference |
| `/features` | Categorized Phase A–G platform capabilities overview (incl. MersadX AI Chat Copilot & Quant Screener) |
| `/plans` | Free / Pro / Premium feature matrix & upgrade ticket flow |
| `/changelog` | Product release history (`v2.8.0`, `v2.7.0`, `v2.6`, `v2.5`, `v2.4`) |
| `/offline` | PWA offline fallback route |
| `/support` | Support, bug report & feature request tickets |
| `/privacy` | Privacy Policy |
| `/terms` | Terms of Service |
| `/auth/callback` | Supabase OAuth / email auth callback handler |
| `/admin` | Role-gated Admin Control Center (users, invites, platform flags, moderation, alerts & tickets) |

---

## Architecture & Tech Stack

```mermaid
flowchart LR
  User["Browser / PWA (AR RTL · EN LTR)"] --> Web["Next.js 15 + React 19 (Vercel)"]
  Web --> State["Zustand 5 + TanStack Query 5"]
  Web --> Chart["KLineCharts v10 + Orderflow Canvas"]
  Web --> Sandbox["Web Workers: MersadScript v2 & QuickJS-WASM"]
  Web --> Market["Keyless Multi-Exchange Waterfall"]
  Market --> Exchanges["Binance · MEXC · Bybit · OKX · Gate.io · CoinGecko · GeckoTerminal"]
  Web --> API["FastAPI Backend (Render Docker)"]
  API --> Regional["Tadawul (.SR) · EGX (.CA) · Yahoo/EDGAR · RSS News"]
  API --> LLM["Free LLM Router (Groq · Gemini Flash · OpenRouter)"]
  API --> DB["Supabase PostgreSQL (RLS · 13 Migrations)"]
  Cron["Supabase Edge alerts-cron"] --> API
```

- **Frontend (`apps/web`):** Next.js 15 App Router, React 19, TypeScript 5.7, Tailwind CSS v4, KLineCharts v10.1, **Zustand 5**, **TanStack Query 5**, CodeMirror 6, `quickjs-emscripten` (WASM)
- **Shared (`packages/shared`):** Multi-asset universe (Crypto, Dominance, US, Tadawul `.SR`, EGX `.CA`, FX, Metals, Indices), 21 interval mappings, universal symbol normalization & icon cascades
- **Backend (`apps/api`):** FastAPI, `httpx`, `psycopg`, multi-source news aggregator (`news_feeds.py`) + financial Arabic translator (`news_translate.py`), 24h logo manifest (`logo_manifest.py`), keyless multi-exchange waterfall (`crypto_providers.py`), AI consensus & LLM router (`llm.py`), 24/7 alert & Trade Relay worker (`alerts_worker.py`), Python DB migrator (`migrator.py`)
- **Database (`infra/supabase`):** PostgreSQL + RLS + `SECURITY DEFINER` RPCs + `alerts-cron` Edge Function

---

## Project Structure

```text
Mersadx-Platform/
├── apps/web/                         # Next.js 15 frontend (Vercel)
│   ├── app/                          # 30 App Router pages incl. chart, tools, journal, ai, markets, docs, changelog
│   ├── components/                   # chart/, intro/, layout/, tools/, journal/, admin/, ui/, scripting/
│   ├── lib/
│   │   ├── stores/                   # Zustand 5 stores (market, paper, ui, etc.)
│   │   ├── scripting/                # MersadScript v2, Auto-Repair, Pine importer, QuickJS-WASM worker
│   │   ├── ai/                       # 15-school registry, consensus engine, 1-click Auto-Draw
│   │   ├── indicators.ts             # 63 built-in indicators (INDICATOR_DEFS)
│   │   ├── drawing-catalog.ts        # 50 drawing tools (DRAWING_CATEGORIES)
│   │   ├── tools-calculators.ts      # 9 precision calculators for /tools
│   │   ├── logo-manifest.ts          # 24h client manifest cache & runtime CG:/GT: registry
│   │   └── market-data.ts            # Unified client market & news fetchers
│   └── tests/                        # 66 Vitest suites + 1 Playwright E2E spec (13 tests)
├── apps/api/                         # FastAPI backend (Render Docker)
│   ├── main.py                       # App entrypoint, AI routes, private script runner, webhook relay
│   ├── ai_chat.py                    # Phase F/G AI Chat Copilot, quant context bridge & Groq Whisper /transcribe router
│   ├── screener_router.py            # Phase G /api/v1/screener/intelligence* & /engine-health endpoints
│   ├── screener_intelligence.py      # Adaptive Spearman IC, soft 4-regime simplex & masked Cosine KNN engine
│   ├── screener_derivatives.py       # Keyless Binance -> Bybit -> OKX derivatives & 3-tier L/S collector
│   ├── screener_storage.py           # Supabase persistence with graceful memory fallback
│   ├── market.py                     # OHLCV, quotes, CRYPTOCAP Top-125 dominance, news, fundamentals, calendar
│   ├── crypto_providers.py           # Keyless Binance/MEXC/Bybit/OKX/Gate/CoinGecko/GeckoTerminal waterfall
│   ├── news_feeds.py                 # Multi-source EN + native AR RSS aggregator & deduper
│   ├── news_translate.py             # Financial-glossary-enhanced cached EN→AR translator
│   ├── logo_manifest.py              # 24h CoinGecko/CoinPaprika coin logo manifest router
│   ├── alerts_worker.py              # 24/7 evaluator, Trade Relay & SSRF-safe webhooks
│   ├── migrator.py                   # Idempotent SQL migration runner (0001..0013)
│   └── tests/                        # 6 Pytest modules (137 collected tests)
├── packages/shared/                  # Shared market types, symbol normalization & multi-asset catalog
├── infra/supabase/migrations/        # 13 versioned SQL migrations (0001..0013)
├── docs/audits/                      # Architecture & Phase E quality audit reports
└── .github/workflows/                # ci.yml + deploy-supabase.yml (migrator.py)
```

---

## Database Migrations (`0001..0013`)

Migrations are linted for destructive SQL and applied automatically on pushes to `main` (and on API startup) using **`apps/api/migrator.py`** inside `.github/workflows/deploy-supabase.yml`. They do **not** rely on `supabase db push`.

| # | File | Summary |
| :--- | :--- | :--- |
| 01 | `20261201000001_init.sql` | Core tables (`profiles`, `invite_codes`, `workspaces`, `drawings`, `scripts`, `alerts`, `ai_analyses`) + RLS |
| 02 | `20261201000002_admin_role.sql` | Admin role column on `profiles` |
| 03 | `20261207000003_full_sync.sql` | Alert logs/webhooks, `paper_accounts`, `paper_orders`, `symbol_notes`, `portfolio_entries`, `user_preferences` |
| 04 | `20261207000004_ecosystem.sql` | `store_claims`, `crowd_votes`, `challenge_scores` + RLS |
| 05 | `20261208000005_fixes.sql` | Script Store metadata, `support_tickets`, invite/profile/download RPCs & indexes |
| 06 | `20261209000006_security_and_fixes.sql` | `alerts.updated_at`, private-script read guards, `SECURITY DEFINER` public script listing RPCs |
| 07 | `20261211000007_security_and_hardening.sql` | Profile privilege guards, `consume_ai_quota` / `refund_ai_quota` RPCs, `portfolio_lots` |
| 08 | `20261211000008_alerts_worker_and_ecosystem.sql` | Telegram/Push/compound `rules_json`, `watchlist_wide`, retry telemetry, `analyst_predictions`, `tool` scripts |
| 09 | `20261212000009_sync_and_alerts_fixes.sql` | 8-pane `layout_mode` (`1x1`–`4x2`) check constraint & workspace/script sync alignment |
| 10 | `20261213000010_access_admin_and_platform_control.sql` | Global `site_settings` singleton, auth/guest/invite gating, 8-tab admin center & reviews |
| 11 | `20261214000011_v17_hardening.sql` | Expanded `ai_analyses.school` constraint, dead-letter telemetry columns & index tuning |
| 12 | `20261218000012_paper_trading_server_fields.sql` | Server-side paper execution fields (`spread_bps`, `slippage_bps`, `commission_pct`, `leverage`) |
| 13 | `20261223000013_templates_journal_sync.sql` | Cross-device Trade Journal sync (`user_preferences.journal_data_json`) |

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Shift+K` / `Cmd+Shift+K` / `Alt+M` | Toggle persistent **MersadX AI Chat Copilot** from any route |
| `Ctrl+K` / `Cmd+K` | Open Symbol Search modal (inside charting workspace) |
| `Esc` | Close active modal or AI Chat drawer |

---

## Local Development Setup

### Prerequisites

- **Node.js 22+** & `npm`
- **Python 3.11+** (for `apps/api`)

### 1. Install & Run Web (`apps/web`)

```bash
git clone https://github.com/hnamoura/Mersadx-Platform.git
cd Mersadx-Platform
npm install          # installs deps and builds @mersadx/shared
npm run dev:web      # http://localhost:3000
```

Common root / web scripts:

```bash
npm run typecheck:web   # tsc --noEmit
npm run lint:web        # eslint
npm run build:web       # next build
```

Key frontend environment variables (`apps/web/.env.local`):

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_SUPABASE_URL=<your-supabase-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

### 2. Install & Run API (`apps/api`)

```bash
cd apps/api
python -m pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Optional backend environment variables (`apps/api/.env`):

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL` — Auth, RLS admin RPCs & `migrator.py`
- `GROQ_API_KEY` — Free LLM router for **MersadX AI Chat Copilot**, EN→AR news translation, and **Groq Whisper** (`whisper-large-v3-turbo`) hands-free voice transcription
- `GEMINI_API_KEY`, `OPENROUTER_API_KEY` — Optional additional `$0` LLM providers for AI Chat fallback & consensus summaries
- `CRON_SECRET` — Authenticates `alerts-cron` calls to `POST /api/v1/alerts/evaluate-due`
- `TELEGRAM_BOT_TOKEN`, `RESEND_API_KEY` — Optional 24/7 Telegram & email alert delivery
- `TWELVE_DATA_API_KEY`, `FINNHUB_API_KEY`, `ALPACA_API_KEY`, `ALPACA_API_SECRET` — Optional real-time equity/FX feeds (clean fallback to delayed Yahoo Finance when omitted)

---

## Verified Test Suite

| Suite | Scope | Command | Verified Count |
| :--- | :--- | :--- | :--- |
| **Vitest** | Unit, integration, stores, scripting, AI, logos, news, RTL & marketing | `cd apps/web && npx vitest run` | **66 files / 480 tests** |
| **Pytest** | API security, multi-exchange waterfall, news pipeline, logo manifest, 15-school registry | `cd apps/api && pytest` | **6 files / 137 tests** (`test_api.py`: 76, `test_school_registry.py`: 34, `test_logo_manifest.py`: 9, `test_news_pipeline.py`: 9, `test_wave5b.py`: 8, `test_curated_catalog.py`: 1) |
| **Playwright E2E** | Charting, scripts, changelog, watchlist & theme switching | `cd apps/web && npx playwright test` | **1 file / 13 tests** |

---

## License

Private / proprietary. See repository for details.
