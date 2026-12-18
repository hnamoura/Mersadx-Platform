import { StreamLanguage, type StringStream } from "@codemirror/language";
import { autocompletion, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { hoverTooltip } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { LEXER_KEYWORDS } from "@/lib/scripting/mersadscript/lexer";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";
import {
  BAR_SERIES,
  BUILTIN_FUNCS,
  CONSTANTS,
  FUNC_AR,
  NAMED_COLORS,
  POSITION_SERIES,
  SERIES_AR,
  check as checkMersadScript,
} from "@/lib/scripting/mersadscript/check";

export const KEYWORDS = new Set<string>([
  ...Object.keys(LEXER_KEYWORDS),
  "step",
  "خطوة",
  "بخطوة",
  "اعمدة",
]);

export const BUILTINS = new Set<string>([
  ...Object.keys(BUILTIN_FUNCS),
  ...Object.keys(FUNC_AR),
  // Extended completion aliases
  "rma", "alma", "vwma", "tr", "bbands", "keltner", "donchian", "stochrsi",
  "di_plus", "di_minus", "aroon_up", "aroon_down", "supertrend", "psar",
  "cmf", "mom", "tsi", "fisher", "vortex", "variance", "correlation",
  "pivothigh", "pivotlow", "valuewhen", "barssince", "cumsum",
  "log_msg", "line", "box", "label",
]);

export const SERIES_VARS = new Set<string>([
  ...BAR_SERIES,
  ...POSITION_SERIES,
  ...Object.keys(SERIES_AR),
  ...CONSTANTS,
  ...NAMED_COLORS,
]);

export const MERSADSCRIPT_DOCS: Record<string, { sig: string; doc: string }> = {
  avg: { sig: "avg(source, length)", doc: "Simple Moving Average of the last length values." },
  ema: { sig: "ema(source, length)", doc: "Exponential Moving Average over length bars." },
  sma: { sig: "sma(source, length)", doc: "Simple Moving Average over length bars." },
  wma: { sig: "wma(source, length)", doc: "Linearly Weighted Moving Average." },
  smooth: { sig: "smooth(source, length)", doc: "Wilder smoothing average (weight 1/length)." },
  hull: { sig: "hull(source, length)", doc: "Low-lag Hull Moving Average." },
  hma: { sig: "hma(source, length)", doc: "Low-lag Hull Moving Average." },
  rsi: { sig: "rsi(source, length)", doc: "Relative Strength Index (0–100)." },
  macd: { sig: "macd(source, fast, slow, signal)", doc: "Returns (line, signal, hist) — unpack with let (l, s, h) = macd(...)." },
  bands: { sig: "bands(source, length, mult)", doc: "Returns (upper, middle, lower) standard-deviation bands." },
  atr: { sig: "atr(length)", doc: "Average True Range volatility measure." },
  true_range: { sig: "true_range()", doc: "True range of the current bar." },
  bbands: { sig: "bbands(source, length, mult)", doc: "Bollinger Bands middle/upper/lower helper." },
  supertrend: { sig: "supertrend(length, mult)", doc: "ATR-based SuperTrend trailing stop line." },
  vwap: { sig: "vwap()", doc: "Session-anchored Volume Weighted Average Price (resets daily UTC)." },
  stoch: { sig: "stoch(length, k_smooth, d_smooth)", doc: "Returns (k, d) — unpack with let (k, d) = stoch(...)." },
  adx: { sig: "adx(length)", doc: "Returns (adx, plus_di, minus_di) — unpack with let (a, p, m) = adx(...)." },
  cci: { sig: "cci(length)", doc: "Commodity Channel Index." },
  mfi: { sig: "mfi(length)", doc: "Money Flow Index (0–100)." },
  obv: { sig: "obv()", doc: "On-Balance Volume." },
  willr: { sig: "willr(length)", doc: "Williams %R (-100 to 0)." },
  prev: { sig: "prev(source, back = 1)", doc: "Value of source k bars ago." },
  change: { sig: "change(source, back = 1)", doc: "Difference between current value and k bars ago." },
  pct: { sig: "pct(source, back = 1)", doc: "Percent change over k bars." },
  crossup: { sig: "crossup(a, b)", doc: "True when series a crosses strictly above series b on the current bar." },
  crossdown: { sig: "crossdown(a, b)", doc: "True when series a crosses strictly below series b on the current bar." },
  rising: { sig: "rising(source, length)", doc: "True when source rose on each of the last length bars." },
  falling: { sig: "falling(source, length)", doc: "True when source fell on each of the last length bars." },
  bars_since: { sig: "bars_since(cond)", doc: "Bars elapsed since cond was last true." },
  either: { sig: "either(x, fallback)", doc: "Returns x, or fallback when x is none." },
  highest: { sig: "highest(source, length)", doc: "Rolling maximum over length bars." },
  lowest: { sig: "lowest(source, length)", doc: "Rolling minimum over length bars." },
  stdev: { sig: "stdev(source, length)", doc: "Rolling sample standard deviation." },
  median_of: { sig: "median_of(source, length)", doc: "Rolling median over length bars." },
  since_high: { sig: "since_high(source, length)", doc: "Bars since the highest value in the window." },
  since_low: { sig: "since_low(source, length)", doc: "Bars since the lowest value in the window." },
  na: { sig: "na(x)", doc: "Returns true if value is null/NaN/undefined." },
  nz: { sig: "nz(x, fallback?)", doc: "Replaces missing/NaN value with fallback (default 0)." },
  htf: { sig: "htf(field, minutes, back = 0)", doc: "Higher-timeframe bar value built without look-ahead." },
  other: { sig: "other(symbol, field, back = 0)", doc: "Evaluates another symbol aligned as-of the current bar (e.g. BTCUSDT, US500)." },
  new_line: { sig: "new_line(bar1, price1, bar2, price2, color?, width?, style?, extend?)", doc: "Draws a line object and returns its id." },
  new_box: { sig: "new_box(bar1, top, bar2, bottom, color?, fill?, text?)", doc: "Draws a filled rectangle zone and returns its id." },
  new_label: { sig: "new_label(bar, price, text, color?, where?, text_color?, size?)", doc: "Draws a text label on the chart and returns its id." },
  vline: { sig: "vline(bar, text?, color?, style?, width?)", doc: "Draws a vertical line at a bar index." },
  hline: { sig: "hline(price, text?, color?, style?, width?, from_bar?)", doc: "Draws a horizontal price line." },
  new_circle: { sig: "new_circle(bar1, price1, bar2, price2, color?, fill?)", doc: "Draws a circle anchored on two points." },
  move: { sig: "move(id, bar1, price1, bar2?, price2?)", doc: "Moves an existing drawing object." },
  stretch: { sig: "stretch(id, bar2)", doc: "Extends the right endpoint of a line or box." },
  retext: { sig: "retext(id, text)", doc: "Updates the text of a label or box." },
  recolor: { sig: "recolor(id, color, fill?)", doc: "Updates the stroke and fill colors of an object." },
  restyle: { sig: "restyle(id, width?, style?, extend?, size?)", doc: "Updates line width/style/extend or label text size." },
  erase: { sig: "erase(idOrList)", doc: "Deletes a drawing object or every id in a list." },
  erase_all: { sig: "erase_all(type?)", doc: "Deletes all drawing objects, or only one type." },
  list: { sig: "list(...items)", doc: "Creates a mutable list (use keep to persist across bars)." },
  push: { sig: "push(xs, value)", doc: "Appends value to list xs and returns new length." },
  get: { sig: "get(xs, index)", doc: "Gets item at index (supports negative indices)." },
  len: { sig: "len(xs)", doc: "Returns item count of list xs." },
  panel: { sig: "panel(where, size?)", doc: "Positions the primary corner HUD panel." },
  new_panel: { sig: "new_panel(where, size?)", doc: "Creates an extra corner HUD panel and returns its id." },
  cell: { sig: "cell(row, col, text, color?, bg?, align?, size?, bold?)", doc: "Writes a cell into the primary HUD panel." },
  cell_in: { sig: "cell_in(panelId, row, col, text, ...)", doc: "Writes a cell into a specific HUD panel." },
  moon_phase: { sig: "moon_phase(time?)", doc: "Moon phase 0..1 (0 new, 0.5 full)." },
  next_moon: { sig: "next_moon(time, phase)", doc: "Timestamp in ms of the next target moon phase." },
  planet: { sig: "planet(name, time?, helio?)", doc: "Ecliptic longitude 0..360° for a planet." },
  retrograde: { sig: "retrograde(name, time?)", doc: "True while planet is in apparent retrograde motion." },
  to_text: { sig: "to_text(x, digits?)", doc: "Formats a number or value as text." },
  fade: { sig: "fade(color, alpha)", doc: "Applies 0..1 alpha opacity to a color." },
  bar_time: { sig: "bar_time(bar)", doc: "Open timestamp in ms for bar index (supports future bars)." },
  time_bar: { sig: "time_bar(timeMs)", doc: "Bar index for a timestamp in ms (supports future times)." },
  bar_date: { sig: "bar_date(bar, tz?)", doc: "Formatted date string for a bar index." },
  high_between: { sig: "high_between(bar1, bar2)", doc: "Highest high between two bar indices." },
  low_between: { sig: "low_between(bar1, bar2)", doc: "Lowest low between two bar indices." },
  symbol: { sig: "symbol()", doc: "Current chart symbol string in uppercase." },
  symbol_has: { sig: "symbol_has(text)", doc: "True when the chart symbol contains text." },
  in_session: { sig: "in_session(startHHMM, endHHMM, tz?)", doc: "True when bar opens inside the daily session window." },
  buy: { sig: "buy [sizePct]", doc: "Queues a strategy long entry on next bar open." },
  sell: { sig: "sell [sizePct]", doc: "Queues a strategy short entry on next bar open." },
  exit: { sig: "exit / close_pos", doc: "Closes open strategy position on next bar open." },
  stop: { sig: "stop price", doc: "Sets protective stop-loss level for current/pending trade." },
  target: { sig: "target price", doc: "Sets take-profit target level for current/pending trade." },
  close: { sig: "close", doc: "Current candle close price (supports close[n] lookback)." },
  open: { sig: "open", doc: "Current candle open price (supports open[n] lookback)." },
  high: { sig: "high", doc: "Current candle high price (supports high[n] lookback)." },
  low: { sig: "low", doc: "Current candle low price (supports low[n] lookback)." },
  volume: { sig: "volume", doc: "Current candle volume." },
  hlc3: { sig: "hlc3", doc: "Typical price: (high + low + close) / 3." },
  last: { sig: "last", doc: "True only on the newest loaded bar." },
  position: { sig: "position", doc: "Strategy position direction: 1 long, -1 short, 0 flat (experts only)." },
  entry_price: { sig: "entry_price", doc: "Entry price of open strategy position (experts only)." },
  bars_in_trade: { sig: "bars_in_trade", doc: "Bars elapsed since entering the current trade (experts only)." },
  equity: { sig: "equity", doc: "Current account equity including open PnL (experts only)." },
  profit: { sig: "profit", doc: "Open profit/loss of the current trade (experts only)." },
};

const COMPLETIONS: Completion[] = [
  ...Array.from(KEYWORDS).map((k) => ({ label: k, type: "keyword" as const })),
  ...Array.from(BUILTINS).map((fn) => ({
    label: fn,
    type: "function" as const,
    detail: MERSADSCRIPT_DOCS[fn]?.sig,
    info: MERSADSCRIPT_DOCS[fn]?.doc,
  })),
  ...Array.from(SERIES_VARS).map((v) => ({
    label: v,
    type: "variable" as const,
    info: MERSADSCRIPT_DOCS[v]?.doc,
  })),
];

const mersadStreamLanguage = StreamLanguage.define({
  token(stream: StringStream) {
    if (stream.eatSpace()) return null;
    if (stream.match("//") || stream.peek() === "#") {
      if (stream.peek() === "#") {
        // Highlight #rrggbb / #rrggbbaa / #rgb hex color literals distinctly as atoms
        if (stream.match(/^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\p{L}\p{N}_])/u)) {
          return "atom";
        }
      }
      stream.skipToEnd();
      return "comment";
    }
    const ch = stream.peek();
    if (ch === '"' || ch === "'" || ch === "“" || ch === "”") {
      const q = stream.next();
      const isSmart = q === "“" || q === "”";
      while (!stream.eol()) {
        const c = stream.next();
        if (c === "\\") stream.next();
        else if (isSmart ? c === "”" || c === "“" || c === '"' : c === q) break;
      }
      return "string";
    }
    if (stream.match(/^[0-9]+(_[0-9]+)*(\.[0-9]+(_[0-9]+)*)?/)) return "number";
    if (stream.match(/^[+\-*/%^=<>!:]=?/)) return "operator";
    if (stream.match(/^[\p{L}_][\p{L}\p{N}\p{Mn}_]*/u)) {
      const raw = stream.current().normalize("NFC");
      const word = raw.toLowerCase();
      if (KEYWORDS.has(raw) || KEYWORDS.has(word)) return "keyword";
      if (BUILTINS.has(raw) || BUILTINS.has(word)) return "variableName.function";
      if (SERIES_VARS.has(raw) || SERIES_VARS.has(word)) return "atom";
      return "variableName";
    }
    stream.next();
    return null;
  },
});

