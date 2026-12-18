export type TokenType =
  | "INDICATOR" | "STRATEGY" | "EXPERT" | "TOOL" | "OVERLAY" | "PANE"
  | "INPUT" | "OPTION" | "INFO" | "LET" | "KEEP"
  | "DRAW" | "LEVEL" | "PAINT" | "TABLE" | "NAME" | "COLOR" | "WIDTH" | "STYLE" | "AS"
  | "SOLID" | "DASHED" | "HISTOGRAM"
  | "MARK" | "ABOVE" | "BELOW" | "ALERT"
  | "IF" | "THEN" | "ELSE" | "ELIF" | "WHILE" | "DO" | "FOR" | "REPEAT" | "FROM" | "TO"
  | "BREAK" | "CONTINUE" | "END"
  | "FN" | "RETURN" | "BUY" | "SELL" | "CLOSE_POS" | "EXIT" | "STOP" | "TARGET"
  | "AND" | "OR" | "NOT" | "TRUE" | "FALSE" | "NONE"
  | "CROSSUP" | "CROSSDOWN"
  | "IDENT" | "NUMBER" | "STRING"
  | "EQ" | "COLONEQ" | "PLUSEQ" | "MINUSEQ" | "STAREQ" | "SLASHEQ" | "PLUS" | "MINUS" | "STAR" | "SLASH" | "MOD" | "CARET"
  | "GT" | "LT" | "GTE" | "LTE" | "EQEQ" | "NOTEQ"
  | "LPAREN" | "RPAREN" | "LBRACKET" | "RBRACKET" | "COMMA" | "RANGE" | "QMARK" | "COLON"
  | "NL" | "EOF";

export interface Token {
  type: TokenType;
  value: string | number;
  line: number;
  col: number;
}

export const LEXER_KEYWORDS: Record<string, TokenType> = {
  indicator: "INDICATOR",
  strategy: "STRATEGY",
  expert: "EXPERT",
  tool: "TOOL",
  overlay: "OVERLAY",
  pane: "PANE",
  input: "INPUT",
  option: "OPTION",
  info: "INFO",
  let: "LET",
  keep: "KEEP",
  draw: "DRAW",
  level: "LEVEL",
  paint: "PAINT",
  table: "TABLE",
  name: "NAME",
  color: "COLOR",
  width: "WIDTH",
  style: "STYLE",
  as: "AS",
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
  repeat: "REPEAT",
  from: "FROM",
  to: "TO",
  break: "BREAK",
  continue: "CONTINUE",
  end: "END",
  fn: "FN",
  return: "RETURN",
  buy: "BUY",
  sell: "SELL",
  close_pos: "CLOSE_POS",
  exit: "EXIT",
  stop: "STOP",
  target: "TARGET",
  and: "AND",
  or: "OR",
  not: "NOT",
  true: "TRUE",
  yes: "TRUE",
  false: "FALSE",
  no: "FALSE",
  none: "NONE",
  null: "NONE",
  // Arabic bilingual keywords
  "مؤشر": "INDICATOR",
  "استراتيجية": "STRATEGY",
  "خبير": "EXPERT",
  "أداة": "TOOL",
  "اداة": "TOOL",
  "على_السعر": "OVERLAY",
  "تراكب": "OVERLAY",
  "نافذة": "PANE",
  "منفصل": "PANE",
  "مدخل": "INPUT",
  "خيار": "OPTION",
  "معلومة": "INFO",
  "معلومات": "INFO",
  "متغير": "LET",
  "اجعل": "LET",
  "احفظ": "KEEP",
  "ارسم": "DRAW",
  "مستوى": "LEVEL",
  "لون_شمعة": "PAINT",
  "لوّن": "PAINT",
  "تلوين": "PAINT",
  "جدول": "TABLE",
  "باسم": "NAME",
  "اسم": "NAME",
  "بلون": "COLOR",
  "لون": "COLOR",
  "بسمك": "WIDTH",
  "سمك": "WIDTH",
  "نمط": "STYLE",
  "كـ": "AS",
  "متصل": "SOLID",
  "متقطع": "DASHED",
  "أعمدة": "HISTOGRAM",
  "علامة": "MARK",
  "وسم": "MARK",
  "فوق": "ABOVE",
  "تحت": "BELOW",
  "نبّه": "ALERT",
  "نبه": "ALERT",
  "تنبيه": "ALERT",
  "إذا": "IF",
  "اذا": "IF",
  "إذن": "THEN",
  "اذن": "THEN",
  "ثم": "THEN",
  "وإلا_إذا": "ELIF",
  "والا_اذا": "ELIF",
  "وإلا": "ELSE",
  "والا": "ELSE",
  "طالما": "WHILE",
  "نفذ": "DO",
  "لكل": "FOR",
  "كرر": "REPEAT",
  "من": "FROM",
  "إلى": "TO",
  "الى": "TO",
  "اقطع": "BREAK",
  "توقف": "BREAK",
  "تخط": "CONTINUE",
  "تابع": "CONTINUE",
  "دالة": "FN",
  "أرجع": "RETURN",
  "ارجع": "RETURN",
  "نهاية": "END",
  "اشتر": "BUY",
  "اشتري": "BUY",
  "شراء": "BUY",
  "بع": "SELL",
  "بيع": "SELL",
  "اخرج": "EXIT",
  "اغلاق": "CLOSE_POS",
  "وقف": "STOP",
  "هدف": "TARGET",
  "و": "AND",
  "أو": "OR",
  "او": "OR",
  "ليس": "NOT",
  "صحيح": "TRUE",
  "صح": "TRUE",
  "نعم": "TRUE",
  "خطأ": "FALSE",
  "خطا": "FALSE",
  "لا": "FALSE",
  "لاشيء": "NONE",
};

