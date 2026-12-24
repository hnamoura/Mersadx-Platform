import type { Timeframe } from "@/lib/stores/market-store";
import type { ChatAction, Tier1ParseResult } from "@/lib/ai-chat/types";

const CRYPTO_ALIAS_MAP: Record<string, string> = {
  BTC: "BTCUSDT",
  BTCUSD: "BTCUSDT",
  "BTC-USD": "BTCUSDT",
  "BTC/USD": "BTCUSDT",
  "BTC-USDT": "BTCUSDT",
  "BTC/USDT": "BTCUSDT",
  ETH: "ETHUSDT",
  ETHUSD: "ETHUSDT",
  "ETH-USD": "ETHUSDT",
  "ETH/USD": "ETHUSDT",
  "ETH-USDT": "ETHUSDT",
  "ETH/USDT": "ETHUSDT",
  SOL: "SOLUSDT",
  SOLUSD: "SOLUSDT",
  "SOL-USD": "SOLUSDT",
  "SOL/USD": "SOLUSDT",
  "SOL-USDT": "SOLUSDT",
  "SOL/USDT": "SOLUSDT",
};

/**
 * Normalize common crypto ticker aliases (e.g. BTC/BTCUSD/BTC-USD -> BTCUSDT)
 * while leaving FX/metals (XAUUSD, EURUSD, USOIL) and equities (2222.SR, AAPL) untouched.
 */
export function normalizeCryptoSymbolAlias(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!cleaned) return cleaned;
  return CRYPTO_ALIAS_MAP[cleaned] ?? cleaned;
}

/**
 * Normalize Arabic/English text for deterministic matching:
 * - Strip tashkeel (harakat) and tatweel
 * - Normalize Arabic-Indic digits (٠-٩ -> 0-9)
 * - Insert a space between digits and Arabic letters (e.g. 4ساعات -> 4 ساعات, 1ساعة -> 1 ساعه)
 * - Fold hamza variants (أ/إ/آ → ا), taa marbuta (ة → ه), alif maqsura (ى → ي)
 * - Lowercase & collapse whitespace
 */
function normalizeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/(\d)(?=[\u0600-\u06FF])/g, "$1 ")
    .replace(/[؟?!.,،;:()[\]{}"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasPhrase(text: string, phrase: string): boolean {
  const normPhrase = normalizeText(phrase);
  if (!normPhrase) return false;
  // Use whitespace/boundary delimiters so short ASCII tokens like "btc" or "1h" don't match inside words
  const pattern = new RegExp(`(?:^|\\s)${escapeRegExp(normPhrase)}(?:$|\\s)`);
  return pattern.test(text);
}

function hasAnyPhrase(text: string, phrases: string[]): boolean {
  return phrases.some((p) => hasPhrase(text, p));
}

const SYMBOL_ENTRIES: Array<{ symbol: string; aliases: string[]; labelAr: string; labelEn: string }> = [
  { symbol: "XAUUSD", aliases: ["xauusd", "gold", "xau", "الذهب", "ذهب", "للذهب", "بالذهب", "الدهب", "دهب", "للدهب", "بالدهب"], labelAr: "الذهب (XAUUSD)", labelEn: "Gold (XAUUSD)" },
  { symbol: "XAGUSD", aliases: ["xagusd", "silver", "xag", "الفضه", "فضه", "للفضه"], labelAr: "الفضة (XAGUSD)", labelEn: "Silver (XAGUSD)" },
  { symbol: "USOIL", aliases: ["usoil", "wti", "oil", "crude", "النفط", "نفط", "للنفط", "البترول"], labelAr: "النفط (USOIL)", labelEn: "Oil (USOIL)" },
  { symbol: "BTCUSDT", aliases: ["btcusdt", "btcusd", "btc-usd", "btc/usd", "bitcoin", "btc", "البيتكوين", "بيتكوين", "لبيتكوين", "للبيتكوين", "بتكوين", "البتكوين", "لبتكوين", "للبتكوين"], labelAr: "بيتكوين (BTCUSDT)", labelEn: "Bitcoin (BTCUSDT)" },
  { symbol: "ETHUSDT", aliases: ["ethusdt", "ethusd", "eth-usd", "eth/usd", "ethereum", "eth", "الايثريوم", "ايثريوم", "لايثريوم", "للايثريوم", "الايثيريوم", "ايثيريوم", "لايثيريوم", "للايثيريوم"], labelAr: "إيثريوم (ETHUSDT)", labelEn: "Ethereum (ETHUSDT)" },
  { symbol: "SOLUSDT", aliases: ["solusdt", "solusd", "sol-usd", "sol/usd", "solana", "sol", "سولانا", "لسولانا", "السولانا"], labelAr: "سولانا (SOLUSDT)", labelEn: "Solana (SOLUSDT)" },
  { symbol: "BNBUSDT", aliases: ["bnbusdt", "bnb", "بايننس"], labelAr: "BNB (BNBUSDT)", labelEn: "BNB (BNBUSDT)" },
  { symbol: "XRPUSDT", aliases: ["xrpusdt", "xrp", "ripple", "ريبل", "الريبل"], labelAr: "ريبل (XRPUSDT)", labelEn: "XRP (XRPUSDT)" },
  { symbol: "EURUSD", aliases: ["eurusd", "eur/usd", "euro", "يورو دولار", "اليورو"], labelAr: "اليورو/دولار (EURUSD)", labelEn: "EUR/USD" },
  { symbol: "GBPUSD", aliases: ["gbpusd", "gbp/usd", "cable", "الباوند", "باوند"], labelAr: "الباوند/دولار (GBPUSD)", labelEn: "GBP/USD" },
  { symbol: "SPX", aliases: ["spx", "sp500", "s&p", "s&p500", "اس اند بي"], labelAr: "S&P 500 (SPX)", labelEn: "S&P 500 (SPX)" },
  { symbol: "NDX", aliases: ["ndx", "nasdaq", "ناسداك", "الناسداك"], labelAr: "ناسداك (NDX)", labelEn: "NASDAQ (NDX)" },
  { symbol: "DXY", aliases: ["dxy", "مؤشر الدولار", "الدولار"], labelAr: "مؤشر الدولار (DXY)", labelEn: "US Dollar Index (DXY)" },
  { symbol: "2222.SR", aliases: ["2222.sr", "2222", "aramco", "ارامكو", "لارامكو"], labelAr: "أرامكو (2222.SR)", labelEn: "Aramco (2222.SR)" },
];

const TIMEFRAME_ENTRIES: Array<{ tf: Timeframe; patterns: string[]; labelAr: string; labelEn: string }> = [
  { tf: "1m", patterns: ["1m", "1 min", "1 minute", "1min", "دقيقه", "دقيقه واحده", "فريم دقيقه"], labelAr: "دقيقة (1m)", labelEn: "1m" },
  { tf: "3m", patterns: ["3m", "3 min", "3 minutes", "3 دقائق"], labelAr: "3 دقائق (3m)", labelEn: "3m" },
  { tf: "5m", patterns: ["5m", "5 min", "5 minutes", "5min", "5 دقائق", "خمس دقائق"], labelAr: "5 دقائق (5m)", labelEn: "5m" },
  { tf: "15m", patterns: ["15m", "15 min", "15 minutes", "15min", "15 دقيقه", "ربع ساعه"], labelAr: "15 دقيقة (15m)", labelEn: "15m" },
  { tf: "30m", patterns: ["30m", "30 min", "30 minutes", "30min", "30 دقيقه", "نصف ساعه", "نص ساعه"], labelAr: "30 دقيقة (30m)", labelEn: "30m" },
  { tf: "4h", patterns: ["4h", "4 hour", "4 hours", "4hr", "4hrs", "4 ساعات", "4 ساعه", "اربع ساعات", "٤ ساعات"], labelAr: "4 ساعات (4h)", labelEn: "4h" },
  { tf: "2h", patterns: ["2h", "2 hour", "2 hours", "2hr", "ساعتين", "2 ساعه"], labelAr: "ساعتان (2h)", labelEn: "2h" },
  { tf: "1h", patterns: ["1h", "1 hour", "1hr", "hourly", "ساعه", "الساعه", "1 ساعه", "ساعه واحده", "١ ساعه"], labelAr: "ساعة (1h)", labelEn: "1h" },
  { tf: "1d", patterns: ["1d", "daily", "day", "1 day", "يومي", "اليومي", "يوم"], labelAr: "يومي (1d)", labelEn: "1d" },
  { tf: "1w", patterns: ["1w", "weekly", "week", "1 week", "اسبوعي", "الاسبوعي", "اسبوع"], labelAr: "أسبوعي (1w)", labelEn: "1w" },
  { tf: "1M", patterns: ["1mo", "monthly", "شهري", "الشهري"], labelAr: "شهري (1M)", labelEn: "1M" },
];

const ROUTE_ENTRIES: Array<{
  path: string;
  aliases: string[];
  labelAr: string;
  labelEn: string;
}> = [
  { path: "/screener", aliases: ["screener", "السكرينر", "للسكرينر", "سكرينر", "الفرز", "ماسح السوق"], labelAr: "السكرينر", labelEn: "Screener" },
  { path: "/journal", aliases: ["journal", "trade journal", "اليوميات", "لليوميات", "يوميات", "يوميات التداول", "سجل الصفقات"], labelAr: "اليوميات", labelEn: "Journal" },
  { path: "/tools", aliases: ["tools", "calculators", "الادوات", "للادوات", "ادوات", "الحاسبات", "حاسبه"], labelAr: "الأدوات", labelEn: "Tools" },
  { path: "/markets", aliases: ["markets", "الاسواق", "للاسواق", "اسواق"], labelAr: "الأسواق", labelEn: "Markets" },
  { path: "/docs", aliases: ["docs", "documentation", "التوثيق", "للتوثيق", "توثيق", "الوثائق"], labelAr: "التوثيق", labelEn: "Docs" },
  { path: "/library", aliases: ["library", "المكتبه", "للمكتبه"], labelAr: "المكتبة", labelEn: "Library" },
  { path: "/store", aliases: ["store", "المتجر", "للمتجر"], labelAr: "المتجر", labelEn: "Store" },
  { path: "/plans", aliases: ["plans", "pricing", "الباقات", "الاسعار", "خطط"], labelAr: "الباقات", labelEn: "Plans" },
  { path: "/chart", aliases: ["chart", "الشارت", "للشارت", "شارت", "الرسم البياني"], labelAr: "الشارت", labelEn: "Chart" },
];

const INDICATOR_ENTRIES: Array<{ defId: string; aliases: string[]; label: string }> = [
  { defId: "stoch-rsi", aliases: ["stoch rsi", "stochastic rsi", "ستوكاستيك rsi", "ستوك rsi"], label: "Stoch RSI" },
  { defId: "rsi", aliases: ["rsi", "القوه النسبيه", "مؤشر القوه النسبيه"], label: "RSI" },
  { defId: "ema", aliases: ["ema", "المتوسط الاسي", "متوسط اسي"], label: "EMA" },
  { defId: "sma", aliases: ["sma", "المتوسط البسيط", "متوسط بسيط"], label: "SMA" },
  { defId: "macd", aliases: ["macd", "الماكد", "ماكد"], label: "MACD" },
  { defId: "bollinger", aliases: ["bollinger", "bollinger bands", "bb", "بولينجر", "البولينجر"], label: "Bollinger Bands" },
  { defId: "vwap", aliases: ["vwap", "فيواب", "الفيواب"], label: "VWAP" },
  { defId: "atr", aliases: ["atr"], label: "ATR" },
  { defId: "cvd", aliases: ["cvd", "الدلتا التراكميه"], label: "CVD" },
  { defId: "ichimoku", aliases: ["ichimoku", "ايشيموكو", "الايشيموكو"], label: "Ichimoku" },
  { defId: "supertrend", aliases: ["supertrend", "سوبرترند", "سوبر ترند"], label: "SuperTrend" },
];

const PANEL_ENTRIES: Array<{
  panel: string;
  anchor: string;
  aliases: string[];
  labelAr: string;
  labelEn: string;
}> = [
  { panel: "script_editor", anchor: "topbar-script-editor-btn", aliases: ["script editor", "code editor", "المحرر", "محرر السكربت", "محرر الكود", "محرر"], labelAr: "محرر السكربت", labelEn: "Script Editor" },
  { panel: "news", anchor: "right-rail-tab-news", aliases: ["news", "الاخبار", "اخبار"], labelAr: "الأخبار", labelEn: "News" },
  { panel: "watchlist", anchor: "right-rail-tab-watchlist", aliases: ["watchlist", "قائمه المراقبه", "المراقبه"], labelAr: "قائمة المراقبة", labelEn: "Watchlist" },
  { panel: "calendar", anchor: "right-rail-tab-calendar", aliases: ["calendar", "macro calendar", "المفكره", "التقويم", "المفكره الاقتصاديه"], labelAr: "المفكرة الاقتصادية", labelEn: "Macro Calendar" },
  { panel: "alerts", anchor: "topbar-alerts-btn", aliases: ["alerts", "التنبيهات", "تنبيهات"], labelAr: "التنبيهات", labelEn: "Alerts" },
  { panel: "indicators", anchor: "topbar-indicators-btn", aliases: ["indicators", "المؤشرات", "مؤشرات"], labelAr: "نافذة المؤشرات", labelEn: "Indicators" },
  { panel: "radar", anchor: "right-rail-tab-radar", aliases: ["radar", "الرادار", "رادار"], labelAr: "رادار السوق", labelEn: "Market Radar" },
  { panel: "portfolio", anchor: "right-rail-tab-portfolio", aliases: ["portfolio", "المحفظه", "محفظتي"], labelAr: "المحفظة", labelEn: "Portfolio" },
  { panel: "ai", anchor: "right-rail-tab-ai", aliases: ["ai history", "سجل ai", "سجل الذكاء"], labelAr: "سجل AI", labelEn: "AI History" },
];

/**
 * Queries that require reasoning, analysis, coding, news grounding, or coaching
 * MUST always return `null` from Tier 1 so they route to Tier 2 LLM.
 */
const COMPLEX_INTENT_PATTERNS: RegExp[] = [
  // Analysis / opinions / predictions / scenarios
  /\b(analyz\w*|analys\w*|forecast\w*|predict\w*|scenario\w*|outlook|setup|entry|target\w*|invalidation|support|resistance|bias|signal\w*|trend\s+direction|bullish\s+or\s+bearish|should\s+i|recommend\w*|buy\s+or\s+sell|compare|explain|why|how|what\s+is|what\s+are|what\s+happened|tell\s+me|summariz\w*|review|coach\w*|audit)\b/i,
  // Script authoring / code generation / debugging / drawing levels
  /\b(write|create|build|generate|code|program|fix|debug|repair|pine|mersadscript|quickjs|strategy|backtest|custom\s+indicator|auto[\s-]?draw|draw\s+(?:analysis|levels?|zones?|support|resistance|lines?|trend\w*|fib\w*|fvg|ob|order\s*blocks?|liquidity|structure|patterns?)|plot\s+|mark\s+)\b/i,
  // Macro / news Q&A (must distinguish "open news" panel from "what's the news on Fed?")
  /\b(fed|fomc|cpi|nfp|inflation|powell|interest\s+rate|macro|earnings|headline|breaking|latest\s+news|why\s+did)\b/i,
  // Screener / discovery / filtering queries (route to Tier 2 apply_screener_filter)
  /\b(find|scan|filter|sort\s+by|rank\s+by|oversold|overbought|volume\s+over|high\s+volume|top\s+gainers|top\s+losers|screener\s+with)\b/i,
  // Arabic complex intent keywords
  /(حلل|تحليل|توقع|توقعات|سيناريو|رايك|ما\s+رايك|شو\s+رايك|هل\s+اشتري|هل\s+ابيع|توصيه|دعم\s+ومقاومه|اشرح|لماذا|ليش|كيف|ما\s+هو|ما\s+هي|ماذا|اخر\s+اخبار|الفيدرالي|التضخم|الفائده|الوظائف|اكتب|برمج|صمم|انشئ|عدل|اصلح|استراتيجيه|مؤشر\s+مخصص|ارسم\s+تحليل|ارسم\s+الدعم|ارسم\s+المقاومه|ارسم\s+(?:المستويات|مستويات|المناطق|مناطق|الخطوط|الترند|الفيبو|فيبوناتشي|السيوله|النماذج)|قارن|راجع|لخص|نصيحه|اداء\s+تداولي|نقاط\s+ضعفي|اخبرني|رتب|فلتر|ابحث|الاعلي\s+تغيرا|الحجم\s+العالي|تشبع\s+بيعي|تشبع\s+شرائي|جوله\s+تعليميه)/,
  // Explicit alert/paper order drafting (needs LLM extraction or F3 handler, not naive Tier 1)
  /\b(alert\s+me|set\s+alert|create\s+alert|buy\s+\d|sell\s+\d|place\s+order|paper\s+order|long\s+\d|short\s+\d)\b/i,
  /(نبهني|اضبط\s+تنبيه|انشئ\s+تنبيه|اشتر\s+\d|بع\s+\d|امر\s+شراء|امر\s+بيع|صفقه\s+وهميه|ورقي)/,
];

const COMPOUND_EN_RE =
  /\b(?:and|then|also|plus)\s+(?:analyze|analyse|check|show|draw|plot|mark|add|remove|open|find|scan|filter|write|build|create|explain|compare|review|summarize|tell|alert|buy|sell|place|switch|set|enable|disable|hide|clear)\b/i;

const COMPOUND_AR_RE =
  /(?:^|\s)(?:ثم\s+|و)(?:حلل|ارسم|اكتب|اضف|افتح|اعرض|اظهر|اخف|شغل|عطل|فعل|نبهني|اشتر|بع|قارن|راجع|اشرح|لخص|اخبرني|ابحث|فلتر|حول|بدل|امسح|احذف)/;

function isComplexPrompt(raw: string, normalized: string): boolean {
  // Very long prompts are almost certainly conversational or analytical
  if (normalized.split(" ").length > 10) return true;
  // Question mark with more than 3 words usually asks for an answer, not a local command
  if (/[؟?]/.test(raw) && normalized.split(" ").length >= 3) return true;
  // Compound multi-intent prompts (e.g. "open gold 4h and draw levels", "افتح الذهب 4 ساعات وحلل الشارت")
  if (COMPOUND_EN_RE.test(normalized) || COMPOUND_AR_RE.test(normalized)) return true;
  for (const rx of COMPLEX_INTENT_PATTERNS) {
    if (rx.test(normalized) || rx.test(raw)) return true;
  }
  return false;
}

export function normalizeSymbol(input: string): string | null {
  const norm = normalizeText(input);
  for (const entry of SYMBOL_ENTRIES) {
    if (hasAnyPhrase(norm, entry.aliases)) return entry.symbol;
  }
  return null;
}

export function normalizeTimeframe(input: string): Timeframe | null {
  const norm = normalizeText(input);
  // Check exact case-sensitive "1M" before lowercased "1m"
  if (/(?:^|\s)1M(?:$|\s)/.test(input.trim())) return "1M";
  for (const entry of TIMEFRAME_ENTRIES) {
    if (hasAnyPhrase(norm, entry.patterns)) return entry.tf;
  }
  return null;
}

function findSymbolEntry(norm: string) {
  return SYMBOL_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases)) ?? null;
}

