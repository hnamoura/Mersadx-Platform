import { LEXER_KEYWORDS } from "./lexer";
import {
  type Expr,
  type IndicatorDef,
  type Statement,
} from "./parser";
import {
  closest,
  makeError,
  type MersadScriptDiagnostic,
  type SourcePos,
} from "./errors";

export const OPTIONS = ["capital", "fee", "size", "shorts"] as const;
export const INFO_FIELDS = [
  "version",
  "author",
  "description",
  "license",
  "homepage",
  "id",
  "credit",
  "source",
] as const;

export const MAX_DRAW = 16;
export const MAX_LEVEL = 8;
export const MAX_TOOL_POINTS = 8;
export const MAX_OTHERS = 6;

export interface BuiltinFnMeta {
  min: number;
  max: number;
  tuple?: number;
  effect?: boolean;
  v02?: boolean;
}

export const BAR_SERIES = [
  "open",
  "high",
  "low",
  "close",
  "volume",
  "time",
  "bar",
  "hl2",
  "hlc3",
  "hlcc4",
  "ohlc4",
  "median",
  "typical",
  "last",
] as const;

export const POSITION_SERIES = [
  "position",
  "entry_price",
  "bars_in_trade",
  "equity",
  "profit",
] as const;

export const SERIES_AR: Record<string, string> = {
  "افتتاح": "open",
  "أعلى": "high",
  "اعلى": "high",
  "أدنى": "low",
  "ادنى": "low",
  "إغلاق": "close",
  "اغلاق": "close",
  "حجم": "volume",
  "وقت": "time",
  "شمعة": "bar",
  "أخيرة": "last",
  "اخيرة": "last",
};

export const NAMED_COLORS = new Set<string>([
  "blue", "white", "ink", "gray", "sky", "gold", "sand", "rose", "mint", "violet",
  "red", "green", "yellow", "orange", "purple", "cyan", "pink", "teal", "amber", "black",
  "lime", "aqua", "silver", "indigo", "emerald", "crimson", "coral",
  "أزرق", "ازرق", "أبيض", "ابيض", "حبر", "رمادي", "ذهبي", "أصفر", "اصفر",
  "وردي", "أحمر", "احمر", "بنفسجي", "سماوي", "أخضر", "اخضر", "رملي",
]);

export const CONSTANTS = new Set<string>(["pi"]);

export const FUNC_AR: Record<string, string> = {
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
  crossover: "crossup",
  crossunder: "crossdown",
  bollinger: "bands",
  bb: "bands",
  isna: "na",
  fmt: "to_text",
  tf_minutes: "bar_minutes",
};

