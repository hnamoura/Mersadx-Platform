"""Server-side MersadScript evaluator with strict 2000ms execution deadline."""

from bisect import bisect_right
import math
import re
import time
from typing import Any, Dict, List, Optional, Tuple


DEFAULT_COLORS = ["#3b82f6", "#ffffff", "#22c55e", "#ef4444", "#f59e0b", "#a855f7"]
NAMED_COLORS = {
    "blue": "#3b82f6",
    "white": "#ffffff",
    "red": "#ef4444",
    "green": "#22c55e",
    "yellow": "#f59e0b",
    "purple": "#a855f7",
    "gray": "#94a3b8",
    "orange": "#fb923c",
}

KEYWORDS: Dict[str, str] = {
    "indicator": "INDICATOR",
    "strategy": "STRATEGY",
    "tool": "TOOL",
    "overlay": "OVERLAY",
    "pane": "PANE",
    "input": "INPUT",
    "let": "LET",
    "draw": "DRAW",
    "paint": "PAINT",
    "table": "TABLE",
    "name": "NAME",
    "color": "COLOR",
    "width": "WIDTH",
    "style": "STYLE",
    "solid": "SOLID",
    "dashed": "DASHED",
    "histogram": "HISTOGRAM",
    "mark": "MARK",
    "above": "ABOVE",
    "below": "BELOW",
    "alert": "ALERT",
    "if": "IF",
    "then": "THEN",
    "elif": "ELIF",
    "else": "ELSE",
    "while": "WHILE",
    "do": "DO",
    "for": "FOR",
    "to": "TO",
    "break": "BREAK",
    "continue": "CONTINUE",
    "end": "END",
    "fn": "FN",
    "return": "RETURN",
    "buy": "BUY",
    "sell": "SELL",
    "close_pos": "CLOSE_POS",
    "and": "AND",
    "or": "OR",
    "not": "NOT",
    "true": "TRUE",
    "false": "FALSE",
    # Arabic Via aliases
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
}


def _resolve_color(color: Optional[str], idx: int = 0) -> str:
    if color:
        return NAMED_COLORS.get(color.lower(), color)
    return DEFAULT_COLORS[idx % len(DEFAULT_COLORS)]


def _to_series(val: Any, length: int) -> List[Optional[float]]:
    if isinstance(val, list):
        return val
    return [val] * length


def _sma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    for i in range(len(values)):
        if i < n - 1:
            out.append(None)
            continue
        window = [values[i - j] for j in range(n) if values[i - j] is not None]
        out.append(sum(window) / len(window) if window else None)
    return out


