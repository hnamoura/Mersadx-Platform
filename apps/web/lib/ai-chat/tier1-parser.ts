import type { Timeframe } from "@/lib/stores/market-store";
import type { ChartType, SplitLayout } from "@/lib/stores/market-store";
import type { ChatAction, Tier1ParseResult } from "@/lib/ai-chat/types";
import {
  formatSchoolSelectionLabel,
  resolveSchoolRequest,
} from "@/lib/ai-chat/school-resolver";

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

const CHART_TYPE_ENTRIES: Array<{ type: ChartType; aliases: string[]; labelAr: string; labelEn: string }> = [
  { type: "hollow-heikin", aliases: ["hollow heikin ashi", "hollow heikin", "هايكين اشي مجوف", "هايكن اشي مجوف"], labelAr: "هايكين آشي مجوف", labelEn: "Hollow Heikin Ashi" },
  { type: "heikin-ashi", aliases: ["heikin ashi", "heikin-ashi", "heiken ashi", "هايكين اشي", "هايكن اشي", "هيكن اشي"], labelAr: "هايكين آشي", labelEn: "Heikin Ashi" },
  { type: "hollow-candles", aliases: ["hollow candles", "hollow candle", "شموع مجوفه"], labelAr: "شموع مجوفة", labelEn: "Hollow Candles" },
  { type: "hollow-up", aliases: ["hollow up", "مجوفه صاعد"], labelAr: "شموع مجوفة صاعدة", labelEn: "Hollow Up" },
  { type: "hollow-down", aliases: ["hollow down", "مجوفه هابط"], labelAr: "شموع مجوفة هابطة", labelEn: "Hollow Down" },
  { type: "volume-candles", aliases: ["volume candles", "شموع الحجم"], labelAr: "شموع الحجم", labelEn: "Volume Candles" },
  { type: "candles", aliases: ["candlesticks", "candlestick", "candles", "شموع يابانيه", "الشموع اليابانيه", "شارت شموع", "شموع عاديه"], labelAr: "شموع يابانية", labelEn: "Candles" },
  { type: "ohlc", aliases: ["ohlc bars", "ohlc", "bar chart", "bars chart", "اعمدة ohlc", "شارت بار", "بار"], labelAr: "أعمدة OHLC", labelEn: "OHLC Bars" },
  { type: "hlc-area", aliases: ["hlc area", "مساحة hlc"], labelAr: "مساحة HLC", labelEn: "HLC Area" },
  { type: "area", aliases: ["area chart", "area", "مساحي", "شارت مساحي", "مساحة"], labelAr: "مساحي", labelEn: "Area" },
  { type: "line-markers", aliases: ["line with markers", "line markers", "خط بنقاط"], labelAr: "خط بنقاط", labelEn: "Line with Markers" },
  { type: "line-break", aliases: ["line break", "فاصل الخطوط"], labelAr: "فاصل الخطوط", labelEn: "Line Break" },
  { type: "step-line", aliases: ["step line", "خط متدرج"], labelAr: "خط متدرج", labelEn: "Step Line" },
  { type: "smooth-line", aliases: ["smooth line", "خط انسيابي"], labelAr: "خط انسيابي", labelEn: "Smooth Line" },
  { type: "line", aliases: ["line chart", "شارت خطي", "خطي", "رسم خطي"], labelAr: "شارت خطي", labelEn: "Line Chart" },
  { type: "columns", aliases: ["columns chart", "columns", "اعمدة"], labelAr: "أعمدة", labelEn: "Columns" },
  { type: "baseline", aliases: ["baseline chart", "baseline", "خط الاساس"], labelAr: "خط الأساس", labelEn: "Baseline" },
  { type: "histogram-bar", aliases: ["histogram bar", "histogram", "هيستوجرام"], labelAr: "هيستوجرام", labelEn: "Histogram" },
  { type: "range-bar", aliases: ["range bars", "range bar", "اعمدة المدى"], labelAr: "أعمدة المدى", labelEn: "Range Bars" },
  { type: "kagi-style", aliases: ["kagi chart", "kagi", "كاجي", "شارت كاجي"], labelAr: "كاجي", labelEn: "Kagi" },
  { type: "renko-style", aliases: ["renko chart", "renko", "رينكو", "شارت رينكو"], labelAr: "رينكو", labelEn: "Renko" },
  { type: "point-figure", aliases: ["point and figure", "point figure", "p&f", "النقطة والشكل"], labelAr: "النقطة والشكل", labelEn: "Point & Figure" },
];

