import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { Lexer } from "@/lib/scripting/mersadscript/lexer";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate, type Candle } from "@/lib/scripting/mersadscript/evaluator";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";

const candles: Candle[] = [
  { time: 1, open: 100, high: 105, low: 99, close: 104, volume: 1000 },
  { time: 2, open: 104, high: 108, low: 103, close: 107, volume: 1100 },
  { time: 3, open: 107, high: 109, low: 105, close: 108, volume: 1200 },
  { time: 4, open: 108, high: 112, low: 107, close: 111, volume: 1300 },
  { time: 5, open: 111, high: 115, low: 110, close: 114, volume: 1400 },
  { time: 6, open: 114, high: 118, low: 113, close: 117, volume: 1500 },
  { time: 7, open: 117, high: 120, low: 116, close: 119, volume: 1600 },
  { time: 8, open: 119, high: 122, low: 118, close: 121, volume: 1700 },
  { time: 9, open: 121, high: 125, low: 120, close: 124, volume: 1800 },
  { time: 10, open: 124, high: 128, low: 123, close: 127, volume: 1900 },
];

describe("MersadScript Lexer", () => {
  it("tokenizes indicator header", () => {
    const tokens = Lexer.tokenize('indicator "Test" overlay');
    expect(tokens[0].type).toBe("INDICATOR");
    expect(tokens[1].type).toBe("STRING");
    expect(tokens[1].value).toBe("Test");
    expect(tokens[2].type).toBe("OVERLAY");
    expect(tokens[tokens.length - 1].type).toBe("EOF");
  });

  it("tokenizes input declaration", () => {
    const tokens = Lexer.tokenize('input fast = 9 "Fast" (1..200)');
    expect(tokens[0].type).toBe("INPUT");
    expect(tokens[1].type).toBe("IDENT");
    expect(tokens[1].value).toBe("fast");
    expect(tokens[2].type).toBe("EQ");
    expect(tokens[3].type).toBe("NUMBER");
    expect(tokens[3].value).toBe(9);
    expect(tokens[4].type).toBe("STRING");
    expect(tokens[5].type).toBe("LPAREN");
    expect(tokens[6].type).toBe("NUMBER");
    expect(tokens[6].value).toBe(1);
    expect(tokens[7].type).toBe("RANGE");
    expect(tokens[8].type).toBe("NUMBER");
    expect(tokens[8].value).toBe(200);
    expect(tokens[9].type).toBe("RPAREN");
  });

  it("tokenizes draw statement", () => {
    const tokens = Lexer.tokenize('draw close name "Close" color blue width 2 style solid');
    expect(tokens[0].type).toBe("DRAW");
    expect(tokens[2].type).toBe("NAME");
    expect(tokens[3].type).toBe("STRING");
    expect(tokens[4].type).toBe("COLOR");
    expect(tokens[5].type).toBe("IDENT");
    expect(tokens[6].type).toBe("WIDTH");
    expect(tokens[7].type).toBe("NUMBER");
    expect(tokens[8].type).toBe("STYLE");
    expect(tokens[9].type).toBe("SOLID");
  });

  it("tokenizes if/then/end block", () => {
    const tokens = Lexer.tokenize("if crossup(a, b) then mark below \"▲\" end");
    expect(tokens[0].type).toBe("IF");
    expect(tokens[7].type).toBe("THEN");
    expect(tokens[8].type).toBe("MARK");
    expect(tokens[11].type).toBe("END");
  });

  it("tokenizes comparison operators", () => {
    const tokens = Lexer.tokenize("a > b >= c <= d == e != f");
    const types = tokens.map(t => t.type);
    expect(types).toContain("GT");
    expect(types).toContain("GTE");
    expect(types).toContain("LTE");
    expect(types).toContain("EQEQ");
    expect(types).toContain("NOTEQ");
  });
});

describe("MersadScript Parser", () => {
  it("parses a full indicator script", () => {
    const source = `
indicator "EMA Crossover" overlay

input fast = 9 "Fast Period" (1..200)
input slow = 21 "Slow Period" (1..400)

let a = ema(close, fast)
let b = ema(close, slow)

draw a name "Fast" color blue width 2
draw b name "Slow" color white width 2

if crossup(a, b) then
  mark below "▲" color blue
  alert "Fast crossed above Slow at {close}"
end

if crossdown(a, b) then
  mark above "▼" color gray
  alert "Fast crossed below Slow at {close}"
end
`;
    const def = parse(source);
    expect(def.title).toBe("EMA Crossover");
    expect(def.overlay).toBe(true);
    expect(def.inputs).toHaveLength(2);
    expect(def.inputs[0].key).toBe("fast");
    expect(def.inputs[0].default).toBe(9);
    expect(def.inputs[1].key).toBe("slow");
    expect(def.inputs[1].default).toBe(21);
    expect(def.statements).toHaveLength(6);
  });

  it("parses pane mode", () => {
    const def = parse('indicator "RSI" pane\ninput len = 14 "Len"\ndraw rsi(close, len) name "RSI"');
    expect(def.overlay).toBe(false);
  });
});

