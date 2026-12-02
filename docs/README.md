# MersadX (مرصاد إكس) — Engineering & Architecture Specification (v2)

**MersadX** is a bilingual (Arabic-first RTL / English LTR), zero-cost-infrastructure multi-asset charting, technical analysis, market intelligence, and dual-mode custom-scripting web platform (PWA).

This `docs/` package is structured for **Antigravity Spec-Driven Development**. Drop this entire `docs/` folder into your workspace root before running Antigravity Planning Mode.

---

## 1. Documentation Index

| File | Scope |
| :--- | :--- |
| `docs/ARCHITECTURE.md` | System topology, zero-cost deployment (Vercel + Render Docker + Supabase + UptimeRobot), and data flows. |
| `docs/TECH_STACK.md` | Locked frontend, charting (`klinecharts` v10.x), QuickJS-WASM sandbox, backend (FastAPI Docker), and database stack. |
| `docs/DATA_MODELS.md` | Supabase PostgreSQL schemas, Row Level Security (RLS) policies, and plan entitlements. |
| `docs/API_CONTRACTS.md` | Direct Binance Vision REST/WS contracts, Render FastAPI endpoints (AI Analysis + AI Script Generator), and Supabase CRUD. |
| `docs/UI_INVENTORY.md` | Complete route map, RTL/LTR terminal shell, 3-pane Indicators Modal, and Dual-Mode Script Editor UI. |
| `docs/SCRIPTING_DSL.md` | **MersadScript** declarative DSL, **Pro JS Mode (`quickjs-emscripten` WASM)**, and **AI Script Generator** spec. |
| `docs/SECURITY_AND_TESTING.md` | Auth, RLS, rate limiting, DSL + QuickJS-WASM sandboxing, and automated test strategy. |

---

## 2. Reference Benchmark URLs (For Antigravity Browser Subagent)

Use the following reference routes to inspect visual hierarchy, RTL/LTR spacing, dark-theme contrast, and interactive UX patterns. **All branding, copy, domain names, and proprietary code must be 100% original to MersadX (مرصاد إكس).**

| MersadX Route | Reference URL | Primary Purpose |
| :--- | :--- | :--- |
| `/` & `/intro` | `https://chartavia.com/intro` | Landing page, value proposition, invite/waitlist onboarding |
| `/chart` | `https://chartavia.com/chart` | Main KLineChart trading workbench, drawing tools, indicators, split-view |
| `/ai` | `https://chartavia.com/ai` | Region-based AI chart analysis (SMC, ICT, S/R, Fibonacci) |
| `/markets` | `https://chartavia.com/markets` | Multi-asset market directory & live overview |
| `/market/[symbol]` | `https://chartavia.com/market` | Individual asset detail & quick-chart page |
| `/screener` | `https://chartavia.com/screener` | Filterable/sortable pair screener with URL-persisted state |
| `/heatmap` | `https://chartavia.com/heatmap` | Live volume/performance treemap with sector filters |
| `/features` | `https://chartavia.com/features` | Categorized platform capabilities showcase |
| `/plans` | `https://chartavia.com/plans` | Free / Pro / Premium feature-gating matrix |
| `/changelog` | `https://chartavia.com/changelog` | Chronological product release notes |

---

## 3. Core Engineering Constraints
1. **Zero-Cost Infrastructure:** Must run at **$0/month** across Vercel (Frontend), Render Free Docker (1 Backend Service + UptimeRobot keep-alive), Supabase Free (PostgreSQL + Auth), and Binance Public Vision APIs.
2. **Zero Mock Data:** All crypto OHLCV candles, 24h tickers, screeners, and heatmaps must consume live data directly from Binance Public Vision endpoints.
3. **Strict RTL/LTR Support:** Native `dir="rtl"` (Arabic default) and `dir="ltr"` (English) using Tailwind logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `border-s`, `border-e`).
4. **Zero-Cost Client-Side Scripting:** Both **MersadScript (DSL)** and **Pro JS Mode (`quickjs-emscripten` WASM)** run 100% inside browser Web Workers with $0 backend compute cost.