const LAYOUT_ENTRIES: Array<{ layout: SplitLayout; aliases: string[]; labelAr: string; labelEn: string }> = [
  { layout: "1x1", aliases: ["1x1", "single chart", "one chart", "reset layout", "شارت واحد", "رجع شارت واحد", "شاشة واحدة", "شاشه واحده"], labelAr: "شارت واحد (1×1)", labelEn: "Single Chart (1x1)" },
  { layout: "2x2", aliases: ["2x2", "four charts", "4 charts", "quad layout", "اربع شارتات", "4 شارتات", "اربع شاشات"], labelAr: "أربع شارتات (2×2)", labelEn: "4-Chart Grid (2x2)" },
  { layout: "1x2", aliases: ["1x2", "vertical split"], labelAr: "شارتين عمودياً (1×2)", labelEn: "Split Vertical (1x2)" },
  { layout: "2x1", aliases: ["2x1", "two charts", "2 charts", "split chart", "split screen", "قسم الشاشه لشارتين", "قسم الشاشه", "شارتين", "2 شارت"], labelAr: "شارتين (2×1)", labelEn: "Split 2 Charts (2x1)" },
  { layout: "1x3", aliases: ["1x3", "three charts", "3 charts", "ثلاث شارتات", "3 شارتات"], labelAr: "ثلاث شارتات (1×3)", labelEn: "3 Charts (1x3)" },
  { layout: "2x3", aliases: ["2x3", "6 charts", "ست شارتات", "6 شارتات"], labelAr: "ست شارتات (2×3)", labelEn: "6 Charts (2x3)" },
  { layout: "3x2", aliases: ["3x2"], labelAr: "تخطيط (3×2)", labelEn: "3x2 Grid" },
  { layout: "4x2", aliases: ["4x2", "8 charts", "ثمان شارتات", "8 شارتات"], labelAr: "ثماني شارتات (4×2)", labelEn: "8 Charts (4x2)" },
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

const COMPLEX_INTENT_PATTERNS: RegExp[] = [
  /\b(analyz\w*|analys\w*|forecast\w*|predict\w*|scenario\w*|outlook|setup|entry|target\w*|invalidation|support|resistance|bias|signal\w*|trend\s+direction|bullish\s+or\s+bearish|should\s+i|recommend\w*|buy\s+or\s+sell|compare|explain|why|how|what\s+is|what\s+are|what\s+happened|tell\s+me|summariz\w*|review|coach\w*|audit)\b/i,
  /\b(write|create|build|generate|code|program|fix|debug|repair|pine|mersadscript|quickjs|strategy|backtest|custom\s+indicator|auto[\s-]?draw|draw\s+(?:analysis|levels?|zones?|support|resistance|lines?|trend\w*|fib\w*|fvg|ob|order\s*blocks?|liquidity|structure|patterns?)|plot\s+|mark\s+)\b/i,
  /\b(fed|fomc|cpi|nfp|inflation|powell|interest\s+rate|macro|earnings|headline|breaking|latest\s+news|why\s+did)\b/i,
  /\b(find|scan|filter|sort\s+by|rank\s+by|oversold|overbought|volume\s+over|high\s+volume|top\s+gainers|top\s+losers|screener\s+with)\b/i,
  /(حلل|تحليل|توقع|توقعات|سيناريو|رايك|ما\s+رايك|شو\s+رايك|هل\s+اشتري|هل\s+ابيع|توصيه|دعم\s+ومقاومه|اشرح|لماذا|ليش|كيف|ما\s+هو|ما\s+هي|ماذا|اخر\s+اخبار|الفيدرالي|التضخم|الفائده|الوظائف|اكتب|برمج|صمم|انشئ|عدل|اصلح|استراتيجيه|مؤشر\s+مخصص|ارسم\s+تحليل|ارسم\s+الدعم|ارسم\s+المقاومه|ارسم\s+(?:المستويات|مستويات|المناطق|مناطق|الخطوط|الترند|الفيبو|فيبوناتشي|السيوله|النماذج)|قارن|راجع|لخص|نصيحه|اداء\s+تداولي|نقاط\s+ضعفي|اخبرني|رتب|فلتر|ابحث|الاعلي\s+تغيرا|الحجم\s+العالي|تشبع\s+بيعي|تشبع\s+شرائي|جوله\s+تعليميه)/,
  /\b(alert\s+me|set\s+alert|create\s+alert|buy\s+\d|sell\s+\d|place\s+order|paper\s+order|long\s+\d|short\s+\d)\b/i,
  /(نبهني|اضبط\s+تنبيه|انشئ\s+تنبيه|اشتر\s+\d|بع\s+\d|امر\s+شراء|امر\s+بيع|صفقه\s+وهميه|ورقي)/,
];

const COMPOUND_EN_RE =
  /\b(?:and|then|also|plus)\s+(?:analyze|analyse|check|show|draw|plot|mark|add|remove|open|find|scan|filter|write|build|create|explain|compare|review|summarize|tell|alert|buy|sell|place|switch|set|enable|disable|hide|clear)\b/i;

const COMPOUND_AR_RE =
  /(?:^|\s)(?:ثم\s+|و)(?:حلل|ارسم|اكتب|اضف|افتح|اعرض|اظهر|اخف|شغل|عطل|فعل|نبهني|اشتر|بع|قارن|راجع|اشرح|لخص|اخبرني|ابحث|فلتر|حول|بدل|امسح|احذف)/;

const CHART_LOCATION_TAIL_AR = "(?:\\s+(?:من\\s+علي\\s+الشارت|من\\s+الشارت|علي\\s+الشارت|في\\s+الشارت|بالكامل|كلها|الكل))?";
const CHART_LOCATION_TAIL_EN = "(?:\\s+(?:from|on|off)\\s+(?:the\\s+)?chart|\\s+completely)?";

const CLEAR_AI_DRAWINGS_AR_RE = new RegExp(
  `^(?:من\\s+فضلك\\s+|لو\\s+سمحت\\s+)?(?:امسح|احذف|مسح|حذف|شيل|ازل|ازاله)\\s+(?:جميع\\s+|كل\\s+)?(?:رسومات\\s+(?:الذكاء(?:\\s+الاصطناعي)?|ai|التحليل\\s+الذكي)|التحليل(?:\\s+الذكي)?)${CHART_LOCATION_TAIL_AR}$`
);
const CLEAR_AI_DRAWINGS_EN_RE = new RegExp(
  `^(?:please\\s+)?(?:clear|delete|remove|wipe)\\s+(?:all\\s+)?(?:the\\s+)?ai\\s+(?:drawings?|overlays?|analysis)${CHART_LOCATION_TAIL_EN}$`
);

const CLEAR_ALL_DRAWINGS_AR_RE = new RegExp(
  `^(?:من\\s+فضلك\\s+|لو\\s+سمحت\\s+)?(?:(?:احذف|امسح|حذف|مسح|شيل|ازل|ازاله)\\s+(?:جميع\\s+|كل\\s+|كافه\\s+|كامل\\s+)?(?:الرسومات|رسومات|الرسوم|رسوم)|(?:نظف|تنظيف)\\s+(?:الشارت|الرسم\\s+البياني))${CHART_LOCATION_TAIL_AR}$`
);
const CLEAR_ALL_DRAWINGS_EN_RE = new RegExp(
  `^(?:please\\s+)?(?:(?:clear|delete|remove|wipe)\\s+(?:all\\s+)?(?:the\\s+|chart\\s+|my\\s+)?drawings?|clean\\s+(?:the\\s+)?chart)${CHART_LOCATION_TAIL_EN}$`
);

const HIDE_DRAWINGS_AR_RE = new RegExp(
  `^(?:اخف|اخفي|اخفاء)\\s+(?:جميع\\s+|كل\\s+)?(?:الرسومات|الرسوم)${CHART_LOCATION_TAIL_AR}$`
);
const SHOW_DRAWINGS_AR_RE = new RegExp(
  `^(?:اظهر|اظهار|اعرض|عرض)\\s+(?:جميع\\s+|كل\\s+)?(?:الرسومات|الرسوم)${CHART_LOCATION_TAIL_AR}$`
);
const HIDE_DRAWINGS_EN_RE = new RegExp(
  `^hide\\s+(?:all\\s+)?(?:the\\s+)?drawings?${CHART_LOCATION_TAIL_EN}$`
);
const SHOW_DRAWINGS_EN_RE = new RegExp(
  `^show\\s+(?:all\\s+)?(?:the\\s+)?drawings?${CHART_LOCATION_TAIL_EN}$`
);

const MUTATION_OR_ANALYSIS_VERB_RE =
  /(?:^|\s)(?:احذف|امسح|شيل|ازل|ارسم|حلل|اكتب|اضف|غير|حذف|مسح|رسم|تحليل|اخف|اخفي|اظهر|عطل|فعل|شغل|نظف|تراجع|delete|clear|remove|draw|analyze|analyse|write|add|change|hide|show|clean|wipe|undo)(?:$|\s)/;

const EXPLICIT_CHART_NAV_RE =
  /^(?:(?:خذني|ودني|روح|اذهب|انتقل|توجه|رجعني)\s+(?:للشارت|الي\s+الشارت|علي\s+الشارت|لصفحه\s+الشارت)|افتح\s+صفحه\s+الشارت|الشارت|شارت|الرسم\s+البياني|(?:go\s+to|take\s+me\s+to|navigate\s+to|switch\s+to|open)\s+(?:the\s+)?chart(?:\s+page)?|chart)$/;

function isComplexPrompt(raw: string, normalized: string): boolean {
  if (normalized.split(" ").length > 10) return true;
  if (/[؟?]/.test(raw) && normalized.split(" ").length >= 3) return true;
  if (COMPOUND_EN_RE.test(normalized) || COMPOUND_AR_RE.test(normalized)) return true;
  for (const rx of COMPLEX_INTENT_PATTERNS) {
    if (rx.test(normalized) || rx.test(raw)) return true;
  }
  return false;
}

function matchScreenerQuantCommand(norm: string): Tier1ParseResult | null {
  if (!norm) return null;

  const isScreenerContext = hasAnyPhrase(norm, [
    "سكرينر", "السكرينر", "للسكرينر", "ماسح السوق", "الماسح", "الفرز",
    "screener", "scanner",
  ]);

  // 1) Actionable signals (EV LCB > 0)
  if (
    hasAnyPhrase(norm, [
      "الاشارات القابله للتنفيذ",
      "اشارات قابله للتنفيذ",
      "عملات قابله للتنفيذ",
      "فرص قابله للتنفيذ",
      "actionable quant signals",
      "actionable signals",
      "actionable coins",
      "ev lcb",
    ])
  ) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "الإشارات القابلة للتنفيذ",
          label_en: "Actionable Quant Signals",
          params: { preset: "quant", filter: "actionable", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي على وضع «إشارات ما قبل الحركة» مع تصفية الإشارات القابلة للتنفيذ (EV LCB > 0).",
      replyEn: "Opened Quant Screener on Quant Signals with Actionable (EV LCB > 0) filter active.",
    };
  }

  // 2) New / Flipped transitions
  if (
    hasAnyPhrase(norm, [
      "الاشارات الجديده",
      "اشارات جديده",
      "دخول جديد",
      "اشارات منقلبه",
      "new or flipped",
      "new flipped signals",
      "flipped signals",
    ])
  ) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "دخول جديد / انقلاب",
          label_en: "New / Flipped Signals",
          params: { preset: "quant", filter: "new-or-flipped", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي على الإشارات الجديدة والمنقلبة.",
      replyEn: "Opened Quant Screener filtered to New / Flipped signals.",
    };
  }

  // 3) Regime filters
  if (hasAnyPhrase(norm, ["ضغط التقلب", "ضغط تقلب", "coil regime", "coil coins", "regime coil"])) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "عملات ضغط التقلب (Coil)",
          label_en: "Coil Regime Coins",
          params: { preset: "quant", filter: "regime-coil", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي وتصفية عملات نظام ضغط التقلب (Coil).",
      replyEn: "Opened Quant Screener filtered to Coil regime coins.",
    };
  }
  if (hasAnyPhrase(norm, ["ضغط التصفيه", "ضغط تصفيه", "squeeze stress", "squeeze coins"])) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "عملات ضغط التصفية (Squeeze Stress)",
          label_en: "Squeeze Stress Coins",
          params: { preset: "quant", filter: "regime-squeeze_stress", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي وتصفية عملات ضغط التصفية (Squeeze Stress).",
      replyEn: "Opened Quant Screener filtered to Squeeze Stress regime coins.",
    };
  }
  if (hasAnyPhrase(norm, ["عملات الاتجاه", "نظام الاتجاه", "trend regime", "trend coins"])) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "عملات الاتجاه (Trend)",
          label_en: "Trend Regime Coins",
          params: { preset: "quant", filter: "regime-trend", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي وتصفية عملات نظام الاتجاه (Trend).",
      replyEn: "Opened Quant Screener filtered to Trend regime coins.",
    };
  }
  if (hasAnyPhrase(norm, ["عملات التذبذب", "نظام التذبذب", "chop regime", "chop coins"])) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "عملات التذبذب (Chop)",
          label_en: "Chop Regime Coins",
          params: { preset: "quant", filter: "regime-chop", mode: "ta" },
        },
      ],
      replyAr: "تم فتح الماسح الكمي وتصفية عملات نظام التذبذب (Chop).",
      replyEn: "Opened Quant Screener filtered to Chop regime coins.",
    };
  }

  // 4) Whale > Retail Divergence
  if (
    hasAnyPhrase(norm, [
      "الحيتان فيها اكثر من التجزئه",
      "الحيتان اكثر من التجزئه",
      "الحيتان اكبر من التجزئه",
      "تباين الحيتان",
      "whale greater than retail",
      "whales greater than retail",
      "whales > retail",
      "whale retail divergence",
    ])
  ) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "تباين الحيتان > التجزئة",
          label_en: "Whales > Retail",
          params: { preset: "derivatives", filter: "whale-gt-retail", mode: "ta" },
        },
      ],
      replyAr: "تم فتح السكرينر على «المشتقات ونسب L/S» مع تصفية العملات التي تتفوق فيها مراكز الحيتان على التجزئة.",
      replyEn: "Opened Screener on Derivatives & L/S filtered to Whales > Retail.",
    };
  }

  // 5) Negative Funding
  if (hasAnyPhrase(norm, ["تمويل سالب", "التمويل السالب", "negative funding"])) {
    return {
      intent: "screener_filter",
      actions: [
        {
          type: "apply_screener_filter",
          target_anchor: null,
          label_ar: "تمويل سالب",
          label_en: "Negative Funding",
          params: { preset: "derivatives", filter: "negative-funding", mode: "ta" },
        },
      ],
      replyAr: "تم فتح السكرينر على «المشتقات ونسب L/S» مع تصفية العملات ذات التمويل السالب.",
      replyEn: "Opened Screener on Derivatives & L/S filtered to Negative Funding.",
    };
  }

  // 6) Screener presets (Derivatives & L/S, Spot vs Perp Flow, Quant Signals)
  if (isScreenerContext) {
    if (hasAnyPhrase(norm, ["مشتقات", "المشتقات", "نسب l/s", "derivatives", "l/s", "open interest"])) {
      return {
        intent: "screener_filter",
        actions: [
          {
            type: "apply_screener_filter",
            target_anchor: null,
            label_ar: "المشتقات ونسب L/S",
            label_en: "Derivatives & L/S",
            params: { preset: "derivatives", mode: "ta" },
          },
        ],
        replyAr: "تم فتح السكرينر على عرض «المشتقات ونسب L/S».",
        replyEn: "Opened Screener on the Derivatives & L/S view.",
      };
    }
    if (hasAnyPhrase(norm, ["تدفق السبوت", "سبوت ومشتقات", "spot perp", "spot vs perp", "flow"])) {
      return {
        intent: "screener_filter",
        actions: [
          {
            type: "apply_screener_filter",
            target_anchor: null,
            label_ar: "تدفق السبوت والمشتقات",
            label_en: "Spot vs. Perp Flow",
            params: { preset: "flow", mode: "ta" },
          },
        ],
        replyAr: "تم فتح السكرينر على عرض «تدفق السبوت والمشتقات».",
        replyEn: "Opened Screener on the Spot vs. Perp Flow view.",
      };
    }
    if (hasAnyPhrase(norm, ["اشارات ما قبل الحركه", "كمي", "الكمي", "quant", "quant signals"])) {
      return {
        intent: "screener_filter",
        actions: [
          {
            type: "apply_screener_filter",
            target_anchor: null,
            label_ar: "إشارات ما قبل الحركة",
            label_en: "Quant Signals",
            params: { preset: "quant", mode: "ta" },
          },
        ],
        replyAr: "تم فتح السكرينر على عرض «إشارات ما قبل الحركة».",
        replyEn: "Opened Screener on the Quant Signals view.",
      };
    }
  }

  return null;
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
 * Hands-free zero-press execution for drawings (+ undo), school switching,
 * chart types, layouts, watchlist, view actions, and indicators.
 */
