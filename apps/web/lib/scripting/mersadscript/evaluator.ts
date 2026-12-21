import {
  choiceIndex,
  type IndicatorDef,
  type Statement,
  type Expr,
  type DrawStmt,
  type InfoMeta,
} from "./parser";
import {
  moonPhaseAt,
  nextMoonAt,
  planetLongitude,
  isRetrogradeAt,
  resolveAstroBody,
} from "./astro";
import { makeError, MersadScriptFail } from "./errors";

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
  drawStyle?: "line" | "columns" | "dots" | "area" | "steps";
  values: (number | null)[];
  colors?: (string | null)[];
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
  bar?: number;
}

export interface LevelResult {
  value: number;
  name?: string;
  color: string;
  dashed: boolean;
}

export interface ScriptDrawingObject {
  id: number;
  type: "line" | "box" | "label" | "vline" | "hline" | "circle";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t1: number;
  t2: number;
  color: string;
  fill?: string;
  width: number;
  style: "solid" | "dashed" | "dotted";
  extend: "none" | "right" | "left" | "both";
  text?: string;
  where?: string;
  textColor?: string;
  size?: string;
}

export interface ScriptPanelCell {
  row: number;
  col: number;
  text: string;
  color?: string;
  bg?: string;
  align?: "left" | "center" | "right";
  size?: "tiny" | "small" | "normal" | "large" | "huge";
  bold?: boolean;
  rows?: number;
  cols?: number;
}

export interface ScriptPanelOutput {
  id: number;
  where: string;
  size?: string;
  frame?: { color?: string; width: number };
  border?: { color?: string; width: number };
  cells: ScriptPanelCell[];
}

export interface StrategyTrade {
  side: "buy" | "sell";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  pnl: number;
  pnlPct: number;
  barsHeld?: number;
  reason?: "signal" | "stop" | "target" | "exit" | "end";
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
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  avgBarsInTrade: number;
  buyHoldReturnPct: number;
  monthlyReturns: Array<{ month: string; pnl: number; pnlPct: number }>;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  longTrades: number;
  longWinRate: number;
  shortTrades: number;
  shortWinRate: number;
  totalFees: number;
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
  alertHistory?: AlertResult[];
  levels?: LevelResult[];
  drawings?: ScriptDrawingObject[];
  panels?: ScriptPanelOutput[];
  paintBars?: PaintBarResult[];
  tables?: TableResult[];
  info?: InfoMeta;
  logs?: string[];
  lastBarEnv?: Record<string, string | number | boolean | null>;
  strategy?: StrategyReport;
}

export interface EvaluateOptions {
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
  subCandles?: Candle[];
  theme?: "dark" | "light";
  locale?: "ar" | "en";
}

const DEFAULT_COLORS = ["#3b82f6", "#ffffff", "#22c55e", "#ef4444", "#f59e0b", "#a855f7"];

const NAMED_COLORS: Record<string, string> = {
  blue: "#3b82f6",
  white: "#ffffff",
  ink: "#17161a",
  red: "#ef4444",
  green: "#22c55e",
  yellow: "#f59e0b",
  purple: "#a855f7",
  gray: "#94a3b8",
  orange: "#fb923c",
  sky: "#6fa8ff",
  gold: "#ffb547",
  sand: "#c9b48a",
  rose: "#ff6a8c",
  mint: "#5fc9a8",
  violet: "#a08cff",
  cyan: "#06b6d4",
  pink: "#ec4899",
  teal: "#14b8a6",
  amber: "#f59e0b",
  black: "#09090b",
  lime: "#84cc16",
  aqua: "#22d3ee",
  silver: "#cbd5e1",
  indigo: "#6366f1",
  emerald: "#10b981",
  crimson: "#dc2626",
  coral: "#f97316",
  // Arabic color names
  "أزرق": "#3b82f6", "ازرق": "#3b82f6",
  "أبيض": "#ffffff", "ابيض": "#ffffff",
  "حبر": "#17161a",
  "رمادي": "#94a3b8",
  "ذهبي": "#ffb547", "أصفر": "#f59e0b", "اصفر": "#f59e0b",
  "وردي": "#ff6a8c", "أحمر": "#ef4444", "احمر": "#ef4444",
  "بنفسجي": "#a08cff",
  "سماوي": "#6fa8ff",
  "أخضر": "#22c55e", "اخضر": "#22c55e",
  "رملي": "#c9b48a",
};

function resolveColor(color?: unknown, index: number = 0, theme?: "dark" | "light"): string {
  if (typeof color === "string" && color.trim()) {
    const key = color.trim().toLowerCase();
    const mapped = NAMED_COLORS[key] ?? NAMED_COLORS[color.trim()] ?? color.trim();
    if (theme === "light" && mapped.toLowerCase() === "#ffffff") return "#17161a";
    return mapped;
  }
  return DEFAULT_COLORS[index % DEFAULT_COLORS.length];
}

const OTHER_ALIASES: Record<string, string> = {
  NAS100: "^NDX", NDX: "^NDX", NQ: "^NDX", US100: "^NDX", NASDAQ: "^IXIC",
  ES: "^GSPC", SPX: "^GSPC", SP500: "^GSPC", US500: "^GSPC",
  YM: "^DJI", DJI: "^DJI", DOW: "^DJI", US30: "^DJI",
  GOLD: "GC=F", XAU: "GC=F", XAUUSD: "GC=F", GOLDUSD: "GC=F",
  SILVER: "SI=F", XAG: "SI=F", XAGUSD: "SI=F",
  OIL: "CL=F", WTI: "CL=F", USOIL: "CL=F", CL: "CL=F",
  BRENT: "BZ=F", UKOIL: "BZ=F", NATGAS: "NG=F",
  BTC: "BTCUSDT", BTCUSD: "BTCUSDT", XBT: "BTCUSDT",
  ETH: "ETHUSDT", ETHUSD: "ETHUSDT",
  SOL: "SOLUSDT", BNB: "BNBUSDT",
  DXY: "DX-Y.NYB", DOLLAR: "DX-Y.NYB", USDX: "DX-Y.NYB",
};

function normalizeOtherSym(raw: unknown): string {
  const s = String(raw ?? "").toUpperCase().replace(/[\s/]/g, "").trim();
  return OTHER_ALIASES[s] ?? s;
}

const SERIES_AR: Record<string, string> = {
  "افتتاح": "open",
  "أعلى": "high", "اعلى": "high",
  "أدنى": "low", "ادنى": "low",
  "إغلاق": "close", "اغلاق": "close",
  "حجم": "volume",
  "وقت": "time",
  "شمعة": "bar",
  "أخيرة": "last", "اخيرة": "last",
};