def _ema(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    k = 2.0 / (n + 1.0)
    prev: Optional[float] = None
    for v in values:
        if v is None:
            out.append(None)
            continue
        prev = v if prev is None else (v * k + prev * (1.0 - k))
        out.append(prev)
    return out


def _wma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    for i in range(len(values)):
        if i < n - 1:
            out.append(None)
            continue
        total = 0.0
        wsum = 0.0
        for j in range(n):
            v = values[i - j]
            if v is not None:
                w = float(n - j)
                total += v * w
                wsum += w
        out.append(total / wsum if wsum > 0 else None)
    return out


def _hma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(2, int(length))
    half = _wma(values, max(1, n // 2))
    full = _wma(values, n)
    diff: List[Optional[float]] = [
        (2.0 * h - f) if (h is not None and f is not None) else None
        for h, f in zip(half, full)
    ]
    return _wma(diff, max(1, round(math.sqrt(n))))


def _change(values: List[Optional[float]], length: int = 1) -> List[Optional[float]]:
    n = max(1, int(length))
    return [
        (values[i] - values[i - n])
        if (i >= n and values[i] is not None and values[i - n] is not None)
        else None
        for i in range(len(values))
    ]


def _roc(values: List[Optional[float]], length: int = 9) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = []
    for i in range(len(values)):
        if i >= n and values[i] is not None and values[i - n] not in (None, 0):
            out.append(((values[i] - values[i - n]) / values[i - n]) * 100.0)  # type: ignore[operator]
        else:
            out.append(None)
    return out


def _rsi(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = [None]
    gains: List[float] = [0.0]
    losses: List[float] = [0.0]
    n = max(1, int(length))
    for i in range(1, len(values)):
        prev, curr = values[i - 1], values[i]
        if prev is None or curr is None:
            gains.append(0.0)
            losses.append(0.0)
            out.append(None)
            continue
        diff = curr - prev
        gains.append(diff if diff > 0 else 0.0)
        losses.append(-diff if diff < 0 else 0.0)
        if i < n:
            out.append(None)
            continue
        avg_g = sum(gains[i - j] for j in range(n)) / n
        avg_l = sum(losses[i - j] for j in range(n)) / n
        if avg_l == 0:
            out.append(100.0)
        else:
            rs = avg_g / avg_l
            out.append(100.0 - 100.0 / (1.0 + rs))
    return out


def _atr(candles: List[Dict[str, Any]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    trs: List[float] = []
    for i, c in enumerate(candles):
        tr = float(c["high"]) - float(c["low"])
        if i > 0:
            pc = float(candles[i - 1]["close"])
            tr = max(tr, abs(float(c["high"]) - pc), abs(float(c["low"]) - pc))
        trs.append(tr)
        if i < n:
            out.append(None)
        else:
            out.append(sum(trs[i - n + 1 : i + 1]) / n)
    return out


def _stdev(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    means = _sma(values, length)
    out: List[Optional[float]] = []
    n = max(1, int(length))
    for i in range(len(values)):
        m = means[i]
        if m is None:
            out.append(None)
            continue
        diffs = [(values[i - j] - m) ** 2 for j in range(n) if values[i - j] is not None]
        out.append(math.sqrt(sum(diffs) / len(diffs)) if diffs else None)
    return out


def _highest(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    for i in range(len(values)):
        if i < n - 1:
            out.append(None)
            continue
        window = [values[i - j] for j in range(n) if values[i - j] is not None]
        out.append(max(window) if window else None)
    return out


def _lowest(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    out: List[Optional[float]] = []
    n = max(1, int(length))
    for i in range(len(values)):
        if i < n - 1:
            out.append(None)
            continue
        window = [values[i - j] for j in range(n) if values[i - j] is not None]
        out.append(min(window) if window else None)
    return out


def _crossup(a: List[Optional[float]], b: List[Optional[float]]) -> List[bool]:
    return [
        i > 0
        and a[i] is not None
        and b[i] is not None
        and a[i - 1] is not None
        and b[i - 1] is not None
        and a[i - 1] <= b[i - 1]  # type: ignore[operator]
        and a[i] > b[i]  # type: ignore[operator]
        for i in range(len(a))
    ]


def _crossdown(a: List[Optional[float]], b: List[Optional[float]]) -> List[bool]:
    return [
        i > 0
        and a[i] is not None
        and b[i] is not None
        and a[i - 1] is not None
        and b[i - 1] is not None
        and a[i - 1] >= b[i - 1]  # type: ignore[operator]
        and a[i] < b[i]  # type: ignore[operator]
        for i in range(len(a))
    ]


def _tokenize(src: str) -> List[Tuple[str, Any]]:
    tokens: List[Tuple[str, Any]] = []
    i = 0
    n = len(src)
    while i < n:
        ch = src[i]
        if ch in " \t\r\n":
            i += 1
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            while i < n and src[i] != "\n":
                i += 1
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "*":
            i += 2
            while i < n - 1 and not (src[i] == "*" and src[i + 1] == "/"):
                i += 1
            i += 2
            continue
        if ch in ('"', "'"):
            q = ch
            i += 1
            buf: List[str] = []
            while i < n and src[i] != q:
                buf.append(src[i])
                i += 1
            i += 1
            tokens.append(("STRING", "".join(buf)))
            continue
        if ch == "#" and i + 1 < n and src[i + 1] in "0123456789abcdefABCDEF":
            j = i + 1
            while j < n and src[j] in "0123456789abcdefABCDEF" and j - i < 9:
                j += 1
            tokens.append(("STRING", src[i:j]))
            i = j
            continue
        if ch.isdigit() or (ch == "." and i + 1 < n and src[i + 1].isdigit()):
            j = i
            while j < n and (src[j].isdigit() or (src[j] == "." and j + 1 < n and src[j + 1].isdigit())):
                j += 1
            num_s = src[i:j]
            tokens.append(("NUMBER", float(num_s) if "." in num_s else int(num_s)))
            i = j
            continue
        if src[i : i + 2] == "..":
            tokens.append(("RANGE", ".."))
            i += 2
            continue
        two = src[i : i + 2]
        if two in ("==", "!=", ":=", ">=", "<="):
            tok_map = {"==": "EQEQ", "!=": "NOTEQ", ":=": "COLONEQ", ">=": "GTE", "<=": "LTE"}
            tokens.append((tok_map[two], two))
            i += 2
            continue
        single = {
            "(": "LPAREN", ")": "RPAREN", "[": "LBRACKET", "]": "RBRACKET",
            ",": "COMMA", "?": "QMARK", ":": "COLON", "+": "PLUS", "-": "MINUS",
            "*": "STAR", "/": "SLASH", ">": "GT", "<": "LT", "=": "EQ", "!": "NOT",
        }
        if ch in single:
            tokens.append((single[ch], ch))
            i += 1
            continue
        if ch.isalpha() or ch == "_" or ord(ch) > 127:
            j = i
            while j < n and (src[j].isalnum() or src[j] in "._" or ord(src[j]) > 127):
                j += 1
            ident = src[i:j]
            tokens.append((KEYWORDS.get(ident, "IDENT"), ident))
            i = j
            continue
        i += 1
    tokens.append(("EOF", ""))
    return tokens


def _apply_op(op: str, left: Any, right: Any) -> Any:
    if isinstance(left, list) or isinstance(right, list):
        la = left if isinstance(left, list) else [left] * len(right)
        lb = right if isinstance(right, list) else [right] * len(left)
        out: List[Any] = []
        for a, b in zip(la, lb):
            if op == "and":
                out.append(bool(a) and bool(b))
            elif op == "or":
                out.append(bool(a) or bool(b))
            elif a is None or b is None:
                out.append(False if op in (">", "<", ">=", "<=", "==", "!=") else None)
            elif op == "+":
                out.append(a + b)
            elif op == "-":
                out.append(a - b)
            elif op == "*":
                out.append(a * b)
            elif op == "/":
                out.append(None if b == 0 else a / b)
            elif op == ">":
                out.append(a > b)
            elif op == "<":
                out.append(a < b)
            elif op == ">=":
                out.append(a >= b)
            elif op == "<=":
                out.append(a <= b)
            elif op == "==":
                out.append(a == b)
            elif op == "!=":
                out.append(a != b)
        return out

    if op == "and":
        return bool(left) and bool(right)
    if op == "or":
        return bool(left) or bool(right)
    if left is None or right is None:
        return False if op in (">", "<", ">=", "<=", "==", "!=") else None
    if op == "+":
        return left + right
    if op == "-":
        return left - right
    if op == "*":
        return left * right
    if op == "/":
        return None if right == 0 else left / right
    if op == ">":
        return left > right
    if op == "<":
        return left < right
    if op == ">=":
        return left >= right
    if op == "<=":
        return left <= right
    if op == "==":
        return left == right
    if op == "!=":
        return left != right
    return None


class _Parser:
    def __init__(self, tokens: List[Tuple[str, Any]]):
        self.tokens = tokens
        self.pos = 0

    def peek(self) -> Tuple[str, Any]:
        return self.tokens[self.pos]

    def match(self, *kinds: str) -> bool:
        if self.peek()[0] in kinds:
            self.pos += 1
            return True
        return False

    def prev(self) -> Tuple[str, Any]:
        return self.tokens[self.pos - 1]

    def consume(self, kind: str, msg: str) -> Tuple[str, Any]:
        if self.peek()[0] == kind:
            self.pos += 1
            return self.tokens[self.pos - 1]
        raise ValueError(f"{msg} (got {self.peek()[0]})")

    def parse_program(self) -> Dict[str, Any]:
        is_strategy = False
        kind_str = "indicator"
        if self.match("STRATEGY"):
            is_strategy = True
            kind_str = "strategy"
        elif self.match("TOOL"):
            kind_str = "tool"
        else:
            self.consume("INDICATOR", "Expected 'indicator', 'strategy', or 'tool'")
        self.consume("STRING", "Expected title")
        if not self.match("OVERLAY"):
            self.match("PANE")
        stmts: List[Any] = []
        while self.peek()[0] != "EOF":
            stmts.append(self.parse_stmt())
        return {"is_strategy": is_strategy, "kind": kind_str, "stmts": stmts}

    def parse_stmt(self) -> Any:
        if self.match("INPUT"):
            key = str(self.consume("IDENT", "Expected input name")[1])
            self.consume("EQ", "Expected '='")
            neg = self.match("MINUS")
            tok = self.tokens[self.pos]
            self.pos += 1
            val = -tok[1] if neg else tok[1]
            if tok[0] == "TRUE":
                val = True
            elif tok[0] == "FALSE":
                val = False
            self.consume("STRING", "Expected input label")
            if self.match("LPAREN"):
                while self.peek()[0] not in ("RPAREN", "EOF"):
                    self.pos += 1
                self.match("RPAREN")
            elif self.peek()[0] in ("NUMBER", "MINUS"):
                while self.peek()[0] in ("NUMBER", "MINUS", "RANGE"):
                    self.pos += 1
            return ("input", key, val)

        if self.match("LET"):
            name = str(self.consume("IDENT", "Expected var name")[1])
            self.consume("EQ", "Expected '='")
            return ("let", name, self.parse_expr())

        if self.match("FN"):
            name = str(self.consume("IDENT", "Expected fn name")[1])
            self.consume("LPAREN", "Expected '('")
            params: List[str] = []
            if self.peek()[0] != "RPAREN":
                while True:
                    params.append(str(self.consume("IDENT", "Expected param")[1]))
                    if not self.match("COMMA"):
                        break
            self.consume("RPAREN", "Expected ')'")
            body = []
            while self.peek()[0] not in ("END", "EOF"):
                body.append(self.parse_stmt())
            self.consume("END", "Expected 'end'")
            return ("fn", name, params, body)

        if self.match("RETURN"):
            return ("return", self.parse_expr())
        if self.match("BUY"):
            return ("trade", "buy")
        if self.match("SELL"):
            return ("trade", "sell")
        if self.match("CLOSE_POS"):
            return ("trade", "close")
        if self.match("BREAK"):
            return ("break",)
        if self.match("CONTINUE"):
            return ("continue",)

        if self.match("DRAW"):
            expr = self.parse_expr()
            self.consume("NAME", "Expected 'name'")
            label = str(self.consume("STRING", "Expected name string")[1])
            color = None
            width = 1
            style = "solid"
            while self.peek()[0] in ("COLOR", "WIDTH", "STYLE"):
                if self.match("COLOR"):
                    tok = self.tokens[self.pos]
                    self.pos += 1
                    color = str(tok[1])
                elif self.match("WIDTH"):
                    width = int(self.consume("NUMBER", "Expected width")[1])
                elif self.match("STYLE"):
                    tok = self.tokens[self.pos]
                    self.pos += 1
                    style = str(tok[1]).lower()
            return ("draw", expr, label, color, width, style)

        if self.match("PAINT"):
            tok = self.tokens[self.pos]
            self.pos += 1
            return ("paint", str(tok[1]))

        if self.match("TABLE"):
            label = str(self.consume("STRING", "Expected table label")[1])
            expr = self.parse_expr()
            color = None
            if self.match("COLOR"):
                tok = self.tokens[self.pos]
                self.pos += 1
                color = str(tok[1])
            return ("table", label, expr, color)

        if self.match("MARK"):
            pos = "above" if self.match("ABOVE") else "below"
            if pos == "below":
                self.match("BELOW")
            sym = str(self.consume("STRING", "Expected mark symbol")[1])
            color = None
            if self.match("COLOR"):
                tok = self.tokens[self.pos]
                self.pos += 1
                color = str(tok[1])
            return ("mark", pos, sym, color)

        if self.match("ALERT"):
            return ("alert", str(self.consume("STRING", "Expected alert template")[1]))

        if self.match("IF"):
            return self.parse_if()

        if self.match("WHILE"):
            cond = self.parse_expr()
            if not self.match("DO"):
                self.match("THEN")
            body = []
            while self.peek()[0] not in ("END", "EOF"):
                body.append(self.parse_stmt())
            self.consume("END", "Expected 'end'")
            return ("while", cond, body)

        if self.match("FOR"):
            var = str(self.consume("IDENT", "Expected loop var")[1])
            self.consume("EQ", "Expected '='")
            start_e = self.parse_expr()
            self.consume("TO", "Expected 'to'")
            end_e = self.parse_expr()
            if not self.match("DO"):
                self.match("THEN")
            body = []
            while self.peek()[0] not in ("END", "EOF"):
                body.append(self.parse_stmt())
            self.consume("END", "Expected 'end'")
            return ("for", var, start_e, end_e, body)

        if self.peek()[0] == "IDENT" and str(self.peek()[1]) in ("plot", "hline"):
            fn_kw = str(self.tokens[self.pos][1])
            self.pos += 1
            self.consume("LPAREN", f"Expected '(' after {fn_kw}")
            args: List[Any] = []
            if self.peek()[0] != "RPAREN":
                while True:
                    args.append(self.parse_expr())
                    if not self.match("COMMA"):
                        break
            self.consume("RPAREN", "Expected ')'")
            if not args:
                raise ValueError(f"{fn_kw}() expects at least one argument")
            label = str(args[1][1]) if len(args) > 1 and args[1][0] == "lit" else (f"HLine" if fn_kw == "hline" else "Plot")
            color = str(args[2][1]) if len(args) > 2 and args[2][0] == "lit" else None
            width = int(args[3][1]) if len(args) > 3 and args[3][0] == "lit" and isinstance(args[3][1], (int, float)) else 1
            style = "dashed" if fn_kw == "hline" else "solid"
            return ("draw", args[0], label, color, width, style)

        if self.peek()[0] == "IDENT" and self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1][0] in ("EQ", "COLONEQ"):
            name = str(self.tokens[self.pos][1])
            self.pos += 2
            return ("let", name, self.parse_expr())

        raise ValueError(f"Unexpected statement token {self.peek()[0]}")

    def parse_if(self) -> Any:
        cond = self.parse_expr()
        self.consume("THEN", "Expected 'then'")
        body = []
        while self.peek()[0] not in ("END", "ELSE", "ELIF", "EOF"):
            body.append(self.parse_stmt())
        else_body = []
        if self.match("ELIF"):
            else_body = [self.parse_if()]
            return ("if", cond, body, else_body)
        if self.match("ELSE"):
            while self.peek()[0] not in ("END", "EOF"):
                else_body.append(self.parse_stmt())
        self.consume("END", "Expected 'end'")
        return ("if", cond, body, else_body)

    def parse_expr(self) -> Any:
        expr = self.parse_or()
        if self.match("QMARK"):
            t = self.parse_expr()
            self.consume("COLON", "Expected ':'")
            e = self.parse_expr()
            return ("ternary", expr, t, e)
        return expr

    def parse_or(self) -> Any:
        left = self.parse_and()
        while self.match("OR"):
            left = ("bin", "or", left, self.parse_and())
        return left

    def parse_and(self) -> Any:
        left = self.parse_cmp()
        while self.match("AND"):
            left = ("bin", "and", left, self.parse_cmp())
        return left

    def parse_cmp(self) -> Any:
        left = self.parse_add()
        while self.match("GT", "LT", "GTE", "LTE", "EQEQ", "NOTEQ"):
            op = str(self.prev()[1])
            left = ("bin", op, left, self.parse_add())
        return left

    def parse_add(self) -> Any:
        left = self.parse_mul()
        while self.match("PLUS", "MINUS"):
            op = str(self.prev()[1])
            left = ("bin", op, left, self.parse_mul())
        return left

    def parse_mul(self) -> Any:
        left = self.parse_unary()
        while self.match("STAR", "SLASH"):
            op = str(self.prev()[1])
            left = ("bin", op, left, self.parse_unary())
        return left

    def parse_unary(self) -> Any:
        if self.match("MINUS"):
            return ("unary", "-", self.parse_unary())
        if self.match("NOT"):
            return ("unary", "not", self.parse_unary())
        return self.parse_postfix()

    def parse_postfix(self) -> Any:
        expr = self.parse_primary()
        while self.match("LBRACKET"):
            off = self.parse_expr()
            self.consume("RBRACKET", "Expected ']'")
            expr = ("idx", expr, off)
        return expr

    def parse_primary(self) -> Any:
        if self.match("TRUE"):
            return ("lit", True)
        if self.match("FALSE"):
            return ("lit", False)
        if self.match("NUMBER", "STRING"):
            return ("lit", self.prev()[1])
        if self.match("LPAREN"):
            e = self.parse_expr()
            self.consume("RPAREN", "Expected ')'")
            return e
        if self.match("IDENT"):
            name = str(self.prev()[1])
            if self.match("LPAREN"):
                args: List[Any] = []
                if self.peek()[0] != "RPAREN":
                    while True:
                        args.append(self.parse_expr())
                        if not self.match("COMMA"):
                            break
                self.consume("RPAREN", "Expected ')'")
                return ("call", name, args)
            return ("ident", name)
        raise ValueError(f"Expected expression (got {self.peek()[0]})")


def execute_mersadscript(
    source_code: str,
    candles: List[Dict[str, Any]],
    inputs: Dict[str, Any],
    timeout_ms: int = 2000,
    symbol: str = "BTCUSDT",
    other_candles: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> Dict[str, Any]:
    """Execute MersadScript source over candles with a hard deadline."""
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    prog = _Parser(_tokenize(source_code)).parse_program()
    n_bars = len(candles)

    env: Dict[str, Any] = {
        "open": [float(c["open"]) for c in candles],
        "high": [float(c["high"]) for c in candles],
        "low": [float(c["low"]) for c in candles],
        "close": [float(c["close"]) for c in candles],
        "volume": [float(c["volume"]) for c in candles],
        "hl2": [(float(c["high"]) + float(c["low"])) / 2.0 for c in candles],
        "hlc3": [(float(c["high"]) + float(c["low"]) + float(c["close"])) / 3.0 for c in candles],
        "ohlc4": [(float(c["open"]) + float(c["high"]) + float(c["low"]) + float(c["close"])) / 4.0 for c in candles],
        "na": None,
    }

    user_fns: Dict[str, Tuple[List[str], List[Any]]] = {}
    series: List[Dict[str, Any]] = []
    markers: List[Dict[str, Any]] = []
    alerts: List[Dict[str, Any]] = []
    paint_map: Dict[int, str] = {}
    tables_out: List[Dict[str, Any]] = []
    trades_signals: List[Tuple[int, str]] = []
    state = {"color_idx": 0, "call_depth": 0}

    def eval_node(node: Any) -> Any:
        if time.monotonic() > deadline:
            raise TimeoutError("Script execution exceeded 2000ms limit")
        k = node[0]
        if k == "lit":
            return node[1]
        if k == "ident":
            nm = node[1]
            if nm in env:
                return env[nm]
            raise ValueError(f"Unknown identifier: {nm}")
        if k == "unary":
            v = eval_node(node[2])
            if node[1] == "-":
                return [-x if x is not None else None for x in v] if isinstance(v, list) else -float(v)
            return [not bool(x) for x in v] if isinstance(v, list) else (not bool(v))
        if k == "ternary":
            c, t, e = eval_node(node[1]), eval_node(node[2]), eval_node(node[3])
            if isinstance(c, list) or isinstance(t, list) or isinstance(e, list):
                return [
                    (t[i] if isinstance(t, list) else t) if (c[i] if isinstance(c, list) else c) else (e[i] if isinstance(e, list) else e)
                    for i in range(n_bars)
                ]
            return t if c else e
        if k == "idx":
            target = eval_node(node[1])
            off = int(eval_node(node[2]) or 0)
            if not isinstance(target, list):
                return target
            return [target[i - off] if 0 <= i - off < len(target) else None for i in range(len(target))]
        if k == "bin":
            return _apply_op(node[1], eval_node(node[2]), eval_node(node[3]))
        if k == "call":
            raw_fn = node[1]
            fn = re.sub(r"^(ta|math)\.", "", raw_fn)
            args = [eval_node(a) for a in node[2]]
            if fn == "sma":
                return _sma(_to_series(args[0], n_bars), int(args[1]))
            if fn == "ema":
                return _ema(_to_series(args[0], n_bars), int(args[1]))
            if fn == "wma":
                return _wma(_to_series(args[0], n_bars), int(args[1]))
            if fn == "hma":
                return _hma(_to_series(args[0], n_bars), int(args[1]))
            if fn == "change":
                return _change(_to_series(args[0], n_bars), int(args[1]) if len(args) > 1 else 1)
            if fn == "roc":
                return _roc(_to_series(args[0], n_bars), int(args[1]) if len(args) > 1 else 9)
            if fn == "rsi":
                return _rsi(_to_series(args[0], n_bars), int(args[1]))
            if fn == "atr":
                return _atr(candles, int(args[0]))
            if fn == "stdev":
                return _stdev(_to_series(args[0], n_bars), int(args[1]))
            if fn == "highest":
                return _highest(_to_series(args[0], n_bars), int(args[1]))
            if fn == "lowest":
                return _lowest(_to_series(args[0], n_bars), int(args[1]))
            if fn == "crossup":
                return _crossup(_to_series(args[0], n_bars), _to_series(args[1], n_bars))
            if fn == "crossdown":
                return _crossdown(_to_series(args[0], n_bars), _to_series(args[1], n_bars))
            if fn == "symbol":
                return symbol
            if fn == "symbol_has":
                return str(args[0] or "").upper() in symbol.upper()
            if fn == "moon_phase":
                return [
                    round((((float(c["timestamp"]) / 1000.0 if float(c["timestamp"]) > 1e11 else float(c["timestamp"])) - 947182440.0) / 2551442.896) % 1.0, 4)
                    for c in candles
                ]
            if fn == "other":
                sym_arg = str(args[0] or "").upper() if args else ""
                field = str(args[1] or "close").lower() if len(args) > 1 else "close"
                src_bars = (other_candles or {}).get(sym_arg)
                if src_bars:
                    def _bar_ts(bar: Dict[str, Any]) -> int:
                        raw_t = int(bar.get("timestamp", bar.get("time", 0)))
                        return raw_t * 1000 if 0 < raw_t < 10**11 else raw_t

                    sorted_src = sorted(src_bars, key=_bar_ts)
                    src_times = [_bar_ts(b) for b in sorted_src]
                    out_other: List[Optional[float]] = []
                    for c in candles:
                        t_bar = _bar_ts(c)
                        pos = bisect_right(src_times, t_bar) - 1
                        if pos >= 0:
                            bar_hit = sorted_src[pos]
                            val = bar_hit.get(field, bar_hit.get("close"))
                            out_other.append(float(val) if val is not None else None)
                        else:
                            out_other.append(None)
                    return out_other
                return [None] * n_bars
            if fn == "abs":
                return [abs(x) if x is not None else None for x in args[0]] if isinstance(args[0], list) else abs(float(args[0]))
            if fn == "sqrt":
                return [math.sqrt(max(0.0, float(x))) if x is not None else None for x in args[0]] if isinstance(args[0], list) else math.sqrt(max(0.0, float(args[0])))
            if fn == "round":
                nd = int(args[1]) if len(args) > 1 else 0
                return [round(float(x), nd) if x is not None else None for x in args[0]] if isinstance(args[0], list) else round(float(args[0]), nd)
            if fn == "min":
                vals_a = args[0] if len(args) > 0 else None
                vals_b = args[1] if len(args) > 1 else None
                if isinstance(vals_a, list) or isinstance(vals_b, list):
                    la = vals_a if isinstance(vals_a, list) else [vals_a] * n_bars
                    lb = vals_b if isinstance(vals_b, list) else [vals_b] * n_bars
                    return [min(a, b) if (a is not None and b is not None) else (a if a is not None else b) for a, b in zip(la, lb)]
                nums = [float(a) for a in args if a is not None]
                return min(nums) if nums else None
            if fn == "max":
                vals_a = args[0] if len(args) > 0 else None
                vals_b = args[1] if len(args) > 1 else None
                if isinstance(vals_a, list) or isinstance(vals_b, list):
                    la = vals_a if isinstance(vals_a, list) else [vals_a] * n_bars
                    lb = vals_b if isinstance(vals_b, list) else [vals_b] * n_bars
                    return [max(a, b) if (a is not None and b is not None) else (a if a is not None else b) for a, b in zip(la, lb)]
                nums = [float(a) for a in args if a is not None]
                return max(nums) if nums else None
            if fn == "nz":
                fb = args[1] if len(args) > 1 else 0
                return [fb if x is None else x for x in args[0]] if isinstance(args[0], list) else (fb if args[0] is None else args[0])
            if fn in user_fns:
                if state["call_depth"] >= 16:
                    raise ValueError("Max function recursion depth exceeded")
                params, body = user_fns[fn]
                saved = dict(env)
                for p, v in zip(params, args):
                    env[p] = v
                state["call_depth"] += 1
                try:
                    sig = run_block(body, None)
                    return sig[1] if isinstance(sig, tuple) and sig[0] == "return" else None
                finally:
                    state["call_depth"] -= 1
                    env.clear()
                    env.update(saved)
            raise ValueError(f"Unknown function: {raw_fn}")
        raise ValueError(f"Unknown expression {k}")

    def run_block(stmts: List[Any], mask: Optional[List[bool]]) -> Any:
        for st in stmts:
            if time.monotonic() > deadline:
                raise TimeoutError("Script execution exceeded 2000ms limit")
            kind = st[0]
            if kind == "break":
                return "break"
            if kind == "continue":
                return "continue"
            if kind == "return":
                return ("return", eval_node(st[1]))
            if kind == "input":
                _, key, default_val = st
                env[key] = inputs[key] if key in inputs else default_val
            elif kind == "fn":
                _, name, params, body = st
                user_fns[name] = (params, body)
            elif kind == "let":
                _, name, expr = st
                val = eval_node(expr)
                if mask is not None and any(not m for m in mask):
                    prev = env.get(name)
                    merged = []
                    for i in range(n_bars):
                        if mask[i]:
                            merged.append(val[i] if isinstance(val, list) else val)
                        elif isinstance(prev, list) and i < len(prev):
                            merged.append(prev[i])
                        else:
                            merged.append(prev if not isinstance(prev, list) else None)
                    env[name] = merged
                else:
                    env[name] = val
            elif kind == "draw":
                _, expr, label, color, width, style = st
                vals = eval_node(expr)
                if not isinstance(vals, list):
                    vals = [vals] * n_bars
                series.append({
                    "name": label,
                    "color": _resolve_color(color, state["color_idx"]),
                    "width": width,
                    "style": style if style in ("solid", "dashed", "histogram") else "solid",
                    "values": vals,
                })
                state["color_idx"] += 1
            elif kind == "mark" and candles:
                _, pos, sym, color = st
                if mask is not None:
                    for i, m in enumerate(mask):
                        if m:
                            c = candles[i]
                            markers.append({
                                "time": c["timestamp"],
                                "price": c["low"] if pos == "below" else c["high"],
                                "symbol": sym,
                                "color": _resolve_color(color, 0),
                                "position": pos,
                            })
                else:
                    last = candles[-1]
                    markers.append({
                        "time": last["timestamp"],
                        "price": last["low"] if pos == "below" else last["high"],
                        "symbol": sym,
                        "color": _resolve_color(color, 0),
                        "position": pos,
                    })
            elif kind == "alert" and candles:
                _, tmpl = st
                if mask is None or (len(mask) > 0 and mask[-1]):
                    last = candles[-1]
                    msg = tmpl.replace("{close}", str(last["close"])).replace("{high}", str(last["high"])).replace("{low}", str(last["low"]))
                    alerts.append({"time": last["timestamp"], "price": last["close"], "message": msg})
            elif kind == "trade":
                _, action = st
                for i in range(n_bars):
                    if mask is None or mask[i]:
                        trades_signals.append((i, action))
            elif kind == "paint":
                _, p_color = st
                col = _resolve_color(p_color, state["color_idx"])
                for i in range(n_bars):
                    if mask is None or mask[i]:
                        paint_map[i] = col
            elif kind == "table":
                _, tbl_label, tbl_expr, tbl_color = st
                val = eval_node(tbl_expr)
                scalar = val[-1] if isinstance(val, list) and val else val
                formatted = f"{scalar:.6g}" if isinstance(scalar, (int, float)) else str(scalar if scalar is not None else "--")
                tables_out.append({
                    "name": tbl_label,
                    "value": formatted,
                    "color": _resolve_color(tbl_color, state["color_idx"]),
                })
            elif kind == "if":
                _, cond_e, body, else_body = st
                cond = eval_node(cond_e)
                cond_list = cond if isinstance(cond, list) else [bool(cond)] * n_bars
                next_mask = [(mask[i] if mask else True) and bool(cond_list[i]) for i in range(n_bars)]
                if any(next_mask):
                    sig = run_block(body, next_mask)
                    if sig is not None:
                        return sig
                if else_body:
                    else_mask = [(mask[i] if mask else True) and not bool(cond_list[i]) for i in range(n_bars)]
                    if any(else_mask):
                        sig = run_block(else_body, else_mask)
                        if sig is not None:
                            return sig
            elif kind == "while":
                _, cond_e, body = st
                iters = 0
                while iters < 500:
                    c = eval_node(cond_e)
                    ok = bool(c[-1]) if isinstance(c, list) and c else bool(c)
                    if not ok:
                        break
                    iters += 1
                    sig = run_block(body, mask)
                    if isinstance(sig, tuple) and sig[0] == "return":
                        return sig
                    if sig == "break":
                        break
            elif kind == "for":
                _, var, s_e, e_e, body = st
                s_idx = int(eval_node(s_e) or 0)
                e_idx = int(eval_node(e_e) or 0)
                step = 1 if e_idx >= s_idx else -1
                guard = 0
                cur = s_idx
                while (cur <= e_idx if step > 0 else cur >= e_idx) and guard < 500:
                    guard += 1
                    env[var] = cur
                    sig = run_block(body, mask)
                    if isinstance(sig, tuple) and sig[0] == "return":
                        return sig
                    if sig == "break":
                        break
                    cur += step
        return None

    run_block(prog["stmts"], None)

    strategy_out: Optional[Dict[str, Any]] = None
    if prog.get("is_strategy") or trades_signals:
        ordered = sorted(trades_signals, key=lambda x: x[0])
        trades: List[Dict[str, Any]] = []
        pos: Optional[Dict[str, Any]] = None
        equity = 10000.0
        peak = 10000.0
        max_dd = 0.0
        eq_curve: List[float] = [equity]
        for idx, act in ordered:
            if not (0 <= idx < n_bars):
                continue
            price = float(candles[idx]["close"])
            ts = candles[idx]["timestamp"]
            if act == "close":
                if pos is not None:
                    ret = ((price - pos["entryPrice"]) / pos["entryPrice"]) if pos["side"] == "buy" else ((pos["entryPrice"] - price) / pos["entryPrice"])
                    pnl = equity * ret
                    equity = max(0.0, equity + pnl)
                    peak = max(peak, equity)
                    max_dd = max(max_dd, ((peak - equity) / peak * 100.0) if peak > 0 else 0.0)
                    eq_curve.append(round(equity, 2))
                    trades.append({
                        "side": pos["side"],
                        "entryTime": pos["entryTime"],
                        "entryPrice": pos["entryPrice"],
                        "exitTime": ts,
                        "exitPrice": price,
                        "pnl": round(pnl, 2),
                        "pnlPct": round(ret * 100.0, 2),
                    })
                    pos = None
                continue
            side = "buy" if act == "buy" else "sell"
            if pos is not None and pos["side"] != side:
                ret = ((price - pos["entryPrice"]) / pos["entryPrice"]) if pos["side"] == "buy" else ((pos["entryPrice"] - price) / pos["entryPrice"])
                pnl = equity * ret
                equity = max(0.0, equity + pnl)
                peak = max(peak, equity)
                max_dd = max(max_dd, ((peak - equity) / peak * 100.0) if peak > 0 else 0.0)
                eq_curve.append(round(equity, 2))
                trades.append({
                    "side": pos["side"],
                    "entryTime": pos["entryTime"],
                    "entryPrice": pos["entryPrice"],
                    "exitTime": ts,
                    "exitPrice": price,
                    "pnl": round(pnl, 2),
                    "pnlPct": round(ret * 100.0, 2),
                })
                pos = None
            if pos is None:
                pos = {"side": side, "entryTime": ts, "entryPrice": price}
        wins = [tr for tr in trades if tr["pnlPct"] > 0]
        gross_win = sum(tr["pnlPct"] for tr in wins)
        gross_loss = abs(sum(tr["pnlPct"] for tr in trades if tr["pnlPct"] < 0))
        strategy_out = {
            "totalTrades": len(trades),
            "winRate": round((len(wins) / len(trades)) * 100.0, 2) if trades else 0.0,
            "netProfit": round(equity - 10000.0, 2),
            "netProfitPct": round(((equity - 10000.0) / 10000.0) * 100.0, 2),
            "maxDrawdownPct": round(max_dd, 2),
            "profitFactor": round(gross_win / gross_loss, 2) if gross_loss > 0 else (round(gross_win, 2) if gross_win > 0 else 0.0),
            "equityCurve": eq_curve,
            "trades": trades,
        }

    out: Dict[str, Any] = {"series": series, "markers": markers, "alerts": alerts}
    if paint_map:
        out["paintBars"] = [
            {"bar": idx, "time": candles[idx]["timestamp"], "color": col}
            for idx, col in sorted(paint_map.items())
            if 0 <= idx < n_bars
        ]
    if tables_out:
        out["tables"] = tables_out
    if strategy_out is not None:
        out["strategy"] = strategy_out
    return out
