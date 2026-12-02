# Security & Testing Specification — MersadX

## 1. Security Architecture
*   **Row Level Security (RLS):** Every table in Supabase (`profiles`, `workspaces`, `drawings`, `scripts`, `alerts`, `ai_analyses`) MUST enforce `auth.uid() = user_id` (or `owner_id`) on `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
*   **Zero Client Secrets:** Never expose LLM API keys (Groq/Gemini) or Supabase `service_role` keys in Next.js `NEXT_PUBLIC_*` variables. All AI calls go through Render FastAPI.
*   **JWT Verification:** Render FastAPI validates the Supabase Bearer JWT on every `/api/v1/*` request before checking quotas or invoking LLMs.
*   **Dual-Mode Sandbox Hardening:**
    *   **MersadScript:** Custom AST interpreter with zero `eval()` / `new Function()`, no network/DOM access, and a 1,500ms Web Worker timeout.
    *   **Pro JS (`quickjs-emscripten`):** Runs inside an isolated WebAssembly VM inside a Web Worker with `setMemoryLimit(16MB)`, `setMaxStackSize(512KB)`, `shouldInterruptAfterDeadline(1500ms)`, zero host global/fetch/DOM exposure, and guaranteed handle `.dispose()` in `finally` blocks.
*   **Rate Limiting:** Enforce per-user daily AI quotas in Supabase `profiles.ai_daily_used` (covering both Chart Analysis and AI Script Generator) plus IP-based burst rate limits on FastAPI.

---

## 2. Testing Strategy
*   **Frontend Unit & Sandbox Tests (`Vitest`):**
    *   Test MersadScript Lexer, Parser, and TA math (`ema`, `sma`, `rsi`, `crossup`, `crossdown`) against known reference candle arrays.
    *   Test QuickJS-WASM sandbox security: verify infinite loops (`while(true){}`) terminate within 1,500ms, memory bombs throw memory limit errors, and `fetch`/`window` are `undefined`.
    *   Test Binance kline/ticker data adapters and RTL/LTR layout state transitions.
*   **Backend API Tests (`Pytest` + `httpx`):**
    *   Test `/health` and `/health-db` endpoints.
    *   Test JWT rejection (`401`), quota exceeded (`429`), and Pydantic schema validation for `/api/v1/ai/chart-analyze` and `/api/v1/ai/generate-script`.
*   **End-to-End Smoke Tests (`Playwright`):**
    *   Verify `/chart` renders `klinecharts` canvas and loads live `BTCUSDT` candles from `data-api.binance.vision`.
    *   Verify `/screener` persists filters in URL query params and `/heatmap` renders live tiles.
    *   Verify Indicators Modal opens with `/` shortcut, and Script Editor runs both a `MersadScript` and a `Pro JS` indicator without errors.
