import {
  SELECTABLE_SCHOOLS,
  type AISchool,
  type SelectableSchool,
} from "@/lib/ai/types";

export type AILookbackWindow = 30 | 60 | 120 | 200;

export const VALID_LOOKBACK_WINDOWS: readonly AILookbackWindow[] = [30, 60, 120, 200];

export const SCHOOL_DISPLAY_LABELS: Record<
  SelectableSchool,
  { ar: string; en: string }
> = {
  elliott: { ar: "موجات إليوت", en: "Elliott Wave" },
  harmonic: { ar: "الهارمونيك", en: "Harmonic" },
  wyckoff: { ar: "وايكوف", en: "Wyckoff" },
  patterns: { ar: "النماذج الكلاسيكية", en: "Chart Patterns" },
  price_action: { ar: "البرايس أكشن والعرض والطلب", en: "Price Action / S&D" },
  liquidity: { ar: "السيولة", en: "Liquidity" },
  divergence: { ar: "الدايفرجنس", en: "Divergence" },
  volume_profile: { ar: "بروفايل الحجم", en: "Volume Profile" },
  mtf: { ar: "الأطر الزمنية المتعددة", en: "Multi-Timeframe (MTF)" },
  regime: { ar: "نظام السوق", en: "Market Regime" },
  gann_cycles: { ar: "جان والدورات الزمنية", en: "Gann & Cycles" },
  smc: { ar: "سمارت موني (SMC)", en: "SMC" },
  ict: { ar: "ICT", en: "ICT" },
  fibonacci: { ar: "فيبوناتشي", en: "Fibonacci" },
  sr: { ar: "الدعم والمقاومة", en: "Support & Resistance" },
};