const HEX_COLOR_PREV_TOKENS = new Set<TokenType>([
  "COLOR",
  "EQ",
  "COLONEQ",
  "COMMA",
  "LPAREN",
  "QMARK",
  "COLON",
  "PAINT",
  "RETURN",
  "EQEQ",
  "NOTEQ",
]);

const OPERATORS: Record<string, TokenType> = {
  "==": "EQEQ",
  "!=": "NOTEQ",
  ":=": "COLONEQ",
  "+=": "PLUSEQ",
  "-=": "MINUSEQ",
  "*=": "STAREQ",
  "/=": "SLASHEQ",
  "&&": "AND",
  "||": "OR",
  ">=": "GTE",
  "<=": "LTE",
  ">": "GT",
  "<": "LT",
  "=": "EQ",
  "+": "PLUS",
  "-": "MINUS",
  "*": "STAR",
  "/": "SLASH",
  "%": "MOD",
  "^": "CARET",
  "!": "NOT",
  "?": "QMARK",
  ":": "COLON",
};

const LINE_CONTINUATION_TOKENS = new Set<TokenType>([
  "PLUS", "MINUS", "STAR", "SLASH", "MOD", "CARET",
  "LT", "GT", "LTE", "GTE", "EQEQ", "NOTEQ",
  "EQ", "COLONEQ", "PLUSEQ", "MINUSEQ", "STAREQ", "SLASHEQ", "COMMA", "LPAREN", "QMARK", "COLON",
  "AND", "OR", "NOT",
]);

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

  private isHexColorLiteral(): boolean {
    if (this.peek() !== "#") return false;
    const m = /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\p{L}\p{N}_])/u.exec(
      this.input.slice(this.pos, this.pos + 11)
    );
    return Boolean(m);
  }

  private shouldLexHexColor(tokens: Token[]): boolean {
    const prev = tokens[tokens.length - 1];
    if (!prev || prev.type === "NL") return false;
    return HEX_COLOR_PREV_TOKENS.has(prev.type) && this.isHexColorLiteral();
  }

  private skipInlineWhitespaceAndComments(tokens: Token[], parenDepth: number): void {
    while (this.pos < this.input.length) {
      const ch = this.peek();
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\u200f" || ch === "\u200e") {
        this.next();
      } else if (ch === "\n") {
        const last = tokens[tokens.length - 1];
        const continues =
          parenDepth > 0 || (last !== undefined && LINE_CONTINUATION_TOKENS.has(last.type));
        const ln = this.line;
        const cl = this.col;
        this.next();
        if (!continues && last && last.type !== "NL") {
          tokens.push({ type: "NL", value: "\n", line: ln, col: cl });
        }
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
      } else if (ch === "#" && !this.shouldLexHexColor(tokens)) {
        while (this.pos < this.input.length && this.peek() !== "\n") {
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
    const closeSet = quote === "“" || quote === "”" ? new Set(['"', "“", "”"]) : new Set([quote]);
    let str = "";
    while (this.pos < this.input.length && !closeSet.has(this.peek())) {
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
    if (this.pos >= this.input.length || !closeSet.has(this.peek())) {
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
      } else if (ch === "_" && /[\d]/.test(this.input[this.pos + 1] ?? "")) {
        this.next();
      } else if (ch === "." && this.input[this.pos + 1] !== "." && /[\d]/.test(this.input[this.pos + 1] ?? "")) {
        num += this.next();
      } else {
        break;
      }
    }
    if ((this.peek() === "e" || this.peek() === "E") && /[0-9+-]/.test(this.input[this.pos + 1] ?? "")) {
      num += this.next();
      if (this.peek() === "+" || this.peek() === "-") num += this.next();
      while (this.pos < this.input.length && /[\d]/.test(this.peek())) {
        num += this.next();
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
      (/[\p{L}\p{N}\p{Mn}_]/u.test(this.peek()) ||
        (this.peek() === "." &&
          this.input[this.pos + 1] !== "." &&
          /[\p{L}\p{N}_]/u.test(this.input[this.pos + 1] ?? "")) ||
        this.peek() === "ـ")
    ) {
      ident += this.next();
    }
    const norm = ident.normalize("NFC");
    if (Object.prototype.hasOwnProperty.call(LEXER_KEYWORDS, norm)) {
      return { type: LEXER_KEYWORDS[norm], value: norm, line: startLine, col: startCol };
    }
    return { type: "IDENT", value: norm, line: startLine, col: startCol };
  }

  tokenize(): Token[] {
    const tokens: Token[] = [];
    let parenDepth = 0;

    while (this.pos < this.input.length) {
      this.skipInlineWhitespaceAndComments(tokens, parenDepth);
      if (this.pos >= this.input.length) break;
      const ch = this.peek();
      const startLine = this.line;
      const startCol = this.col;

      if (ch === '"' || ch === "'" || ch === "“" || ch === "”") {
        tokens.push(this.readString());
      } else if (ch === "#" && this.shouldLexHexColor(tokens)) {
        const m = /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})/u.exec(
          this.input.slice(this.pos, this.pos + 10)
        )!;
        let hex = `#${m[1].toLowerCase()}`;
        if (m[1].length === 3) {
          hex = `#${m[1][0]}${m[1][0]}${m[1][1]}${m[1][1]}${m[1][2]}${m[1][2]}`.toLowerCase();
        }
        for (let k = 0; k < m[0].length; k++) this.next();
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
        if (/[\d]/.test(this.input[this.pos + 1] ?? "")) {
          tokens.push(this.readNumber());
        } else {
          this.next();
          tokens.push({ type: "NUMBER", value: 0, line: startLine, col: startCol });
        }
      } else if (ch === "(") {
        parenDepth++;
        this.next();
        tokens.push({ type: "LPAREN", value: "(", line: startLine, col: startCol });
      } else if (ch === ")") {
        parenDepth = Math.max(0, parenDepth - 1);
        this.next();
        tokens.push({ type: "RPAREN", value: ")", line: startLine, col: startCol });
      } else if (ch === "[") {
        parenDepth++;
        this.next();
        tokens.push({ type: "LBRACKET", value: "[", line: startLine, col: startCol });
      } else if (ch === "]") {
        parenDepth = Math.max(0, parenDepth - 1);
        this.next();
        tokens.push({ type: "RBRACKET", value: "]", line: startLine, col: startCol });
      } else if (ch === ";") {
        this.next();
        const last = tokens[tokens.length - 1];
        if (last && last.type !== "NL") {
          tokens.push({ type: "NL", value: ";", line: startLine, col: startCol });
        }
      } else if (ch === ",") {
        this.next();
        tokens.push({ type: "COMMA", value: ",", line: startLine, col: startCol });
      } else {
        const twoChar = OPERATORS[ch + (this.input[this.pos + 1] ?? "")];
        const op = OPERATORS[ch] ? OPERATORS[ch] : null;
        if (twoChar) {
          const v = ch + this.input[this.pos + 1];
          this.next();
          this.next();
          tokens.push({ type: twoChar, value: v, line: startLine, col: startCol });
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