export const BUILTIN_FUNCS: Record<string, BuiltinFnMeta> = {
  // Averages & smoothing
  avg: { min: 2, max: 2 },
  sma: { min: 2, max: 2 },
  ema: { min: 2, max: 2 },
  smooth: { min: 2, max: 2 },
  wma: { min: 2, max: 2 },
  hull: { min: 2, max: 2 },
  hma: { min: 2, max: 2 },
  vwap: { min: 0, max: 0 },
  // Window statistics
  sum: { min: 2, max: 2 },
  highest: { min: 2, max: 2 },
  lowest: { min: 2, max: 2 },
  stdev: { min: 2, max: 2 },
  median_of: { min: 2, max: 2 },
  since_high: { min: 2, max: 2 },
  since_low: { min: 2, max: 2 },
  // Bar-to-bar
  prev: { min: 1, max: 2 },
  change: { min: 1, max: 2 },
  pct: { min: 1, max: 2 },
  roc: { min: 1, max: 2 },
  crossup: { min: 2, max: 2 },
  crossdown: { min: 2, max: 2 },
  rising: { min: 2, max: 2 },
  falling: { min: 2, max: 2 },
  bars_since: { min: 1, max: 1 },
  either: { min: 2, max: 2 },
  nz: { min: 1, max: 2 },
  na: { min: 1, max: 1 },
  // Studies
  rsi: { min: 2, max: 2 },
  true_range: { min: 0, max: 0 },
  atr: { min: 1, max: 2 },
  macd: { min: 4, max: 4, tuple: 3 },
  bands: { min: 3, max: 3, tuple: 3 },
  stoch: { min: 3, max: 6, tuple: 2 },
  adx: { min: 1, max: 1, tuple: 3 },
  cci: { min: 1, max: 1 },
  mfi: { min: 1, max: 1 },
  obv: { min: 0, max: 0 },
  willr: { min: 1, max: 1 },
  momentum: { min: 2, max: 2 },
  // Math
  abs: { min: 1, max: 1 },
  floor: { min: 1, max: 1 },
  ceil: { min: 1, max: 1 },
  sqrt: { min: 1, max: 1 },
  log: { min: 1, max: 1 },
  exp: { min: 1, max: 1 },
  sign: { min: 1, max: 1 },
  round: { min: 1, max: 2 },
  pow: { min: 2, max: 2 },
  min: { min: 1, max: 32 },
  max: { min: 1, max: 32 },
  clamp: { min: 3, max: 3 },
  fade: { min: 2, max: 2 },
  // Text, time, symbol & cross-asset
  to_text: { min: 1, max: 2, v02: true },
  hour: { min: 0, max: 1, v02: true },
  minute: { min: 0, max: 1, v02: true },
  weekday: { min: 0, max: 1, v02: true },
  monthday: { min: 0, max: 1, v02: true },
  month: { min: 0, max: 1, v02: true },
  year: { min: 0, max: 1, v02: true },
  in_session: { min: 2, max: 3, v02: true },
  symbol: { min: 0, max: 0, v02: true },
  symbol_has: { min: 1, max: 1, v02: true },
  bar_minutes: { min: 0, max: 0, v02: true },
  timeframe: { min: 0, max: 0, v02: true },
  bar_time: { min: 1, max: 1, v02: true },
  time_bar: { min: 1, max: 1, v02: true },
  bar_date: { min: 1, max: 2, v02: true },
  high_between: { min: 2, max: 2, v02: true },
  low_between: { min: 2, max: 2, v02: true },
  htf: { min: 2, max: 3, v02: true },
  other: { min: 2, max: 3, v02: true },
  // Astronomy
  moon_phase: { min: 0, max: 1, v02: true },
  next_moon: { min: 2, max: 2, v02: true },
  planet: { min: 1, max: 3, v02: true },
  retrograde: { min: 1, max: 2, v02: true },
  // Lists
  list: { min: 0, max: 64, v02: true },
  push: { min: 2, max: 2, effect: true, v02: true },
  push_front: { min: 2, max: 2, effect: true, v02: true },
  pop: { min: 1, max: 1, effect: true, v02: true },
  pop_front: { min: 1, max: 1, effect: true, v02: true },
  clear: { min: 1, max: 1, effect: true, v02: true },
  len: { min: 1, max: 1, v02: true },
  get: { min: 2, max: 2, v02: true },
  put: { min: 3, max: 3, effect: true, v02: true },
  remove: { min: 2, max: 2, effect: true, v02: true },
  list_max: { min: 1, max: 1, v02: true },
  list_min: { min: 1, max: 1, v02: true },
  list_sum: { min: 1, max: 1, v02: true },
  // Drawing objects & HUD panels
  new_line: { min: 4, max: 8, effect: true, v02: true },
  new_box: { min: 4, max: 7, effect: true, v02: true },
  new_label: { min: 3, max: 7, effect: true, v02: true },
  vline: { min: 1, max: 5, effect: true, v02: true },
  hline: { min: 1, max: 6, effect: true, v02: true },
  new_circle: { min: 4, max: 6, effect: true, v02: true },
  move: { min: 3, max: 5, effect: true, v02: true },
  stretch: { min: 2, max: 2, effect: true, v02: true },
  retext: { min: 2, max: 2, effect: true, v02: true },
  recolor: { min: 2, max: 3, effect: true, v02: true },
  restyle: { min: 2, max: 5, effect: true, v02: true },
  erase: { min: 1, max: 1, effect: true, v02: true },
  erase_all: { min: 0, max: 1, effect: true, v02: true },
  exists: { min: 1, max: 1, v02: true },
  x1_of: { min: 1, max: 1, v02: true },
  y1_of: { min: 1, max: 1, v02: true },
  x2_of: { min: 1, max: 1, v02: true },
  y2_of: { min: 1, max: 1, v02: true },
  panel: { min: 1, max: 2, effect: true, v02: true },
  new_panel: { min: 1, max: 2, effect: true, v02: true },
  cell: { min: 3, max: 8, effect: true, v02: true },
  cell_in: { min: 4, max: 9, effect: true, v02: true },
  cell_style: { min: 4, max: 6, effect: true, v02: true },
  merge_cells: { min: 5, max: 5, effect: true, v02: true },
  panel_frame: { min: 2, max: 5, effect: true, v02: true },
  panel_clear: { min: 1, max: 1, effect: true, v02: true },
  // Compatibility helpers
  plot: { min: 1, max: 3, effect: true, v02: true },
};