const SCHOOL_PATTERNS: ReadonlyArray<[SelectableSchool, RegExp]> = [
  [
    "elliott",
    /\b(?:elliott(?:\s+waves?)?|wave\s+count|ew)\b|اليوت|الاليوت|موجات\s+اليوت|العد\s+الموجي/i,
  ],
  [
    "harmonic",
    /\b(?:harmonics?|xabcd|prz|gartley|cypher|bat\s+pattern|butterfly\s+pattern|crab\s+pattern|shark\s+pattern)\b|هارمونيك|الهارمونيك|هارمونك|الهارمونك|توافقي|التوافقي|توافقيه|التوافقيه|نماذج\s+الهارمونيك/i,
  ],
  [
    "wyckoff",
    /\b(?:wyckoff|accumulation|distribution|spring\s+utad)\b|وايكوف|الوايكوف|ويكوف|منهجيه\s+وايكوف|تجميع\s+وتصريف/i,
  ],
  [
    "patterns",
    /\b(?:classical(?:\s+patterns?)?|chart\s+patterns?|head\s*(?:and|&)\s*shoulders|double\s+top|double\s+bottom|triangles?|wedges?|flags?)\b|النماذج\s+الكلاسيكيه|نماذج\s+كلاسيكيه|كلاسيكي|الكلاسيكي|نماذج\s+سعريه|النماذج\s+السعريه|النماذج\s+الفنيه|نماذج\s+فنيه|مدرسه\s+النماذج|الشموع\s+اليابانيه|شموع\s+يابانيه|نماذج\s+الشموع|انماط\s+السعر|راس\s+وكتفين/i,
  ],
  [
    "price_action",
    /\b(?:price\s*action|supply\s*(?:and|&)\s*demand|s&d|quasimodo|qml|rbr|dbd)\b|برايس\s*اكشن|البرايس\s*اكشن|حركه\s+السعر|العرض\s+والطلب|عرض\s+وطلب|الطلب\s+والعرض|كوازيمودو|سلوك\s+سعري/i,
  ],
  [
    "liquidity",
    /\b(?:liquidity|liq\s+sweep|eqh|eql|stop\s*hunt|order\s*flow\s+liquidity)\b|السيوله|سيوله|مدرسه\s+السيوله|مصائد\s+السعر|سحب\s+السيوله|سيوله\s+ومصائد/i,
  ],
  [
    "divergence",
    /\b(?:divergences?|regular\s+div|hidden\s+div)\b|دايفرجنس|الدايفرجنس|انحراف|الانحراف\s+السعري|تباعد/i,
  ],
  [
    "volume_profile",
    /\b(?:volume\s*profile|vpvr|market\s*profile|poc\s*vah\s*val)\b|فوليوم\s*بروفايل|الفوليوم\s*بروفايل|بروفايل\s+الحجم|ملف\s+الحجم|توزيع\s+الحجم|حجم\s+التداول\s+الافقي/i,
  ],
  [
    "mtf",
    /\b(?:mtf|multi[\s-]?timeframe|multiple\s+timeframes?)\b|الاطر\s+الزمنيه|اطر\s+متعدده|تعدد\s+الفريمات|تعدد\s+الاطر|متعدد\s+الاطر|فريمات\s+متعدده/i,
  ],
  [
    "regime",
    /\b(?:market\s+regime|regime|adx\s+regime|volatility\s+squeeze)\b|نظام\s+السوق|حاله\s+السوق|بيئه\s+السوق|تصنيف\s+السوق|التذبذب\s+ونظام/i,
  ],
  [
    "gann_cycles",
    /\b(?:gann(?:[\s_-]+cycles?)?|square\s+of\s+9|time\s+cycles?|gann\s+angles?)\b|جان|زوايا\s+جان|الدورات\s+الزمنيه|دورات\s+زمنيه|مربع\s+التسعه|مدرسه\s+جان|تحليل\s+زمني/i,
  ],
  [
    "smc",
    /\b(?:smc|smart\s+money(?:\s+concepts?)?|order\s*blocks?|bos\s+choch)\b|سمارت\s*موني|السمارت\s*موني|المال\s+الذكي|الاموال\s+الذكيه|اموال\s+ذكيه|كتل\s+الاوامر/i,
  ],
  [
    "ict",
    /\b(?:ict|inner\s+circle\s+trader|ote|fair\s+value\s+gap|ifvg)\b|اي\s*سي\s*تي|منهجيه\s+ict|مدرسه\s+ict|فجوات\s+سعريه/i,
  ],
  [
    "fibonacci",
    /\b(?:fibonacci|fib(?:s)?|golden\s+pocket|retracement)\b|فيبوناتشي|الفيبوناتشي|فيبو|الفيبو|الجيب\s+الذهبي|تصحيح\s+فيبو/i,
  ],
  [
    "sr",
    /\b(?:s\s*\/\s*r|support\s*(?:and|&|\/)\s*resistance|key\s+levels?)\b|الدعم\s+والمقاومه|دعم\s+ومقاومه|دعوم\s+ومقاومات|الدعوم\s+والمقاومات|مستويات\s+الدعم|دعم\/مقاومه/i,
  ],
];

const ALL_SCHOOLS_RE =
  /\b(?:all\s+(?:15\s+)?schools?|full\s+confluence|confluence|every\s+school)\b|الشامل|التحليل\s+الشامل|كل\s+المدارس|جميع\s+المدارس|كافه\s+المدارس|المدارس\s+كلها|15\s+مدرسه/i;

const LOOKBACK_RE =
  /(?:اخر|علي\s+اخر|last|window|lookback)?\s*\b(30|60|120|200)\b\s*(?:شمعه|شموع|bars?|candles?)/i;

const HIDE_AI_OVERLAY_RE =
  /(?:اخف|اخفي|اطفي|اطفئ|عطل|اقفل|hide|turn\s+off|disable)\s+(?:تحليل\s+الذكاء(?:\s+الاصطناعي)?|التحليل\s+الذكي|لوحه\s+ai|ai\s+overlay|ai\s+analysis)/i;

const SHOW_AI_OVERLAY_RE =
  /(?:شغل|اظهر|اعرض|فعل|show|enable|turn\s+on)\s+(?:تحليل\s+الذكاء(?:\s+الاصطناعي)?|التحليل\s+الذكي|لوحه\s+ai|ai\s+overlay|ai\s+analysis)/i;

const ANALYSIS_VERB_RE =
  /\b(?:analyz\w*|analysis|scan|draw|plot|show\s+levels|find|detect|scenario\w*|outlook|bias|setup)\b|حلل|تحليل|ارسم|رسم|فحص|افحص|اكتشف|سيناريو|توقع|اتجاه|مستويات/i;

