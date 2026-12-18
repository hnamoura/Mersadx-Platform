import { Lexer } from "./lexer";
import type { Token, TokenType } from "./lexer";

export type InputKind = "number" | "bool" | "color" | "options" | "symbol" | "time" | "point";

export interface InputDef {
  key: string;
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
  kind?: InputKind;
  options?: string[];
  group?: string;
  pointPrice?: number;
  line?: number;
  col?: number;
}

export interface InfoMeta {
  version?: string;
  author?: string;
  description?: string;
  license?: string;
  homepage?: string;
  id?: string;
  credit?: string;
  source?: string;
  [k: string]: string | undefined;
}

export interface IndicatorDef {
  title: string;
  kind?: "indicator" | "strategy" | "expert" | "tool";
  overlay: boolean;
  inputs: InputDef[];
  options: Record<string, number | boolean | string>;
  info: InfoMeta;
  statements: Statement[];
  hasHeader?: boolean;
  headerLine?: number;
  headerCol?: number;
  hasDuplicateHeader?: boolean;
  duplicateHeaderPos?: { line: number; col: number };
  optionEntries?: Array<{ name: string; line: number; col: number }>;
  infoEntries?: Array<{ name: string; value: string; line: number; col: number }>;
}

export interface PaintStmt {
  kind: "paint";
  colorExpr: Expr;
  line?: number;
  col?: number;
}

export interface TableStmt {
  kind: "table";
  label: string;
  expr: Expr;
  colorExpr?: Expr;
  line?: number;
  col?: number;
}

export interface DrawStmt {
  kind: "draw";
  expr: Expr;
  name: string;
  colorExpr?: Expr;
  width?: number;
  style?: "solid" | "dashed" | "histogram";
  drawStyle?: "line" | "columns" | "dots" | "area" | "steps";
  line?: number;
  col?: number;
}

export interface LevelStmt {
  kind: "level";
  expr: Expr;
  name?: string;
  colorExpr?: Expr;
  dashed: boolean;
  line?: number;
  col?: number;
}

export interface MarkStmt {
  kind: "mark";
  position: "above" | "below";
  symbol: string;
  colorExpr?: Expr;
  line?: number;
  col?: number;
}

export interface AlertStmt {
  kind: "alert";
  template: string;
  line?: number;
  col?: number;
}

export interface IfStmt {
  kind: "if";
  condition: Expr;
  body: Statement[];
  elseBody?: Statement[];
  line?: number;
  col?: number;
}

export interface WhileStmt {
  kind: "while";
  condition: Expr;
  body: Statement[];
  line?: number;
  col?: number;
}

export interface ForStmt {
  kind: "for";
  varName: string;
  startExpr: Expr;
  endExpr: Expr;
  stepExpr?: Expr;
  countOnly?: boolean;
  body: Statement[];
  line?: number;
  col?: number;
}

export interface BreakStmt {
  kind: "break";
  line?: number;
  col?: number;
}

export interface ContinueStmt {
  kind: "continue";
  line?: number;
  col?: number;
}

export interface LetStmt {
  kind: "let";
  name: string;
  names?: string[];
  value: Expr;
  isReassign?: boolean;
  line?: number;
  col?: number;
}

export interface KeepStmt {
  kind: "keep";
  name: string;
  value: Expr;
  line?: number;
  col?: number;
}

export interface FnStmt {
  kind: "fn";
  name: string;
  params: string[];
  body: Statement[];
  isSingleLine?: boolean;
  line?: number;
  col?: number;
}

export interface ReturnStmt {
  kind: "return";
  value?: Expr;
  line?: number;
  col?: number;
}

export interface TradeStmt {
  kind: "trade";
  action: "buy" | "sell" | "close" | "exit";
  sizeExpr?: Expr;
  line?: number;
  col?: number;
}

export interface ProtectStmt {
  kind: "protect";
  kindName: "stop" | "target";
  value: Expr;
  line?: number;
  col?: number;
}

export type Statement =
  | DrawStmt
  | LevelStmt
  | MarkStmt
  | AlertStmt
  | IfStmt
  | WhileStmt
  | ForStmt
  | BreakStmt
  | ContinueStmt
  | LetStmt
  | KeepStmt
  | FnStmt
  | ReturnStmt
  | TradeStmt
  | ProtectStmt
  | PaintStmt
  | TableStmt;

export interface ExprBinary {
  kind: "binary";
  op: string;
  left: Expr;
  right: Expr;
  line?: number;
  col?: number;
}

export interface ExprUnary {
  kind: "unary";
  op: "not" | "-";
  operand: Expr;
  line?: number;
  col?: number;
}

export interface ExprTernary {
  kind: "ternary";
  condition: Expr;
  thenExpr: Expr;
  elseExpr: Expr;
  line?: number;
  col?: number;
}

export interface ExprIndex {
  kind: "index";
  target: Expr;
  offset: Expr;
  line?: number;
  col?: number;
}

export interface ExprCall {
  kind: "call";
  callee: string;
  args: Expr[];
  callId: number;
  line?: number;
  col?: number;
}

export interface ExprIdent {
  kind: "ident";
  name: string;
  line?: number;
  col?: number;
}

export interface ExprLiteral {
  kind: "literal";
  value: string | number | boolean | null;
  line?: number;
  col?: number;
}

export type Expr = ExprBinary | ExprUnary | ExprTernary | ExprIndex | ExprCall | ExprIdent | ExprLiteral;

