import type { IndicatorDef, Statement, Expr } from "./parser";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SeriesResult {
  name: string;
  color: string;
  width: number;
  style: "solid" | "dashed" | "histogram";
  values: (number | null)[];
}

export interface MarkerResult {
  time: number;
  price: number;
  symbol: string;
  color: string;
  position: "above" | "below";
}

export interface AlertResult {
  time: number;
  price: number;
  message: string;
}

export interface StrategyTrade {
  side: "buy" | "sell";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  pnl: number;
  pnlPct: number;
}

export interface StrategyReport {
  trades: StrategyTrade[];
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  netProfit: number;
  netProfitPct: number;
  maxDrawdownPct: number;
  equityCurve: number[];
}

export interface PaintBarResult {
  bar: number;
  time: number;
  color: string;
}

export interface TableResult {
  name: string;
  value: string;
  color: string;
}

export interface EvalResult {
  series: SeriesResult[];
  markers: MarkerResult[];
  alerts: AlertResult[];
  paintBars?: PaintBarResult[];
  tables?: TableResult[];
  logs?: string[];
  strategy?: StrategyReport;
}

export interface EvaluateOptions {
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
}

const DEFAULT_COLORS = ["#3b82f6", "#ffffff", "#22c55e", "#ef4444", "#f59e0b", "#a855f7"];

function resolveColor(color?: string, index: number = 0): string {
  if (color) {
    const named: Record<string, string> = {
      blue: "#3b82f6", white: "#ffffff", red: "#ef4444", green: "#22c55e",
      yellow: "#f59e0b", purple: "#a855f7", gray: "#94a3b8", orange: "#fb923c",
    };
    return named[color.toLowerCase()] ?? color;
  }
  return DEFAULT_COLORS[index % DEFAULT_COLORS.length];
}

// ---- TA Functions ----

function sma(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(null); continue; }
    let sum = 0; let count = 0;
    for (let j = 0; j < len; j++) {
      const v = values[i - j];
      if (v !== null) { sum += v; count++; }
    }
    out.push(count > 0 ? sum / count : null);
  }
  return out;
}

function ema(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (len + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) { out.push(null); continue; }
    if (prev === null) prev = v;
    else prev = v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function wma(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(null); continue; }
    let sum = 0; let wsum = 0;
    for (let j = 0; j < len; j++) {
      const v = values[i - j];
      const weight = len - j;
      if (v !== null) { sum += v * weight; wsum += weight; }
    }
    out.push(wsum > 0 ? sum / wsum : null);
  }
  return out;
}

function rsi(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [null];
  const gains: number[] = [0]; const losses: number[] = [0];
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1]; const curr = values[i];
    if (prev === null || curr === null) { gains.push(0); losses.push(0); out.push(null); continue; }
    const change = curr - prev;
    gains.push(change > 0 ? change : 0);
    losses.push(change < 0 ? -change : 0);
    if (i < len) { out.push(null); continue; }
    let avgGain = 0; let avgLoss = 0;
    for (let j = 0; j < len; j++) { avgGain += gains[i - j]; avgLoss += losses[i - j]; }
    avgGain /= len; avgLoss /= len;
    if (avgLoss === 0) out.push(100);
    else {
      const rs = avgGain / avgLoss;
      out.push(100 - 100 / (1 + rs));
    }
  }
  return out;
}

function atr(candles: Candle[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 14));
  const out: (number | null)[] = [];
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    let tr = c.high - c.low;
    if (i > 0) {
      const pc = candles[i - 1].close;
      tr = Math.max(tr, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }
    trs.push(tr);
    if (i < n) {
      out.push(null);
      continue;
    }
    let sum = 0;
    for (let j = 0; j < n; j++) sum += trs[i - j];
    out.push(sum / n);
  }
  return out;
}

function stdev(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  const means = sma(values, len);
  for (let i = 0; i < values.length; i++) {
    if (means[i] === null) { out.push(null); continue; }
    let sum = 0; let count = 0;
    for (let j = 0; j < len; j++) {
      const v = values[i - j];
      if (v !== null) { sum += (v - means[i]!) ** 2; count++; }
    }
    out.push(count > 0 ? Math.sqrt(sum / count) : null);
  }
  return out;
}

