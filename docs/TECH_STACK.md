# Tech Stack Specification — MersadX (مرصاد إكس)

## 1. Frontend (Hosted on Vercel)
*   **Framework:** Next.js 15+ (App Router, React Server Components, TypeScript Strict Mode)
*   **Charting Engine:** `klinecharts` (`v10.x`, Apache-2.0, HTML5 Canvas, zero dependencies)
    *   *Implementation Note:* Use v10 APIs (`setDataLoader(loader)`, `layout.yAxis`, `overrideYAxis`, continuous drawing mode, custom overlays).
*   **Styling:** Tailwind CSS v4 with logical RTL/LTR utilities (`dir="rtl"` / `dir="ltr"`), CSS variables for theming (`data-theme="dark" | "light"`), and `next/font` (*Cairo* / *IBM Plex Sans Arabic* + *Inter* + *JetBrains Mono*).
*   **Icons:** `lucide-react`
*   **State Management:**
    *   `zustand` (active symbol, timeframe, split-chart layout, drawing tool selection, indicator drawer state)
    *   `@tanstack/react-query` (caching Binance REST snapshots, Supabase workspaces, and screener data)
*   **Scripting & Sandboxing:**
    *   **MersadScript Engine:** Pure TypeScript Lexer, Parser, and Vectorized Evaluator running in a Web Worker.
    *   **Pro JS Sandbox:** `quickjs-emscripten` (WebAssembly QuickJS runtime, ~500 KB lazy-loaded only when Pro JS Mode is opened) running inside a Web Worker with `setMemoryLimit`, `setMaxStackSize`, and `shouldInterruptAfterDeadline`.
*   **Code Editor:** `@monaco-editor/react` or `@uiw/react-codemirror` with syntax highlighting for both `MersadScript` and `JavaScript`.
*   **PWA:** Native Next.js `/manifest.webmanifest` + Service Worker for mobile installability (`mobile-web-app-capable`).

## 2. Backend (Single Docker Container on Render Free Tier)
*   **Runtime:** Python 3.12 + **FastAPI** + `uvicorn`
*   **Validation:** Pydantic v2 (strict request/response schemas)
*   **AI Inference:** Free-tier / low-cost structured-output LLM API (Groq `llama-3.3-70b-versatile` or Google Gemini Flash) over `httpx` async client for both Chart Analysis and AI Script Generation.
*   **Auth Verification:** Supabase JWT validation (`PyJWT` / JWKS) on all protected routes.
*   **Containerization:** Multi-stage `Dockerfile` (`python:3.12-slim`) exposing port `8000` with `GET /health` for UptimeRobot.

## 3. Database & Authentication (Supabase Free Tier)
*   **Database:** PostgreSQL 15+ with Row Level Security (RLS) enabled on every user table.
*   **Authentication:** Supabase Auth (Email/Password, Google OAuth, optional Invite Code gating on signup).

## 4. Market Data & Monitoring
*   **Crypto Data:** Binance Public Vision (`https://data-api.binance.vision` & `wss://data-stream.binance.vision`) — no API key required.
*   **Uptime & Keep-Alive:** UptimeRobot Free Tier (`GET https://<render-url>/health` every 5 min; `GET https://<render-url>/health-db` once daily).
