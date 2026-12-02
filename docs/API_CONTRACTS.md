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

---

## 3. Supabase Client Direct CRUD (Browser -> Supabase)
Handled directly via `@supabase/supabase-js` with RLS:
*   `workspaces`: Load/save default layout, active indicators, and watchlist.
*   `drawings`: Fetch/upsert/delete drawings filtered by `(user_id, symbol, timeframe)`.
*   `scripts`: CRUD for user's `MersadScript` and `Pro JS` indicators.
*   `alerts`: CRUD for user alerts.
