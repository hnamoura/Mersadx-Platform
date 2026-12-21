// Bilingual error messages and diagnostic helpers for MersadScript.

export type DiagnosticSeverity = "error" | "warning";

export interface MersadScriptDiagnostic {
  code: string;
  line: number;
  col: number;
  en: string;
  ar: string;
  severity: DiagnosticSeverity;
}

export interface SourcePos {
  line?: number;
  col?: number;
}

type ErrorParams = Record<string, string | number | undefined>;

const ERROR_TEMPLATES: Record<string, (p: ErrorParams) => { en: string; ar: string }> = {
  bad_char: (p) => ({
    en: `unexpected character "${p.ch ?? ""}"`,
    ar: `حرف غير متوقع "${p.ch ?? ""}"`,
  }),
  bad_string: () => ({
    en: "text is missing its closing quote",
    ar: "النص ينقصه علامة التنصيص في آخره",
  }),
  bad_number: (p) => ({
    en: `"${p.text ?? ""}" is not a valid number`,
    ar: `"${p.text ?? ""}" ليس رقمًا صحيحًا`,
  }),
  expected: (p) => ({
    en: `expected ${p.what ?? ""}, found ${p.found ?? ""}`,
    ar: `كان المتوقع ${p.what ?? ""}، لكن وُجد ${p.found ?? ""}`,
  }),
  no_header: () => ({
    en: 'a MersadScript program should start with `indicator "title"`, `strategy "title"`, `expert "title"`, or `tool "title"`',
    ar: 'يُفضل أن يبدأ سكربت MersadScript بـ `indicator "العنوان"` أو `strategy "العنوان"` أو `expert "العنوان"` أو `tool "العنوان"`',
  }),
  header_twice: () => ({
    en: "the script header can appear only once, on the first line",
    ar: "سطر العنوان يُكتب مرة واحدة فقط في أول السكربت",
  }),
  not_in_tool: (p) => ({
    en: `"${p.what ?? ""}" cannot be used in a drawing tool; draw with new_line, new_box, new_label, vline, hline or new_circle`,
    ar: `"${p.what ?? ""}" لا يُستخدم في أداة الرسم؛ ارسم بـ new_line أو new_box أو new_label أو vline أو hline أو new_circle`,
  }),
  tool_points: (p) => ({
    en: `a drawing tool needs 1 to ${p.max ?? 8} chart points (input a = point "Label"); it has ${p.got ?? 0}`,
    ar: `أداة الرسم تحتاج من 1 إلى ${p.max ?? 8} نقاط على الشارت (input a = point "الاسم")؛ وفيها ${p.got ?? 0}`,
  }),
  unknown_name: (p) => ({
    en: `unknown name "${p.name ?? ""}"${p.hint ? `. Did you mean "${p.hint}"?` : ""}`,
    ar: `اسم غير معروف "${p.name ?? ""}"${p.hint ? `. هل تقصد "${p.hint}"؟` : ""}`,
  }),
  unknown_fn: (p) => ({
    en: `unknown function "${p.name ?? ""}"${p.hint ? `. Did you mean "${p.hint}"?` : ""}`,
    ar: `دالة غير معروفة "${p.name ?? ""}"${p.hint ? `. هل تقصد "${p.hint}"؟` : ""}`,
  }),
  not_fn: (p) => ({
    en: `"${p.name ?? ""}" is not a function`,
    ar: `"${p.name ?? ""}" ليست دالة`,
  }),
  arity: (p) => ({
    en: `"${p.name ?? ""}" takes ${p.want ?? ""} argument(s), got ${p.got ?? ""}`,
    ar: `"${p.name ?? ""}" تأخذ ${p.want ?? ""} مُعطى، وتم تمرير ${p.got ?? ""}`,
  }),
  redefined: (p) => ({
    en: `"${p.name ?? ""}" is already defined`,
    ar: `"${p.name ?? ""}" معرّف بالفعل`,
  }),
  reserved: (p) => ({
    en: `"${p.name ?? ""}" is a built-in MersadScript name and cannot be redefined`,
    ar: `"${p.name ?? ""}" اسم محجوز في MersadScript ولا يمكن إعادة تعريفه`,
  }),
  not_keep: (p) => ({
    en: `"${p.name ?? ""}" cannot be changed with :=; only names made with let or keep can`,
    ar: `لا يمكن تغيير "${p.name ?? ""}" بـ :=؛ يتغيّر بها فقط ما عُرّف بـ let أو keep`,
  }),
  top_only: (p) => ({
    en: `"${p.what ?? ""}" must be at the top level, not inside a block`,
    ar: `"${p.what ?? ""}" يُكتب في المستوى الأعلى وليس داخل كتلة`,
  }),
  expert_only: (p) => ({
    en: `"${p.what ?? ""}" can be used only in a strategy / expert`,
    ar: `"${p.what ?? ""}" يُستخدم في الاستراتيجية / الخبير (strategy / expert) فقط`,
  }),
  not_in_fn: (p) => ({
    en: `"${p.what ?? ""}" cannot be used inside a function`,
    ar: `"${p.what ?? ""}" لا يُستخدم داخل دالة`,
  }),
  tuple_count: (p) => ({
    en: `"${p.name ?? ""}" returns ${p.want ?? ""} values, but ${p.got ?? ""} names were given`,
    ar: `"${p.name ?? ""}" تُرجع ${p.want ?? ""} قيم، لكن تم كتابة ${p.got ?? ""} أسماء`,
  }),
  tuple_needed: (p) => ({
    en: `"${p.name ?? ""}" returns several values; unpack them with let (a, b, ...) = ${p.name ?? ""}(...)`,
    ar: `"${p.name ?? ""}" تُرجع عدة قيم؛ استخدم let (a, b, ...) = ${p.name ?? ""}(...)`,
  }),
  not_tuple: (p) => ({
    en: `"${p.name ?? ""}" returns a single value`,
    ar: `"${p.name ?? ""}" تُرجع قيمة واحدة`,
  }),
  bad_option: (p) => ({
    en: `unknown option "${p.name ?? ""}" (use capital, fee, size or shorts)`,
    ar: `خيار غير معروف "${p.name ?? ""}" (المتاح: capital, fee, size, shorts)`,
  }),
  bad_info: (p) => ({
    en: `unknown info field "${p.name ?? ""}" (use version, author, description, license, homepage, id, credit or source)`,
    ar: `حقل معلومات غير معروف "${p.name ?? ""}" (المتاح: version, author, description, license, homepage, id, credit, source)`,
  }),
  bad_width: () => ({
    en: "width must be a whole number from 1 to 4",
    ar: "يجب أن يكون السُمك عددًا صحيحًا من 1 إلى 4",
  }),
  too_many: (p) => ({
    en: `too many ${p.what ?? ""} (max ${p.max ?? ""})`,
    ar: `عدد كبير جدًا من ${p.what ?? ""} (الحد ${p.max ?? ""})`,
  }),
  loop_limit: (p) => ({
    en: `loop exceeded the per-bar turn limit (${p.max ?? 5000} turns)`,
    ar: `تجاوزت الحلقة حد الدورات المسموح لكل شمعة (${p.max ?? 5000} دورة)`,
  }),
  not_in_loop: (p) => ({
    en: `"${p.what ?? ""}" can only be used inside a for, repeat or while loop`,
    ar: `"${p.what ?? ""}" يُستخدم داخل حلقة for أو repeat أو while فقط`,
  }),
  return_outside: () => ({
    en: '"return" can only be used inside a multi-line function (fn name(x) ... end)',
    ar: '"return" يُستخدم داخل دالة متعددة الأسطر فقط (fn الاسم(x) ... end)',
  }),
  other_symbol: () => ({
    en: 'the first value of other() must be a symbol in quotes, other("BTCUSDT", "close"), or a symbol input (input pair = symbol "US30")',
    ar: 'القيمة الأولى في other() يجب أن تكون رمزًا بين علامتي تنصيص، مثل other("BTCUSDT", "close")، أو مدخل رمز (input pair = symbol "US30")',
  }),
  other_missing: (p) => ({
    en: `no candles for "${p.name ?? ""}" on this timeframe, so other() gives none for it; check the ticker (it must be a symbol listed on MersadX)`,
    ar: `لا توجد شموع للرمز "${p.name ?? ""}" على هذا الإطار الزمني، لذا تعيد other() القيمة none له؛ تأكد من اسم الرمز (يجب أن يكون من الرموز المتاحة على مرصاد إكس)`,
  }),
};