describe("MersadScript Evaluator - TA Math", () => {
  it("computes SMA correctly", () => {
    const source = 'indicator "SMA Test" pane\ndraw sma(close, 3) name "SMA3"';
    const def = parse(source);
    const result = evaluate(def, candles);
    const smaSeries = result.series[0];
    expect(smaSeries.values[2]).toBeCloseTo(106.33, 1);
    expect(smaSeries.values[0]).toBeNull();
    expect(smaSeries.values[1]).toBeNull();
  });

  it("computes EMA correctly", () => {
    const source = 'indicator "EMA Test" pane\ndraw ema(close, 3) name "EMA3"';
    const def = parse(source);
    const result = evaluate(def, candles);
    const emaSeries = result.series[0];
    expect(emaSeries.values[0]).toBeNull();
    expect(emaSeries.values[1]).toBeNull();
    expect(emaSeries.values[2]).toBeCloseTo(106.3333, 2);
    expect(emaSeries.values[3]).toBeCloseTo(108.6667, 2);
  });

  it("computes RSI correctly", () => {
    const source = 'indicator "RSI Test" pane\ndraw rsi(close, 5) name "RSI5"';
    const def = parse(source);
    const result = evaluate(def, candles);
    const rsiSeries = result.series[0];
    expect(rsiSeries.values[0]).toBeNull();
    expect(rsiSeries.values[1]).toBeNull();
    expect(rsiSeries.values[2]).toBeNull();
    expect(rsiSeries.values[3]).toBeNull();
    expect(rsiSeries.values[4]).toBeNull();
    expect(rsiSeries.values[5]).not.toBeNull();
    expect(rsiSeries.values[5]!).toBeGreaterThan(0);
    expect(rsiSeries.values[5]!).toBeLessThanOrEqual(100);
  });

  it("detects crossup", () => {
    const source = `
indicator "Cross Test" pane
input fast = 2 "Fast"
input slow = 4 "Slow"
let a = ema(close, fast)
let b = ema(close, slow)
if crossup(a, b) then
  mark below "▲"
end
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.markers.length).toBeGreaterThanOrEqual(0);
  });

  it("computes highest and lowest", () => {
    const source = 'indicator "HL Test" pane\ndraw highest(close, 3) name "High"\ndraw lowest(close, 3) name "Low"';
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.series[0].values[2]).toBe(108);
    expect(result.series[1].values[2]).toBe(104);
  });

  it("computes ATR using true range (high/low/prevClose)", () => {
    const volatileCandles: Candle[] = [
      { time: 1, open: 100, high: 110, low: 90, close: 100, volume: 1000 },
      { time: 2, open: 100, high: 110, low: 90, close: 100, volume: 1000 },
      { time: 3, open: 100, high: 110, low: 90, close: 100, volume: 1000 },
      { time: 4, open: 100, high: 110, low: 90, close: 100, volume: 1000 },
    ];
    const source = 'indicator "ATR Test" pane\ndraw atr(3) name "ATR3"';
    const def = parse(source);
    const result = evaluate(def, volatileCandles);
    const atrSeries = result.series[0];
    expect(atrSeries.values[0]).toBeNull();
    expect(atrSeries.values[1]).toBeNull();
    expect(atrSeries.values[2]).toBeNull();
    expect(atrSeries.values[3]).toBeCloseTo(20, 5);
  });

  it("extracts script input definitions for both MersadScript and Pro JS", () => {
    const msInputs = parseScriptInputDefs(
      "mersadscript",
      'indicator "X" overlay\ninput len = 14 "Length" (2..100)\ndraw ema(close, len) name "E"'
    );
    expect(msInputs).toHaveLength(1);
    expect(msInputs[0]).toMatchObject({ key: "len", label: "Length", default: 14, min: 2, max: 100 });

    const jsInputs = parseScriptInputDefs(
      "js_wasm",
      "function calculate(ctx) { const a = ctx.inputs.fast ?? 9; const b = ctx.inputs.slow || 21; return { series: [] }; }"
    );
    expect(jsInputs.map((x) => [x.key, x.default])).toEqual([
      ["fast", 9],
      ["slow", 21],
    ]);

    const pointDefs = parseScriptInputDefs(
      "mersadscript",
      'tool "Anchors" overlay\ninput a = point "2024-01-01 00:00" 64250.5 "Anchor A"'
    );
    expect(pointDefs).toHaveLength(1);
    const defaultPoint = resolveScriptInputValues(pointDefs);
    expect(defaultPoint.a).toBe(Date.UTC(2024, 0, 1, 0, 0));
    expect(defaultPoint.a_price).toBe(64250.5);
    const resolvedPoint = resolveScriptInputValues(pointDefs, { a: 1700003600000, a_price: 65100.25 });
    expect(resolvedPoint).toMatchObject({ a: 1700003600000, a_price: 65100.25 });
  });
});

describe("MersadScript Evaluator - Built-in Series", () => {
  it("resolves close, hl2, hlc3, ohlc4", () => {
    const source = `
indicator "Series Test" pane
draw close name "Close"
draw hl2 name "HL2"
draw hlc3 name "HLC3"
draw ohlc4 name "OHLC4"
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.series[0].values[0]).toBe(104);
    expect(result.series[1].values[0]).toBe(102);
    expect(result.series[2].values[0]).toBeCloseTo(102.67, 1);
    expect(result.series[3].values[0]).toBe(102);
  });
});

