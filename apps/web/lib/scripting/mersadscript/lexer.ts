export type TokenType =
  | "INDICATOR" | "STRATEGY" | "TOOL" | "OVERLAY" | "PANE"
  | "INPUT" | "LET" | "DRAW" | "PAINT" | "TABLE" | "NAME" | "COLOR" | "WIDTH" | "STYLE"
  | "SOLID" | "DASHED" | "HISTOGRAM"
  | "MARK" | "ABOVE" | "BELOW" | "ALERT"
  | "IF" | "THEN" | "ELSE" | "ELIF" | "WHILE" | "DO" | "FOR" | "TO" | "BREAK" | "CONTINUE" | "END"
  | "FN" | "RETURN" | "BUY" | "SELL" | "CLOSE_POS"
  | "AND" | "OR" | "NOT" | "TRUE" | "FALSE"
  | "CROSSUP" | "CROSSDOWN"
  | "IDENT" | "NUMBER" | "STRING"
  | "EQ" | "COLONEQ" | "PLUS" | "MINUS" | "STAR" | "SLASH"
  | "GT" | "LT" | "GTE" | "LTE" | "EQEQ" | "NOTEQ"
  | "LPAREN" | "RPAREN" | "LBRACKET" | "RBRACKET" | "COMMA" | "RANGE" | "QMARK" | "COLON"
  | "EOF";

export interface Token {
  type: TokenType;
  value: string | number;
  line: number;
  col: number;
}

const KEYWORDS: Record<string, TokenType> = {
  indicator: "INDICATOR",
  strategy: "STRATEGY",
  tool: "TOOL",
  overlay: "OVERLAY",
  pane: "PANE",
  input: "INPUT",
  let: "LET",
  draw: "DRAW",
  paint: "PAINT",
  table: "TABLE",
  name: "NAME",
  color: "COLOR",
  width: "WIDTH",
  style: "STYLE",
  solid: "SOLID",
  dashed: "DASHED",
  histogram: "HISTOGRAM",
  mark: "MARK",
  above: "ABOVE",
  below: "BELOW",
  alert: "ALERT",
  if: "IF",
  then: "THEN",
  else: "ELSE",
  elif: "ELIF",
  while: "WHILE",
  do: "DO",
  for: "FOR",
  to: "TO",
  break: "BREAK",
  continue: "CONTINUE",
  end: "END",
  fn: "FN",
  return: "RETURN",
  buy: "BUY",
  sell: "SELL",
  close_pos: "CLOSE_POS",
  and: "AND",
  or: "OR",
  not: "NOT",
  true: "TRUE",
  false: "FALSE",
  // Arabic bilingual Via keywords
  "مؤشر": "INDICATOR",
  "استراتيجية": "STRATEGY",
  "اداة": "TOOL",
  "تراكب": "OVERLAY",
  "نافذة": "PANE",
  "متغير": "LET",
  "مدخل": "INPUT",
  "ارسم": "DRAW",
  "لون_شمعة": "PAINT",
  "جدول": "TABLE",
  "اسم": "NAME",
  "لون": "COLOR",
  "سمك": "WIDTH",
  "نمط": "STYLE",
  "متصل": "SOLID",
  "متقطع": "DASHED",
  "أعمدة": "HISTOGRAM",
  "وسم": "MARK",
  "فوق": "ABOVE",
  "تحت": "BELOW",
  "تنبيه": "ALERT",
  "اذا": "IF",
  "ثم": "THEN",
  "والا": "ELSE",
  "طالما": "WHILE",
  "نفذ": "DO",
  "لكل": "FOR",
  "الى": "TO",
  "توقف": "BREAK",
  "تابع": "CONTINUE",
  "دالة": "FN",
  "ارجع": "RETURN",
  "نهاية": "END",
  "شراء": "BUY",
  "بيع": "SELL",
  "اغلاق": "CLOSE_POS",
  "و": "AND",
  "او": "OR",
  "ليس": "NOT",
  "صحيح": "TRUE",
  "خطا": "FALSE",
};

const BUILTIN_SERIES: Record<string, TokenType> = {
  open: "IDENT",
  high: "IDENT",
  low: "IDENT",
  close: "IDENT",
  volume: "IDENT",
  hl2: "IDENT",
  hlc3: "IDENT",
  ohlc4: "IDENT",
  sma: "IDENT",
  ema: "IDENT",
  wma: "IDENT",
  hma: "IDENT",
  change: "IDENT",
  roc: "IDENT",
  rsi: "IDENT",
  atr: "IDENT",
  stdev: "IDENT",
  highest: "IDENT",
  lowest: "IDENT",
};

const OPERATORS: Record<string, TokenType> = {
  "==": "EQEQ",
  "!=": "NOTEQ",
  ":=": "COLONEQ",
  ">=": "GTE",
  "<=": "LTE",
  ">": "GT",
  "<": "LT",
  "=": "EQ",
  "+": "PLUS",
  "-": "MINUS",
  "*": "STAR",
  "/": "SLASH",
  "!": "NOT",
  "?": "QMARK",
  ":": "COLON",
};

export class Lexer {
  private input: string;
  private pos = 0;
  private line = 1;
  private col = 1;

  constructor(input: string) {
    this.input = input;
  }

