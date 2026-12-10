import { Lexer } from "./lexer";
import type { Token, TokenType } from "./lexer";

export interface InputDef {
  key: string;
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
}

export interface IndicatorDef {
  title: string;
  kind?: "indicator" | "strategy" | "tool";
  overlay: boolean;
  inputs: InputDef[];
  statements: Statement[];
}

export interface PaintStmt {
  kind: "paint";
  color: string;
}

export interface TableStmt {
  kind: "table";
  label: string;
  expr: Expr;
  color?: string;
}

export interface DrawStmt {
  kind: "draw";
  expr: Expr;
  name: string;
  color?: string;
  width?: number;
  style?: "solid" | "dashed" | "histogram";
}

export interface MarkStmt {
  kind: "mark";
  position: "above" | "below";
  symbol: string;
  color?: string;
}

export interface AlertStmt {
  kind: "alert";
  template: string;
}

export interface IfStmt {
  kind: "if";
  condition: Expr;
  body: Statement[];
  elseBody?: Statement[];
}

export interface WhileStmt {
  kind: "while";
  condition: Expr;
  body: Statement[];
}

export interface ForStmt {
  kind: "for";
  varName: string;
  startExpr: Expr;
  endExpr: Expr;
  body: Statement[];
}

export interface BreakStmt {
  kind: "break";
}

export interface ContinueStmt {
  kind: "continue";
}

export interface LetStmt {
  kind: "let";
  name: string;
  value: Expr;
  isReassign?: boolean;
}

export interface FnStmt {
  kind: "fn";
  name: string;
  params: string[];
  body: Statement[];
}

export interface ReturnStmt {
  kind: "return";
  value: Expr;
}

export interface TradeStmt {
  kind: "trade";
  action: "buy" | "sell" | "close";
}

export type Statement =
  | DrawStmt
  | MarkStmt
  | AlertStmt
  | IfStmt
  | WhileStmt
  | ForStmt
  | BreakStmt
  | ContinueStmt
  | LetStmt
  | FnStmt
  | ReturnStmt
  | TradeStmt
  | PaintStmt
  | TableStmt;

export interface ExprBinary {
  kind: "binary";
  op: string;
  left: Expr;
  right: Expr;
}

export interface ExprUnary {
  kind: "unary";
  op: "not" | "-";
  operand: Expr;
}

export interface ExprTernary {
  kind: "ternary";
  condition: Expr;
  thenExpr: Expr;
  elseExpr: Expr;
}

export interface ExprIndex {
  kind: "index";
  target: Expr;
  offset: Expr;
}

export interface ExprCall {
  kind: "call";
  callee: string;
  args: Expr[];
}

export interface ExprIdent {
  kind: "ident";
  name: string;
}

export interface ExprLiteral {
  kind: "literal";
  value: string | number | boolean;
}

export type Expr = ExprBinary | ExprUnary | ExprTernary | ExprIndex | ExprCall | ExprIdent | ExprLiteral;

