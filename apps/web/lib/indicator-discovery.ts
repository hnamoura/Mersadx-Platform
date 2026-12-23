import type { IndicatorDef, IndicatorSubFamily } from "@/lib/stores/indicator-store";

export type { IndicatorSubFamily };

export interface SubFamilyChipDef {
  id: IndicatorSubFamily;
  labelEn: string;
  labelAr: string;
}

export const INDICATOR_SUB_FAMILY_CHIPS: SubFamilyChipDef[] = [
  { id: "all", labelEn: "All", labelAr: "الكل" },
  { id: "trend", labelEn: "Trend", labelAr: "الاتجاه" },
  { id: "momentum", labelEn: "Momentum / Oscillators", labelAr: "الزخم والمذبذبات" },
  { id: "volatility", labelEn: "Volatility", labelAr: "التذبذب" },
  { id: "orderflow", labelEn: "Orderflow & Profile", labelAr: "تدفق الأوامر والبروفايل" },
  { id: "smart-money", labelEn: "Smart Money / Structure", labelAr: "السيولة والهيكل" },
  { id: "quant-ai", labelEn: "Quant & AI", labelAr: "كمّي وذكي" },
  { id: "favorites", labelEn: "Favorites", labelAr: "المفضلة" },
  { id: "new", labelEn: "New", labelAr: "جديد" },
];

export const FUNCTIONAL_SUB_FAMILIES: Array<Exclude<IndicatorSubFamily, "all" | "favorites" | "new">> = [
  "trend",
  "momentum",
  "volatility",
  "orderflow",
  "smart-money",
  "quant-ai",
];

/**
 * Exhaustive sub-family taxonomy mapping covering all 63 built-in indicators.
 * Indicators may appear in multiple families (e.g., `footprint` in both `orderflow` and `quant-ai`).
 */
export const INDICATOR_SUB_FAMILY_MAP: Record<
  Exclude<IndicatorSubFamily, "all" | "favorites" | "new">,
  string[]
> = {
  trend: [
    "ma",
    "ema",
    "sma",
    "wma",
    "bbi",
    "sar",
    "ichimoku",
    "supertrend",
    "adx",
    "aroon",
    "hma",
    "alma",
    "vwma",
    "kama",
    "mcginley",
    "vortex",
  ],
  momentum: [
    "rsi",
    "macd",
    "kdj",
    "stochastic",
    "cci",
    "williams",
    "roc",
    "mom",
    "tsi",
    "ultimate",
    "cmf",
    "mfi",
    "stoch-rsi",
    "fisher",
    "stc",
    "connors-rsi",
    "coppock",
    "dpo",
    "elder-ray",
  ],
  volatility: [
    "bollinger",
    "atr",
    "keltner",
    "donchian",
    "chandelier",
    "vol-stop",
    "choppiness",
  ],
  orderflow: [
    "vol",
    "obv",
    "vwap",
    "pvt",
    "volume-profile",
    "session-vp",
    "delta",
    "force-index",
    "eom",
    "kvo",
    "footprint",
    "volume-bubbles",
    "cvd",
    "tpo-profile",
  ],
  "smart-money": [
    "key-levels",
    "pivot",
    "pivot-hl",
    "zigzag",
    "auto-fib",
    "candlestick",
    "chart-patterns",
    "session-vp",
    "volume-profile",
  ],
  "quant-ai": [
    "alma",
    "kama",
    "mcginley",
    "fisher",
    "stc",
    "connors-rsi",
    "choppiness",
    "footprint",
    "cvd",
    "tpo-profile",
    "volume-bubbles",
    "chart-patterns",
  ],
};

const SUB_FAMILY_SETS: Record<
  Exclude<IndicatorSubFamily, "all" | "favorites" | "new">,
  Set<string>