function findTimeframeEntry(raw: string, norm: string) {
  if (/(?:^|\s)1M(?:$|\s)/.test(raw.trim())) {
    return TIMEFRAME_ENTRIES.find((e) => e.tf === "1M") ?? null;
  }
  return TIMEFRAME_ENTRIES.find((e) => hasAnyPhrase(norm, e.patterns)) ?? null;
}

export interface Tier1ParseOptions {
  currentRoute?: string;
  locale?: "ar" | "en";
}

/**
 * Tier 1: Pure deterministic bilingual (AR/EN) local command parser.
 * Zero LLM tokens, zero network calls, <5ms execution.
 * Returns `null` when a prompt should route to Tier 2 cloud reasoning.
 */
export function parseTier1Command(
  rawInput: string,
  options: Tier1ParseOptions = {}
): Tier1ParseResult | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  const norm = normalizeText(raw);
  if (!norm) return null;

  if (isComplexPrompt(raw, norm)) return null;

  const currentRoute = options.currentRoute ?? "/chart";

  // 1. Destructive clear drawings (Safety-gated — NEVER executes silently!)
  if (
    hasAnyPhrase(norm, [
      "clear drawings",
      "clear all drawings",
      "delete drawings",
      "delete all drawings",
      "wipe drawings",
      "wipe all drawings",
      "remove all drawings",
      "امسح الرسومات",
      "احذف الرسومات",
      "مسح الرسومات",
      "حذف جميع الرسومات",
      "امسح كل الرسومات",
    ])
  ) {
    return {
      intent: "clear_drawings",
      actions: [
        {
          type: "request_clear_drawings",
          target_anchor: "drawing-rail-visibility-btn",
          label_ar: "طلب مسح الرسومات",
          label_en: "Request clear drawings",
          params: {},
        },
      ],
      replyAr: "هذا الإجراء يمسح الرسومات على الشارت. يرجى التأكيد من البطاقة أدناه.",
      replyEn: "Clearing drawings requires confirmation. Please confirm in the card below.",
    };
  }

  // 2. Theme toggle
  if (hasAnyPhrase(norm, ["light mode", "light theme", "الوضع الفاتح", "وضع فاتح", "ثيم فاتح", "المظهر الفاتح"])) {
    return {
      intent: "theme",
      actions: [
        {
          type: "set_theme",
          target_anchor: "topbar-theme-btn",
          label_ar: "تفعيل الوضع الفاتح",
          label_en: "Switch to light mode",
          params: { theme: "light" },
        },
      ],
      replyAr: "تم التبديل إلى الوضع الفاتح.",
      replyEn: "Switched to light mode.",
    };
  }
  if (hasAnyPhrase(norm, ["dark mode", "dark theme", "الوضع الداكن", "وضع داكن", "ثيم داكن", "الوضع الليلي", "المظهر الداكن"])) {
    return {
      intent: "theme",
      actions: [
        {
          type: "set_theme",
          target_anchor: "topbar-theme-btn",
          label_ar: "تفعيل الوضع الداكن",
          label_en: "Switch to dark mode",
          params: { theme: "dark" },
        },
      ],
      replyAr: "تم التبديل إلى الوضع الداكن.",
      replyEn: "Switched to dark mode.",
    };
  }

  // 3. Locale toggle
  if (hasAnyPhrase(norm, ["switch to arabic", "arabic mode", "arabic", "حول للعربي", "للعربي", "اللغه العربيه", "عربي"])) {
    return {
      intent: "locale",
      actions: [
        {
          type: "set_locale",
          target_anchor: "topbar-locale-btn",
          label_ar: "التبديل للعربية",
          label_en: "Switch to Arabic",
          params: { locale: "ar" },
        },
      ],
      replyAr: "تم التبديل إلى اللغة العربية (RTL).",
      replyEn: "Switched to Arabic (RTL).",
    };
  }
  if (hasAnyPhrase(norm, ["switch to english", "english mode", "english", "حول للانجليزي", "للانجليزي", "اللغه الانجليزيه", "انجليزي"])) {
    return {
      intent: "locale",
      actions: [
        {
          type: "set_locale",
          target_anchor: "topbar-locale-btn",
          label_ar: "التبديل للإنجليزية",
          label_en: "Switch to English",
          params: { locale: "en" },
        },
      ],
      replyAr: "تم التبديل إلى اللغة الإنجليزية (LTR).",
      replyEn: "Switched to English (LTR).",
    };
  }

  // 4. Drawings visibility
  if (hasAnyPhrase(norm, ["hide drawings", "اخف الرسومات", "اخفي الرسومات", "اخفاء الرسومات"])) {
    return {
      intent: "drawings_visibility",
      actions: [
        {
          type: "toggle_drawings_visibility",
          target_anchor: "drawing-rail-visibility-btn",
          label_ar: "إخفاء الرسومات",
          label_en: "Hide drawings",
          params: { visible: false },
        },
      ],
      replyAr: "تم إخفاء الرسومات على الشارت.",
      replyEn: "Drawings hidden.",
    };
  }
  if (hasAnyPhrase(norm, ["show drawings", "اظهر الرسومات", "اظهار الرسومات", "عرض الرسومات"])) {
    return {
      intent: "drawings_visibility",
      actions: [
        {
          type: "toggle_drawings_visibility",
          target_anchor: "drawing-rail-visibility-btn",
          label_ar: "إظهار الرسومات",
          label_en: "Show drawings",
          params: { visible: true },
        },
      ],
      replyAr: "تم إظهار الرسومات على الشارت.",
      replyEn: "Drawings visible.",
    };
  }

  // 5. Orderflow modes (footprint / volume bubbles / bar stats)
  const wantsDisable = hasAnyPhrase(norm, ["disable", "off", "hide", "remove", "stop", "عطل", "اوقف", "اطفئ", "اخف", "اخفي", "ازل", "احذف"]);
  if (hasAnyPhrase(norm, ["footprint", "الفوتبرنت", "فوتبرنت", "فوت برنت", "الفوت برنت"])) {
    const enabled = !wantsDisable;
    return {
      intent: "orderflow",
      actions: [
        {
          type: "toggle_orderflow",
          target_anchor: "topbar-indicators-btn",
          label_ar: enabled ? "تشغيل الفوتبرنت" : "إيقاف الفوتبرنت",
          label_en: enabled ? "Enable Footprint" : "Disable Footprint",
          params: { mode: "footprint", enabled },
        },
      ],
      replyAr: enabled ? "تم تفعيل وضع الفوتبرنت على الشارت." : "تم إيقاف وضع الفوتبرنت.",
      replyEn: enabled ? "Footprint mode enabled." : "Footprint mode disabled.",
    };
  }
  if (hasAnyPhrase(norm, ["volume bubbles", "volume bubble", "bubbles", "فقاعات الحجم", "فقاعات", "الفقاعات"])) {
    const enabled = !wantsDisable;
    return {
      intent: "orderflow",
      actions: [
        {
          type: "toggle_orderflow",
          target_anchor: "topbar-indicators-btn",
          label_ar: enabled ? "تفعيل فقاعات الحجم" : "إيقاف فقاعات الحجم",
          label_en: enabled ? "Enable Volume Bubbles" : "Disable Volume Bubbles",
          params: { mode: "volume-bubbles", enabled },
        },
      ],
      replyAr: enabled ? "تم تفعيل فقاعات الحجم." : "تم إيقاف فقاعات الحجم.",
      replyEn: enabled ? "Volume Bubbles enabled." : "Volume Bubbles disabled.",
    };
  }
  if (hasAnyPhrase(norm, ["bar stats", "احصائيات الشمعه", "احصائيات الشموع"])) {
    const enabled = !wantsDisable;
    return {
      intent: "orderflow",
      actions: [
        {
          type: "toggle_orderflow",
          target_anchor: "topbar-indicators-btn",
          label_ar: enabled ? "إظهار إحصائيات الشمعة" : "إخفاء إحصائيات الشمعة",
          label_en: enabled ? "Show Bar Stats" : "Hide Bar Stats",
          params: { mode: "bar-stats", enabled },
        },
      ],
      replyAr: enabled ? "تم إظهار شريط إحصائيات الشمعة." : "تم إخفاء شريط إحصائيات الشمعة.",
      replyEn: enabled ? "Bar stats strip enabled." : "Bar stats strip hidden.",
    };
  }

  // 6. Indicator add / remove
  const wantsAddInd = hasAnyPhrase(norm, ["add", "enable", "show", "put", "اضف", "اضافه", "شغل", "فعل", "اظهر", "اركب"]);
  const wantsRemoveInd = hasAnyPhrase(norm, ["remove", "delete", "disable", "hide", "ازل", "احذف", "امسح", "عطل", "اخف", "اخفي"]);
  const indEntry = INDICATOR_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (indEntry && (wantsAddInd || wantsRemoveInd)) {
    const mode = wantsRemoveInd && !wantsAddInd ? "remove" : "add";
    return {
      intent: "indicator",
      actions: [
        {
          type: "toggle_indicator",
          target_anchor: "topbar-indicators-btn",
          label_ar: mode === "add" ? `إضافة ${indEntry.label}` : `إزالة ${indEntry.label}`,
          label_en: mode === "add" ? `Add ${indEntry.label}` : `Remove ${indEntry.label}`,
          params: { defId: indEntry.defId, mode },
        },
      ],
      replyAr:
        mode === "add"
          ? `تمت إضافة مؤشر ${indEntry.label} إلى الشارت.`
          : `تمت إزالة مؤشر ${indEntry.label} من الشارت.`,
      replyEn:
        mode === "add"
          ? `Added ${indEntry.label} to the chart.`
          : `Removed ${indEntry.label} from the chart.`,
    };
  }

  // 7. Panel opens (check before route navigation so "open news" opens rail tab)
  const wantsOpen = hasAnyPhrase(norm, ["open", "show", "go", "switch", "take", "افتح", "افتحلي", "وريني", "عرض", "اظهر", "اذهب", "خذني", "ودني"]);
  const panelEntry = PANEL_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (panelEntry) {
    // Require either an open verb or a short exact phrase (<=2 words)
    if (wantsOpen || norm.split(" ").length <= 2) {
      return {
        intent: "open_panel",
        actions: [
          {
            type: "open_panel",
            target_anchor: panelEntry.anchor,
            label_ar: `فتح ${panelEntry.labelAr}`,
            label_en: `Open ${panelEntry.labelEn}`,
            params: { panel: panelEntry.panel },
          },
        ],
        replyAr: `تم فتح ${panelEntry.labelAr}.`,
        replyEn: `Opened ${panelEntry.labelEn}.`,
      };
    }
  }

  // 8. Route navigation
  const routeEntry = ROUTE_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (routeEntry) {
    const symCheck = findSymbolEntry(norm);
    const tfCheck = findTimeframeEntry(raw, norm);
    // Let symbol/timeframe handler win for `/chart` combined commands like "open gold 4h"
    if (!(routeEntry.path === "/chart" && (symCheck || tfCheck))) {
      return {
        intent: "navigate",
        actions: [
          {
            type: "navigate",
            target_anchor: null,
            label_ar: `الانتقال إلى ${routeEntry.labelAr}`,
            label_en: `Navigate to ${routeEntry.labelEn}`,
            params: { path: routeEntry.path },
          },
        ],
        replyAr: `جاري الانتقال إلى ${routeEntry.labelAr}.`,
        replyEn: `Navigating to ${routeEntry.labelEn}.`,
      };
    }
  }

  // 9. Symbol + timeframe combinations (or either alone)
  const symEntry = findSymbolEntry(norm);
  const tfEntry = findTimeframeEntry(raw, norm);
  if (symEntry || tfEntry) {
    const actions: ChatAction[] = [];
    const onChart = currentRoute === "/chart" || currentRoute.startsWith("/chart?");
    if (!onChart) {
      const params = new URLSearchParams();
      if (symEntry) params.set("symbol", symEntry.symbol);
      if (tfEntry) params.set("interval", tfEntry.tf);
      const qs = params.toString();
      actions.push({
        type: "navigate",
        target_anchor: "topbar-symbol-btn",
        label_ar: "فتح الشارت",
        label_en: "Open chart",
        params: { path: qs ? `/chart?${qs}` : "/chart" },
      });
    }
    if (symEntry) {
      actions.push({
        type: "set_symbol",
        target_anchor: "topbar-symbol-btn",
        label_ar: `فتح ${symEntry.labelAr}`,
        label_en: `Open ${symEntry.labelEn}`,
        params: { symbol: symEntry.symbol },
      });
    }
    if (tfEntry) {
      actions.push({
        type: "set_timeframe",
        target_anchor: "topbar-tf-bar",
        label_ar: `إطار ${tfEntry.labelAr}`,
        label_en: `Timeframe ${tfEntry.labelEn}`,
        params: { timeframe: tfEntry.tf },
      });
    }

    const replyAr =
      symEntry && tfEntry
        ? `تم فتح ${symEntry.labelAr} على إطار ${tfEntry.labelAr}.`
        : symEntry
          ? `تم فتح ${symEntry.labelAr}.`
          : `تم تغيير الإطار الزمني إلى ${tfEntry!.labelAr}.`;

    const replyEn =
      symEntry && tfEntry
        ? `Opened ${symEntry.labelEn} on ${tfEntry.labelEn}.`
        : symEntry
          ? `Opened ${symEntry.labelEn}.`
          : `Switched timeframe to ${tfEntry!.labelEn}.`;

    return {
      intent: "symbol_timeframe",
      actions,
      replyAr,
      replyEn,
    };
  }

  return null;
}
