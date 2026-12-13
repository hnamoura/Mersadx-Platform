import { StreamLanguage, type StringStream } from "@codemirror/language";
import { autocompletion, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { hoverTooltip } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";

const KEYWORDS = new Set([
  "indicator", "strategy", "expert", "tool", "overlay", "pane", "input", "option", "info",
  "let", "keep", "draw", "level", "paint", "table", "name", "color", "width", "style", "as",
  "solid", "dashed", "histogram", "mark", "above", "below", "alert", "if", "then", "else", "elif",
  "while", "do", "for", "repeat", "from", "to", "break", "continue", "end", "fn", "return",
  "buy", "sell", "close_pos", "exit", "stop", "target", "and", "or", "not", "true", "false", "none", "null",
  "مؤشر", "استراتيجية", "خبير", "أداة", "اداة", "على_السعر", "تراكب", "نافذة", "منفصل", "مدخل",
  "خيار", "معلومة", "معلومات", "متغير", "اجعل", "احفظ", "ارسم", "مستوى", "لون_شمعة", "تلوين",
  "جدول", "باسم", "اسم", "بلون", "لون", "بسمك", "سمك", "نمط", "متصل", "متقطع",
]);

const BUILTINS = new Set([
  "ema", "sma", "wma", "hma", "rma", "alma", "vwma", "kama", "rsi", "macd", "atr", "tr", "bbands",
  "keltner", "donchian", "stoch", "stochrsi", "cci", "adx", "di_plus", "di_minus", "aroon_up", "aroon_down",
  "supertrend", "psar", "vwap", "obv", "mfi", "cmf", "roc", "mom", "tsi", "willr", "fisher", "vortex",
  "crossup", "crossdown", "crossover", "crossunder", "highest", "lowest", "stdev", "variance", "correlation",
  "pivothigh", "pivotlow", "valuewhen", "barssince", "change", "rising", "falling", "cumsum",
  "abs", "max", "min", "round", "floor", "ceil", "sqrt", "pow", "log", "exp", "clamp", "na", "nz",
  "other", "log_msg", "panel", "line", "box", "label",
]);

const SERIES_VARS = new Set([
  "open", "high", "low", "close", "volume", "time", "bar", "hl2", "hlc3", "ohlc4", "median", "typical",
  "اغلاق", "افتتاح", "اعلى", "ادنى", "حجم",
]);

export const MERSADSCRIPT_DOCS: Record<string, { sig: string; doc: string }> = {
  ema: { sig: "ema(source, length)", doc: "Exponential Moving Average over length bars." },
  sma: { sig: "sma(source, length)", doc: "Simple Moving Average over length bars." },
  rsi: { sig: "rsi(source, length)", doc: "Relative Strength Index (0–100 Wilder smoothed)." },
  macd: { sig: "macd(source, fast, slow, signal)", doc: "Returns MACD line (use macd_signal / macd_hist for components)." },
  atr: { sig: "atr(length)", doc: "Average True Range volatility measure." },
  bbands: { sig: "bbands(source, length, mult)", doc: "Bollinger Bands middle/upper/lower helper." },
  supertrend: { sig: "supertrend(length, mult)", doc: "ATR-based SuperTrend trailing stop line." },
  vwap: { sig: "vwap()", doc: "Session-anchored Volume Weighted Average Price." },
  stoch: { sig: "stoch(length, smoothK)", doc: "Stochastic Oscillator %K value." },
  adx: { sig: "adx(length)", doc: "Average Directional Index trend strength." },
  crossup: { sig: "crossup(a, b)", doc: "True when series a crosses strictly above series b on the current bar." },
  crossdown: { sig: "crossdown(a, b)", doc: "True when series a crosses strictly below series b on the current bar." },
  highest: { sig: "highest(source, length)", doc: "Rolling maximum over length bars." },
  lowest: { sig: "lowest(source, length)", doc: "Rolling minimum over length bars." },
  stdev: { sig: "stdev(source, length)", doc: "Rolling sample standard deviation." },
  pivothigh: { sig: "pivothigh(source, left, right)", doc: "Detects confirmed swing high pivot." },
  pivotlow: { sig: "pivotlow(source, left, right)", doc: "Detects confirmed swing low pivot." },
  na: { sig: "na(x)", doc: "Returns true if value is null/NaN/undefined." },
  nz: { sig: "nz(x, fallback?)", doc: "Replaces missing/NaN value with fallback (default 0)." },
  other: { sig: "other(symbol, expr)", doc: "Evaluates expression aligned on an external symbol feed (e.g. BTC.D, SPX)." },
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
      stream.skipToEnd();
      return "comment";
    }
    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
      const q = stream.next();
      while (!stream.eol()) {
        const c = stream.next();
        if (c === "\\") stream.next();
        else if (c === q) break;
      }
      return "string";
    }
    if (stream.match(/^[0-9]+(\.[0-9]+)?/)) return "number";
    if (stream.match(/^[+\-*/%^=<>!:]=?/)) return "operator";
    if (stream.match(/^[\p{L}_][\p{L}0-9_]*/u)) {
      const word = stream.current().toLowerCase();
      if (KEYWORDS.has(word) || KEYWORDS.has(stream.current())) return "keyword";
      if (BUILTINS.has(word)) return "variableName.function";
      if (SERIES_VARS.has(word)) return "atom";
      return "variableName";
    }
    stream.next();
    return null;
  },
});

function completeMersadScript(context: CompletionContext) {
  const word = context.matchBefore(/[\p{L}0-9_]+/u);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return { from: word.from, options: COMPLETIONS };
}

const mersadHoverTooltip = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos);
  const offset = pos - line.from;
  let start = offset;
  let end = offset;
  while (start > 0 && /[\w]/.test(line.text[start - 1])) start--;
  while (end < line.text.length && /[\w]/.test(line.text[end])) end++;
  const token = line.text.slice(start, end).toLowerCase();
  const entry = MERSADSCRIPT_DOCS[token];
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

const mersadLinter = linter((view): Diagnostic[] => {
  const text = view.state.doc.toString();
  if (!text.trim()) return [];
  try {
    parseMersadScript(text);
    return [];
  } catch (err: any) {
    const msg = String(err?.message || "Syntax error");
    const lineMatch = /line\s+(\d+)/i.exec(msg);
    const lineNo = lineMatch ? Math.min(view.state.doc.lines, Math.max(1, Number(lineMatch[1]))) : 1;
    const line = view.state.doc.line(lineNo);
    return [
      {
        from: line.from,
        to: Math.max(line.from + 1, line.to),
        severity: "error",
        message: msg,
      },
    ];
  }
}, { delay: 350 });

export function mersadScriptExtensions(language: "mersadscript" | "js_wasm"): Extension[] {
  if (language === "js_wasm") {
    return [autocompletion()];
  }
  return [
    mersadStreamLanguage,
    autocompletion({ override: [completeMersadScript] }),
    mersadHoverTooltip,
    mersadLinter,
  ];
}