> = {
  trend: new Set(INDICATOR_SUB_FAMILY_MAP.trend),
  momentum: new Set(INDICATOR_SUB_FAMILY_MAP.momentum),
  volatility: new Set(INDICATOR_SUB_FAMILY_MAP.volatility),
  orderflow: new Set(INDICATOR_SUB_FAMILY_MAP.orderflow),
  "smart-money": new Set(INDICATOR_SUB_FAMILY_MAP["smart-money"]),
  "quant-ai": new Set(INDICATOR_SUB_FAMILY_MAP["quant-ai"]),
};

/**
 * Bilingual trader shorthand & alias dictionary for ranked search discovery.
 */
export const INDICATOR_ALIASES: Record<string, string[]> = {
  ma: ["ma", "moving average", "متوسط", "المتوسط"],
  ema: ["ema", "exp ma", "exponential", "متوسط اسي", "اسي"],
  sma: ["sma", "simple ma", "متوسط بسيط", "بسيط"],
  wma: ["wma", "weighted ma", "متوسط مرجح"],
  hma: ["hma", "hull", "هال"],
  alma: ["alma", "gaussian", "ارنو ليجو"],
  vwma: ["vwma", "volume ma"],
  kama: ["kama", "kaufman", "adaptive", "كوفمان"],
  mcginley: ["md", "mcginley", "ماكجينلي"],
  bbi: ["bbi", "bull bear", "الثور والدب"],
  sar: ["sar", "psar", "parabolic", "بارابوليك", "سار"],
  ichimoku: ["ich", "ichimoku", "cloud", "kumo", "سحابة", "ايشيموكو"],
  supertrend: ["st", "supert", "supertrend", "سوبرترند"],
  adx: ["adx", "dmi", "trend strength", "قوة الاتجاه"],
  aroon: ["aroon", "ارون"],
  vortex: ["vi", "vortex", "الدوامة"],
  rsi: ["rsi", "relative strength", "القوة النسبية", "تشبع"],
  macd: ["macd", "convergence", "divergence", "ماكد", "الماكد"],
  kdj: ["kdj", "stoch kdj"],
  stochastic: ["stoch", "stochastic", "استوكاستك", "ستوكاستيك"],
  "stoch-rsi": ["srsi", "stoch rsi", "stochrsi", "ستوكاستيك rsi"],
  cci: ["cci", "commodity channel", "قناة السلع"],
  williams: ["willr", "w%r", "williams", "ويليامز"],
  roc: ["roc", "rate of change", "معدل التغير"],
  mom: ["mom", "momentum", "الزخم"],
  tsi: ["tsi", "true strength"],
  ultimate: ["uo", "ultimate", "المذبذب النهائي"],
  cmf: ["cmf", "chaikin", "تشايكين"],
  mfi: ["mfi", "money flow", "تدفق السيولة"],
  fisher: ["ft", "fisher", "فيشر"],
  stc: ["stc", "schaff", "شاف"],
  "connors-rsi": ["crsi", "connors", "كونورز"],
  coppock: ["copp", "coppock", "كوبوك"],
  dpo: ["dpo", "detrended"],
  "elder-ray": ["eray", "elder ray", "bull bear power", "ايلدر"],
  bollinger: ["bb", "boll", "bollinger", "bands", "بولينجر"],
  atr: ["atr", "true range", "المدى الحقيقي"],
  keltner: ["kelt", "kc", "keltner", "كيلتنر"],
  donchian: ["don", "dc", "donchian", "دونشيان"],
  chandelier: ["ce", "chandelier", "الثريا"],
  "vol-stop": ["vstop", "atr stop", "volatility stop", "وقف التذبذب"],
  choppiness: ["chop", "choppiness", "تذبذب عرضي"],
  vol: ["vol", "volume", "حجم", "الحجم"],
  obv: ["obv", "on balance volume", "ميزان الحجم"],
  vwap: ["vwap", "volume weighted"],
  pvt: ["pvt", "price volume trend"],
  "volume-profile": ["vp", "vrvp", "volume profile", "poc", "vah", "val", "ملف الحجم"],
  "session-vp": ["svp", "session vp", "npoc", "ملف الجلسة"],
  delta: ["delta", "bar delta", "دلتا الحجم", "دلتا"],
  "force-index": ["fi", "force index", "قوة ايلدر"],
  eom: ["eom", "ease of movement", "سهولة الحركة"],
  kvo: ["kvo", "klinger", "كلينجر"],
  footprint: [
    "fp",
    "footprint",
    "imbalance",
    "cluster",
    "orderflow",
    "فوت برنت",
    "اختلال",
  ],
  "volume-bubbles": [
    "bub",
    "bubbles",
    "whale",
    "prints",
    "orderflow",
    "فقاعات",
    "فقاعات الحجم",
  ],
  cvd: [
    "cvd",
    "delta",
    "cumulative",
    "taker",
    "orderflow",
    "الدلتا",
    "دلتا تراكمية",
    "الدلتا التراكمية",
  ],
  "tpo-profile": [
    "tpo",
    "market profile",
    "ib",
    "poc",
    "vah",
    "val",
    "orderflow",
    "بروفايل",
    "بروفايل السوق",
  ],
  "key-levels": [
    "smc",
    "ict",
    "pdh",
    "pdl",
    "liquidity",
    "structure",
    "support",
    "resistance",
    "هيكل",
    "سيولة",
    "دعم",
    "مقاومة",
  ],
  pivot: ["pivot", "pivots", "camarilla", "woodie", "ارتكاز", "نقاط الارتكاز"],
  "pivot-hl": ["pvt hl", "smc", "swing", "bos", "choch", "قمم", "قيعان"],
  zigzag: ["zz", "zigzag", "smc", "swing", "bos", "choch", "زيجزاج"],
  "auto-fib": ["afib", "fib", "fibonacci", "smc", "swing", "فيبو", "فيبوناتشي"],
  candlestick: ["candle", "candles", "candlestick", "patterns", "شموع", "الشموع"],
  "chart-patterns": ["acp", "patterns", "double top", "double bottom", "نماذج"],
};

