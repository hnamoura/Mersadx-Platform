"""Server-side MersadScript evaluator with strict 2000ms execution deadline."""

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


def _resolve_color(color: Optional[str], idx: int = 0) -> str:
    if color:
        return NAMED_COLORS.get(color.lower(), color)
    return DEFAULT_COLORS[idx % len(DEFAULT_COLORS)]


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
                w = float(j + 1)
                total += v * w
                wsum += w
        out.append(total / wsum if wsum > 0 else None)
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


def _eval_expr(
    expr: str,
    candles: List[Dict[str, Any]],
    env: Dict[str, Any],
    deadline: float,
) -> Any:
    if time.monotonic() > deadline:
        raise TimeoutError("Script execution exceeded 2000ms limit")

    s = expr.strip()
    # Number literal
    if re.fullmatch(r"-?\d+(\.\d+)?", s):
        return float(s) if "." in s else int(s)

    # Function call: fn(arg1, arg2, ...)
    m = re.fullmatch(r"([a-zA-Z_][a-zA-Z0-9_]*)\((.*)\)", s)
    if m:
        fn_name = m.group(1)
        raw_args = m.group(2).strip()
        args: List[Any] = []
        if raw_args:
            depth = 0
            cur = []
            for ch in raw_args:
                if ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
                if ch == "," and depth == 0:
                    args.append(_eval_expr("".join(cur), candles, env, deadline))
                    cur = []
                else:
                    cur.append(ch)
            if cur:
                args.append(_eval_expr("".join(cur), candles, env, deadline))

        if fn_name == "sma":
            return _sma(args[0], int(args[1]))
        if fn_name == "ema":
            return _ema(args[0], int(args[1]))
        if fn_name == "wma":
            return _wma(args[0], int(args[1]))
        if fn_name == "rsi":
            return _rsi(args[0], int(args[1]))
        if fn_name == "atr":
            return _atr(candles, int(args[0]))
        if fn_name == "stdev":
            return _stdev(args[0], int(args[1]))
        if fn_name == "highest":
            return _highest(args[0], int(args[1]))
        if fn_name == "lowest":
            return _lowest(args[0], int(args[1]))
        if fn_name == "crossup":
            return _crossup(args[0], args[1])
        if fn_name == "crossdown":
            return _crossdown(args[0], args[1])
        raise ValueError(f"Unknown function: {fn_name}")

    # Identifier
    if s in env:
        return env[s]

    # Simple binary ops (comparison or arithmetic)
    for op in ("==", "!=", ">=", "<=", ">", "<", "+", "-", "*", "/"):
        # split at top level outside parens
        depth = 0
        for idx in range(len(s) - len(op), -1, -1):
            ch = s[idx]
            if ch == ")":
                depth += 1
            elif ch == "(":
                depth -= 1
            elif depth == 0 and s[idx : idx + len(op)] == op:
                if op == "-" and idx == 0:
                    continue
                left = _eval_expr(s[:idx], candles, env, deadline)
                right = _eval_expr(s[idx + len(op) :], candles, env, deadline)
                return _apply_op(op, left, right)

    raise ValueError(f"Unable to evaluate expression: {s}")


def _apply_op(op: str, left: Any, right: Any) -> Any:
    if isinstance(left, list) or isinstance(right, list):
        la = left if isinstance(left, list) else [left] * len(right)
        lb = right if isinstance(right, list) else [right] * len(left)
        out = []
        for a, b in zip(la, lb):
            if a is None or b is None:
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


