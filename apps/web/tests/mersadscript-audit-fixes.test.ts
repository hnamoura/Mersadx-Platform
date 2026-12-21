import { describe, it, expect } from "vitest";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { check } from "@/lib/scripting/mersadscript/check";
import { evaluate, type Candle } from "@/lib/scripting/mersadscript/evaluator";

function makeBars(count: number, basePrice: number, startMs = 1_733_000_000_000, stepMs = 3_600_000): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.25) * basePrice * 0.04;
    const drift = (i / Math.max(1, count)) * basePrice * 0.02;
    const o = basePrice + wave + drift;
    const c = o + Math.cos(i * 0.4) * basePrice * 0.01;
    const hi = Math.max(o, c) + basePrice * 0.015;
    const lo = Math.min(o, c) - basePrice * 0.015;
    return {
      time: startMs + i * stepMs,
      open: o,
      high: hi,
      low: lo,
      close: c,
      volume: 1000 + i * 25,
    };
  });
}

const FIVE_MODULE_SCRIPT = `
indicator "Audit 5-Module Drawing Suite" overlay

keep drawIds = list()
keep prevHigh = 0

if high > prevHigh then
  prevHigh := high
end

let e9 = ema(close, 9)
let e21 = ema(close, 21)
let a14 = atr(14)
let (adxVal, pDi, mDi) = adx(14)
let hi20 = highest(high, 20)
let lo20 = lowest(low, 20)
let sh20 = since_high(high, 20)
let sl20 = since_low(low, 20)
let htfC = htf("close", 240)
let p1 = prev(close, 1)

let hud = new_panel("top_right", "small")

if last then
  erase(drawIds)
  panel_clear(hud)
  panel_frame(hud, gold, 1, gray, 1)

  // Module 1: Projection line (future bar + N)
  if true then
    let xStart = bar - 10
    let yStart = lo20
    let xEnd = bar + 12
    let yEnd = close + nz(a14, 0) * 2
    push(drawIds, new_line(xStart, yStart, xEnd, yEnd, sky, 2, "dashed"))
  end

  // Module 2: Reusing same local let names in sibling if block
  if true then
    let xStart = bar - 6
    let yStart = hi20
    let xEnd = bar + 8
    let yEnd = lo20
    push(drawIds, new_box(xStart, yStart, xEnd, yEnd, violet, fade(violet, 0.2), "Zone"))
  end

  // Module 3: Circle + right-side label using same local let names
  if true then
    let xStart = bar + 5
    let yStart = close
    push(drawIds, new_circle(bar - 2, close, bar + 2, close + nz(a14, 0), mint))
    push(drawIds, new_label(xStart, yStart, "Px: " + to_text(close), gold, "right", ink, "small"))
  end

  // Module 4: Sibling repeat loops reusing loop iterator & local let
  repeat k from 0 to 3
    let yStart = close + k * nz(a14, 0) * 0.5
    push(drawIds, new_line(bar + k * 2, yStart, bar + k * 2 + 1, yStart, rose, 1, "solid"))
  end

  repeat k from 0 to 2
    let yStart = close - k * nz(a14, 0) * 0.5
    push(drawIds, new_label(bar + k * 3 + 2, yStart, "T" + to_text(k), cyan, "above"))
  end

  // Module 5: HUD panel with merge_cells
  merge_cells(hud, 0, 0, 0, 1)
  cell_in(hud, 0, 0, symbol(), gold, "#0f172a", "center", "small", true)
  cell_in(hud, 1, 0, "Close", gray)
  cell_in(hud, 1, 1, to_text(close), mint)
  cell_in(hud, 2, 0, "HTF", gray)
  cell_in(hud, 2, 1, to_text(htfC), sky)
  cell_in(hud, 3, 0, "SH/SL", gray)
  cell_in(hud, 3, 1, to_text(sh20) + "/" + to_text(sl20), white)
end

draw e9 name "EMA9" color blue width 1
draw e21 name "EMA21" color yellow width 1
`;