function highest(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(null); continue; }
    let max: number | null = null;
    for (let j = 0; j < len; j++) {
      const v = values[i - j];
      if (v !== null && (max === null || v > max)) max = v;
    }
    out.push(max);
  }
  return out;
}

function lowest(values: (number | null)[], len: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(null); continue; }
    let min: number | null = null;
    for (let j = 0; j < len; j++) {
      const v = values[i - j];
      if (v !== null && (min === null || v < min)) min = v;
    }
    out.push(min);
  }
  return out;
}

function evalCross(
  a: (number | null)[] | number,
  b: (number | null)[] | number,
  direction: "up" | "down"
): boolean[] {
  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);
  const la = isArrA ? a : [a];
  const lb = isArrB ? b : [b];
  const len = Math.max(la.length, lb.length);
  const valAt = (arr: (number | null)[], isArr: boolean, idx: number) =>
    isArr ? (arr[idx] ?? null) : (arr[0] ?? null);
  const out: boolean[] = [];
  for (let i = 0; i < len; i++) {
    if (i === 0) {
      out.push(false);
      continue;
    }
    const ca = valAt(la, isArrA, i);
    const cb = valAt(lb, isArrB, i);
    const pa = valAt(la, isArrA, i - 1);
    const pb = valAt(lb, isArrB, i - 1);
    if (ca === null || cb === null || pa === null || pb === null) {
      out.push(false);
    } else if (direction === "up") {
      out.push(pa <= pb && ca > cb);
    } else {
      out.push(pa >= pb && ca < cb);
    }
  }
  return out;
}

function crossup(a: (number | null)[] | number, b: (number | null)[] | number): boolean[] {
  return evalCross(a, b, "up");
}

function crossdown(a: (number | null)[] | number, b: (number | null)[] | number): boolean[] {
  return evalCross(a, b, "down");
}

function hma(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(2, Math.round(len));
  const half = wma(values, Math.max(1, Math.floor(n / 2)));
  const full = wma(values, n);
  const diff = values.map((_, i) =>
    half[i] !== null && full[i] !== null ? 2 * half[i]! - full[i]! : null
  );
  return wma(diff, Math.max(1, Math.round(Math.sqrt(n))));
}

function change(values: (number | null)[], len = 1): (number | null)[] {
  const n = Math.max(1, Math.round(len));
  return values.map((v, i) =>
    i >= n && v !== null && values[i - n] !== null ? v - values[i - n]! : null
  );
}

function roc(values: (number | null)[], len = 9): (number | null)[] {
  const n = Math.max(1, Math.round(len));
  return values.map((v, i) => {
    const prev = i >= n ? values[i - n] : null;
    if (v === null || prev === null || prev === 0) return null;
    return ((v - prev) / prev) * 100;
  });
}

const TA_FUNCS: Record<string, (...args: any[]) => any> = {
  sma,
  ema,
  wma,
  hma,
  rsi,
  stdev,
  change,
  roc,
  highest,
  lowest,
  crossup,
  crossdown,
  abs: (v: any) => (Array.isArray(v) ? v.map((x) => (x === null ? null : Math.abs(x))) : Math.abs(Number(v ?? 0))),
  min: (a: any, b: any) => {
    if (Array.isArray(a) || Array.isArray(b)) {
      const la = Array.isArray(a) ? a : [a];
      const lb = Array.isArray(b) ? b : [b];
      const n = Math.max(la.length, lb.length);
      return Array.from({ length: n }, (_, i) => {
        const va = Array.isArray(a) ? la[i] : la[0];
        const vb = Array.isArray(b) ? lb[i] : lb[0];
        return va === null || vb === null ? null : Math.min(va, vb);
      });
    }
    return Math.min(Number(a ?? 0), Number(b ?? 0));
  },
  max: (a: any, b: any) => {
    if (Array.isArray(a) || Array.isArray(b)) {
      const la = Array.isArray(a) ? a : [a];
      const lb = Array.isArray(b) ? b : [b];
      const n = Math.max(la.length, lb.length);
      return Array.from({ length: n }, (_, i) => {
        const va = Array.isArray(a) ? la[i] : la[0];
        const vb = Array.isArray(b) ? lb[i] : lb[0];
        return va === null || vb === null ? null : Math.max(va, vb);
      });
    }
    return Math.max(Number(a ?? 0), Number(b ?? 0));
  },
  sqrt: (v: any) => (Array.isArray(v) ? v.map((x) => (x === null || x < 0 ? null : Math.sqrt(x))) : Math.sqrt(Math.max(0, Number(v ?? 0)))),
  round: (v: any, nd: any = 0) => {
    const digits = Math.max(0, Math.min(8, Math.round(Number(nd ?? 0))));
    const scale = 10 ** digits;
    const fn = (n: number) => Math.round(n * scale) / scale;
    return Array.isArray(v)
      ? v.map((x) => (x === null || !Number.isFinite(x) ? null : fn(x)))
      : Number.isFinite(Number(v ?? 0))
        ? fn(Number(v ?? 0))
        : 0;
  },
  nz: (v: any, fallback: any = 0) => {
    const fb = Number(fallback ?? 0);
    return Array.isArray(v) ? v.map((x) => (x === null || x === undefined || Number.isNaN(x) ? fb : x)) : (v === null || v === undefined ? fb : v);
  },
  na: (v: any) => (Array.isArray(v) ? v.map((x) => x === null || x === undefined || Number.isNaN(x)) : v === null || v === undefined),
};

