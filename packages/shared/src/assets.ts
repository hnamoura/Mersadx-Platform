// Curated multi-market asset directory (shared between web and api).
// Crypto routes directly to Binance Vision (live). Every other asset class is
// proxied through the Render FastAPI backend (Yahoo Finance, delayed data).

export type AssetClass = "crypto" | "forex" | "us" | "metals" | "indices" | "egx";

export type NonCryptoAssetClass = Exclude<AssetClass, "crypto">;

export interface AssetEntry {
  symbol: string;
  nameEn: string;
  nameAr: string;
  aliases?: string[];
}

export interface AssetClassDef {
  value: AssetClass;
  labelEn: string;
  labelAr: string;
  delayed: boolean;
}

export const ASSET_CLASSES: AssetClassDef[] = [
  { value: "crypto", labelEn: "Crypto", labelAr: "العملات الرقمية", delayed: false },
  { value: "forex", labelEn: "Forex", labelAr: "الفوركس", delayed: true },
  { value: "us", labelEn: "US Stocks", labelAr: "الأسهم الأمريكية", delayed: true },
  { value: "metals", labelEn: "Metals", labelAr: "المعادن والطاقة", delayed: true },
  { value: "indices", labelEn: "Indices", labelAr: "المؤشرات", delayed: true },
  { value: "egx", labelEn: "EGX", labelAr: "البورصة المصرية", delayed: true },
];

export const CRYPTO_ASSETS: AssetEntry[] = [
  { symbol: "BTCUSDT", nameEn: "Bitcoin", nameAr: "بيتكوين", aliases: ["btc", "bitcoin", "بيتكوين"] },
  { symbol: "ETHUSDT", nameEn: "Ethereum", nameAr: "إيثريوم", aliases: ["eth", "ethereum", "إيثيريوم"] },
  { symbol: "BNBUSDT", nameEn: "BNB", nameAr: "بي إن بي", aliases: ["bnb", "binance"] },
  { symbol: "SOLUSDT", nameEn: "Solana", nameAr: "سولانا", aliases: ["sol", "solana", "سولانا"] },
  { symbol: "XRPUSDT", nameEn: "XRP", nameAr: "ريبل", aliases: ["xrp", "ripple", "ريبل"] },
  { symbol: "ADAUSDT", nameEn: "Cardano", nameAr: "كاردانو", aliases: ["ada", "cardano"] },
  { symbol: "DOGEUSDT", nameEn: "Dogecoin", nameAr: "دوجكوين", aliases: ["doge", "dogecoin"] },
  { symbol: "AVAXUSDT", nameEn: "Avalanche", nameAr: "أفالانش", aliases: ["avax", "avalanche"] },
  { symbol: "LINKUSDT", nameEn: "Chainlink", nameAr: "تشين لينك", aliases: ["link", "chainlink"] },
  { symbol: "TRXUSDT", nameEn: "TRON", nameAr: "ترون", aliases: ["trx", "tron"] },
];

export const FOREX_ASSETS: AssetEntry[] = [
  { symbol: "EURUSD=X", nameEn: "EUR/USD", nameAr: "يورو / دولار", aliases: ["eurusd", "euro dollar", "eur/usd", "يورو دولار"] },
  { symbol: "GBPUSD=X", nameEn: "GBP/USD", nameAr: "إسترليني / دولار", aliases: ["gbpusd", "pound dollar", "cable", "جنيه دولار"] },
  { symbol: "USDJPY=X", nameEn: "USD/JPY", nameAr: "دولار / ين", aliases: ["usdjpy", "dollar yen", "دولار ين"] },
  { symbol: "AUDUSD=X", nameEn: "AUD/USD", nameAr: "أسترالي / دولار", aliases: ["audusd", "aussie"] },
  { symbol: "USDCAD=X", nameEn: "USD/CAD", nameAr: "دولار / كندي", aliases: ["usdcad", "loonie"] },
  { symbol: "USDCHF=X", nameEn: "USD/CHF", nameAr: "دولار / فرنك", aliases: ["usdchf", "swissie"] },
  { symbol: "NZDUSD=X", nameEn: "NZD/USD", nameAr: "نيوزيلندي / دولار", aliases: ["nzdusd", "kiwi"] },
  { symbol: "EURGBP=X", nameEn: "EUR/GBP", nameAr: "يورو / إسترليني", aliases: ["eurgbp"] },
];