function completeMersadScript(context: CompletionContext) {
  const word = context.matchBefore(/[\p{L}\p{N}\p{Mn}_]+/u);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return { from: word.from, options: COMPLETIONS };
}

const mersadHoverTooltip = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos);
  const offset = pos - line.from;
  let start = offset;
  let end = offset;
  const wordChar = /[\p{L}\p{N}\p{Mn}_]/u;
  while (start > 0 && wordChar.test(line.text[start - 1])) start--;
  while (end < line.text.length && wordChar.test(line.text[end])) end++;
  const rawToken = line.text.slice(start, end).normalize("NFC");
  const token = rawToken.toLowerCase();
  const resolved = FUNC_AR[rawToken] ?? SERIES_AR[rawToken] ?? token;
  const entry = MERSADSCRIPT_DOCS[resolved] ?? MERSADSCRIPT_DOCS[token];
  if (!entry) return null;
  return {
    pos: line.from + start,
    end: line.from + end,
    above: true,
    create() {
      const dom = document.createElement("div");
      dom.style.padding = "6px 10px";
      dom.style.maxWidth = "280px";
      dom.style.fontSize = "12px";
      dom.style.lineHeight = "1.4";
      const sigEl = document.createElement("div");
      sigEl.style.fontFamily = "monospace";
      sigEl.style.fontWeight = "600";
      sigEl.textContent = entry.sig;
      const docEl = document.createElement("div");
      docEl.style.marginTop = "2px";
      docEl.style.opacity = "0.85";
      docEl.textContent = entry.doc;
      dom.appendChild(sigEl);
      dom.appendChild(docEl);
      return { dom };
    },
  };
});

