// Curated multi-market asset directory (shared between web and api).
// Crypto routes directly to Binance Vision (live). Every other asset class is
// proxied through the Render FastAPI backend (Yahoo Finance, delayed data).

export type AssetClass = "crypto" | "forex" | "us" | "metals" | "indices" | "egx";

export type NonCryptoAssetClass = Exclude<AssetClass, "crypto">;

export interface AssetEntry {
  symbol: string;
  nameEn: string;
  nameAr: string;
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
  { symbol: "BTCUSDT", nameEn: "Bitcoin", nameAr: "بيتكوين" },
  { symbol: "ETHUSDT", nameEn: "Ethereum", nameAr: "إيثريوم" },
  { symbol: "BNBUSDT", nameEn: "BNB", nameAr: "بي إن بي" },
  { symbol: "SOLUSDT", nameEn: "Solana", nameAr: "سولانا" },
  { symbol: "XRPUSDT", nameEn: "XRP", nameAr: "ريبل" },
  { symbol: "ADAUSDT", nameEn: "Cardano", nameAr: "كاردانو" },
  { symbol: "DOGEUSDT", nameEn: "Dogecoin", nameAr: "دوجكوين" },
  { symbol: "AVAXUSDT", nameEn: "Avalanche", nameAr: "أفالانش" },
  { symbol: "LINKUSDT", nameEn: "Chainlink", nameAr: "تشين لينك" },
  { symbol: "TRXUSDT", nameEn: "TRON", nameAr: "ترون" },
];

export const FOREX_ASSETS: AssetEntry[] = [
  { symbol: "EURUSD=X", nameEn: "EUR/USD", nameAr: "يورو / دولار" },
  { symbol: "GBPUSD=X", nameEn: "GBP/USD", nameAr: "إسترليني / دولار" },
  { symbol: "USDJPY=X", nameEn: "USD/JPY", nameAr: "دولار / ين" },
  { symbol: "AUDUSD=X", nameEn: "AUD/USD", nameAr: "أسترالي / دولار" },
  { symbol: "USDCAD=X", nameEn: "USD/CAD", nameAr: "دولار / كندي" },
  { symbol: "USDCHF=X", nameEn: "USD/CHF", nameAr: "دولار / فرنك" },
  { symbol: "NZDUSD=X", nameEn: "NZD/USD", nameAr: "نيوزيلندي / دولار" },
  { symbol: "EURGBP=X", nameEn: "EUR/GBP", nameAr: "يورو / إسترليني" },
];

export const US_ASSETS: AssetEntry[] = [
  { symbol: "AAPL", nameEn: "Apple", nameAr: "أبل" },
  { symbol: "NVDA", nameEn: "NVIDIA", nameAr: "إنفيديا" },
  { symbol: "TSLA", nameEn: "Tesla", nameAr: "تسلا" },
  { symbol: "MSFT", nameEn: "Microsoft", nameAr: "مايكروسوفت" },
  { symbol: "AMZN", nameEn: "Amazon", nameAr: "أمازون" },
  { symbol: "GOOGL", nameEn: "Alphabet", nameAr: "ألفابت" },
  { symbol: "META", nameEn: "Meta", nameAr: "ميتا" },
  { symbol: "AMD", nameEn: "AMD", nameAr: "إيه إم دي" },
  { symbol: "NFLX", nameEn: "Netflix", nameAr: "نتفليكس" },
  { symbol: "JPM", nameEn: "JPMorgan", nameAr: "جيه بي مورغان" },
];

export const METALS_ASSETS: AssetEntry[] = [
  { symbol: "GC=F", nameEn: "Gold", nameAr: "الذهب" },
  { symbol: "SI=F", nameEn: "Silver", nameAr: "الفضة" },
  { symbol: "CL=F", nameEn: "Crude Oil", nameAr: "النفط الخام" },
  { symbol: "NG=F", nameEn: "Natural Gas", nameAr: "الغاز الطبيعي" },
  { symbol: "HG=F", nameEn: "Copper", nameAr: "النحاس" },
  { symbol: "PL=F", nameEn: "Platinum", nameAr: "البلاتين" },
];

export const INDICES_ASSETS: AssetEntry[] = [
  { symbol: "^GSPC", nameEn: "S&P 500", nameAr: "إس آند بي 500" },
  { symbol: "^IXIC", nameEn: "Nasdaq", nameAr: "ناسداك" },
  { symbol: "^DJI", nameEn: "Dow Jones", nameAr: "داو جونز" },
  { symbol: "^RUT", nameEn: "Russell 2000", nameAr: "راسل 2000" },
  { symbol: "^VIX", nameEn: "VIX", nameAr: "مؤشر التقلب" },
];

export const EGX_ASSETS: AssetEntry[] = [
  { symbol: "COMI.CA", nameEn: "Commercial International Bank", nameAr: "البنك التجاري الدولي" },
  { symbol: "TMGH.CA", nameEn: "Talaat Moustafa Group", nameAr: "طلعت مصطفى" },
  { symbol: "EAST.CA", nameEn: "Eastern Company", nameAr: "الشرقية" },
  { symbol: "HRHO.CA", nameEn: "EFG Hermes", nameAr: "إي إف جي هيرميس" },
  { symbol: "SWDY.CA", nameEn: "Suez Cement", nameAr: "سويس للأسمنت" },
  { symbol: "ABUK.CA", nameEn: "Abu Qir Fertilizer", nameAr: "أبو قير للأسمدة" },
  { symbol: "MFPC.CA", nameEn: "Misr Fertilizers (MOPCO)", nameAr: "مصر للأسمدة" },
  { symbol: "ORWE.CA", nameEn: "Oriental Weavers", nameAr: "النساجون الشرقيون" },
  { symbol: "ESRS.CA", nameEn: "Elsewedy Electric", nameAr: "ال السويدي إليكتريك" },
  { symbol: "SKPC.CA", nameEn: "Sidi Kerir Petrochemicals", nameAr: "سيدي كرير للبتروكيماويات" },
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