export const US_ASSETS: AssetEntry[] = [
  { symbol: "AAPL", nameEn: "Apple", nameAr: "أبل", aliases: ["apple", "iphone"] },
  { symbol: "NVDA", nameEn: "NVIDIA", nameAr: "إنفيديا", aliases: ["nvidia", "gpu"] },
  { symbol: "TSLA", nameEn: "Tesla", nameAr: "تسلا", aliases: ["tesla", "musk"] },
  { symbol: "MSFT", nameEn: "Microsoft", nameAr: "مايكروسوفت", aliases: ["microsoft"] },
  { symbol: "AMZN", nameEn: "Amazon", nameAr: "أمازون", aliases: ["amazon"] },
  { symbol: "GOOGL", nameEn: "Alphabet", nameAr: "ألفابت", aliases: ["google", "alphabet", "جوجل"] },
  { symbol: "META", nameEn: "Meta", nameAr: "ميتا", aliases: ["facebook", "meta", "فيسبوك"] },
  { symbol: "AMD", nameEn: "AMD", nameAr: "إيه إم دي", aliases: ["amd"] },
  { symbol: "NFLX", nameEn: "Netflix", nameAr: "نتفليكس", aliases: ["netflix"] },
  { symbol: "JPM", nameEn: "JPMorgan", nameAr: "جيه بي مورغان", aliases: ["jpmorgan", "chase"] },
];

export const METALS_ASSETS: AssetEntry[] = [
  { symbol: "GC=F", nameEn: "Gold", nameAr: "الذهب", aliases: ["gold", "xau", "xauusd", "ذهب"] },
  { symbol: "SI=F", nameEn: "Silver", nameAr: "الفضة", aliases: ["silver", "xag", "xagusd", "فضة"] },
  { symbol: "CL=F", nameEn: "Crude Oil", nameAr: "النفط الخام", aliases: ["oil", "wti", "crude", "usoil", "نفط", "بترول"] },
  { symbol: "NG=F", nameEn: "Natural Gas", nameAr: "الغاز الطبيعي", aliases: ["natgas", "gas", "غاز"] },
  { symbol: "HG=F", nameEn: "Copper", nameAr: "النحاس", aliases: ["copper", "نحاس"] },
  { symbol: "PL=F", nameEn: "Platinum", nameAr: "البلاتين", aliases: ["platinum", "بلاتين"] },
];

export const INDICES_ASSETS: AssetEntry[] = [
  { symbol: "^GSPC", nameEn: "S&P 500", nameAr: "إس آند بي 500", aliases: ["spx", "sp500", "us500", "es"] },
  { symbol: "^IXIC", nameEn: "Nasdaq", nameAr: "ناسداك", aliases: ["nasdaq", "us100", "nas100", "qqq", "ناسداك"] },
  { symbol: "^DJI", nameEn: "Dow Jones", nameAr: "داو جونز", aliases: ["dow", "us30", "djia", "داو"] },
  { symbol: "^RUT", nameEn: "Russell 2000", nameAr: "راسل 2000", aliases: ["russell", "us2000"] },
  { symbol: "^VIX", nameEn: "VIX", nameAr: "مؤشر التقلب", aliases: ["vix", "volatility", "fear"] },
];

export const EGX_ASSETS: AssetEntry[] = [
  { symbol: "COMI.CA", nameEn: "Commercial International Bank", nameAr: "البنك التجاري الدولي", aliases: ["cib", "comi", "التجاري الدولي"] },
  { symbol: "TMGH.CA", nameEn: "Talaat Moustafa Group", nameAr: "طلعت مصطفى", aliases: ["tmgh", "talaat moustafa"] },
  { symbol: "EAST.CA", nameEn: "Eastern Company", nameAr: "الشرقية", aliases: ["east", "eastern tobacco"] },
  { symbol: "HRHO.CA", nameEn: "EFG Hermes", nameAr: "إي إف جي هيرميس", aliases: ["hrho", "efg", "hermes"] },
  { symbol: "SWDY.CA", nameEn: "Suez Cement", nameAr: "سويس للأسمنت", aliases: ["swdy"] },
  { symbol: "ABUK.CA", nameEn: "Abu Qir Fertilizer", nameAr: "أبو قير للأسمدة", aliases: ["abuk"] },
  { symbol: "MFPC.CA", nameEn: "Misr Fertilizers (MOPCO)", nameAr: "مصر للأسمدة", aliases: ["mfpc", "mopco"] },
  { symbol: "ORWE.CA", nameEn: "Oriental Weavers", nameAr: "النساجون الشرقيون", aliases: ["orwe"] },
  { symbol: "ESRS.CA", nameEn: "Elsewedy Electric", nameAr: "السويدي إليكتريك", aliases: ["esrs", "elsewedy"] },
  { symbol: "SKPC.CA", nameEn: "Sidi Kerir Petrochemicals", nameAr: "سيدي كرير للبتروكيماويات", aliases: ["skpc"] },
];