const BUILTIN_SERIES_MAP: Record<string, (candles: Candle[]) => (number | null)[]> = {
  open: (c) => c.map(x => x.open),
  high: (c) => c.map(x => x.high),
  low: (c) => c.map(x => x.low),
  close: (c) => c.map(x => x.close),
  volume: (c) => c.map(x => x.volume),
  hl2: (c) => c.map(x => (x.high + x.low) / 2),
  hlc3: (c) => c.map(x => (x.high + x.low + x.close) / 3),
  ohlc4: (c) => c.map(x => (x.open + x.high + x.low + x.close) / 4),
};

// ---- Expression Evaluator ----

function evalExpr(expr: Expr, ctx: EvalCtx): string | number | boolean | (number | null)[] | boolean[] | null {
  if (expr.kind === "literal") return expr.value;
  if (expr.kind === "ident") {
    if (ctx.scalars.has(expr.name)) return ctx.scalars.get(expr.name)!;
    const series = ctx.seriesCache.get(expr.name);
    if (series !== undefined) return series;
    const builtin = BUILTIN_SERIES_MAP[expr.name];
    if (builtin) return builtin(ctx.candles);
    const input = ctx.inputs[expr.name];
    if (input !== undefined) return typeof input === "number" ? input : Number(input);
    throw new Error(`Unknown identifier: ${expr.name}`);
  }
  if (expr.kind === "unary") {
    const v = evalExpr(expr.operand, ctx);
    if (expr.op === "-") {
      return Array.isArray(v) ? v.map((x) => (x === null ? null : -Number(x))) : -Number(v ?? 0);
    }
    return Array.isArray(v) ? v.map((x) => !Boolean(x)) : !Boolean(v);
  }
  if (expr.kind === "ternary") {
    const c = evalExpr(expr.condition, ctx);
    const t = evalExpr(expr.thenExpr, ctx);
    const e = evalExpr(expr.elseExpr, ctx);
    if (Array.isArray(c) || Array.isArray(t) || Array.isArray(e)) {
      const n = ctx.candles.length;
      return Array.from({ length: n }, (_, i) => {
        const cv = Array.isArray(c) ? Boolean(c[i]) : Boolean(c);
        const tv = Array.isArray(t) ? t[i] : t;
        const ev = Array.isArray(e) ? e[i] : e;
        return cv ? tv : ev;
      }) as (number | null)[];
    }
    return Boolean(c) ? t : e;
  }
  if (expr.kind === "index") {
    const targetVal = evalExpr(expr.target, ctx);
    const offRaw = evalExpr(expr.offset, ctx);
    const off = Math.max(0, Math.round(Number(Array.isArray(offRaw) ? offRaw[offRaw.length - 1] : offRaw) || 0));
    if (!Array.isArray(targetVal)) return targetVal;
    return targetVal.map((_, i) => (i - off >= 0 ? targetVal[i - off] : null)) as (number | null)[];
  }
  if (expr.kind === "call") {
    const cleanCallee = expr.callee.replace(/^(ta|math)\./, "");
    if (cleanCallee === "atr") {
      const lenArg = evalExpr(expr.args[0], ctx);
      const len = typeof lenArg === "number" ? lenArg : 14;
      return atr(ctx.candles, len);
    }
    if (cleanCallee === "symbol") {
      return ctx.symbol ?? "BTCUSDT";
    }
    if (cleanCallee === "symbol_has") {
      const needle = String(evalExpr(expr.args[0], ctx) ?? "").toUpperCase();
      return (ctx.symbol ?? "").toUpperCase().includes(needle);
    }
    if (cleanCallee === "moon_phase") {
      const SYNODIC = 2551442.896;
      const EPOCH_NEW = 947182440;
      return ctx.candles.map((c) => {
        const sec = c.time > 1e11 ? c.time / 1000 : c.time;
        const p = ((sec - EPOCH_NEW) / SYNODIC) % 1;
        return Number((p < 0 ? p + 1 : p).toFixed(4));
      });
    }
    if (cleanCallee === "other") {
      const rawSym = String(evalExpr(expr.args[0], ctx) ?? "").toUpperCase();
      const field = String(evalExpr(expr.args[1] ?? { kind: "literal", value: "close" }, ctx) ?? "close") as "open" | "high" | "low" | "close" | "volume";
      const src = ctx.otherCandles?.[rawSym];
      if (!src || src.length === 0) return ctx.candles.map(() => null);
      // Backward-only as-of lookup (never peeks at future bars)
      const sorted = [...src].sort((a, b) => a.time - b.time);
      return ctx.candles.map((c) => {
        let lo = 0;
        let hi = sorted.length - 1;
        let best = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (sorted[mid].time <= c.time) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        if (best < 0) return null;
        const match = sorted[best];
        return match ? (match[field] ?? match.close) : null;
      });
    }
    const userFn = ctx.userFns.get(cleanCallee) ?? ctx.userFns.get(expr.callee);
    if (userFn) {
      if (ctx.callDepth >= 16) throw new Error("Max function recursion depth exceeded");
      const argVals = expr.args.map((a) => evalExpr(a, ctx));
      const prevScalars = new Map(ctx.scalars);
      const prevSeries = new Map(ctx.seriesCache);
      userFn.params.forEach((p, idx) => {
        const v = argVals[idx];
        if (Array.isArray(v)) ctx.seriesCache.set(p, v as (number | null)[]);
        else if (v !== null && v !== undefined) ctx.scalars.set(p, v as any);
      });
      ctx.callDepth += 1;
      try {
        const sig = ctx.execFnBody(userFn.body);
        return sig?.kind === "return" ? sig.value : null;
      } finally {
        ctx.callDepth -= 1;
        ctx.scalars = prevScalars;
        ctx.seriesCache = prevSeries;
      }
    }
    const fn = TA_FUNCS[cleanCallee];
    if (!fn) throw new Error(`Unknown function: ${expr.callee}`);
    const args = expr.args.map(a => evalExpr(a, ctx));
    return fn(...args);
  }
  if (expr.kind === "binary") {
    if (expr.op === "=" && expr.left.kind === "ident") {
      const rhs = evalExpr(expr.right, ctx);
      if (Array.isArray(rhs)) {
        ctx.scalars.delete(expr.left.name);
        ctx.seriesCache.set(expr.left.name, rhs as (number | null)[]);
      } else if (rhs !== null) {
        ctx.seriesCache.delete(expr.left.name);
        ctx.scalars.set(expr.left.name, rhs);
      }
      return rhs;
    }
    const left = evalExpr(expr.left, ctx);
    const right = evalExpr(expr.right, ctx);
    if (Array.isArray(left) || Array.isArray(right)) {
      return evalVectorBinary(expr.op, left, right);
    }
    return evalScalarBinary(expr.op, left, right);
  }
  return null;
}