const FUNC_AR: Record<string, string> = {
  "متوسط": "avg",
  "متوسط_أسي": "ema",
  "سابق": "prev",
  "تقاطع_صاعد": "crossup",
  "تقاطع_هابط": "crossdown",
  "أعلى_قيمة": "highest",
  "أدنى_قيمة": "lowest",
  "مجموع": "sum",
  "انحراف": "stdev",
  "قوة_نسبية": "rsi",
  "مدى_حقيقي": "atr",
  "قيمة_مطلقة": "abs",
  "تقريب": "round",
  "أكبر": "max",
  "أصغر": "min",
  "قائمة": "list",
  "أضف": "push",
  "اسحب": "pop",
  "عنصر": "get",
  "عدد": "len",
  "خط_جديد": "new_line",
  "خط_رأسي": "vline",
  "خط_أفقي": "hline",
  "دائرة_جديدة": "new_circle",
  "تاريخ_شمعة": "bar_date",
  "شمعة_الوقت": "time_bar",
  "أعلى_بين": "high_between",
  "أدنى_بين": "low_between",
  "الرمز": "symbol",
  "الرمز_يحوي": "symbol_has",
  "صندوق_جديد": "new_box",
  "لافتة_جديدة": "new_label",
  "حرّك": "move",
  "امسح": "erase",
  "امسح_الكل": "erase_all",
  "نسق": "restyle",
  "خلية": "cell",
  "لوحة": "panel",
  "لوحة_جديدة": "new_panel",
  "خلية_في": "cell_in",
  "تنسيق_خلية": "cell_style",
  "دمج_خلايا": "merge_cells",
  "إطار_لوحة": "panel_frame",
  "امسح_لوحة": "panel_clear",
  "نص": "to_text",
  "ساعة": "hour",
  "فريم_أعلى": "htf",
  "رمز_آخر": "other",
  "طور_القمر": "moon_phase",
  "القمر_التالي": "next_moon",
  "كوكب": "planet",
  "تراجع": "retrograde",
  // Common LLM aliases aligned with backend runner
  crossover: "crossup",
  crossunder: "crossdown",
  bollinger: "bands",
  bb: "bands",
  isna: "na",
  fmt: "to_text",
  tf_minutes: "bar_minutes",
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const truthy = (v: unknown): boolean => v === true || (isNum(v) && v !== 0) || (typeof v === "string" && v !== "");

function safeInt(raw: unknown, fallback: number, min = 1, max = 5000): number {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function toTextVal(v: unknown, digits?: number): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return `[${v.map((x) => toTextVal(x, digits)).join(", ")}]`;
  if (!isNum(v)) return "—";
  if (digits !== undefined) return v.toFixed(Math.max(0, Math.min(10, Math.floor(digits))));
  const abs = Math.abs(v);
  if (abs > 0 && abs < 0.001) {
    if (abs >= 1e-8) return v.toFixed(10).replace(/\.?0+$/, "");
    return v.toPrecision(6);
  }
  return String(Math.round(v * 1e6) / 1e6);
}

function hexFade(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}/i.test(hex)) return hex;
  const h = hex.replace("#", "").slice(0, 6);
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${h}${a}`;
}

function timeOfBarIndex(times: number[], barIdx: number): number {
  const n = times.length;
  if (!n || !Number.isFinite(barIdx)) return 0;
  const k = Math.round(barIdx);
  if (k >= 0 && k < n) return times[k];
  const gaps: number[] = [];
  for (let j = 1; j < Math.min(n, 50); j++) gaps.push(times[j] - times[j - 1]);
  gaps.sort((a, b) => a - b);
  const step = gaps.length ? gaps[gaps.length >> 1] : 60_000;
  return k < 0 ? times[0] + k * step : times[n - 1] + (k - n + 1) * step;
}

function barOfTimeMs(times: number[], ms: number): number | null {
  const n = times.length;
  if (!n || !Number.isFinite(ms)) return null;
  if (ms >= times[0] && ms <= times[n - 1]) {
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (times[m] <= ms) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
  const step = n > 1 ? timeOfBarIndex(times, n) - times[n - 1] : 60_000;
  if (!step) return ms < times[0] ? 0 : n - 1;
  return ms < times[0]
    ? -Math.ceil((times[0] - ms) / step)
    : n - 1 + Math.floor((ms - times[n - 1]) / step);
}

function stdevArr(vals: number[]): number {
  const m = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length);
}

function wmaArr(vals: number[]): number {
  const n = vals.length;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += vals[k] * (n - k);
  return sum / ((n * (n + 1)) / 2);
}

const MAX_LOOP_ITER = 5000;
const MAX_CALL_DEPTH = 24;
const MAX_OBJECTS = 500;
const MAX_PANELS = 8;
const MAX_CELL_ROWS = 30;
const MAX_CELL_COLS = 12;
const MAX_MARKS = 500;
const MAX_SCRIPT_LOGS = 64;

export function evaluate(
  def: IndicatorDef,
  candles: Candle[],
  inputs: Record<string, number | string | boolean> = {},
  options?: EvaluateOptions
): EvalResult {
  const n = candles.length;
  const times = candles.map((c) => c.time);
  const opens = candles.map((c) => c.open);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const theme = options?.theme;
  const errLocale: "ar" | "en" = options?.locale === "ar" ? "ar" : "en";
  const symbol = (options?.symbol ?? "BTCUSDT").toUpperCase();

  // Initialize inputs & point auxiliary inputs (<name>_price, <name>_bar)
  const resolvedInputs: Record<string, any> = {};
  for (const inp of def.inputs) {
    const rawVal = inputs[inp.key] ?? inp.default;
    let v: any = rawVal;
    if (inp.options && inp.options.length > 0 && typeof inp.default === "number" && typeof v === "string") {
      const idx = choiceIndex(inp.options, v);
      if (idx >= 0) v = idx;
      else if (/^\d+$/.test(v.trim())) v = Number(v.trim());
    }
    if (typeof v === "number" && !Number.isFinite(v)) v = inp.default;
    if (typeof v === "number") {
      if (inp.min !== undefined) v = Math.max(inp.min, v);
      if (inp.max !== undefined) v = Math.min(inp.max, v);
    }
    resolvedInputs[inp.key] = v;
    if (inp.kind === "point") {
      const t = typeof v === "number" ? v : 0;
      const b = t > 0 ? barOfTimeMs(times, t) : null;
      const pOverride = inputs[`${inp.key}_price`];
      const ptPrice = isNum(pOverride) ? pOverride : inp.pointPrice ?? 0;
      resolvedInputs[`${inp.key}_bar`] = b;
      resolvedInputs[`${inp.key}_price`] =
        !t ? null : ptPrice !== 0 ? ptPrice : b !== null && b >= 0 && b < n ? closes[b] : null;
    }
  }

  // Collect declared lets and keeps across script body
  const lets = new Set<string>();
  const keeps = new Set<string>();
  const userFns = new Map<string, { params: string[]; body: Statement[]; letNames: string[] }>();
  const collect = (stmts: Statement[]) => {
    for (const s of stmts) {
      if (s.kind === "let") {
        for (const nm of s.names ?? [s.name]) {
          if (nm !== "__expr_tmp" && !keeps.has(nm)) lets.add(nm);
        }
      } else if (s.kind === "keep") {
        keeps.add(s.name);
        lets.delete(s.name);
      } else if (s.kind === "if") {
        collect(s.body);
        if (s.elseBody) collect(s.elseBody);
      } else if (s.kind === "for" || s.kind === "while") {
        collect(s.body);
      } else if (s.kind === "fn") {
        const fnLets: string[] = [];
        const walkFn = (list: Statement[]) => {
          for (const fs of list) {
            if (fs.kind === "let" && !fs.isReassign) fnLets.push(...(fs.names ?? [fs.name]));
            else if (fs.kind === "if") {
              walkFn(fs.body);
              if (fs.elseBody) walkFn(fs.elseBody);
            } else if (fs.kind === "for" || fs.kind === "while") {
              walkFn(fs.body);
            }
          }
        };
        walkFn(s.body);
        userFns.set(s.name, { params: s.params, body: s.body, letNames: fnLets });
      }
    }
  };
  collect(def.statements);

  const env = new Map<string, any>();
  for (const [k, v] of Object.entries(resolvedInputs)) env.set(k, v);
  const hist = new Map<string, any[]>();
  for (const nm of lets) hist.set(nm, new Array(n).fill(null));
  for (const nm of keeps) hist.set(nm, new Array(n).fill(null));

  // Prepare draw outputs matching declaration order
  const drawStmts: DrawStmt[] = [];
  const collectDraws = (stmts: Statement[]) => {
    for (const s of stmts) {
      if (s.kind === "draw") drawStmts.push(s);
      else if (s.kind === "if") {
        collectDraws(s.body);
        if (s.elseBody) collectDraws(s.elseBody);
      } else if (s.kind === "for" || s.kind === "while") {
        collectDraws(s.body);
      }
    }
  };
  collectDraws(def.statements);

  const series: SeriesResult[] = drawStmts.map((d, idx) => ({
    name: d.name || `Plot ${idx + 1}`,
    color: resolveColor(undefined, idx, theme),
    width: d.width ?? 1,
    style: d.style ?? (d.drawStyle === "columns" ? "histogram" : "solid"),
    drawStyle: d.drawStyle ?? "line",
    values: new Array(n).fill(null),
    colors: new Array(n).fill(null),
  }));

  const levels: LevelResult[] = [];
  const levelIdxMap = new Map<string, number>();
  const markers: MarkerResult[] = [];
  const alerts: AlertResult[] = [];
  const alertHistory: AlertResult[] = [];
  const paintMap = new Map<number, string>();
  const tablesMap = new Map<string, TableResult>();

  // Drawing objects store (MersadScript 0.5)
  const objectsMap = new Map<number, ScriptDrawingObject>();
  const perTypeIds: Record<ScriptDrawingObject["type"], number[]> = {
    line: [], box: [], label: [], vline: [], hline: [], circle: [],
  };
  let nextObjId = 1;
  const scriptLogs: string[] = [];
  const objectLimitWarned = new Set<string>();
  let invalidDrawWarnCount = 0;
  let barLoopTurns = 0;
  const pushLog = (msg: string) => {
    if (scriptLogs.length < MAX_SCRIPT_LOGS) scriptLogs.push(msg);
  };
  const warnInvalidDraw = (fnName: string, reason: string) => {
    if (invalidDrawWarnCount < 10) {
      invalidDrawWarnCount++;
      pushLog(`[WARN] ${fnName}: ${reason}`);
    }
  };

  // Multi-panel corner grid HUD states
  type PanelInternal = {
    where: string;
    size?: string;
    frame?: { color?: string; width: number };
    border?: { color?: string; width: number };
    cells: Map<string, ScriptPanelCell>;
    merges: Map<string, [number, number]>;
  };
  const makePanel = (where = "top_right", size?: string): PanelInternal => ({
    where,
    size,
    cells: new Map(),
    merges: new Map(),
  });
  const panelStates: PanelInternal[] = [makePanel("top_right")];

  // Cross-symbol alignment cache (other())
  const otherAligned = new Map<string, { candles: Candle[]; idx: Int32Array }>();
  for (const [k, bars] of Object.entries(options?.otherCandles ?? {})) {
    if (!Array.isArray(bars) || bars.length === 0) continue;
    const sorted = [...bars].sort((a, b) => a.time - b.time);
    const idxArr = new Int32Array(n);
    let j = -1;
    for (let bIdx = 0; bIdx < n; bIdx++) {
      while (j + 1 < sorted.length && sorted[j + 1].time <= times[bIdx]) j++;
      idxArr[bIdx] = j;
    }
    otherAligned.set(normalizeOtherSym(k), { candles: sorted, idx: idxArr });
  }

  // Expert / Strategy next-bar-open backtester (handles option capital/fee/size/shorts + stop/target)
  const isStrategy = def.kind === "strategy" || def.kind === "expert";
  const initialCapital = isNum(def.options.capital) && def.options.capital > 0 ? Number(def.options.capital) : 10000;
  const feePct = isNum(def.options.fee) && def.options.fee >= 0 ? Number(def.options.fee) : 0;
  const defaultSizePct = isNum(def.options.size) && def.options.size > 0 ? Number(def.options.size) : 100;
  const allowShorts = def.options.shorts !== false;

  let cash = initialCapital;
  let qty = 0;
  let entryPrice = 0;
  let entryBar = -1;
  let entryTime = 0;
  let stopLevel: number | null = null;
  let targetLevel: number | null = null;
  let pendingOrder: { side: "buy" | "sell" | "exit" | "close"; sizePct?: number } | null = null;
  const takePendingOrder = (): { side: "buy" | "sell" | "exit" | "close"; sizePct?: number } | null => {
    const o = pendingOrder;
    pendingOrder = null;
    return o;
  };
  let pendingStop: number | null = null;
  let pendingTarget: number | null = null;
  let hasAnyOrder = isStrategy;
  let totalFees = 0;
  const tradeHistory: StrategyTrade[] = [];
  const equityCurve: number[] = [];

  const calcFee = (notional: number) => (Math.abs(notional) * feePct) / 100;
  const currentEquity = (px: number) => cash + qty * px;

  const closePosition = (px: number, barIdx: number, reason: StrategyTrade["reason"]) => {
    if (qty === 0) return;
    const side: "buy" | "sell" = qty > 0 ? "buy" : "sell";
    const absQ = Math.abs(qty);
    const entryFee = calcFee(absQ * entryPrice);
    const exitFee = calcFee(absQ * px);
    totalFees += entryFee + exitFee;
    cash += qty * px - exitFee;
    const gross = side === "buy" ? (px - entryPrice) * absQ : (entryPrice - px) * absQ;
    const pnl = gross - entryFee - exitFee;
    const cost = absQ * entryPrice;
    const barsHeld = entryBar >= 0 ? Math.max(0, barIdx - entryBar) : 0;
    tradeHistory.push({
      side,
      entryTime,
      entryPrice,
      exitTime: times[barIdx],
      exitPrice: px,
      pnl: Number(pnl.toFixed(2)),
      pnlPct: Number((cost > 0 ? (pnl / cost) * 100 : 0).toFixed(2)),
      barsHeld,
      reason,
    });
    const exitLbl = reason === "stop" ? "SL" : reason === "target" ? "TP" : "×";
    markers.push({
      time: times[barIdx],
      price: side === "buy" ? highs[barIdx] : lows[barIdx],
      symbol: exitLbl,
      color: pnl >= 0 ? "#22c55e" : "#f59e0b",
      position: side === "buy" ? "above" : "below",
    });
    if (entryBar >= 0) {
      addDrawingObj({
        type: "line",
        x1: entryBar,
        y1: entryPrice,
        x2: barIdx,
        y2: px,
        color: pnl >= 0 ? "#22c55e" : "#ef4444",
        width: 1.4,
        style: "dashed",
        extend: "none",
      });
    }
    qty = 0;
    stopLevel = null;
    targetLevel = null;
  };

  const openPosition = (side: "buy" | "sell", sizePct: number, px: number, barIdx: number) => {
    const eq = currentEquity(px);
    if (eq <= 0 || px <= 0) return;
    const q = (eq * Math.min(Math.max(0.01, sizePct), 100)) / 100 / px;
    qty = side === "buy" ? q : -q;
    cash -= qty * px + calcFee(q * px);
    entryPrice = px;
    entryBar = barIdx;
    entryTime = times[barIdx];
    stopLevel = pendingStop;
    targetLevel = pendingTarget;
    pendingStop = null;
    pendingTarget = null;
    markers.push({
      time: times[barIdx],
      price: side === "buy" ? lows[barIdx] : highs[barIdx],
      symbol: side === "buy" ? "▲" : "▼",
      color: side === "buy" ? "#22c55e" : "#ef4444",
      position: side === "buy" ? "below" : "above",
    });
  };

  // Call-site stateful store
  const callState = new Map<string, any>();
  let curBar = 0;
  let callDepth = 0;
  let colorSeq = 0;

  const seriesAt = (name: string, back: number): number | boolean | null => {
    const j = curBar - back;
    if (j < 0 || j >= n) return null;
    switch (name) {
      case "open": return opens[j];
      case "high": return highs[j];
      case "low": return lows[j];
      case "close": return closes[j];
      case "volume": return volumes[j];
      case "time": return times[j];
      case "bar": return j;
      case "hl2":
      case "median": return (highs[j] + lows[j]) / 2;
      case "hlc3":
      case "typical": return (highs[j] + lows[j] + closes[j]) / 3;
      case "hlcc4": return (highs[j] + lows[j] + closes[j] * 2) / 4;
      case "ohlc4": return (opens[j] + highs[j] + lows[j] + closes[j]) / 4;
      case "last": return j === n - 1;
      case "position": return qty > 0 ? 1 : qty < 0 ? -1 : 0;
      case "entry_price": return qty !== 0 ? entryPrice : null;
      case "bars_in_trade": return qty !== 0 ? curBar - entryBar : 0;
      case "equity": return currentEquity(closes[j]);
      case "profit": return qty !== 0 ? qty * (closes[j] - entryPrice) : 0;
    }
    return null;
  };

  const BUILTIN_SERIES_NAMES = new Set([
    "open", "high", "low", "close", "volume", "time", "bar",
    "hl2", "median", "hlc3", "typical", "hlcc4", "ohlc4", "last",
    "position", "entry_price", "bars_in_trade", "equity", "profit",
  ]);

  const resolveIdent = (name: string, locals: Map<string, any> | null, back = 0): any => {
    if (back === 0 && locals?.has(name)) return locals.get(name);
    if (back === 0 && env.has(name)) return env.get(name);
    const canonRaw = name === "bar_index" ? "bar" : name;
    const canon = SERIES_AR[canonRaw] ?? canonRaw;
    if (BUILTIN_SERIES_NAMES.has(canon)) return seriesAt(canon, back);
    const h = hist.get(name);
    if (h) {
      const idx = curBar - back;
      return idx >= 0 && idx < n ? (back === 0 ? env.get(name) ?? h[idx] : h[idx]) : null;
    }
    if (NAMED_COLORS[name] || NAMED_COLORS[name.toLowerCase()]) {
      return resolveColor(name, 0, theme);
    }
    if (name === "pi") return Math.PI;
    if (name === "na" || name === "none" || name === "null") return null;
    throw new Error(`Unknown identifier: ${name}`);
  };

  // Precomputed fast sparse lookup helper for high_between / low_between
  const extremeBetween = (b1Raw: any, b2Raw: any, hi: boolean): number | null => {
    if (!isNum(b1Raw) || !isNum(b2Raw) || n === 0) return null;
    const l = Math.max(0, Math.round(Math.min(b1Raw, b2Raw)));
    const r = Math.min(n - 1, Math.round(Math.max(b1Raw, b2Raw)));
    if (l > r) return null;
    let best = hi ? -Infinity : Infinity;
    for (let k = l; k <= r; k++) {
      best = hi ? Math.max(best, highs[k]) : Math.min(best, lows[k]);
    }
    return best;
  };

  const addDrawingObj = (obj: Omit<ScriptDrawingObject, "id" | "t1" | "t2">): number => {
    if (def.kind === "tool" && curBar < n - 1) return 0;
    if (
      !Number.isFinite(obj.x1) ||
      !Number.isFinite(obj.y1) ||
      !Number.isFinite(obj.x2) ||
      !Number.isFinite(obj.y2)
    ) {
      warnInvalidDraw(`new_${obj.type}`, "skipped drawing with non-finite coordinates");
      return 0;
    }
    const id = nextObjId++;
    const full: ScriptDrawingObject = {
      ...obj,
      id,
      t1: timeOfBarIndex(times, obj.x1),
      t2: timeOfBarIndex(times, obj.x2),
    };
    objectsMap.set(id, full);
    const q = perTypeIds[obj.type];
    q.push(id);
    if (q.length > MAX_OBJECTS) {
      const oldest = q.shift()!;
      objectsMap.delete(oldest);
      if (!objectLimitWarned.has(obj.type)) {
        objectLimitWarned.add(obj.type);
        pushLog(`[WARN] Object limit (${MAX_OBJECTS}) reached for "${obj.type}"; oldest objects evicted.`);
      }
    }
    return id;
  };

  const eraseDrawingObj = (id: any) => {
    if (id === null || id === undefined) return;
    if (Array.isArray(id)) {
      for (const item of id) eraseDrawingObj(item);
      id.length = 0;
      return;
    }
    if (!isNum(id)) return;
    const obj = objectsMap.get(id);
    if (!obj) return;
    objectsMap.delete(id);
    const q = perTypeIds[obj.type];
    const idx = q.indexOf(id);
    if (idx >= 0) q.splice(idx, 1);
  };

  const writePanelCell = (pIdRaw: number, args: any[], startIdx: number) => {
    const pIdx = Math.trunc(pIdRaw);
    const panel = Number.isFinite(pIdx) ? panelStates[pIdx] : undefined;
    if (!panel) {
      warnInvalidDraw("cell", `invalid panel id "${String(pIdRaw)}"`);
      return;
    }
    const row = Math.trunc(Number(args[startIdx] ?? 0));
    const col = Math.trunc(Number(args[startIdx + 1] ?? 0));
    if (!Number.isFinite(row) || !Number.isFinite(col) || row < 0 || col < 0 || row >= MAX_CELL_ROWS || col >= MAX_CELL_COLS) {
      warnInvalidDraw("cell", `cell coordinates (${args[startIdx]}, ${args[startIdx + 1]}) out of bounds`);
      return;
    }
    const key = `${row}:${col}`;
    if (!panel.cells.has(key) && panel.cells.size >= MAX_CELL_ROWS * MAX_CELL_COLS) return;
    const alignVal = args[startIdx + 5];
    const sizeVal = args[startIdx + 6];
    const boldVal = args[startIdx + 7];
    const sizes = ["tiny", "small", "normal", "large", "huge"] as const;
    panel.cells.set(key, {
      row,
      col,
      text: toTextVal(args[startIdx + 2]),
      color: typeof args[startIdx + 3] === "string" ? resolveColor(args[startIdx + 3], 0, theme) : undefined,
      bg: typeof args[startIdx + 4] === "string" ? resolveColor(args[startIdx + 4], 0, theme) : undefined,
      align: alignVal === "left" || alignVal === "center" || alignVal === "right" ? alignVal : undefined,
      size: isNum(sizeVal) ? sizes[Math.max(0, Math.min(4, Math.round(sizeVal)))] : sizes.find((x) => x === sizeVal),
      bold: boldVal !== undefined && boldVal !== null ? truthy(boldVal) : undefined,
    });
  };

  const evalCall = (expr: Extract<Expr, { kind: "call" }>, locals: Map<string, any> | null, path: string): any => {
    const stripped = expr.callee.replace(/^(ta|math)\./, "");
    const fn = FUNC_AR[stripped] ?? stripped;
    const siteKey = `${path}:d${callDepth}:${expr.callId}:${fn}`;
    let slot = callState.get(siteKey);
    if (!slot) {
      slot = { bufs: [] as number[][], st: {} as Record<string, any> };
      callState.set(siteKey, slot);
    }

    // Series argument historical view for stateful TA studies
    const argHistoryAt = (argIdx: number, back: number): any => {
      const a = expr.args[argIdx];
      if (!a) return null;
      if (a.kind === "ident" && !locals?.has(a.name)) {
        const canon = SERIES_AR[a.name] ?? a.name;
        const b = seriesAt(canon, back);
        if (b !== null) return b;
        const h = hist.get(a.name);
        if (h) {
          const j = curBar - back;
          return j >= 0 && j < n ? (back === 0 ? env.get(a.name) ?? h[j] : h[j]) : null;
        }
        return env.has(a.name) ? env.get(a.name) : null;
      }
      const buf: { bar: number; vals: any[] } = (slot.bufs[argIdx] ??= { bar: -1, vals: [] });
      if (buf.bar !== curBar) {
        const v = evalExpr(a, locals, `${siteKey}/arg${argIdx}`);
        buf.vals.push(v);
        buf.bar = curBar;
      }
      const idx = buf.vals.length - 1 - back;
      return idx >= 0 ? buf.vals[idx] : null;
    };

    const windowNums = (argIdx: number, lenRaw: any): number[] | null => {
      if (!isNum(lenRaw)) return null;
      const len = safeInt(lenRaw, 1, 1, 5000);
      const out: number[] = [];
      for (let k = 0; k < len; k++) {
        const v = argHistoryAt(argIdx, k);
        if (!isNum(v)) return null;
        out.push(v);
      }
      return out.length === len ? out : null;
    };

    const userFn = userFns.get(fn) ?? userFns.get(expr.callee);
    if (userFn) {
      if (callDepth >= MAX_CALL_DEPTH) throw new Error("Max function recursion depth exceeded");
      const argVals = expr.args.map((a) => evalExpr(a, locals, siteKey));
      const fnScope = new Map<string, any>();
      for (const ln of userFn.letNames) fnScope.set(ln, null);
      userFn.params.forEach((p, idx) => fnScope.set(p, argVals[idx] ?? null));
      callDepth++;
      try {
        const res = execBlock(userFn.body, fnScope, `${siteKey}/fn`);
        return res?.type === "return" ? res.value : null;
      } finally {
        callDepth--;
      }
    }

    const args = expr.args.map((a, idx) => evalExpr(a, locals, `${siteKey}/a${idx}`));
    const st = slot.st;

    const evalWarmupMa = (lenRaw: any, v: any, alphaForLen: (len: number) => number): number | null => {
      const len = safeInt(lenRaw, 14, 1, 5000);
      if (!isNum(v)) return st.val ?? null;
      if (st.bar !== curBar) {
        st.prevCount = st.count ?? 0;
        st.prevSum = st.sum ?? 0;
        st.prevVal = st.val ?? null;
        st.bar = curBar;
      }
      const cCount = (st.prevCount ?? 0) + 1;
      if (cCount < len) {
        st.count = cCount;
        st.sum = (st.prevSum ?? 0) + v;
        st.val = null;
      } else if (cCount === len) {
        st.count = cCount;
        st.sum = (st.prevSum ?? 0) + v;
        st.val = st.sum / len;
      } else {
        st.count = cCount;
        const alpha = alphaForLen(len);
        st.val = v * alpha + (st.prevVal as number) * (1 - alpha);
      }
      return st.val;
    };

    switch (fn) {
      case "sma":
      case "avg": {
        const win = windowNums(0, args[1]);
        return win ? win.reduce((s, x) => s + x, 0) / win.length : null;
      }
      case "ema":
        return evalWarmupMa(args[1], args[0], (len) => 2 / (len + 1));
      case "smooth":
        return evalWarmupMa(args[1], args[0], (len) => 1 / len);
      case "wma": {
        const win = windowNums(0, args[1]);
        return win ? wmaArr(win) : null;
      }
      case "hull":
      case "hma": {
        const len = safeInt(args[1], 9, 2, 5000);
        const half = Math.max(1, Math.floor(len / 2));
        const sq = Math.max(1, Math.round(Math.sqrt(len)));
        const winFull = windowNums(0, len);
        if (!winFull) return null;
        const winHalf = winFull.slice(0, half);
        const rawHma = 2 * wmaArr(winHalf) - wmaArr(winFull);
        if (st.bar !== curBar) {
          st.prevDs = [...(st.ds ?? [])];
          st.bar = curBar;
        }
        const ds = [rawHma, ...(st.prevDs ?? [])].slice(0, sq);
        st.ds = ds;
        return ds.length === sq ? wmaArr(ds) : null;
      }
      case "vwap": {
        const day = Math.floor((times[curBar] > 1e11 ? times[curBar] : times[curBar] * 1000) / 864e5);
        if (st.bar !== curBar) {
          st.prevDay = st.day ?? -1;
          st.prevPv = st.pv ?? 0;
          st.prevV = st.v ?? 0;
          st.bar = curBar;
        }
        const typ = (highs[curBar] + lows[curBar] + closes[curBar]) / 3;
        const vol = volumes[curBar] || 0;
        if (st.prevDay === day) {
          st.day = day;
          st.pv = st.prevPv + typ * vol;
          st.v = st.prevV + vol;
        } else {
          st.day = day;
          st.pv = typ * vol;
          st.v = vol;
        }
        return st.v > 0 ? st.pv / st.v : null;
      }
      case "sum": {
        const win = windowNums(0, args[1]);
        return win ? win.reduce((s, x) => s + x, 0) : null;
      }
      case "highest": {
        const win = windowNums(0, args[1]);
        return win ? Math.max(...win) : null;
      }
      case "lowest": {
        const win = windowNums(0, args[1]);
        return win ? Math.min(...win) : null;
      }
      case "stdev": {
        const win = windowNums(0, args[1]);
        return win ? stdevArr(win) : null;
      }
      case "median_of": {
        const win = windowNums(0, args[1]);
        if (!win) return null;
        const s = [...win].sort((a, b) => a - b);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
      }
      case "since_high": {
        const win = windowNums(0, args[1]);
        return win ? win.indexOf(Math.max(...win)) : null;
      }
      case "since_low": {
        const win = windowNums(0, args[1]);
        return win ? win.indexOf(Math.min(...win)) : null;
      }
      case "prev": {
        const k = args.length > 1 ? safeInt(args[1], 1, 0, 5000) : 1;
        return argHistoryAt(0, k);
      }
      case "change": {
        const k = args.length > 1 ? safeInt(args[1], 1, 1, 5000) : 1;
        const cur = argHistoryAt(0, 0);
        const prv = argHistoryAt(0, k);
        return isNum(cur) && isNum(prv) ? cur - prv : null;
      }
      case "roc":
      case "pct": {
        const defLen = fn === "pct" ? 1 : 9;
        const k = args.length > 1 ? safeInt(args[1], defLen, 1, 5000) : defLen;
        const cur = argHistoryAt(0, 0);
        const prv = argHistoryAt(0, k);
        return isNum(cur) && isNum(prv) && prv !== 0 ? ((cur - prv) / prv) * 100 : null;
      }
      case "crossup": {
        const x0 = argHistoryAt(0, 0);
        const y0 = argHistoryAt(1, 0);
        const x1 = argHistoryAt(0, 1);
        const y1 = argHistoryAt(1, 1);
        return isNum(x0) && isNum(y0) && isNum(x1) && isNum(y1) && x1 <= y1 && x0 > y0;
      }
      case "crossdown": {
        const x0 = argHistoryAt(0, 0);
        const y0 = argHistoryAt(1, 0);
        const x1 = argHistoryAt(0, 1);
        const y1 = argHistoryAt(1, 1);
        return isNum(x0) && isNum(y0) && isNum(x1) && isNum(y1) && x1 >= y1 && x0 < y0;
      }
      case "rising": {
        const len = safeInt(args[1], 1, 1, 5000);
        const v = windowNums(0, len + 1);
        if (!v) return false;
        for (let k = 0; k < len; k++) if (!(v[k] > v[k + 1])) return false;
        return true;
      }
      case "falling": {
        const len = safeInt(args[1], 1, 1, 5000);
        const v = windowNums(0, len + 1);
        if (!v) return false;
        for (let k = 0; k < len; k++) if (!(v[k] < v[k + 1])) return false;
        return true;
      }
      case "bars_since": {
        if (st.bar !== curBar) {
          st.prevCount = st.count ?? null;
          st.bar = curBar;
        }
        const hit = truthy(args[0]);
        st.count = hit ? 0 : st.prevCount === null ? null : (st.prevCount as number) + 1;
        return st.count;
      }
      case "either":
      case "nz": {
        const fb = args.length > 1 ? args[1] : 0;
        return args[0] === null || args[0] === undefined || (typeof args[0] === "number" && !Number.isFinite(args[0]))
          ? fb
          : args[0];
      }
      case "na":
        return args[0] === null || args[0] === undefined || (typeof args[0] === "number" && !Number.isFinite(args[0]));
      case "rsi": {
        const len = safeInt(args[1], 14, 1, 5000);
        const v0 = argHistoryAt(0, 0);
        const v1 = argHistoryAt(0, 1);
        if (curBar === 0 || !isNum(v0) || !isNum(v1)) return null;
        const gains: number[] = [];
        const losses: number[] = [];
        for (let k = 0; k < len; k++) {
          const cur = argHistoryAt(0, k);
          const prv = argHistoryAt(0, k + 1);
          if (!isNum(cur) || !isNum(prv)) return null;
          const d = cur - prv;
          gains.push(d > 0 ? d : 0);
          losses.push(d < 0 ? -d : 0);
        }
        const ag = gains.reduce((s, x) => s + x, 0) / len;
        const al = losses.reduce((s, x) => s + x, 0) / len;
        return al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      }
      case "true_range": {
        const tr = highs[curBar] - lows[curBar];
        return curBar === 0
          ? tr
          : Math.max(tr, Math.abs(highs[curBar] - closes[curBar - 1]), Math.abs(lows[curBar] - closes[curBar - 1]));
      }
      case "atr": {
        const lenRaw = args.length >= 2 ? args[args.length - 1] : args[0];
        const len = safeInt(lenRaw, 14, 1, 1000);
        if (curBar < len) return null;
        let sum = 0;
        for (let k = 0; k < len; k++) {
          const j = curBar - k;
          const pc = j > 0 ? closes[j - 1] : closes[0];
          const tr = Math.max(highs[j] - lows[j], Math.abs(highs[j] - pc), Math.abs(lows[j] - pc));
          sum += tr;
        }
        return sum / len;
      }
      case "macd": {
        const f = safeInt(args[1], 12, 1, 5000);
        const sl = safeInt(args[2], 26, 1, 5000);
        const sg = safeInt(args[3], 9, 1, 5000);
        const v = args[0];
        if (!isNum(v)) return [null, null, null];
        if (st.bar !== curBar) {
          st.pEf = st.ef ?? null;
          st.pEs = st.es ?? null;
          st.pSg = st.sig ?? null;
          st.bar = curBar;
        }
        const kf = 2 / (f + 1), ks = 2 / (sl + 1), kg = 2 / (sg + 1);
        st.ef = st.pEf === null ? v : v * kf + st.pEf * (1 - kf);
        st.es = st.pEs === null ? v : v * ks + st.pEs * (1 - ks);
        const line = st.ef - st.es;
        st.sig = st.pSg === null ? line : line * kg + st.pSg * (1 - kg);
        return [line, st.sig, line - st.sig];
      }
      case "bands": {
        const len = safeInt(args[1], 20, 1, 5000);
        const mult = isNum(args[2]) ? args[2] : 2;
        const win = windowNums(0, len);
        if (!win) return [null, null, null];
        const m = win.reduce((s, x) => s + x, 0) / win.length;
        const d = stdevArr(win);
        return [m + mult * d, m, m - mult * d];
      }
      case "stoch": {
        const stochArgs = args.length >= 6 ? args.slice(-3) : args;
        const len = safeInt(stochArgs[0], 14, 1, 1000);
        const ks = safeInt(stochArgs[1], 3, 1, 500);
        const ds = safeInt(stochArgs[2], 3, 1, 500);
        if (curBar < len - 1) return [null, null];
        let hh = -Infinity, ll = Infinity;
        for (let j = curBar - len + 1; j <= curBar; j++) {
          hh = Math.max(hh, highs[j]);
          ll = Math.min(ll, lows[j]);
        }
        const raw = hh === ll ? 50 : ((closes[curBar] - ll) / (hh - ll)) * 100;
        if (st.bar !== curBar) {
          st.pRaw = [...(st.rawArr ?? [])];
          st.pK = [...(st.kArr ?? [])];
          st.bar = curBar;
        }
        const rawArr = [raw, ...(st.pRaw ?? [])].slice(0, ks);
        st.rawArr = rawArr;
        if (rawArr.length < ks) return [null, null];
        const kv = rawArr.reduce((s, x) => s + x, 0) / ks;
        const kArr = [kv, ...(st.pK ?? [])].slice(0, ds);
        st.kArr = kArr;
        return [kv, kArr.length === ds ? kArr.reduce((s, x) => s + x, 0) / ds : null];
      }
      case "adx": {
        const len = safeInt(args[0], 14, 1, 1000);
        if (curBar === 0) return [null, null, null];
        if (st.bar !== curBar) {
          st.pTr = st.tr ?? null;
          st.pPlus = st.plus ?? null;
          st.pMinus = st.minus ?? null;
          st.pDx = st.dx ?? null;
          st.bar = curBar;
        }
        const pc = closes[curBar - 1];
        const tr = Math.max(highs[curBar] - lows[curBar], Math.abs(highs[curBar] - pc), Math.abs(lows[curBar] - pc));
        const up = highs[curBar] - highs[curBar - 1];
        const dn = lows[curBar - 1] - lows[curBar];
        const pdm = up > dn && up > 0 ? up : 0;
        const mdm = dn > up && dn > 0 ? dn : 0;
        const alpha = 1 / len;
        st.tr = st.pTr === null ? tr : st.pTr * (1 - alpha) + tr * alpha;
        st.plus = st.pPlus === null ? pdm : st.pPlus * (1 - alpha) + pdm * alpha;
        st.minus = st.pMinus === null ? mdm : st.pMinus * (1 - alpha) + mdm * alpha;
        const pDi = st.tr > 0 ? (100 * st.plus) / st.tr : 0;
        const mDi = st.tr > 0 ? (100 * st.minus) / st.tr : 0;
        const dx = pDi + mDi > 0 ? (100 * Math.abs(pDi - mDi)) / (pDi + mDi) : 0;
        st.dx = st.pDx === null ? dx : st.pDx * (1 - alpha) + dx * alpha;
        return curBar < len ? [null, pDi, mDi] : [st.dx, pDi, mDi];
      }
      case "cci": {
        const len = safeInt(args[0], 20, 1, 5000);
        if (curBar < len - 1) return null;
        const tps: number[] = [];
        for (let j = curBar - len + 1; j <= curBar; j++) {
          tps.push((highs[j] + lows[j] + closes[j]) / 3);
        }
        const m = tps.reduce((s, x) => s + x, 0) / len;
        const md = tps.reduce((s, x) => s + Math.abs(x - m), 0) / len;
        return md === 0 ? 0 : (tps[len - 1] - m) / (0.015 * md);
      }
      case "mfi": {
        const len = safeInt(args[0], 14, 1, 5000);
        if (curBar < len) return null;
        let pos = 0, neg = 0;
        for (let j = curBar - len + 1; j <= curBar; j++) {
          const tp = (highs[j] + lows[j] + closes[j]) / 3;
          const pt = (highs[j - 1] + lows[j - 1] + closes[j - 1]) / 3;
          const flow = tp * (volumes[j] || 0);
          if (tp > pt) pos += flow;
          else if (tp < pt) neg += flow;
        }
        return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
      }
      case "obv": {
        if (curBar === 0) { st.val = 0; return 0; }
        if (st.bar !== curBar) {
          st.prevVal = st.val ?? 0;
          st.bar = curBar;
        }
        const diff = closes[curBar] - closes[curBar - 1];
        st.val = diff > 0 ? st.prevVal + (volumes[curBar] || 0) : diff < 0 ? st.prevVal - (volumes[curBar] || 0) : st.prevVal;
        return st.val;
      }
      case "willr": {
        const len = safeInt(args[0], 14, 1, 5000);
        if (curBar < len - 1) return null;
        let hh = -Infinity, ll = Infinity;
        for (let j = curBar - len + 1; j <= curBar; j++) {
          hh = Math.max(hh, highs[j]);
          ll = Math.min(ll, lows[j]);
        }
        return hh === ll ? -50 : ((hh - closes[curBar]) / (hh - ll)) * -100;
      }
      case "momentum": {
        const k = safeInt(args[1], 10, 1, 5000);
        const cur = argHistoryAt(0, 0);
        const prv = argHistoryAt(0, k);
        return isNum(cur) && isNum(prv) ? cur - prv : null;
      }
      // Math
      case "abs": return isNum(args[0]) ? Math.abs(args[0]) : null;
      case "floor": return isNum(args[0]) ? Math.floor(args[0]) : null;
      case "ceil": return isNum(args[0]) ? Math.ceil(args[0]) : null;
      case "sqrt": return isNum(args[0]) && args[0] >= 0 ? Math.sqrt(args[0]) : null;
      case "log": return isNum(args[0]) && args[0] > 0 ? Math.log(args[0]) : null;
      case "exp": return isNum(args[0]) ? Math.exp(args[0]) : null;
      case "sign": return isNum(args[0]) ? Math.sign(args[0]) : null;
      case "pow": return isNum(args[0]) && isNum(args[1]) ? args[0] ** args[1] : null;
      case "round": {
        if (!isNum(args[0])) return null;
        const d = isNum(args[1]) ? Math.max(0, Math.min(10, Math.floor(args[1]))) : 0;
        const p = 10 ** d;
        return Math.round(args[0] * p) / p;
      }
      case "min": {
        const nums = args.filter(isNum);
        return nums.length === args.length && nums.length > 0 ? Math.min(...nums) : null;
      }
      case "max": {
        const nums = args.filter(isNum);
        return nums.length === args.length && nums.length > 0 ? Math.max(...nums) : null;
      }
      case "clamp":
        return isNum(args[0]) && isNum(args[1]) && isNum(args[2])
          ? Math.min(args[2], Math.max(args[1], args[0]))
          : null;
      case "fade":
        return typeof args[0] === "string" && isNum(args[1]) ? hexFade(resolveColor(args[0], 0, theme), args[1]) : args[0];
      case "to_text":
        return toTextVal(args[0], isNum(args[1]) ? args[1] : undefined);
      // Time & Session
      case "hour":
      case "minute":
      case "weekday":
      case "monthday":
      case "month":
      case "year": {
        const tz = isNum(args[0]) ? args[0] : 0;
        const ms = (times[curBar] > 1e11 ? times[curBar] : times[curBar] * 1000) + tz * 3_600_000;
        const d = new Date(ms);
        if (fn === "hour") return d.getUTCHours();
        if (fn === "minute") return d.getUTCMinutes();
        if (fn === "weekday") return d.getUTCDay() === 0 ? 7 : d.getUTCDay();
        if (fn === "monthday") return d.getUTCDate();
        if (fn === "month") return d.getUTCMonth() + 1;
        return d.getUTCFullYear();
      }
      case "in_session": {
        if (!isNum(args[0]) || !isNum(args[1])) return false;
        const tz = isNum(args[2]) ? args[2] : 0;
        const ms = (times[curBar] > 1e11 ? times[curBar] : times[curBar] * 1000) + tz * 3_600_000;
        const d = new Date(ms);
        const nowMin = d.getUTCHours() * 60 + d.getUTCMinutes();
        const s = Math.floor(args[0] / 100) * 60 + (args[0] % 100);
        const e = Math.floor(args[1] / 100) * 60 + (args[1] % 100);
        return s <= e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e;
      }
      case "symbol":
        return symbol;
      case "symbol_has":
        return typeof args[0] === "string" && args[0] !== "" && symbol.includes(args[0].toUpperCase());
      case "bar_minutes": {
        if (n < 2) return null;
        const gaps: number[] = [];
        for (let j = 1; j < Math.min(n, 50); j++) gaps.push(times[j] - times[j - 1]);
        gaps.sort((a, b) => a - b);
        const step = gaps[gaps.length >> 1];
        return step > 10000 ? step / 60_000 : step / 60;
      }
      case "timeframe": {
        if (n < 2) return "1h";
        const gaps: number[] = [];
        for (let j = 1; j < Math.min(n, 50); j++) gaps.push(times[j] - times[j - 1]);
        gaps.sort((a, b) => a - b);
        const step = gaps[gaps.length >> 1];
        const mins = Math.max(1, Math.round(step > 10000 ? step / 60_000 : step / 60));
        if (mins >= 10080) return "1W";
        if (mins >= 1440) return "1D";
        if (mins >= 60 && mins % 60 === 0) return `${mins / 60}h`;
        return `${mins}m`;
      }
      case "bar_time":
        return isNum(args[0]) ? timeOfBarIndex(times, args[0]) : null;
      case "time_bar":
        return isNum(args[0]) ? barOfTimeMs(times, args[0]) : null;
      case "bar_date": {
        if (!isNum(args[0])) return null;
        const t = timeOfBarIndex(times, args[0]);
        const tz = isNum(args[1]) ? args[1] : 0;
        const d = new Date((t > 1e11 ? t : t * 1000) + tz * 3_600_000);
        const daily = n > 1 && times[n - 1] - times[n - 2] >= 864e5;
        const pad = (x: number) => String(x).padStart(2, "0");
        const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
        return daily ? day : `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
      }
      case "high_between":
        return extremeBetween(args[0], args[1], true);
      case "low_between":
        return extremeBetween(args[0], args[1], false);
      case "htf": {
        const fieldRaw = String(args[0] ?? "close").toLowerCase();
        const field = (["open", "high", "low", "close", "volume"].includes(fieldRaw)
          ? fieldRaw
          : "close") as "open" | "high" | "low" | "close" | "volume";
        const mins = safeInt(args[1], 60, 1, 43_200);
        const back = isNum(args[2]) ? Math.max(0, Math.trunc(args[2])) : 0;
        const msUnit = mins * 60_000;
        const shift = msUnit % (7 * 864e5) === 0 ? 4 * 864e5 : 0;
        const buckets: Array<{ k: number; open: number; high: number; low: number; close: number; volume: number }> = (st.bk ??= []);
        for (let j = (st.upto ?? -1) + 1; j <= curBar; j++) {
          const tsMs = times[j] > 1e11 ? times[j] : times[j] * 1000;
          const bucketKey = Math.floor((tsMs - shift) / msUnit);
          const last = buckets[buckets.length - 1];
          const vol = volumes[j] || 0;
          if (!last || last.k !== bucketKey) {
            buckets.push({ k: bucketKey, open: opens[j], high: highs[j], low: lows[j], close: closes[j], volume: vol });
            if (buckets.length > 1000) buckets.shift();
          } else {
            last.high = Math.max(last.high, highs[j]);
            last.low = Math.min(last.low, lows[j]);
            last.close = closes[j];
            last.volume += vol;
          }
        }
        st.upto = curBar;
        return buckets[buckets.length - 1 - back]?.[field] ?? null;
      }
      case "other": {
        const normKey = normalizeOtherSym(args[0]);
        const field = String(args[1] ?? "close").toLowerCase() as keyof Candle;
        const back = isNum(args[2]) ? Math.max(0, Math.trunc(args[2])) : 0;
        const entry = otherAligned.get(normKey);
        if (!entry) return null;
        const matchedIdx = entry.idx[curBar] - back;
        if (entry.idx[curBar] < 0 || matchedIdx < 0) return null;
        const b = entry.candles[matchedIdx];
        return b ? ((b[field] ?? b.close) as number) : null;
      }
      // Astronomy
      case "moon_phase":
        return Number(moonPhaseAt(isNum(args[0]) && args[0] > 0 ? args[0] : times[curBar]).toFixed(4));
      case "next_moon":
        return isNum(args[1]) ? nextMoonAt(isNum(args[0]) && args[0] > 0 ? args[0] : times[curBar], args[1]) : null;
      case "planet":
        return Number(
          planetLongitude(
            resolveAstroBody(String(args[0] ?? "sun")),
            isNum(args[1]) && args[1] > 0 ? args[1] : times[curBar],
            args[2] === true
          ).toFixed(4)
        );
      case "retrograde":
        return isRetrogradeAt(
          resolveAstroBody(String(args[0] ?? "mercury")),
          isNum(args[1]) && args[1] > 0 ? args[1] : times[curBar]
        );
      // Lists
      case "list": return [...args];
      case "push": if (Array.isArray(args[0])) { args[0].push(args[1]); return args[0].length; } return 0;
      case "push_front": if (Array.isArray(args[0])) { args[0].unshift(args[1]); return args[0].length; } return 0;
      case "pop": return Array.isArray(args[0]) ? args[0].pop() ?? null : null;
      case "pop_front": return Array.isArray(args[0]) ? args[0].shift() ?? null : null;
      case "clear": if (Array.isArray(args[0])) args[0].length = 0; return 0;
      case "len": return Array.isArray(args[0]) ? args[0].length : 0;
      case "get": {
        if (!Array.isArray(args[0]) || !isNum(args[1])) return null;
        const idx = args[1] < 0 ? args[0].length + Math.trunc(args[1]) : Math.trunc(args[1]);
        return idx >= 0 && idx < args[0].length ? args[0][idx] : null;
      }
      case "put": {
        if (Array.isArray(args[0]) && isNum(args[1])) {
          const idx = args[1] < 0 ? args[0].length + Math.trunc(args[1]) : Math.trunc(args[1]);
          if (idx >= 0 && idx < args[0].length) args[0][idx] = args[2];
        }
        return args[2] ?? null;
      }
      case "remove": {
        if (!Array.isArray(args[0]) || !isNum(args[1])) return null;
        const idx = args[1] < 0 ? args[0].length + Math.trunc(args[1]) : Math.trunc(args[1]);
        return idx >= 0 && idx < args[0].length ? args[0].splice(idx, 1)[0] : null;
      }
      case "list_max": {
        if (!Array.isArray(args[0])) return null;
        const vals = args[0].filter(isNum);
        return vals.length ? Math.max(...vals) : null;
      }
      case "list_min": {
        if (!Array.isArray(args[0])) return null;
        const vals = args[0].filter(isNum);
        return vals.length ? Math.min(...vals) : null;
      }
      case "list_sum":
        return Array.isArray(args[0]) ? args[0].filter(isNum).reduce((s, x) => s + x, 0) : 0;
      // Chart Drawing Objects
      case "new_line": {
        if (!isNum(args[0]) || !isNum(args[1]) || !isNum(args[2]) || !isNum(args[3])) {
          warnInvalidDraw("new_line", "expected finite numeric (x1, y1, x2, y2)");
          return 0;
        }
        return addDrawingObj({
          type: "line",
          x1: Math.round(args[0]),
          y1: args[1],
          x2: Math.round(args[2]),
          y2: args[3],
          color: resolveColor(args[4], 0, theme),
          width: isNum(args[5]) ? Math.max(1, Math.min(4, Math.round(args[5]))) : 1,
          style: args[6] === "dashed" || args[6] === "dotted" ? args[6] : "solid",
          extend: args[7] === "right" || args[7] === "left" || args[7] === "both" ? args[7] : "none",
        });
      }
      case "new_box": {
        if (!isNum(args[0]) || !isNum(args[1]) || !isNum(args[2]) || !isNum(args[3])) {
          warnInvalidDraw("new_box", "expected finite numeric (x1, y1, x2, y2)");
          return 0;
        }
        const col = resolveColor(args[4], 0, theme);
        return addDrawingObj({
          type: "box",
          x1: Math.round(args[0]),
          y1: args[1],
          x2: Math.round(args[2]),
          y2: args[3],
          color: col,
          fill: typeof args[5] === "string" ? resolveColor(args[5], 0, theme) : hexFade(col, 0.2),
          width: 1,
          style: "solid",
          extend: "none",
          text: args[6] !== undefined && args[6] !== null ? toTextVal(args[6]) : undefined,
        });
      }
      case "new_label": {
        if (!isNum(args[0]) || !isNum(args[1])) {
          warnInvalidDraw("new_label", "expected finite numeric (x, y)");
          return 0;
        }
        return addDrawingObj({
          type: "label",
          x1: Math.round(args[0]),
          y1: args[1],
          x2: Math.round(args[0]),
          y2: args[1],
          text: toTextVal(args[2]),
          color: args[3] === null ? "#00000000" : resolveColor(args[3], 0, theme),
          where: typeof args[4] === "string" ? args[4] : "center",
          textColor: typeof args[5] === "string" ? resolveColor(args[5], 1, theme) : undefined,
          size: typeof args[6] === "string" ? args[6] : undefined,
          width: 1,
          style: "solid",
          extend: "none",
        });
      }
      case "vline": {
        if (!isNum(args[0])) {
          warnInvalidDraw("vline", "expected finite numeric bar index");
          return 0;
        }
        return addDrawingObj({
          type: "vline",
          x1: Math.round(args[0]),
          y1: 0,
          x2: Math.round(args[0]),
          y2: 0,
          text: args[1] !== undefined && args[1] !== null ? toTextVal(args[1]) : undefined,
          color: resolveColor(args[2], 0, theme),
          style: args[3] === "dashed" || args[3] === "dotted" ? args[3] : "solid",
          width: isNum(args[4]) ? Math.max(1, Math.min(4, Math.round(args[4]))) : 1,
          extend: "both",
        });
      }
      case "hline": {
        if (!isNum(args[0])) {
          warnInvalidDraw("hline", "expected finite numeric price");
          return 0;
        }
        const y = args[0];
        const fromBar = isNum(args[5]) ? Math.round(args[5]) : null;
        return addDrawingObj({
          type: "hline",
          x1: fromBar ?? 0,
          y1: y,
          x2: fromBar ?? 0,
          y2: y,
          text: args[1] !== undefined && args[1] !== null ? toTextVal(args[1]) : undefined,
          color: resolveColor(args[2], 0, theme),
          style: args[3] === "dashed" || args[3] === "dotted" ? args[3] : "solid",
          width: isNum(args[4]) ? Math.max(1, Math.min(4, Math.round(args[4]))) : 1,
          extend: fromBar === null ? "both" : "right",
        });
      }
      case "new_circle": {
        if (!isNum(args[0]) || !isNum(args[1]) || !isNum(args[2]) || !isNum(args[3])) {
          warnInvalidDraw("new_circle", "expected finite numeric (x1, y1, x2, y2)");
          return 0;
        }
        const col = resolveColor(args[4], 0, theme);
        return addDrawingObj({
          type: "circle",
          x1: Math.round(args[0]),
          y1: args[1],
          x2: Math.round(args[2]),
          y2: args[3],
          color: col,
          fill: typeof args[5] === "string" ? resolveColor(args[5], 0, theme) : undefined,
          width: 1,
          style: "solid",
          extend: "none",
        });
      }
      case "move": {
        const obj = isNum(args[0]) ? objectsMap.get(args[0]) : undefined;
        if (!obj) return null;
        obj.x1 = Math.round(Number(args[1] ?? obj.x1));
        obj.y1 = Number(args[2] ?? obj.y1);
        obj.t1 = timeOfBarIndex(times, obj.x1);
        if (args.length >= 5) {
          obj.x2 = Math.round(Number(args[3] ?? obj.x2));
          obj.y2 = Number(args[4] ?? obj.y2);
          obj.t2 = timeOfBarIndex(times, obj.x2);
        } else if (obj.type === "label") {
          obj.x2 = obj.x1;
          obj.y2 = obj.y1;
          obj.t2 = obj.t1;
        }
        return obj.id;
      }
      case "stretch": {
        const obj = isNum(args[0]) ? objectsMap.get(args[0]) : undefined;
        if (obj && isNum(args[1])) {
          obj.x2 = Math.round(args[1]);
          obj.t2 = timeOfBarIndex(times, obj.x2);
          return obj.id;
        }
        return null;
      }
      case "retext": {
        const obj = isNum(args[0]) ? objectsMap.get(args[0]) : undefined;
        if (obj) { obj.text = toTextVal(args[1]); return obj.id; }
        return null;
      }
      case "recolor": {
        const obj = isNum(args[0]) ? objectsMap.get(args[0]) : undefined;
        if (!obj) return null;
        if (typeof args[1] === "string") obj.color = resolveColor(args[1], 0, theme);
        if (typeof args[2] === "string") obj.fill = resolveColor(args[2], 0, theme);
        return obj.id;
      }
      case "restyle": {
        const obj = isNum(args[0]) ? objectsMap.get(args[0]) : undefined;
        if (!obj) return null;
        if (isNum(args[1])) obj.width = Math.max(1, Math.min(4, Math.round(args[1])));
        if (args[2] === "solid" || args[2] === "dashed" || args[2] === "dotted") obj.style = args[2];
        if (args[3] === "none" || args[3] === "right" || args[3] === "left" || args[3] === "both") obj.extend = args[3];
        if (typeof args[4] === "string") obj.size = args[4];
        return obj.id;
      }
      case "erase": eraseDrawingObj(args[0]); return null;
      case "erase_all": {
        const t = typeof args[0] === "string" ? (args[0] as ScriptDrawingObject["type"]) : null;
        for (const key of t ? [t] : (Object.keys(perTypeIds) as ScriptDrawingObject["type"][])) {
          for (const id of perTypeIds[key] ?? []) objectsMap.delete(id);
          perTypeIds[key] = [];
        }
        return null;
      }
      case "exists": return isNum(args[0]) ? objectsMap.has(args[0]) : false;
      case "x1_of": return isNum(args[0]) ? objectsMap.get(args[0])?.x1 ?? null : null;
      case "y1_of": return isNum(args[0]) ? objectsMap.get(args[0])?.y1 ?? null : null;
      case "x2_of": return isNum(args[0]) ? objectsMap.get(args[0])?.x2 ?? null : null;
      case "y2_of": return isNum(args[0]) ? objectsMap.get(args[0])?.y2 ?? null : null;
      // Corner HUD Panels
      case "panel":
        panelStates[0].where = typeof args[0] === "string" ? args[0] : "top_right";
        if (typeof args[1] === "string") panelStates[0].size = args[1];
        return null;
      case "new_panel": {
        const where = typeof args[0] === "string" ? args[0] : "top_right";
        const sz = typeof args[1] === "string" ? args[1] : undefined;
        if (isNum(st.id) && panelStates[st.id]) {
          panelStates[st.id].where = where;
          if (sz) panelStates[st.id].size = sz;
          return st.id;
        }
        if (panelStates.length >= MAX_PANELS) return 0;
        panelStates.push(makePanel(where, sz));
        st.id = panelStates.length - 1;
        return st.id;
      }
      case "cell": writePanelCell(0, args, 0); return null;
      case "cell_in": writePanelCell(Number(args[0] ?? 0), args, 1); return null;
      case "cell_style": {
        const pId = Math.trunc(Number(args[0] ?? 0));
        const p = Number.isFinite(pId) ? panelStates[pId] : undefined;
        if (!p) {
          warnInvalidDraw("cell_style", `invalid panel id "${String(args[0])}"`);
          return null;
        }
        const key = `${Math.trunc(Number(args[1] ?? 0))}:${Math.trunc(Number(args[2] ?? 0))}`;
        const cell = p.cells.get(key) ?? { row: Math.trunc(Number(args[1] ?? 0)), col: Math.trunc(Number(args[2] ?? 0)), text: "" };
        if (args[3] === "left" || args[3] === "center" || args[3] === "right") cell.align = args[3];
        if (typeof args[4] === "string") cell.size = args[4] as any;
        if (args[5] !== undefined && args[5] !== null) cell.bold = truthy(args[5]);
        p.cells.set(key, cell);
        return null;
      }
      case "merge_cells": {
        const pId = Math.trunc(Number(args[0] ?? 0));
        const p = Number.isFinite(pId) ? panelStates[pId] : undefined;
        if (!p) {
          warnInvalidDraw("merge_cells", `invalid panel id "${String(args[0])}"`);
          return null;
        }
        const r1 = Math.trunc(Number(args[1] ?? 0)), c1 = Math.trunc(Number(args[2] ?? 0));
        const r2 = Math.trunc(Number(args[3] ?? 0)), c2 = Math.trunc(Number(args[4] ?? 0));
        const rows = Math.abs(r2 - r1) + 1, cols = Math.abs(c2 - c1) + 1;
        if (rows * cols > 1) p.merges.set(`${Math.min(r1, r2)}:${Math.min(c1, c2)}`, [rows, cols]);
        return null;
      }
      case "panel_frame": {
        const pId = Math.trunc(Number(args[0] ?? 0));
        const p = Number.isFinite(pId) ? panelStates[pId] : undefined;
        if (!p) {
          warnInvalidDraw("panel_frame", `invalid panel id "${String(args[0])}"`);
          return null;
        }
        if (args[1] || isNum(args[2])) {
          p.frame = {
            color: typeof args[1] === "string" ? resolveColor(args[1], 0, theme) : undefined,
            width: isNum(args[2]) ? Math.max(0, Math.min(6, Math.round(args[2]))) : 1,
          };
        }
        if (args[3] || isNum(args[4])) {
          p.border = {
            color: typeof args[3] === "string" ? resolveColor(args[3], 0, theme) : undefined,
            width: isNum(args[4]) ? Math.max(0, Math.min(4, Math.round(args[4]))) : 1,
          };
        }
        return null;
      }
      case "panel_clear": {
        const pId = Math.trunc(Number(args[0] ?? 0));
        const p = Number.isFinite(pId) ? panelStates[pId] : undefined;
        if (p) {
          p.cells.clear();
          p.merges.clear();
        } else {
          warnInvalidDraw("panel_clear", `invalid panel id "${String(args[0])}"`);
        }
        return null;
      }
    }
    throw new Error(`Unknown function: ${expr.callee}`);
  };

  const evalExpr = (expr: Expr, locals: Map<string, any> | null, path = ""): any => {
    switch (expr.kind) {
      case "literal": return expr.value;
      case "ident": return resolveIdent(expr.name, locals, 0);
      case "unary": {
        const v = evalExpr(expr.operand, locals, path);
        if (expr.op === "not") return !truthy(v);
        return isNum(v) ? -v : null;
      }
      case "ternary":
        return truthy(evalExpr(expr.condition, locals, path))
          ? evalExpr(expr.thenExpr, locals, path)
          : evalExpr(expr.elseExpr, locals, path);
      case "index": {
        const offRaw = evalExpr(expr.offset, locals, path);
        const off = isNum(offRaw) ? Math.max(0, Math.round(offRaw)) : 0;
        if (expr.target.kind === "ident") {
          return resolveIdent(expr.target.name, locals, off);
        }
        const key = `${path}:d${callDepth}:idx`;
        let buf: { bar: number; vals: any[] } | undefined = callState.get(key);
        if (!buf) {
          buf = { bar: -1, vals: [] };
          callState.set(key, buf);
        }
        if (buf.bar !== curBar) {
          buf.vals.push(evalExpr(expr.target, locals, path));
          buf.bar = curBar;
        }
        const idx = buf.vals.length - 1 - off;
        return idx >= 0 ? buf.vals[idx] : null;
      }
      case "call":
        return evalCall(expr, locals, path);
      case "binary": {
        if (expr.op === "=" && expr.left.kind === "ident") {
          const rhs = evalExpr(expr.right, locals, path);
          if (locals?.has(expr.left.name)) {
            locals.set(expr.left.name, rhs);
            const kKey = locals.get(`__keep_${expr.left.name}`);
            if (typeof kKey === "string") callState.set(kKey, rhs);
          } else {
            env.set(expr.left.name, rhs);
          }
          return rhs;
        }
        if (expr.op === "and") {
          return truthy(evalExpr(expr.left, locals, path)) && truthy(evalExpr(expr.right, locals, path));
        }
        if (expr.op === "or") {
          return truthy(evalExpr(expr.left, locals, path)) || truthy(evalExpr(expr.right, locals, path));
        }
        const l = evalExpr(expr.left, locals, path);
        const r = evalExpr(expr.right, locals, path);
        if (expr.op === "+" && (typeof l === "string" || typeof r === "string")) {
          return toTextVal(l) + toTextVal(r);
        }
        if (expr.op === "==" || expr.op === "!=") {
          if (l === null || r === null) return false;
          return expr.op === "==" ? l === r : l !== r;
        }
        if (!isNum(l) || !isNum(r)) {
          return expr.op === "<" || expr.op === ">" || expr.op === "<=" || expr.op === ">=" ? false : null;
        }
        switch (expr.op) {
          case "+": return l + r;
          case "-": return l - r;
          case "*": return l * r;
          case "/": return r === 0 ? null : l / r;
          case "%": return r === 0 ? null : l % r;
          case "^": {
            const p = l ** r;
            return Number.isFinite(p) ? p : null;
          }
          case ">": return l > r;
          case "<": return l < r;
          case ">=": return l >= r;
          case "<=": return l <= r;
        }
        return null;
      }
    }
  };

  const interpMsg = (tmpl: string, locals: Map<string, any> | null) =>
    tmpl
      .replace(/\{close\}/g, String(closes[curBar]))
      .replace(/\{high\}/g, String(highs[curBar]))
      .replace(/\{low\}/g, String(lows[curBar]))
      .replace(/\{([^{}]+)\}/g, (m, rawNm) => {
        try {
          const val = resolveIdent(String(rawNm).trim(), locals, 0);
          return toTextVal(val);
        } catch {
          return m;
        }
      });

  const execBlock = (
    stmts: Statement[],
    locals: Map<string, any> | null,
    path: string
  ): { type: "break" | "continue" | "return"; value?: any } | null => {
    const isRoot = path === "root";
    const blockCreatedEnv: string[] = [];
    const blockCreatedLocals: string[] = [];
    try {
      for (let sIdx = 0; sIdx < stmts.length; sIdx++) {
      const stmt = stmts[sIdx];
      const sp = `${path}/${sIdx}`;
      if (stmt.kind === "fn") continue;
      if (stmt.kind === "break") return { type: "break" };
      if (stmt.kind === "continue") return { type: "continue" };
      if (stmt.kind === "return") {
        return { type: "return", value: stmt.value ? evalExpr(stmt.value, locals, sp) : null };
      }
      if (stmt.kind === "keep") {
        if (locals) {
          const kKey = `${path}:keep:${stmt.name}`;
          locals.set(`__keep_${stmt.name}`, kKey);
          if (!callState.has(kKey)) {
            callState.set(kKey, evalExpr(stmt.value, locals, sp));
          }
          locals.set(stmt.name, callState.get(kKey));
        } else if (!env.has(stmt.name)) {
          env.set(stmt.name, evalExpr(stmt.value, locals, sp));
        }
        continue;
      }
      if (stmt.kind === "let") {
        const val = evalExpr(stmt.value, locals, sp);
        if (stmt.name === "__expr_tmp") continue;
        const put = (nm: string, v: any) => {
          if (locals && (locals.has(nm) || !stmt.isReassign)) {
            if (!isRoot && !stmt.isReassign && !locals.has(nm)) {
              blockCreatedLocals.push(nm);
            }
            locals.set(nm, v);
            const kKey = locals.get(`__keep_${nm}`);
            if (typeof kKey === "string") callState.set(kKey, v);
          } else {
            if (!isRoot && !stmt.isReassign && !keeps.has(nm) && !env.has(nm)) {
              blockCreatedEnv.push(nm);
            }
            env.set(nm, v);
          }
        };
        const names = stmt.names ?? [stmt.name];
        if (names.length === 1) {
          put(names[0], val);
        } else {
          names.forEach((nm, k) => put(nm, Array.isArray(val) ? val[k] ?? null : null));
        }
        continue;
      }
      if (stmt.kind === "draw") {
        const drawPos = drawStmts.indexOf(stmt);
        const sObj = series[drawPos];
        if (!sObj) continue;
        const raw = evalExpr(stmt.expr, locals, sp);
        sObj.values[curBar] = isNum(raw) ? raw : typeof raw === "boolean" ? (raw ? 1 : 0) : null;
        if (stmt.colorExpr) {
          const c = evalExpr(stmt.colorExpr, locals, `${sp}/c`);
          if (typeof c === "string") {
            const rc = resolveColor(c, drawPos, theme);
            sObj.colors![curBar] = rc;
            if (curBar === 0 || curBar === n - 1) sObj.color = rc;
          }
        } else {
          sObj.color = resolveColor(undefined, drawPos, theme);
        }
        continue;
      }
      if (stmt.kind === "level") {
        const v = evalExpr(stmt.expr, locals, sp);
        if (isNum(v)) {
          const prevIdx = levelIdxMap.get(sp);
          const col = stmt.colorExpr
            ? resolveColor(
                evalExpr(stmt.colorExpr, locals, `${sp}/c`),
                prevIdx !== undefined ? prevIdx : levels.length,
                theme
              )
            : "#94a3b8";
          const entry: LevelResult = { value: v, name: stmt.name, color: col, dashed: stmt.dashed };
          if (prevIdx !== undefined) {
            levels[prevIdx] = entry;
          } else {
            levelIdxMap.set(sp, levels.length);
            levels.push(entry);
          }
        }
        continue;
      }
      if (stmt.kind === "paint") {
        const c = evalExpr(stmt.colorExpr, locals, sp);
        if (typeof c === "string") paintMap.set(curBar, resolveColor(c, colorSeq, theme));
        continue;
      }
      if (stmt.kind === "table") {
        const v = evalExpr(stmt.expr, locals, sp);
        const c = stmt.colorExpr ? evalExpr(stmt.colorExpr, locals, `${sp}/c`) : undefined;
        tablesMap.set(stmt.label, {
          name: stmt.label,
          value: isNum(v) ? String(Number(v.toPrecision(6))) : String(v ?? "--"),
          color: resolveColor(c, colorSeq, theme),
        });
        continue;
      }
      if (stmt.kind === "mark") {
        if (markers.length < MAX_MARKS) {
          const c = stmt.colorExpr ? evalExpr(stmt.colorExpr, locals, `${sp}/c`) : undefined;
          markers.push({
            time: times[curBar],
            price: stmt.position === "below" ? lows[curBar] : highs[curBar],
            symbol: stmt.symbol,
            color: resolveColor(c, 0, theme),
            position: stmt.position,
          });
        }
        continue;
      }
      if (stmt.kind === "alert") {
        const msg = interpMsg(stmt.template, locals);
        if (alertHistory.length < MAX_MARKS) {
          alertHistory.push({
            time: times[curBar],
            price: closes[curBar],
            message: msg,
            bar: curBar,
          });
        }
        if (curBar === n - 1) {
          alerts.push({
            time: times[curBar],
            price: closes[curBar],
            message: msg,
            bar: curBar,
          });
        }
        continue;
      }
      if (stmt.kind === "trade") {
        hasAnyOrder = true;
        const sizeVal = stmt.sizeExpr ? evalExpr(stmt.sizeExpr, locals, sp) : undefined;
        pendingOrder = {
          side: stmt.action,
          sizePct: isNum(sizeVal) ? sizeVal : undefined,
        };
        continue;
      }
      if (stmt.kind === "protect") {
        hasAnyOrder = true;
        const v = evalExpr(stmt.value, locals, sp);
        if (isNum(v)) {
          if (qty !== 0 && !(pendingOrder && pendingOrder.side !== "exit" && pendingOrder.side !== "close")) {
            if (stmt.kindName === "stop") stopLevel = v;
            else targetLevel = v;
          } else {
            if (stmt.kindName === "stop") pendingStop = v;
            else pendingTarget = v;
          }
        }
        continue;
      }
      if (stmt.kind === "if") {
        if (truthy(evalExpr(stmt.condition, locals, sp))) {
          const sig = execBlock(stmt.body, locals, `${sp}/t`);
          if (sig) return sig;
        } else if (stmt.elseBody) {
          const sig = execBlock(stmt.elseBody, locals, `${sp}/e`);
          if (sig) return sig;
        }
        continue;
      }
      if (stmt.kind === "for") {
        const loopPos = { line: stmt.line ?? 1, col: stmt.col ?? 1 };
        if (stmt.countOnly) {
          const cntRaw = evalExpr(stmt.endExpr, locals, `${sp}/c`);
          if (!isNum(cntRaw)) continue;
          const cnt = Math.floor(cntRaw);
          if (cnt > MAX_LOOP_ITER) {
            throw new MersadScriptFail(makeError("loop_limit", loopPos, { max: MAX_LOOP_ITER }), errLocale);
          }
          for (let k = 0; k < cnt; k++) {
            if (++barLoopTurns > MAX_LOOP_ITER) {
              throw new MersadScriptFail(makeError("loop_limit", loopPos, { max: MAX_LOOP_ITER }), errLocale);
            }
            const sig = execBlock(stmt.body, locals, `${sp}#${k}`);
            if (sig?.type === "return") return sig;
            if (sig?.type === "break") break;
          }
          continue;
        }
        const sRaw = evalExpr(stmt.startExpr, locals, `${sp}/s`);
        const eRaw = evalExpr(stmt.endExpr, locals, `${sp}/e`);
        if (!isNum(sRaw) || !isNum(eRaw)) continue;
        const sIdx = Math.round(sRaw);
        const eIdx = Math.round(eRaw);
        let step = eIdx >= sIdx ? 1 : -1;
        if (stmt.stepExpr) {
          const stepRaw = evalExpr(stmt.stepExpr, locals, `${sp}/st`);
          if (!isNum(stepRaw) || Math.round(stepRaw) === 0) continue;
          step = Math.round(stepRaw);
        }
        const targetMap = locals ?? env;
        const hadPrev = targetMap.has(stmt.varName);
        const prevVal = hadPrev ? targetMap.get(stmt.varName) : undefined;
        let guard = 0;
        try {
          for (let k = sIdx; step > 0 ? k <= eIdx : k >= eIdx; k += step) {
            if (++guard > MAX_LOOP_ITER || ++barLoopTurns > MAX_LOOP_ITER) {
              throw new MersadScriptFail(makeError("loop_limit", loopPos, { max: MAX_LOOP_ITER }), errLocale);
            }
            targetMap.set(stmt.varName, k);
            const sig = execBlock(stmt.body, locals, `${sp}#${guard}`);
            if (sig?.type === "return") return sig;
            if (sig?.type === "break") break;
          }
        } finally {
          if (hadPrev) targetMap.set(stmt.varName, prevVal);
          else targetMap.delete(stmt.varName);
        }
        continue;
      }
      if (stmt.kind === "while") {
        const loopPos = { line: stmt.line ?? 1, col: stmt.col ?? 1 };
        let guard = 0;
        while (truthy(evalExpr(stmt.condition, locals, `${sp}/w`))) {
          if (++guard > MAX_LOOP_ITER || ++barLoopTurns > MAX_LOOP_ITER) {
            throw new MersadScriptFail(makeError("loop_limit", loopPos, { max: MAX_LOOP_ITER }), errLocale);
          }
          const sig = execBlock(stmt.body, locals, `${sp}#${guard}`);
          if (sig?.type === "return") return sig;
          if (sig?.type === "break") break;
        }
        continue;
      }
      }
      return null;
    } finally {
      for (const nm of blockCreatedLocals) locals?.delete(nm);
      for (const nm of blockCreatedEnv) env.delete(nm);
    }
  };

  const toMs = (t: number) => (t > 1e11 ? t : t * 1000);
  const subBarsSorted = Array.isArray(options?.subCandles) && options.subCandles.length > 0
    ? [...options.subCandles].sort((a, b) => toMs(a.time) - toMs(b.time))
    : null;
  const inferredStepMs = n > 1 ? Math.max(1000, Math.abs(toMs(times[n - 1]) - toMs(times[0])) / (n - 1)) : 60_000;
  let subCursor = 0;

  for (curBar = 0; curBar < n; curBar++) {
    // 1) Process pending orders from previous bar at this bar's open (no look-ahead bias)
    const openPx = opens[curBar];
    const ord = takePendingOrder();
    if (ord) {
      if (ord.side === "exit" || ord.side === "close") {
        closePosition(openPx, curBar, "exit");
      } else if (ord.side === "buy") {
        if (qty < 0) closePosition(openPx, curBar, "signal");
        if (qty === 0) openPosition("buy", ord.sizePct ?? defaultSizePct, openPx, curBar);
      } else {
        if (qty > 0) closePosition(openPx, curBar, "signal");
        if (qty === 0 && allowShorts) openPosition("sell", ord.sizePct ?? defaultSizePct, openPx, curBar);
      }
    }
    // 2) Check intrabar stop & target (use real Bar Magnifier sub-candles when provided; conservative stop-first fallback)
    if (qty !== 0) {
      const isLong = qty > 0;
      const barStartMs = toMs(times[curBar]);
      const barEndMs = curBar + 1 < n ? toMs(times[curBar + 1]) : barStartMs + inferredStepMs;
      let resolvedSub = false;
      if (subBarsSorted) {
        while (subCursor < subBarsSorted.length && toMs(subBarsSorted[subCursor].time) < barStartMs) {
          subCursor++;
        }
        let sIdx = subCursor;
        while (sIdx < subBarsSorted.length && toMs(subBarsSorted[sIdx].time) < barEndMs) {
          const sb = subBarsSorted[sIdx++];
          const subHitStop = stopLevel !== null && (isLong ? sb.low <= stopLevel : sb.high >= stopLevel);
          const subHitTarget = targetLevel !== null && (isLong ? sb.high >= targetLevel : sb.low <= targetLevel);
          if (subHitStop && stopLevel !== null) {
            closePosition(isLong ? Math.min(sb.open, stopLevel) : Math.max(sb.open, stopLevel), curBar, "stop");
            resolvedSub = true;
            break;
          }
          if (subHitTarget && targetLevel !== null) {
            closePosition(isLong ? Math.max(sb.open, targetLevel) : Math.min(sb.open, targetLevel), curBar, "target");
            resolvedSub = true;
            break;
          }
          resolvedSub = true;
        }
        subCursor = sIdx;
      }
      if (!resolvedSub) {
        const hitStop = stopLevel !== null && (isLong ? lows[curBar] <= stopLevel : highs[curBar] >= stopLevel);
        const hitTarget = targetLevel !== null && (isLong ? highs[curBar] >= targetLevel : lows[curBar] <= targetLevel);
        if (hitStop && stopLevel !== null) {
          closePosition(isLong ? Math.min(openPx, stopLevel) : Math.max(openPx, stopLevel), curBar, "stop");
        } else if (hitTarget && targetLevel !== null) {
          closePosition(isLong ? Math.max(openPx, targetLevel) : Math.min(openPx, targetLevel), curBar, "target");
        }
      }
    }

    for (const nm of lets) env.delete(nm);
    barLoopTurns = 0;
    execBlock(def.statements, null, "root");
    for (const [nm, hArr] of hist) {
      hArr[curBar] = env.get(nm) ?? null;
    }
    equityCurve.push(Number(currentEquity(closes[curBar]).toFixed(2)));
  }

  let strategy: StrategyReport | undefined;
  if (hasAnyOrder) {
    const wins = tradeHistory.filter((t) => t.pnl > 0);
    const losses = tradeHistory.filter((t) => t.pnl < 0);
    const grossW = wins.reduce((s, t) => s + t.pnl, 0);
    const grossL = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    let peak = initialCapital;
    let maxDd = 0;
    for (const e of equityCurve) {
      if (e > peak) peak = e;
      const dd = peak > 0 ? ((peak - e) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
    }
    const finalEq = equityCurve[equityCurve.length - 1] ?? initialCapital;
    const winRatePct = tradeHistory.length > 0 ? (wins.length / tradeHistory.length) * 100 : 0;
    const avgWin = wins.length > 0 ? grossW / wins.length : 0;
    const avgLoss = losses.length > 0 ? -(grossL / losses.length) : 0;
    const wrFrac = tradeHistory.length > 0 ? wins.length / tradeHistory.length : 0;
    const expectancy = wrFrac * avgWin + (1 - wrFrac) * avgLoss;
    const longList = tradeHistory.filter((t) => t.side === "buy");
    const shortList = tradeHistory.filter((t) => t.side === "sell");
    const longWins = longList.filter((t) => t.pnl > 0).length;
    const shortWins = shortList.filter((t) => t.pnl > 0).length;
    const rets = tradeHistory.map((t) => t.pnlPct);
    const meanRet = rets.length > 0 ? rets.reduce((s, r) => s + r, 0) / rets.length : 0;
    const varRet =
      rets.length > 1
        ? rets.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (rets.length - 1)
        : 0;
    const stdRet = Math.sqrt(varRet);
    const sharpeRatio = stdRet > 1e-9 ? (meanRet / stdRet) * Math.sqrt(rets.length) : 0;
    const negRets = rets.filter((r) => r < 0);
    const downVar = negRets.length > 0 ? negRets.reduce((s, r) => s + r * r, 0) / Math.max(1, rets.length) : 0;
    const sortinoRatio = downVar > 1e-9 ? (meanRet / Math.sqrt(downVar)) * Math.sqrt(rets.length) : sharpeRatio;
    const netProfitPctVal = Number((((finalEq - initialCapital) / initialCapital) * 100).toFixed(2));
    const calmarRatio = maxDd > 0.01 ? Number((netProfitPctVal / maxDd).toFixed(2)) : 0;
    let maxConsecW = 0, maxConsecL = 0, curW = 0, curL = 0, barsSum = 0;
    const monthBuckets = new Map<string, number>();
    for (const tr of tradeHistory) {
      barsSum += tr.barsHeld ?? 0;
      if (tr.pnl > 0) {
        curW++;
        curL = 0;
        if (curW > maxConsecW) maxConsecW = curW;
      } else if (tr.pnl < 0) {
        curL++;
        curW = 0;
        if (curL > maxConsecL) maxConsecL = curL;
      }
      const d = new Date(toMs(tr.exitTime));
      const mKey = Number.isNaN(d.getTime()) ? "Unknown" : d.toISOString().slice(0, 7);
      monthBuckets.set(mKey, (monthBuckets.get(mKey) ?? 0) + tr.pnl);
    }
    const avgBarsInTrade = tradeHistory.length > 0 ? Number((barsSum / tradeHistory.length).toFixed(1)) : 0;
    const buyHoldReturnPct = n > 1 && closes[0] > 0 ? Number((((closes[n - 1] - closes[0]) / closes[0]) * 100).toFixed(2)) : 0;
    const monthlyReturns = Array.from(monthBuckets.entries()).map(([month, pnl]) => ({
      month,
      pnl: Number(pnl.toFixed(2)),
      pnlPct: Number(((pnl / initialCapital) * 100).toFixed(2)),
    }));
    strategy = {
      trades: tradeHistory,
      totalTrades: tradeHistory.length,
      winRate: Number(winRatePct.toFixed(2)),
      profitFactor: Number((grossL > 0 ? grossW / grossL : grossW > 0 ? 99 : 0).toFixed(2)),
      netProfit: Number((finalEq - initialCapital).toFixed(2)),
      netProfitPct: netProfitPctVal,
      maxDrawdownPct: Number(maxDd.toFixed(2)),
      equityCurve,
      sharpeRatio: Number(sharpeRatio.toFixed(2)),
      sortinoRatio: Number(sortinoRatio.toFixed(2)),
      calmarRatio,
      maxConsecutiveWins: maxConsecW,
      maxConsecutiveLosses: maxConsecL,
      avgBarsInTrade,
      buyHoldReturnPct,
      monthlyReturns,
      expectancy: Number(expectancy.toFixed(2)),
      avgWin: Number(avgWin.toFixed(2)),
      avgLoss: Number(avgLoss.toFixed(2)),
      longTrades: longList.length,
      longWinRate: longList.length > 0 ? Number(((longWins / longList.length) * 100).toFixed(1)) : 0,
      shortTrades: shortList.length,
      shortWinRate: shortList.length > 0 ? Number(((shortWins / shortList.length) * 100).toFixed(1)) : 0,
      totalFees: Number(totalFees.toFixed(2)),
    };
  }

  const paintBars: PaintBarResult[] = Array.from(paintMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([barIdx, color]) => ({
      bar: barIdx,
      time: times[barIdx] ?? 0,
      color,
    }));

  const panelsOut: ScriptPanelOutput[] = [];
  panelStates.forEach((ps, pId) => {
    if (ps.cells.size === 0) return;
    const cellsCopy = new Map(ps.cells);
    const covered = new Set<string>();
    const spans = new Map<string, [number, number]>();
    for (const [key, [rows, cols]] of ps.merges) {
      const [r0, c0] = key.split(":").map(Number);
      const r1 = Math.min(MAX_CELL_ROWS, r0 + rows);
      const c1 = Math.min(MAX_CELL_COLS, c0 + cols);
      if (covered.has(key)) continue;
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          if (r !== r0 || c !== c0) covered.add(`${r}:${c}`);
        }
      }
      spans.set(key, [r1 - r0, c1 - c0]);
      if (!cellsCopy.has(key)) cellsCopy.set(key, { row: r0, col: c0, text: "" });
    }
    const sortedCells: ScriptPanelCell[] = [];
    for (const [key, c] of cellsCopy) {
      if (covered.has(key)) continue;
      const sp = spans.get(key);
      sortedCells.push({ ...c, ...(sp ? { rows: sp[0], cols: sp[1] } : {}) });
    }
    sortedCells.sort((a, b) => a.row - b.row || a.col - b.col);
    if (sortedCells.length > 0) {
      panelsOut.push({
        id: pId,
        where: ps.where,
        ...(ps.size ? { size: ps.size } : {}),
        ...(ps.frame ? { frame: ps.frame } : {}),
        ...(ps.border ? { border: ps.border } : {}),
        cells: sortedCells,
      });
    }
  });

  const tables = Array.from(tablesMap.values());
  const drawingsOut = Array.from(objectsMap.values());
  const lastBarEnv: Record<string, string | number | boolean | null> = {};
  if (n > 0) {
    lastBarEnv.bar = n - 1;
    lastBarEnv.close = Number(closes[n - 1].toPrecision(6));
    lastBarEnv.open = Number(opens[n - 1].toPrecision(6));
    lastBarEnv.high = Number(highs[n - 1].toPrecision(6));
    lastBarEnv.low = Number(lows[n - 1].toPrecision(6));
    lastBarEnv.volume = Number(volumes[n - 1].toPrecision(6));
    let count = 0;
    for (const [k, v] of env.entries()) {
      if (count >= 64) break;
      if (typeof v === "number" || typeof v === "boolean" || typeof v === "string" || v === null) {
        lastBarEnv[k] = typeof v === "number" && Number.isFinite(v) ? Number(v.toPrecision(6)) : v;
        count++;
      } else if (Array.isArray(v)) {
        lastBarEnv[k] = `list(${v.length})`;
        count++;
      }
    }
  }

  return {
    series,
    markers,
    alerts,
    ...(alertHistory.length > 0 ? { alertHistory } : {}),
    ...(levels.length > 0 ? { levels } : {}),
    ...(drawingsOut.length > 0 ? { drawings: drawingsOut } : {}),
    ...(panelsOut.length > 0 ? { panels: panelsOut } : {}),
    ...(paintBars.length > 0 ? { paintBars } : {}),
    ...(tables.length > 0 ? { tables } : {}),
    ...(Object.keys(def.info).length > 0 ? { info: def.info } : {}),
    ...(scriptLogs.length > 0 ? { logs: scriptLogs } : {}),
    ...(Object.keys(lastBarEnv).length > 0 ? { lastBarEnv } : {}),
    strategy,
  };
}