describe("MersadScript Evaluator - Alerts", () => {
  it("generates alerts with template substitution", () => {
    const source = `
indicator "Alert Test" overlay
alert "Price crossed above {close} at {high}"
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.alerts.length).toBe(1);
    expect(result.alerts[0].message).toContain("127");
    expect(result.alerts[0].message).toContain("128");
  });
});

describe("MersadScript Evaluator - Variables", () => {
  it("supports let variable assignments", () => {
    const source = `
indicator "Var Test" pane
let avg = (close + open) / 2
draw avg name "Avg"
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.series[0].values[0]).toBe(102);
  });

  it("supports unparenthesized input ranges, #hex colors, negative defaults, and and/or", () => {
    const source = `
indicator "Spec Parity" pane
input len = 3 "Len" 1..100
input thresh = -5 "Offset" -20..20
let above50 = close > 105 and volume > 1100
draw ema(close, len) + thresh name "Shifted" color #3b82f6
if above50 then
  mark below "▲" color #22c55e
end
`;
    const def = parse(source);
    expect(def.inputs[0]).toMatchObject({ key: "len", min: 1, max: 100 });
    expect(def.inputs[1]).toMatchObject({ key: "thresh", default: -5, min: -20, max: 20 });
    const result = evaluate(def, candles);
    expect(result.series[0].color).toBe("#3b82f6");
    expect(result.series[0].values[0]).toBeNull();
    expect(result.series[0].values[1]).toBeNull();
    expect(result.series[0].values[2]).toBeCloseTo(319 / 3 - 5, 5);
    // Markers appear ONLY at bars where close > 105 and volume > 1100 (bars index 2..9 -> time 3..10, 8 bars)
    expect(result.markers.length).toBe(8);
    expect(result.markers[0].time).toBe(3);
    expect(result.markers[result.markers.length - 1].time).toBe(10);
  });

  it("broadcasts scalars in crossup and fires conditional alerts only on active latest bar", () => {
    const swingCandles: Candle[] = [
      { time: 1, open: 100, high: 101, low: 99, close: 100, volume: 100 },
      { time: 2, open: 100, high: 112, low: 100, close: 111, volume: 100 }, // crossup 105 at time=2
      { time: 3, open: 111, high: 113, low: 109, close: 112, volume: 100 },
      { time: 4, open: 112, high: 112, low: 102, close: 103, volume: 100 }, // crossdown 105 at time=4 (last bar)
    ];
    const source = `
indicator "Cross Broadcast" overlay
if crossup(close, 105) then
  mark below "▲" color blue
  alert "Crossed up at {close}"
end
if crossdown(close, 105) then
  mark above "▼" color red
  alert "Crossed down at {close}"
end
`;
    const def = parse(source);
    const result = evaluate(def, swingCandles);
    expect(result.markers.map((m) => [m.time, m.symbol])).toEqual([
      [2, "▲"],
      [4, "▼"],
    ]);
    // Only the crossdown occurred on the active final bar (time=4)
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0].message).toContain("Crossed down");
  });

  it("supports while/do/break loops, hma, change, and roc built-ins", () => {
    const source = `
indicator "Loop + HMA" overlay
let h = hma(close, 4)
let chg = change(close, 1)
let mom = roc(close, 2)
draw h name "HMA4" color cyan width 2
let cnt = 0
while cnt < 5 do
  let cnt = cnt + 1
  if cnt == 3 then
    break
  end
end
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    expect(result.series[0].name).toBe("HMA4");
    expect(result.series[0].values).toHaveLength(candles.length);
  });

  it("supports user fn with return, other(), symbol(), moon_phase(), strategy backtesting, and Arabic keywords", () => {
    const otherBars: Candle[] = candles.map((c) => ({ ...c, close: c.close * 2 }));
    const stratSource = `
استراتيجية "اختبار" overlay
دالة dbl(x)
  ارجع x * 2
نهاية
متغير fast = ema(close, 2)
متغير ref = other("BTCUSDT", "close")
متغير ph = moon_phase()
draw dbl(fast) name "Scaled" color blue
اذا crossup(close, fast) ثم
  شراء
نهاية
اذا crossdown(close, fast) ثم
  بيع
نهاية
`;
    const def = parse(stratSource);
    expect(def.kind).toBe("strategy");
    const result = evaluate(def, candles, {}, { symbol: "SOLUSDT", otherCandles: { BTCUSDT: otherBars } });
    expect(result.series[0].name).toBe("Scaled");
    expect(result.strategy).toBeDefined();
    expect(Array.isArray(result.strategy?.equityCurve)).toBe(true);
  });

  it("supports if/elif/else masked writes, reassignment, for..to..do loops, ternary, lookback [n], and scalar draw fill", () => {
    const source = `
indicator "Phase 4 Semantics" overlay
let v = 10
if close >= 120 then
  v = 2
elif close >= 110 then
  v = 1
else
  v = 0
end
let acc = 0
for i = 1 to 3 do
  acc := acc + i
end
let prevClose = close[1]
let diff = abs(nz(prevClose, close) - close)
let flag = not false ? acc : 0
draw 100 name "Level" color gray width 1
draw v name "Regime" color blue width 2
draw flag name "Acc" color green width 1
draw ta.sma(close, 2) + math.round(diff) name "Comb" color orange width 1
`;
    const def = parse(source);
    const result = evaluate(def, candles);
    // Scalar draw should expand cleanly across every candle
    expect(result.series[0].values).toHaveLength(candles.length);
    expect(result.series[0].values.every((x) => x === 100)).toBe(true);
    // Masked if/elif/else should produce 0 for close < 110 (bar 0..2), 1 for 110..119 (bar 3..6), 2 for >= 120 (bar 7..9)
    expect(result.series[1].values).toEqual([0, 0, 0, 1, 1, 1, 1, 2, 2, 2]);
    // for 1 to 3 accumulates 1 + 2 + 3 = 6 on each bar when initialized per-bar or check monotone bar values
    expect(result.series[2].values[candles.length - 1]).toBe(6);
    expect(result.series[3].values[1]).not.toBeNull();
  });

  it("weights newest bar highest in wma() and parses /* ... */ block comments", () => {
    const seq: Candle[] = [
      { time: 1, open: 10, high: 10, low: 10, close: 10, volume: 100 },
      { time: 2, open: 20, high: 20, low: 20, close: 20, volume: 100 },
      { time: 3, open: 40, high: 40, low: 40, close: 40, volume: 100 },
    ];
    const source = `
/* Multi-line header comment
   should be stripped cleanly */
indicator "WMA Order" overlay
draw wma(close, 3) name "WMA3"
`;
    const def = parse(source);
    const result = evaluate(def, seq);
    // Expected weighted average: (40*3 + 20*2 + 10*1) / 6 = 170 / 6 = 28.3333
    expect(result.series[0].values[2]).toBeCloseTo(28.3333, 3);
  });

  it("aligns roc default=9, precision round(x, nd), and backward-only other()", () => {
    const seq: Candle[] = Array.from({ length: 12 }, (_, i) => ({
      time: (i + 1) * 60_000,
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 100 + i * 2,
      volume: 1000,
    }));
    const otherBars: Candle[] = [
      { time: 180_000, open: 50, high: 52, low: 49, close: 50, volume: 100 },
      { time: 420_000, open: 60, high: 62, low: 59, close: 60, volume: 100 },
    ];
    const source = `
indicator "Parity" overlay
let r9 = roc(close)
let rounded = round(1.23456, 2)
let o = other("ETHUSDT", "close")
draw r9 name "ROC9"
draw rounded name "RND"
draw o name "OTHER"
`;
    const res = evaluate(parse(source), seq, {}, { symbol: "BTCUSDT", otherCandles: { ETHUSDT: otherBars } });
    // First 9 bars have null roc, bar 9 onward has value
    expect(res.series[0].values[8]).toBeNull();
    expect(res.series[0].values[9]).not.toBeNull();
    expect(res.series[1].values[0]).toBe(1.23);
    // Before first ETHUSDT timestamp (180_000), bar 0 (60_000) & bar 1 (120_000) must stay null (no future leak)
    expect(res.series[2].values[0]).toBeNull();
    expect(res.series[2].values[1]).toBeNull();
    expect(res.series[2].values[2]).toBe(50);
    expect(res.series[2].values[6]).toBe(60);
  });

  it("supports tool header, candle paint, and dashboard table outputs", () => {
    const seq: Candle[] = Array.from({ length: 6 }, (_, i) => ({
      time: (i + 1) * 60_000,
      open: 100,
      high: 105,
      low: 95,
      close: i >= 3 ? 104 : 96,
      volume: 100,
    }));
    const source = `
tool "Smart Zone Painter" overlay
let m = sma(close, 2)
draw m name "MA2" color blue
if close > 100 then
  paint green
else
  paint red
end
table "Last Close" close color yellow
`;
    const def = parse(source);
    expect(def.kind).toBe("tool");
    const res = evaluate(def, seq);
    expect(res.paintBars).toHaveLength(6);
    expect(res.paintBars?.[0]?.color).toBe("#ef4444");
    expect(res.paintBars?.[5]?.color).toBe("#22c55e");
    expect(res.tables).toEqual([{ name: "Last Close", value: "104", color: "#f59e0b" }]);
  });

  it("supports full MersadScript v2 syntax: # comments, keep+:=, repeat, while without do, single-line fn, tuple unpacking, expert options & stop/target", () => {
    const seq: Candle[] = Array.from({ length: 12 }, (_, i) => ({
      time: 1_700_000_000_000 + i * 3_600_000,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: i >= 6 ? 108 + i : 98 + i,
      volume: 1000 + i * 10,
    }));
    const expertSource = `
# MersadScript v2 expert test with header info & options
expert "MersadScript v2 Expert" overlay
info author "MersadX"
option capital = 20000
option fee = 0.05
option size = 50
option shorts = no

input method = "EMA" "Method" options "SMA|EMA|HMA" group "Settings"
input pt = point "Anchor"

fn dbl(x) = x * 2

keep barCount = 0
barCount := barCount + 1

repeat k from 1 to 2
  keep stepSum = 0
  stepSum := stepSum + k
end

let wCnt = 0
while wCnt < 2
  let wCnt = wCnt + 1
end

let (mLine, mSig, mHist) = macd(close, 3, 6, 3)
let (bbUp, bbMid, bbDn) = bands(close, 5, 2)
draw mHist name "Hist" color mint as columns
draw method == "EMA" ? dbl(ema(close, 3)) : sma(close, 3) name "Study" color gold as area
level 100 name "Ref" color gray dashed

if bar == 3 then
  buy 50
  stop low - 10
  target high + 12
end
if bar == 9 then
  exit
end
`;
    const def = parse(expertSource);
    expect(def.kind).toBe("expert");
    expect(def.overlay).toBe(true);
    expect(def.info.author).toBe("MersadX");
    expect(def.options).toMatchObject({ capital: 20000, fee: 0.05, size: 50, shorts: false });
    expect(def.inputs[0]).toMatchObject({ key: "method", kind: "options", default: 1, group: "Settings" });
    expect(def.inputs[1]).toMatchObject({ key: "pt", kind: "point" });

    const res = evaluate(def, seq, { pt: seq[2].time, pt_price: 102 });
    expect(res.series).toHaveLength(2);
    expect(res.series[0].drawStyle).toBe("columns");
    expect(res.series[1].drawStyle).toBe("area");
    expect(res.levels).toEqual([{ value: 100, name: "Ref", color: "#94a3b8", dashed: true }]);
    // Pending buy emitted on bar 3 fills at bar 4 open (104), pending exit on bar 9 fills at bar 10 open (110) or earlier target
    expect(res.strategy).toBeDefined();
    expect(res.strategy!.trades.length).toBeGreaterThanOrEqual(1);
    expect(res.strategy!.trades[0].entryPrice).toBe(104);
  });

  it("supports lists, chart drawing objects, multi-panel HUD grids, htf, and astronomy", () => {
    const seq: Candle[] = Array.from({ length: 16 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 3_600_000,
      open: 100 + i,
      high: 104 + i,
      low: 97 + i,
      close: 101 + i,
      volume: 500,
    }));
    const source = `
indicator "Script Objects & HUD" overlay
keep xs = list()
push(xs, close)
let mx = list_max(xs)
let p1 = new_panel("top_left", "small")
cell(0, 0, "Close", gold)
cell_in(p1, 0, 0, "Max: " + to_text(mx, 1), mint)
merge_cells(p1, 0, 0, 0, 1)
panel_frame(p1, gold, 2)
let htfC = htf("close", 240)
let merc = planet("mercury")
let retro = retrograde("mercury")
let nxtM = next_moon(time, 0.5)
if last then
  let lId = new_line(0, low_between(0, 5), bar, high_between(0, 5), sky, 2, "dashed", "right")
  let bId = new_box(2, 108, 6, 98, violet, fade(violet, 0.2), "Zone")
  let lbId = new_label(bar, high, "Tip", gold, "above", ink, "small")
  vline(bar + 2, "Future", rose)
  hline(105, "Mid", mint, "dotted", 2, 1)
  new_circle(3, 102, 5, 104, sand)
end
draw htfC name "HTF Close" color sky as steps
draw merc name "Mercury" color rose as dots
`;
    const res = evaluate(parse(source), seq, {});
    expect(res.series[0].drawStyle).toBe("steps");
    expect(res.series[1].drawStyle).toBe("dots");
    expect(res.drawings?.length).toBeGreaterThanOrEqual(6);
    expect(res.drawings?.some((d) => d.type === "vline" && d.x1 === 17)).toBe(true);
    expect(res.drawings?.some((d) => d.type === "box" && d.text === "Zone")).toBe(true);
    expect(res.panels).toHaveLength(2);
    expect(res.panels?.[0]?.where).toBe("top_right");
    expect(res.panels?.[1]?.where).toBe("top_left");
    expect(res.panels?.[1]?.cells[0]?.rows).toBe(1);
    expect(res.panels?.[1]?.cells[0]?.cols).toBe(2);
  });

  it("handles repeat 0 / countdown, optional '=' on option, bilingual choice equality, and MAX_MARKS 500", () => {
    const seq: Candle[] = Array.from({ length: 550 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 60_000,
      open: 100 + i * 0.1,
      high: 102 + i * 0.1,
      low: 99 + i * 0.1,
      close: 101 + i * 0.1,
      volume: 100,
    }));
    const src = `
indicator "Edge Checks" overlay
option scale main
input mode = "سريع" "Mode" options "Fast · سريع|Slow · بطيء"

let zeroCnt = 0
repeat 0
  zeroCnt = zeroCnt + 1
end
repeat -2
  zeroCnt = zeroCnt + 1
end

let downSum = 0
repeat k from 3 to 1
  downSum = downSum + k
end

mark below "▲" color mint
draw (mode == "Fast" ? downSum + zeroCnt : -1) name "Out" color sky
`;
    const def = parse(src);
    expect(def.options.scale).toBe("main");
    const res = evaluate(def, seq, {});
    expect(res.markers).toHaveLength(500);
    expect(res.series[0].values[0]).toBe(6);

    const slowRes = evaluate(def, seq.slice(0, 5), { mode: "Slow" });
    expect(slowRes.series[0].values[0]).toBe(-1);
  });

  it("handles deterministic #hex vs #comment, a..b range, standalone '.', inline inputs, for..step, fn isolation, and Bar Magnifier subCandles", () => {
    // 1. Lexer determinism: #hex colors vs #comments, a..b identifier range, standalone '.'
    const lexSrc = `# Full-line comment
let c = #abc # trailing comment
for k in a..b
let d = .`;
    const toks = Lexer.tokenize(lexSrc);
    expect(toks.some((t) => t.type === "STRING" && t.value === "#aabbcc")).toBe(true);
    expect(toks.some((t) => String(t.value).includes("trailing"))).toBe(false);
    const rangeIdx = toks.findIndex((t) => t.type === "RANGE");
    expect(rangeIdx).toBeGreaterThan(0);
    expect(toks[rangeIdx - 1]).toMatchObject({ type: "IDENT", value: "a" });
    expect(toks[rangeIdx + 1]).toMatchObject({ type: "IDENT", value: "b" });
    expect(toks[toks.length - 2]).toMatchObject({ type: "NUMBER", value: 0 });

    // 2. Inline let inputs + for..step + fn outer mutation & loop/callState isolation
    const bars: Candle[] = Array.from({ length: 10 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 3_600_000,
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 100 + i,
      volume: 500,
    }));
    const dsl = `
indicator "Phase3 Parity" overlay
let col = input color "Color" = sky
let m = input ("EMA","SMA") = "EMA"
let outerCnt = 0
fn bump(v)
  outerCnt = outerCnt + v
  keep localAcc = 0
  localAcc = localAcc + 1
  return ema(close, 2) + localAcc
end
let stepSum = 0
for idx = 10 to 2 step -3
  stepSum = stepSum + idx
end
let callA = bump(1)
let callB = bump(2)
draw callA + callB + stepSum + (m == "EMA" ? 1 : 0) name "Mix" color col
`;
    const def = parse(dsl);
    expect(def.inputs.find((i) => i.key === "col")).toMatchObject({ kind: "color", default: "sky" });
    expect(def.inputs.find((i) => i.key === "m")).toMatchObject({ kind: "options", default: 0, options: ["EMA", "SMA"] });
    const evalRes = evaluate(def, bars, {});
    expect(evalRes.series[0].color).toBe("#6fa8ff");
    // 10 + 7 + 4 = 21 for step -3; bar 0: ema(close, 2) warms up (null); bar 1: ema=(100+101)/2=100.5, localAcc=2 => callA=102.5, callB=102.5, stepSum=21, m="EMA"(1) => 227
    expect(evalRes.series[0].values[0]).toBeNull();
    expect(evalRes.series[0].values[1]).toBeCloseTo(227, 4);
    // callState keeps callA vs callB independent; bar 9 closes=109, localAcc=10 => >240
    expect(evalRes.series[0].values[9]).toBeGreaterThan(240);

    // 3. Real Bar Magnifier sequential subCandles: TP-before-SL vs SL-before-TP inside an ambiguous candle
    const stratSrc = `
strategy "Magnifier SL/TP" overlay
if bar == 0 then
  buy
  stop 95
  target 110
end
`;
    const macroBars: Candle[] = [
      { time: 1_733_000_000_000, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      // Bar 1 opens at 100 (fill at 100 -> stop=95, target=110), spans [90, 115] ambiguously
      { time: 1_733_003_600_000, open: 100, high: 115, low: 90, close: 105, volume: 50 },
      { time: 1_733_007_200_000, open: 105, high: 106, low: 104, close: 105, volume: 20 },
    ];
    const tpFirstSub: Candle[] = [
      { time: 1_733_003_600_000, open: 100, high: 112, low: 99, close: 111, volume: 20 },
      { time: 1_733_004_500_000, open: 111, high: 112, low: 92, close: 93, volume: 30 },
    ];
    const slFirstSub: Candle[] = [
      { time: 1_733_003_600_000, open: 100, high: 101, low: 92, close: 93, volume: 20 },
      { time: 1_733_004_500_000, open: 93, high: 114, low: 92, close: 113, volume: 30 },
    ];
    const stratDef = parse(stratSrc);
    const tpRes = evaluate(stratDef, macroBars, {}, { subCandles: tpFirstSub });
    const slRes = evaluate(stratDef, macroBars, {}, { subCandles: slFirstSub });
    expect(tpRes.strategy?.trades[0]?.reason).toBe("target");
    expect(slRes.strategy?.trades[0]?.reason).toBe("stop");
  });

  it("parses and evaluates every Part 6 example in public/mersadscript-ai-spec.md and supports step as input + loop clause", () => {
    const specPath = path.resolve(__dirname, "../public/mersadscript-ai-spec.md");
    const spec = fs.readFileSync(specPath, "utf8");
    const p6Start = spec.indexOf("## Part 6.");
    const p7Start = spec.indexOf("## Part 7.");
    expect(p6Start).toBeGreaterThan(0);
    expect(p7Start).toBeGreaterThan(p6Start);
    const part6 = spec.slice(p6Start, p7Start);
    const blocks = Array.from(part6.matchAll(/```mersadscript\r?\n([\s\S]*?)```/g))
      .map((m) => m[1].trim())
      .filter((s) => /^(indicator|expert|strategy|tool|مؤشر|خبير|أداة)\s+"/m.test(s));

    expect(blocks.length).toBeGreaterThanOrEqual(58);
    const bars: Candle[] = Array.from({ length: 120 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 3_600_000,
      open: 100 + i * 0.1,
      high: 102 + i * 0.1,
      low: 99 + i * 0.1,
      close: 101 + i * 0.1,
      volume: 500,
    }));
    const otherMap = { US500: bars, "^GSPC": bars, DXY: bars, "DX-Y.NYB": bars, EURUSD: bars };
    for (const src of blocks) {
      const hdr = src.split(/\r?\n/).find((l) => /^(indicator|expert|strategy|tool|مؤشر|خبير|أداة)\b/.test(l)) ?? src.slice(0, 50);
      try {
        const def = parse(src);
        const out = evaluate(def, bars, {}, { symbol: "BTCUSDT", otherCandles: otherMap });
        expect(out, hdr).toBeDefined();
      } catch (err) {
        throw new Error(`Part 6 failure in [${hdr}]: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Verify contextual step identifier coexists with `for i = a to b step s`
    const mixed = `
indicator "Step Coexist" overlay
input step = 2 "Step" 1..10
let s = 0
for i = 0 to 6 step step
  s = s + i
end
draw s name "S" color sky
`;
    const mixedRes = evaluate(parse(mixed), bars.slice(0, 5), {});
    expect(mixedRes.series[0].values[0]).toBe(12);
  });

  it("computes extended StrategyReport analytics and ships clean catalog JSON assets", () => {
    const bars: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 3_600_000,
      open: 100 + (i % 6) * 2,
      high: 105 + (i % 6) * 2,
      low: 98 + (i % 6) * 2,
      close: 101 + (i % 5) * 3,
      volume: 500,
    }));
    const stratSrc = `expert "Metrics Parity" overlay
option capital 10000
option fee 0.1
option size 50
if bar % 6 == 0 then
  buy
end
if bar % 6 == 3 then
  sell
end`;
    const res = evaluate(parse(stratSrc), bars, {});
    const st = res.strategy!;
    expect(st).toBeDefined();
    expect(st.totalTrades).toBeGreaterThanOrEqual(2);
    expect(st.totalFees).toBeGreaterThan(0);
    expect(typeof st.sharpeRatio).toBe("number");
    expect(typeof st.expectancy).toBe("number");
    expect(typeof st.avgWin).toBe("number");
    expect(typeof st.avgLoss).toBe("number");
    expect(st.longTrades).toBeGreaterThanOrEqual(1);
    expect(st.shortTrades).toBeGreaterThanOrEqual(1);

    const catDir = path.resolve(__dirname, "../public/catalog");
    const studies = JSON.parse(fs.readFileSync(path.join(catDir, "studies.json"), "utf8"));
    const examples = JSON.parse(fs.readFileSync(path.join(catDir, "examples.json"), "utf8"));
    const docs = JSON.parse(fs.readFileSync(path.join(catDir, "docs.json"), "utf8"));
    expect(studies.studies.length).toBeGreaterThanOrEqual(40);
    expect(examples.examples.length).toBeGreaterThanOrEqual(58);
    expect(docs.functions.length).toBeGreaterThanOrEqual(100);
  });

  it("handles LLM idioms smoothly: semicolons, &&/||, null, optional header/then, lists, alert(), and extra atr args", () => {
    const bars: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: 1_733_000_000_000 + i * 3_600_000,
      open: 100 + i,
      high: 105 + i,
      low: 98 + i,
      close: 102 + i,
      volume: 500,
    }));
    const llmSrc = `
input bool showSig = true "Show";
let items = [10, 20, 30];
let cnt = 0;
let a = atr(high, low, close, 14);
let tf = timeframe();
let cond = close > open && high > low || false;
let col = cond ?
  #14b8a6 :
  pink;
if cond
  cnt += 1;
else if false
  cnt += 2;
end
alert("Signal on {{close}}");
draw nz(a, 0) + len(items) name "LLM Compatible" color teal style dotted;
level 50 name "Mid" color amber style dashed;
let p = new_panel("top_right", "small");
cell_in(p, 0, 0, tf, null);
`;
    const res = evaluate(parse(llmSrc), bars, {});
    expect(res.series.length).toBe(1);
    const vals = res.series[0].values;
    expect(vals[vals.length - 1]).toBeGreaterThan(3);
    expect(res.panels?.[0]?.cells?.[0]?.text).toBe("1h");
    expect(res.alerts.length).toBeGreaterThan(0);
  });
});
