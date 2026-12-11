export type StoreListing = {
  slug: string;
  scriptId?: string;
  ownerId?: string;
  developerKey: string;
  developer: string;
  titleAr: string;
  titleEn: string;
  kind: "indicator" | "strategy" | "tool";
  language: "mersadscript" | "js_wasm";
  isOverlay: boolean;
  isPrivateRuntime?: boolean;
  rating: number | null;
  users: number;
  priceLabelAr: string;
  priceLabelEn: string;
  descAr: string;
  descEn: string;
  source: string;
  isCommunity?: boolean;
};

export const CURATED_STORE_ITEMS: StoreListing[] = [
  {
    slug: "smc-liquidity-sweep",
    titleAr: "كاشف سحب السيولة والأوردر بلوك",
    titleEn: "SMC Liquidity Sweep & Order Block",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "MersadLab",
    developer: "MersadLab",
    rating: 4.9,
    users: 1420,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد قمم وقيعان السيولة المكسورة مع مناطق الطلب المؤسسية FVG وOB تلقائياً.",
    descEn: "Highlights institutional stop-hunts, fair value gaps, and unmitigated order blocks.",
    source: `indicator "SMC Liquidity Pro" overlay
input lb = 20 "Sweep Lookback" (5..100)
let hh = highest(high, lb)
let ll = lowest(low, lb)
draw hh name "BSL" color blue width 1 style dashed
draw ll name "SSL" color orange width 1 style dashed`,
  },
  {
    slug: "adaptive-vwap-expert",
    titleAr: "خبير التداول على VWAP والانحراف",
    titleEn: "Mean Reversion VWAP Expert",
    kind: "strategy",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "QuantArabia",
    developer: "QuantArabia",
    rating: 4.8,
    users: 890,
    priceLabelAr: "مجاني (نسخة المجتمع)",
    priceLabelEn: "Free Community",
    descAr: "استراتيجية ارتداد آلية تدخل عند انحراف السعر عن المتوسط الحجمي مع تقرير R:R كامل.",
    descEn: "Automated mean-reversion strategy with full trade list and drawdown telemetry.",
    source: `strategy "Adaptive Mean Expert" overlay
input len = 21 "Period" (5..100)
let mid = ema(close, len)
let dev = stdev(close, len)
draw mid + dev name "Upper" color red width 1
draw mid - dev name "Lower" color green width 1
if crossup(close, mid - dev) then
  buy
end
if crossdown(close, mid + dev) then
  sell
end`,
  },
  {
    slug: "gold-session-breakout",
    titleAr: "كسر جلسات الذهب والفوركس",
    titleEn: "London / NY Session Range Breakout",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "Dr. Mahdy Lab",
    developer: "Dr. Mahdy Lab",
    rating: 4.7,
    users: 1150,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد نطاق التجميع للجلسة الآسيوية وإشارات الاختراق الحقيقي في لندن ونيويورك.",
    descEn: "Tracks range contraction into high-probability London/NY breakout triggers.",
    source: `indicator "Session Breakout" overlay
input len = 14 "ATR Window" (5..50)
let hi = highest(high, len)
let lo = lowest(low, len)
draw hi name "Range High" color green width 1
draw lo name "Range Low" color red width 1`,
  },
  {
    slug: "btc-dominance-macro",
    titleAr: "مؤشر دوران السيولة مع البيتكوين",
    titleEn: "BTC Cross-Market Liquidity Gauge",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: false,
    developerKey: "CryptoPulse",
    developer: "CryptoPulse",
    rating: 4.9,
    users: 740,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يستخدم بيانات BTCUSDT المتقاطعة لقياس تفوق العملات البديلة عبر دالة other().",
    descEn: "Cross-symbol script benchmarking active chart performance vs BTCUSDT.",
    source: `indicator "BTC Benchmark" pane
let btc = other("BTCUSDT", "close")
let rel = (close / btc) * 1000
draw rel name "RelStrength" color purple width 2`,
  },
];
