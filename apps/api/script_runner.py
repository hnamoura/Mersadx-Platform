"""Server-side MersadScript evaluator with 2000ms execution deadline."""

from bisect import bisect_right
from datetime import datetime, timezone
import math
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple


DEFAULT_COLORS = ["#3b82f6", "#ffffff", "#22c55e", "#ef4444", "#f59e0b", "#a855f7"]
NAMED_COLORS: Dict[str, str] = {
    "blue": "#3b82f6",
    "white": "#ffffff",
    "ink": "#17161a",
    "red": "#ef4444",
    "green": "#22c55e",
    "yellow": "#f59e0b",
    "purple": "#a855f7",
    "gray": "#94a3b8",
    "orange": "#fb923c",
    "sky": "#6fa8ff",
    "gold": "#ffb547",
    "sand": "#c9b48a",
    "rose": "#ff6a8c",
    "mint": "#5fc9a8",
    "violet": "#a08cff",
    "cyan": "#06b6d4",
    "pink": "#ec4899",
    "teal": "#14b8a6",
    "amber": "#f59e0b",
    "black": "#09090b",
    "lime": "#84cc16",
    "aqua": "#22d3ee",
    "silver": "#cbd5e1",
    "indigo": "#6366f1",
    "emerald": "#10b981",
    "crimson": "#dc2626",
    "coral": "#f97316",
    # Arabic color names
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
}

OTHER_ALIASES: Dict[str, str] = {
    "NAS100": "^NDX", "NDX": "^NDX", "NQ": "^NDX", "US100": "^NDX", "NASDAQ": "^IXIC",
    "ES": "^GSPC", "SPX": "^GSPC", "SP500": "^GSPC", "US500": "^GSPC",
    "YM": "^DJI", "DJI": "^DJI", "DOW": "^DJI", "US30": "^DJI",
    "GOLD": "GC=F", "XAU": "GC=F", "XAUUSD": "GC=F", "GOLDUSD": "GC=F",
    "SILVER": "SI=F", "XAG": "SI=F", "XAGUSD": "SI=F",
    "OIL": "CL=F", "WTI": "CL=F", "USOIL": "CL=F", "CL": "CL=F",
    "BRENT": "BZ=F", "UKOIL": "BZ=F", "NATGAS": "NG=F",
    "BTC": "BTCUSDT", "BTCUSD": "BTCUSDT", "XBT": "BTCUSDT",
    "ETH": "ETHUSDT", "ETHUSD": "ETHUSDT",
    "SOL": "SOLUSDT", "BNB": "BNBUSDT",
    "DXY": "DX-Y.NYB", "DOLLAR": "DX-Y.NYB", "USDX": "DX-Y.NYB",
}

SERIES_AR: Dict[str, str] = {
    "افتتاح": "open",
    "أعلى": "high", "اعلى": "high",
    "أدنى": "low", "ادنى": "low",
    "إغلاق": "close", "اغلاق": "close",
    "حجم": "volume",
    "وقت": "time",
    "شمعة": "bar",
    "أخيرة": "last", "اخيرة": "last",
}

FUNC_AR: Dict[str, str] = {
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
}

KEYWORDS: Dict[str, str] = {
    "indicator": "INDICATOR",
    "strategy": "STRATEGY",
    "expert": "EXPERT",
    "tool": "TOOL",
    "overlay": "OVERLAY",
    "pane": "PANE",
    "input": "INPUT",
    "option": "OPTION",
    "info": "INFO",
    "let": "LET",
    "keep": "KEEP",
    "draw": "DRAW",
    "level": "LEVEL",
    "paint": "PAINT",
    "table": "TABLE",
    "name": "NAME",
    "color": "COLOR",
    "width": "WIDTH",
    "style": "STYLE",
    "as": "AS",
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
    "repeat": "REPEAT",
    "from": "FROM",
    "to": "TO",
    "break": "BREAK",
    "continue": "CONTINUE",
    "fn": "FN",
    "return": "RETURN",
    "end": "END",
    "buy": "BUY",
    "sell": "SELL",
    "exit": "EXIT",
    "close_pos": "CLOSE_POS",
    "stop": "STOP",
    "target": "TARGET",
    "and": "AND",
    "or": "OR",
    "not": "NOT",
    "true": "TRUE",
    "yes": "TRUE",
    "false": "FALSE",
    "no": "FALSE",
    "none": "NONE",
    "na": "NONE",
    "null": "NONE",
    # Arabic keywords
    "مؤشر": "INDICATOR",
    "استراتيجية": "STRATEGY",
    "خبير": "EXPERT",
    "أداة": "TOOL", "اداة": "TOOL",
    "على_السعر": "OVERLAY", "تراكب": "OVERLAY",
    "نافذة": "PANE", "منفصل": "PANE",
    "مدخل": "INPUT",
    "خيار": "OPTION",
    "معلومة": "INFO", "معلومات": "INFO",
    "متغير": "LET", "اجعل": "LET",
    "احفظ": "KEEP",
    "ارسم": "DRAW",
    "مستوى": "LEVEL",
    "تلوين": "PAINT", "لون_شمعة": "PAINT", "لوّن": "PAINT",
    "جدول": "TABLE",
    "باسم": "NAME", "اسم": "NAME",
    "بلون": "COLOR", "لون": "COLOR",
    "بسمك": "WIDTH", "سمك": "WIDTH",
    "نمط": "STYLE",
    "كـ": "AS",
    "متصل": "SOLID",
    "متقطع": "DASHED",
    "أعمدة": "HISTOGRAM",
    "علامة": "MARK", "وسم": "MARK",
    "فوق": "ABOVE",
    "تحت": "BELOW",
    "نبّه": "ALERT", "نبه": "ALERT", "تنبيه": "ALERT",
    "إذا": "IF", "اذا": "IF",
    "إذن": "THEN", "اذن": "THEN", "ثم": "THEN",
    "وإلا_إذا": "ELIF", "والا_اذا": "ELIF",
    "وإلا": "ELSE", "والا": "ELSE",
    "طالما": "WHILE",
    "نفذ": "DO",
    "لكل": "FOR",
    "كرر": "REPEAT",
    "من": "FROM",
    "إلى": "TO", "الى": "TO",
    "اقطع": "BREAK", "توقف": "BREAK",
    "تخط": "CONTINUE", "تابع": "CONTINUE",
    "دالة": "FN",
    "أرجع": "RETURN", "ارجع": "RETURN",
    "نهاية": "END",
    "اشتر": "BUY", "اشتري": "BUY", "شراء": "BUY",
    "بع": "SELL", "بيع": "SELL",
    "اخرج": "EXIT",
    "اغلاق": "CLOSE_POS",
    "وقف": "STOP",
    "هدف": "TARGET",
    "و": "AND",
    "أو": "OR", "او": "OR",
    "ليس": "NOT",
    "صح": "TRUE", "صحيح": "TRUE", "نعم": "TRUE",
    "خطأ": "FALSE", "خطا": "FALSE",
    "لا": "FALSE",
    "لاشيء": "NONE",
}

LINE_CONTINUATION_TOKENS = {
    "PLUS", "MINUS", "STAR", "SLASH", "MOD", "CARET",
    "LT", "GT", "LTE", "GTE", "EQEQ", "NOTEQ",
    "EQ", "COLONEQ", "COMMA", "LPAREN", "QMARK", "COLON",
    "AND", "OR", "NOT",
}

# ── Astronomical Engine ───────────────────────────────────────────────────────

_RAD = math.pi / 180.0
_SYNODIC_MS = 29.530589 * 864e5

_EL: Dict[str, Tuple[float, ...]] = {
    "mercury": (0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.2503235, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081),
    "venus": (0.72333566, 0.0000039, 0.00677672, -0.00004107, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418),
    "earth": (1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0.0, 0.0),
    "mars": (1.52371034, 0.00001847, 0.0933941, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343),
    "jupiter": (5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106),
    "saturn": (9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794),
    "uranus": (19.18916464, -0.00196176, 0.04725744, -0.00004397, 0.77263783, -0.00242939, 313.23810451, 428.48202785, 170.9542763, 0.40805281, 74.01692503, 0.04240589),
    "neptune": (30.06992276, 0.00026291, 0.00859048, 0.00005105, 1.77004347, 0.00035372, -55.12002969, 218.45945325, 44.96476227, -0.32241464, 131.78422574, -0.00508664),
    "pluto": (39.48211675, -0.00031596, 0.2488273, 0.0000517, 17.14001206, 0.00004818, 238.92903833, 145.20780515, 224.06891629, -0.04062942, 110.30393684, -0.01183482),
}

ASTRO_BODIES = ("sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto")
ASTRO_BODY_AR: Dict[str, str] = {
    "الشمس": "sun", "شمس": "sun",
    "القمر": "moon", "قمر": "moon",
    "عطارد": "mercury",
    "الزهرة": "venus", "الزهره": "venus", "زهرة": "venus",
    "المريخ": "mars", "مريخ": "mars",
    "المشتري": "jupiter", "مشتري": "jupiter",
    "زحل": "saturn",
    "أورانوس": "uranus", "اورانوس": "uranus",
    "نبتون": "neptune",
    "بلوتو": "pluto",
}


def _norm_deg(x: float) -> float:
    return ((x % 360.0) + 360.0) % 360.0


def _cent(ms: float) -> float:
    return (ms / 864e5 + 2440587.5 - 2451545.0) / 36525.0


def _resolve_astro_body(name: str) -> str:
    s = name.strip().lower()
    mapped = ASTRO_BODY_AR.get(s, s)
    if mapped not in ASTRO_BODIES:
        raise ValueError(f'Unknown celestial body: "{name}"')
    return mapped


def _helio(name: str, T: float) -> Tuple[float, float, float]:
    k = _EL[name]
    a = k[0] + k[1] * T
    e = k[2] + k[3] * T
    inc = (k[4] + k[5] * T) * _RAD
    L = k[6] + k[7] * T
    peri = k[8] + k[9] * T
    node = k[10] + k[11] * T
    w = (peri - node) * _RAD
    o_ang = node * _RAD
    m_ang = _norm_deg(L - peri) * _RAD
    E = m_ang + e * math.sin(m_ang)
    for _ in range(8):
        denom = 1.0 - e * math.cos(E)
        if abs(denom) > 1e-12:
            E -= (E - e * math.sin(E) - m_ang) / denom
    x = a * (math.cos(E) - e)
    y = a * math.sqrt(max(0.0, 1.0 - e * e)) * math.sin(E)
    cw, sw = math.cos(w), math.sin(w)
    co, so = math.cos(o_ang), math.sin(o_ang)
    ci, si = math.cos(inc), math.sin(inc)
    return (
        (cw * co - sw * so * ci) * x + (-sw * co - cw * so * ci) * y,
        (cw * so + sw * co * ci) * x + (-sw * so + cw * co * ci) * y,
        sw * si * x + cw * si * y,
    )


def _moon_lon(T: float) -> float:
    def s(deg: float) -> float:
        return math.sin(deg * _RAD)

    L = 218.3164477 + 481267.88123421 * T
    D = 297.8501921 + 445267.1114034 * T
    M = 357.5291092 + 35999.0502909 * T
    m = 134.9633964 + 477198.8675055 * T
    F = 93.272095 + 483202.0175233 * T
    return _norm_deg(
        L + 6.288774 * s(m) + 1.274027 * s(2 * D - m) + 0.658314 * s(2 * D)
        + 0.213618 * s(2 * m) - 0.185116 * s(M) - 0.114332 * s(2 * F)
        + 0.058793 * s(2 * D - 2 * m) + 0.057066 * s(2 * D - M - m)
        + 0.053322 * s(2 * D + m) + 0.045758 * s(2 * D - M)
        - 0.040923 * s(M - m) - 0.03472 * s(D) - 0.030383 * s(M + m)
        + 0.015327 * s(2 * D - 2 * F) - 0.012528 * s(m + 2 * F)
        + 0.01098 * s(m - 2 * F) + 0.010675 * s(4 * D - m) + 0.010034 * s(3 * m)
        + 0.008548 * s(4 * D - 2 * m) - 0.007888 * s(2 * D + M - m)
        - 0.006766 * s(2 * D + M) - 0.005163 * s(D - m) + 0.004987 * s(D + M)
        + 0.004036 * s(2 * D - M + m) + 0.003994 * s(2 * D + 2 * m)
        + 0.003861 * s(4 * D) + 0.003665 * s(2 * D - 3 * m)
        - 0.002689 * s(M - 2 * m) - 0.002602 * s(2 * D - m + 2 * F)
        + 0.002390 * s(2 * D - M - 2 * m) - 0.002348 * s(D + m)
        + 0.002236 * s(2 * D - 2 * M) - 0.00212 * s(M + 2 * m) - 0.002069 * s(2 * M)
    )


def planet_longitude(body: str, raw_ms: float, helio_view: bool = False) -> float:
    ms = raw_ms if raw_ms > 1e11 else raw_ms * 1000.0
    T = _cent(ms)
    if body == "moon":
        return _moon_lon(T)
    if helio_view:
        if body == "sun":
            return 0.0
        x, y, _ = _helio(body, T)
        return _norm_deg(math.atan2(y, x) / _RAD + 1.396971 * T)
    ex, ey, _ = _helio("earth", T)
    if body == "sun":
        return _norm_deg(math.atan2(-ey, -ex) / _RAD + 1.396971 * T)
    x, y, _ = _helio(body, T)
    return _norm_deg(math.atan2(y - ey, x - ex) / _RAD + 1.396971 * T)


def moon_phase_at(raw_ms: float) -> float:
    ms = raw_ms if raw_ms > 1e11 else raw_ms * 1000.0
    return _norm_deg(planet_longitude("moon", ms) - planet_longitude("sun", ms)) / 360.0


def next_moon_at(raw_ms: float, phase: float) -> float:
    ms = raw_ms if raw_ms > 1e11 else raw_ms * 1000.0
    want = ((phase % 1.0) + 1.0) % 1.0
    t = ms + (((want - moon_phase_at(ms)) % 1.0 + 1.0) % 1.0) * _SYNODIC_MS
    for _ in range(6):
        d = moon_phase_at(t) - want
        d -= round(d)
        t -= d * _SYNODIC_MS
    if t <= ms:
        return next_moon_at(ms + 3.0 * 864e5, phase)
    return t


def is_retrograde_at(body: str, raw_ms: float) -> bool:
    if body in ("sun", "moon"):
        return False
    ms = raw_ms if raw_ms > 1e11 else raw_ms * 1000.0
    d = planet_longitude(body, ms + 432e5) - planet_longitude(body, ms - 432e5)
    d -= 360.0 * round(d / 360.0)
    return d < 0.0


# ── Helpers ───────────────────────────────────────────────────────────────────

def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _is_truthy(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    if v is None:
        return False
    if _is_num(v):
        return float(v) != 0.0
    if isinstance(v, str):
        return len(v) > 0
    return bool(v)


def _resolve_color(color: Any, idx: int = 0, theme: str = "dark") -> str:
    if isinstance(color, str) and color.strip():
        s = color.strip()
        mapped = NAMED_COLORS.get(s.lower()) or NAMED_COLORS.get(s) or s
        if theme == "light" and mapped.lower() == "#ffffff":
            return "#17161a"
        return mapped
    return DEFAULT_COLORS[idx % len(DEFAULT_COLORS)]


def _hex_fade(hex_col: str, opacity: float) -> str:
    s = hex_col.strip().lstrip("#")
    a = max(0, min(255, round(max(0.0, min(1.0, float(opacity))) * 255)))
    ah = f"{a:02x}"
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) >= 6:
        return f"#{s[:6]}{ah}"
    return hex_col


def _to_text(v: Any, decimals: Optional[int] = None) -> str:
    if v is None:
        return "—"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (list, tuple)):
        return "[" + ", ".join(_to_text(x, decimals) for x in v) + "]"
    if _is_num(v):
        f = float(v)
        if decimals is not None:
            d = max(0, min(10, int(decimals)))
            return f"{f:.{d}f}"
        rounded = round(f, 6)
        if abs(rounded - round(rounded)) < 1e-9:
            return str(int(round(rounded)))
        return f"{rounded:.6f}".rstrip("0").rstrip(".")
    return str(v)


def _normalize_other_sym(raw: Any) -> str:
    s = re.sub(r"[\s/]", "", str(raw or "")).strip().upper()
    return OTHER_ALIASES.get(s, s)


def extract_other_needs(source_code: str, inputs: Optional[Dict[str, Any]] = None) -> List[str]:
    """Extract cross-symbol references from other()/رمز_آخر() literals and symbol inputs."""
    src = source_code or ""
    refs: List[str] = []
    seen: set = set()

    def _add(sym: Any) -> None:
        s = str(sym or "").strip().upper()
        if s and s not in seen:
            seen.add(s)
            refs.append(s)

    for m in re.finditer(r"""(?:other|رمز_آخر)\(\s*["']([^"']+)["']""", src):
        _add(m.group(1))

    # Resolve symbol input defaults from source if not overridden in inputs
    sym_defaults: Dict[str, str] = {}
    for m in re.finditer(
        r"""(?:input|مدخل)\s+(?:(?:symbol|رمز)\s+)?([a-zA-Z_\u0600-\u06FF][a-zA-Z0-9_\u0600-\u06FF]*)\s*=\s*(?:symbol|رمز)?\s*["']([^"']+)["']""",
        src,
    ):
        sym_defaults[m.group(1)] = m.group(2).strip()

    for m in re.finditer(
        r"""(?:other|رمز_آخر)\(\s*([a-zA-Z_\u0600-\u06FF][a-zA-Z0-9_\u0600-\u06FF]*)""",
        src,
    ):
        ident = m.group(1)
        if inputs and isinstance(inputs.get(ident), str) and str(inputs[ident]).strip():
            _add(inputs[ident])
        elif ident in sym_defaults:
            _add(sym_defaults[ident])
        else:
            esc = re.escape(ident)
            assign_m = re.search(
                rf"""(?:let|متغير)\s+{esc}\s*=\s*["']([^"']+)["']""",
                src,
            )
            if assign_m and assign_m.group(1).strip():
                _add(assign_m.group(1))

    return refs[:6]