function evalVectorBinary(op: string, a: any, b: any): boolean[] | (number | null)[] {
  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);
  const la = isArrA ? a : [a];
  const lb = isArrB ? b : [b];
  const len = Math.max(la.length, lb.length);
  const out: any[] = [];
  for (let i = 0; i < len; i++) {
    const va = isArrA ? (la[i] ?? null) : (la[0] ?? null);
    const vb = isArrB ? (lb[i] ?? null) : (lb[0] ?? null);
    if (op === "=") { out.push(va); continue; }
    if (op === "and") { out.push(Boolean(va) && Boolean(vb)); continue; }
    if (op === "or") { out.push(Boolean(va) || Boolean(vb)); continue; }
    if (va === null || vb === null) { out.push(op === "=" ? null : false); continue; }
    switch (op) {
      case "+": out.push(va + vb); break;
      case "-": out.push(va - vb); break;
      case "*": out.push(va * vb); break;
      case "/": out.push(vb === 0 ? null : va / vb); break;
      case ">": out.push(va > vb); break;
      case "<": out.push(va < vb); break;
      case ">=": out.push(va >= vb); break;
      case "<=": out.push(va <= vb); break;
      case "==": out.push(va === vb); break;
      case "!=": out.push(va !== vb); break;
      default: out.push(null);
    }
  }
  return out;
}