def execute_mersadscript(
    source_code: str,
    candles: List[Dict[str, Any]],
    inputs: Dict[str, Any],
    timeout_ms: int = 2000,
) -> Dict[str, List[Dict[str, Any]]]:
    """Execute MersadScript source over candles with a hard deadline."""
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    env: Dict[str, Any] = {
        "open": [float(c["open"]) for c in candles],
        "high": [float(c["high"]) for c in candles],
        "low": [float(c["low"]) for c in candles],
        "close": [float(c["close"]) for c in candles],
        "volume": [float(c["volume"]) for c in candles],
        "hl2": [(float(c["high"]) + float(c["low"])) / 2.0 for c in candles],
        "hlc3": [
            (float(c["high"]) + float(c["low"]) + float(c["close"])) / 3.0
            for c in candles
        ],
        "ohlc4": [
            (
                float(c["open"])
                + float(c["high"])
                + float(c["low"])
                + float(c["close"])
            )
            / 4.0
            for c in candles
        ],
    }

    series: List[Dict[str, Any]] = []
    markers: List[Dict[str, Any]] = []
    alerts: List[Dict[str, Any]] = []
    color_idx = 0
    if_stack: List[bool] = []

    for raw_line in source_code.splitlines():
        if time.monotonic() > deadline:
            raise TimeoutError("Script execution exceeded 2000ms limit")
        line = raw_line.split("//", 1)[0].strip()
        if not line or line.startswith("indicator ") or line.startswith("strategy "):
            continue

        if line == "end":
            if if_stack:
                if_stack.pop()
            continue

        if if_stack and not all(if_stack):
            if line.startswith("if "):
                if_stack.append(False)
            continue

        m_input = re.match(
            r'^input\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([^\s"]+)', line
        )
        if m_input:
            key, raw_default = m_input.group(1), m_input.group(2)
            if key in inputs:
                env[key] = inputs[key]
            elif re.fullmatch(r"-?\d+(\.\d+)?", raw_default):
                env[key] = float(raw_default) if "." in raw_default else int(raw_default)
            else:
                env[key] = raw_default
            continue

        m_let = re.match(r"^let\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$", line)
        if m_let:
            name, expr = m_let.group(1), m_let.group(2)
            env[name] = _eval_expr(expr, candles, env, deadline)
            continue

        m_draw = re.match(
            r'^draw\s+(.+?)\s+name\s+"([^"]+)"(?:\s+color\s+(\S+))?(?:\s+width\s+(\d+))?(?:\s+style\s+(solid|dashed|histogram))?',
            line,
        )
        if m_draw:
            expr, label, color, width, style = m_draw.groups()
            vals = _eval_expr(expr, candles, env, deadline)
            if not isinstance(vals, list):
                vals = [vals] * len(candles)
            series.append(
                {
                    "name": label,
                    "color": _resolve_color(color, color_idx),
                    "width": int(width) if width else 1,
                    "style": style or "solid",
                    "values": vals,
                }
            )
            color_idx += 1
            continue

        m_if = re.match(r"^if\s+(.+?)\s+then$", line)
        if m_if:
            cond = _eval_expr(m_if.group(1), candles, env, deadline)
            cond_true = any(bool(x) for x in cond) if isinstance(cond, list) else bool(cond)
            if_stack.append(cond_true)
            continue

        m_mark = re.match(
            r'^mark\s+(above|below)\s+"([^"]+)"(?:\s+color\s+(\S+))?', line
        )
        if m_mark and candles:
            pos, sym, color = m_mark.groups()
            last = candles[-1]
            markers.append(
                {
                    "time": last["timestamp"],
                    "price": last["close"],
                    "symbol": sym,
                    "color": _resolve_color(color, 0),
                    "position": pos,
                }
            )
            continue

        m_alert = re.match(r'^alert\s+"([^"]+)"', line)
        if m_alert and candles:
            last = candles[-1]
            msg = (
                m_alert.group(1)
                .replace("{close}", str(last["close"]))
                .replace("{high}", str(last["high"]))
                .replace("{low}", str(last["low"]))
            )
            alerts.append(
                {
                    "time": last["timestamp"],
                    "price": last["close"],
                    "message": msg,
                }
            )
            continue

    return {"series": series, "markers": markers, "alerts": alerts}