const COLOR_HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NAMED_COLOR_INPUTS = new Set([
  "blue", "white", "ink", "gray", "sky", "gold", "sand", "rose", "mint", "violet",
  "red", "green", "yellow", "orange", "purple", "cyan", "pink", "teal", "amber", "black",
  "أزرق", "سماوي", "أخضر", "أحمر", "ذهبي", "بنفسجي", "رمادي", "أبيض", "وردي", "برتقالي",
]);
const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2})?$/;
const GROUP_WORDS = new Set(["group", "قسم"]);
const OPTION_WORDS = new Set(["options", "اختيارات"]);
const TIME_WORDS = new Set(["time", "وقت"]);
const POINT_WORDS = new Set(["point", "نقطة"]);
const SYMBOL_WORDS = new Set(["symbol", "رمز"]);
const DRAW_STYLE_MAP: Record<string, "line" | "columns" | "dots" | "area" | "steps"> = {
  line: "line",
  "خط": "line",
  columns: "columns",
  histogram: "columns",
  "أعمدة": "columns",
  "اعمدة": "columns",
  dots: "dots",
  "نقاط": "dots",
  area: "area",
  "مساحة": "area",
  steps: "steps",
  "درجات": "steps",
};

export function parseScriptDate(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h = "0", mi = "0"] = m.slice(1);
  const t = Date.UTC(+y, +mo - 1, +d, +h, +mi);
  const back = new Date(t);
  if (
    back.getUTCFullYear() !== +y ||
    back.getUTCMonth() !== +mo - 1 ||
    back.getUTCDate() !== +d ||
    +h > 23 ||
    +mi > 59
  ) {
    return null;
  }
  return t;
}

export function choiceIndex(options: string[], text: string): number {
  const t = text.trim().toLowerCase();
  return options.findIndex(
    (o) =>
      o.toLowerCase() === t ||
      o.split(" · ").some((part) => part.trim().toLowerCase() === t)
  );
}

export class Parser {
  private tokens: Token[];
  private pos = 0;
  private callSeq = 0;
  private choices = new Map<string, string[]>();

  private parsedInputs: InputDef[] = [];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private previous(): Token {
    return this.tokens[this.pos - 1];
  }

  private advance(): Token {
    return this.tokens[this.pos++];
  }

  private check(type: TokenType): boolean {
    return this.peek().type === type;
  }

  private match(...types: TokenType[]): boolean {
    for (const type of types) {
      if (this.check(type)) {
        this.advance();
        return true;
      }
    }
    return false;
  }

