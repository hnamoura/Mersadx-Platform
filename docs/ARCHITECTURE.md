# System Architecture — MersadX (مرصاد إكس)

## 1. High-Level Topology (Zero-Cost Architecture)

MersadX eliminates expensive market-data and script-execution servers by routing live crypto market data **directly from the user's browser to Binance's public unauthenticated Vision endpoints**, and running user scripts inside **browser Web Workers (MersadScript DSL + QuickJS-WASM)**.

```text
+-------------------------------------------------------------------+
|  User Browser / Mobile PWA (Next.js 15 App Router on Vercel)      |
|  - KLineChart v10.x Canvas Engine                                 |
|  - Dual-Mode Script Sandbox (Web Worker):                         |
|      1) MersadScript DSL Evaluator (TypeScript)                   |
|      2) Pro JS Mode (quickjs-emscripten WASM VM)                  |
|  - Screener & Heatmap Live Aggregators                            |
+---------------+-------------------------+-------------------------+
                |                         |                         |
   Direct WS &  |                         | REST (Auth/CRUD)        | REST (AI / Private Scripts)
   REST (Zero   |                         |                         |
   Backend Cost)|                         v                         v
                |            +------------------------+  +------------------------------+
                v            |  Supabase (Free Tier)  |  |  Render Docker (Free Tier)   |
+-------------------------+  |  - PostgreSQL (500MB)  |  |  - Single FastAPI Container  |
| Binance Public Vision   |  |  - Auth (JWT / OAuth)  |  |  - AI Chart Analysis (LLM)   |
| - data-api.binance.vision  |  - RLS Policies        |  |  - AI Script Generator (LLM) |
| - data-stream.binance.vision +----------------------+  |  - Private Script Runner     |
+-------------------------+               ^              +--------------+---------------+
                                          |                             ^
                                          | Daily SELECT 1              | HTTP GET /health
                                          +-----------------------------+ (Every 5-10 min)
                                                                        |
                                                                +-------+--------+
                                                                |  UptimeRobot   |
                                                                |  (Free Tier)   |
                                                                +----------------+
```

---

## 2. Free-Tier Operational Rules & Mitigations

| Component | Free-Tier Limit | Architectural Mitigation |
| :--- | :--- | :--- |
| **Render (Docker)** | 750 free instance hours/month per workspace; spins down after 15 min idle. | **Strict Rule: Deploy ONLY ONE free web service per Render workspace** (31 days = 744 hours < 750 hours). Configure **UptimeRobot** to ping `GET /health` every 5–10 minutes to prevent cold starts. |
| **Render Disk** | Ephemeral filesystem (wiped on restart/redeploy). | Backend is 100% stateless. Persist all user data, scripts, and AI logs in Supabase. |
| **Supabase** | 500 MB DB, 5 GB egress, pauses after 7 days of inactivity. | Trigger a lightweight `GET /health-db` endpoint once every 24 hours (runs `SELECT 1`) to prevent pausing without wasting egress. |
| **Vercel** | 100 GB bandwidth/month. | Static generation for marketing pages (`/intro`, `/features`, `/plans`, `/changelog`) and client-side direct fetches to Binance Vision. |

---

## 3. Core Data Flows

### A. Live Charting & Market Data (Client-Direct)
1. User opens `/chart` for `BTCUSDT` on `1h`.
2. `KLineChart` calls its `setDataLoader` implementation -> `GET https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=500`.
3. Client opens `wss://data-stream.binance.vision/ws/btcusdt@kline_1h` to stream live bar updates directly into the canvas.
4. Watchlist, `/screener`, and `/heatmap` subscribe to `GET /api/v3/ticker/24hr` and combined mini-ticker streams (`wss://data-stream.binance.vision/stream?streams=!miniTicker@arr`).

### B. Workspace Persistence (Client -> Supabase)
1. User adds drawings, changes indicators, or updates layout splits (`1 / 2 / 4`).
2. Zustand store updates UI optimistically (0ms latency) and debounces writes (1500ms) to Supabase `workspaces` and `drawings` tables using authenticated RLS.

### C. AI Chart Analysis & AI Script Generator (Client -> Render FastAPI -> LLM)
1. **Chart Analysis:** User selects a candle range + analytical school (`SMC`, `ICT`, `S/R`, `Fibonacci`) -> `POST /api/v1/ai/chart-analyze` -> returns structured JSON zones (`OB`, `FVG`, `OTE`, `S/R`) rendered as custom `klinecharts` overlays.
2. **AI Script Generator:** User types a natural-language prompt (Arabic or English) inside the Script Editor -> `POST /api/v1/ai/generate-script` -> Render FastAPI returns validated `MersadScript` or `Pro JS` code directly into the editor.

### D. Custom Scripting (Dual-Mode Client Sandbox + Private Server Mode)
1. **MersadScript (DSL):** Parsed and executed in a browser Web Worker (TypeScript) at $0 server cost.
2. **Pro JS Mode (`quickjs-emscripten` WASM):** Lazy-loaded inside a browser Web Worker when the user enables Pro JS Mode; executes untrusted ES2020 JavaScript with hard memory/CPU limits at $0 server cost.
3. **Private/Marketplace Scripts:** Executed server-side on Render FastAPI so proprietary source code is never sent to the browser.