  private peek(): string {
    return this.input[this.pos];
  }

  private next(): string {
    const ch = this.input[this.pos];
    this.pos++;
    if (ch === "\n") {
      this.line++;
      this.col = 1;
    } else {
      this.col++;
    }
    return ch;
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length) {
      const ch = this.peek();
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        this.next();
      } else if (ch === "/" && this.input[this.pos + 1] === "/") {
        while (this.pos < this.input.length && this.peek() !== "\n") {
          this.next();
        }
      } else if (ch === "/" && this.input[this.pos + 1] === "*") {
        this.next();
        this.next();
        while (
          this.pos < this.input.length &&
          !(this.peek() === "*" && this.input[this.pos + 1] === "/")
        ) {
          this.next();
        }
        if (this.pos < this.input.length) {
          this.next();
          this.next();
        }
      } else {
        break;
      }
    }
  }

  private readString(): Token {
    const startLine = this.line;
    const startCol = this.col;
    const quote = this.next();
    let str = "";
    while (this.pos < this.input.length && this.peek() !== quote) {
      const ch = this.next();
      if (ch === "\\" && this.pos < this.input.length) {
        const next = this.next();
        if (next === "n") str += "\n";
        else if (next === "t") str += "\t";
        else str += next;
      } else {
        str += ch;
      }
    }
    if (this.pos >= this.input.length || this.peek() !== quote) {
      throw new Error(`Unterminated string literal at ${startLine}:${startCol}`);
    }
    this.next();
    return { type: "STRING", value: str, line: startLine, col: startCol };
  }

  private readNumber(): Token {
    const startLine = this.line;
    const startCol = this.col;
    let num = "";
    while (this.pos < this.input.length) {
      const ch = this.peek();
      if (/[\d]/.test(ch)) {
        num += this.next();
      } else if (ch === "." && /[\d]/.test(this.input[this.pos + 1] ?? "")) {
        num += this.next();
      } else {
        break;
      }
    }
    return { type: "NUMBER", value: Number(num), line: startLine, col: startCol };
  }

  private readIdent(): Token {
    const startLine = this.line;
    const startCol = this.col;
    let ident = "";
    while (
      this.pos < this.input.length &&
      (/[\p{L}\p{N}_]/u.test(this.peek()) || this.peek() === ".")
    ) {
      ident += this.next();
    }
    if (KEYWORDS[ident]) {
      return { type: KEYWORDS[ident], value: ident, line: startLine, col: startCol };
    }
    if (BUILTIN_SERIES[ident]) {
      return { type: "IDENT", value: ident, line: startLine, col: startCol };
    }
    return { type: "IDENT", value: ident, line: startLine, col: startCol };
  }

  tokenize(): Token[] {
    const tokens: Token[] = [];
    while (this.pos < this.input.length) {
      this.skipWhitespace();
      if (this.pos >= this.input.length) break;
      const ch = this.peek();
      const startLine = this.line;
      const startCol = this.col;

      if (ch === '"' || ch === "'") {
        tokens.push(this.readString());
      } else if (ch === "#" && /[0-9a-fA-F]/.test(this.input[this.pos + 1] ?? "")) {
        let hex = this.next();
        while (this.pos < this.input.length && /[0-9a-fA-F]/.test(this.peek()) && hex.length < 9) {
          hex += this.next();
        }
        tokens.push({ type: "STRING", value: hex, line: startLine, col: startCol });
      } else if (/[\d]/.test(ch)) {
        tokens.push(this.readNumber());
      } else if (/[\p{L}_]/u.test(ch)) {
        tokens.push(this.readIdent());
      } else if (ch === "." && this.input[this.pos + 1] === ".") {
        this.next();
        this.next();
        tokens.push({ type: "RANGE", value: "..", line: startLine, col: startCol });
      } else if (ch === ".") {
        tokens.push(this.readNumber());
      } else if (ch === "(") {
        this.next();
        tokens.push({ type: "LPAREN", value: "(", line: startLine, col: startCol });
      } else if (ch === ")") {
        this.next();
        tokens.push({ type: "RPAREN", value: ")", line: startLine, col: startCol });
      } else if (ch === "[") {
        this.next();
        tokens.push({ type: "LBRACKET", value: "[", line: startLine, col: startCol });
      } else if (ch === "]") {
        this.next();
        tokens.push({ type: "RBRACKET", value: "]", line: startLine, col: startCol });
      } else if (ch === ",") {
        this.next();
        tokens.push({ type: "COMMA", value: ",", line: startLine, col: startCol });
      } else {
        const op = OPERATORS[ch] ? OPERATORS[ch] : null;
        const twoChar = OPERATORS[ch + this.input[this.pos + 1]];
        if (twoChar) {
          this.next();
          this.next();
          tokens.push({ type: twoChar, value: ch + this.input[this.pos - 1], line: startLine, col: startCol });
        } else if (op) {
          this.next();
          tokens.push({ type: op, value: ch, line: startLine, col: startCol });
        } else {
          throw new Error(`Unexpected character "${ch}" at line ${startLine}, col ${startCol}`);
        }
      }
    }
    tokens.push({ type: "EOF", value: "", line: this.line, col: this.col });
    return tokens;
  }

  static tokenize(input: string): Token[] {
    return new Lexer(input).tokenize();
  }
}