export function parseTier1Command(
  rawInput: string,
  options: Tier1ParseOptions = {}
): Tier1ParseResult | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  const norm = normalizeText(raw);
  if (!norm) return null;

  // 0a. Undo drawings — ALWAYS instant Tier 1
  if (
    hasAnyPhrase(norm, [
      "تراجع",
      "رجع الرسومات",
      "استعد الرسومات",
      "ارجع الرسومات",
      "undo drawings",
      "restore drawings",
      "undo clear",
      "undo",
    ])
  ) {
    return {
      intent: "undo_drawings",
      actions: [
        {
          type: "undo_drawings",
          target_anchor: null,
          label_ar: "استعادة الرسومات",
          label_en: "Restore drawings",
          params: {},
        },
      ],
      replyAr: "تمت استعادة الرسومات المحذوفة.",
      replyEn: "Restored cleared drawings.",
    };
  }

  // 0b. Clear AI-only drawings + live AI overlay — instant Tier 1 (preserves manual drawings!)
  if (
    CLEAR_AI_DRAWINGS_AR_RE.test(norm) ||
    CLEAR_AI_DRAWINGS_EN_RE.test(norm) ||
    hasAnyPhrase(norm, [
      "امسح رسومات الذكاء الاصطناعي",
      "امسح رسومات ai",
      "احذف رسومات الذكاء الاصطناعي",
      "امسح التحليل",
      "احذف التحليل",
      "clear ai drawings",
      "delete ai drawings",
      "remove ai drawings",
      "clear ai analysis",
    ])
  ) {
    return {
      intent: "clear_ai_drawings",
      actions: [
        {
          type: "clear_ai_drawings",
          target_anchor: "drawing-rail-visibility-btn",
          label_ar: "مسح رسومات الذكاء الاصطناعي",
          label_en: "Clear AI drawings",
          params: { clearOverlay: true },
        },
      ],
      replyAr: "تم مسح رسومات الذكاء الاصطناعي والتحليل الذكي مع الإبقاء على رسوماتك اليدوية. قل «تراجع» لاستعادتها.",
      replyEn: "Cleared AI drawings and AI overlay while keeping your manual drawings. Say 'undo' to restore.",
    };
  }

  // 0c. Instant clear ALL drawings + live AI overlay + Undo stack (ZERO ConfirmationCard!)
  if (
    CLEAR_ALL_DRAWINGS_AR_RE.test(norm) ||
    CLEAR_ALL_DRAWINGS_EN_RE.test(norm) ||
    hasAnyPhrase(norm, [
      "clear drawings",
      "clear all drawings",
      "delete drawings",
      "delete all drawings",
      "wipe drawings",
      "wipe all drawings",
      "remove all drawings",
      "clear chart drawings",
      "clean chart",
      "امسح الرسومات",
      "احذف الرسومات",
      "مسح الرسومات",
      "حذف جميع الرسومات",
      "امسح كل الرسومات",
      "احذف كل الرسومات",
      "احذف جميع الرسومات",
      "شيل الرسومات",
      "ازل كل الرسومات",
      "نظف الشارت",
      "نظف الشارت بالكامل",
    ])
  ) {
    return {
      intent: "clear_drawings",
      actions: [
        {
          type: "clear_drawings",
          target_anchor: "drawing-rail-visibility-btn",
          label_ar: "مسح جميع الرسومات",
          label_en: "Clear all drawings",
          params: { clearAI: true },
        },
      ],
      replyAr: "تم مسح جميع الرسومات والتحليل الذكي. قل «تراجع» لاستعادتها.",
      replyEn: "Cleared all drawings and AI overlay. Say 'undo' to restore.",
    };
  }

  // 0c-bis. Drawings visibility (STRICTLY before route navigation so "على الشارت" never hijacks)
  if (
    HIDE_DRAWINGS_AR_RE.test(norm) ||
    HIDE_DRAWINGS_EN_RE.test(norm) ||
    hasAnyPhrase(norm, ["hide drawings", "اخف الرسومات", "اخفي الرسومات", "اخفاء الرسومات"])
  ) {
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
  if (
    SHOW_DRAWINGS_AR_RE.test(norm) ||
    SHOW_DRAWINGS_EN_RE.test(norm) ||
    hasAnyPhrase(norm, ["show drawings", "اظهر الرسومات", "اظهار الرسومات", "عرض الرسومات"])
  ) {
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

  // 0d. Pure AI school switch / lookback / overlay toggle (no analyze/draw/explain/question intent)
  const schoolCheck = resolveSchoolRequest(raw);
  if (
    (schoolCheck.schools !== null ||
      schoolCheck.lookback !== null ||
      schoolCheck.enableOverlay !== null) &&
    !schoolCheck.hasAnalysisIntent &&
    !isComplexPrompt(raw, norm) &&
    !findSymbolEntry(norm) &&
    !findTimeframeEntry(raw, norm) &&
    norm.split(" ").length <= 8
  ) {
    const params: Record<string, unknown> = {};
    if (schoolCheck.schools !== null) params.schools = schoolCheck.schools;
    if (schoolCheck.lookback !== null) params.lookback = schoolCheck.lookback;
    if (schoolCheck.enableOverlay !== null) params.enableOverlay = schoolCheck.enableOverlay;

    const labelAr = schoolCheck.schools
      ? formatSchoolSelectionLabel(schoolCheck.schools, "ar")
      : "";
    const labelEn = schoolCheck.schools
      ? formatSchoolSelectionLabel(schoolCheck.schools, "en")
      : "";

    const partsAr: string[] = [];
    const partsEn: string[] = [];
    if (labelAr) {
      partsAr.push(`تم التبديل إلى مدرسة ${labelAr}`);
      partsEn.push(`Switched AI school to ${labelEn}`);
    }
    if (schoolCheck.lookback !== null) {
      partsAr.push(`نافذة التحليل: آخر ${schoolCheck.lookback} شمعة`);
      partsEn.push(`lookback: ${schoolCheck.lookback} bars`);
    }
    if (schoolCheck.enableOverlay !== null) {
      partsAr.push(
        schoolCheck.enableOverlay ? "تم تشغيل التحليل الذكي" : "تم إخفاء التحليل الذكي"
      );
      partsEn.push(
        schoolCheck.enableOverlay ? "AI overlay enabled" : "AI overlay hidden"
      );
    }

    return {
      intent: "school_switch",
      actions: [
        {
          type: "set_ai_schools",
          target_anchor: "topbar-ai-btn",
          label_ar: labelAr ? `مدرسة ${labelAr}` : "إعدادات التحليل الذكي",
          label_en: labelEn ? `School: ${labelEn}` : "AI Settings",
          params,
        },
      ],
      replyAr: `${partsAr.join(" · ")}.`,
      replyEn: `${partsEn.join(" · ")}.`,
    };
  }

  // 0e. Clear all indicators — instant Tier 1
  if (
    hasAnyPhrase(norm, [
      "clear indicators",
      "clear all indicators",
      "remove all indicators",
      "امسح كل المؤشرات",
      "احذف كل المؤشرات",
      "امسح المؤشرات",
      "احذف المؤشرات",
    ])
  ) {
    return {
      intent: "clear_indicators",
      actions: [
        {
          type: "clear_indicators",
          target_anchor: "topbar-indicators-btn",
          label_ar: "مسح كل المؤشرات",
          label_en: "Clear all indicators",
          params: {},
        },
      ],
      replyAr: "تم مسح جميع المؤشرات من الشارت.",
      replyEn: "Cleared all indicators from the chart.",
    };
  }

  // 0f. Chart View & Screenshot actions
  if (
    hasAnyPhrase(norm, [
      "كبر الشارت",
      "تكبير الشارت",
      "زوم ان",
      "zoom in",
    ])
  ) {
    return {
      intent: "chart_view",
      actions: [{ type: "chart_view_action", params: { action: "zoom_in" } }],
      replyAr: "تم تكبير الشارت.",
      replyEn: "Zoomed in.",
    };
  }
  if (
    hasAnyPhrase(norm, [
      "صغر الشارت",
      "تصغير الشارت",
      "زوم اوت",
      "zoom out",
    ])
  ) {
    return {
      intent: "chart_view",
      actions: [{ type: "chart_view_action", params: { action: "zoom_out" } }],
      replyAr: "تم تصغير الشارت.",
      replyEn: "Zoomed out.",
    };
  }
  if (
    hasAnyPhrase(norm, [
      "رجع الشارت لاخر شمعه",
      "رجع الشارت",
      "اخر شمعه",
      "reset view",
      "reset chart",
      "scroll to latest",
    ])
  ) {
    return {
      intent: "chart_view",
      actions: [{ type: "chart_view_action", params: { action: "reset_view" } }],
      replyAr: "تم إعادة الشارت إلى آخر شمعة.",
      replyEn: "Chart reset to latest candle.",
    };
  }
  if (
    hasAnyPhrase(norm, [
      "صور الشارت",
      "صوره للشارت",
      "لقطه شاشه",
      "لقطه للشارت",
      "screenshot chart",
      "take screenshot",
      "screenshot",
      "export chart",
    ])
  ) {
    return {
      intent: "chart_view",
      actions: [{ type: "chart_view_action", params: { action: "screenshot" } }],
      replyAr: "تم تصدير صورة الشارت.",
      replyEn: "Exported chart screenshot.",
    };
  }

  // 0g. Watchlist add/remove
  const wantsWatchlistAdd = hasAnyPhrase(norm, ["اضف", "اضافه", "add"]) &&
    hasAnyPhrase(norm, ["قائمه المراقبه", "المراقبه", "المفضله", "watchlist", "favorites"]);
  const wantsWatchlistRemove = hasAnyPhrase(norm, ["احذف", "ازل", "امسح", "remove", "delete"]) &&
    hasAnyPhrase(norm, ["قائمه المراقبه", "المراقبه", "المفضله", "watchlist", "favorites"]);
  if (wantsWatchlistAdd || wantsWatchlistRemove) {
    const symMatch = findSymbolEntry(norm);
    if (symMatch) {
      const isAdd = wantsWatchlistAdd && !wantsWatchlistRemove;
      return {
        intent: "watchlist",
        actions: [
          {
            type: isAdd ? "watchlist_add" : "watchlist_remove",
            target_anchor: "right-rail-tab-watchlist",
            label_ar: isAdd ? `إضافة ${symMatch.symbol}` : `حذف ${symMatch.symbol}`,
            label_en: isAdd ? `Add ${symMatch.symbol}` : `Remove ${symMatch.symbol}`,
            params: { symbol: symMatch.symbol },
          },
        ],
        replyAr: isAdd
          ? `تمت إضافة ${symMatch.labelAr} إلى قائمة المراقبة.`
          : `تم حذف ${symMatch.labelAr} من قائمة المراقبة.`,
        replyEn: isAdd
          ? `Added ${symMatch.labelEn} to your watchlist.`
          : `Removed ${symMatch.labelEn} from your watchlist.`,
      };
    }
  }

  // 0h. Multi-pane Split Layouts
  const layoutEntry = LAYOUT_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (layoutEntry && norm.split(" ").length <= 6 && !isComplexPrompt(raw, norm)) {
    return {
      intent: "layout",
      actions: [
        {
          type: "set_layout",
          label_ar: layoutEntry.labelAr,
          label_en: layoutEntry.labelEn,
          params: { layout: layoutEntry.layout },
        },
      ],
      replyAr: `تم تغيير التخطيط إلى ${layoutEntry.labelAr}.`,
      replyEn: `Switched layout to ${layoutEntry.labelEn}.`,
    };
  }

  // 0i. Chart Types (all 22)
  const chartTypeEntry = CHART_TYPE_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (chartTypeEntry && norm.split(" ").length <= 7 && !isComplexPrompt(raw, norm)) {
    return {
      intent: "chart_type",
      actions: [
        {
          type: "set_chart_type",
          label_ar: chartTypeEntry.labelAr,
          label_en: chartTypeEntry.labelEn,
          params: { chartType: chartTypeEntry.type },
        },
      ],
      replyAr: `تم تغيير نوع الشارت إلى ${chartTypeEntry.labelAr}.`,
      replyEn: `Switched chart type to ${chartTypeEntry.labelEn}.`,
    };
  }

  // 0j. Phase G Screener Preset & Quant Filter Voice/Text Commands (0-token local control)
  const screenerQuantCmd = matchScreenerQuantCommand(norm);
  if (screenerQuantCmd) {
    return screenerQuantCmd;
  }

  if (isComplexPrompt(raw, norm)) return null;

  const currentRoute = options.currentRoute ?? "/chart";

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

  // 4. Drawings visibility is evaluated above (0c-bis) strictly before route navigation

  // 5. Orderflow modes
  const wantsDisable = hasAnyPhrase(norm, [
    "disable", "off", "hide", "remove", "stop",
    "عطل", "اوقف", "اطفئ", "اطفي", "اخف", "اخفي", "ازل", "احذف",
  ]);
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
  const wantsRemoveInd = hasAnyPhrase(norm, ["remove", "delete", "disable", "hide", "ازل", "احذف", "امسح", "عطل", "اطفي", "اطفئ", "اخف", "اخفي"]);
  const indEntry = INDICATOR_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (indEntry && (wantsAddInd || wantsRemoveInd)) {
    const isRemove = wantsRemoveInd && !wantsAddInd;
    return {
      intent: "indicator",
      actions: [
        {
          type: isRemove ? "remove_indicator" : "toggle_indicator",
          target_anchor: "topbar-indicators-btn",
          label_ar: isRemove ? `إزالة ${indEntry.label}` : `إضافة ${indEntry.label}`,
          label_en: isRemove ? `Remove ${indEntry.label}` : `Add ${indEntry.label}`,
          params: isRemove
            ? { defId: indEntry.defId }
            : { defId: indEntry.defId, mode: "add" },
        },
      ],
      replyAr: isRemove
        ? `تمت إزالة مؤشر ${indEntry.label} من الشارت.`
        : `تمت إضافة مؤشر ${indEntry.label} إلى الشارت.`,
      replyEn: isRemove
        ? `Removed ${indEntry.label} from the chart.`
        : `Added ${indEntry.label} to the chart.`,
    };
  }

  // 7. Panel opens
  const wantsOpen = hasAnyPhrase(norm, ["open", "show", "go", "switch", "take", "افتح", "افتحلي", "وريني", "عرض", "اظهر", "اذهب", "خذني", "ودني"]);
  const panelEntry = PANEL_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (panelEntry) {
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

  // 8. Route navigation (STRICTLY after all chart-mutation commands)
  const routeEntry = ROUTE_ENTRIES.find((e) => hasAnyPhrase(norm, e.aliases));
  if (routeEntry) {
    const symCheck = findSymbolEntry(norm);
    const tfCheck = findTimeframeEntry(raw, norm);
    const isChartRoute = routeEntry.path === "/chart";
    const blockedChartNav =
      isChartRoute &&
      (symCheck ||
        tfCheck ||
        MUTATION_OR_ANALYSIS_VERB_RE.test(norm) ||
        !EXPLICIT_CHART_NAV_RE.test(norm));
    if (!blockedChartNav) {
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

  // 9. Symbol + timeframe combinations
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