# ── Legacy vectorized helpers (kept for import compatibility) ─────────────────

def _to_series(val: Any, length: int) -> List[Optional[float]]:
    if isinstance(val, list):
        return val
    v = float(val) if _is_num(val) else None
    return [v] * length


def _sma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = [values[i - k] for k in range(n)]
        if all(_is_num(x) for x in win):
            out[i] = sum(float(x) for x in win) / n  # type: ignore[arg-type]
    return out


def _ema(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    k = 2.0 / (n + 1.0)
    out: List[Optional[float]] = [None] * len(values)
    prev: Optional[float] = None
    for i, v in enumerate(values):
        if not _is_num(v):
            out[i] = prev
            continue
        fv = float(v)  # type: ignore[arg-type]
        prev = fv if prev is None else fv * k + prev * (1.0 - k)
        out[i] = prev
    return out


def _wma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    denom = n * (n + 1) / 2.0
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = [values[i - k] for k in range(n)]
        if all(_is_num(x) for x in win):
            out[i] = sum(float(values[i - k]) * (n - k) for k in range(n)) / denom  # type: ignore[arg-type]
    return out


def _hma(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    half = _wma(values, max(1, n // 2))
    full = _wma(values, n)
    diff = [(2.0 * half[i] - full[i]) if half[i] is not None and full[i] is not None else None for i in range(len(values))]
    return _wma(diff, max(1, round(math.sqrt(n))))


def _change(values: List[Optional[float]], length: int = 1) -> List[Optional[float]]:
    n = max(1, int(length))
    return [(float(values[i]) - float(values[i - n])) if i >= n and _is_num(values[i]) and _is_num(values[i - n]) else None for i in range(len(values))]


def _roc(values: List[Optional[float]], length: int = 9) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n, len(values)):
        cur, prev = values[i], values[i - n]
        if _is_num(cur) and _is_num(prev) and float(prev) != 0.0:  # type: ignore[arg-type]
            out[i] = ((float(cur) - float(prev)) / float(prev)) * 100.0  # type: ignore[arg-type]
    return out


def _rsi(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    if len(values) <= n:
        return out
    gains: List[float] = [0.0]
    losses: List[float] = [0.0]
    for i in range(1, len(values)):
        a, b = values[i], values[i - 1]
        d = (float(a) - float(b)) if _is_num(a) and _is_num(b) else 0.0  # type: ignore[arg-type]
        gains.append(d if d > 0 else 0.0)
        losses.append(-d if d < 0 else 0.0)
    ag = sum(gains[1 : n + 1]) / n
    al = sum(losses[1 : n + 1]) / n
    out[n] = 100.0 if al == 0.0 else 100.0 - 100.0 / (1.0 + ag / al)
    for i in range(n + 1, len(values)):
        ag = (ag * (n - 1) + gains[i]) / n
        al = (al * (n - 1) + losses[i]) / n
        out[i] = 100.0 if al == 0.0 else 100.0 - 100.0 / (1.0 + ag / al)
    return out


def _atr(candles: List[Dict[str, Any]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    trs = [
        float(c["high"]) - float(c["low"]) if i == 0 else max(
            float(c["high"]) - float(c["low"]),
            abs(float(c["high"]) - float(candles[i - 1]["close"])),
            abs(float(c["low"]) - float(candles[i - 1]["close"])),
        )
        for i, c in enumerate(candles)
    ]
    out: List[Optional[float]] = [None] * len(candles)
    for i in range(n, len(candles)):
        out[i] = sum(trs[i - n + 1 : i + 1]) / n
    return out


def _stdev(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = [values[i - k] for k in range(n)]
        if all(_is_num(x) for x in win):
            nums = [float(x) for x in win]  # type: ignore[arg-type]
            m = sum(nums) / n
            out[i] = math.sqrt(sum((x - m) ** 2 for x in nums) / n)
    return out


def _highest(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = [values[i - k] for k in range(n)]
        if all(_is_num(x) for x in win):
            out[i] = max(float(x) for x in win)  # type: ignore[arg-type]
    return out


def _lowest(values: List[Optional[float]], length: int) -> List[Optional[float]]:
    n = max(1, int(length))
    out: List[Optional[float]] = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = [values[i - k] for k in range(n)]
        if all(_is_num(x) for x in win):
            out[i] = min(float(x) for x in win)  # type: ignore[arg-type]
    return out


def _crossup(a: List[Optional[float]], b: List[Optional[float]]) -> List[bool]:
    out = [False] * len(a)
    for i in range(1, min(len(a), len(b))):
        if all(_is_num(x) for x in (a[i - 1], b[i - 1], a[i], b[i])):
            out[i] = float(a[i - 1]) <= float(b[i - 1]) and float(a[i]) > float(b[i])  # type: ignore[arg-type]
    return out


def _crossdown(a: List[Optional[float]], b: List[Optional[float]]) -> List[bool]:
    out = [False] * len(a)
    for i in range(1, min(len(a), len(b))):
        if all(_is_num(x) for x in (a[i - 1], b[i - 1], a[i], b[i])):
            out[i] = float(a[i - 1]) >= float(b[i - 1]) and float(a[i]) < float(b[i])  # type: ignore[arg-type]
    return out


# ── Lexer ─────────────────────────────────────────────────────────────────────

_HEX_COLOR_PREV_TOKENS = {
    "COLOR", "EQ", "COLONEQ", "COMMA", "LPAREN", "QMARK", "COLON", "PAINT", "RETURN", "EQEQ", "NOTEQ"
}


def _is_hex_color(src: str, pos: int) -> bool:
    return bool(re.match(r"^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_])", src[pos : pos + 11]))


def _parse_script_date(text: str) -> Optional[float]:
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$", text.strip())
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    h, mi = int(m.group(4) or 0), int(m.group(5) or 0)
    try:
        dt = datetime(y, mo, d, h, mi, tzinfo=timezone.utc)
        return float(int(dt.timestamp() * 1000))
    except ValueError:
        return None


def _choice_index(options: List[str], text: str) -> int:
    t = text.strip().lower()
    for idx, opt in enumerate(options):
        if opt.lower() == t:
            return idx
        if any(part.strip().lower() == t for part in opt.split(" · ")):
            return idx
    return -1


MAX_STRING_LEN = 4096


def _tokenize(src: str, deadline: Optional[float] = None) -> List[Tuple[str, Any]]:
    tokens: List[Tuple[str, Any]] = []
    pos, n = 0, len(src)
    paren_depth = 0
    step_count = 0
    while pos < n:
        step_count += 1
        if deadline is not None and (step_count & 255) == 0 and time.monotonic() > deadline:
            raise TimeoutError("Lexer deadline exceeded")
        ch = src[pos]
        if ch in " \t\r\u200f\u200e":
            pos += 1
            continue
        if ch == "\n":
            pos += 1
            prev_tok = tokens[-1][0] if tokens else None
            if paren_depth == 0 and tokens and prev_tok != "NL" and prev_tok not in LINE_CONTINUATION_TOKENS:
                tokens.append(("NL", "\n"))
            continue
        if src[pos : pos + 2] == "//":
            nl = src.find("\n", pos)
            pos = n if nl == -1 else nl
            continue
        if src[pos : pos + 2] == "/*":
            end = src.find("*/", pos + 2)
            if end == -1:
                raise ValueError("Unterminated block comment")
            pos = end + 2
            continue
        if ch == "#":
            prev_nl = src.rfind("\n", 0, pos)
            at_line_start = src[prev_nl + 1 : pos].strip(" \t\r\u200f\u200e") == ""
            prev_tok = tokens[-1][0] if tokens else None
            if (not at_line_start) and (prev_tok in _HEX_COLOR_PREV_TOKENS) and _is_hex_color(src, pos):
                m = re.match(r"^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})", src[pos:])
                if m:
                    raw_hex = m.group(1).lower()
                    hex_val = (
                        f"#{raw_hex[0]*2}{raw_hex[1]*2}{raw_hex[2]*2}"
                        if len(raw_hex) == 3
                        else f"#{raw_hex}"
                    )
                    tokens.append(("STRING", hex_val))
                    pos += len(m.group(0))
                    continue
            nl = src.find("\n", pos)
            pos = n if nl == -1 else nl
            continue
        if ch in '"\'“”':
            q = ch
            close_set = {'"', "“", "”"} if q in ("“", "”") else {q}
            pos += 1
            buf: List[str] = []
            while pos < n and src[pos] not in close_set:
                if src[pos] == "\\" and pos + 1 < n:
                    pos += 1
                    esc = src[pos]
                    if esc == "n":
                        buf.append("\n")
                    elif esc == "t":
                        buf.append("\t")
                    elif esc == "r":
                        buf.append("\r")
                    else:
                        buf.append(esc)
                else:
                    buf.append(src[pos])
                if len(buf) > MAX_STRING_LEN:
                    raise ValueError(f"String literal exceeds maximum length of {MAX_STRING_LEN} characters")
                pos += 1
            if pos >= n:
                raise ValueError("Unterminated string literal")
            pos += 1
            tokens.append(("STRING", "".join(buf)))
            continue
        if ch.isdigit() or (ch == "." and pos + 1 < n and src[pos + 1].isdigit()):
            m = re.match(r"(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?", src[pos:])
            num_str = m.group(0) if m else "0"
            pos += len(num_str)
            tokens.append(("NUMBER", float(num_str.replace("_", ""))))
            continue
        if src[pos : pos + 2] == "..":
            tokens.append(("DOTDOT", ".."))
            pos += 2
            continue
        if src[pos : pos + 2] == "&&":
            tokens.append(("AND", "&&"))
            pos += 2
            continue
        if src[pos : pos + 2] == "||":
            tokens.append(("OR", "||"))
            pos += 2
            continue
        if ch in "{};":
            if ch == "{" :
                tokens.append(("LBRACE", "{"))
            elif ch == "}":
                tokens.append(("RBRACE", "}"))
            else:
                tokens.append(("NL", ";"))
            pos += 1
            continue
        single = {"(": "LPAREN", ")": "RPAREN", "[": "LBRACK", "]": "RBRACK", ",": "COMMA"}
        if ch in single:
            if ch == "(":
                paren_depth += 1
            elif ch == ")":
                paren_depth = max(0, paren_depth - 1)
            tokens.append((single[ch], ch))
            pos += 1
            continue
        two = src[pos : pos + 2]
        op2 = {
            "==": "EQEQ",
            "!=": "NOTEQ",
            ":=": "COLONEQ",
            "+=": "PLUSEQ",
            "-=": "MINUSEQ",
            "*=": "STAREQ",
            "/=": "SLASHEQ",
            ">=": "GTE",
            "<=": "LTE",
        }
        if two in op2:
            tokens.append((op2[two], two))
            pos += 2
            continue
        op1 = {">": "GT", "<": "LT", "=": "EQ", "+": "PLUS", "-": "MINUS", "*": "STAR", "/": "SLASH", "%": "MOD", "^": "CARET", "!": "NOT", "?": "QMARK", ":": "COLON"}
        if ch in op1:
            tokens.append((op1[ch], ch))
            pos += 1
            continue
        if ch.isalpha() or ch == "_" or ord(ch) > 127:
            end = pos
            while end < n and (
                src[end].isalnum()
                or src[end] == "_"
                or ord(src[end]) > 127
                or (
                    src[end] == "."
                    and end + 1 < n
                    and src[end + 1] != "."
                    and (src[end + 1].isalnum() or src[end + 1] == "_" or ord(src[end + 1]) > 127)
                )
            ):
                end += 1
            word = src[pos:end]
            pos = end
            base_word = word[3:] if word.startswith("ta.") else (word[5:] if word.startswith("math.") else word)
            kw = KEYWORDS.get(word) or KEYWORDS.get(word.lower())
            if kw:
                tokens.append((kw, word))
            elif word.lower() in NAMED_COLORS or word in NAMED_COLORS:
                tokens.append(("IDENT", word.lower() if word.lower() in NAMED_COLORS else word))
            elif base_word in SERIES_AR:
                tokens.append(("IDENT", SERIES_AR[base_word]))
            elif base_word in FUNC_AR:
                tokens.append(("IDENT", FUNC_AR[base_word]))
            else:
                tokens.append(("IDENT", base_word if (word.startswith("ta.") or word.startswith("math.")) else word))
            continue
        if ch == ".":
            tokens.append(("NUMBER", 0.0))
            pos += 1
            continue
        pos += 1
    tokens.append(("EOF", None))
    return tokens


# ── Parser ────────────────────────────────────────────────────────────────────

_PREC: Dict[str, int] = {
    "OR": 1, "AND": 2, "EQEQ": 3, "NOTEQ": 3,
    "LT": 4, "GT": 4, "LTE": 4, "GTE": 4,
    "PLUS": 5, "MINUS": 5, "STAR": 6, "SLASH": 6, "MOD": 6, "CARET": 7,
}

_BUILTIN_FUNCS = {
    "sma", "avg", "ema", "smooth", "wma", "hull", "hma", "vwap", "sum", "highest", "lowest",
    "stdev", "median_of", "since_high", "since_low", "prev", "change", "roc", "pct",
    "crossup", "crossover", "crossdown", "crossunder", "rising", "falling", "bars_since",
    "either", "nz", "na", "isna", "rsi", "true_range", "atr", "macd", "bands", "bollinger", "bb",
    "stoch", "adx", "cci", "mfi", "obv", "willr", "momentum",
    "abs", "floor", "ceil", "sqrt", "log", "exp", "sign", "pow", "round", "min", "max", "clamp",
    "fade", "to_text", "fmt", "hour", "minute", "weekday", "monthday", "month", "year",
    "in_session", "symbol", "symbol_has", "timeframe", "tf_minutes", "bar_minutes", "bar_time",
    "time_bar", "bar_date", "high_between", "low_between", "htf", "other",
    "moon_phase", "next_moon", "planet", "retrograde",
    "list", "push", "push_front", "pop", "pop_front", "clear", "len", "get", "put", "remove",
    "list_max", "list_min", "list_sum",
    "new_line", "new_box", "new_label", "vline", "hline", "new_circle",
    "move", "stretch", "retext", "recolor", "restyle", "erase", "erase_all", "exists",
    "x1_of", "y1_of", "x2_of", "y2_of",
    "panel", "new_panel", "cell", "cell_in", "cell_style", "merge_cells", "panel_frame", "panel_clear",
    "plot",
}


class _Parser:
    def __init__(self, tokens: List[Tuple[str, Any]], deadline: Optional[float] = None):
        self.tokens = tokens
        self.pos = 0
        self.current_group: Optional[str] = None
        self.deadline = deadline
        self.choices: Dict[str, List[str]] = {}

    def cur(self) -> Tuple[str, Any]:
        return self.tokens[min(self.pos, len(self.tokens) - 1)]

    def peek_type(self, offset: int = 0) -> str:
        return self.tokens[min(self.pos + offset, len(self.tokens) - 1)][0]

    def match(self, t: str) -> bool:
        if self.cur()[0] == t:
            self.pos += 1
            return True
        return False

    def expect(self, t: str, msg: str = "") -> Tuple[str, Any]:
        tok = self.cur()
        if tok[0] != t:
            raise ValueError(msg or f"Expected {t}, got {tok[0]} ({tok[1]})")
        self.pos += 1
        return tok

    def skip_nl(self) -> None:
        while self.cur()[0] == "NL":
            self.pos += 1

    def parse(self) -> Dict[str, Any]:
        title = "Custom Indicator"
        kind = "indicator"
        overlay = True
        inputs: List[Dict[str, Any]] = []
        options: Dict[str, Any] = {}
        info: Dict[str, str] = {}
        statements: List[Dict[str, Any]] = []
        input_counter = 0

        self.skip_nl()
        if self.cur()[0] in ("INDICATOR", "STRATEGY", "EXPERT", "TOOL"):
            hk = self.cur()[0]
            kind = "expert" if hk == "EXPERT" else "strategy" if hk == "STRATEGY" else "tool" if hk == "TOOL" else "indicator"
            overlay = kind != "indicator"
            self.pos += 1
            if self.cur()[0] == "STRING":
                title = str(self.cur()[1])
                self.pos += 1
            if self.match("OVERLAY"):
                overlay = True
            elif self.match("PANE"):
                overlay = False
            elif kind == "tool":
                overlay = True

        self.skip_nl()
        while self.cur()[0] != "EOF":
            if self.deadline is not None and time.monotonic() > self.deadline:
                raise TimeoutError("Parser deadline exceeded")
            ct = self.cur()[0]
            if ct == "OPTION":
                self.pos += 1
                opt_name = str(self.cur()[1]).lower()
                if opt_name in ("group", "in", "قسم"):
                    opt_name = "group"
                self.pos += 1
                self.match("EQ")
                if opt_name == "group" and self.cur()[0] == "STRING":
                    self.current_group = str(self.cur()[1])
                    self.pos += 1
                elif self.cur()[0] == "NL" or self.cur()[0] == "EOF":
                    options[opt_name] = True
                else:
                    val = self._parse_literal_or_bool()
                    options[opt_name] = val
                self.skip_nl()
                continue
            if ct == "INFO":
                self.pos += 1
                k = str(self.cur()[1]).lower()
                self.pos += 1
                if self.cur()[0] == "STRING":
                    info[k] = str(self.cur()[1])
                    self.pos += 1
                self.skip_nl()
                continue
            if ct == "INPUT":
                # Could be top-level `input x = ...` or expression `input color "X" = blue` (rare standalone)
                inp = self._parse_named_input(input_counter)
                input_counter += 1
                inputs.append(inp)
                self.skip_nl()
                continue
            stmt = self._parse_statement(inputs, input_counter)
            if stmt is not None:
                if isinstance(stmt, tuple):
                    st_node, input_counter = stmt
                    if st_node is not None:
                        statements.append(st_node)
                else:
                    statements.append(stmt)
            self.skip_nl()

        return {
            "title": title,
            "kind": kind,
            "overlay": overlay,
            "inputs": inputs,
            "options": options,
            "info": info,
            "statements": statements,
        }

    def _parse_literal_or_bool(self) -> Any:
        t, v = self.cur()
        if t == "NUMBER":
            self.pos += 1
            return float(v)
        if t == "MINUS" and self.peek_type(1) == "NUMBER":
            self.pos += 1
            num = float(self.cur()[1])
            self.pos += 1
            return -num
        if t == "TRUE":
            self.pos += 1
            return True
        if t == "FALSE":
            self.pos += 1
            return False
        if t == "STRING":
            self.pos += 1
            return str(v)
        if t in ("IDENT", "OVERLAY", "PANE", "NONE"):
            self.pos += 1
            return str(v)
        return True

    def _parse_inline_input_expr(self, fallback_key: str, inputs: List[Dict[str, Any]], counter: int) -> Tuple[Dict[str, Any], int]:
        self.expect("INPUT")
        kind = "number"
        opts: Optional[List[str]] = None
        if self.cur()[0] == "LPAREN":
            self.pos += 1
            opts = []
            while self.cur()[0] not in ("RPAREN", "EOF"):
                if self.cur()[0] == "STRING":
                    opts.append(str(self.cur()[1]))
                    self.pos += 1
                elif self.cur()[0] in ("IDENT", "NUMBER"):
                    opts.append(str(self.cur()[1]))
                    self.pos += 1
                if not self.match("COMMA"):
                    if self.cur()[0] != "RPAREN":
                        break
            self.match("RPAREN")
            kind = "options"
        elif self.cur()[0] in ("IDENT", "COLOR") and str(self.cur()[1]).lower() in ("bool", "int", "float", "color", "symbol", "time", "point"):
            kind = str(self.cur()[1]).lower()
            self.pos += 1
            if kind == "int" or kind == "float":
                kind = "number"

        label = fallback_key
        if self.cur()[0] == "STRING":
            label = str(self.cur()[1])
            self.pos += 1

        default_val: Any = 0.0 if kind in ("number", "time", "point") else (False if kind == "bool" else (opts[0] if opts else "blue"))
        min_v: Optional[float] = None
        max_v: Optional[float] = None
        if self.match("EQ"):
            default_val = self._parse_literal_or_bool()
            if isinstance(default_val, str) and default_val.lower() in NAMED_COLORS and kind == "color":
                default_val = NAMED_COLORS[default_val.lower()]
        if self.cur()[0] == "LPAREN":
            self.pos += 1
            if self.cur()[0] == "NUMBER":
                min_v = float(self.cur()[1])
                self.pos += 1
            if self.match("DOTDOT"):
                if self.cur()[0] == "NUMBER":
                    max_v = float(self.cur()[1])
                    self.pos += 1
            self.match("RPAREN")

        key = fallback_key or f"in_{counter}"
        inp_def: Dict[str, Any] = {
            "key": key,
            "label": label,
            "default": default_val,
            "kind": kind,
        }
        if min_v is not None:
            inp_def["min"] = min_v
        if max_v is not None:
            inp_def["max"] = max_v
        if opts is not None:
            inp_def["options"] = opts
        if self.current_group:
            inp_def["group"] = self.current_group
        inputs.append(inp_def)
        return {"kind": "ident", "name": key}, counter + 1

    def _parse_named_input(self, counter: int) -> Dict[str, Any]:
        self.expect("INPUT")
        kind_override: Optional[str] = None
        # Case A: `input point a "Label"` OR `input color col = blue`
        if self.cur()[0] in ("IDENT", "COLOR") and str(self.cur()[1]).lower() in ("bool", "int", "float", "color", "symbol", "time", "point") and self.peek_type(1) == "IDENT":
            k_word = str(self.cur()[1]).lower()
            kind_override = "number" if k_word in ("int", "float") else k_word
            self.pos += 1

        key_tok = self.expect("IDENT", "Expected input identifier")
        key = str(key_tok[1])
        label = key
        opts: Optional[List[str]] = None
        default_val: Any = 0.0
        min_v: Optional[float] = None
        max_v: Optional[float] = None

        if self.match("EQ"):
            # Could be `input a = point "Label"` or `input c = color "Color" blue` or `input x = 14 "Period"` or `input m = ("a","b") = "a"`
            if self.cur()[0] == "LPAREN" and self.peek_type(1) == "STRING":
                self.pos += 1
                opts = []
                while self.cur()[0] not in ("RPAREN", "EOF"):
                    if self.cur()[0] in ("STRING", "IDENT", "NUMBER"):
                        opts.append(str(self.cur()[1]))
                        self.pos += 1
                    if not self.match("COMMA") and self.cur()[0] != "RPAREN":
                        break
                self.match("RPAREN")
                kind_override = "options"
                default_val = opts[0] if opts else ""
                if self.match("EQ"):
                    default_val = self._parse_literal_or_bool()
            elif self.cur()[0] in ("IDENT", "COLOR") and str(self.cur()[1]).lower() in ("bool", "int", "float", "color", "symbol", "time", "point"):
                k_word = str(self.cur()[1]).lower()
                kind_override = "number" if k_word in ("int", "float") else k_word
                self.pos += 1
                default_val = 0.0 if kind_override in ("number", "time", "point") else (False if kind_override == "bool" else "#3b82f6")
                if self.cur()[0] == "STRING":
                    label = str(self.cur()[1])
                    self.pos += 1
                if self.match("EQ"):
                    default_val = self._parse_literal_or_bool()
            else:
                default_val = self._parse_literal_or_bool()
                if isinstance(default_val, bool):
                    kind_override = kind_override or "bool"
                elif isinstance(default_val, str):
                    if default_val.lower() in NAMED_COLORS or default_val.startswith("#"):
                        kind_override = kind_override or "color"
                    else:
                        kind_override = kind_override or "symbol"
        elif kind_override == "point":
            default_val = 0.0
        elif kind_override == "bool":
            default_val = False
        elif kind_override == "color":
            default_val = "#3b82f6"

        if self.cur()[0] == "STRING":
            label = str(self.cur()[1])
            self.pos += 1
        if self.cur()[0] == "STRING" and re.match(r"^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$", str(self.cur()[1]).strip()):
            parsed_dt = _parse_script_date(str(self.cur()[1]))
            if parsed_dt is None:
                raise ValueError("Invalid date format (expected YYYY-MM-DD[ HH:MM])")
            default_val = parsed_dt
            self.pos += 1
        if self.cur()[0] == "LPAREN":
            self.pos += 1
            if self.cur()[0] in ("NUMBER", "MINUS"):
                neg_min = self.match("MINUS")
                min_v = float(self.expect("NUMBER")[1]) * (-1.0 if neg_min else 1.0)
                self.expect("DOTDOT")
                neg_max = self.match("MINUS")
                max_v = float(self.expect("NUMBER")[1]) * (-1.0 if neg_max else 1.0)
            self.match("RPAREN")
        elif self.cur()[0] in ("NUMBER", "MINUS"):
            neg_min = self.match("MINUS")
            min_v = float(self.expect("NUMBER")[1]) * (-1.0 if neg_min else 1.0)
            self.expect("DOTDOT")
            neg_max = self.match("MINUS")
            max_v = float(self.expect("NUMBER")[1]) * (-1.0 if neg_max else 1.0)
        group_override: Optional[str] = self.current_group
        while self.cur()[0] in ("IDENT", "OPTION"):
            w_raw = str(self.cur()[1])
            w_low = w_raw.lower()
            if w_low in ("group", "قسم"):
                self.pos += 1
                group_override = str(self.expect("STRING")[1])
            elif self.cur()[0] == "OPTION" or w_low in ("options", "اختيارات"):
                self.pos += 1
                kind_override = "options"
                raw_opts = str(self.expect("STRING")[1])
                opts = [x.strip() for x in raw_opts.split("|") if x.strip()]
                if min_v is None:
                    min_v = 0.0
                if max_v is None:
                    max_v = float(max(0, len(opts) - 1))
            else:
                break
        if self.match("EQ"):
            default_val = self._parse_literal_or_bool()
        if isinstance(default_val, str) and re.match(r"^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$", default_val.strip()):
            parsed_dt = _parse_script_date(default_val)
            if parsed_dt is not None:
                default_val = parsed_dt
        if opts is not None:
            self.choices[key] = opts
            if isinstance(default_val, str) and kind_override == "options":
                idx_c = _choice_index(opts, default_val)
                if idx_c < 0:
                    raise ValueError(f'Choice "{default_val}" not found in options for {key}')
                default_val = float(idx_c)

        out: Dict[str, Any] = {
            "key": key,
            "label": label,
            "default": default_val,
            "kind": kind_override or ("bool" if isinstance(default_val, bool) else "number"),
        }
        if min_v is not None:
            out["min"] = min_v
        if max_v is not None:
            out["max"] = max_v
        if opts is not None:
            out["options"] = opts
        if group_override:
            out["group"] = group_override
        return out

    def _parse_block(self, inputs: List[Dict[str, Any]], counter: int, stop_tokens: set) -> Tuple[List[Dict[str, Any]], int]:
        stmts: List[Dict[str, Any]] = []
        self.skip_nl()
        while self.cur()[0] not in stop_tokens and self.cur()[0] != "EOF":
            res = self._parse_statement(inputs, counter)
            if isinstance(res, tuple):
                st_node, counter = res
                if st_node is not None:
                    stmts.append(st_node)
            elif res is not None:
                stmts.append(res)
            self.skip_nl()
        return stmts, counter

    def _parse_statement(self, inputs: List[Dict[str, Any]], counter: int) -> Any:
        ct = self.cur()[0]
        if ct == "NL":
            self.pos += 1
            return None

        if ct == "FN":
            self.pos += 1
            name = str(self.expect("IDENT")[1])
            self.expect("LPAREN")
            params: List[str] = []
            if self.cur()[0] != "RPAREN":
                params.append(str(self.expect("IDENT")[1]))
                while self.match("COMMA"):
                    params.append(str(self.expect("IDENT")[1]))
            self.expect("RPAREN")
            if self.match("EQ"):
                expr = self._parse_expr()
                return {"kind": "fn", "name": name, "params": params, "body": [{"kind": "return", "expr": expr}]}
            if self.match("LBRACE"):
                body, counter = self._parse_block(inputs, counter, {"RBRACE"})
                self.expect("RBRACE")
                return {"kind": "fn", "name": name, "params": params, "body": body}, counter
            body, counter = self._parse_block(inputs, counter, {"END"})
            self.expect("END")
            return {"kind": "fn", "name": name, "params": params, "body": body}, counter

        if ct == "RETURN":
            self.pos += 1
            if self.cur()[0] in ("NL", "END", "ELSE", "ELIF", "RBRACE", "EOF"):
                return {"kind": "return", "expr": None}
            return {"kind": "return", "expr": self._parse_expr()}

        if ct in ("LET", "KEEP"):
            is_keep = ct == "KEEP"
            self.pos += 1
            if self.match("LPAREN"):
                names: List[str] = []
                names.append(str(self.expect("IDENT")[1]))
                while self.match("COMMA"):
                    names.append(str(self.expect("IDENT")[1]))
                self.expect("RPAREN")
                if not (self.match("EQ") or self.match("COLONEQ")):
                    raise ValueError("Expected '=' after tuple destructuring")
                expr = self._parse_expr()
                return {"kind": "keep" if is_keep else "let", "name": names[0], "names": names, "expr": expr, "is_decl": True}
            name = str(self.expect("IDENT")[1])
            if not (self.match("EQ") or self.match("COLONEQ")):
                raise ValueError(f"Expected '=' after variable '{name}'")
            if self.cur()[0] == "INPUT":
                expr, counter = self._parse_inline_input_expr(name, inputs, counter)
                return {"kind": "keep" if is_keep else "let", "name": name, "expr": expr, "is_decl": True}, counter
            return {"kind": "keep" if is_keep else "let", "name": name, "expr": self._parse_expr(), "is_decl": True}

        if ct == "DRAW":
            self.pos += 1
            expr = self._parse_expr()
            name = "Series"
            color_expr: Optional[Dict[str, Any]] = None
            width: Optional[float] = None
            style: Optional[str] = None
            draw_style: Optional[str] = None
            while self.cur()[0] not in ("NL", "EOF", "END", "ELSE", "ELIF", "RBRACE"):
                if self.match("NAME"):
                    if self.cur()[0] == "STRING":
                        name = str(self.cur()[1])
                        self.pos += 1
                elif self.match("AS"):
                    if self.cur()[0] in ("IDENT", "HISTOGRAM"):
                        ds = str(self.cur()[1]).lower()
                        self.pos += 1
                        if ds == "histogram" or ds == "columns" or ds == "أعمدة":
                            draw_style = "columns"
                            style = "histogram"
                        elif ds in ("line", "dots", "area", "steps"):
                            draw_style = ds
                elif self.match("COLOR"):
                    color_expr = self._parse_color_expr()
                elif self.match("WIDTH"):
                    if self.cur()[0] == "NUMBER":
                        width = float(self.cur()[1])
                        self.pos += 1
                elif self.match("STYLE"):
                    if self.match("SOLID"):
                        style = "solid"
                    elif self.match("DASHED"):
                        style = "dashed"
                    elif self.match("HISTOGRAM"):
                        style = "histogram"
                        draw_style = "columns"
                    else:
                        self.pos += 1
                elif self.cur()[0] == "STRING":
                    name = str(self.cur()[1])
                    self.pos += 1
                else:
                    self.pos += 1
            return {
                "kind": "draw",
                "expr": expr,
                "name": name,
                "colorExpr": color_expr,
                "width": width,
                "style": style,
                "drawStyle": draw_style,
            }

        if ct == "LEVEL":
            self.pos += 1
            expr = self._parse_expr()
            name: Optional[str] = None
            color_expr: Optional[Dict[str, Any]] = None
            dashed = False
            while self.cur()[0] not in ("NL", "EOF", "END", "ELSE", "ELIF", "RBRACE"):
                if self.match("NAME"):
                    if self.cur()[0] == "STRING":
                        name = str(self.cur()[1])
                        self.pos += 1
                elif self.match("COLOR"):
                    color_expr = self._parse_color_expr()
                elif self.match("SOLID"):
                    dashed = False
                elif self.match("DASHED"):
                    dashed = True
                else:
                    self.pos += 1
            return {"kind": "level", "expr": expr, "name": name, "colorExpr": color_expr, "dashed": dashed}

        if ct == "MARK":
            self.pos += 1
            position = "above"
            if self.match("BELOW"):
                position = "below"
            else:
                self.match("ABOVE")
            sym = "●"
            if self.cur()[0] == "STRING":
                sym = str(self.cur()[1])
                self.pos += 1
            color_expr = None
            if self.match("COLOR"):
                color_expr = self._parse_color_expr()
            return {"kind": "mark", "position": position, "symbol": sym, "colorExpr": color_expr}

        if ct == "PAINT":
            self.pos += 1
            return {"kind": "paint", "colorExpr": self._parse_color_expr()}

        if ct == "TABLE":
            self.pos += 1
            lbl = str(self.cur()[1]) if self.cur()[0] == "STRING" else "Value"
            if self.cur()[0] == "STRING":
                self.pos += 1
            expr = self._parse_expr()
            color_expr = self._parse_color_expr() if self.match("COLOR") else None
            return {"kind": "table", "label": lbl, "expr": expr, "colorExpr": color_expr}

        if ct == "ALERT":
            self.pos += 1
            tpl = str(self.expect("STRING")[1]) if self.cur()[0] == "STRING" else ""
            return {"kind": "alert", "template": tpl}

        if ct in ("BUY", "SELL"):
            side = "buy" if ct == "BUY" else "sell"
            self.pos += 1
            size_expr = None
            if self.cur()[0] not in ("NL", "EOF", "END", "ELSE", "ELIF", "RBRACE"):
                size_expr = self._parse_expr()
            return {"kind": side, "sizeExpr": size_expr}

        if ct in ("EXIT", "CLOSE_POS"):
            self.pos += 1
            return {"kind": "close_pos"}

        if ct == "STOP":
            self.pos += 1
            return {"kind": "stop", "expr": self._parse_expr()}

        if ct == "TARGET":
            self.pos += 1
            return {"kind": "target", "expr": self._parse_expr()}

        if ct == "IF":
            return self._parse_if(inputs, counter)

        if ct == "WHILE":
            self.pos += 1
            cond = self._parse_expr()
            if self.match("LBRACE"):
                body, counter = self._parse_block(inputs, counter, {"RBRACE"})
                self.expect("RBRACE")
                return {"kind": "while", "condition": cond, "body": body}, counter
            self.match("DO")
            body, counter = self._parse_block(inputs, counter, {"END"})
            self.expect("END")
            return {"kind": "while", "condition": cond, "body": body}, counter

        if ct == "FOR":
            self.pos += 1
            var = str(self.expect("IDENT")[1])
            self.expect("EQ")
            start = self._parse_expr()
            self.expect("TO")
            end_expr = self._parse_expr()
            step_expr = None
            if self.cur()[0] == "IDENT" and str(self.cur()[1]).lower() in ("step", "خطوة", "بخطوة"):
                self.pos += 1
                step_expr = self._parse_expr()
            if self.match("LBRACE"):
                body, counter = self._parse_block(inputs, counter, {"RBRACE"})
                self.expect("RBRACE")
                return {"kind": "for", "var": var, "start": start, "end": end_expr, "step": step_expr, "body": body}, counter
            self.match("DO")
            body, counter = self._parse_block(inputs, counter, {"END"})
            self.expect("END")
            return {"kind": "for", "var": var, "start": start, "end": end_expr, "step": step_expr, "body": body}, counter

        if ct == "REPEAT":
            self.pos += 1
            if self.cur()[0] == "IDENT" and self.peek_type(1) == "FROM":
                var = str(self.expect("IDENT")[1])
                self.expect("FROM")
                start = self._parse_expr()
                self.expect("TO")
                end_expr = self._parse_expr()
                if not self.match("DO"):
                    self.match("THEN")
                body, counter = self._parse_block(inputs, counter, {"END"})
                self.expect("END")
                return {"kind": "for", "var": var, "start": start, "end": end_expr, "step": None, "body": body}, counter
            count_expr = self._parse_expr()
            if not self.match("DO"):
                self.match("THEN")
            body, counter = self._parse_block(inputs, counter, {"END"})
            self.expect("END")
            return {"kind": "repeat", "count": count_expr, "body": body}, counter

        if ct == "BREAK":
            self.pos += 1
            return {"kind": "break"}

        if ct == "CONTINUE":
            self.pos += 1
            return {"kind": "continue"}

        # Compound assignments (`x += expr`, `x -= expr`, `x *= expr`, `x /= expr`)
        if ct == "IDENT" and self.peek_type(1) in ("PLUSEQ", "MINUSEQ", "STAREQ", "SLASHEQ"):
            name = str(self.cur()[1])
            op_tok = self.tokens[self.pos + 1][0]
            self.pos += 2
            rhs = self._parse_expr()
            op_map = {"PLUSEQ": "PLUS", "MINUSEQ": "MINUS", "STAREQ": "STAR", "SLASHEQ": "SLASH"}
            return {
                "kind": "let",
                "name": name,
                "expr": {"kind": "binary", "op": op_map[op_tok], "left": {"kind": "ident", "name": name}, "right": rhs},
                "is_decl": False,
                "persist": False,
            }

        # Assignment without let (`x = expr` or `x := expr`)
        if ct == "IDENT" and self.peek_type(1) in ("EQ", "COLONEQ"):
            name = str(self.cur()[1])
            is_persist = self.peek_type(1) == "COLONEQ"
            self.pos += 2
            if self.cur()[0] == "INPUT":
                expr, counter = self._parse_inline_input_expr(name, inputs, counter)
                return {"kind": "let", "name": name, "expr": expr, "is_decl": False, "persist": is_persist}, counter
            return {"kind": "let", "name": name, "expr": self._parse_expr(), "is_decl": False, "persist": is_persist}

        # Bare expression statement (e.g. plot(...), new_line(...), cell_in(...))
        expr = self._parse_expr()
        if expr.get("kind") == "call" and expr.get("name") == "plot":
            args = expr.get("args", [])
            plot_name = args[1]["value"] if len(args) > 1 and args[1].get("kind") == "literal" else "Plot"
            col_expr = args[2] if len(args) > 2 else None
            w = float(args[3]["value"]) if len(args) > 3 and args[3].get("kind") == "literal" and _is_num(args[3]["value"]) else 2.0
            return {"kind": "draw", "expr": args[0] if args else {"kind": "literal", "value": None}, "name": str(plot_name), "colorExpr": col_expr, "width": w, "style": "solid", "drawStyle": "line"}
        return {"kind": "expr", "expr": expr}

    def _parse_if(self, inputs: List[Dict[str, Any]], counter: int) -> Tuple[Dict[str, Any], int]:
        self.expect("IF")
        cond = self._parse_expr()
        has_brace = self.match("LBRACE")
        has_then = False
        if not has_brace:
            has_then = self.match("THEN")
        if not has_brace and has_then and self.cur()[0] not in ("NL", "EOF"):
            body = []
            while self.cur()[0] not in ("NL", "EOF", "END", "ELSE", "ELIF"):
                res = self._parse_statement(inputs, counter)
                if isinstance(res, tuple):
                    st_node, counter = res
                    if st_node is not None:
                        body.append(st_node)
                elif res is not None:
                    body.append(res)
            if self.cur()[0] in ("NL", "EOF"):
                if self.cur()[0] == "NL":
                    self.pos += 1
                return {"kind": "if", "condition": cond, "body": body, "elseBody": None}, counter
        else:
            body, counter = self._parse_block(inputs, counter, {"RBRACE"} if has_brace else {"ELIF", "ELSE", "END"})
        else_body: Optional[List[Dict[str, Any]]] = None
        if has_brace:
            self.expect("RBRACE")
            if self.match("ELSE"):
                if self.cur()[0] == "IF":
                    elif_node, counter = self._parse_if(inputs, counter)
                    else_body = [elif_node]
                elif self.match("LBRACE"):
                    else_body, counter = self._parse_block(inputs, counter, {"RBRACE"})
                    self.expect("RBRACE")
            return {"kind": "if", "condition": cond, "body": body, "elseBody": else_body}, counter

        if self.cur()[0] == "ELIF":
            self.pos += 1
            elif_cond = self._parse_expr()
            self.match("THEN")
            elif_body, counter = self._parse_block(inputs, counter, {"ELIF", "ELSE", "END"})
            # Chain remaining elifs/else
            tail_else: Optional[List[Dict[str, Any]]] = None
            cur_node: Dict[str, Any] = {"kind": "if", "condition": elif_cond, "body": elif_body, "elseBody": None}
            head_elif = cur_node
            while self.cur()[0] == "ELIF":
                self.pos += 1
                nc = self._parse_expr()
                self.match("THEN")
                nb, counter = self._parse_block(inputs, counter, {"ELIF", "ELSE", "END"})
                nxt = {"kind": "if", "condition": nc, "body": nb, "elseBody": None}
                cur_node["elseBody"] = [nxt]
                cur_node = nxt
            if self.match("ELSE"):
                if self.cur()[0] == "IF":
                    sub, counter = self._parse_if(inputs, counter)
                    cur_node["elseBody"] = [sub]
                    return {"kind": "if", "condition": cond, "body": body, "elseBody": [head_elif]}, counter
                tail_else, counter = self._parse_block(inputs, counter, {"END"})
                cur_node["elseBody"] = tail_else
            self.expect("END")
            else_body = [head_elif]
        elif self.match("ELSE"):
            if self.cur()[0] == "IF":
                sub, counter = self._parse_if(inputs, counter)
                return {"kind": "if", "condition": cond, "body": body, "elseBody": [sub]}, counter
            else_body, counter = self._parse_block(inputs, counter, {"END"})
            self.expect("END")
        else:
            self.expect("END")
        return {"kind": "if", "condition": cond, "body": body, "elseBody": else_body}, counter

    def _parse_color_expr(self) -> Dict[str, Any]:
        # Supports unquoted named color keywords/identifiers (`red`, `white`, `#ff0000`) or parenthesized conditional `(a > b ? mint : rose)`
        t, v = self.cur()
        if t == "STRING":
            self.pos += 1
            return {"kind": "literal", "value": str(v)}
        if t in ("IDENT", "OVERLAY", "PANE") and (str(v).lower() in NAMED_COLORS or str(v) in NAMED_COLORS) and self.peek_type(1) != "LPAREN":
            self.pos += 1
            return {"kind": "literal", "value": str(v).lower() if str(v).lower() in NAMED_COLORS else str(v)}
        return self._parse_expr()

    def _parse_expr(self) -> Dict[str, Any]:
        left = self._parse_binop(1)
        if self.match("QMARK"):
            then_e = self._parse_expr()
            self.expect("COLON")
            else_e = self._parse_expr()
            return {"kind": "ternary", "condition": left, "thenExpr": then_e, "elseExpr": else_e}
        return left

    def _resolve_choice_expr(self, expr: Dict[str, Any], other: Dict[str, Any]) -> Dict[str, Any]:
        if expr.get("kind") != "literal" or not isinstance(expr.get("value"), str) or other.get("kind") != "ident":
            return expr
        opts = self.choices.get(str(other.get("name")))
        if not opts:
            return expr
        idx = _choice_index(opts, str(expr["value"]))
        if idx < 0:
            return expr
        return {"kind": "literal", "value": float(idx)}

    def _parse_binop(self, min_prec: int) -> Dict[str, Any]:
        left = self._parse_unary()
        while True:
            t, _ = self.cur()
            prec = _PREC.get(t)
            if prec is None or prec < min_prec:
                break
            self.pos += 1
            right_min = prec if t == "CARET" else prec + 1
            right = self._parse_binop(right_min)
            if t in ("EQEQ", "NOTEQ"):
                l2 = self._resolve_choice_expr(left, right)
                r2 = self._resolve_choice_expr(right, left)
                left, right = l2, r2
            left = {"kind": "binary", "op": t, "left": left, "right": right}
        return left

    def _parse_unary(self) -> Dict[str, Any]:
        if self.match("MINUS"):
            return {"kind": "unary", "op": "NEG", "operand": self._parse_unary()}
        if self.match("NOT"):
            return {"kind": "unary", "op": "NOT", "operand": self._parse_unary()}
        return self._parse_postfix()

    def _parse_postfix(self) -> Dict[str, Any]:
        expr = self._parse_primary()
        while self.match("LBRACK"):
            idx = self._parse_expr()
            self.expect("RBRACK")
            expr = {"kind": "index", "target": expr, "offset": idx}
        return expr

    def _parse_primary(self) -> Dict[str, Any]:
        t, v = self.cur()
        if t == "NUMBER":
            self.pos += 1
            return {"kind": "literal", "value": float(v)}
        if t == "STRING":
            self.pos += 1
            return {"kind": "literal", "value": str(v)}
        if t == "TRUE":
            self.pos += 1
            return {"kind": "literal", "value": True}
        if t == "FALSE":
            self.pos += 1
            return {"kind": "literal", "value": False}
        if t == "NONE":
            if self.peek_type(1) == "LPAREN" and str(v).lower() == "na":
                name = str(v).lower()
                self.pos += 1
                self.expect("LPAREN")
                args_na: List[Dict[str, Any]] = []
                if self.cur()[0] != "RPAREN":
                    args_na.append(self._parse_expr())
                    while self.match("COMMA"):
                        args_na.append(self._parse_expr())
                self.expect("RPAREN")
                return {"kind": "call", "name": name, "args": args_na}
            self.pos += 1
            return {"kind": "literal", "value": None}
        if t == "CLOSE_POS" and str(v) == "اغلاق":
            self.pos += 1
            return {"kind": "ident", "name": "close"}
        if t == "LPAREN":
            self.pos += 1
            e = self._parse_expr()
            self.expect("RPAREN")
            return e
        if t == "LBRACK":
            self.pos += 1
            items: List[Dict[str, Any]] = []
            if self.cur()[0] != "RBRACK":
                items.append(self._parse_expr())
                while self.match("COMMA"):
                    items.append(self._parse_expr())
            self.expect("RBRACK")
            return {"kind": "call", "name": "list", "args": items}

        # Allow builtin or keyword identifier calls like `from`, `step`, `style`, or identifiers followed by `(`
        if t in ("IDENT", "COLOR", "ABOVE", "BELOW") or (self.peek_type(1) == "LPAREN" and isinstance(v, str)):
            name = str(v)
            self.pos += 1
            if self.match("LPAREN"):
                args: List[Dict[str, Any]] = []
                if self.cur()[0] != "RPAREN":
                    args.append(self._parse_expr())
                    while self.match("COMMA"):
                        args.append(self._parse_expr())
                self.expect("RPAREN")
                return {"kind": "call", "name": FUNC_AR.get(name, name), "args": args}
            if name in NAMED_COLORS:
                return {"kind": "literal", "value": name}
            return {"kind": "ident", "name": SERIES_AR.get(name, name)}

        raise ValueError(f"Unexpected token {t} ({v})")


# ── Evaluator ─────────────────────────────────────────────────────────────────

class _BreakSignal(Exception):
    pass


class _ContinueSignal(Exception):
    pass


class _ReturnSignal(Exception):
    def __init__(self, value: Any):
        self.value = value


MAX_OBJECTS = 500
MAX_LIST = 10_000
MAX_PANELS = 8
MAX_MARKS = 500
MAX_CALL_DEPTH = 24


def execute_mersadscript(
    source_code: str,
    candles: List[Dict[str, Any]],
    inputs: Dict[str, Any],
    timeout_ms: int = 2000,
    symbol: str = "BTCUSDT",
    other_candles: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    theme: str = "dark",
) -> Dict[str, Any]:
    """Parse and evaluate MersadScript with strict wall-clock budget."""
    deadline = time.monotonic() + (max(100, timeout_ms) / 1000.0)
    tokens = _tokenize(source_code or "", deadline=deadline)
    ast = _Parser(tokens, deadline=deadline).parse()

    n = len(candles)
    if n == 0:
        return {"series": [], "markers": [], "alerts": []}

    opens = [float(c["open"]) for c in candles]
    highs = [float(c["high"]) for c in candles]
    lows = [float(c["low"]) for c in candles]
    closes = [float(c["close"]) for c in candles]
    volumes = [float(c.get("volume", 0.0)) for c in candles]
    times = [int(c.get("timestamp", c.get("time", 0))) for c in candles]

    def _bar_step_ms() -> int:
        if n > 1:
            gaps = sorted(max(1, times[j] - times[j - 1]) for j in range(1, min(n, 30)))
            return gaps[len(gaps) // 2]
        return 60_000

    def time_of_bar_index(bar_idx: float) -> int:
        if not n or not _is_num(bar_idx):
            return 0
        k = round(float(bar_idx))
        if 0 <= k < n:
            return times[k]
        step = _bar_step_ms()
        return times[0] + k * step if k < 0 else times[-1] + (k - n + 1) * step

    def bar_of_time_ms(ms: float) -> Optional[int]:
        if not n or not _is_num(ms):
            return None
        fms = float(ms)
        if times[0] <= fms <= times[-1]:
            idx = bisect_right(times, int(fms)) - 1
            return max(0, idx)
        step = _bar_step_ms()
        if fms < times[0]:
            return -math.ceil((times[0] - fms) / step)
        return n - 1 + math.floor((fms - times[-1]) / step)

    # Resolve inputs & point auxiliaries
    resolved_inputs: Dict[str, Any] = {}
    for inp in ast["inputs"]:
        raw_v = inputs.get(inp["key"], inp["default"])
        v = raw_v
        if inp.get("options") and isinstance(inp.get("default"), (int, float)) and isinstance(v, str):
            idx_c = _choice_index(inp["options"], v)
            if idx_c >= 0:
                v = float(idx_c)
            elif v.strip().isdigit():
                v = float(v.strip())
        if _is_num(v):
            fv = float(v)
            if "min" in inp and inp["min"] is not None:
                fv = max(float(inp["min"]), fv)
            if "max" in inp and inp["max"] is not None:
                fv = min(float(inp["max"]), fv)
            v = fv
        resolved_inputs[inp["key"]] = v
        if inp.get("kind") == "point":
            t_ms = float(v) if _is_num(v) else 0.0
            b_idx = bar_of_time_ms(t_ms) if t_ms > 0 else None
            p_override = inputs.get(f"{inp['key']}_price")
            pt_price = float(p_override) if _is_num(p_override) else float(inp.get("pointPrice") or 0.0)
            resolved_inputs[f"{inp['key']}_bar"] = b_idx
            resolved_inputs[f"{inp['key']}_price"] = (
                None if not t_ms else (pt_price if pt_price != 0 else (closes[b_idx] if b_idx is not None and 0 <= b_idx < n else None))
            )

    # Collect variables & functions
    lets: set = set()
    keeps: set = set()
    user_fns: Dict[str, Dict[str, Any]] = {}

    def _collect(stmts: List[Dict[str, Any]]) -> None:
        for s in stmts:
            k = s["kind"]
            if k == "let":
                for nm in s.get("names") or [s["name"]]:
                    if nm not in keeps:
                        lets.add(nm)
            elif k == "keep":
                for nm in s.get("names") or [s["name"]]:
                    keeps.add(nm)
                    lets.discard(nm)
            elif k == "if":
                _collect(s["body"])
                if s.get("elseBody"):
                    _collect(s["elseBody"])
            elif k in ("for", "while", "repeat"):
                _collect(s["body"])
            elif k == "fn":
                fn_lets: List[str] = []

                def _walk_fn(flist: List[Dict[str, Any]]) -> None:
                    for fs in flist:
                        if fs["kind"] == "let" and fs.get("is_decl", True):
                            fn_lets.extend(fs.get("names") or [fs["name"]])
                        elif fs["kind"] == "if":
                            _walk_fn(fs["body"])
                            if fs.get("elseBody"):
                                _walk_fn(fs["elseBody"])
                        elif fs["kind"] in ("for", "while", "repeat"):
                            _walk_fn(fs["body"])

                _walk_fn(s["body"])
                user_fns[s["name"]] = {"params": s["params"], "body": s["body"], "lets": fn_lets}

    _collect(ast["statements"])

    let_hist: Dict[str, List[Any]] = {nm: [None] * n for nm in lets}
    keep_hist: Dict[str, List[Any]] = {nm: [None] * n for nm in keeps}
    keep_val: Dict[str, Any] = {nm: None for nm in keeps}
    keep_init: Dict[str, bool] = {nm: False for nm in keeps}

    # Outputs
    draw_slots: List[Dict[str, Any]] = []
    markers: List[Dict[str, Any]] = []
    alerts: List[Dict[str, Any]] = []
    levels_map: Dict[int, Dict[str, Any]] = {}
    paint_map: Dict[int, str] = {}
    table_slots: Dict[str, Dict[str, Any]] = {}
    objects_map: Dict[int, Dict[str, Any]] = {}
    per_type_ids: Dict[str, List[int]] = {t: [] for t in ("line", "box", "label", "vline", "hline", "circle")}
    next_obj_id = 1

    panel_states: List[Dict[str, Any]] = [
        {"id": 0, "where": "top_right", "size": None, "frame": None, "border": None, "cells": {}, "merges": {}}
    ]

    # Cross-symbol as-of alignment cache
    other_aligned: Dict[str, Tuple[List[int], List[Dict[str, Any]]]] = {}
    for k_sym, bars in (other_candles or {}).items():
        if not bars:
            continue
        sorted_bars = sorted(bars, key=lambda b: int(b.get("timestamp", b.get("time", 0))))
        b_times = [int(b.get("timestamp", b.get("time", 0))) for b in sorted_bars]
        other_aligned[_normalize_other_sym(k_sym)] = (b_times, sorted_bars)

    # Backtest engine
    opts = ast["options"]
    is_strategy = ast["kind"] in ("strategy", "expert")
    init_cap = float(opts["capital"]) if _is_num(opts.get("capital")) and float(opts["capital"]) > 0 else 10000.0
    fee_pct = float(opts["fee"]) if _is_num(opts.get("fee")) and float(opts["fee"]) >= 0 else 0.0
    default_size_pct = float(opts["size"]) if _is_num(opts.get("size")) and float(opts["size"]) > 0 else 100.0
    allow_shorts = opts.get("shorts", True) is not False

    cash = init_cap
    qty = 0.0
    entry_price = 0.0
    entry_bar = -1
    entry_time = 0
    stop_level: Optional[float] = None
    target_level: Optional[float] = None
    pending_order: Optional[Tuple[str, float]] = None
    pending_stop: Optional[float] = None
    pending_target: Optional[float] = None
    has_any_order = is_strategy
    trades: List[Dict[str, Any]] = []
    equity_curve: List[float] = []
    total_fees = 0.0

    def _calc_fee(notional: float) -> float:
        return abs(notional) * fee_pct / 100.0

    def _cur_equity(px: float) -> float:
        return cash + qty * px

    def _close_pos(px: float, bar_idx: int, reason: str) -> None:
        nonlocal cash, qty, entry_price, entry_bar, entry_time, stop_level, target_level, total_fees
        if qty == 0.0:
            return
        side = "buy" if qty > 0 else "sell"
        abs_q = abs(qty)
        e_fee = _calc_fee(abs_q * entry_price)
        x_fee = _calc_fee(abs_q * px)
        total_fees += e_fee + x_fee
        cash += qty * px - x_fee
        gross = (px - entry_price) * abs_q if side == "buy" else (entry_price - px) * abs_q
        pnl = gross - e_fee - x_fee
        cost = abs_q * entry_price
        trades.append({
            "side": side,
            "entryTime": entry_time,
            "entryPrice": entry_price,
            "exitTime": times[bar_idx],
            "exitPrice": px,
            "pnl": round(pnl, 2),
            "pnlPct": round((pnl / cost * 100.0) if cost > 0 else 0.0, 2),
            "reason": reason,
        })
        qty = 0.0
        entry_price = 0.0
        entry_bar = -1
        entry_time = 0
        stop_level = None
        target_level = None

    def _open_pos(side: str, px: float, bar_idx: int, size_pct: float) -> None:
        nonlocal cash, qty, entry_price, entry_bar, entry_time
        eq = _cur_equity(px)
        alloc = max(0.0, eq * (min(100.0, max(0.1, size_pct)) / 100.0))
        if px <= 0 or alloc <= 0:
            return
        units = alloc / px
        fee = _calc_fee(units * px)
        if side == "buy":
            cash -= units * px + fee
            qty = units
        else:
            cash += units * px - fee
            qty = -units
        entry_price = px
        entry_bar = bar_idx
        entry_time = times[bar_idx]

    # Per-callsite TA/HTF caches
    ta_states: Dict[int, Dict[str, Any]] = {}
    arg_hist: Dict[Tuple[int, int], List[Any]] = {}
    cur_bar = 0
    step_count = 0
    call_depth = 0

    def _check_budget() -> None:
        nonlocal step_count
        step_count += 1
        if (step_count & 255) == 0 and time.monotonic() > deadline:
            raise TimeoutError(f"MersadScript execution exceeded {timeout_ms}ms timeout")

    def _add_drawing_obj(obj: Dict[str, Any]) -> int:
        nonlocal next_obj_id
        oid = next_obj_id
        next_obj_id += 1
        obj["id"] = oid
        obj["t1"] = time_of_bar_index(obj["x1"])
        obj["t2"] = time_of_bar_index(obj["x2"])
        objects_map[oid] = obj
        q = per_type_ids[obj["type"]]
        q.append(oid)
        if len(q) > MAX_OBJECTS:
            old_id = q.pop(0)
            objects_map.pop(old_id, None)
        return oid

    def _resolve_series_builtin(nm: str, bar_idx: int) -> Any:
        if nm == "open":
            return opens[bar_idx]
        if nm == "high":
            return highs[bar_idx]
        if nm == "low":
            return lows[bar_idx]
        if nm == "close":
            return closes[bar_idx]
        if nm == "volume":
            return volumes[bar_idx]
        if nm == "time":
            return times[bar_idx]
        if nm in ("bar", "bar_index"):
            return bar_idx
        if nm in ("hl2", "median"):
            return (highs[bar_idx] + lows[bar_idx]) / 2.0
        if nm in ("hlc3", "typical"):
            return (highs[bar_idx] + lows[bar_idx] + closes[bar_idx]) / 3.0
        if nm == "ohlc4":
            return (opens[bar_idx] + highs[bar_idx] + lows[bar_idx] + closes[bar_idx]) / 4.0
        if nm == "hlcc4":
            return (highs[bar_idx] + lows[bar_idx] + 2.0 * closes[bar_idx]) / 4.0
        if nm == "last":
            return bar_idx == n - 1
        if nm == "position":
            return 1 if qty > 0 else (-1 if qty < 0 else 0)
        if nm == "entry_price":
            return entry_price if qty != 0 else None
        if nm == "bars_in_trade":
            return (cur_bar - entry_bar) if qty != 0 else 0
        if nm == "equity":
            return _cur_equity(closes[bar_idx])
        if nm == "profit":
            return qty * (closes[bar_idx] - entry_price) if qty != 0 else 0.0
        if nm == "pi":
            return math.pi
        return "__UNSET__"

    def _resolve_ident(nm: str, locals_env: Dict[str, Any], offset: int = 0) -> Any:
        if offset == 0 and nm in locals_env:
            return locals_env[nm]
        idx = cur_bar - offset
        if idx < 0 or idx >= n:
            return None
        b_val = _resolve_series_builtin(nm, idx)
        if b_val != "__UNSET__":
            return b_val
        if nm in resolved_inputs:
            return resolved_inputs[nm]
        if nm in keep_hist:
            return keep_val[nm] if offset == 0 else keep_hist[nm][idx]
        if nm in let_hist:
            return let_hist[nm][idx]
        if nm.lower() in NAMED_COLORS:
            return nm.lower()
        return None

    def _write_panel_cell(p_idx_raw: Any, args: List[Any], start: int) -> None:
        p_idx = int(float(p_idx_raw)) if _is_num(p_idx_raw) else 0
        if p_idx < 0 or p_idx >= len(panel_states):
            return
        pnl = panel_states[p_idx]
        row = int(float(args[start])) if len(args) > start and _is_num(args[start]) else 0
        col = int(float(args[start + 1])) if len(args) > start + 1 and _is_num(args[start + 1]) else 0
        if row < 0 or col < 0 or row >= 40 or col >= 16:
            return
        key = f"{row}:{col}"
        if key not in pnl["cells"] and len(pnl["cells"]) >= 640:
            return
        sizes = ("tiny", "small", "normal", "large", "huge")
        size_raw = args[start + 6] if len(args) > start + 6 else None
        sz_val = (
            sizes[max(0, min(4, round(float(size_raw))))]
            if _is_num(size_raw)
            else (size_raw if size_raw in sizes else None)
        )
        cell: Dict[str, Any] = {
            "row": row,
            "col": col,
            "text": _to_text(args[start + 2]) if len(args) > start + 2 else "",
        }
        if len(args) > start + 3 and isinstance(args[start + 3], str):
            cell["color"] = _resolve_color(args[start + 3], 0, theme)
        if len(args) > start + 4 and isinstance(args[start + 4], str):
            cell["bg"] = _resolve_color(args[start + 4], 0, theme)
        if len(args) > start + 5 and args[start + 5] in ("left", "center", "right"):
            cell["align"] = args[start + 5]
        if sz_val:
            cell["size"] = sz_val
        if len(args) > start + 7 and args[start + 7] is not None:
            cell["bold"] = bool(args[start + 7])
        pnl["cells"][key] = cell

    def _eval_builtin(fn: str, arg_exprs: List[Dict[str, Any]], call_id: int, locals_env: Dict[str, Any]) -> Any:
        args = [_eval_expr(a, locals_env) for a in arg_exprs]
        st = ta_states.setdefault(call_id, {})

        def _rec_arg(a_idx: int, val: Any) -> Any:
            arr = arg_hist.setdefault((call_id, a_idx), [None] * n)
            arr[cur_bar] = val
            return val

        def _arg_at(a_idx: int, offset: Any) -> Any:
            off_i = int(round(float(offset))) if _is_num(offset) else 0
            if off_i == 0:
                return _rec_arg(a_idx, args[a_idx] if a_idx < len(args) else None)
            if a_idx < len(arg_exprs) and arg_exprs[a_idx]["kind"] == "ident":
                return _resolve_ident(arg_exprs[a_idx]["name"], locals_env, off_i)
            arr = arg_hist.get((call_id, a_idx))
            idx = cur_bar - off_i
            return arr[idx] if arr is not None and 0 <= idx < n else None

        def _win(a_idx: int, length_val: Any) -> Optional[List[float]]:
            length = max(1, round(float(length_val or 1)))
            if cur_bar < length - 1:
                _arg_at(a_idx, 0)
                return None
            out_w: List[float] = []
            for k in range(length):
                v = _arg_at(a_idx, k)
                if not _is_num(v):
                    return None
                out_w.append(float(v))
            return out_w

        if fn in ("sma", "avg"):
            w = _win(0, args[1] if len(args) > 1 else 14)
            return sum(w) / len(w) if w else None

        if fn == "ema":
            length = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 14)))
            k_mul = 2.0 / (length + 1.0)
            v = args[0] if args else None
            if not _is_num(v):
                return st.get("val")
            if st.get("bar") != cur_bar:
                st["base"] = st.get("val")
                st["bar"] = cur_bar
            base = st.get("base")
            fv = float(v)
            st["val"] = fv if base is None else fv * k_mul + float(base) * (1.0 - k_mul)
            return st["val"]

        if fn == "smooth":
            length = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 14)))
            v = args[0] if args else None
            if not _is_num(v):
                return st.get("val")
            if st.get("bar") != cur_bar:
                st["prev_count"] = st.get("count", 0)
                st["prev_sum"] = st.get("sum", 0.0)
                st["prev_val"] = st.get("val")
                st["bar"] = cur_bar
            fv = float(v)
            c_count = int(st.get("prev_count", 0)) + 1
            if c_count < length:
                st["count"] = c_count
                st["sum"] = float(st.get("prev_sum", 0.0)) + fv
                st["val"] = None
            elif c_count == length:
                st["count"] = c_count
                st["sum"] = float(st.get("prev_sum", 0.0)) + fv
                st["val"] = st["sum"] / length
            else:
                st["count"] = c_count
                pv = float(st["prev_val"]) if _is_num(st.get("prev_val")) else fv
                st["val"] = fv * (1.0 / length) + pv * (1.0 - 1.0 / length)
            return st["val"]

        if fn == "wma":
            w = _win(0, args[1] if len(args) > 1 else 14)
            if not w:
                return None
            lw = len(w)
            return sum(w[i] * (lw - i) for i in range(lw)) / (lw * (lw + 1) / 2.0)

        if fn in ("hull", "hma"):
            length = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 14)))
            _arg_at(0, 0)
            src_arr = arg_hist.get((call_id, 0), [])
            if cur_bar < length - 1:
                return None
            sq_len = max(1, round(math.sqrt(length)))
            if cur_bar < length + sq_len - 2:
                return None

            def _wma_at(arr: List[Any], end_idx: int, ln: int) -> Optional[float]:
                if end_idx < ln - 1:
                    return None
                num = 0.0
                for k in range(ln):
                    vv = arr[end_idx - k] if end_idx - k < len(arr) else None
                    if not _is_num(vv):
                        return None
                    num += float(vv) * (ln - k)
                return num / (ln * (ln + 1) / 2.0)

            diff_vals: List[float] = []
            half_ln = max(1, length // 2)
            for j in range(cur_bar - sq_len + 1, cur_bar + 1):
                h_v = _wma_at(src_arr, j, half_ln)
                f_v = _wma_at(src_arr, j, length)
                if h_v is None or f_v is None:
                    return None
                diff_vals.append(2.0 * h_v - f_v)
            tot = sum(diff_vals[sq_len - 1 - k] * (sq_len - k) for k in range(sq_len))
            return tot / (sq_len * (sq_len + 1) / 2.0)

        if fn == "vwap":
            ts_ms = times[cur_bar] if times[cur_bar] > 1e11 else times[cur_bar] * 1000
            day = int(ts_ms // 86_400_000)
            if st.get("bar") != cur_bar:
                st["prev_day"] = st.get("day", -1)
                st["prev_pv"] = st.get("pv", 0.0)
                st["prev_v"] = st.get("v", 0.0)
                st["bar"] = cur_bar
            typ = (highs[cur_bar] + lows[cur_bar] + closes[cur_bar]) / 3.0
            vol = max(0.0, volumes[cur_bar])
            if st.get("prev_day") == day:
                st["day"] = day
                st["pv"] = float(st.get("prev_pv", 0.0)) + typ * vol
                st["v"] = float(st.get("prev_v", 0.0)) + vol
            else:
                st["day"] = day
                st["pv"] = typ * vol
                st["v"] = vol
            return st["pv"] / st["v"] if st["v"] > 0 else None

        if fn == "sum":
            w = _win(0, args[1] if len(args) > 1 else 14)
            return sum(w) if w else None

        if fn == "highest":
            w = _win(0, args[1] if len(args) > 1 else 14)
            return max(w) if w else None

        if fn == "lowest":
            w = _win(0, args[1] if len(args) > 1 else 14)
            return min(w) if w else None

        if fn == "stdev":
            w = _win(0, args[1] if len(args) > 1 else 14)
            if not w:
                return None
            m = sum(w) / len(w)
            return math.sqrt(sum((x - m) ** 2 for x in w) / len(w))

        if fn == "median_of":
            w = _win(0, args[1] if len(args) > 1 else 14)
            if not w:
                return None
            sw = sorted(w)
            mid = len(sw) // 2
            return sw[mid] if len(sw) % 2 else (sw[mid - 1] + sw[mid]) / 2.0

        if fn in ("since_high", "since_low"):
            w = _win(0, args[1] if len(args) > 1 else 14)
            if not w:
                return None
            target = max(w) if fn == "since_high" else min(w)
            return w.index(target)

        if fn == "prev":
            off = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 1)))
            _arg_at(0, 0)
            return _arg_at(0, off)

        if fn == "change":
            off = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 1)))
            a0 = _arg_at(0, 0)
            a1 = _arg_at(0, off)
            return (float(a0) - float(a1)) if _is_num(a0) and _is_num(a1) else None

        if fn in ("roc", "pct"):
            default_off = 1 if fn == "pct" else 9
            off = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else default_off)))
            a0 = _arg_at(0, 0)
            a1 = _arg_at(0, off)
            return ((float(a0) - float(a1)) / float(a1) * 100.0) if _is_num(a0) and _is_num(a1) and float(a1) != 0.0 else None

        if fn in ("crossup", "crossover"):
            a0, a1 = _arg_at(0, 0), _arg_at(0, 1)
            b0, b1 = _arg_at(1, 0), _arg_at(1, 1)
            return bool(_is_num(a0) and _is_num(a1) and _is_num(b0) and _is_num(b1) and float(a1) <= float(b1) and float(a0) > float(b0))

        if fn in ("crossdown", "crossunder"):
            a0, a1 = _arg_at(0, 0), _arg_at(0, 1)
            b0, b1 = _arg_at(1, 0), _arg_at(1, 1)
            return bool(_is_num(a0) and _is_num(a1) and _is_num(b0) and _is_num(b1) and float(a1) >= float(b1) and float(a0) < float(b0))

        if fn == "rising":
            ln = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 1)))
            v_cur = _arg_at(0, 0)
            if not _is_num(v_cur):
                return False
            for k in range(1, ln + 1):
                prv = _arg_at(0, k)
                if not _is_num(prv) or float(prv) >= float(v_cur):
                    return False
                v_cur = prv
            return True

        if fn == "falling":
            ln = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 1)))
            v_cur = _arg_at(0, 0)
            if not _is_num(v_cur):
                return False
            for k in range(1, ln + 1):
                prv = _arg_at(0, k)
                if not _is_num(prv) or float(prv) <= float(v_cur):
                    return False
                v_cur = prv
            return True

        if fn == "bars_since":
            if _is_truthy(args[0] if args else False):
                st["last"] = cur_bar
            return (cur_bar - st["last"]) if "last" in st else None

        if fn in ("either", "nz"):
            fb = args[1] if len(args) > 1 else 0.0
            v0 = args[0] if args else None
            return fb if (v0 is None or (isinstance(v0, float) and not math.isfinite(v0))) else v0

        if fn in ("na", "isna"):
            v0 = args[0] if args else None
            return v0 is None or (isinstance(v0, float) and not math.isfinite(v0))

        if fn == "rsi":
            ln = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 14)))
            _arg_at(0, 0)
            if cur_bar < ln:
                return None
            # Wilder smoothing: seed with simple average, then smooth over up to 5*ln prior bars
            depth = min(cur_bar, ln * 6)
            ag = al = 0.0
            seeded = 0
            for off in range(depth, 0, -1):
                c0, c1 = _arg_at(0, off - 1), _arg_at(0, off)
                if not _is_num(c0) or not _is_num(c1):
                    return None
                d = float(c0) - float(c1)
                g, l = (d if d > 0 else 0.0), (-d if d < 0 else 0.0)
                if seeded < ln:
                    ag += g / ln
                    al += l / ln
                    seeded += 1
                else:
                    ag = (ag * (ln - 1) + g) / ln
                    al = (al * (ln - 1) + l) / ln
            return 100.0 if al == 0.0 else 100.0 - 100.0 / (1.0 + ag / al)

        if fn == "true_range":
            tr = highs[cur_bar] - lows[cur_bar]
            if cur_bar == 0:
                return tr
            pc = closes[cur_bar - 1]
            return max(tr, abs(highs[cur_bar] - pc), abs(lows[cur_bar] - pc))

        if fn == "atr":
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 14)))
            if cur_bar < ln:
                return None
            total = 0.0
            for k in range(ln):
                j = cur_bar - k
                pc = closes[j - 1] if j > 0 else closes[0]
                total += max(highs[j] - lows[j], abs(highs[j] - pc), abs(lows[j] - pc))
            return total / ln

        if fn == "macd":
            f = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 12)))
            sl = max(1, round(float(args[2] if len(args) > 2 and _is_num(args[2]) else 26)))
            sg = max(1, round(float(args[3] if len(args) > 3 and _is_num(args[3]) else 9)))
            v = args[0] if args else None
            if not _is_num(v):
                return [None, None, None]
            if st.get("bar") != cur_bar:
                st["pef"] = st.get("ef")
                st["pes"] = st.get("es")
                st["pesg"] = st.get("esg")
                st["bar"] = cur_bar
            fv = float(v)
            kf, ks, ksg = 2.0 / (f + 1.0), 2.0 / (sl + 1.0), 2.0 / (sg + 1.0)
            st["ef"] = fv if st.get("pef") is None else fv * kf + st["pef"] * (1.0 - kf)
            st["es"] = fv if st.get("pes") is None else fv * ks + st["pes"] * (1.0 - ks)
            line = st["ef"] - st["es"]
            st["esg"] = line if st.get("pesg") is None else line * ksg + st["pesg"] * (1.0 - ksg)
            return [line, st["esg"], line - st["esg"]]

        if fn in ("bands", "bollinger", "bb"):
            ln = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 20)))
            mult = float(args[2] if len(args) > 2 and _is_num(args[2]) else 2.0)
            w = _win(0, ln)
            if not w:
                return [None, None, None]
            mid = sum(w) / ln
            sd = math.sqrt(sum((x - mid) ** 2 for x in w) / ln)
            return [mid + mult * sd, mid, mid - mult * sd]

        if fn == "stoch":
            kl = max(1, round(float(args[0] if len(args) > 0 and _is_num(args[0]) else 14)))
            sm = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 3)))
            dl = max(1, round(float(args[2] if len(args) > 2 and _is_num(args[2]) else 3)))
            if cur_bar < kl - 1:
                return [None, None]
            hh = max(highs[cur_bar - kl + 1 : cur_bar + 1])
            ll = min(lows[cur_bar - kl + 1 : cur_bar + 1])
            raw_k = 50.0 if hh == ll else (closes[cur_bar] - ll) / (hh - ll) * 100.0
            if st.get("bar") != cur_bar:
                st["prev_rk"] = list(st.get("rk", []))
                st["prev_darr"] = list(st.get("darr", []))
                st["bar"] = cur_bar
            rk_arr = (list(st.get("prev_rk", [])) + [raw_k])[-sm:]
            k_val = sum(rk_arr) / len(rk_arr) if len(rk_arr) == sm else None
            prev_darr = list(st.get("prev_darr", []))
            d_arr = (prev_darr + ([k_val] if k_val is not None else []))[-dl:]
            st["rk"] = rk_arr
            st["darr"] = d_arr
            d_val = (sum(d_arr) / len(d_arr)) if len(d_arr) == dl else None
            return [k_val, d_val]

        if fn == "momentum":
            if len(args) >= 2:
                ln = max(1, round(float(args[1] if _is_num(args[1]) else 10)))
                a0 = _arg_at(0, 0)
                a1 = _arg_at(0, ln)
                return (float(a0) - float(a1)) if _is_num(a0) and _is_num(a1) else None
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 10)))
            return (closes[cur_bar] - closes[cur_bar - ln]) if cur_bar >= ln else None

        if fn == "willr":
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 14)))
            if cur_bar < ln - 1:
                return None
            hh = max(highs[cur_bar - ln + 1 : cur_bar + 1])
            ll = min(lows[cur_bar - ln + 1 : cur_bar + 1])
            return -50.0 if hh == ll else (hh - closes[cur_bar]) / (hh - ll) * -100.0

        if fn == "obv":
            if cur_bar == 0:
                st["obv"] = 0.0
            elif closes[cur_bar] > closes[cur_bar - 1]:
                st["obv"] = st.get("obv", 0.0) + volumes[cur_bar]
            elif closes[cur_bar] < closes[cur_bar - 1]:
                st["obv"] = st.get("obv", 0.0) - volumes[cur_bar]
            return st.get("obv", 0.0)

        if fn == "adx":
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 14)))
            if cur_bar == 0:
                return [None, None, None]
            if st.get("bar") != cur_bar:
                st["p_tr"] = st.get("tr")
                st["p_plus"] = st.get("plus")
                st["p_minus"] = st.get("minus")
                st["p_dx"] = st.get("dx")
                st["bar"] = cur_bar
            pc = closes[cur_bar - 1]
            tr = max(highs[cur_bar] - lows[cur_bar], abs(highs[cur_bar] - pc), abs(lows[cur_bar] - pc))
            up = highs[cur_bar] - highs[cur_bar - 1]
            dn = lows[cur_bar - 1] - lows[cur_bar]
            pdm = up if (up > dn and up > 0) else 0.0
            mdm = dn if (dn > up and dn > 0) else 0.0
            alpha = 1.0 / ln
            st["tr"] = tr if st.get("p_tr") is None else st["p_tr"] * (1.0 - alpha) + tr * alpha
            st["plus"] = pdm if st.get("p_plus") is None else st["p_plus"] * (1.0 - alpha) + pdm * alpha
            st["minus"] = mdm if st.get("p_minus") is None else st["p_minus"] * (1.0 - alpha) + mdm * alpha
            p_di = (100.0 * st["plus"] / st["tr"]) if st["tr"] > 0 else 0.0
            m_di = (100.0 * st["minus"] / st["tr"]) if st["tr"] > 0 else 0.0
            dx = (100.0 * abs(p_di - m_di) / (p_di + m_di)) if (p_di + m_di) > 0 else 0.0
            st["dx"] = dx if st.get("p_dx") is None else st["p_dx"] * (1.0 - alpha) + dx * alpha
            return [None, p_di, m_di] if cur_bar < ln else [st["dx"], p_di, m_di]

        if fn == "cci":
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 20)))
            if cur_bar < ln - 1:
                return None
            tps = [(highs[j] + lows[j] + closes[j]) / 3.0 for j in range(cur_bar - ln + 1, cur_bar + 1)]
            m = sum(tps) / ln
            md = sum(abs(x - m) for x in tps) / ln
            return 0.0 if md == 0.0 else (tps[-1] - m) / (0.015 * md)

        if fn == "mfi":
            ln = max(1, round(float(args[0] if args and _is_num(args[0]) else 14)))
            if cur_bar < ln:
                return None
            pos_f, neg_f = 0.0, 0.0
            for j in range(cur_bar - ln + 1, cur_bar + 1):
                tp = (highs[j] + lows[j] + closes[j]) / 3.0
                pt = (highs[j - 1] + lows[j - 1] + closes[j - 1]) / 3.0
                flow = tp * volumes[j]
                if tp > pt:
                    pos_f += flow
                elif tp < pt:
                    neg_f += flow
            return 100.0 if neg_f == 0.0 else 100.0 - 100.0 / (1.0 + pos_f / neg_f)

        # Math
        if fn == "abs":
            return abs(float(args[0])) if args and _is_num(args[0]) else None
        if fn == "floor":
            return math.floor(float(args[0])) if args and _is_num(args[0]) else None
        if fn == "ceil":
            return math.ceil(float(args[0])) if args and _is_num(args[0]) else None
        if fn == "sqrt":
            return math.sqrt(float(args[0])) if args and _is_num(args[0]) and float(args[0]) >= 0 else None
        if fn == "log":
            return math.log(float(args[0])) if args and _is_num(args[0]) and float(args[0]) > 0 else None
        if fn == "exp":
            if not args or not _is_num(args[0]):
                return None
            x = float(args[0])
            if x > 709.0:
                return None
            try:
                res = math.exp(x)
                return res if math.isfinite(res) else None
            except OverflowError:
                return None
        if fn == "sign":
            return (1.0 if float(args[0]) > 0 else -1.0 if float(args[0]) < 0 else 0.0) if args and _is_num(args[0]) else None
        if fn == "pow":
            if len(args) <= 1 or not _is_num(args[0]) or not _is_num(args[1]):
                return None
            try:
                res = float(args[0]) ** float(args[1])
                return res if isinstance(res, float) and math.isfinite(res) else None
            except (OverflowError, ZeroDivisionError, ValueError):
                return None
        if fn == "round":
            if not args or not _is_num(args[0]):
                return None
            d = max(0, min(10, int(float(args[1])))) if len(args) > 1 and _is_num(args[1]) else 0
            return round(float(args[0]), d)
        if fn == "min":
            nums = [float(a) for a in args if _is_num(a)]
            return min(nums) if nums and len(nums) == len(args) else None
        if fn == "max":
            nums = [float(a) for a in args if _is_num(a)]
            return max(nums) if nums and len(nums) == len(args) else None
        if fn == "clamp":
            if len(args) >= 3 and _is_num(args[0]) and _is_num(args[1]) and _is_num(args[2]):
                return min(float(args[2]), max(float(args[1]), float(args[0])))
            return None
        if fn == "fade":
            return _hex_fade(_resolve_color(args[0], 0, theme), float(args[1])) if len(args) >= 2 and isinstance(args[0], str) and _is_num(args[1]) else (args[0] if args else None)
        if fn in ("to_text", "fmt"):
            return _to_text(args[0] if args else None, int(float(args[1])) if len(args) > 1 and _is_num(args[1]) else None)

        # Time & Symbol & HTF
        if fn in ("hour", "minute", "weekday", "monthday", "month", "year"):
            tz = float(args[0]) if args and _is_num(args[0]) else 0.0
            ms = (times[cur_bar] if times[cur_bar] > 1e11 else times[cur_bar] * 1000) + int(tz * 3_600_000)
            dt = datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc)
            if fn == "hour":
                return dt.hour
            if fn == "minute":
                return dt.minute
            if fn == "weekday":
                return dt.isoweekday()
            if fn == "monthday":
                return dt.day
            if fn == "month":
                return dt.month
            return dt.year

        if fn == "in_session":
            if len(args) < 2 or not _is_num(args[0]) or not _is_num(args[1]):
                return False
            tz = float(args[2]) if len(args) > 2 and _is_num(args[2]) else 0.0
            ms = (times[cur_bar] if times[cur_bar] > 1e11 else times[cur_bar] * 1000) + int(tz * 3_600_000)
            dt = datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc)
            now_m = dt.hour * 60 + dt.minute
            s_arg, e_arg = int(float(args[0])), int(float(args[1]))
            sm = (s_arg // 100) * 60 + (s_arg % 100)
            em = (e_arg // 100) * 60 + (e_arg % 100)
            return (sm <= now_m < em) if sm <= em else (now_m >= sm or now_m < em)

        if fn == "symbol":
            return symbol.upper()
        if fn == "symbol_has":
            return bool(args and isinstance(args[0], str) and args[0] and args[0].upper() in symbol.upper())
        if fn in ("bar_minutes", "tf_minutes"):
            step = _bar_step_ms()
            return step / 60_000.0 if step > 10000 else step / 60.0
        if fn == "timeframe":
            step = _bar_step_ms()
            mins = round(step / 60_000.0) if step > 10000 else max(1, round(step / 60.0))
            if mins >= 40000:
                return "1M"
            if mins >= 10080:
                return "1w"
            if mins >= 4320:
                return "3d"
            if mins >= 1440:
                return "1d"
            if mins >= 60 and mins % 60 == 0:
                return f"{mins // 60}h"
            return f"{max(1, mins)}m"
        if fn == "bar_time":
            return time_of_bar_index(float(args[0])) if args and _is_num(args[0]) else None
        if fn == "time_bar":
            return bar_of_time_ms(float(args[0])) if args and _is_num(args[0]) else None
        if fn == "bar_date":
            if not args or not _is_num(args[0]):
                return None
            t = time_of_bar_index(float(args[0]))
            tz = float(args[1]) if len(args) > 1 and _is_num(args[1]) else 0.0
            dt = datetime.fromtimestamp(((t if t > 1e11 else t * 1000) + int(tz * 3_600_000)) / 1000.0, tz=timezone.utc)
            daily = n > 1 and (times[-1] - times[-2]) >= 864e5
            return dt.strftime("%Y-%m-%d") if daily else dt.strftime("%Y-%m-%d %H:%M")

        if fn in ("high_between", "low_between"):
            if len(args) < 2 or not _is_num(args[0]) or not _is_num(args[1]):
                return None
            lo = max(0, min(round(float(args[0])), round(float(args[1]))))
            hi = min(n - 1, max(round(float(args[0])), round(float(args[1]))))
            if hi < lo:
                return None
            arr_hl = highs if fn == "high_between" else lows
            return max(arr_hl[lo : hi + 1]) if fn == "high_between" else min(arr_hl[lo : hi + 1])

        if fn == "htf":
            field = str(args[0] if args else "close").lower()
            if field not in ("open", "high", "low", "close", "volume"):
                field = "close"
            mins = max(1, round(float(args[1] if len(args) > 1 and _is_num(args[1]) else 60)))
            back = max(0, int(float(args[2]))) if len(args) > 2 and _is_num(args[2]) else 0
            ms_unit = mins * 60_000
            shift = 4 * 864e5 if ms_unit % (7 * 864e5) == 0 else 0
            buckets = st.setdefault("bk", [])
            upto = st.get("upto", -1)
            for j in range(upto + 1, cur_bar + 1):
                ts_ms = times[j] if times[j] > 1e11 else times[j] * 1000
                b_key = int((ts_ms - shift) // ms_unit)
                vol = volumes[j]
                if not buckets or buckets[-1]["k"] != b_key:
                    buckets.append({"k": b_key, "open": opens[j], "high": highs[j], "low": lows[j], "close": closes[j], "volume": vol})
                    if len(buckets) > 1000:
                        buckets.pop(0)
                else:
                    buckets[-1]["high"] = max(buckets[-1]["high"], highs[j])
                    buckets[-1]["low"] = min(buckets[-1]["low"], lows[j])
                    buckets[-1]["close"] = closes[j]
                    buckets[-1]["volume"] = buckets[-1].get("volume", 0.0) + vol
            st["upto"] = cur_bar
            target_idx = len(buckets) - 1 - back
            return buckets[target_idx][field] if 0 <= target_idx < len(buckets) else None

        if fn == "other":
            sym_key = _normalize_other_sym(args[0] if args else "")
            field = str(args[1] if len(args) > 1 else "close").lower()
            back = max(0, int(float(args[2]))) if len(args) > 2 and _is_num(args[2]) else 0
            entry = other_aligned.get(sym_key)
            if not entry:
                return None
            b_times, b_bars = entry
            pos_i = bisect_right(b_times, times[cur_bar]) - 1 - back
            if pos_i < 0 or pos_i >= len(b_bars):
                return None
            return float(b_bars[pos_i].get(field, b_bars[pos_i].get("close", 0.0)))

        # Astronomy
        if fn == "moon_phase":
            t_arg = float(args[0]) if args and _is_num(args[0]) and float(args[0]) > 0 else times[cur_bar]
            return round(moon_phase_at(t_arg), 4)
        if fn == "next_moon":
            if len(args) < 2 or not _is_num(args[1]):
                return None
            t_arg = float(args[0]) if _is_num(args[0]) and float(args[0]) > 0 else times[cur_bar]
            return next_moon_at(t_arg, float(args[1]))
        if fn == "planet":
            body = _resolve_astro_body(str(args[0] if args else "sun"))
            t_arg = float(args[1]) if len(args) > 1 and _is_num(args[1]) and float(args[1]) > 0 else times[cur_bar]
            hel = bool(args[2] is True) if len(args) > 2 else False
            return round(planet_longitude(body, t_arg, hel), 4)
        if fn == "retrograde":
            body = _resolve_astro_body(str(args[0] if args else "mercury"))
            t_arg = float(args[1]) if len(args) > 1 and _is_num(args[1]) and float(args[1]) > 0 else times[cur_bar]
            return is_retrograde_at(body, t_arg)

        # Lists
        if fn == "list":
            return list(args)[:MAX_LIST]
        if fn == "push":
            if isinstance(args[0] if args else None, list) and len(args[0]) < MAX_LIST:
                args[0].append(args[1] if len(args) > 1 else None)
                return len(args[0])
            return len(args[0]) if args and isinstance(args[0], list) else 0
        if fn == "push_front":
            if isinstance(args[0] if args else None, list) and len(args[0]) < MAX_LIST:
                args[0].insert(0, args[1] if len(args) > 1 else None)
                return len(args[0])
            return 0
        if fn == "pop":
            return args[0].pop() if args and isinstance(args[0], list) and args[0] else None
        if fn == "pop_front":
            return args[0].pop(0) if args and isinstance(args[0], list) and args[0] else None
        if fn == "clear":
            if args and isinstance(args[0], list):
                args[0].clear()
            return 0
        if fn == "len":
            return len(args[0]) if args and isinstance(args[0], list) else 0
        if fn == "get":
            if len(args) > 1 and isinstance(args[0], list) and _is_num(args[1]):
                idx = int(float(args[1]))
                if idx < 0:
                    idx += len(args[0])
                return args[0][idx] if 0 <= idx < len(args[0]) else None
            return None
        if fn == "put":
            if len(args) > 2 and isinstance(args[0], list) and _is_num(args[1]):
                idx = int(float(args[1]))
                if 0 <= idx < len(args[0]):
                    args[0][idx] = args[2]
            return len(args[0]) if args and isinstance(args[0], list) else 0
        if fn == "remove":
            if len(args) > 1 and isinstance(args[0], list) and _is_num(args[1]):
                idx = int(float(args[1]))
                if 0 <= idx < len(args[0]):
                    return args[0].pop(idx)
            return None
        if fn == "list_max":
            nums = [float(x) for x in (args[0] if args and isinstance(args[0], list) else []) if _is_num(x)]
            return max(nums) if nums else None
        if fn == "list_min":
            nums = [float(x) for x in (args[0] if args and isinstance(args[0], list) else []) if _is_num(x)]
            return min(nums) if nums else None
        if fn == "list_sum":
            return sum(float(x) for x in (args[0] if args and isinstance(args[0], list) else []) if _is_num(x))

        # Drawing objects
        if fn == "new_line":
            return _add_drawing_obj({
                "type": "line",
                "x1": round(float(args[0] if len(args) > 0 and _is_num(args[0]) else cur_bar)),
                "y1": float(args[1] if len(args) > 1 and _is_num(args[1]) else 0.0),
                "x2": round(float(args[2] if len(args) > 2 and _is_num(args[2]) else cur_bar)),
                "y2": float(args[3] if len(args) > 3 and _is_num(args[3]) else 0.0),
                "color": _resolve_color(args[4] if len(args) > 4 else None, 0, theme),
                "width": max(1, min(4, round(float(args[5])))) if len(args) > 5 and _is_num(args[5]) else 1,
                "style": args[6] if len(args) > 6 and args[6] in ("dashed", "dotted") else "solid",
                "extend": args[7] if len(args) > 7 and args[7] in ("right", "left", "both") else "none",
            })
        if fn == "new_box":
            col = _resolve_color(args[4] if len(args) > 4 else None, 0, theme)
            return _add_drawing_obj({
                "type": "box",
                "x1": round(float(args[0] if len(args) > 0 and _is_num(args[0]) else cur_bar)),
                "y1": float(args[1] if len(args) > 1 and _is_num(args[1]) else 0.0),
                "x2": round(float(args[2] if len(args) > 2 and _is_num(args[2]) else cur_bar)),
                "y2": float(args[3] if len(args) > 3 and _is_num(args[3]) else 0.0),
                "color": col,
                "fill": _resolve_color(args[5], 0, theme) if len(args) > 5 and isinstance(args[5], str) else _hex_fade(col, 0.2),
                "width": 1,
                "style": "solid",
                "extend": "none",
                **({"text": _to_text(args[6])} if len(args) > 6 and args[6] is not None else {}),
            })
        if fn == "new_label":
            bx = round(float(args[0] if len(args) > 0 and _is_num(args[0]) else cur_bar))
            by = float(args[1] if len(args) > 1 and _is_num(args[1]) else 0.0)
            return _add_drawing_obj({
                "type": "label",
                "x1": bx, "y1": by, "x2": bx, "y2": by,
                "text": _to_text(args[2] if len(args) > 2 else ""),
                "color": "#00000000" if len(args) > 3 and args[3] is None else _resolve_color(args[3] if len(args) > 3 else None, 0, theme),
                "where": args[4] if len(args) > 4 and isinstance(args[4], str) else "center",
                **({"textColor": _resolve_color(args[5], 1, theme)} if len(args) > 5 and isinstance(args[5], str) else {}),
                **({"size": args[6]} if len(args) > 6 and isinstance(args[6], str) else {}),
                "width": 1, "style": "solid", "extend": "none",
            })
        if fn == "vline":
            bx = round(float(args[0] if len(args) > 0 and _is_num(args[0]) else cur_bar))
            return _add_drawing_obj({
                "type": "vline", "x1": bx, "y1": 0.0, "x2": bx, "y2": 0.0,
                **({"text": _to_text(args[1])} if len(args) > 1 and args[1] is not None else {}),
                "color": _resolve_color(args[2] if len(args) > 2 else None, 0, theme),
                "style": args[3] if len(args) > 3 and args[3] in ("dashed", "dotted") else "solid",
                "width": max(1, min(4, round(float(args[4])))) if len(args) > 4 and _is_num(args[4]) else 1,
                "extend": "both",
            })
        if fn == "hline":
            y_v = float(args[0] if len(args) > 0 and _is_num(args[0]) else 0.0)
            fb = round(float(args[5])) if len(args) > 5 and _is_num(args[5]) else None
            return _add_drawing_obj({
                "type": "hline", "x1": fb or 0, "y1": y_v, "x2": fb or 0, "y2": y_v,
                **({"text": _to_text(args[1])} if len(args) > 1 and args[1] is not None else {}),
                "color": _resolve_color(args[2] if len(args) > 2 else None, 0, theme),
                "style": args[3] if len(args) > 3 and args[3] in ("dashed", "dotted") else "solid",
                "width": max(1, min(4, round(float(args[4])))) if len(args) > 4 and _is_num(args[4]) else 1,
                "extend": "both" if fb is None else "right",
            })
        if fn == "new_circle":
            col = _resolve_color(args[4] if len(args) > 4 else None, 0, theme)
            return _add_drawing_obj({
                "type": "circle",
                "x1": round(float(args[0] if len(args) > 0 and _is_num(args[0]) else cur_bar)),
                "y1": float(args[1] if len(args) > 1 and _is_num(args[1]) else 0.0),
                "x2": round(float(args[2] if len(args) > 2 and _is_num(args[2]) else cur_bar)),
                "y2": float(args[3] if len(args) > 3 and _is_num(args[3]) else 0.0),
                "color": col,
                **({"fill": _resolve_color(args[5], 0, theme)} if len(args) > 5 and isinstance(args[5], str) else {}),
                "width": 1, "style": "solid", "extend": "none",
            })
        if fn == "move":
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            if not obj:
                return None
            if len(args) > 1 and _is_num(args[1]):
                obj["x1"] = round(float(args[1]))
                obj["t1"] = time_of_bar_index(obj["x1"])
            if len(args) > 2 and _is_num(args[2]):
                obj["y1"] = float(args[2])
            if len(args) >= 5:
                if _is_num(args[3]):
                    obj["x2"] = round(float(args[3]))
                    obj["t2"] = time_of_bar_index(obj["x2"])
                if _is_num(args[4]):
                    obj["y2"] = float(args[4])
            return obj["id"]
        if fn == "stretch":
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            if obj and len(args) > 1 and _is_num(args[1]):
                obj["x2"] = round(float(args[1]))
                obj["t2"] = time_of_bar_index(obj["x2"])
                return obj["id"]
            return None
        if fn == "retext":
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            if obj and len(args) > 1:
                obj["text"] = _to_text(args[1])
                return obj["id"]
            return None
        if fn == "recolor":
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            if obj and len(args) > 1 and isinstance(args[1], str):
                obj["color"] = _resolve_color(args[1], 0, theme)
            if obj and len(args) > 2 and isinstance(args[2], str):
                obj["fill"] = _resolve_color(args[2], 0, theme)
            return obj["id"] if obj else None
        if fn == "restyle":
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            if obj:
                if len(args) > 1:
                    if _is_num(args[1]):
                        obj["width"] = max(1, min(4, round(float(args[1]))))
                    elif args[1] in ("solid", "dashed", "dotted"):
                        obj["style"] = args[1]
                if len(args) > 2:
                    if args[2] in ("solid", "dashed", "dotted"):
                        obj["style"] = args[2]
                    elif _is_num(args[2]):
                        obj["width"] = max(1, min(4, round(float(args[2]))))
                if len(args) > 3 and args[3] in ("none", "right", "left", "both"):
                    obj["extend"] = args[3]
                if len(args) > 4 and isinstance(args[4], str):
                    obj["size"] = args[4]
                return obj["id"]
            return None
        if fn == "erase":
            target_arg = args[0] if args else None
            if isinstance(target_arg, list):
                for item in target_arg:
                    if _is_num(item):
                        oid = round(float(item))
                        ob = objects_map.pop(oid, None)
                        if ob and oid in per_type_ids[ob["type"]]:
                            per_type_ids[ob["type"]].remove(oid)
                target_arg.clear()
                return None
            oid = round(float(target_arg)) if _is_num(target_arg) else None
            if oid is not None and oid in objects_map:
                ob = objects_map.pop(oid)
                if oid in per_type_ids[ob["type"]]:
                    per_type_ids[ob["type"]].remove(oid)
            return None
        if fn == "erase_all":
            type_arg = str(args[0]).strip().lower() if args and isinstance(args[0], str) else ""
            ar_type_map = {
                "خط": "line",
                "صندوق": "box",
                "لافتة": "label",
                "خط_رأسي": "vline",
                "خط_أفقي": "hline",
                "دائرة": "circle",
            }
            target_type = ar_type_map.get(type_arg, type_arg)
            if target_type in per_type_ids:
                for oid in list(per_type_ids[target_type]):
                    objects_map.pop(oid, None)
                per_type_ids[target_type].clear()
            else:
                objects_map.clear()
                for q in per_type_ids.values():
                    q.clear()
            return 0
        if fn == "exists":
            return round(float(args[0])) in objects_map if args and _is_num(args[0]) else False
        if fn in ("x1_of", "y1_of", "x2_of", "y2_of"):
            obj = objects_map.get(round(float(args[0]))) if args and _is_num(args[0]) else None
            return obj.get(fn[:2]) if obj else None

        # Multi-panel HUD (0-indexed panels & cells matching TS MersadScript evaluator)
        if fn == "panel":
            if args and isinstance(args[0], str):
                panel_states[0]["where"] = args[0]
            if len(args) > 1 and isinstance(args[1], str):
                panel_states[0]["size"] = args[1]
            return 0
        if fn == "new_panel":
            where = args[0] if args and isinstance(args[0], str) else "top_right"
            size = args[1] if len(args) > 1 and isinstance(args[1], str) else None
            if _is_num(st.get("id")) and 0 <= int(st["id"]) < len(panel_states):
                pnl = panel_states[int(st["id"])]
                pnl["where"] = where
                if size:
                    pnl["size"] = size
                return st["id"]
            if len(panel_states) >= MAX_PANELS:
                return 0
            pid = len(panel_states)
            panel_states.append({"id": pid, "where": where, "size": size, "frame": None, "border": None, "cells": {}, "merges": {}})
            st["id"] = pid
            return pid
        if fn == "cell":
            _write_panel_cell(0, args, 0)
            return None
        if fn == "cell_in":
            _write_panel_cell(args[0] if args else 0, args, 1)
            return None
        if fn == "cell_style":
            p_idx = int(float(args[0])) if args and _is_num(args[0]) else 0
            if 0 <= p_idx < len(panel_states) and len(args) >= 3:
                r_k, c_k = int(float(args[1])), int(float(args[2]))
                key = f"{r_k}:{c_k}"
                cell = panel_states[p_idx]["cells"].setdefault(key, {"row": r_k, "col": c_k, "text": ""})
                if len(args) > 3 and args[3] in ("left", "center", "right"):
                    cell["align"] = args[3]
                if len(args) > 4 and isinstance(args[4], str):
                    cell["size"] = args[4]
                if len(args) > 5 and args[5] is not None:
                    cell["bold"] = bool(args[5])
            return None
        if fn == "merge_cells":
            p_idx = int(float(args[0])) if args and _is_num(args[0]) else 0
            if 0 <= p_idx < len(panel_states) and len(args) >= 5:
                r1, c1 = int(float(args[1])), int(float(args[2]))
                r2, c2 = int(float(args[3])), int(float(args[4]))
                rows_s, cols_s = abs(r2 - r1) + 1, abs(c2 - c1) + 1
                if rows_s * cols_s > 1:
                    panel_states[p_idx]["merges"][f"{min(r1, r2)}:{min(c1, c2)}"] = (rows_s, cols_s)
            return None
        if fn == "panel_frame":
            p_idx = int(float(args[0])) if args and _is_num(args[0]) else 0
            if 0 <= p_idx < len(panel_states):
                if len(args) > 1 and (isinstance(args[1], str) or (len(args) > 2 and _is_num(args[2]))):
                    w_f = max(0, min(6, round(float(args[2])))) if len(args) > 2 and _is_num(args[2]) else 1
                    col_f = _resolve_color(args[1], 0, theme) if isinstance(args[1], str) else None
                    panel_states[p_idx]["frame"] = {"color": col_f, "width": w_f}
                if len(args) > 3 and (isinstance(args[3], str) or (len(args) > 4 and _is_num(args[4]))):
                    w_b = max(0, min(4, round(float(args[4])))) if len(args) > 4 and _is_num(args[4]) else 1
                    col_b = _resolve_color(args[3], 0, theme) if isinstance(args[3], str) else None
                    panel_states[p_idx]["border"] = {"color": col_b, "width": w_b}
            return None
        if fn == "panel_clear":
            p_idx = int(float(args[0])) if args and _is_num(args[0]) else 0
            if 0 <= p_idx < len(panel_states):
                panel_states[p_idx]["cells"].clear()
                panel_states[p_idx]["merges"].clear()
            return None

        # User functions
        uf = user_fns.get(fn)
        if uf is None:
            raise ValueError(f'Unknown function "{fn}"')
        nonlocal call_depth
        if call_depth >= MAX_CALL_DEPTH:
            raise RecursionError("Max function recursion depth exceeded")
        fn_locals: Dict[str, Any] = {}
        for idx_p, pname in enumerate(uf["params"]):
            fn_locals[pname] = args[idx_p] if idx_p < len(args) else None
        for ln in uf["lets"]:
            fn_locals.setdefault(ln, None)
        call_depth += 1
        try:
            _exec_block(uf["body"], fn_locals)
        except _ReturnSignal as ret:
            return ret.value
        finally:
            call_depth -= 1
        return None

    def _eval_expr(expr: Dict[str, Any], locals_env: Dict[str, Any]) -> Any:
        _check_budget()
        k = expr["kind"]
        if k == "literal":
            return expr["value"]
        if k == "ident":
            return _resolve_ident(expr["name"], locals_env, 0)
        if k == "unary":
            v = _eval_expr(expr["operand"], locals_env)
            if expr["op"] == "NEG":
                return -float(v) if _is_num(v) else None
            return not _is_truthy(v)
        if k == "ternary":
            return _eval_expr(expr["thenExpr"], locals_env) if _is_truthy(_eval_expr(expr["condition"], locals_env)) else _eval_expr(expr["elseExpr"], locals_env)
        if k == "index":
            target = expr["target"]
            off_v = _eval_expr(expr["offset"], locals_env)
            if not _is_num(off_v):
                return None
            off = int(float(off_v))
            if target["kind"] == "ident" and target["name"] in locals_env and isinstance(locals_env[target["name"]], list):
                lst = locals_env[target["name"]]
                idx = off if off >= 0 else len(lst) + off
                return lst[idx] if 0 <= idx < len(lst) else None
            if target["kind"] == "ident" and target["name"] in keep_val and isinstance(keep_val[target["name"]], list):
                lst = keep_val[target["name"]]
                idx = off if off >= 0 else len(lst) + off
                return lst[idx] if 0 <= idx < len(lst) else None
            if target["kind"] == "ident":
                return _resolve_ident(target["name"], locals_env, max(0, off))
            cid = id(expr)
            arr = arg_hist.setdefault((cid, 0), [None] * n)
            cur_val = _eval_expr(target, locals_env)
            arr[cur_bar] = cur_val
            idx = cur_bar - max(0, off)
            return arr[idx] if 0 <= idx < n else None
        if k == "call":
            return _eval_builtin(expr["name"], expr["args"], id(expr), locals_env)
        if k == "binary":
            op = expr["op"]
            if op == "AND":
                return False if not _is_truthy(_eval_expr(expr["left"], locals_env)) else _is_truthy(_eval_expr(expr["right"], locals_env))
            if op == "OR":
                return True if _is_truthy(_eval_expr(expr["left"], locals_env)) else _is_truthy(_eval_expr(expr["right"], locals_env))
            lval = _eval_expr(expr["left"], locals_env)
            rval = _eval_expr(expr["right"], locals_env)
            if op in ("EQEQ", "NOTEQ"):
                if lval is None or rval is None:
                    return False
                if isinstance(lval, bool) != isinstance(rval, bool):
                    return op == "NOTEQ"
                return (lval == rval) if op == "EQEQ" else (lval != rval)
            if op == "PLUS" and (isinstance(lval, str) or isinstance(rval, str)):
                joined = _to_text(lval) + _to_text(rval)
                if len(joined) > MAX_STRING_LEN:
                    raise ValueError(f"String concatenation exceeds maximum length of {MAX_STRING_LEN} characters")
                return joined
            if not _is_num(lval) or not _is_num(rval):
                return None if op in ("PLUS", "MINUS", "STAR", "SLASH", "MOD", "CARET") else False
            lf, rf = float(lval), float(rval)
            if op == "PLUS":
                return lf + rf
            if op == "MINUS":
                return lf - rf
            if op == "STAR":
                return lf * rf
            if op == "SLASH":
                return None if rf == 0.0 else lf / rf
            if op == "MOD":
                return None if rf == 0.0 else lf % rf
            if op == "CARET":
                try:
                    res = lf ** rf
                except (OverflowError, ZeroDivisionError, ValueError):
                    return None
                return res if isinstance(res, float) and math.isfinite(res) else None
            if op == "GT":
                return lf > rf
            if op == "LT":
                return lf < rf
            if op == "GTE":
                return lf >= rf
            if op == "LTE":
                return lf <= rf
        return None

    def _exec_block(stmts: List[Dict[str, Any]], locals_env: Dict[str, Any]) -> None:
        nonlocal pending_order, pending_stop, pending_target, has_any_order
        for s in stmts:
            _check_budget()
            sk = s["kind"]
            if sk == "let":
                val = _eval_expr(s["expr"], locals_env)
                names = s.get("names")
                if names:
                    seq_vals = val if isinstance(val, (list, tuple)) else []
                    for idx_n, nm in enumerate(names):
                        v_i = seq_vals[idx_n] if idx_n < len(seq_vals) else None
                        if nm in locals_env:
                            locals_env[nm] = v_i
                        else:
                            let_hist.setdefault(nm, [None] * n)[cur_bar] = v_i
                else:
                    nm = s["name"]
                    if nm in locals_env:
                        locals_env[nm] = val
                    elif s.get("persist") or nm in keep_hist:
                        keep_val[nm] = val
                        keep_init[nm] = True
                        keep_hist.setdefault(nm, [None] * n)[cur_bar] = val
                    else:
                        let_hist.setdefault(nm, [None] * n)[cur_bar] = val
            elif sk == "keep":
                nm = s["name"]
                if not keep_init.get(nm, False):
                    keep_val[nm] = _eval_expr(s["expr"], locals_env)
                    keep_init[nm] = True
                keep_hist[nm][cur_bar] = keep_val[nm]
            elif sk == "draw":
                slot_idx = s.get("_slot")
                if slot_idx is None:
                    slot_idx = len(draw_slots)
                    s["_slot"] = slot_idx
                    draw_slots.append({
                        "name": s["name"],
                        "color": _resolve_color(None, slot_idx, theme),
                        "width": s.get("width") or 2,
                        "style": s.get("style") or ("histogram" if s.get("drawStyle") == "columns" else "solid"),
                        "drawStyle": s.get("drawStyle") or "line",
                        "values": [None] * n,
                        "colors": [None] * n,
                    })
                v = _eval_expr(s["expr"], locals_env)
                slot = draw_slots[slot_idx]
                slot["values"][cur_bar] = float(v) if _is_num(v) else None
                if s.get("colorExpr") is not None:
                    c_val = _resolve_color(_eval_expr(s["colorExpr"], locals_env), slot_idx, theme)
                    slot["color"] = c_val
                    slot["colors"][cur_bar] = c_val
            elif sk == "level":
                lv_idx = id(s)
                v = _eval_expr(s["expr"], locals_env)
                if _is_num(v):
                    col = _resolve_color(_eval_expr(s["colorExpr"], locals_env), 0, theme) if s.get("colorExpr") else "#94a3b8"
                    levels_map[lv_idx] = {"value": float(v), "color": col, "dashed": bool(s.get("dashed", False)), **({"name": s["name"]} if s.get("name") else {})}
            elif sk == "mark":
                if len(markers) < MAX_MARKS:
                    col = _resolve_color(_eval_expr(s["colorExpr"], locals_env), 0, theme) if s.get("colorExpr") else ("#22c55e" if s["position"] == "below" else "#ef4444")
                    markers.append({
                        "time": times[cur_bar],
                        "price": float(highs[cur_bar] if s["position"] == "above" else lows[cur_bar]),
                        "symbol": s["symbol"],
                        "color": col,
                        "position": s["position"],
                    })
            elif sk == "paint":
                col = _resolve_color(_eval_expr(s["colorExpr"], locals_env), 0, theme)
                paint_map[cur_bar] = col
            elif sk == "table":
                v = _eval_expr(s["expr"], locals_env)
                col = _resolve_color(_eval_expr(s["colorExpr"], locals_env), 0, theme) if s.get("colorExpr") else "#e2e8f0"
                table_slots[s["label"]] = {"name": s["label"], "value": _to_text(v), "color": col}
            elif sk == "alert":
                if cur_bar == n - 1:
                    tpl = s["template"]
                    dt_str = datetime.fromtimestamp(times[cur_bar] / 1000.0, tz=timezone.utc).strftime("%Y-%m-%d %H:%M")
                    tpl = (
                        tpl.replace("{close}", str(round(closes[cur_bar], 6)))
                        .replace("{open}", str(round(opens[cur_bar], 6)))
                        .replace("{high}", str(round(highs[cur_bar], 6)))
                        .replace("{low}", str(round(lows[cur_bar], 6)))
                        .replace("{volume}", str(round(volumes[cur_bar], 2)))
                        .replace("{time}", dt_str)
                    )
                    def _interp_alert_var(m: re.Match) -> str:
                        nm = m.group(1).strip()
                        known = (
                            nm in locals_env
                            or nm in resolved_inputs
                            or nm in keep_hist
                            or nm in let_hist
                            or _resolve_series_builtin(nm, cur_bar) != "__UNSET__"
                        )
                        if not known:
                            return m.group(0)
                        val = _resolve_ident(nm, locals_env, 0)
                        return _to_text(val)
                    tpl = re.sub(r"\{([^{}]+)\}", _interp_alert_var, tpl)
                    alerts.append({"time": times[cur_bar], "price": float(closes[cur_bar]), "message": tpl})
            elif sk in ("buy", "sell"):
                has_any_order = True
                if sk == "sell" and not allow_shorts and qty <= 0:
                    continue
                sz = default_size_pct
                if s.get("sizeExpr") is not None:
                    sv = _eval_expr(s["sizeExpr"], locals_env)
                    if _is_num(sv):
                        sz = float(sv)
                pending_order = (sk, sz)
            elif sk == "close_pos":
                has_any_order = True
                pending_order = ("close", 0.0)
            elif sk == "stop":
                v = _eval_expr(s["expr"], locals_env)
                pending_stop = float(v) if _is_num(v) else None
            elif sk == "target":
                v = _eval_expr(s["expr"], locals_env)
                pending_target = float(v) if _is_num(v) else None
            elif sk == "if":
                if _is_truthy(_eval_expr(s["condition"], locals_env)):
                    _exec_block(s["body"], locals_env)
                elif s.get("elseBody"):
                    _exec_block(s["elseBody"], locals_env)
            elif sk == "while":
                iters = 0
                while _is_truthy(_eval_expr(s["condition"], locals_env)):
                    iters += 1
                    if iters > 2000:
                        raise ValueError("While loop exceeded maximum 2000 iterations per bar")
                    try:
                        _exec_block(s["body"], locals_env)
                    except _ContinueSignal:
                        continue
                    except _BreakSignal:
                        break
            elif sk == "for":
                sv = _eval_expr(s["start"], locals_env)
                ev = _eval_expr(s["end"], locals_env)
                if not _is_num(sv) or not _is_num(ev):
                    continue
                step_v = 1.0 if float(sv) <= float(ev) else -1.0
                if s.get("step") is not None:
                    stp = _eval_expr(s["step"], locals_env)
                    if _is_num(stp) and float(stp) != 0.0:
                        step_v = float(stp)
                i_v = float(sv)
                ef = float(ev)
                iters = 0
                while (i_v <= ef) if step_v > 0 else (i_v >= ef):
                    iters += 1
                    if iters > 2000:
                        raise ValueError("For loop exceeded maximum 2000 iterations per bar")
                    locals_env[s["var"]] = i_v
                    try:
                        _exec_block(s["body"], locals_env)
                    except _ContinueSignal:
                        pass
                    except _BreakSignal:
                        break
                    i_v += step_v
            elif sk == "repeat":
                cv = _eval_expr(s["count"], locals_env)
                cnt = max(0, min(2000, math.floor(float(cv)))) if _is_num(cv) else 0
                for _ in range(cnt):
                    try:
                        _exec_block(s["body"], locals_env)
                    except _ContinueSignal:
                        continue
                    except _BreakSignal:
                        break
            elif sk == "break":
                raise _BreakSignal()
            elif sk == "continue":
                raise _ContinueSignal()
            elif sk == "return":
                raise _ReturnSignal(_eval_expr(s["expr"], locals_env) if s.get("expr") else None)
            elif sk == "expr":
                _eval_expr(s["expr"], locals_env)

    # Bar-by-bar execution loop
    for b in range(n):
        cur_bar = b
        _check_budget()

        # 1. Fill pending order at current bar's open
        if pending_order is not None:
            o_side, o_sz = pending_order
            px_open = opens[b]
            if o_side == "close":
                _close_pos(px_open, b, "exit")
            elif o_side == "buy":
                if qty < 0:
                    _close_pos(px_open, b, "signal")
                if qty == 0:
                    _open_pos("buy", px_open, b, o_sz)
            elif o_side == "sell":
                if qty > 0:
                    _close_pos(px_open, b, "signal")
                if qty == 0 and allow_shorts:
                    _open_pos("sell", px_open, b, o_sz)
            pending_order = None

        if pending_stop is not None:
            stop_level = pending_stop
            pending_stop = None
        if pending_target is not None:
            target_level = pending_target
            pending_target = None

        # 2. Intrabar stop / target check (stop wins if both hit)
        if qty > 0:
            if stop_level is not None and lows[b] <= stop_level:
                _close_pos(stop_level, b, "stop")
            elif target_level is not None and highs[b] >= target_level:
                _close_pos(target_level, b, "target")
        elif qty < 0:
            if stop_level is not None and highs[b] >= stop_level:
                _close_pos(stop_level, b, "stop")
            elif target_level is not None and lows[b] <= target_level:
                _close_pos(target_level, b, "target")

        # 3. Execute script statements on bar b
        _exec_block(ast["statements"], {})
        for kn in keeps:
            keep_hist[kn][b] = keep_val[kn]
        if has_any_order:
            equity_curve.append(round(_cur_equity(closes[b]), 2))

    # Build normalized series output
    series_out: List[Dict[str, Any]] = []
    for sl in draw_slots:
        item: Dict[str, Any] = {
            "name": sl["name"],
            "color": sl["color"],
            "width": sl["width"],
            "style": sl["style"],
            "drawStyle": sl["drawStyle"],
            "values": sl["values"],
        }
        if any(c is not None for c in sl["colors"]):
            item["colors"] = sl["colors"]
        series_out.append(item)

    strategy_out: Optional[Dict[str, Any]] = None
    if has_any_order:
        if qty != 0 and n > 0:
            _close_pos(closes[-1], n - 1, "end")
        peak = init_cap
        max_dd = 0.0
        for eq in equity_curve:
            if eq > peak:
                peak = eq
            if peak > 0:
                dd = (peak - eq) / peak * 100.0
                if dd > max_dd:
                    max_dd = dd
        final_eq = _cur_equity(closes[-1]) if n > 0 else init_cap
        wins = [tr for tr in trades if tr["pnl"] > 0]
        losses_tr = [tr for tr in trades if tr["pnl"] < 0]
        gross_win = sum(tr["pnl"] for tr in wins)
        gross_loss = abs(sum(tr["pnl"] for tr in losses_tr))
        avg_win = (gross_win / len(wins)) if wins else 0.0
        avg_loss = -(gross_loss / len(losses_tr)) if losses_tr else 0.0
        wr_frac = (len(wins) / len(trades)) if trades else 0.0
        expectancy = wr_frac * avg_win + (1.0 - wr_frac) * avg_loss
        longs = [tr for tr in trades if tr["side"] == "buy"]
        shorts = [tr for tr in trades if tr["side"] == "sell"]
        long_wins = sum(1 for tr in longs if tr["pnl"] > 0)
        short_wins = sum(1 for tr in shorts if tr["pnl"] > 0)
        rets = [float(tr["pnlPct"]) for tr in trades]
        mean_ret = (sum(rets) / len(rets)) if rets else 0.0
        var_ret = (
            sum((r - mean_ret) ** 2 for r in rets) / (len(rets) - 1)
            if len(rets) > 1
            else 0.0
        )
        std_ret = math.sqrt(var_ret)
        sharpe = (mean_ret / std_ret) * math.sqrt(len(rets)) if std_ret > 1e-9 else 0.0
        strategy_out = {
            "totalTrades": len(trades),
            "winRate": round((len(wins) / len(trades)) * 100.0, 2) if trades else 0.0,
            "netProfit": round(final_eq - init_cap, 2),
            "netProfitPct": round(((final_eq - init_cap) / init_cap) * 100.0, 2) if init_cap > 0 else 0.0,
            "maxDrawdownPct": round(max_dd, 2),
            "profitFactor": round(gross_win / gross_loss, 2) if gross_loss > 0 else (round(gross_win, 2) if gross_win > 0 else 0.0),
            "sharpeRatio": round(sharpe, 2),
            "expectancy": round(expectancy, 2),
            "avgWin": round(avg_win, 2),
            "avgLoss": round(avg_loss, 2),
            "longTrades": len(longs),
            "longWinRate": round((long_wins / len(longs)) * 100.0, 1) if longs else 0.0,
            "shortTrades": len(shorts),
            "shortWinRate": round((short_wins / len(shorts)) * 100.0, 1) if shorts else 0.0,
            "totalFees": round(total_fees, 2),
            "equityCurve": equity_curve or [init_cap],
            "trades": trades,
        }

    out: Dict[str, Any] = {"series": series_out, "markers": markers, "alerts": alerts}
    if paint_map:
        out["paintBars"] = [
            {"bar": idx, "time": candles[idx].get("timestamp", candles[idx].get("time", 0)), "color": col}
            for idx, col in sorted(paint_map.items())
            if 0 <= idx < n
        ]
    if table_slots:
        out["tables"] = list(table_slots.values())
    if levels_map:
        out["levels"] = list(levels_map.values())
    if objects_map:
        out["drawings"] = sorted(objects_map.values(), key=lambda o: o["id"])
    panels_out = []
    for p in panel_states:
        if not p["cells"]:
            continue
        cells_copy = dict(p["cells"])
        covered: set = set()
        spans: Dict[str, Tuple[int, int]] = {}
        for m_key, (rows_m, cols_m) in p["merges"].items():
            if m_key in covered:
                continue
            r0, c0 = (int(x) for x in m_key.split(":"))
            r1 = min(40, r0 + rows_m)
            c1 = min(16, c0 + cols_m)
            for rr in range(r0, r1):
                for cc in range(c0, c1):
                    if rr != r0 or cc != c0:
                        covered.add(f"{rr}:{cc}")
            spans[m_key] = (r1 - r0, c1 - c0)
            if m_key not in cells_copy:
                cells_copy[m_key] = {"row": r0, "col": c0, "text": ""}
        cells_list = []
        for k_c, c_obj in cells_copy.items():
            if k_c in covered:
                continue
            merge_dims = spans.get(k_c)
            if merge_dims:
                c_obj = {**c_obj, "rows": merge_dims[0], "cols": merge_dims[1]}
            cells_list.append(c_obj)
        cells_list.sort(key=lambda c: (int(c.get("row", 0)), int(c.get("col", 0))))
        if cells_list:
            panels_out.append({
                "id": p["id"],
                "where": p["where"],
                **({"size": p["size"]} if p["size"] else {}),
                **({"frame": p["frame"]} if p["frame"] else {}),
                **({"border": p["border"]} if p["border"] else {}),
                "cells": cells_list,
            })
    if panels_out:
        out["panels"] = panels_out
    if ast["info"]:
        out["info"] = ast["info"]
    if strategy_out is not None:
        out["strategy"] = strategy_out
    return out


def validate_mersadscript_strict(source_code: str) -> str:
    """Strip optional fences, require a valid header, and dry-run execute against synthetic bars."""
    cleaned = re.sub(r"^```(?:mersadscript|ms|txt)?\s*\n?", "", (source_code or "").strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\n?```\s*$", "", cleaned).strip()
    if not cleaned:
        raise ValueError("Generated MersadScript is empty")
    if not re.match(r"^\s*(?:indicator|strategy|expert|tool|مؤشر|استراتيجية|خبير|أداة|اداة)\b", cleaned, re.IGNORECASE | re.MULTILINE):
        raise ValueError("Missing required MersadScript header (indicator/strategy/expert/tool)")

    base_ms = 1733000000000
    synthetic_bars: List[Dict[str, Any]] = []
    px = 100.0
    for i in range(45):
        delta = math.sin(i * 0.45) * 2.2 + (0.18 if i % 3 else -0.15)
        op = px
        cl = max(10.0, px + delta)
        hi = max(op, cl) + 0.8 + (i % 3) * 0.25
        lo = min(op, cl) - 0.8 - (i % 2) * 0.25
        synthetic_bars.append({
            "timestamp": base_ms + i * 3600_000,
            "open": round(op, 4),
            "high": round(hi, 4),
            "low": round(lo, 4),
            "close": round(cl, 4),
            "volume": 1000.0 + (i % 7) * 150.0,
        })
        px = cl

    execute_mersadscript(cleaned, synthetic_bars, {}, timeout_ms=450)
    return cleaned
