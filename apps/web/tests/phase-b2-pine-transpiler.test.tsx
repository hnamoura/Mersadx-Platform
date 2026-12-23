import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import * as React from "react";
import { transpilePineToMersadScript } from "@/lib/scripting/pine-transpiler";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";
import { check as checkMersadScript } from "@/lib/scripting/mersadscript/check";
import { PineImportModal } from "@/components/scripting/PineImportModal";
import { LocaleProvider } from "@/lib/locale";

function assertZeroCheckerErrors(code: string) {
  const ast = parseMersadScript(code);
  const diags = checkMersadScript(ast);
  const errors = diags.filter((d) => d.severity === "error");
  if (errors.length > 0) {
    throw new Error(
      `Expected 0 MersadScript checker errors, got ${errors.length}:\n${errors
        .map((e) => `  L${e.line ?? 1} [${e.code}] ${e.en}`)
        .join("\n")}\n\nEmitted code:\n${code}`
    );
  }
  return ast;
}

describe("Phase B2 — G-19 Deterministic Pine v5/v6 → MersadScript Transpiler", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("mersadx:locale", "en");
  });

  it("1. transpiles EMA crossover indicator() with input.int, ta.ema, ta.crossover, plot, plotshape → 0 checker errors", () => {
    const pine = `//@version=5
indicator("EMA Crossover", overlay=true)
fastLen = input.int(9, "Fast Length", minval=1, maxval=200)
slowLen = input.int(21, "Slow Length", minval=1, maxval=400)
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, title="Fast", color=color.blue, linewidth=2)
plot(slow, title="Slow", color=color.orange, linewidth=2)
plotshape(ta.crossover(fast, slow), location=location.belowbar, color=color.green)
plotshape(ta.crossunder(fast, slow), location=location.abovebar, color=color.red)`;

    const res = transpilePineToMersadScript(pine);
    expect(res.kind).toBe("indicator");
    expect(res.overlay).toBe(true);
    expect(res.stats.detectedVersion).toBe(5);
    expect(res.coveragePct).toBe(100);
    expect(res.code).toContain('indicator "EMA Crossover" overlay');
    expect(res.code).toContain("crossup(fast, slow)");
    expect(res.code).toContain("crossdown(fast, slow)");
    expect(res.code).toContain("draw fast");
    expect(res.code).toContain('mark below "▲"');
    expect(res.code).toContain('mark above "▼"');
    assertZeroCheckerErrors(res.code);
  });

  it("2. transpiles RSI + hline + barcolor + color.new(c, transp) opacity inversion → 0 checker errors", () => {
    const pine = `//@version=6
indicator("RSI Signals", overlay=false)
rsiLen = input.int(14, "RSI Length", minval=2, maxval=100)
r = ta.rsi(close, rsiLen)
plot(r, title="RSI", color=color.new(color.blue, 80), linewidth=2)
hline(70, "OB", color=color.red, linestyle=hline.style_dashed)
hline(30, "OS", color=color.green, linestyle=hline.style_dashed)
barcolor(r > 70 ? color.new(color.red, 25) : na)`;

    const res = transpilePineToMersadScript(pine);
    expect(res.overlay).toBe(false);
    expect(res.stats.detectedVersion).toBe(6);
    expect(res.code).toContain('indicator "RSI Signals" pane');
    // color.new(color.blue, 80) → fade(blue, 0.2)
    expect(res.code).toContain("fade(blue, 0.2)");
    // color.new(color.red, 25) → fade(red, 0.75)
    expect(res.code).toContain("fade(red, 0.75)");
    expect(res.code).toContain("none");
    expect(res.code).toContain("level 70");
    expect(res.code).toContain("paint ");
    assertZeroCheckerErrors(res.code);
  });

  it("3. enforces exact tuple swaps for ta.bb (upper first) and ta.dmi (adx first), plus ta.macd → 0 checker errors", () => {
    const pine = `//@version=5
indicator("BB DMI MACD", overlay=true)
[mid, up, lo] = ta.bb(close, 20, 2)
[plusDi, minusDi, adxVal] = ta.dmi(14, 14)
[macdLine, sigLine, histLine] = ta.macd(close, 12, 26, 9)
plot(up, title="Upper", color=color.blue)
plot(mid, title="Basis", color=color.gray)
plot(lo, title="Lower", color=color.blue)
plot(adxVal > 20 ? macdLine : na, title="MACD", color=color.green)`;

    const res = transpilePineToMersadScript(pine);
    // CRITICAL semantic swaps
    expect(res.code).toContain("let (up, mid, lo) = bands(close, 20, 2)");
    expect(res.code).toContain("let (adxVal, plusDi, minusDi) = adx(14)");
    expect(res.code).toContain("let (macdLine, sigLine, histLine) = macd(close, 12, 26, 9)");
    assertZeroCheckerErrors(res.code);
  });

  it("4. transpiles ta.supertrend, prev(x, k), either(x, fb), if/elif/else/end, and repeat loop → 0 checker errors", () => {
    const pine = `//@version=5
indicator("SuperTrend + Loop", overlay=true)
[st, direction] = ta.supertrend(3.0, 10)
var float acc = 0.0
prevC = nz(close[1], close)
acc := close > prevC ? 1.0 : -1.0
if direction < 0
    acc := acc + 1
else if direction > 0
    acc := acc - 1
else
    acc := 0
for i = 1 to 3
    acc := acc + i
plot(st, title="ST", color=direction < 0 ? color.green : color.red, linewidth=2)`;

    const res = transpilePineToMersadScript(pine);
    expect(res.code).toContain("keep ");
    expect(res.code).toContain("prev(close, 1)");
    expect(res.code).toContain("either(");
    expect(res.code).toContain("repeat i from 1 to 3");
    expect(res.code).toContain(":=");
    expect(res.code).toContain("if ");
    expect(res.code).toContain("elif ");
    expect(res.code).toContain("else");
    expect(res.code).toContain("end");
    assertZeroCheckerErrors(res.code);
  });

  it("5. transpiles Pine strategy() to MersadScript expert with options, buy/sell, close_pos, stop/target → 0 checker errors", () => {
    const pine = `//@version=5
strategy("EMA Strategy", overlay=true, initial_capital=50000, commission_value=0.05)
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
sl = close * 0.98
tp = close * 1.04
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
    strategy.exit("XL", stop=sl, limit=tp)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)
    strategy.close("Long")
plot(fast, title="Fast", color=color.blue)`;

    const res = transpilePineToMersadScript(pine);
    expect(res.kind).toBe("strategy");
    expect(res.code).toContain('expert "EMA Strategy" overlay');
    expect(res.code).toContain("option capital = 50000");
    expect(res.code).toContain("option fee = 0.05");
    expect(res.code).toContain("buy");
    expect(res.code).toContain("sell");
    expect(res.code).toContain("close_pos");
    expect(res.code).toContain("stop sl");
    expect(res.code).toContain("target tp");
    assertZeroCheckerErrors(res.code);
  });

  it("6. guards reserved MersadScript variable names (color, name, width, stop, target, level, mark, as, from, to, end, input, option, info)", () => {
    const pine = `//@version=5
indicator("Reserved Names Test", overlay=true)
color = close > open ? color.green : color.red
width = 2
stop = low * 0.99
target = high * 1.01
level = ta.sma(close, 20)
mark = close > level
name = 1
as = 2
from = 3
to = 4
end = 5
option = 6
info = 7
plot(level, title="MA", color=color, linewidth=2)`;

    const res = transpilePineToMersadScript(pine);
    // Should rename colliding variable declarations safely so MersadScript checker reports 0 reserved errors
    expect(res.code).toContain("let color_v =");
    expect(res.code).toContain("let width_v =");
    expect(res.code).toContain("let stop_v =");
    expect(res.code).toContain("let target_v =");
    expect(res.code).toContain("let level_v =");
    expect(res.code).toContain("let mark_v =");
    expect(res.code).toContain("let as_v =");
    expect(res.code).toContain("let from_v =");
    expect(res.code).toContain("let to_v =");
    expect(res.code).toContain("let end_v =");
    expect(res.code).toContain("let option_v =");
    expect(res.code).toContain("let info_v =");
    assertZeroCheckerErrors(res.code);
  });

  it("7. emits inline # comments + structured line-numbered warnings for unsupported constructs and still passes check()", () => {
    const pine = `//@version=5
indicator("Unsupported Mix", overlay=true)
ma = ta.ema(close, 20)
htfClose = request.security(syminfo.tickerid, "D", close)
m = matrix.new<float>(2, 2, 0)
mp = map.new<string, float>()
pl = polyline.new(array.new_point())
bgcolor(close > ma ? color.new(color.green, 85) : na)
fill(ma, close, color=color.new(color.blue, 90))
plot(ma, title="EMA 20", color=color.blue)
plot(htfClose, title="HTF", color=color.gray)`;

    const res = transpilePineToMersadScript(pine);
    expect(res.coveragePct).toBeLessThan(100);
    expect(res.unsupportedLines.length).toBeGreaterThanOrEqual(5);
    expect(res.code).toContain("# [UNSUPPORTED Pine line");
    const codes = res.warnings.map((w) => w.code);
    expect(codes).toContain("UNSUPPORTED_REQUEST_SECURITY");
    expect(codes).toContain("UNSUPPORTED_MATRIX");
    expect(codes).toContain("UNSUPPORTED_MAP");
    expect(codes).toContain("UNSUPPORTED_POLYLINE");
    expect(codes).toContain("UNSUPPORTED_BGCOLOR");
    expect(codes).toContain("UNSUPPORTED_FILL");
    // Safe `let htfClose = none` stub lets remaining code pass parse() + check() with 0 errors
    assertZeroCheckerErrors(res.code);
  });

  it("8. PineImportModal renders live preview, 0-error validation badge, coverage pill, and inserts code", async () => {
    const onInsert = vi.fn();
    const onClose = vi.fn();

    const { getByTestId, container } = render(
      <LocaleProvider>
        <PineImportModal open={true} onClose={onClose} onInsert={onInsert} />
      </LocaleProvider>
    );

    const textarea = container.querySelector("#pine-source-textarea") as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    fireEvent.change(textarea, {
      target: {
        value: `//@version=5
indicator("Modal EMA", overlay=true)
f = ta.ema(close, 10)
plot(f, title="EMA10", color=color.blue, linewidth=2)`,
      },
    });

    await waitFor(() => {
      const badge = getByTestId("pine-validation-badge");
      expect(badge.textContent).toContain("0 errors");
    });

    expect(getByTestId("pine-coverage-pill").textContent).toContain("100%");
    expect(getByTestId("pine-transpiled-preview").textContent).toContain('indicator "Modal EMA" overlay');

    fireEvent.click(getByTestId("pine-insert-btn"));
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0][0].title).toBe("Modal EMA");
    expect(onInsert.mock.calls[0][0].coveragePct).toBe(100);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