function evalScalarBinary(op: string, a: any, b: any): any {
  if (op === "and") return Boolean(a) && Boolean(b);
  if (op === "or") return Boolean(a) || Boolean(b);
  if (op === "+") return a + b;
  if (op === "-") return a - b;
  if (op === "*") return a * b;
  if (op === "/") return b === 0 ? null : a / b;
  if (op === ">") return a > b;
  if (op === "<") return a < b;
  if (op === ">=") return a >= b;
  if (op === "<=") return a <= b;
  if (op === "==") return a === b;
  if (op === "!=") return a !== b;
  return null;
}

interface EvalCtx {
  candles: Candle[];
  inputs: Record<string, number | string | boolean>;
  seriesCache: Map<string, (number | null)[]>;
  scalars: Map<string, string | number | boolean>;
  userFns: Map<string, { params: string[]; body: Statement[] }>;
  execFnBody: (stmts: Statement[]) => { kind: "return"; value: any } | void;
  callDepth: number;
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
  colorIndex: number;
}

const MAX_WHILE_ITERATIONS = 500;

export function evaluate(
  def: IndicatorDef,
  candles: Candle[],
  inputs: Record<string, number | string | boolean> = {},
  options?: EvaluateOptions
): EvalResult {
  const ctx: EvalCtx = {
    candles,
    inputs,
    seriesCache: new Map(),
    scalars: new Map(),
    userFns: new Map(),
    execFnBody: () => undefined,
    callDepth: 0,
    symbol: options?.symbol,
    otherCandles: options?.otherCandles,
    colorIndex: 0,
  };

  // Resolve input defaults
  const resolvedInputs: Record<string, number | string | boolean> = {};
  for (const input of def.inputs) {
    resolvedInputs[input.key] = inputs[input.key] ?? input.default;
  }
  ctx.inputs = resolvedInputs;

  const series: SeriesResult[] = [];
  const markers: MarkerResult[] = [];
  const alerts: AlertResult[] = [];
  const paintMap = new Map<number, string>();
  const tables: TableResult[] = [];
  const tradeSignals: Array<{ bar: number; action: "buy" | "sell" | "close" }> = [];

  const executeStatements = (stmts: Statement[], activeMask?: boolean[]): any => {
    for (const stmt of stmts) {
      if (stmt.kind === "break") return "break";
      if (stmt.kind === "continue") return "continue";
      if (stmt.kind === "return") return { kind: "return", value: evalExpr(stmt.value, ctx) };
      if (stmt.kind === "fn") {
        ctx.userFns.set(stmt.name, { params: stmt.params, body: stmt.body });
        continue;
      }
      if (stmt.kind === "trade") {
        for (let i = 0; i < candles.length; i++) {
          if (!activeMask || activeMask[i]) {
            tradeSignals.push({ bar: i, action: stmt.action });
          }
        }
        continue;
      }
      if (stmt.kind === "paint") {
        const paintCol = resolveColor(stmt.color, ctx.colorIndex);
        for (let i = 0; i < candles.length; i++) {
          if (!activeMask || activeMask[i]) {
            paintMap.set(i, paintCol);
          }
        }
        continue;
      }
      if (stmt.kind === "table") {
        const rawVal = evalExpr(stmt.expr, ctx);
        const scalar = Array.isArray(rawVal) ? rawVal[rawVal.length - 1] : rawVal;
        const formatted =
          typeof scalar === "number" && Number.isFinite(scalar)
            ? String(Number(scalar.toPrecision(6)))
            : String(scalar ?? "--");
        tables.push({
          name: stmt.label,
          value: formatted,
          color: resolveColor(stmt.color, ctx.colorIndex),
        });
        continue;
      }
      if (stmt.kind === "draw") {
        const values = evalExpr(stmt.expr, ctx);
        const arr = (
          Array.isArray(values)
            ? values
            : candles.map(() => (typeof values === "number" ? values : values === true ? 1 : values === false ? 0 : null))
        ) as (number | null)[];
        series.push({
          name: stmt.name,
          color: resolveColor(stmt.color, ctx.colorIndex++),
          width: stmt.width ?? 1,
          style: stmt.style ?? "solid",
          values: arr,
        });
      } else if (stmt.kind === "mark") {
        if (candles.length === 0) continue;
        if (activeMask) {
          for (let i = 0; i < candles.length; i++) {
            if (!activeMask[i]) continue;
            const bar = candles[i];
            markers.push({
              time: bar.time,
              price: stmt.position === "below" ? bar.low : bar.high,
              symbol: stmt.symbol,
              color: resolveColor(stmt.color),
              position: stmt.position,
            });
          }
        } else {
          const last = candles[candles.length - 1];
          markers.push({
            time: last.time,
            price: stmt.position === "below" ? last.low : last.high,
            symbol: stmt.symbol,
            color: resolveColor(stmt.color),
            position: stmt.position,
          });
        }
      } else if (stmt.kind === "alert") {
        if (candles.length === 0) continue;
        const lastIdx = candles.length - 1;
        if (!activeMask || activeMask[lastIdx]) {
          const last = candles[lastIdx];
          alerts.push({
            time: last.time,
            price: last.close,
            message: stmt.template
              .replace(/\{close\}/g, String(last.close))
              .replace(/\{high\}/g, String(last.high))
              .replace(/\{low\}/g, String(last.low)),
          });
        }
      } else if (stmt.kind === "if") {
        const cond = evalExpr(stmt.condition, ctx);
        const condIsArr = Array.isArray(cond);
        const nextMask = Array.from({ length: candles.length }, (_, i) => {
          const cur = condIsArr ? Boolean(cond[i]) : Boolean(cond);
          return activeMask ? Boolean(activeMask[i] && cur) : cur;
        });
        if (nextMask.some(Boolean)) {
          const signal = executeStatements(stmt.body, nextMask);
          if (signal) return signal;
        }
        if (stmt.elseBody && stmt.elseBody.length > 0) {
          const elseMask = Array.from({ length: candles.length }, (_, i) => {
            const cur = condIsArr ? Boolean(cond[i]) : Boolean(cond);
            return activeMask ? Boolean(activeMask[i] && !cur) : !cur;
          });
          if (elseMask.some(Boolean)) {
            const signal = executeStatements(stmt.elseBody, elseMask);
            if (signal) return signal;
          }
        }
      } else if (stmt.kind === "for") {
        const startRaw = evalExpr(stmt.startExpr, ctx);
        const endRaw = evalExpr(stmt.endExpr, ctx);
        const sIdx = Math.round(Number(Array.isArray(startRaw) ? startRaw[startRaw.length - 1] : startRaw) || 0);
        const eIdx = Math.round(Number(Array.isArray(endRaw) ? endRaw[endRaw.length - 1] : endRaw) || 0);
        const step = eIdx >= sIdx ? 1 : -1;
        let guard = 0;
        for (let k = sIdx; step > 0 ? k <= eIdx : k >= eIdx; k += step) {
          if (++guard > MAX_WHILE_ITERATIONS) break;
          ctx.scalars.set(stmt.varName, k);
          const signal = executeStatements(stmt.body, activeMask);
          if (signal?.kind === "return") return signal;
          if (signal === "break") break;
        }
      } else if (stmt.kind === "while") {
        let iter = 0;
        while (iter < MAX_WHILE_ITERATIONS) {
          const cond = evalExpr(stmt.condition, ctx);
          const ok = Array.isArray(cond) ? Boolean(cond[cond.length - 1]) : Boolean(cond);
          if (!ok) break;
          iter++;
          const signal = executeStatements(stmt.body, activeMask);
          if (signal?.kind === "return") return signal;
          if (signal === "break") break;
        }
      } else if (stmt.kind === "let") {
        const values = evalExpr(stmt.value, ctx);
        if (stmt.name === "__expr_tmp") continue;
        if (activeMask && activeMask.some((m) => !m)) {
          const existingArr = ctx.seriesCache.get(stmt.name);
          const existingScalar = ctx.scalars.get(stmt.name);
          const merged: (number | null)[] = Array.from({ length: candles.length }, (_, i) => {
            if (activeMask[i]) {
              const v = Array.isArray(values) ? values[i] : values;
              return typeof v === "number" ? v : null;
            }
            if (existingArr) return existingArr[i] ?? null;
            return typeof existingScalar === "number" ? existingScalar : null;
          });
          ctx.scalars.delete(stmt.name);
          ctx.seriesCache.set(stmt.name, merged);
        } else if (Array.isArray(values)) {
          ctx.scalars.delete(stmt.name);
          ctx.seriesCache.set(stmt.name, values as (number | null)[]);
        } else if (values !== null) {
          ctx.seriesCache.delete(stmt.name);
          ctx.scalars.set(stmt.name, values);
        }
      }
    }
  };

  ctx.execFnBody = (body) => executeStatements(body);
  executeStatements(def.statements);

  // Strategy Backtester Simulation
  let strategy: StrategyReport | undefined;
  if (def.kind === "strategy" || tradeSignals.length > 0) {
    tradeSignals.sort((a, b) => a.bar - b.bar);
    const byBar = new Map<number, "buy" | "sell" | "close">();
    for (const s of tradeSignals) byBar.set(s.bar, s.action);

    const initialCap = 10000;
    let equity = initialCap;
    let peak = initialCap;
    let maxDd = 0;
    let openPos: { side: "buy" | "sell"; entryPrice: number; entryTime: number } | null = null;
    const trades: StrategyTrade[] = [];
    const equityCurve: number[] = [initialCap];

    for (let i = 0; i < candles.length; i++) {
      const bar = candles[i];
      const act = byBar.get(i);
      if (!act) continue;
      if (openPos && ((act === "close") || (act === "buy" && openPos.side === "sell") || (act === "sell" && openPos.side === "buy"))) {
        const rawPct =
          openPos.side === "buy"
            ? (bar.close - openPos.entryPrice) / openPos.entryPrice
            : (openPos.entryPrice - bar.close) / openPos.entryPrice;
        const pnl = equity * rawPct;
        equity = Math.max(0, equity + pnl);
        if (equity > peak) peak = equity;
        const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
        if (dd > maxDd) maxDd = dd;
        equityCurve.push(Number(equity.toFixed(2)));
        trades.push({
          side: openPos.side,
          entryTime: openPos.entryTime,
          entryPrice: openPos.entryPrice,
          exitTime: bar.time,
          exitPrice: bar.close,
          pnl: Number(pnl.toFixed(2)),
          pnlPct: Number((rawPct * 100).toFixed(2)),
        });
        openPos = null;
      }
      if (!openPos && (act === "buy" || act === "sell")) {
        openPos = { side: act, entryPrice: bar.close, entryTime: bar.time };
        markers.push({
          time: bar.time,
          price: act === "buy" ? bar.low : bar.high,
          symbol: act === "buy" ? "▲" : "▼",
          color: act === "buy" ? "#22c55e" : "#ef4444",
          position: act === "buy" ? "below" : "above",
        });
      }
    }

    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl < 0);
    const grossW = wins.reduce((s, t) => s + t.pnl, 0);
    const grossL = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    strategy = {
      trades,
      totalTrades: trades.length,
      winRate: trades.length > 0 ? (wins.length / trades.length) * 100 : 0,
      profitFactor: grossL > 0 ? grossW / grossL : grossW > 0 ? 99 : 0,
      netProfit: Number((equity - initialCap).toFixed(2)),
      netProfitPct: Number((((equity - initialCap) / initialCap) * 100).toFixed(2)),
      maxDrawdownPct: Number(maxDd.toFixed(2)),
      equityCurve,
    };
  }

  const paintBars: PaintBarResult[] = Array.from(paintMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([barIdx, color]) => ({
      bar: barIdx,
      time: candles[barIdx]?.time ?? 0,
      color,
    }));

  return {
    series,
    markers,
    alerts,
    ...(paintBars.length > 0 ? { paintBars } : {}),
    ...(tables.length > 0 ? { tables } : {}),
    strategy,
  };
}