/** Fold Arabic diacritics, hamzas, taa marbuta, alif maqsura, and Arabic-Indic digits. */
export function foldArabic(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export interface SchoolResolution {
  /** Matched canonical school IDs, `"all"` for all 15, or `null` if no school mentioned. */
  schools: SelectableSchool[] | "all" | null;
  /** Explicit lookback window if mentioned (30 | 60 | 120 | 200). */
  lookback: AILookbackWindow | null;
  /** Explicit AI overlay visibility toggle if mentioned. */
  enableOverlay: boolean | null;
  /** True when the prompt also asks to analyze/draw (so route to Tier-2 / pre-flight). */
  hasAnalysisIntent: boolean;
}

/**
 * Resolve any Arabic (MSA + dialect + hamza-free typos) or English prompt
 * against the 15 canonical analysis schools from `SELECTABLE_SCHOOLS`.
 */
export function resolveSchoolRequest(rawPrompt: string): SchoolResolution {
  const raw = (rawPrompt || "").trim();
  const folded = foldArabic(raw);

  let enableOverlay: boolean | null = null;
  if (HIDE_AI_OVERLAY_RE.test(folded)) enableOverlay = false;
  else if (SHOW_AI_OVERLAY_RE.test(folded)) enableOverlay = true;

  let lookback: AILookbackWindow | null = null;
  const mLb = LOOKBACK_RE.exec(folded);
  if (mLb) {
    const n = Number(mLb[1]);
    if (VALID_LOOKBACK_WINDOWS.includes(n as AILookbackWindow)) {
      lookback = n as AILookbackWindow;
    }
  }

  const hasAnalysisIntent = ANALYSIS_VERB_RE.test(folded) || ANALYSIS_VERB_RE.test(raw);

  if (ALL_SCHOOLS_RE.test(folded)) {
    return {
      schools: "all",
      lookback,
      enableOverlay,
      hasAnalysisIntent,
    };
  }

  const matched: SelectableSchool[] = [];
  for (const [id, rx] of SCHOOL_PATTERNS) {
    if (rx.test(raw) || rx.test(folded)) {
      if (!matched.includes(id)) matched.push(id);
    }
  }

  return {
    schools: matched.length > 0 ? matched : null,
    lookback,
    enableOverlay,
    hasAnalysisIntent,
  };
}

/** Normalize an arbitrary school array or `"all"` into canonical selectable school IDs. */
export function normalizeSchoolIds(
  input: unknown
): SelectableSchool[] | null {
  if (input === "all") return [...SELECTABLE_SCHOOLS];
  const rawList = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? [input]
      : null;
  if (!rawList) return null;

  const allowed = new Set<string>(SELECTABLE_SCHOOLS);
  const out: SelectableSchool[] = [];
  for (const item of rawList) {
    const key = String(item ?? "").trim().toLowerCase();
    if (key === "all" || key === "confluence" || key === "general") {
      return [...SELECTABLE_SCHOOLS];
    }
    if (allowed.has(key) && !out.includes(key as SelectableSchool)) {
      out.push(key as SelectableSchool);
    }
  }
  return out.length > 0 ? out : null;
}

/** Human-readable bilingual label for a school selection. */
export function formatSchoolSelectionLabel(
  schools: readonly AISchool[] | "all",
  locale: "ar" | "en"
): string {
  if (schools === "all" || schools.length >= SELECTABLE_SCHOOLS.length) {
    return locale === "ar"
      ? `الشامل (${SELECTABLE_SCHOOLS.length} مدرسة)`
      : `All (${SELECTABLE_SCHOOLS.length} schools)`;
  }
  const labels = schools
    .map((s) => SCHOOL_DISPLAY_LABELS[s as SelectableSchool]?.[locale] ?? s)
    .filter(Boolean);
  return labels.join(locale === "ar" ? " + " : " + ");
}

/** Normalize a raw lookback parameter into `30 | 60 | 120 | 200 | null`. */
export function normalizeLookbackWindow(raw: unknown): AILookbackWindow | null {
  const n = Number(raw);
  if (VALID_LOOKBACK_WINDOWS.includes(n as AILookbackWindow)) {
    return n as AILookbackWindow;
  }
  return null;
}