export class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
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

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) return this.advance();
    const tok = this.peek();
    throw new Error(`${message} at line ${tok.line}, col ${tok.col} (got ${tok.type})`);
  }

  private error(message: string): never {
    const tok = this.peek();
    throw new Error(`${message} at line ${tok.line}, col ${tok.col}`);
  }

  parse(): IndicatorDef {
    let kind: "indicator" | "strategy" | "tool" = "indicator";
    if (this.match("STRATEGY")) {
      kind = "strategy";
    } else if (this.match("TOOL")) {
      kind = "tool";
    } else {
      this.consume("INDICATOR", "Expected 'indicator', 'strategy', or 'tool' keyword");
    }
    this.consume("STRING", "Expected title string");
    const title = this.previous().value as string;

    let overlay = true;
    if (this.match("OVERLAY")) {
      overlay = true;
    } else if (this.match("PANE")) {
      overlay = false;
    }

    const inputs: InputDef[] = [];
    const statements: Statement[] = [];

    while (!this.check("EOF")) {
      if (this.match("INPUT")) {
        inputs.push(this.parseInput());
      } else {
        statements.push(this.parseStatement());
      }
    }

    return { title, kind, overlay, inputs, statements };
  }

  private parseStatement(insideBlock = false): Statement {
    if (this.match("DRAW")) return this.parseDraw();
    if (this.match("PAINT")) return this.parsePaint();
    if (this.match("TABLE")) return this.parseTable();
    if (this.match("MARK")) return this.parseMark();
    if (this.match("ALERT")) return this.parseAlert();
    if (this.match("IF")) return this.parseIf();
    if (this.match("WHILE")) return this.parseWhile();
    if (this.match("FOR")) return this.parseFor();
    if (this.match("FN")) return this.parseFn();
    if (this.match("RETURN")) return { kind: "return", value: this.parseExpression() };
    if (this.match("BUY")) return { kind: "trade", action: "buy" };
    if (this.match("SELL")) return { kind: "trade", action: "sell" };
    if (this.match("CLOSE_POS")) return { kind: "trade", action: "close" };
    if (this.match("BREAK")) return { kind: "break" };
    if (this.match("CONTINUE")) return { kind: "continue" };
    if (this.match("LET")) return this.parseLet();
    if (this.check("IDENT")) {
      const nxt = this.tokens[this.pos + 1];
      if (nxt && (nxt.type === "EQ" || nxt.type === "COLONEQ")) {
        const name = this.advance().value as string;
        this.advance();
        return { kind: "let", name, value: this.parseExpression(), isReassign: true };
      }
      if (nxt && nxt.type === "LPAREN") {
        const call = this.parseExpression();
        if (call.kind === "call" && (call.callee === "plot" || call.callee === "hline")) {
          const titleArg = call.args[1];
          const colorArg = call.args[2];
          return {
            kind: "draw",
            expr: call.args[0] ?? { kind: "literal", value: 0 },
            name: titleArg?.kind === "literal" ? String(titleArg.value) : call.callee === "hline" ? "Level" : "Plot",
            color: colorArg?.kind === "literal" || colorArg?.kind === "ident" ? String((colorArg as any).value ?? (colorArg as any).name) : undefined,
            style: call.callee === "hline" ? "dashed" : "solid",
          };
        }
        return { kind: "let", name: "__expr_tmp", value: call };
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
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
    }
    this.consume("END", "Expected 'end' to close fn block");
    return { kind: "fn", name, params, body };
  }

  private previous(): Token {
    return this.tokens[this.pos - 1];
  }

  private readSignedNumber(): number {
    const neg = this.match("MINUS");
    const num = this.consume("NUMBER", "Expected number").value as number;
    return neg ? -num : num;
  }

  private parseInput(): InputDef {
    const keyTok = this.consume("IDENT", "Expected input variable name");
    const key = keyTok.value as string;
    this.consume("EQ", "Expected '=' after input name");
    let defaultValue: number | string | boolean;
    if (this.match("MINUS")) {
      const n = this.consume("NUMBER", "Expected numeric value after '-'").value as number;
      defaultValue = -n;
    } else {
      const defTok = this.advance();
      if (defTok.type === "NUMBER") defaultValue = defTok.value as number;
      else if (defTok.type === "STRING") defaultValue = defTok.value as string;
      else if (defTok.type === "TRUE" || (defTok.type === "IDENT" && defTok.value === "true")) defaultValue = true;
      else if (defTok.type === "FALSE" || (defTok.type === "IDENT" && defTok.value === "false")) defaultValue = false;
      else defaultValue = defTok.value;
    }

    const labelTok = this.consume("STRING", "Expected input label string");
    const label = labelTok.value as string;

    let min: number | undefined;
    let max: number | undefined;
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

    return { key, label, default: defaultValue, min, max };
  }

  private parseDraw(): DrawStmt {
    const expr = this.parseExpression();
    this.consume("NAME", "Expected 'name' after draw expression");
    const nameTok = this.consume("STRING", "Expected draw name string");
    const name = nameTok.value as string;

    let color: string | undefined;
    let width: number | undefined;
    let style: "solid" | "dashed" | "histogram" | undefined;

    while (this.match("COLOR")) {
      const cTok = this.advance();
      if (cTok.type === "STRING") {
        color = cTok.value as string;
      } else if (cTok.type === "IDENT") {
        color = cTok.value as string;
      } else {
        this.error("Expected color string or name");
      }
    }
    while (this.match("WIDTH")) {
      width = this.consume("NUMBER", "Expected width number").value as number;
    }
    while (this.match("STYLE")) {
      const s = this.advance();
      if (s.type === "SOLID") style = "solid";
      else if (s.type === "DASHED") style = "dashed";
      else if (s.type === "HISTOGRAM") style = "histogram";
      else this.error("Expected solid/dashed/histogram style");
    }

    return { kind: "draw", expr, name, color, width, style };
  }

  private parsePaint(): PaintStmt {
    const cTok = this.advance();
    if (cTok.type !== "STRING" && cTok.type !== "IDENT") {
      this.error("Expected color string or name after 'paint'");
    }
    return { kind: "paint", color: String(cTok.value) };
  }

  private parseTable(): TableStmt {
    const lblTok = this.consume("STRING", "Expected label string after 'table'");
    const expr = this.parseExpression();
    let color: string | undefined;
    if (this.match("COLOR")) {
      const cTok = this.advance();
      if (cTok.type === "STRING" || cTok.type === "IDENT") {
        color = String(cTok.value);
      } else {
        this.error("Expected color string or name");
      }
    }
    return { kind: "table", label: String(lblTok.value), expr, color };
  }

  private parseMark(): MarkStmt {
    const pos = this.match("ABOVE") ? "above" : this.match("BELOW") ? "below" : this.error("Expected above/below");
    const symTok = this.consume("STRING", "Expected mark symbol string");
    const symbol = symTok.value as string;
    let color: string | undefined;
    if (this.match("COLOR")) {
      const cTok = this.advance();
      if (cTok.type === "STRING") {
        color = cTok.value as string;
      } else if (cTok.type === "IDENT") {
        color = cTok.value as string;
      } else {
        this.error("Expected color string or name");
      }
    }
    return { kind: "mark", position: pos, symbol, color };
  }

  private parseAlert(): AlertStmt {
    const tmplTok = this.consume("STRING", "Expected alert template string");
    return { kind: "alert", template: tmplTok.value as string };
  }

  private parseIf(): IfStmt {
    const condition = this.parseExpression();
    this.consume("THEN", "Expected 'then' after if condition");
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END") && !this.check("ELSE") && !this.check("ELIF")) {
      body.push(this.parseStatement(true));
    }
    let elseBody: Statement[] | undefined;
    if (this.match("ELIF")) {
      elseBody = [this.parseIf()];
      return { kind: "if", condition, body, elseBody };
    }
    if (this.match("ELSE")) {
      elseBody = [];
      while (!this.check("EOF") && !this.check("END")) {
        elseBody.push(this.parseStatement(true));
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
    if (!this.match("DO") && !this.match("THEN")) {
      this.error("Expected 'do' or 'then' after for range");
    }
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
    }
    this.consume("END", "Expected 'end' to close for block");
    return { kind: "for", varName, startExpr, endExpr, body };
  }

  private parseWhile(): WhileStmt {
    const condition = this.parseExpression();
    if (!this.match("DO") && !this.match("THEN")) {
      this.error("Expected 'do' or 'then' after while condition");
    }
    const body: Statement[] = [];
    while (!this.check("EOF") && !this.check("END")) {
      body.push(this.parseStatement(true));
    }
    this.consume("END", "Expected 'end' to close while block");
    return { kind: "while", condition, body };
  }

  private parseLet(): LetStmt {
    const nameTok = this.consume("IDENT", "Expected variable name after 'let'");
    const name = nameTok.value as string;
    this.consume("EQ", "Expected '=' after variable name");
    const value = this.parseExpression();
    return { kind: "let", name, value };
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

  private parseComparison(): Expr {
    let left = this.parseAdditive();
    while (this.match("GT", "LT", "GTE", "LTE", "EQEQ", "NOTEQ")) {
      const op = this.previous().value as string;
      const right = this.parseAdditive();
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
    while (this.match("STAR", "SLASH")) {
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
    if (this.match("NOT")) {
      const right = this.parseUnary();
      return { kind: "unary", op: "not", operand: right };
    }
    return this.parsePostfix();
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
    if (this.match("TRUE")) return { kind: "literal", value: true };
    if (this.match("FALSE")) return { kind: "literal", value: false };
    if (this.match("NUMBER")) return { kind: "literal", value: this.previous().value };
    if (this.match("STRING")) return { kind: "literal", value: this.previous().value };
    if (this.match("LPAREN")) {
      const expr = this.parseExpression();
      this.consume("RPAREN", "Expected ')' after expression");
      return expr;
    }
    if (this.match("IDENT")) {
      const name = this.previous().value as string;
      if (this.match("LPAREN")) {
        const args: Expr[] = [];
        if (!this.check("RPAREN")) {
          do {
            args.push(this.parseExpression());
          } while (this.match("COMMA"));
        }
        this.consume("RPAREN", "Expected ')' after arguments");
        return { kind: "call", callee: name, args };
      }
      return { kind: "ident", name };
    }
    this.error("Expected expression");
  }
}

export function parse(input: string): IndicatorDef {
  return new Parser(Lexer.tokenize(input)).parse();
}