export function resolveFn(name: string): string {
  const stripped = name.replace(/^(ta|math)\./, "");
  return FUNC_AR[stripped] ?? stripped;
}

export function resolveSeries(name: string): string {
  return SERIES_AR[name] ?? name;
}

function exprPos(e: Expr, fallback?: SourcePos): SourcePos {
  if (e.line) return { line: e.line, col: e.col ?? 1 };
  if (e.kind === "binary") return exprPos(e.left, fallback);
  if (e.kind === "unary") return exprPos(e.operand, fallback);
  if (e.kind === "ternary") return exprPos(e.condition, fallback);
  if (e.kind === "index") return exprPos(e.target, fallback);
  return fallback ?? { line: 1, col: 1 };
}

function normalizeSymbolRef(raw: string): string {
  return raw.toUpperCase().replace(/[\s/]/g, "").trim();
}

export function check(def: IndicatorDef): MersadScriptDiagnostic[] {
  const errs: MersadScriptDiagnostic[] = [];
  const pushErr = (code: string, pos?: SourcePos, params: Record<string, string | number | undefined> = {}) => {
    errs.push(makeError(code, pos, params, "error"));
  };

  if (def.hasDuplicateHeader) {
    pushErr("header_twice", def.duplicateHeaderPos ?? { line: 1, col: 1 });
  }

  const isExpert = def.kind === "expert" || def.kind === "strategy";
  const isTool = def.kind === "tool";

  const builtinNames = new Set<string>([
    ...BAR_SERIES,
    ...Object.keys(SERIES_AR),
    ...NAMED_COLORS,
    ...CONSTANTS,
    ...(isExpert ? POSITION_SERIES : []),
  ]);

  const v02Names = new Set<string>();
  for (const [fnName, meta] of Object.entries(BUILTIN_FUNCS)) {
    if (meta.v02) v02Names.add(fnName);
  }
  for (const [arName, enName] of Object.entries(FUNC_AR)) {
    if (BUILTIN_FUNCS[enName]?.v02) v02Names.add(arName);
  }

  const reservedAll = new Set<string>([
    ...builtinNames,
    ...POSITION_SERIES,
    ...Object.keys(BUILTIN_FUNCS),
    ...Object.keys(FUNC_AR),
  ]);
  const reservedVar = (n: string) => reservedAll.has(n) && !v02Names.has(n);

  const globals = new Set<string>();
  const keeps = new Set<string>();
  const letNames = new Set<string>();
  const userFns = new Map<string, number>();
  let draws = 0;
  let levels = 0;

  const symbolInputs = new Set<string>(
    def.inputs.filter((inp) => inp.kind === "symbol").map((inp) => inp.key)
  );
  const otherSyms = new Set<string>();

  const define = (name: string, pos: SourcePos | undefined, scope: Set<string>) => {
    if (reservedVar(name) || Object.prototype.hasOwnProperty.call(LEXER_KEYWORDS, name)) {
      pushErr("reserved", pos, { name });
    } else if (scope.has(name) || globals.has(name) || userFns.has(name)) {
      pushErr("redefined", pos, { name });
    }
    scope.add(name);
  };

  // Header options & info metadata checks
  for (const opt of def.optionEntries ?? []) {
    if (!isExpert) {
      pushErr("expert_only", opt, { what: "option" });
    }
    if (!OPTIONS.includes(opt.name as (typeof OPTIONS)[number])) {
      pushErr("bad_option", opt, { name: opt.name });
    }
  }
  for (const inf of def.infoEntries ?? []) {
    if (!INFO_FIELDS.includes(inf.name as (typeof INFO_FIELDS)[number])) {
      pushErr("bad_info", inf, { name: inf.name });
    }
  }

  // Register declared inputs & point helper variables
  for (const inp of def.inputs) {
    const pos: SourcePos = { line: inp.line ?? 1, col: inp.col ?? 1 };
    define(inp.key, pos, globals);
    if (inp.kind === "point") {
      define(`${inp.key}_price`, pos, globals);
      define(`${inp.key}_bar`, pos, globals);
    }
  }

  if (isTool) {
    const ptCount = def.inputs.filter((i) => i.kind === "point").length;
    if (ptCount < 1 || ptCount > MAX_TOOL_POINTS) {
      pushErr(
        "tool_points",
        { line: def.headerLine ?? 1, col: def.headerCol ?? 1 },
        { max: MAX_TOOL_POINTS, got: ptCount }
      );
    }
  }

  const checkExpr = (
    e: Expr,
    locals: Set<string>,
    inSingleLineFn: boolean,
    wantTuple = 0,
    stmtPos?: SourcePos
  ): void => {
    const pos = exprPos(e, stmtPos);
    switch (e.kind) {
      case "literal":
        return;
      case "ident": {
        if (locals.has(e.name) || globals.has(e.name) || builtinNames.has(e.name)) {
          return;
        }
        if ((POSITION_SERIES as readonly string[]).includes(e.name)) {
          pushErr("expert_only", pos, { what: e.name });
          return;
        }
        if (BUILTIN_FUNCS[resolveFn(e.name)] || userFns.has(e.name)) {
          pushErr("expected", pos, { what: `"${e.name}(...)"`, found: `"${e.name}"` });
          return;
        }
        pushErr("unknown_name", pos, {
          name: e.name,
          hint: closest(e.name, [...locals, ...globals, ...builtinNames]) ?? "",
        });
        return;
      }
      case "unary":
        checkExpr(e.operand, locals, inSingleLineFn, 0, pos);
        return;
      case "binary":
        checkExpr(e.left, locals, inSingleLineFn, 0, pos);
        checkExpr(e.right, locals, inSingleLineFn, 0, pos);
        return;
      case "ternary":
        checkExpr(e.condition, locals, inSingleLineFn, 0, pos);
        checkExpr(e.thenExpr, locals, inSingleLineFn, 0, pos);
        checkExpr(e.elseExpr, locals, inSingleLineFn, 0, pos);
        return;
      case "index":
        checkExpr(e.target, locals, inSingleLineFn, 0, pos);
        checkExpr(e.offset, locals, inSingleLineFn, 0, pos);
        return;
      case "call": {
        const fname = resolveFn(e.callee);
        const f = BUILTIN_FUNCS[fname];
        if (f) {
          if (f.effect && inSingleLineFn) {
            pushErr("not_in_fn", pos, { what: e.callee });
          }
          if (e.args.length < f.min || e.args.length > f.max) {
            pushErr("arity", pos, {
              name: e.callee,
              want: f.min === f.max ? f.min : `${f.min}-${f.max}`,
              got: e.args.length,
            });
          }
          if (fname === "other" && e.args.length > 0) {
            const first = e.args[0];
            if (first.kind === "literal" && typeof first.value === "string") {
              otherSyms.add(normalizeSymbolRef(first.value));
            } else if (first.kind === "ident" && symbolInputs.has(first.name) && !locals.has(first.name)) {
              otherSyms.add(`input:${first.name}`);
            } else {
              pushErr("other_symbol", exprPos(first, pos));
            }
            if (otherSyms.size > MAX_OTHERS) {
              pushErr("too_many", pos, { what: "other symbols", max: MAX_OTHERS });
            }
          }
          if (f.tuple && wantTuple === 0) {
            pushErr("tuple_needed", pos, { name: e.callee });
          } else if (f.tuple && wantTuple !== f.tuple) {
            pushErr("tuple_count", pos, { name: e.callee, want: f.tuple, got: wantTuple });
          } else if (!f.tuple && wantTuple > 1) {
            pushErr("not_tuple", pos, { name: e.callee });
          }
        } else if (userFns.has(e.callee)) {
          const want = userFns.get(e.callee)!;
          if (e.args.length !== want) {
            pushErr("arity", pos, { name: e.callee, want, got: e.args.length });
          }
          if (wantTuple > 1) {
            pushErr("not_tuple", pos, { name: e.callee });
          }
        } else if (globals.has(e.callee) || locals.has(e.callee) || builtinNames.has(e.callee)) {
          pushErr("not_fn", pos, { name: e.callee });
        } else {
          pushErr("unknown_fn", pos, {
            name: e.callee,
            hint: closest(fname, [...Object.keys(BUILTIN_FUNCS), ...userFns.keys()]) ?? "",
          });
        }
        for (const a of e.args) {
          checkExpr(a, locals, inSingleLineFn, 0, pos);
        }
        return;
      }
    }
  };

  let loops = 0;
  let inBlockFn = false;

  const checkBlock = (list: Statement[], top: boolean, locals: Set<string>): void => {
    const blockLocals = new Set(locals);
    const declaredHere = new Set<string>();
    for (const s of list) {
      checkStmt(s, top, blockLocals, declaredHere);
    }
  };

  const checkStmt = (
    s: Statement,
    top: boolean,
    locals: Set<string>,
    declaredHere: Set<string>
  ): void => {
    const pos: SourcePos = { line: s.line ?? 1, col: s.col ?? 1 };
    const topOnly = (what: string) => {
      if (!top) pushErr("top_only", pos, { what });
    };
    const expertOnly = (what: string) => {
      if (!isExpert) pushErr("expert_only", pos, { what });
    };

    if (
      isTool &&
      (s.kind === "draw" ||
        s.kind === "level" ||
        s.kind === "mark" ||
        s.kind === "paint" ||
        s.kind === "alert")
    ) {
      pushErr("not_in_tool", pos, { what: s.kind });
      return;
    }

    if (
      inBlockFn &&
      (s.kind === "keep" ||
        s.kind === "mark" ||
        s.kind === "paint" ||
        s.kind === "alert" ||
        s.kind === "trade" ||
        s.kind === "protect")
    ) {
      pushErr("not_in_fn", pos, {
        what: s.kind === "trade" ? s.action : s.kind === "protect" ? s.kindName : s.kind,
      });
      return;
    }

    switch (s.kind) {
      case "let": {
        if (s.name === "__expr_tmp") {
          checkExpr(s.value, locals, false, 0, pos);
          return;
        }
        if (s.isReassign) {
          if (!keeps.has(s.name) && !locals.has(s.name) && !letNames.has(s.name)) {
            if (globals.has(s.name)) {
              pushErr("not_keep", pos, { name: s.name });
            } else {
              pushErr("unknown_name", pos, {
                name: s.name,
                hint: closest(s.name, [...keeps, ...letNames, ...locals]) ?? "",
              });
            }
          }
          checkExpr(s.value, locals, false, 0, pos);
          return;
        }
        const names = s.names ?? [s.name];
        checkExpr(s.value, locals, false, names.length > 1 ? names.length : 0, pos);
        for (const n of names) {
          if (reservedVar(n) || Object.prototype.hasOwnProperty.call(LEXER_KEYWORDS, n)) {
            pushErr("reserved", pos, { name: n });
          } else if (top) {
            if (globals.has(n) || userFns.has(n)) {
              pushErr("redefined", pos, { name: n });
            }
            globals.add(n);
            letNames.add(n);
          } else {
            // Block-scoped local: only collide within the same block or with globals/functions.
            // Sibling `if` / `else` / `repeat` / `for` / `while` blocks never collide.
            if (declaredHere.has(n) || globals.has(n) || userFns.has(n)) {
              pushErr("redefined", pos, { name: n });
            }
            declaredHere.add(n);
            locals.add(n);
          }
        }
        return;
      }
      case "keep": {
        checkExpr(s.value, locals, false, 0, pos);
        define(s.name, pos, globals);
        keeps.add(s.name);
        return;
      }
      case "fn": {
        topOnly("fn");
        const params = new Set<string>();
        for (const pn of s.params) {
          define(pn, pos, params);
        }
        if (s.isSingleLine) {
          const retStmt = s.body[0];
          if (retStmt && retStmt.kind === "return" && retStmt.value) {
            checkExpr(retStmt.value, params, true, 0, pos);
          }
        } else {
          inBlockFn = true;
          checkBlock(s.body, false, params);
          inBlockFn = false;
        }
        if (reservedAll.has(s.name) || Object.prototype.hasOwnProperty.call(LEXER_KEYWORDS, s.name)) {
          pushErr("reserved", pos, { name: s.name });
        } else if (globals.has(s.name) || userFns.has(s.name)) {
          pushErr("redefined", pos, { name: s.name });
        }
        userFns.set(s.name, s.params.length);
        return;
      }
      case "draw": {
        topOnly("draw");
        if (++draws > MAX_DRAW) {
          pushErr("too_many", pos, { what: "draw", max: MAX_DRAW });
        }
        if (s.width !== undefined && (!Number.isInteger(s.width) || s.width < 1 || s.width > 4)) {
          pushErr("bad_width", pos);
        }
        checkExpr(s.expr, locals, false, 0, pos);
        if (s.colorExpr) checkExpr(s.colorExpr, locals, false, 0, pos);
        return;
      }
      case "level": {
        topOnly("level");
        if (++levels > MAX_LEVEL) {
          pushErr("too_many", pos, { what: "level", max: MAX_LEVEL });
        }
        checkExpr(s.expr, locals, false, 0, pos);
        if (s.colorExpr) checkExpr(s.colorExpr, locals, false, 0, pos);
        return;
      }
      case "mark": {
        if (s.colorExpr) checkExpr(s.colorExpr, locals, false, 0, pos);
        return;
      }
      case "paint": {
        checkExpr(s.colorExpr, locals, false, 0, pos);
        return;
      }
      case "table": {
        checkExpr(s.expr, locals, false, 0, pos);
        if (s.colorExpr) checkExpr(s.colorExpr, locals, false, 0, pos);
        return;
      }
      case "alert":
        return;
      case "if": {
        checkExpr(s.condition, locals, false, 0, pos);
        checkBlock(s.body, false, locals);
        if (s.elseBody) checkBlock(s.elseBody, false, locals);
        return;
      }
      case "for": {
        checkExpr(s.startExpr, locals, false, 0, pos);
        checkExpr(s.endExpr, locals, false, 0, pos);
        if (s.stepExpr) checkExpr(s.stepExpr, locals, false, 0, pos);
        const inner = new Set(locals);
        const innerDeclared = new Set<string>();
        if (!s.countOnly) {
          if (reservedVar(s.varName) || Object.prototype.hasOwnProperty.call(LEXER_KEYWORDS, s.varName)) {
            pushErr("reserved", pos, { name: s.varName });
          } else if (globals.has(s.varName) || userFns.has(s.varName)) {
            pushErr("redefined", pos, { name: s.varName });
          }
          inner.add(s.varName);
          innerDeclared.add(s.varName);
        }
        loops++;
        for (const innerStmt of s.body) {
          checkStmt(innerStmt, false, inner, innerDeclared);
        }
        loops--;
        return;
      }
      case "while": {
        checkExpr(s.condition, locals, false, 0, pos);
        loops++;
        checkBlock(s.body, false, locals);
        loops--;
        return;
      }
      case "break":
      case "continue": {
        if (!loops) pushErr("not_in_loop", pos, { what: s.kind });
        return;
      }
      case "return": {
        if (!inBlockFn) pushErr("return_outside", pos);
        if (s.value) checkExpr(s.value, locals, false, 0, pos);
        return;
      }
      case "trade": {
        expertOnly(s.action);
        if (s.sizeExpr) checkExpr(s.sizeExpr, locals, false, 0, pos);
        return;
      }
      case "protect": {
        expertOnly(s.kindName);
        checkExpr(s.value, locals, false, 0, pos);
        return;
      }
    }
  };

  checkBlock(def.statements, true, new Set<string>());
  return errs;
}
