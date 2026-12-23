/**
 * Deterministic, offline, zero-LLM Pine Script v4/v5/v6 → MersadScript transpiler (G-19).
 *
 * Strictly emits portable MersadScript syntax verified against:
 *   - apps/web/lib/scripting/mersadscript/lexer.ts
 *   - apps/web/lib/scripting/mersadscript/parser.ts
 *   - apps/web/lib/scripting/mersadscript/check.ts
 *   - apps/web/lib/scripting/mersadscript/evaluator.ts
 *
 * Critical Pine → MersadScript semantic swaps enforced:
 *   - [mid, up, lo] = ta.bb(...)     → let (up, mid, lo) = bands(...)   (upper first)
 *   - [plus, minus, a] = ta.dmi(...) → let (a, plus, minus) = adx(...)  (adx first)
 *   - color.new(c, transp)           → fade(c, 1 - transp / 100)        (transparency → opacity)
 *   - x[k]                           → prev(x, k)
 *   - nz(x, fb)                      → either(x, fb)
 *   - na                             → none
 *   - true / false                   → yes / no
 *   - // comments                    → # comments
 *   - strategy(...)                  → expert "..." overlay
 *   - for i = a to b                 → repeat i from a to b ... end
 */

import { LEXER_KEYWORDS } from "@/lib/scripting/mersadscript/lexer";
import {
  BAR_SERIES,
  BUILTIN_FUNCS,
  CONSTANTS,
  MAX_DRAW,
  MAX_LEVEL,
  NAMED_COLORS,
  POSITION_SERIES,
} from "@/lib/scripting/mersadscript/check";

export type PineWarningSeverity = "warning" | "info";

export interface PineTranspileWarning {
  line: number; // 1-indexed original Pine line
  code: string;
  severity: PineWarningSeverity;
  feature: string;
  messageAr: string;
  messageEn: string;
  originalLine: string;
}

export interface PineTranspileResult {
  code: string;
  title: string;
  kind: "indicator" | "strategy";
  overlay: boolean;
  warnings: PineTranspileWarning[];
  unsupportedLines: number[];
  coveragePct: number;
  stats: {
    totalLines: number;
    translatedLines: number;
    unsupportedCount: number;
    detectedVersion: 4 | 5 | 6 | null;
  };
}

interface LogicalLine {
  lineNo: number;
  indent: number;
  raw: string;
  text: string;
}

interface ParsedCallArgs {
  positional: string[];
  named: Record<string, string>;
}

const PINE_COLOR_MAP: Record<string, string> = {
  red: "red",
  green: "green",
  blue: "blue",
  yellow: "yellow",
  orange: "orange",
  purple: "purple",
  white: "white",
  black: "black",
  gray: "gray",
  grey: "gray",
  silver: "silver",
  teal: "teal",
  aqua: "aqua",
  lime: "lime",
  maroon: "crimson",
  fuchsia: "pink",
  navy: "indigo",
  olive: "sand",
};

/**
 * Reserved MersadScript identifiers that must NEVER be emitted as user variable names.
 * Includes lexer keywords (color, name, width, stop, target, level, mark, as, from, to, end,
 * input, option, info, etc.), series names, constants, named colors, and non-v02 builtins.
 */
const RESERVED_MERSAD_VARS: ReadonlySet<string> = (() => {
  const s = new Set<string>([
    ...Object.keys(LEXER_KEYWORDS),
    ...BAR_SERIES,
    ...POSITION_SERIES,
    ...CONSTANTS,
    ...NAMED_COLORS,
    // Extra guard list explicitly called out for safety
    "color",
    "name",
    "width",
    "stop",
    "target",
    "level",
    "mark",
    "as",
    "from",
    "to",
    "end",
    "input",
    "option",
    "info",
  ]);
  for (const [fnName, meta] of Object.entries(BUILTIN_FUNCS)) {
    if (!meta.v02) s.add(fnName);
  }
  return s;
})();