/**
 * Normalize English/Arabic text for resilient bilingual matching:
 * - lowercase
 * - strip Arabic diacritics (tashkeel) and tatweel
 * - unify Alef variants (أ إ آ -> ا), Ta Marbuta (ة -> ه), Alef Maksura (ى -> ي)
 */
export function normalizeIndicatorQuery(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

/** Check whether `needle` is an ordered character subsequence of `haystack`. */
function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (!needle || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

/** Return all functional sub-families that contain the given indicator ID. */
export function getIndicatorSubFamilies(def: IndicatorDef): IndicatorSubFamily[] {
  const fromDef = def.subFamilies ?? [];
  const matched = FUNCTIONAL_SUB_FAMILIES.filter((fam) => SUB_FAMILY_SETS[fam].has(def.id));
  if (fromDef.length === 0) return matched;
  return Array.from(new Set<IndicatorSubFamily>([...matched, ...fromDef]));
}

/** Check if an indicator belongs to the requested sub-family chip. */
export function matchesIndicatorSubFamily(
  def: IndicatorDef,
  subFamily: IndicatorSubFamily,
  favoriteIds: string[] = []
): boolean {
  if (subFamily === "all") return true;
  if (subFamily === "favorites") return favoriteIds.includes(def.id);
  if (subFamily === "new") return def.isNew === true;
  if (def.subFamilies?.includes(subFamily)) return true;
  return SUB_FAMILY_SETS[subFamily].has(def.id);
}

/** Count indicators matching a sub-family chip (used for chip count badges). */
export function countIndicatorsInSubFamily(
  defs: IndicatorDef[],
  subFamily: IndicatorSubFamily,
  favoriteIds: string[] = []
): number {
  let count = 0;
  for (const def of defs) {
    if (matchesIndicatorSubFamily(def, subFamily, favoriteIds)) count++;
  }
  return count;
}

/**
 * Compute fuzzy match score for an indicator against a normalized query.
 * - 100: exact `abbr` or `id`
 * -  90: exact primary alias match (`aliases[0]`)
 * -  85: exact alias match
 * -  70: `abbr`, alias, `name`, or `nameAr` startsWith query
 * -  50: substring match in `name`, `nameAr`, aliases, `description`, or `descriptionEn`
 * -  25: ordered subsequence fuzzy match against compact name/abbr
 * -   0: no match
 */
export function scoreIndicatorMatch(def: IndicatorDef, rawQuery: string): number {
  const q = normalizeIndicatorQuery(rawQuery);
  if (!q) return 1;

  const idNorm = normalizeIndicatorQuery(def.id);
  const abbrNorm = normalizeIndicatorQuery(def.abbr);
  const nameNorm = normalizeIndicatorQuery(def.name);
  const nameArNorm = normalizeIndicatorQuery(def.nameAr ?? "");
  const descNorm = normalizeIndicatorQuery(def.description);
  const descEnNorm = normalizeIndicatorQuery(def.descriptionEn ?? "");
  const aliases = Array.from(
    new Set([...(INDICATOR_ALIASES[def.id] ?? []), ...(def.aliases ?? [])])
  ).map(normalizeIndicatorQuery);

  if (abbrNorm === q || idNorm === q) return 100;
  if (aliases[0] === q) return 90;
  if (aliases.some((a) => a === q)) return 85;
  if (
    abbrNorm.startsWith(q) ||
    idNorm.startsWith(q) ||
    nameNorm.startsWith(q) ||
    nameArNorm.startsWith(q) ||
    aliases.some((a) => a.startsWith(q))
  ) {
    return 70;
  }
  if (
    nameNorm.includes(q) ||
    nameArNorm.includes(q) ||
    descNorm.includes(q) ||
    descEnNorm.includes(q) ||
    aliases.some((a) => a.includes(q))
  ) {
    return 50;
  }

  const compactQ = q.replace(/\s+/g, "");
  if (compactQ.length >= 2) {
    const compactName = nameNorm.replace(/\s+/g, "");
    const compactNameAr = nameArNorm.replace(/\s+/g, "");
    if (
      isOrderedSubsequence(compactQ, compactName) ||
      isOrderedSubsequence(compactQ, compactNameAr) ||
      isOrderedSubsequence(compactQ, abbrNorm)
    ) {
      return 25;
    }
  }

  return 0;
}

export interface FilterIndicatorsOptions {
  query?: string;
  subFamily?: IndicatorSubFamily;
  category?: IndicatorDef["category"] | null;
  view?: "all" | "on-chart" | "favorites";
  activeDefIds?: Set<string> | string[];
  favoriteIds?: string[];
}

/**
 * Filter and rank indicators using sub-families, category, view, favorites,
 * and bilingual AR/EN fuzzy alias scoring. Preserves catalog order on score ties.
 */
export function filterAndRankIndicators(
  defs: IndicatorDef[],
  options: FilterIndicatorsOptions = {}
): IndicatorDef[] {
  const {
    query = "",
    subFamily = "all",
    category = null,
    view = "all",
    activeDefIds = [],
    favoriteIds = [],
  } = options;

  const activeSet =
    activeDefIds instanceof Set ? activeDefIds : new Set<string>(activeDefIds);
  const hasQuery = normalizeIndicatorQuery(query).length > 0;

  const scored: Array<{ def: IndicatorDef; score: number; index: number }> = [];

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    if (category && def.category !== category) continue;
    if (!matchesIndicatorSubFamily(def, subFamily, favoriteIds)) continue;
    if (view === "on-chart" && !activeSet.has(def.id)) continue;
    if (view === "favorites" && !favoriteIds.includes(def.id)) continue;

    if (hasQuery) {
      const score = scoreIndicatorMatch(def, query);
      if (score <= 0) continue;
      scored.push({ def, score, index: i });
    } else {
      scored.push({ def, score: 1, index: i });
    }
  }

  if (hasQuery) {
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  }

  return scored.map((entry) => entry.def);
}
