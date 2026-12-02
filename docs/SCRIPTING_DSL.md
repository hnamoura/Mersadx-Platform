# Dual-Mode Scripting Engine & AI Script Generator — MersadX

MersadX provides a **zero-cost, client-side dual-mode scripting engine** so both retail traders and advanced quant developers can build indicators without burning server CPU, paired with an **AI Script Generator**.

---

## 1. Mode A: MersadScript (Declarative DSL — Default)

A clean, lightweight declarative language designed for speed, simplicity, and instant mobile execution inside a TypeScript **Web Worker**.

### Example Script
```text
indicator "Two averages" overlay

input fast = 9   "Fast period"  1..200
input slow = 21  "Slow period"  1..400

let a = ema(close, fast)
let b = ema(close, slow)

draw a name "Fast" color blue
draw b name "Slow" color white width 2

if crossup(a, b) then
  mark below "▲" color blue
  alert "Fast average crossed above slow at {close}"
end

if crossdown(a, b) then
  mark above "▼" color gray
  alert "Fast average crossed below slow at {close}"
end
```

### Grammar & Built-Ins
*   **Header:** `indicator "<title>" [overlay | pane]`
*   **Inputs:** `input <var> = <default> "<label>" [<min>..<max>]`
*   **Variables:** `let <var> = <expression>`
*   **Built-in Series:** `open`, `high`, `low`, `close`, `volume`, `hl2`, `hlc3`, `ohlc4`
*   **Built-in TA Functions:** `sma(src, len)`, `ema(src, len)`, `wma(src, len)`, `rsi(src, len)`, `atr(len)`, `stdev(src, len)`, `highest(src, len)`, `lowest(src, len)`, `crossup(a, b)`, `crossdown(a, b)`
*   **Plotting:** `draw <expr> name "<label>" [color <hex|named>] [width <1..4>] [style <solid|dashed|histogram>]`
*   **Markers & Alerts:** `mark <above|below> "<symbol>" [color <hex|named>]`, `alert "<template with {close}, {high}, {low}>"`
*   **Control Flow:** `if <condition> then ... end` (no unbounded `while` loops allowed).

---

## 2. Mode B: Pro JS Mode (`quickjs-emscripten` WebAssembly Sandbox)

For quant traders and developers needing full arrays, loops, matrix math, KNN, Elliott Wave, or custom state machines—still at **$0 backend cost**.

### Architecture & Runtime Contract
*   **Engine:** `quickjs-emscripten` (ES2020 QuickJS compiled to WebAssembly, ~500 KB) **lazy-loaded** inside a dedicated Web Worker only when the user opens or runs a `js_wasm` script.
*   **Injected Context (`ctx`):** Only pure read-only data and TA helper functions are marshalled into the VM—zero access to `window`, `document`, `fetch`, `WebSocket`, or `localStorage`.
    *   `ctx.candles`: Array of `{ time, open, high, low, close, volume }`
    *   `ctx.inputs`: User-configured input parameters
    *   `ctx.ta`: Pure math helpers (`ema`, `sma`, `rsi`, `atr`, `stdev`)
*   **Expected Return Value:**
    ```javascript
    // Example Pro JS Mode indicator
    function calculate(ctx) {
      const closes = ctx.candles.map(c => c.close);
      const fast = ctx.ta.ema(closes, ctx.inputs.fast ?? 9);
      const slow = ctx.ta.ema(closes, ctx.inputs.slow ?? 21);
      return {
        series: [
          { name: "Fast", color: "#3b82f6", width: 2, values: fast },
          { name: "Slow", color: "#ffffff", width: 2, values: slow }
        ],
        markers: [],
        alerts: []
      };
    }
    ```
*   **Resource Limits (Enforced by QuickJS Runtime):**
    *   `runtime.setMemoryLimit(16 * 1024 * 1024)` (16 MB max heap)
    *   `runtime.setMaxStackSize(512 * 1024)` (512 KB max stack)
    *   `shouldInterruptAfterDeadline(Date.now() + 1500)` (1,500ms hard wall-clock interrupt)
    *   Strict `.dispose()` cleanup on all VM handles and contexts after each run to prevent WASM memory leaks.

---

## 3. AI Script Generator (Prompt -> Code)

Embedded directly in the Script Editor toolbar so non-coders can build custom indicators in seconds:
1. User selects target language (`MersadScript` or `Pro JS`) and types a prompt in **Arabic or English** (e.g., *"اعمل مؤشر يجمع RSI و SuperTrend مع تنبيه عند التشبع البيعي"*).
2. Frontend calls `POST /api/v1/ai/generate-script` on Render FastAPI.
3. FastAPI injects the exact `MersadScript` grammar or `Pro JS` `calculate(ctx)` contract into the LLM system prompt and requests structured JSON output.
4. Frontend receives `source_code`, inserts it into the editor, and automatically runs a dry-run syntax check in the Web Worker before offering 1-click **"Add to Chart"**.
5. Shares the user's daily AI quota (`profiles.ai_daily_used`).

---

## 4. Server-Side Execution (Private / Store Scripts Only)
*   Scripts flagged `is_private_runtime = true` execute on Render FastAPI (`POST /api/v1/scripts/execute-private`) with a 2,000ms timeout so proprietary source code is never exposed to the client browser.