describe("MersadScript Audit Fixes", () => {
  it("allows sibling if/repeat blocks under `if last then` to reuse local let names and iterators without [redefined]", () => {
    const def = parse(FIVE_MODULE_SCRIPT);
    const diags = check(def);
    expect(diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("still flags duplicate `let` inside the exact same block as [redefined]", () => {
    const src = `
indicator "DupInSameBlock" overlay
if last then
  let dup = 1
  let dup = 2
end
`;
    const diags = check(parse(src));
    expect(diags.some((d) => d.code === "redefined")).toBe(true);
  });

  it("isolates block-local let vars and repeat iterators from outer env and lastBarEnv", () => {
    const src = `
indicator "ScopeIsolation" overlay
let outerVal = 42
if last then
  let blockTemp = 999
  repeat k from 1 to 3
    let innerTemp = k * 10
  end
  repeat k from 1 to 2
    let innerTemp = k * 20
  end
end
draw outerVal name "K" color blue
`;
    const def = parse(src);
    expect(check(def).filter((d) => d.severity === "error")).toEqual([]);
    const res = evaluate(def, makeBars(20, 100), {});
    expect(res.series[0].values[19]).toBe(42);
    expect(res.lastBarEnv?.outerVal).toBe(42);
    expect(res.lastBarEnv?.blockTemp).toBeUndefined();
    expect(res.lastBarEnv?.innerTemp).toBeUndefined();
    expect(res.lastBarEnv?.k).toBeUndefined();

    // Runtime also preserves outer `let k` if a script bypasses check()
    const shadowDef = parse(`
indicator "ShadowGuard" overlay
let k = 42
if last then
  repeat k from 1 to 3
    let innerTemp = k
  end
end
draw k name "K" color blue
`);
    const shadowRes = evaluate(shadowDef, makeBars(10, 100), {});
    expect(shadowRes.series[0].values[9]).toBe(42);
  });

  it("runs cleanly across BTCUSDT, PEPEUSDT (< 0.00001), and SHIBUSDT with complete keep state reset", () => {
    const def = parse(FIVE_MODULE_SCRIPT);
    const btc = evaluate(def, makeBars(120, 95_000), {}, { symbol: "BTCUSDT" });
    const pepe = evaluate(def, makeBars(120, 0.00000842), {}, { symbol: "PEPEUSDT" });
    const shib = evaluate(def, makeBars(120, 0.00001234), {}, { symbol: "SHIBUSDT" });

    // Every symbol produces all drawing types + HUD panel
    for (const [sym, res] of [
      ["BTCUSDT", btc],
      ["PEPEUSDT", pepe],
      ["SHIBUSDT", shib],
    ] as const) {
      expect(res.drawings?.some((d) => d.type === "line")).toBe(true);
      expect(res.drawings?.some((d) => d.type === "box")).toBe(true);
      expect(res.drawings?.some((d) => d.type === "circle")).toBe(true);
      expect(res.drawings?.some((d) => d.type === "label")).toBe(true);
      expect(res.drawings?.some((d) => d.x2 > 119)).toBe(true);
      expect(res.panels?.[0]?.cells.length).toBeGreaterThanOrEqual(7);
      expect(res.panels?.[0]?.cells[0]?.text).toBe(sym);
      expect(res.lastBarEnv?.close).toBeGreaterThan(0);
    }

    // PEPEUSDT keep prevHigh does NOT leak BTCUSDT's 95000!
    expect(Number(pepe.lastBarEnv?.prevHigh)).toBeLessThan(0.001);
    expect(Number(shib.lastBarEnv?.prevHigh)).toBeLessThan(0.001);
    // Ultra-low-price formatting keeps significant digits (not "0")
    const pepeLabel = pepe.drawings?.find((d) => d.type === "label" && d.text?.startsWith("Px:"));
    expect(pepeLabel?.text).toMatch(/0\.0000\d+/);
    expect(pepeLabel?.text).not.toBe("Px: 0");
  });

  it("handles short bar histories (< 100 bars) and NaN period inputs without NaN/-Infinity cascades", () => {
    const src = `
indicator "ShortHistory" overlay
let e = ema(close, 14)
let a = atr(14)
let (ax, pdi, mdi) = adx(14)
let hi = highest(high, 100)
let lo = lowest(low, 100)
let sh = since_high(high, 100)
let sl = since_low(low, 100)
let h = htf("close", 240)
let pv = prev(close, 1)
let bad = highest(high, none)
draw e name "E" color blue
draw a name "A" color yellow
draw ax name "ADX" color mint
draw hi name "HI" color sky
draw lo name "LO" color rose
draw h name "HTF" color violet
draw bad name "BAD" color gray
`;
    const def = parse(src);
    expect(check(def).filter((d) => d.severity === "error")).toEqual([]);
    const res = evaluate(def, makeBars(45, 0.00000842), {}, { symbol: "NEWCOINUSDT" });
    for (const s of res.series) {
      for (const v of s.values) {
        if (v !== null) expect(Number.isFinite(v)).toBe(true);
      }
    }
    expect(res.series[0].values[44]).not.toBeNull();
    expect(res.series[1].values[44]).not.toBeNull();
    expect(res.series[6].values[44]).toBeNull();
  });

  it("aborts cleanly with loop_limit error when exceeding 5,000 turns per bar", () => {
    const src = `
indicator "LoopBomb" overlay
if last then
  let acc = 0
  repeat 5001
    acc := acc + 1
  end
end
`;
    const def = parse(src);
    expect(() => evaluate(def, makeBars(5, 100), {})).toThrow(/loop_limit|5000/);
  });

  it("warns in logs when hitting MAX_OBJECTS (500 per type) or receiving invalid drawing arguments", () => {
    const src = `
indicator "DrawLimits" overlay
if last then
  new_line(0, none, 2, 100, blue)
  panel_clear(99)
  repeat i from 0 to 505
    new_line(i, 100, i + 1, 101, sky)
  end
end
`;
    const def = parse(src);
    const res = evaluate(def, makeBars(10, 100), {});
    expect(res.drawings?.filter((d) => d.type === "line").length).toBe(500);
    expect(res.logs?.some((l) => l.includes("new_line"))).toBe(true);
    expect(res.logs?.some((l) => l.includes("panel_clear"))).toBe(true);
    expect(res.logs?.some((l) => l.includes("500"))).toBe(true);
  });
});