export interface MersadLintItem {
  code: string;
  line: number;
  col: number;
  severity: "error" | "warning";
  message: string;
}

export function lintMersadScript(text: string, locale: "en" | "ar" = "en"): MersadLintItem[] {
  if (!text.trim()) return [];
  try {
    const def = parseMersadScript(text);
    const diags = checkMersadScript(def);
    return diags.map((d) => ({
      code: d.code,
      line: d.line,
      col: d.col,
      severity: d.severity,
      message: locale === "ar" ? `[${d.code}] ${d.ar}` : `[${d.code}] ${d.en}`,
    }));
  } catch (err: any) {
    const msg = String(err?.message || "Syntax error");
    const lineMatch = /(?:line|at)\s+(\d+)(?::(\d+))?/i.exec(msg);
    const colMatch = /col\s+(\d+)/i.exec(msg);
    const lineNo = lineMatch ? Math.max(1, Number(lineMatch[1])) : 1;
    const colNo = colMatch ? Math.max(1, Number(colMatch[1])) : lineMatch?.[2] ? Math.max(1, Number(lineMatch[2])) : 1;
    return [
      {
        code: "syntax",
        line: lineNo,
        col: colNo,
        severity: "error",
        message: msg,
      },
    ];
  }
}

function createMersadLinter(locale: "en" | "ar" = "en") {
  return linter((view): Diagnostic[] => {
    const items = lintMersadScript(view.state.doc.toString(), locale);
    return items.map((item) => {
      const lineNo = Math.min(view.state.doc.lines, Math.max(1, item.line));
      const line = view.state.doc.line(lineNo);
      const colOffset = Math.min(line.length, Math.max(0, item.col - 1));
      const from = line.from + colOffset;
      const to = Math.max(from + 1, line.to);
      return {
        from: Math.min(from, line.to),
        to: Math.min(Math.max(line.from + 1, to), view.state.doc.length),
        severity: item.severity,
        message: item.message,
      };
    });
  }, { delay: 350 });
}

export function mersadScriptExtensions(
  language: "mersadscript" | "js_wasm",
  locale: "en" | "ar" = "en"
): Extension[] {
  if (language === "js_wasm") {
    return [autocompletion()];
  }
  return [
    mersadStreamLanguage,
    autocompletion({ override: [completeMersadScript] }),
    mersadHoverTooltip,
    createMersadLinter(locale),
  ];
}
