# API & Real-Time Event Contracts — MersadX

## 1. Direct Market Data (Browser -> Binance Public Vision)
No backend proxy is used for crypto market data.

*   **Historical Candles (OHLCV):**
    *   `GET https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=500&endTime=<ms>`
    *   Used by `klinecharts` v10 `setDataLoader` for initial load and infinite scrollback.
*   **24h Market Ticker (Screener, Heatmap, Markets Directory):**
    *   `GET https://data-api.binance.vision/api/v3/ticker/24hr`
    *   Filter client-side to `USDT` quote pairs; refresh every 5–10s or pair with WebSocket.
*   **Live Single-Symbol Kline Stream:**
    *   `wss://data-stream.binance.vision/ws/<symbol_lower>@kline_<interval>`
*   **Live Multi-Symbol Watchlist / Heatmap Stream:**
    *   `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/...`

---

## 2. Render FastAPI Backend (`https://<mersadx-api>.onrender.com`)

All `/api/v1/*` endpoints require `Authorization: Bearer <supabase_access_token>`.

### Health & Keep-Alive (Public)
*   `GET /health` -> `200 OK` `{"status": "ok", "service": "mersadx-api"}` (Pinged by UptimeRobot every 5–10 min).
*   `GET /health-db` -> `200 OK` `{"status": "ok", "db": "connected"}` (Runs `SELECT 1` on Supabase; pinged once daily).

### AI Chart Analysis
*   `POST /api/v1/ai/chart-analyze`
    *   **Request Body:**
        ```json
        {
          "symbol": "BTCUSDT",
          "timeframe": "4h",
          "school": "smc",
          "locale": "ar",
          "candles": [
            {"timestamp": 1733000000000, "open": 95000, "high": 96200, "low": 94800, "close": 95900, "volume": 1240.5}
          ]
        }
        ```
    *   **Response (`200 OK`):**
        ```json
        {
          "analysis_id": "uuid",
          "quota_remaining": 9,
          "bias": "bullish",
          "zones": [
            {
              "type": "OB",
              "label": "Bullish Order Block",
              "price_high": 95200,
              "price_low": 94800,
              "time_start": 1733000000000,
              "time_end": 1733057600000,
              "color": "#22c55e"
            }
          ],
          "summary_ar": "يظهر هيكل صاعد مع منطقة طلب (Order Block) واضحة...",
          "summary_en": "Bullish market structure with a clear Order Block..."
        }
        ```

### AI Script Generator (Prompt -> MersadScript or Pro JS)
*   `POST /api/v1/ai/generate-script`
    *   **Request Body:**
        ```json
        {
          "prompt": "ارسم متوسطين متحركين EMA 9 و EMA 21 مع أسهم شراء وبيع عند التقاطع",
          "target_language": "mersadscript",
          "locale": "ar",
          "existing_code": ""
        }
        ```
        *(Supports `"target_language": "mersadscript" | "js_wasm"` and optional `existing_code` for iterative edits/debugging.)*
    *   **Response (`200 OK`):**
        ```json
        {
          "title": "EMA 9/21 Crossover",
          "language": "mersadscript",
          "is_overlay": true,
          "source_code": "indicator "EMA 9/21" overlay\ninput fast = 9 "Fast" 1..200\n...",
          "explanation": "تم إنشاء مؤشر تقاطع المتوسط الأسي 9 و 21 مع إشارات وتنبيهات.",
          "quota_remaining": 8
        }
        ```

### Private / Store Script Execution
*   `POST /api/v1/scripts/execute-private`
    *   **Request Body:** `{ "script_id": "uuid", "candles": [...], "inputs": { "fast": 9, "slow": 21 } }`
    *   **Response (`200 OK`):** `{ "series": [{ "name": "Fast", "color": "blue", "width": 1, "values": [...] }], "markers": [...], "alerts": [...] }`

### Multi-Market Data Proxy (Public, $0 — Yahoo Finance)
Crypto symbols are always served live by Binance Vision in the browser. Every other
asset class is proxied here from Yahoo Finance's public chart endpoint with a short
in-memory TTL cache (60s intraday, 5m daily/weekly) to respect rate limits and stay
within Render's 512 MB memory budget. Responses carry `"delayed": true`.

*   `GET /api/v1/market/ohlcv?symbol=<sym>&interval=<tf>&asset_class=<forex|us|metals|indices|egx>`
    *   `interval` ∈ `1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w|1M` (sub-daily bars are resampled from the nearest Yahoo interval).
    *   **Response (`200 OK`):** `{ "symbol": "AAPL", "interval": "1h", "asset_class": "us", "delayed": true, "candles": [{ "timestamp": 1733000000000, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 1000 }] }`
*   `GET /api/v1/market/quotes?asset_class=<forex|us|metals|indices|egx>`
    *   **Response (`200 OK`):** `{ "asset_class": "us", "delayed": true, "quotes": [{ "symbol": "AAPL", "nameEn": "Apple", "nameAr": "أبل", "price": 150, "change": 5, "changePercent": 3.45, "high": 152, "low": 148, "volume": 1000000, "delayed": true }] }`

### Admin ($0 Admin Dashboard)
All `/api/v1/admin/*` endpoints require a Bearer JWT whose `profiles.role = 'admin'`.
The backend verifies the JWT, loads the caller's profile, and returns `403 Forbidden`
for non-admins (`401` when unauthenticated). Data access uses the server-side
`SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS; never exposed to the browser).

*   `GET /api/v1/admin/stats` -> `{ total_users, plan_breakdown: {free,pro,premium}, ai_analyses_today, total_scripts }`
*   `GET /api/v1/admin/users?limit=&offset=&search=` -> `{ users: [{ id, display_name, plan_tier, role, ai_daily_used, created_at }], total, limit, offset }`
*   `PATCH /api/v1/admin/users/{user_id}` — body `{ plan_tier?, role?, reset_ai_quota? }` (plan_tier ∈ free|pro|premium, role ∈ user|admin)
*   `GET /api/v1/admin/scripts?limit=&offset=` -> `{ scripts: [{ id, title, owner_id, language, kind, is_public, created_at }], total }`
*   `DELETE /api/v1/admin/scripts/{script_id}` -> `{ ok: true, script_id }`

---

## 3. Supabase Client Direct CRUD (Browser -> Supabase)
Handled directly through `@supabase/supabase-js` with RLS:
*   `workspaces`: Load/save default layout, active indicators, and watchlist.
*   `drawings`: Fetch/upsert/delete drawings filtered by `(user_id, symbol, timeframe)`.
*   `scripts`: CRUD for user's `MersadScript` and `Pro JS` indicators.
*   `alerts`: CRUD for user alerts.