  private skipNl(): void {
    while (this.check("NL")) {
      this.advance();
    }
  }

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) return this.advance();
    const tok = this.peek();
    throw new Error(`${message} at line ${tok.line}, col ${tok.col} (got ${tok.type})`);
  }

  private error(message: string): never {
    const tok = this.peek();
    throw new Error(`${message} at line ${tok.line}, col ${tok.col}`);
  }

  private consumeFieldName(message: string): string {
    const tok = this.peek();
    if (
      tok.type !== "EOF" &&
      tok.type !== "NL" &&
      tok.type !== "STRING" &&
      tok.type !== "NUMBER" &&
      typeof tok.value === "string" &&
      /^[\p{L}_][\p{L}\p{N}_]*$/u.test(tok.value)
    ) {
      return String(this.advance().value);
    }
    throw new Error(`${message} at line ${tok.line}, col ${tok.col} (got ${tok.type})`);
  }

  parse(): IndicatorDef {
    this.skipNl();
    let kind: "indicator" | "strategy" | "expert" | "tool" = "indicator";
    let title = "Custom Indicator";
    let overlay = false;
    let hasHeader = false;
    let headerLine = this.peek().line;
    let headerCol = this.peek().col;
    if (this.match("STRATEGY")) {
      hasHeader = true;
      headerLine = this.previous().line;
      headerCol = this.previous().col;
      kind = "strategy";
      if (this.check("STRING")) title = this.advance().value as string;
      overlay = true;
    } else if (this.match("EXPERT")) {
      hasHeader = true;
      headerLine = this.previous().line;
      headerCol = this.previous().col;
      kind = "expert";
      if (this.check("STRING")) title = this.advance().value as string;
      overlay = true;
    } else if (this.match("TOOL")) {
      hasHeader = true;
      headerLine = this.previous().line;
      headerCol = this.previous().col;
      kind = "tool";
      if (this.check("STRING")) title = this.advance().value as string;
      overlay = true;
    } else if (this.match("INDICATOR")) {
      hasHeader = true;
      headerLine = this.previous().line;
      headerCol = this.previous().col;
      kind = "indicator";
      if (this.check("STRING")) title = this.advance().value as string;
      overlay = false;
    } else {
      overlay = true;
    }

    if (this.match("OVERLAY")) {
      overlay = true;
    } else if (this.match("PANE")) {
      overlay = false;
    }

    this.parsedInputs = [];
    const options: Record<string, number | boolean | string> = {};
    const info: InfoMeta = {};
    const optionEntries: Array<{ name: string; line: number; col: number }> = [];
    const infoEntries: Array<{ name: string; value: string; line: number; col: number }> = [];
    const statements: Statement[] = [];
    let hasDuplicateHeader = false;
    let duplicateHeaderPos: { line: number; col: number } | undefined;

    this.skipNl();
    while (!this.check("EOF")) {
      if (this.match("STRATEGY", "EXPERT", "TOOL", "INDICATOR")) {
        hasDuplicateHeader = true;
        duplicateHeaderPos = { line: this.previous().line, col: this.previous().col };
        if (this.check("STRING")) this.advance();
        this.match("OVERLAY", "PANE");
      } else if (this.match("INPUT")) {
        const inpTok = this.previous();
        const inp = this.parseInput();
        inp.line = inpTok.line;
        inp.col = inpTok.col;
        this.parsedInputs.push(inp);
      } else if (this.match("OPTION")) {
        const optTok = this.previous();
        const name = this.consumeFieldName("Expected option name after 'option'");
        optionEntries.push({ name, line: optTok.line, col: optTok.col });
        this.match("EQ");
        if (this.check("NL") || this.check("EOF")) {
          options[name] = true;
        } else if (this.check("IDENT")) {
          options[name] = String(this.advance().value);
        } else {
          options[name] = this.readStaticLiteral();
        }
      } else if (this.match("INFO")) {
        const infoTok = this.previous();
        const field = this.consumeFieldName("Expected info field name");
        const val = String(this.consume("STRING", "Expected info string value").value);
        info[field] = val;
        infoEntries.push({ name: field, value: val, line: infoTok.line, col: infoTok.col });
      } else {
        statements.push(this.parseStatement());
      }
      this.skipNl();
    }

    return {
      title,
      kind,
      overlay,
      inputs: this.parsedInputs,
      options,
      info,
      statements,
      hasHeader,
      headerLine,
      headerCol,
      hasDuplicateHeader,
      duplicateHeaderPos,
      optionEntries,
      infoEntries,
    };
  }

  private parseStatement(insideBlock = false): Statement {
    this.skipNl();
    const stTok = this.peek();
    const withPos = <T extends Statement>(stmt: T): T => {
      stmt.line = stmt.line ?? stTok.line;
      stmt.col = stmt.col ?? stTok.col;
      return stmt;
    };
    if (this.match("DRAW")) return withPos(this.parseDraw());
    if (this.match("LEVEL")) return withPos(this.parseLevel());
    if (this.match("PAINT")) return withPos({ kind: "paint", colorExpr: this.parseExpression() });
    if (this.match("TABLE")) return withPos(this.parseTable());
    if (this.match("MARK")) return withPos(this.parseMark());
    if (this.match("ALERT")) return withPos(this.parseAlert());
    if (this.match("IF")) return withPos(this.parseIf());
    if (this.match("WHILE")) return withPos(this.parseWhile());
    if (this.match("FOR")) return withPos(this.parseFor());
    if (this.match("REPEAT")) return withPos(this.parseRepeat());
    if (this.match("FN")) return withPos(this.parseFn());
    if (this.match("RETURN")) {
      if (this.check("NL") || this.check("EOF") || this.check("END") || this.check("ELSE") || this.check("ELIF")) {
        return withPos({ kind: "return" });
      }
      return withPos({ kind: "return", value: this.parseExpression() });
    }
    if (this.match("BUY", "SELL")) {
      const action = this.previous().type === "BUY" ? "buy" : "sell";
      let sizeExpr: Expr | undefined;
      if (!this.check("NL") && !this.check("EOF") && !this.check("END") && !this.check("ELSE") && !this.check("ELIF")) {
        sizeExpr = this.parseExpression();
      }
      return withPos({ kind: "trade", action, sizeExpr });
    }
    if (this.match("EXIT")) return withPos({ kind: "trade", action: "exit" });
    if (this.match("CLOSE_POS")) return withPos({ kind: "trade", action: "close" });
    if (this.match("STOP")) return withPos({ kind: "protect", kindName: "stop", value: this.parseExpression() });
    if (this.match("TARGET")) return withPos({ kind: "protect", kindName: "target", value: this.parseExpression() });
    if (this.match("BREAK")) return withPos({ kind: "break" });
    if (this.match("CONTINUE")) return withPos({ kind: "continue" });
    if (this.match("KEEP")) return withPos(this.parseKeep());
    if (this.match("LET")) return withPos(this.parseLet());

    if (this.check("IDENT")) {
      const nxt = this.tokens[this.pos + 1];
      if (nxt && (nxt.type === "EQ" || nxt.type === "COLONEQ")) {
        const name = this.advance().value as string;
        this.advance();
        return withPos({ kind: "let", name, names: [name], value: this.parseExpression(), isReassign: true });
      }
      if (nxt && (nxt.type === "PLUSEQ" || nxt.type === "MINUSEQ" || nxt.type === "STAREQ" || nxt.type === "SLASHEQ")) {
        const name = this.advance().value as string;
        const opTok = this.advance().type;
        const rhs = this.parseExpression();
        const op = opTok === "PLUSEQ" ? "+" : opTok === "MINUSEQ" ? "-" : opTok === "STAREQ" ? "*" : "/";
        return withPos({
          kind: "let",
          name,
          names: [name],
          value: { kind: "binary", op, left: { kind: "ident", name, line: stTok.line, col: stTok.col }, right: rhs, line: stTok.line, col: stTok.col },
          isReassign: true,
        });
      }
      if (nxt && nxt.type === "LPAREN") {
        const call = this.parseExpression();
        if (call.kind === "call" && call.callee === "plot") {
          const titleArg = call.args[1];
          const colorArg = call.args[2];
          return withPos({
            kind: "draw",
            expr: call.args[0] ?? { kind: "literal", value: 0 },
            name: titleArg?.kind === "literal" ? String(titleArg.value) : "Plot",
            colorExpr: colorArg,
            drawStyle: "line",
          });
        }
        return withPos({ kind: "let", name: "__expr_tmp", names: ["__expr_tmp"], value: call });
      }
    }

    this.error(insideBlock ? `Unexpected token ${this.peek().type} inside block` : `Unexpected token ${this.peek().type}`);
  }

  private parseFn(): FnStmt {
    const nameTok = this.consume("IDENT", "Expected function name after 'fn'");
    const name = nameTok.value as string;
    this.consume("LPAREN", "Expected '(' after function name");
    const params: string[] = [];
    if (!this.check("RPAREN")) {
      do {
        params.push(this.consume("IDENT", "Expected parameter name").value as string);
      } while (this.match("COMMA"));
    }
    this.consume("RPAREN", "Expected ')' after function parameters");
    if (this.match("EQ")) {
      const retExpr = this.parseExpression();
      return { kind: "fn", name, params, body: [{ kind: "return", value: retExpr, line: retExpr.line, col: retExpr.col }], isSingleLine: true, line: nameTok.line, col: nameTok.col };
    }
    this.skipNl();
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
      this.skipNl();
    }
    this.consume("END", "Expected 'end' to close fn block");
    return { kind: "fn", name, params, body, isSingleLine: false, line: nameTok.line, col: nameTok.col };
  }

  private readSignedNumber(): number {
    const neg = this.match("MINUS");
    const num = this.consume("NUMBER", "Expected number").value as number;
    return neg ? -num : num;
  }

  private readStaticLiteral(): number | boolean | string {
    if (this.match("TRUE")) return true;
    if (this.match("FALSE")) return false;
    if (this.match("MINUS")) return -(this.consume("NUMBER", "Expected numeric value").value as number);
    if (this.match("NUMBER")) return this.previous().value as number;
    if (this.match("STRING")) return this.previous().value as string;
    this.error("Expected literal value");
  }

  private sanitizeInputKey(raw: string, fallbackPrefix: string): string {
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_\u0600-\u06ff]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return cleaned || `${fallbackPrefix}_${this.parsedInputs.length + 1}`;
  }

  private parseInput(explicitKey?: string): InputDef {
    let key = explicitKey ?? "";
    let defaultValue: number | string | boolean = 0;
    let kind: InputKind = "number";
    let label = "";
    let min: number | undefined;
    let max: number | undefined;
    let options: string[] | undefined;
    let group: string | undefined;
    let pointPrice: number | undefined;
    let textChoiceDefault: string | undefined;

    // 1) Color or typed input syntax: `input color "Color" = sky` / `input bool show = true` / `let col = input color "Color" = sky`
    let isLeadingColor = this.match("COLOR");
    let colorAfterKey = false;
    const TYPED_PREFIXES = new Set(["bool", "boolean", "int", "integer", "float", "number", "num", "string", "str", "text", "symbol", "time", "point"]);
    if (!isLeadingColor && !explicitKey && this.check("IDENT")) {
      const firstWord = String(this.peek().value).toLowerCase();
      const nxt = this.tokens[this.pos + 1];
      const nxt2 = this.tokens[this.pos + 2];
      if (TYPED_PREFIXES.has(firstWord) && nxt && nxt.type === "IDENT" && (nxt2?.type === "EQ" || nxt2?.type === "STRING" || nxt2?.type === "NL")) {
        this.advance(); // consume optional type hint word (`bool`, `int`, `float`, `symbol`, etc.)
      }
    }
    if (!isLeadingColor && !explicitKey && this.check("IDENT")) {
      const nxt = this.tokens[this.pos + 1];
      const nxt2 = this.tokens[this.pos + 2];
      if (
        nxt &&
        (nxt.type === "EQ" ||
          nxt.type === "LPAREN" ||
          nxt.type === "COLOR" ||
          (nxt.type === "STRING" && nxt2?.type === "LPAREN"))
      ) {
        key = String(this.advance().value);
        colorAfterKey = this.match("COLOR");
        if (colorAfterKey) this.match("EQ");
      }
    }

    if (isLeadingColor && !explicitKey && this.check("IDENT") && (this.tokens[this.pos + 1]?.type === "EQ" || this.tokens[this.pos + 1]?.type === "STRING")) {
      key = String(this.advance().value);
    }

    if (isLeadingColor || colorAfterKey) {
      kind = "color";
      defaultValue = "#3b82f6";
      if (this.check("STRING")) {
        const sVal = String(this.advance().value);
        if (COLOR_HEX_RE.test(sVal)) defaultValue = sVal.toLowerCase();
        else label = sVal;
      }
      if (this.match("EQ")) {
        if (this.check("STRING") || this.check("IDENT")) {
          defaultValue = String(this.advance().value);
        } else {
          defaultValue = this.readStaticLiteral();
        }
      } else if (this.check("IDENT") && NAMED_COLOR_INPUTS.has(String(this.peek().value).toLowerCase())) {
        defaultValue = String(this.advance().value);
      }
      if (!label && this.check("STRING")) {
        label = String(this.advance().value);
      }
      while (this.check("IDENT") && GROUP_WORDS.has(String(this.peek().value))) {
        this.advance();
        group = String(this.consume("STRING", "Expected section name in quotes").value);
      }
      key = key || this.sanitizeInputKey(label, "color");
      return {
        key,
        label: label || key,
        default: defaultValue,
        kind,
        ...(group ? { group } : {}),
      };
    }

    // 2) Tuple-choice input syntax: `let m = input ("EMA","SMA") = "EMA"` / `input m ("EMA","SMA") = "EMA"` / `input ("EMA","SMA") = "EMA"`
    if (this.check("STRING") && this.tokens[this.pos + 1]?.type === "LPAREN") {
      label = String(this.advance().value);
    }
    if (this.match("LPAREN")) {
      kind = "options";
      const opts: string[] = [];
      if (!this.check("RPAREN")) {
        do {
          if (this.check("STRING") || this.check("IDENT") || this.check("NUMBER")) {
            opts.push(String(this.advance().value));
          } else {
            this.error("Expected option choice inside input (...)");
          }
        } while (this.match("COMMA"));
      }
      this.consume("RPAREN", "Expected ')' after input options");
      options = opts;
      min = 0;
      max = Math.max(0, options.length - 1);
      defaultValue = 0;
      if (this.match("EQ")) {
        if (this.check("STRING") || this.check("IDENT")) {
          textChoiceDefault = String(this.advance().value);
        } else if (this.check("NUMBER")) {
          defaultValue = this.advance().value as number;
        } else {
          defaultValue = this.readStaticLiteral();
        }
      }
      if (this.check("STRING")) {
        label = String(this.advance().value);
      }
      while (this.check("IDENT") && GROUP_WORDS.has(String(this.peek().value))) {
        this.advance();
        group = String(this.consume("STRING", "Expected section name in quotes").value);
      }
      key = key || this.sanitizeInputKey(label, "choice");
      this.choices.set(key, options);
      if (textChoiceDefault !== undefined) {
        const idx = choiceIndex(options, textChoiceDefault);
        if (idx < 0) this.error(`Choice "${textChoiceDefault}" not found in options for ${key}`);
        defaultValue = idx;
      }
      return {
        key,
        label: label || key,
        default: defaultValue,
        min,
        max,
        kind,
        options,
        ...(group ? { group } : {}),
      };
    }

    // 3) Standard `input name = default ...` (or inline `let name = input default ...`)
    if (!key) {
      const keyTok = this.consume("IDENT", "Expected input variable name");
      key = keyTok.value as string;
      this.consume("EQ", "Expected '=' after input name");
    } else if (!explicitKey) {
      this.consume("EQ", "Expected '=' after input name");
    }

    if (this.check("IDENT") && SYMBOL_WORDS.has(String(this.peek().value))) {
      this.advance();
      kind = "symbol";
      defaultValue = String(this.consume("STRING", "Expected symbol string after 'symbol'").value).trim().toUpperCase();
    } else if (
      this.check("IDENT") &&
      (TIME_WORDS.has(String(this.peek().value)) || POINT_WORDS.has(String(this.peek().value)))
    ) {
      const isPoint = POINT_WORDS.has(String(this.peek().value));
      this.advance();
      kind = isPoint ? "point" : "time";
      defaultValue = 0;
      if (this.check("STRING") && DATE_STR_RE.test(String(this.peek().value).trim())) {
        const parsed = parseScriptDate(String(this.advance().value));
        if (parsed === null) this.error("Invalid date format (expected YYYY-MM-DD[ HH:MM])");
        defaultValue = parsed;
      }
      if (isPoint) {
        if (this.check("NUMBER") || this.check("MINUS")) {
          pointPrice = this.readSignedNumber();
        } else {
          pointPrice = 0;
        }
      }
    } else if (this.check("STRING")) {
      const sv = String(this.advance().value);
      if (COLOR_HEX_RE.test(sv)) {
        kind = "color";
        defaultValue = sv.toLowerCase();
      } else {
        textChoiceDefault = sv;
        defaultValue = sv;
      }
    } else if (this.match("MINUS")) {
      defaultValue = -(this.consume("NUMBER", "Expected numeric value after '-'").value as number);
    } else {
      const defTok = this.advance();
      if (defTok.type === "NUMBER") defaultValue = defTok.value as number;
      else if (defTok.type === "TRUE") {
        kind = "bool";
        defaultValue = true;
      } else if (defTok.type === "FALSE") {
        kind = "bool";
        defaultValue = false;
      } else {
        const sDef = String(defTok.value);
        if (NAMED_COLOR_INPUTS.has(sDef.toLowerCase())) {
          kind = "color";
        }
        defaultValue = defTok.value;
      }
    }

    label = key;
    if (this.check("STRING")) {
      label = String(this.advance().value);
    }

    if ((kind as InputKind) === "number" || (kind as InputKind) === "options") {
      if (this.match("LPAREN")) {
        if (this.check("NUMBER") || this.check("MINUS")) min = this.readSignedNumber();
        this.consume("RANGE", "Expected '..' between min and max");
        if (this.check("NUMBER") || this.check("MINUS")) max = this.readSignedNumber();
        this.consume("RPAREN", "Expected ')' after input range");
      } else if (this.check("NUMBER") || this.check("MINUS")) {
        min = this.readSignedNumber();
        this.consume("RANGE", "Expected '..' between min and max");
        max = this.readSignedNumber();
      }
    }

    while (this.check("IDENT") || this.check("OPTION")) {
      const w = String(this.peek().value);
      if (GROUP_WORDS.has(w)) {
        this.advance();
        group = String(this.consume("STRING", "Expected section name in quotes").value);
      } else if (OPTION_WORDS.has(w) || this.check("OPTION")) {
        this.advance();
        kind = "options";
        const rawOpts = String(this.consume("STRING", "Expected choices in quotes split by '|'").value);
        options = rawOpts.split("|").map((x) => x.trim()).filter(Boolean);
        min = min ?? 0;
        max = max ?? Math.max(0, options.length - 1);
      } else {
        break;
      }
    }

    if (options) {
      this.choices.set(key, options);
      if (textChoiceDefault !== undefined) {
        const idx = choiceIndex(options, textChoiceDefault);
        if (idx < 0) this.error(`Choice "${textChoiceDefault}" not found in options for ${key}`);
        defaultValue = idx;
      }
    }

    return {
      key,
      label,
      default: defaultValue,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      kind,
      ...(options ? { options } : {}),
      ...(group ? { group } : {}),
      ...(pointPrice !== undefined ? { pointPrice } : {}),
    };
  }

  private parseDraw(): DrawStmt {
    const expr = this.parseExpression();
    let name = "Plot";
    let colorExpr: Expr | undefined;
    let width: number | undefined;
    let style: "solid" | "dashed" | "histogram" | undefined;
    let drawStyle: "line" | "columns" | "dots" | "area" | "steps" = "line";

    while (
      this.check("NAME") ||
      this.check("COLOR") ||
      this.check("WIDTH") ||
      this.check("STYLE") ||
      this.check("AS") ||
      (this.check("STRING") && name === "Plot")
    ) {
      if (this.match("NAME")) {
        name = String(this.consume("STRING", "Expected draw name string").value);
      } else if (this.check("STRING") && name === "Plot") {
        name = String(this.advance().value);
      } else if (this.match("COLOR")) {
        colorExpr = this.parseExpression();
      } else if (this.match("WIDTH")) {
        width = this.consume("NUMBER", "Expected width number").value as number;
      } else if (this.match("STYLE")) {
        const s = this.advance();
        const sLow = String(s.value).toLowerCase();
        if (s.type === "SOLID" || sLow === "solid") style = "solid";
        else if (s.type === "DASHED" || sLow === "dashed" || sLow === "dotted") style = "dashed";
        else if (s.type === "HISTOGRAM" || sLow === "histogram") {
          style = "histogram";
          drawStyle = "columns";
        } else {
          this.error("Expected solid/dashed/histogram style");
        }
      } else if (this.match("AS")) {
        const stTok = this.advance();
        const mapped = DRAW_STYLE_MAP[String(stTok.value)];
        if (!mapped) this.error(`Unknown draw style "${stTok.value}"`);
        drawStyle = mapped;
        if (mapped === "columns") style = "histogram";
      }
    }

    return { kind: "draw", expr, name, colorExpr, width, style, drawStyle };
  }

  private parseLevel(): LevelStmt {
    const expr = this.parseExpression();
    let name: string | undefined;
    let colorExpr: Expr | undefined;
    let dashed = false;
    while (this.check("NAME") || this.check("COLOR") || this.check("DASHED") || this.check("SOLID") || this.check("STYLE")) {
      if (this.match("NAME")) name = String(this.consume("STRING", "Expected level name string").value);
      else if (this.match("COLOR")) colorExpr = this.parseExpression();
      else if (this.match("DASHED")) dashed = true;
      else if (this.match("SOLID")) dashed = false;
      else if (this.match("STYLE")) {
        const stTok = this.advance();
        const low = String(stTok.value).toLowerCase();
        if (stTok.type === "DASHED" || low === "dashed" || low === "dotted") dashed = true;
        else if (stTok.type === "SOLID" || low === "solid") dashed = false;
      }
    }
    return { kind: "level", expr, name, colorExpr, dashed };
  }

  private parseTable(): TableStmt {
    const lblTok = this.consume("STRING", "Expected label string after 'table'");
    const expr = this.parseExpression();
    let colorExpr: Expr | undefined;
    if (this.match("COLOR")) {
      colorExpr = this.parseExpression();
    }
    return { kind: "table", label: String(lblTok.value), expr, colorExpr };
  }

  private parseMark(): MarkStmt {
    const pos = this.match("ABOVE")
      ? "above"
      : this.match("BELOW")
        ? "below"
        : this.error("Expected above/below");
    const symTok = this.consume("STRING", "Expected mark symbol string");
    const symbol = symTok.value as string;
    let colorExpr: Expr | undefined;
    if (this.match("COLOR")) {
      colorExpr = this.parseExpression();
    }
    return { kind: "mark", position: pos, symbol, colorExpr };
  }

  private parseAlert(): AlertStmt {
    const hasParen = this.match("LPAREN");
    const tmplTok = this.consume("STRING", "Expected alert template string");
    if (hasParen) {
      this.consume("RPAREN", "Expected ')' after alert template string");
    }
    return { kind: "alert", template: tmplTok.value as string };
  }

  private parseIf(): IfStmt {
    const condition = this.parseExpression();
    if (!this.match("THEN") && !this.check("NL")) {
      this.error("Expected 'then' after if condition");
    }

    // Inline single-line form (`if cond then stmt` OR `if cond then stmt end`)
    if (!this.check("NL")) {
      const inlineBody: Statement[] = [];
      while (
        !this.check("NL") &&
        !this.check("EOF") &&
        !this.check("END") &&
        !this.check("ELSE") &&
        !this.check("ELIF")
      ) {
        inlineBody.push(this.parseStatement(true));
      }
      if (this.match("NL")) {
        this.skipNl();
        if (!this.check("ELIF") && !this.check("ELSE")) {
          return { kind: "if", condition, body: inlineBody };
        }
      } else if (this.check("EOF")) {
        return { kind: "if", condition, body: inlineBody };
      }
      let elseBody: Statement[] | undefined;
      if (this.match("ELIF")) {
        elseBody = [this.parseIf()];
        return { kind: "if", condition, body: inlineBody, elseBody };
      }
      if (this.match("ELSE")) {
        if (this.match("IF")) {
          elseBody = [this.parseIf()];
          return { kind: "if", condition, body: inlineBody, elseBody };
        }
        elseBody = [];
        this.skipNl();
        while (!this.check("EOF") && !this.check("END")) {
          elseBody.push(this.parseStatement(true));
          this.skipNl();
        }
      }
      this.consume("END", "Expected 'end' to close if block");
      return { kind: "if", condition, body: inlineBody, elseBody };
    }

    this.skipNl();
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END") && !this.check("ELSE") && !this.check("ELIF")) {
      body.push(this.parseStatement(true));
      this.skipNl();
    }
    let elseBody: Statement[] | undefined;
    if (this.match("ELIF")) {
      elseBody = [this.parseIf()];
      return { kind: "if", condition, body, elseBody };
    }
    if (this.match("ELSE")) {
      if (this.match("IF")) {
        elseBody = [this.parseIf()];
        return { kind: "if", condition, body, elseBody };
      }
      elseBody = [];
      this.skipNl();
      while (!this.check("EOF") && !this.check("END")) {
        elseBody.push(this.parseStatement(true));
        this.skipNl();
      }
    }
    this.consume("END", "Expected 'end' to close if block");
    return { kind: "if", condition, body, elseBody };
  }

  private parseFor(): ForStmt {
    const varName = this.consume("IDENT", "Expected loop variable after 'for'").value as string;
    this.consume("EQ", "Expected '=' after for variable");
    const startExpr = this.parseExpression();
    this.consume("TO", "Expected 'to' in for loop");
    const endExpr = this.parseExpression();
    let stepExpr: Expr | undefined;
    if (
      this.check("IDENT") &&
      ["step", "خطوة", "بخطوة"].includes(String(this.peek().value).toLowerCase())
    ) {
      this.advance();
      stepExpr = this.parseExpression();
    }
    this.match("DO", "THEN");
    this.skipNl();
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
      this.skipNl();
    }
    this.consume("END", "Expected 'end' to close for block");
    return { kind: "for", varName, startExpr, endExpr, ...(stepExpr ? { stepExpr } : {}), body };
  }

  private parseRepeat(): ForStmt {
    if (this.check("IDENT") && this.tokens[this.pos + 1]?.type === "FROM") {
      const varName = this.consume("IDENT", "Expected counter variable after 'repeat'").value as string;
      this.consume("FROM", "Expected 'from' after repeat counter");
      const startExpr = this.parseExpression();
      this.consume("TO", "Expected 'to' in repeat range");
      const endExpr = this.parseExpression();
      this.match("DO", "THEN");
      this.skipNl();
      const body: Statement[] = [];
      while (!this.check("EOF") && !this.check("END")) {
        body.push(this.parseStatement(true));
        this.skipNl();
      }
      this.consume("END", "Expected 'end' to close repeat block");
      return { kind: "for", varName, startExpr, endExpr, body };
    }
    const countExpr = this.parseExpression();
    this.match("DO", "THEN");
    this.skipNl();
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
      this.skipNl();
    }
    this.consume("END", "Expected 'end' to close repeat block");
    return {
      kind: "for",
      varName: "__repeat_idx",
      startExpr: { kind: "literal", value: 0 },
      endExpr: countExpr,
      countOnly: true,
      body,
    };
  }

  private parseWhile(): WhileStmt {
    const condition = this.parseExpression();
    this.match("DO", "THEN");
    this.skipNl();
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
      this.skipNl();
    }
    this.consume("END", "Expected 'end' to close while block");
    return { kind: "while", condition, body };
  }

  private parseLet(): LetStmt {
    const names: string[] = [];
    if (this.match("LPAREN")) {
      names.push(this.consume("IDENT", "Expected variable name inside tuple").value as string);
      while (this.match("COMMA")) {
        names.push(this.consume("IDENT", "Expected variable name inside tuple").value as string);
      }
      this.consume("RPAREN", "Expected ')' after tuple variables");
    } else if (this.match("LBRACKET")) {
      names.push(this.consume("IDENT", "Expected variable name inside tuple").value as string);
      while (this.match("COMMA")) {
        names.push(this.consume("IDENT", "Expected variable name inside tuple").value as string);
      }
      this.consume("RBRACKET", "Expected ']' after tuple variables");
    } else {
      names.push(this.consume("IDENT", "Expected variable name after 'let'").value as string);
    }
    this.consume("EQ", "Expected '=' after variable name(s)");
    if (names.length === 1 && this.match("INPUT")) {
      const inp = this.parseInput(names[0]);
      this.parsedInputs.push(inp);
      return {
        kind: "let",
        name: "__expr_tmp",
        names: ["__expr_tmp"],
        value: { kind: "literal", value: null },
      };
    }
    const value = this.parseExpression();
    return { kind: "let", name: names[0], names, value };
  }

  private parseKeep(): KeepStmt {
    const name = this.consume("IDENT", "Expected variable name after 'keep'").value as string;
    this.consume("EQ", "Expected '=' after keep variable name");
    return { kind: "keep", name, value: this.parseExpression() };
  }

  private parseExpression(): Expr {
    return this.parseAssignment();
  }

  private parseAssignment(): Expr {
    const expr = this.parseTernary();
    if (this.match("EQ", "COLONEQ")) {
      const value = this.parseExpression();
      if (expr.kind === "ident") {
        return { kind: "binary", op: "=", left: expr, right: value };
      }
      this.error("Invalid assignment target");
    }
    return expr;
  }

  private parseTernary(): Expr {
    const expr = this.parseLogicalOr();
    if (this.match("QMARK")) {
      const thenExpr = this.parseExpression();
      this.consume("COLON", "Expected ':' in ternary expression");
      const elseExpr = this.parseExpression();
      return { kind: "ternary", condition: expr, thenExpr, elseExpr };
    }
    return expr;
  }

  private parseLogicalOr(): Expr {
    let left = this.parseLogicalAnd();
    while (this.match("OR")) {
      const right = this.parseLogicalAnd();
      left = { kind: "binary", op: "or", left, right };
    }
    return left;
  }

  private parseLogicalAnd(): Expr {
    let left = this.parseComparison();
    while (this.match("AND")) {
      const right = this.parseComparison();
      left = { kind: "binary", op: "and", left, right };
    }
    return left;
  }

  private resolveChoiceExpr(e: Expr, other: Expr): Expr {
    if (e.kind !== "literal" || typeof e.value !== "string" || other.kind !== "ident") return e;
    const opts = this.choices.get(other.name);
    if (!opts) return e;
    const idx = choiceIndex(opts, e.value);
    if (idx < 0) return e;
    return { kind: "literal", value: idx };
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive();
    while (this.match("GT", "LT", "GTE", "LTE", "EQEQ", "NOTEQ")) {
      const op = this.previous().value as string;
      let right = this.parseAdditive();
      if (op === "==" || op === "!=") {
        const l2 = this.resolveChoiceExpr(left, right);
        const r2 = this.resolveChoiceExpr(right, left);
        left = l2;
        right = r2;
      }
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (this.match("PLUS", "MINUS")) {
      const op = this.previous().value as string;
      const right = this.parseMultiplicative();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (this.match("STAR", "SLASH", "MOD")) {
      const op = this.previous().value as string;
      const right = this.parseUnary();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.match("MINUS")) {
      const right = this.parseUnary();
      return { kind: "unary", op: "-", operand: right };
    }
    if (this.match("PLUS")) {
      return this.parseUnary();
    }
    if (this.match("NOT")) {
      const right = this.parseUnary();
      return { kind: "unary", op: "not", operand: right };
    }
    return this.parsePower();
  }

  private parsePower(): Expr {
    const left = this.parsePostfix();
    if (this.match("CARET")) {
      const right = this.parseUnary();
      return { kind: "binary", op: "^", left, right };
    }
    return left;
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (this.match("LBRACKET")) {
      const offset = this.parseExpression();
      this.consume("RBRACKET", "Expected ']' after offset");
      expr = { kind: "index", target: expr, offset };
    }
    return expr;
  }

  private parsePrimary(): Expr {
    if (this.match("TRUE")) {
      const t = this.previous();
      return { kind: "literal", value: true, line: t.line, col: t.col };
    }
    if (this.match("FALSE")) {
      const t = this.previous();
      return { kind: "literal", value: false, line: t.line, col: t.col };
    }
    if (this.match("NONE")) {
      const t = this.previous();
      return { kind: "literal", value: null, line: t.line, col: t.col };
    }
    if (this.match("NUMBER")) {
      const t = this.previous();
      return { kind: "literal", value: t.value, line: t.line, col: t.col };
    }
    if (this.match("STRING")) {
      const t = this.previous();
      return { kind: "literal", value: t.value, line: t.line, col: t.col };
    }
    if (this.match("LPAREN")) {
      const expr = this.parseExpression();
      this.consume("RPAREN", "Expected ')' after expression");
      return expr;
    }
    if (this.match("LBRACKET")) {
      const tok = this.previous();
      const items: Expr[] = [];
      if (!this.check("RBRACKET")) {
        do {
          items.push(this.parseExpression());
        } while (this.match("COMMA"));
      }
      this.consume("RBRACKET", "Expected ']' after list elements");
      return { kind: "call", callee: "list", args: items, callId: this.callSeq++, line: tok.line, col: tok.col };
    }
    if (this.match("IDENT")) {
      const tok = this.previous();
      const name = tok.value as string;
      if (this.match("LPAREN")) {
        const args: Expr[] = [];
        if (!this.check("RPAREN")) {
          do {
            args.push(this.parseExpression());
          } while (this.match("COMMA"));
        }
        this.consume("RPAREN", "Expected ')' after arguments");
        return { kind: "call", callee: name, args, callId: this.callSeq++, line: tok.line, col: tok.col };
      }
      return { kind: "ident", name, line: tok.line, col: tok.col };
    }
    this.error("Expected expression");
  }
}

export function parse(input: string): IndicatorDef {
  return new Parser(Lexer.tokenize(input)).parse();
}