export const ERROR_CODES = Object.keys(ERROR_TEMPLATES);

export function makeError(
  code: string,
  pos?: SourcePos,
  params: ErrorParams = {},
  severity: DiagnosticSeverity = "error"
): MersadScriptDiagnostic {
  const fn = ERROR_TEMPLATES[code] ?? (() => ({ en: code, ar: code }));
  const msg = fn(params);
  return {
    code,
    line: Math.max(1, pos?.line ?? 1),
    col: Math.max(1, pos?.col ?? 1),
    en: msg.en,
    ar: msg.ar,
    severity,
  };
}

export class MersadScriptFail extends Error {
  err: MersadScriptDiagnostic;

  constructor(err: MersadScriptDiagnostic, lang: "en" | "ar" = "en") {
    super(formatError(err, lang));
    this.name = "MersadScriptFail";
    this.err = err;
  }
}

export function formatError(err: MersadScriptDiagnostic, lang: "en" | "ar" = "en"): string {
  return lang === "ar"
    ? `[${err.code}] السطر ${err.line}، العمود ${err.col}: ${err.ar}`
    : `[${err.code}] line ${err.line}, col ${err.col}: ${err.en}`;
}

function levenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function closest(name: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDist = Infinity;
  const target = name.toLowerCase();
  for (const cand of candidates) {
    const d = levenshtein(target, cand.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  const limit = name.length <= 3 ? 1 : 2;
  return bestDist <= limit ? best : undefined;
}