export const CURATED_ASSETS: Record<AssetClass, AssetEntry[]> = {
  crypto: CRYPTO_ASSETS,
  forex: FOREX_ASSETS,
  us: US_ASSETS,
  metals: METALS_ASSETS,
  indices: INDICES_ASSETS,
  egx: EGX_ASSETS,
};

export function getCuratedAssets(assetClass: AssetClass): AssetEntry[] {
  return CURATED_ASSETS[assetClass] ?? [];
}

export function getAssetClassDef(assetClass: AssetClass): AssetClassDef {
  return ASSET_CLASSES.find((c) => c.value === assetClass) ?? ASSET_CLASSES[0];
}

export function isCryptoSymbol(symbol: string): boolean {
  const s = symbol.toUpperCase();
  if (CRYPTO_ASSETS.some((a) => a.symbol === s)) return true;
  return s.endsWith("USDT");
}

// Resolve the asset class for a symbol. Curated lists win; otherwise fall back
// to lightweight suffix heuristics so arbitrary Yahoo/Binance symbols route OK.
export function detectAssetClass(symbol: string): AssetClass {
  const s = symbol.toUpperCase();
  for (const def of ASSET_CLASSES) {
    if (CURATED_ASSETS[def.value].some((a) => a.symbol === s)) return def.value;
  }
  if (s.endsWith("USDT")) return "crypto";
  if (s.endsWith(".CA")) return "egx";
  if (s.startsWith("^")) return "indices";
  if (s.endsWith("=F")) return "metals";
  if (s.endsWith("=X")) return "forex";
  return "us";
}

// Returns the delayed (non-crypto) asset class for a symbol, or null when the
// symbol is served live by Binance Vision.
export function delayedAssetClass(symbol: string): NonCryptoAssetClass | null {
  const cls = detectAssetClass(symbol);
  return cls === "crypto" ? null : cls;
}

export function isDelayedSymbol(symbol: string): boolean {
  return delayedAssetClass(symbol) !== null;
}

export type SectorKey = "all" | "l1" | "defi" | "ai" | "meme";

export const SECTOR_OPTIONS: { key: SectorKey; ar: string; en: string }[] = [
  { key: "all", ar: "الكل", en: "All" },
  { key: "l1", ar: "الطبقة الأولى L1", en: "Layer 1" },
  { key: "defi", ar: "تمويل لا مركزي DeFi", en: "DeFi" },
  { key: "ai", ar: "الذكاء الاصطناعي AI", en: "AI" },
  { key: "meme", ar: "عملات الميم Meme", en: "Meme" },
];

export const SECTOR_SYMBOLS: Record<Exclude<SectorKey, "all">, Set<string>> = {
  l1: new Set([
    "BTC", "ETH", "SOL", "BNB", "ADA", "AVAX", "TRX", "TON", "DOT",
    "NEAR", "SUI", "APT", "ATOM", "ALGO", "SEI", "INJ", "KAS", "FTM", "XRP",
  ]),
  defi: new Set([
    "UNI", "AAVE", "LINK", "MKR", "LDO", "CRV", "SNX", "COMP", "DYDX",
    "GMX", "PENDLE", "JUP", "RUNE", "CAKE", "SUSHI", "1INCH", "ENA",
  ]),
  ai: new Set([
    "TAO", "FET", "RENDER", "RNDR", "NEAR", "WLD", "ARKM", "AKT",
    "GRT", "THETA", "IO", "PHB", "NFP",
  ]),
  meme: new Set([
    "DOGE", "SHIB", "PEPE", "WIF", "BONK", "FLOKI", "BOME", "MEME",
    "TURBO", "PEOPLE", "NEIRO", "POPCAT", "NOT",
  ]),
};

export function getCryptoSector(symbol: string): Exclude<SectorKey, "all"> | null {
  const base = symbol.toUpperCase().replace(/USDT$/, "");
  for (const key of ["l1", "defi", "ai", "meme"] as const) {
    if (SECTOR_SYMBOLS[key].has(base)) return key;
  }
  return null;
}