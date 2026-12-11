export type StoreListing = {
  slug: string;
  scriptId?: string;
  ownerId?: string;
  developerKey: string;
  developer: string;
  developerVerified?: boolean;
  titleAr: string;
  titleEn: string;
  kind: "indicator" | "strategy" | "tool";
  language: "mersadscript" | "js_wasm";
  isOverlay: boolean;
  isPrivateRuntime?: boolean;
  isFeatured?: boolean;
  rating: number | null;
  ratingCount?: number;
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
    titleAr: "كاشف سحب السيولة والأوردر بلوك وفجوات القيمة",
    titleEn: "SMC Liquidity Sweep, FVG & Order Block",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "MersadLab",
    developer: "MersadLab",
    developerVerified: true,
    rating: null,
    ratingCount: 0,
    users: 1420,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد اختراقات قمم وقيعان السيولة (BSL/SSL)، فجوات القيمة العادلة الثلاثية (FVG)، وشموع الأوردر بلوك تلقائياً.",
    descEn: "Detects BSL/SSL liquidity sweeps, 3-bar Fair Value Gaps (FVG), and bullish/bearish Order Blocks.",
    source: `indicator "SMC Liquidity, FVG & OB" overlay
input lb = 20 "Sweep Lookback" (5..100)
let prev_hi = highest(high[1], lb)
let prev_lo = lowest(low[1], lb)
draw prev_hi name "BSL" color sky width 1 style dashed
draw prev_lo name "SSL" color amber width 1 style dashed

let bull_sweep = low < prev_lo and close > prev_lo
let bear_sweep = high > prev_hi and close < prev_hi
let bull_fvg = low > high[2] and close[1] > open[1]
let bear_fvg = high < low[2] and close[1] < open[1]

if bull_sweep then
  mark below "Sweep ↑" color mint
end
if bear_sweep then
  mark above "Sweep ↓" color rose
end
if bull_fvg then
  new_box(bar - 2, high[2], bar + 6, low, mint, fade(mint, 0.14))
end
if bear_fvg then
  new_box(bar - 2, low[2], bar + 6, high, rose, fade(rose, 0.14))
end`,
  },
  {
    slug: "adaptive-vwap-expert",
    titleAr: "خبير التداول على VWAP وقنوات التشتت الحجمي",
    titleEn: "Mean Reversion VWAP Bands Expert",
    kind: "strategy",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "QuantArabia",
    developer: "QuantArabia",
    developerVerified: true,
    rating: null,
    ratingCount: 0,
    users: 890,
    priceLabelAr: "مجاني (نسخة المجتمع)",
    priceLabelEn: "Free Community",
    descAr: "استراتيجية ارتداد آلية مبنية على دالة vwap() الحقيقية مع قنوات التشتت السعري وتقارير R:R الكاملة.",
    descEn: "Automated mean-reversion strategy built on cumulative vwap() and volatility dispersion bands.",
    source: `expert "VWAP Mean Reversion Expert" overlay
option capital 10000
option fee 0.05
option size 50
input len = 20 "Band Lookback" (5..100)
input mult = 2 "Band Multiplier" (1..4)

let v = vwap()
let disp = stdev(close, len) * mult
let upper = v + disp
let lower = v - disp

draw v name "VWAP" color gold width 2
draw upper name "Upper Band" color rose width 1 style dashed
draw lower name "Lower Band" color mint width 1 style dashed

if crossup(close, lower) then
  buy
  stop low - atr(14) * 1.4
  target v + disp * 0.6
end
if crossdown(close, upper) then
  sell
  stop high + atr(14) * 1.4
  target v - disp * 0.6
end`,
  },
  {
    slug: "gold-session-breakout",
    titleAr: "كسر جلسات الذهب والفوركس (آسيا -> لندن/نيويورك)",
    titleEn: "Asian Range -> London / NY Session Breakout",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: true,
    developerKey: "MersadX Session Lab",
    developer: "MersadX Session Lab",
    developerVerified: true,
    rating: null,
    ratingCount: 0,
    users: 1150,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد قمة وقاع الجلسة الآسيوية (UTC 00:00–07:00) بدالة in_session() ويعطي إشارات اختراق الجلسة الأوروبية والأمريكية.",
    descEn: "Captures Asian session accumulation high/low with in_session() and flags London/NY breakouts.",
    source: `indicator "Asian -> London Breakout" overlay
keep asia_hi = high
keep asia_lo = low
let is_asia = in_session("0000-0700")
let is_ldn_ny = in_session("0700-1700")

if is_asia then
  if not is_asia[1] then
    asia_hi := high
    asia_lo := low
  else
    asia_hi := max(asia_hi, high)
    asia_lo := min(asia_lo, low)
  end
end

draw asia_hi name "Asia High" as steps color mint width 1
draw asia_lo name "Asia Low" as steps color rose width 1

if is_ldn_ny and crossup(close, asia_hi) then
  mark below "LDN ↑" color mint
end
if is_ldn_ny and crossdown(close, asia_lo) then
  mark above "LDN ↓" color rose
end`,
  },
  {
    slug: "btc-dominance-macro",
    titleAr: "مؤشر دوران السيولة وهيمنة البيتكوين (BTC.D)",
    titleEn: "BTC.D Dominance & Altcoin Liquidity Gauge",
    kind: "indicator",
    language: "mersadscript",
    isOverlay: false,
    developerKey: "CryptoPulse",
    developer: "CryptoPulse",
    developerVerified: true,
    rating: null,
    ratingCount: 0,
    users: 740,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يستخدم بيانات هيمنة البيتكوين (BTC.D) وسعر BTCUSDT المتقاطع لقياس تدفق السيولة بين البيتكوين والعملات البديلة.",
    descEn: "Cross-symbol rotation script combining BTC.D dominance and BTCUSDT benchmark ratios.",
    source: `indicator "BTC.D & Liquidity Rotation" pane
let btcd = other("BTC.D", "close")
let btc = other("BTCUSDT", "close")
let rel = (close / max(1e-9, btc)) * 1000
draw btcd name "BTC.D %" color gold width 2
draw ema(rel, 14) name "Alt/BTC EMA" color accent width 2`,
  },
];