const UNSUPPORTED_PATTERNS: Array<{
  re: RegExp;
  code: string;
  feature: string;
  messageAr: string;
  messageEn: string;
}> = [
  {
    re: /\brequest\.security(?:_lower_tf)?\s*\(/,
    code: "UNSUPPORTED_REQUEST_SECURITY",
    feature: "request.security",
    messageAr: "الدالة request.security غير مدعومة في الوضع المحلي دون اتصال.",
    messageEn: "request.security is not supported by the offline transpiler.",
  },
  {
    re: /\bsecurity\s*\(/,
    code: "UNSUPPORTED_REQUEST_SECURITY",
    feature: "security",
    messageAr: "الدالة security (Pine v4) غير مدعومة في الوضع المحلي.",
    messageEn: "Legacy security() call is not supported offline.",
  },
  {
    re: /\bmatrix\.\w+/,
    code: "UNSUPPORTED_MATRIX",
    feature: "matrix.*",
    messageAr: "عمليات المصفوفات matrix.* غير مدعومة في MersadScript.",
    messageEn: "matrix.* operations are not supported in MersadScript.",
  },
  {
    re: /\bmap\.\w+/,
    code: "UNSUPPORTED_MAP",
    feature: "map.*",
    messageAr: "عمليات الخرائط map.* غير مدعومة في MersadScript.",
    messageEn: "map.* operations are not supported in MersadScript.",
  },
  {
    re: /\bpolyline\.\w+/,
    code: "UNSUPPORTED_POLYLINE",
    feature: "polyline.*",
    messageAr: "كائنات polyline.* غير مدعومة في MersadScript.",
    messageEn: "polyline.* objects are not supported in MersadScript.",
  },
  {
    re: /\blinefill\.\w+/,
    code: "UNSUPPORTED_LINEFILL",
    feature: "linefill.*",
    messageAr: "تعبئة الخطوط linefill.* غير مدعومة في MersadScript.",
    messageEn: "linefill.* objects are not supported in MersadScript.",
  },
  {
    re: /\btable\.(?:new|cell|merge_cells|clear|delete|set_\w+)\s*\(/,
    code: "UNSUPPORTED_TABLE",
    feature: "table.*",
    messageAr: "جداول table.* غير مدعومة بشكل تلقائي؛ تم استبدالها بتعليق.",
    messageEn: "table.* calls are not supported by the offline transpiler.",
  },
  {
    re: /\barray\.(?:new\w*|from|push|pop|get|set|size|shift|unshift|slice|clear|copy|sum|avg|max|min)\s*\(/,
    code: "UNSUPPORTED_ARRAY",
    feature: "array.*",
    messageAr: "مصفوفات array.* غير مدعومة بشكل تلقائي؛ تم استبدالها بتعليق.",
    messageEn: "array.* calls are not supported by the offline transpiler.",
  },
  {
    re: /^\s*bgcolor\s*\(/,
    code: "UNSUPPORTED_BGCOLOR",
    feature: "bgcolor",
    messageAr: "تلوين خلفية الرسم bgcolor غير مدعوم مباشرة في MersadScript.",
    messageEn: "bgcolor() background shading is not supported directly in MersadScript.",
  },
  {
    re: /^\s*fill\s*\(/,
    code: "UNSUPPORTED_FILL",
    feature: "fill",
    messageAr: "التعبئة fill() بين خطين غير مدعومة مباشرة في MersadScript.",
    messageEn: "fill() between plots is not supported directly in MersadScript.",
  },
  {
    re: /^\s*(?:export\s+)?type\s+[A-Za-z_]\w*/,
    code: "UNSUPPORTED_TYPE",
    feature: "type",
    messageAr: "تعريف الأنواع المخصصة UDT غير مدعوم في MersadScript.",
    messageEn: "Custom UDT type declarations are not supported in MersadScript.",
  },
  {
    re: /^\s*(?:export\s+)?method\s+[A-Za-z_]\w*/,
    code: "UNSUPPORTED_METHOD",
    feature: "method",
    messageAr: "الدوال المرتبطة method غير مدعومة في MersadScript.",
    messageEn: "method declarations are not supported in MersadScript.",
  },
  {
    re: /^\s*import\s+/,
    code: "UNSUPPORTED_IMPORT",
    feature: "import",
    messageAr: "استيراد المكتبات الخارجية import غير مدعوم دون اتصال.",
    messageEn: "External library imports are not supported offline.",
  },
];

/** Strip `//` comments outside single/double quoted strings. */
function stripLineComment(line: string): string {
  let inQuote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === "\\") {
        i++;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === "/" && line[i + 1] === "/") {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Count net paren/bracket balance outside strings. */
function parenDelta(s: string): number {
  let delta = 0;
  let inQuote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuote) {
      if (ch === "\\") i++;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") inQuote = ch;
    else if (ch === "(" || ch === "[") delta++;
    else if (ch === ")" || ch === "]") delta--;
  }
  return delta;
}

function measureIndent(rawLine: string): number {
  let col = 0;
  for (let i = 0; i < rawLine.length; i++) {
    const ch = rawLine[i];
    if (ch === " ") col += 1;
    else if (ch === "\t") col += 4;
    else break;
  }
  return col;
}

function unquoteString(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return t;
}

function quoteMersadString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Split top-level comma-separated args respecting nested `()`, `[]`, and strings. */
function splitTopLevelArgs(argStr: string): string[] {
  const out: string[] = [];
  let cur = "";
  let depth = 0;
  let inQuote: string | null = null;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (inQuote) {
      cur += ch;
      if (ch === "\\" && i + 1 < argStr.length) {
        cur += argStr[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
    } else if (ch === "(" || ch === "[") {
      depth++;
      cur += ch;
    } else if (ch === ")" || ch === "]") {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === "," && depth === 0) {
      if (cur.trim().length > 0) out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) out.push(cur.trim());
  return out;
}

function parseCallArgs(argStr: string): ParsedCallArgs {
  const positional: string[] = [];
  const named: Record<string, string> = {};
  for (const part of splitTopLevelArgs(argStr)) {
    const eqMatch = /^([A-Za-z_]\w*)\s*=\s*(?!=)([\s\S]+)$/.exec(part);
    if (eqMatch) {
      named[eqMatch[1]] = eqMatch[2].trim();
    } else {
      positional.push(part);
    }
  }
  return { positional, named };
}

/** Extract call name and inner argument string if `text` is a single function call. */
function extractCall(text: string): { callee: string; argsText: string } | null {
  const t = text.trim();
  const m = /^([A-Za-z_][\w.]*)\s*\(/.exec(t);
  if (!m) return null;
  const openIdx = t.indexOf("(", m[1].length);
  let depth = 0;
  let inQuote: string | null = null;
  for (let i = openIdx; i < t.length; i++) {
    const ch = t[i];
    if (inQuote) {
      if (ch === "\\") i++;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") inQuote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) {
        if (i !== t.length - 1) return null;
        return { callee: m[1], argsText: t.slice(openIdx + 1, i) };
      }
    }
  }
  return null;
}

/** Strip leading Pine type annotations such as `int `, `float `, `bool `, `string `, `color `, `series float `. */
function stripPineTypePrefix(lhs: string): { hadVar: boolean; rest: string } {
  let s = lhs.trim();
  let hadVar = false;
  if (/^(?:varip|var)\s+/.test(s)) {
    hadVar = true;
    s = s.replace(/^(?:varip|var)\s+/, "");
  }
  s = s.replace(
    /^(?:(?:series|simple|const|input)\s+)?(?:int|float|bool|string|color|line|label|box|table)\s+(?=[A-Za-z_])/,
    ""
  );
  return { hadVar, rest: s.trim() };
}

/**
 * Find matching closing delimiter for `(` or `[` starting at `openIdx`,
 * skipping strings.
 */
function findMatchingClose(s: string, openIdx: number): number {
  const open = s[openIdx];
  const close = open === "(" ? ")" : "]";
  let depth = 0;
  let inQuote: string | null = null;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i];
    if (inQuote) {
      if (ch === "\\") i++;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") inQuote = ch;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Rewrite all calls to `targetCallee(...)` inside `expr` using `replacer(argsText)`
 * while strictly ignoring string literals.
 */
function replaceCalls(
  expr: string,
  targetRe: RegExp,
  replacer: (callee: string, argsText: string) => string
): string {
  let out = "";
  let i = 0;
  let inQuote: string | null = null;
  while (i < expr.length) {
    const ch = expr[i];
    if (inQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < expr.length) {
        out += expr[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }
    const prev = i > 0 ? expr[i - 1] : "";
    if (!/[A-Za-z0-9_.]/.test(prev)) {
      const m = targetRe.exec(expr.slice(i));
      if (m && m.index === 0) {
        const openIdx = i + m[0].length - 1;
        const closeIdx = findMatchingClose(expr, openIdx);
        if (closeIdx !== -1) {
          const callee = m[1];
          const inner = expr.slice(openIdx + 1, closeIdx);
          const transformedInner = replaceCalls(inner, targetRe, replacer);
          out += replacer(callee, transformedInner);
          i = closeIdx + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Safely rename identifiers present in `renameMap` inside a Pine expression.
 * Never touches string literals, member access after `.`, or named argument keys (`key=val`).
 */
function applyIdentifierRenames(expr: string, renameMap: Map<string, string>): string {
  if (renameMap.size === 0) return expr;
  let out = "";
  let i = 0;
  let inQuote: string | null = null;
  while (i < expr.length) {
    const ch = expr[i];
    if (inQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < expr.length) {
        out += expr[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const prev = i > 0 ? expr[i - 1] : "";
      let j = i + 1;
      while (j < expr.length && /[A-Za-z0-9_]/.test(expr[j])) j++;
      const word = expr.slice(i, j);
      const next = expr[j] ?? "";
      // Skip namespace qualifiers (color.new, ta.ema), properties (.close), and named args (stop=sl)
      const afterSpaces = expr.slice(j).match(/^\s*(=)(?!=)/);
      const isNamespaceOrProp = prev === "." || next === ".";
      const isNamedArgKey = Boolean(afterSpaces) && prev !== "=" && prev !== "!";
      const renamed = renameMap.get(word);
      if (renamed && !isNamespaceOrProp && !isNamedArgKey) {
        out += renamed;
      } else {
        out += word;
      }
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Convert Pine series indexing `expr[k]` into MersadScript `prev(expr, k)`
 * outside string literals.
 */
function rewriteSeriesIndexing(expr: string): string {
  let out = "";
  let i = 0;
  let inQuote: string | null = null;
  while (i < expr.length) {
    const ch = expr[i];
    if (inQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < expr.length) {
        out += expr[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === "[" && out.length > 0) {
      const prevCh = out[out.length - 1];
      if (/[A-Za-z0-9_)]/.test(prevCh)) {
        const closeIdx = findMatchingClose(expr, i);
        if (closeIdx !== -1) {
          const offsetRaw = expr.slice(i + 1, closeIdx).trim();
          const offset = rewriteSeriesIndexing(offsetRaw);
          // Find start of target token backwards in `out`
          let start = out.length - 1;
          if (prevCh === ")") {
            let depth = 0;
            while (start >= 0) {
              if (out[start] === ")") depth++;
              else if (out[start] === "(") {
                depth--;
                if (depth === 0) break;
              }
              start--;
            }
            // Include preceding callee identifier if this is a call like ema(close, 9)[1]
            let fnStart = start - 1;
            while (fnStart >= 0 && /[A-Za-z0-9_.]/.test(out[fnStart])) fnStart--;
            start = fnStart + 1;
          } else {
            while (start >= 0 && /[A-Za-z0-9_.]/.test(out[start])) start--;
            start += 1;
          }
          const target = out.slice(start);
          if (target.length > 0 && offset.length > 0) {
            out = `${out.slice(0, start)}prev(${target}, ${offset})`;
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/** Rewrite non-string tokens in an expression (booleans, na, logical ops, color.*, strategy.*, etc.). */
function rewriteTokensOutsideStrings(
  expr: string,
  fn: (codeChunk: string) => string
): string {
  let out = "";
  let buf = "";
  let inQuote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (inQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < expr.length) {
        out += expr[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (buf) {
        out += fn(buf);
        buf = "";
      }
      inQuote = ch;
      out += ch;
      continue;
    }
    buf += ch;
  }
  if (buf) out += fn(buf);
  return out;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const hex = (v: number) => clampByte(v).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function formatOpacityFromTransp(transpExpr: string): string {
  const num = Number(transpExpr.trim());
  if (Number.isFinite(num)) {
    const op = Math.max(0, Math.min(1, 1 - num / 100));
    return String(Number(op.toFixed(4)));
  }
  return `clamp(1 - (${transpExpr.trim()}) / 100, 0, 1)`;
}

function parseColorLiteralOrExpr(
  raw: string | undefined,
  transformFn: (s: string) => string
): string {
  if (!raw) return "blue";
  const t = raw.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t)) {
    return quoteMersadString(t.toLowerCase());
  }
  return transformFn(t);
}

/** Collect all declared Pine variable names so reserved MersadScript words are safely renamed. */
function buildReservedRenameMap(lines: LogicalLine[]): Map<string, string> {
  const declared = new Set<string>();
  const reservedMap = new Map<string, string>();
  const safeName = (raw: string): string => {
    let candidate = `${raw}_v`;
    let idx = 2;
    while (RESERVED_MERSAD_VARS.has(candidate) || declared.has(candidate)) {
      candidate = `${raw}_v${idx++}`;
    }
    return candidate;
  };

  for (const l of lines) {
    const t = l.text;
    if (/^(?:indicator|strategy|study)\s*\(/.test(t)) continue;
    // Tuple assignment `[a, b, c] = ...`
    const tupleM = /^\[([^\]]+)\]\s*[:=]=?/.exec(t);
    if (tupleM) {
      for (const v of tupleM[1].split(",")) {
        const name = v.trim();
        if (/^[A-Za-z_]\w*$/.test(name) && name !== "_") declared.add(name);
      }
      continue;
    }
    // `for i = ...`
    const forM = /^for\s+([A-Za-z_]\w*)\s*=/.exec(t);
    if (forM) {
      declared.add(forM[1]);
      continue;
    }
    // `x = ...` or `var x = ...` or `int x = ...`
    const assignM = /^(?:(?:varip|var)\s+)?(?:(?:series|simple|const|input)\s+)?(?:(?:int|float|bool|string|color|line|label|box|table)\s+)?([A-Za-z_]\w*)\s*=(?!=)/.exec(t);
    if (assignM) {
      declared.add(assignM[1]);
    }
  }

  for (const name of declared) {
    if (RESERVED_MERSAD_VARS.has(name)) {
      reservedMap.set(name, safeName(name));
    }
  }
  return reservedMap;
}

/** Pre-pass: strip BOM, detect version, strip comments, and join multiline continuations. */
function preprocessPine(pineSource: string): {
  lines: LogicalLine[];
  detectedVersion: 4 | 5 | 6 | null;
} {
  const cleaned = pineSource.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rawLines = cleaned.split("\n");
  let detectedVersion: 4 | 5 | 6 | null = null;
  const out: LogicalLine[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const verMatch = /^\s*\/\/@version=([456])\b/.exec(rawLine);
    if (verMatch) {
      detectedVersion = Number(verMatch[1]) as 4 | 5 | 6;
      i++;
      continue;
    }
    const stripped = stripLineComment(rawLine);
    if (!stripped.trim()) {
      i++;
      continue;
    }

    const startLineNo = i + 1;
    const indent = measureIndent(rawLine);
    let combined = stripped.trim();
    let balance = parenDelta(combined);

    const needsContinuation = (s: string, bal: number) =>
      bal > 0 || /(?:,|\?|:|\+|-|\*|\/|\band|\bor|\bnot|=|:=)\s*$/.test(s);

    while (i + 1 < rawLines.length && needsContinuation(combined, balance)) {
      const nextRaw = rawLines[i + 1];
      const nextStripped = stripLineComment(nextRaw).trim();
      if (!nextStripped) {
        i++;
        continue;
      }
      combined = `${combined} ${nextStripped}`;
      balance = parenDelta(combined);
      i++;
    }

    out.push({ lineNo: startLineNo, indent, raw: rawLine.trim(), text: combined });
    i++;
  }

  return { lines: out, detectedVersion };
}

export function transpilePineToMersadScript(pineSource: string): PineTranspileResult {
  const warnings: PineTranspileWarning[] = [];
  const unsupportedLines: number[] = [];
  const { lines, detectedVersion } = preprocessPine(pineSource);
  const renameMap = buildReservedRenameMap(lines);

  let title = "Imported Pine Script";
  let kind: "indicator" | "strategy" = "indicator";
  let overlay = true;
  let hasExplicitHeader = false;
  let drawCount = 0;
  let levelCount = 0;
  let stCounter = 0;
  let totalExecutable = 0;
  let unsupportedCount = 0;

  const optionLines: string[] = [];
  const inputLines: string[] = [];
  const bodyLines: string[] = [];

  const declaredGlobals = new Set<string>();
  const keepVars = new Set<string>();
  const declaredBlockStack: Set<string>[] = [];
  const indentStack: number[] = [];

  const addWarning = (
    lineNo: number,
    code: string,
    severity: PineWarningSeverity,
    feature: string,
    messageAr: string,
    messageEn: string,
    originalLine: string
  ) => {
    warnings.push({ line: lineNo, code, severity, feature, messageAr, messageEn, originalLine });
    if (severity === "warning" && !unsupportedLines.includes(lineNo)) {
      unsupportedLines.push(lineNo);
    }
  };

  const resolveVarName = (raw: string): string => renameMap.get(raw) ?? raw;

  const isDeclared = (name: string): boolean => {
    if (declaredGlobals.has(name)) return true;
    return declaredBlockStack.some((blk) => blk.has(name));
  };

  const registerVar = (name: string, inBlock: boolean) => {
    if (inBlock && declaredBlockStack.length > 0) {
      declaredBlockStack[declaredBlockStack.length - 1].add(name);
    } else {
      declaredGlobals.add(name);
    }
  };

  const emitLine = (text: string, extraIndent = 0) => {
    const pad = "  ".repeat(Math.max(0, indentStack.length + extraIndent));
    bodyLines.push(`${pad}${text}`);
  };

  const closeBlocksToIndent = (nextIndent: number, isElifOrElse: boolean) => {
    while (indentStack.length > 0) {
      const topIndent = indentStack[indentStack.length - 1];
      if (isElifOrElse ? nextIndent < topIndent : nextIndent <= topIndent) {
        indentStack.pop();
        declaredBlockStack.pop();
        const pad = "  ".repeat(indentStack.length);
        bodyLines.push(`${pad}end`);
      } else {
        break;
      }
    }
  };

  const transformExpr = (rawExpr: string, lineNo: number, originalLine: string): string => {
    let e = rawExpr.trim();
    if (!e) return "none";

    // 1. Rename reserved user variables first (before emitting MersadScript keywords)
    e = applyIdentifierRenames(e, renameMap);

    // 2. Transform color.new(c, transp) → fade(c, 1 - transp/100)
    e = replaceCalls(e, /^(color\.new)\s*\(/, (_callee, argsText) => {
      const { positional } = parseCallArgs(argsText);
      const colArg = positional[0] ?? "blue";
      const transpArg = positional[1] ?? "0";
      return `fade(${colArg}, ${formatOpacityFromTransp(transpArg)})`;
    });

    // 3. Transform color.rgb(r, g, b[, transp]) → hex string / fade
    e = replaceCalls(e, /^(color\.rgb)\s*\(/, (_callee, argsText) => {
      const { positional } = parseCallArgs(argsText);
      const r = Number(positional[0]);
      const g = Number(positional[1]);
      const b = Number(positional[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        const hex = quoteMersadString(rgbToHex(r, g, b));
        if (positional[3] !== undefined) {
          return `fade(${hex}, ${formatOpacityFromTransp(positional[3])})`;
        }
        return hex;
      }
      addWarning(
        lineNo,
        "COLOR_RGB_DYNAMIC",
        "info",
        "color.rgb",
        "تم تبسيط color.rgb الديناميكي إلى اللون الأزرق.",
        "Dynamic color.rgb() arguments were simplified to blue.",
        originalLine
      );
      return "blue";
    });

    // 4. Transform Pine ta.* / math.* / str.* calls
    e = replaceCalls(e, /^((?:ta|math|str|strategy)\.[A-Za-z_]\w*|nz|na)\s*\(/, (callee, argsText) => {
      const { positional } = parseCallArgs(argsText);
      const a0 = positional[0] ?? "close";
      const a1 = positional[1];
      const a2 = positional[2];
      const a3 = positional[3];

      switch (callee) {
        case "ta.sma":
          return `sma(${a0}, ${a1 ?? "14"})`;
        case "ta.ema":
          return `ema(${a0}, ${a1 ?? "14"})`;
        case "ta.wma":
          return `wma(${a0}, ${a1 ?? "14"})`;
        case "ta.hma":
          return `hma(${a0}, ${a1 ?? "14"})`;
        case "ta.rma":
          return `smooth(${a0}, ${a1 ?? "14"})`;
        case "ta.rsi":
          return `rsi(${a0}, ${a1 ?? "14"})`;
        case "ta.atr":
          return `atr(${a0 || "14"})`;
        case "ta.tr":
          return "true_range()";
        case "ta.obv":
          return "obv()";
        case "ta.vwap":
          return "vwap()";
        case "ta.cci":
          return `cci(${positional.length >= 2 ? a1 : a0})`;
        case "ta.mfi":
          return `mfi(${positional.length >= 2 ? a1 : a0})`;
        case "ta.wpr":
          return `willr(${a0})`;
        case "ta.highest":
          return positional.length === 1 ? `highest(high, ${a0})` : `highest(${a0}, ${a1 ?? "14"})`;
        case "ta.lowest":
          return positional.length === 1 ? `lowest(low, ${a0})` : `lowest(${a0}, ${a1 ?? "14"})`;
        case "ta.stdev":
          return `stdev(${a0}, ${a1 ?? "14"})`;
        case "ta.crossover":
          return `crossup(${a0}, ${a1 ?? "0"})`;
        case "ta.crossunder":
          return `crossdown(${a0}, ${a1 ?? "0"})`;
        case "ta.cross":
          return `(crossup(${a0}, ${a1 ?? "0"}) or crossdown(${a0}, ${a1 ?? "0"}))`;
        case "ta.rising":
          return `rising(${a0}, ${a1 ?? "1"})`;
        case "ta.falling":
          return `falling(${a0}, ${a1 ?? "1"})`;
        case "ta.barssince":
          return `bars_since(${a0})`;
        case "ta.change":
          return a1 ? `change(${a0}, ${a1})` : `change(${a0})`;
        case "ta.roc":
          return `roc(${a0}, ${a1 ?? "9"})`;
        case "ta.mom":
          return `momentum(${a0}, ${a1 ?? "10"})`;
        case "ta.cum":
          addWarning(
            lineNo,
            "TA_CUM_WINDOW",
            "info",
            "ta.cum",
            "تم تحويل ta.cum إلى sum(..., 500) بنافذة محدودة.",
            "ta.cum() was approximated as sum(..., 500).",
            originalLine
          );
          return `sum(${a0}, 500)`;
        case "ta.bb":
          return `bands(${a0}, ${a1 ?? "20"}, ${a2 ?? "2"})`;
        case "ta.macd":
          return `macd(${a0}, ${a1 ?? "12"}, ${a2 ?? "26"}, ${a3 ?? "9"})`;
        case "ta.dmi":
          return `adx(${a1 ?? a0})`;
        case "ta.stoch":
          return `stoch(${positional[3] ?? positional[0] ?? "14"}, 3, 3)`;
        case "math.sum":
          return `sum(${a0}, ${a1 ?? "14"})`;
        case "math.abs":
          return `abs(${a0})`;
        case "math.floor":
          return `floor(${a0})`;
        case "math.ceil":
          return `ceil(${a0})`;
        case "math.sqrt":
          return `sqrt(${a0})`;
        case "math.log":
          return `log(${a0})`;
        case "math.exp":
          return `exp(${a0})`;
        case "math.sign":
          return `sign(${a0})`;
        case "math.round":
          return a1 ? `round(${a0}, ${a1})` : `round(${a0})`;
        case "math.pow":
          return `pow(${a0}, ${a1 ?? "2"})`;
        case "math.min":
          return `min(${positional.join(", ") || a0})`;
        case "math.max":
          return `max(${positional.join(", ") || a0})`;
        case "math.avg":
          if (positional.length === 2) return `((${a0} + ${a1}) / 2)`;
          return `((${positional.join(" + ")}) / ${Math.max(1, positional.length)})`;
        case "nz":
          return `either(${a0}, ${a1 ?? "0"})`;
        case "na":
          return `na(${a0})`;
        case "str.tostring":
          return `to_text(${a0})`;
        default:
          return `${callee.replace(/^(ta|math)\./, "")}(${argsText})`;
      }
    });

    // 5. Rewrite hex literals, color.*, strategy.*, booleans, na, logical ops outside strings
    e = rewriteTokensOutsideStrings(e, (chunk) => {
      let c = chunk;
      // Standalone #rrggbb hex color literals → quoted string for MersadScript
      c = c.replace(/(?<![A-Za-z0-9_])#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g, (m) =>
        quoteMersadString(m.toLowerCase())
      );
      // color.<named>
      c = c.replace(/\bcolor\.([A-Za-z_]\w*)\b/g, (_m, cname: string) => {
        return PINE_COLOR_MAP[cname.toLowerCase()] ?? "blue";
      });
      // Standalone ta.tr / ta.vwap / ta.obv without parens
      c = c.replace(/\bta\.tr\b/g, "true_range()");
      c = c.replace(/\bta\.vwap\b/g, "vwap()");
      c = c.replace(/\bta\.obv\b/g, "obv()");
      // Strategy built-ins
      c = c.replace(/\bstrategy\.position_size\b/g, "position");
      c = c.replace(/\bstrategy\.position_avg_price\b/g, "entry_price");
      c = c.replace(/\bstrategy\.equity\b/g, "equity");
      c = c.replace(/\bstrategy\.netprofit\b/g, "profit");
      // Builtin runtime aliases
      c = c.replace(/\bbar_index\b/g, "bar");
      c = c.replace(/\bsyminfo\.ticker\b/g, "symbol()");
      c = c.replace(/\btimeframe\.period\b/g, "timeframe()");
      c = c.replace(/\bmath\.pi\b/g, "pi");
      // Booleans and na → MersadScript portable literals
      c = c.replace(/\btrue\b/g, "yes");
      c = c.replace(/\bfalse\b/g, "no");
      c = c.replace(/\bna\b/g, "none");
      // Logical operators
      c = c.replace(/&&/g, " and ");
      c = c.replace(/\|\|/g, " or ");
      c = c.replace(/!(?!=)/g, "not ");
      return c;
    });

    // 6. Rewrite Pine series indexing x[k] → prev(x, k)
    e = rewriteSeriesIndexing(e);

    // 7. Normalize spacing
    return e.replace(/\s{2,}/g, " ").trim();
  };

  /** Handle `input.*` declarations safely into MersadScript `input` lines. */
  const tryEmitInput = (
    varNameRaw: string,
    rhs: string,
    lineNo: number,
    originalLine: string
  ): boolean => {
    const call = extractCall(rhs);
    if (!call) return false;
    const isInputCall =
      call.callee === "input" || call.callee.startsWith("input.");
    if (!isInputCall) return false;

    const varName = resolveVarName(varNameRaw);
    const { positional, named } = parseCallArgs(call.argsText);
    const defVal = named.defval ?? positional[0];
    const lblRaw = named.title ?? positional[1];
    const label = lblRaw ? quoteMersadString(unquoteString(lblRaw)) : quoteMersadString(varNameRaw);

    if (call.callee === "input.source" || (call.callee === "input" && /^(?:close|open|high|low|volume|hl2|hlc3|ohlc4)$/.test((defVal ?? "").trim()))) {
      const srcExpr = transformExpr(defVal ?? "close", lineNo, originalLine);
      emitLine(`let ${varName} = ${srcExpr}`);
      registerVar(varName, indentStack.length > 0);
      addWarning(
        lineNo,
        "INPUT_SOURCE_DIRECT",
        "info",
        "input.source",
        `تم ربط المدخل "${varNameRaw}" مباشرة بالسلسلة ${srcExpr}.`,
        `input.source "${varNameRaw}" was bound directly to series ${srcExpr}.`,
        originalLine
      );
      return true;
    }

    if (call.callee === "input.bool" || defVal === "true" || defVal === "false") {
      const boolLit = defVal === "true" ? "yes" : "no";
      inputLines.push(`input ${varName} = ${boolLit} ${label}`);
      registerVar(varName, false);
      return true;
    }

    if (call.callee === "input.color" || (defVal && (/^color\./.test(defVal) || /^#/.test(defVal)))) {
      const col = parseColorLiteralOrExpr(defVal, (s) => transformExpr(s, lineNo, originalLine));
      inputLines.push(`input color ${varName} = ${col} ${label}`);
      registerVar(varName, false);
      return true;
    }

    if (call.callee === "input.string") {
      const optsRaw = named.options;
      if (optsRaw && optsRaw.trim().startsWith("[") && optsRaw.trim().endsWith("]")) {
        const opts = splitTopLevelArgs(optsRaw.trim().slice(1, -1)).map((o) =>
          quoteMersadString(unquoteString(o))
        );
        const defClean = quoteMersadString(unquoteString(defVal ?? opts[0] ?? ""));
        inputLines.push(`input ${varName} (${opts.join(", ")}) = ${defClean} ${label}`);
        registerVar(varName, false);
        return true;
      }
      const defClean = quoteMersadString(unquoteString(defVal ?? ""));
      inputLines.push(`input ${varName} = ${defClean} ${label}`);
      registerVar(varName, false);
      return true;
    }

    // input.int / input.float / numeric input
    const numVal = Number(defVal);
    const safeDef = Number.isFinite(numVal) ? String(numVal) : "14";
    const minVal = named.minval !== undefined && Number.isFinite(Number(named.minval)) ? Number(named.minval) : undefined;
    const maxVal = named.maxval !== undefined && Number.isFinite(Number(named.maxval)) ? Number(named.maxval) : undefined;
    const rangeStr =
      minVal !== undefined || maxVal !== undefined
        ? ` (${minVal ?? 1}..${maxVal ?? Math.max(200, Math.abs(Number(safeDef)) * 10)})`
        : "";
    inputLines.push(`input ${varName} = ${safeDef} ${label}${rangeStr}`);
    registerVar(varName, false);
    return true;
  };

  for (const item of lines) {
    const { lineNo, indent, raw, text } = item;
    const isElif = /^else\s+if\b/.test(text);
    const isElse = /^else\b/.test(text) && !isElif;

    // 1. Header: indicator() / strategy() / study()
    const headerCall = extractCall(text);
    if (
      headerCall &&
      (headerCall.callee === "indicator" ||
        headerCall.callee === "strategy" ||
        headerCall.callee === "study")
    ) {
      hasExplicitHeader = true;
      kind = headerCall.callee === "strategy" ? "strategy" : "indicator";
      const { positional, named } = parseCallArgs(headerCall.argsText);
      const tArg = named.title ?? positional[0];
      if (tArg) title = unquoteString(tArg);
      const ovArg = named.overlay;
      overlay = ovArg !== undefined ? ovArg.trim() === "true" : kind === "strategy";
      if (kind === "strategy") {
        if (named.initial_capital !== undefined && Number.isFinite(Number(named.initial_capital))) {
          optionLines.push(`option capital = ${Number(named.initial_capital)}`);
        }
        if (named.commission_value !== undefined && Number.isFinite(Number(named.commission_value))) {
          optionLines.push(`option fee = ${Number(named.commission_value)}`);
        }
        if (named.default_qty_value !== undefined && Number.isFinite(Number(named.default_qty_value))) {
          optionLines.push(`option size = ${Number(named.default_qty_value)}`);
        }
      }
      totalExecutable++;
      continue;
    }

    // Close open blocks based on indentation
    closeBlocksToIndent(indent, isElif || isElse);
    totalExecutable++;

    // 2. Unsupported Pine constructs → inline `#` comment + structured warning (+ safe `none` stub when assigned)
    const unsupportedMatch = UNSUPPORTED_PATTERNS.find((p) => p.re.test(text));
    if (unsupportedMatch) {
      unsupportedCount++;
      addWarning(
        lineNo,
        unsupportedMatch.code,
        "warning",
        unsupportedMatch.feature,
        unsupportedMatch.messageAr,
        unsupportedMatch.messageEn,
        raw
      );
      emitLine(`# [UNSUPPORTED Pine line ${lineNo}] ${unsupportedMatch.feature}: ${raw}`);
      // If assigned to variable(s), bind to `none` so downstream expressions still pass check()
      const tupleAssign = /^\[([^\]]+)\]\s*[:=]=\s*/.exec(text);
      const singleAssign = /^(?:(?:varip|var)\s+)?(?:(?:series|simple|const)\s+)?(?:(?:int|float|bool|string|color|line|label|box|table)\s+)?([A-Za-z_]\w*)\s*[:=]?=\s*/.exec(text);
      if (tupleAssign) {
        for (const v of tupleAssign[1].split(",")) {
          const cleanV = v.trim();
          if (/^[A-Za-z_]\w*$/.test(cleanV) && cleanV !== "_") {
            const safeV = resolveVarName(cleanV);
            if (!isDeclared(safeV)) {
              emitLine(`let ${safeV} = none`);
              registerVar(safeV, indentStack.length > 0);
            }
          }
        }
      } else if (singleAssign && !/^(?:if|else|for|while|bgcolor|fill|plot|hline|alertcondition|strategy|table|matrix|map|array|polyline|linefill|type|method|import)$/.test(singleAssign[1])) {
        const safeV = resolveVarName(singleAssign[1]);
        if (!isDeclared(safeV)) {
          emitLine(`let ${safeV} = none`);
          registerVar(safeV, indentStack.length > 0);
        }
      }
      continue;
    }

    // 3. Control flow: if / else if / else / for
    if (/^if\s+/.test(text) && !isElif) {
      const condRaw = text.replace(/^if\s+/, "").trim();
      emitLine(`if ${transformExpr(condRaw, lineNo, raw)} then`);
      indentStack.push(indent);
      declaredBlockStack.push(new Set());
      continue;
    }
    if (isElif) {
      const condRaw = text.replace(/^else\s+if\s+/, "").trim();
      const pad = "  ".repeat(Math.max(0, indentStack.length - 1));
      bodyLines.push(`${pad}elif ${transformExpr(condRaw, lineNo, raw)} then`);
      if (indentStack.length > 0) {
        indentStack[indentStack.length - 1] = indent;
        declaredBlockStack[declaredBlockStack.length - 1] = new Set();
      } else {
        indentStack.push(indent);
        declaredBlockStack.push(new Set());
      }
      continue;
    }
    if (isElse) {
      const pad = "  ".repeat(Math.max(0, indentStack.length - 1));
      bodyLines.push(`${pad}else`);
      if (indentStack.length > 0) {
        indentStack[indentStack.length - 1] = indent;
        declaredBlockStack[declaredBlockStack.length - 1] = new Set();
      } else {
        indentStack.push(indent);
        declaredBlockStack.push(new Set());
      }
      continue;
    }
    const forM = /^for\s+([A-Za-z_]\w*)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+by\s+(.+))?$/.exec(text);
    if (forM) {
      const loopVar = resolveVarName(forM[1]);
      const startE = transformExpr(forM[2], lineNo, raw);
      const endE = transformExpr(forM[3], lineNo, raw);
      if (forM[4]) {
        addWarning(
          lineNo,
          "FOR_STEP_IGNORED",
          "info",
          "for ... by",
          "تم تحويل حلقة for إلى repeat بدون خطوة مخصصة (الخطوة الافتراضية 1).",
          "for ... by step was mapped to repeat ... from ... to (default step 1).",
          raw
        );
      }
      emitLine(`repeat ${loopVar} from ${startE} to ${endE}`);
      indentStack.push(indent);
      const blk = new Set<string>([loopVar]);
      declaredBlockStack.push(blk);
      continue;
    }

    // 4. Tuple destructuring assignments: `[a, b, c] = ta.bb(...) | ta.dmi(...) | ta.macd(...) | ta.supertrend(...)`
    const tupleM = /^\[([^\]]+)\]\s*=\s*([\s\S]+)$/.exec(text);
    if (tupleM) {
      const vars = tupleM[1].split(",").map((v) => v.trim());
      const rhsCall = extractCall(tupleM[2]);
      if (rhsCall?.callee === "ta.bb") {
        // CRITICAL: Pine ta.bb returns [mid, up, lo]; MersadScript bands returns [up, mid, lo]
        const midV = resolveVarName(vars[0] || "_bb_mid");
        const upV = resolveVarName(vars[1] || "_bb_up");
        const loV = resolveVarName(vars[2] || "_bb_lo");
        const { positional } = parseCallArgs(rhsCall.argsText);
        const srcE = transformExpr(positional[0] ?? "close", lineNo, raw);
        const lenE = transformExpr(positional[1] ?? "20", lineNo, raw);
        const multE = transformExpr(positional[2] ?? "2", lineNo, raw);
        emitLine(`let (${upV}, ${midV}, ${loV}) = bands(${srcE}, ${lenE}, ${multE})`);
        [upV, midV, loV].forEach((v) => registerVar(v, indentStack.length > 0));
        continue;
      }
      if (rhsCall?.callee === "ta.dmi") {
        // CRITICAL: Pine ta.dmi returns [plusDI, minusDI, adx]; MersadScript adx returns [adx, plusDI, minusDI]
        const plusV = resolveVarName(vars[0] || "_di_plus");
        const minusV = resolveVarName(vars[1] || "_di_minus");
        const adxV = resolveVarName(vars[2] || "_adx");
        const { positional } = parseCallArgs(rhsCall.argsText);
        const adxLenE = transformExpr(positional[1] ?? positional[0] ?? "14", lineNo, raw);
        emitLine(`let (${adxV}, ${plusV}, ${minusV}) = adx(${adxLenE})`);
        [adxV, plusV, minusV].forEach((v) => registerVar(v, indentStack.length > 0));
        continue;
      }
      if (rhsCall?.callee === "ta.macd") {
        const mV = resolveVarName(vars[0] || "_macd_line");
        const sV = resolveVarName(vars[1] || "_macd_sig");
        const hV = resolveVarName(vars[2] || "_macd_hist");
        const { positional } = parseCallArgs(rhsCall.argsText);
        const srcE = transformExpr(positional[0] ?? "close", lineNo, raw);
        const fE = transformExpr(positional[1] ?? "12", lineNo, raw);
        const slE = transformExpr(positional[2] ?? "26", lineNo, raw);
        const sgE = transformExpr(positional[3] ?? "9", lineNo, raw);
        emitLine(`let (${mV}, ${sV}, ${hV}) = macd(${srcE}, ${fE}, ${slE}, ${sgE})`);
        [mV, sV, hV].forEach((v) => registerVar(v, indentStack.length > 0));
        continue;
      }
      if (rhsCall?.callee === "ta.supertrend") {
        // Deterministic inline SuperTrend expansion using keep, either(prev(...)), :=, if/then/else/end
        stCounter += 1;
        const pfx = `_st${stCounter}`;
        const stV = resolveVarName(vars[0] || `${pfx}_val`);
        const dirV = resolveVarName(vars[1] || `${pfx}_dir`);
        const { positional } = parseCallArgs(rhsCall.argsText);
        const factorE = transformExpr(positional[0] ?? "3", lineNo, raw);
        const atrLenE = transformExpr(positional[1] ?? "10", lineNo, raw);

        emitLine(`let ${pfx}_atr = atr(${atrLenE})`);
        emitLine(`let ${pfx}_raw_up = hl2 + (${factorE}) * either(${pfx}_atr, 0)`);
        emitLine(`let ${pfx}_raw_dn = hl2 - (${factorE}) * either(${pfx}_atr, 0)`);
        emitLine(`keep ${pfx}_up = 0`);
        emitLine(`keep ${pfx}_dn = 0`);
        emitLine(`keep ${dirV} = 1`);
        emitLine(`let ${pfx}_prev_up = either(prev(${pfx}_up, 1), ${pfx}_raw_up)`);
        emitLine(`let ${pfx}_prev_dn = either(prev(${pfx}_dn, 1), ${pfx}_raw_dn)`);
        emitLine(`let ${pfx}_prev_c = either(prev(close, 1), close)`);
        emitLine(`${pfx}_up := (${pfx}_raw_up < ${pfx}_prev_up or ${pfx}_prev_c > ${pfx}_prev_up) ? ${pfx}_raw_up : ${pfx}_prev_up`);
        emitLine(`${pfx}_dn := (${pfx}_raw_dn > ${pfx}_prev_dn or ${pfx}_prev_c < ${pfx}_prev_dn) ? ${pfx}_raw_dn : ${pfx}_prev_dn`);
        emitLine(`if ${dirV} == -1 and close > ${pfx}_prev_up then`);
        emitLine(`  ${dirV} := 1`);
        emitLine(`elif ${dirV} == 1 and close < ${pfx}_prev_dn then`);
        emitLine(`  ${dirV} := -1`);
        emitLine(`end`);
        emitLine(`let ${stV} = ${dirV} < 0 ? ${pfx}_dn : ${pfx}_up`);
        registerVar(`${pfx}_up`, false);
        registerVar(`${pfx}_dn`, false);
        registerVar(dirV, false);
        registerVar(stV, indentStack.length > 0);
        keepVars.add(dirV);
        continue;
      }

      // Generic tuple assignment fallback
      const safeVars = vars.map((v, idx) => resolveVarName(v || `_t${idx}`));
      emitLine(`let (${safeVars.join(", ")}) = ${transformExpr(tupleM[2], lineNo, raw)}`);
      safeVars.forEach((v) => registerVar(v, indentStack.length > 0));
      continue;
    }

    // 5. Visuals, alerts & strategy statements
    const stmtCall = extractCall(text);
    if (stmtCall) {
      const { callee, argsText } = stmtCall;
      const { positional, named } = parseCallArgs(argsText);

      if (callee === "plot") {
        if (indentStack.length > 0) {
          unsupportedCount++;
          addWarning(
            lineNo,
            "PLOT_NOT_TOP_LEVEL",
            "warning",
            "plot",
            "الدالة draw يجب أن تكون في المستوى الأعلى فقط في MersadScript.",
            "plot() inside a block cannot be emitted because draw is top-level only.",
            raw
          );
          emitLine(`# [UNSUPPORTED Pine line ${lineNo}] nested plot: ${raw}`);
          continue;
        }
        if (drawCount >= MAX_DRAW) {
          unsupportedCount++;
          addWarning(
            lineNo,
            "MAX_DRAW_EXCEEDED",
            "warning",
            "plot",
            `تم تجاوز الحد الأقصى للرسوم (${MAX_DRAW}) في MersadScript.`,
            `Maximum draw series limit (${MAX_DRAW}) reached in MersadScript.`,
            raw
          );
          emitLine(`# [UNSUPPORTED Pine line ${lineNo}] max draw limit: ${raw}`);
          continue;
        }
        drawCount++;
        const exprE = transformExpr(named.series ?? positional[0] ?? "close", lineNo, raw);
        const nameRaw = named.title ?? positional[1] ?? `"Plot ${drawCount}"`;
        const nameStr = quoteMersadString(unquoteString(nameRaw));
        const colE = parseColorLiteralOrExpr(named.color ?? positional[2], (s) =>
          transformExpr(s, lineNo, raw)
        );
        const lwNum = Number(named.linewidth ?? positional[3]);
        const width = Number.isFinite(lwNum) ? Math.min(4, Math.max(1, Math.round(lwNum))) : 2;
        const styleArg = named.style ?? "";
        const styleSuffix = styleArg.includes("histogram") || styleArg.includes("columns") ? " style histogram" : "";
        emitLine(`draw ${exprE} name ${nameStr} color ${colE} width ${width}${styleSuffix}`);
        continue;
      }

      if (callee === "hline") {
        if (indentStack.length > 0) {
          unsupportedCount++;
          addWarning(
            lineNo,
            "HLINE_NOT_TOP_LEVEL",
            "warning",
            "hline",
            "الدالة level يجب أن تكون في المستوى الأعلى فقط في MersadScript.",
            "hline() inside a block cannot be emitted because level is top-level only.",
            raw
          );
          emitLine(`# [UNSUPPORTED Pine line ${lineNo}] nested hline: ${raw}`);
          continue;
        }
        if (levelCount >= MAX_LEVEL) {
          unsupportedCount++;
          addWarning(
            lineNo,
            "MAX_LEVEL_EXCEEDED",
            "warning",
            "hline",
            `تم تجاوز الحد الأقصى للمستويات (${MAX_LEVEL}) في MersadScript.`,
            `Maximum level limit (${MAX_LEVEL}) reached in MersadScript.`,
            raw
          );
          emitLine(`# [UNSUPPORTED Pine line ${lineNo}] max level limit: ${raw}`);
          continue;
        }
        levelCount++;
        const valE = transformExpr(named.price ?? positional[0] ?? "0", lineNo, raw);
        const nameRaw = named.title ?? positional[1] ?? `"Level ${levelCount}"`;
        const nameStr = quoteMersadString(unquoteString(nameRaw));
        const colE = parseColorLiteralOrExpr(named.color ?? positional[2], (s) =>
          transformExpr(s, lineNo, raw)
        );
        const ls = named.linestyle ?? positional[3] ?? "";
        const dashed = ls.includes("solid") ? "" : " dashed";
        emitLine(`level ${valE} name ${nameStr} color ${colE}${dashed}`);
        continue;
      }

      if (callee === "plotshape") {
        const condE = transformExpr(named.series ?? positional[0] ?? "no", lineNo, raw);
        const loc = named.location ?? "";
        const isAbove = loc.includes("abovebar") || loc.includes("top");
        const posWord = isAbove ? "above" : "below";
        const defaultSym = isAbove ? "▼" : "▲";
        const symRaw = named.text ? unquoteString(named.text) : defaultSym;
        const colE = parseColorLiteralOrExpr(named.color, (s) =>
          transformExpr(s, lineNo, raw)
        );
        emitLine(`if ${condE} then`);
        emitLine(`  mark ${posWord} ${quoteMersadString(symRaw || defaultSym)} color ${colE}`);
        emitLine("end");
        continue;
      }

      if (callee === "barcolor") {
        const colE = parseColorLiteralOrExpr(named.color ?? positional[0], (s) =>
          transformExpr(s, lineNo, raw)
        );
        emitLine(`paint ${colE}`);
        continue;
      }

      if (callee === "alertcondition") {
        const condE = transformExpr(named.condition ?? positional[0] ?? "no", lineNo, raw);
        const msgRaw = named.message ?? named.title ?? positional[2] ?? positional[1] ?? "Alert triggered";
        emitLine(`if ${condE} then`);
        emitLine(`  alert ${quoteMersadString(unquoteString(msgRaw))}`);
        emitLine("end");
        continue;
      }

      if (callee === "alert") {
        const msgRaw = named.message ?? positional[0] ?? "Alert triggered";
        emitLine(`alert ${quoteMersadString(unquoteString(msgRaw))}`);
        continue;
      }

      if (callee === "strategy.entry") {
        kind = "strategy";
        const dirArg = named.direction ?? positional[1] ?? "strategy.long";
        const action = dirArg.includes("short") ? "sell" : "buy";
        const qtyArg = named.qty;
        emitLine(qtyArg ? `${action} ${transformExpr(qtyArg, lineNo, raw)}` : action);
        continue;
      }

      if (callee === "strategy.close" || callee === "strategy.close_all") {
        kind = "strategy";
        emitLine("close_pos");
        continue;
      }

      if (callee === "strategy.exit") {
        kind = "strategy";
        let emittedAny = false;
        if (named.stop) {
          emitLine(`stop ${transformExpr(named.stop, lineNo, raw)}`);
          emittedAny = true;
        }
        if (named.limit) {
          emitLine(`target ${transformExpr(named.limit, lineNo, raw)}`);
          emittedAny = true;
        }
        if (!emittedAny) {
          emitLine("exit");
        }
        continue;
      }
    }

    // 6. Reassignment `x := expr`
    const reassignM = /^([A-Za-z_]\w*)\s*:=\s*([\s\S]+)$/.exec(text);
    if (reassignM) {
      const target = resolveVarName(reassignM[1]);
      const rhsE = transformExpr(reassignM[2], lineNo, raw);
      if (isDeclared(target) || keepVars.has(target)) {
        emitLine(`${target} := ${rhsE}`);
      } else {
        emitLine(`let ${target} = ${rhsE}`);
        registerVar(target, indentStack.length > 0);
      }
      continue;
    }

    // 7. Compound assignment `x += expr` etc.
    const compM = /^([A-Za-z_]\w*)\s*(\+=|-=|\*=|\/=)\s*([\s\S]+)$/.exec(text);
    if (compM) {
      const target = resolveVarName(compM[1]);
      const op = compM[2][0];
      const rhsE = transformExpr(compM[3], lineNo, raw);
      emitLine(`${target} := ${target} ${op} (${rhsE})`);
      continue;
    }

    // 8. Declaration / assignment `[var] [type] x = expr`
    const assignM = /^(.+?)\s*=(?!=)\s*([\s\S]+)$/.exec(text);
    if (assignM) {
      const { hadVar, rest } = stripPineTypePrefix(assignM[1]);
      const rhsRaw = assignM[2].trim();
      if (/^[A-Za-z_]\w*$/.test(rest)) {
        if (tryEmitInput(rest, rhsRaw, lineNo, raw)) continue;
        const target = resolveVarName(rest);
        const rhsE = transformExpr(rhsRaw, lineNo, raw);
        if (hadVar && indentStack.length === 0) {
          if (isDeclared(target)) {
            emitLine(`${target} := ${rhsE}`);
          } else {
            emitLine(`keep ${target} = ${rhsE}`);
            keepVars.add(target);
            registerVar(target, false);
          }
        } else if (isDeclared(target)) {
          emitLine(`${target} := ${rhsE}`);
        } else {
          emitLine(`let ${target} = ${rhsE}`);
          registerVar(target, indentStack.length > 0);
        }
        continue;
      }
    }

    // 9. Unrecognized statement → emit inline `#` comment + structured warning
    unsupportedCount++;
    addWarning(
      lineNo,
      "UNSUPPORTED_STATEMENT",
      "warning",
      text.split(/\s|\(/)[0] || "statement",
      `تعذّر ترجمة السطر ${lineNo} تلقائياً؛ تم الاحتفاظ به كتعليق.`,
      `Line ${lineNo} could not be automatically translated and was preserved as a comment.`,
      raw
    );
    emitLine(`# [UNSUPPORTED Pine line ${lineNo}]: ${raw}`);
  }

  // Close any remaining open blocks
  closeBlocksToIndent(-1, false);

  const headerKeyword = kind === "strategy" ? "expert" : "indicator";
  const headerMode = overlay ? "overlay" : "pane";
  const headerLine = `${headerKeyword} ${quoteMersadString(title)} ${headerMode}`;

  const sections: string[] = [headerLine];
  if (optionLines.length > 0) sections.push(optionLines.join("\n"));
  if (inputLines.length > 0) sections.push(inputLines.join("\n"));
  if (bodyLines.length > 0) sections.push(bodyLines.join("\n"));
  if (!hasExplicitHeader && lines.length > 0) {
    addWarning(
      1,
      "AUTO_HEADER_ADDED",
      "info",
      headerKeyword,
      "لم يتم العثور على ترويسة indicator/strategy، فتمت إضافة ترويسة تلقائية.",
      "No indicator/strategy header found; an automatic header was added.",
      lines[0].raw
    );
  }

  const code = sections.join("\n\n").trim() + "\n";
  const translatedLines = Math.max(0, totalExecutable - unsupportedCount);
  const coveragePct =
    totalExecutable > 0 ? Math.round((translatedLines / totalExecutable) * 100) : 100;

  return {
    code,
    title,
    kind,
    overlay,
    warnings,
    unsupportedLines,
    coveragePct,
    stats: {
      totalLines: totalExecutable,
      translatedLines,
      unsupportedCount,
      detectedVersion,
    },
  };
}
