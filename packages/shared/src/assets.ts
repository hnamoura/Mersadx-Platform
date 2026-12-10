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
  { symbol: "EURJPY=X", nameEn: "EUR/JPY", nameAr: "يورو / ين", aliases: ["eurjpy"] },
  { symbol: "GBPJPY=X", nameEn: "GBP/JPY", nameAr: "إسترليني / ين", aliases: ["gbpjpy", "geppy"] },
  { symbol: "AUDJPY=X", nameEn: "AUD/JPY", nameAr: "أسترالي / ين", aliases: ["audjpy"] },
  { symbol: "EURCHF=X", nameEn: "EUR/CHF", nameAr: "يورو / فرنك", aliases: ["eurchf"] },
  { symbol: "EURCAD=X", nameEn: "EUR/CAD", nameAr: "يورو / كندي", aliases: ["eurcad"] },
  { symbol: "GBPAUD=X", nameEn: "GBP/AUD", nameAr: "إسترليني / أسترالي", aliases: ["gbpaud"] },
  { symbol: "EURAUD=X", nameEn: "EUR/AUD", nameAr: "يورو / أسترالي", aliases: ["euraud"] },
  { symbol: "CHFJPY=X", nameEn: "CHF/JPY", nameAr: "فرنك / ين", aliases: ["chfjpy"] },
  { symbol: "USDTRY=X", nameEn: "USD/TRY", nameAr: "دولار / ليرة تركية", aliases: ["usdtry", "lira"] },
  { symbol: "USDSAR=X", nameEn: "USD/SAR", nameAr: "دولار / ريال سعودي", aliases: ["usdsar", "riyal", "ريال"] },
  { symbol: "USDAED=X", nameEn: "USD/AED", nameAr: "دولار / درهم إماراتي", aliases: ["usdaed", "dirham"] },
  { symbol: "USDEGP=X", nameEn: "USD/EGP", nameAr: "دولار / جنيه مصري", aliases: ["usdegp", "egp", "جنيه مصري"] },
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
  { symbol: "QQQ", nameEn: "Invesco QQQ", nameAr: "صندوق ناسداك QQQ", aliases: ["qqq", "nasdaq etf"] },
  { symbol: "SPY", nameEn: "SPDR S&P 500", nameAr: "صندوق SPY", aliases: ["spy", "sp500 etf"] },
  { symbol: "AVGO", nameEn: "Broadcom", nameAr: "برودكوم", aliases: ["broadcom", "avgo"] },
  { symbol: "ORCL", nameEn: "Oracle", nameAr: "أوراكل", aliases: ["oracle"] },
  { symbol: "CRM", nameEn: "Salesforce", nameAr: "سيلزفورس", aliases: ["salesforce"] },
  { symbol: "PLTR", nameEn: "Palantir", nameAr: "بالانتير", aliases: ["palantir"] },
  { symbol: "COIN", nameEn: "Coinbase", nameAr: "كوين بيس", aliases: ["coinbase"] },
  { symbol: "MSTR", nameEn: "Strategy (MSTR)", nameAr: "مايكروستراتيجي", aliases: ["microstrategy", "strategy"] },
  { symbol: "ARM", nameEn: "Arm Holdings", nameAr: "آرم هولدينغز", aliases: ["arm"] },
  { symbol: "INTC", nameEn: "Intel", nameAr: "إنتل", aliases: ["intel"] },
  { symbol: "MU", nameEn: "Micron Technology", nameAr: "مايكرون", aliases: ["micron"] },
  { symbol: "COST", nameEn: "Costco", nameAr: "كوستكو", aliases: ["costco"] },
  { symbol: "WMT", nameEn: "Walmart", nameAr: "وول مارت", aliases: ["walmart"] },
  { symbol: "V", nameEn: "Visa", nameAr: "فيزا", aliases: ["visa"] },
  { symbol: "MA", nameEn: "Mastercard", nameAr: "ماستركارد", aliases: ["mastercard"] },
  { symbol: "DIS", nameEn: "Walt Disney", nameAr: "ديزني", aliases: ["disney"] },
  { symbol: "UBER", nameEn: "Uber", nameAr: "أوبر", aliases: ["uber"] },
  { symbol: "BRK-B", nameEn: "Berkshire Hathaway", nameAr: "بيركشاير هاثاواي", aliases: ["berkshire", "buffett"] },
];

export const METALS_ASSETS: AssetEntry[] = [
  { symbol: "GC=F", nameEn: "Gold", nameAr: "الذهب", aliases: ["gold", "xau", "xauusd", "ذهب"] },
  { symbol: "SI=F", nameEn: "Silver", nameAr: "الفضة", aliases: ["silver", "xag", "xagusd", "فضة"] },
  { symbol: "CL=F", nameEn: "Crude Oil WTI", nameAr: "النفط الخام WTI", aliases: ["oil", "wti", "crude", "usoil", "نفط", "بترول"] },
  { symbol: "BZ=F", nameEn: "Brent Crude Oil", nameAr: "نفط برنت", aliases: ["brent", "ukoil", "برنت"] },
  { symbol: "NG=F", nameEn: "Natural Gas", nameAr: "الغاز الطبيعي", aliases: ["natgas", "gas", "غاز"] },
  { symbol: "HG=F", nameEn: "Copper", nameAr: "النحاس", aliases: ["copper", "نحاس"] },
  { symbol: "PL=F", nameEn: "Platinum", nameAr: "البلاتين", aliases: ["platinum", "بلاتين"] },
  { symbol: "PA=F", nameEn: "Palladium", nameAr: "البلاديوم", aliases: ["palladium", "بلاديوم"] },
];

export const INDICES_ASSETS: AssetEntry[] = [
  { symbol: "DX-Y.NYB", nameEn: "US Dollar Index (DXY)", nameAr: "مؤشر الدولار الأمريكي DXY", aliases: ["dxy", "dollar", "usd index", "الدولار"] },
  { symbol: "^GSPC", nameEn: "S&P 500", nameAr: "إس آند بي 500", aliases: ["spx", "sp500", "us500", "es"] },
  { symbol: "^IXIC", nameEn: "Nasdaq Composite", nameAr: "ناسداك المركب", aliases: ["nasdaq", "us100", "nas100", "qqq", "ناسداك"] },
  { symbol: "^NDX", nameEn: "Nasdaq 100", nameAr: "ناسداك 100", aliases: ["ndx", "us100", "nas100"] },
  { symbol: "^DJI", nameEn: "Dow Jones", nameAr: "داو جونز", aliases: ["dow", "us30", "djia", "داو"] },
  { symbol: "^RUT", nameEn: "Russell 2000", nameAr: "راسل 2000", aliases: ["russell", "us2000"] },
  { symbol: "^VIX", nameEn: "VIX Volatility", nameAr: "مؤشر التقلب", aliases: ["vix", "volatility", "fear"] },
  { symbol: "^FTSE", nameEn: "FTSE 100", nameAr: "فوتسي 100 البريطاني", aliases: ["ftse", "uk100"] },
  { symbol: "^GDAXI", nameEn: "DAX Germany", nameAr: "داكس الألماني", aliases: ["dax", "de40", "ger40"] },
  { symbol: "^N225", nameEn: "Nikkei 225", nameAr: "نيكاي 225 الياباني", aliases: ["nikkei", "jp225"] },
  { symbol: "^CASE30", nameEn: "EGX 30", nameAr: "المؤشر المصري الثلاثيني", aliases: ["egx30", "case30", "مصر 30"] },
  { symbol: "BTC.D", nameEn: "Bitcoin Dominance %", nameAr: "هيمنة البيتكوين BTC.D", aliases: ["btcd", "btc dominance", "dominance", "هيمنة البيتكوين"] },
  { symbol: "ETH.D", nameEn: "Ethereum Dominance %", nameAr: "هيمنة الإيثريوم ETH.D", aliases: ["ethd", "eth dominance", "هيمنة الإيثريوم"] },
  { symbol: "USDT.D", nameEn: "Tether Dominance %", nameAr: "هيمنة التيثر USDT.D", aliases: ["usdtd", "usdt dominance", "stablecoin dominance"] },
  { symbol: "TOTAL", nameEn: "Crypto Total Market Cap ($B)", nameAr: "إجمالي القيمة السوقية ($B)", aliases: ["total", "total market cap", "القيمة السوقية"] },
  { symbol: "TOTAL2", nameEn: "Crypto Cap Excl. BTC ($B)", nameAr: "القيمة السوقية عدا بيتكوين ($B)", aliases: ["total2", "altcoin market cap", "altcoins"] },
  { symbol: "TOTAL3", nameEn: "Crypto Cap Excl. BTC & ETH ($B)", nameAr: "القيمة السوقية عدا BTC وETH ($B)", aliases: ["total3", "alts"] },
];

export const EGX_ASSETS: AssetEntry[] = [
  { symbol: "COMI.CA", nameEn: "Commercial International Bank", nameAr: "البنك التجاري الدولي", aliases: ["cib", "comi", "التجاري الدولي"] },
  { symbol: "TMGH.CA", nameEn: "Talaat Moustafa Group", nameAr: "طلعت مصطفى", aliases: ["tmgh", "talaat moustafa"] },
  { symbol: "EAST.CA", nameEn: "Eastern Company", nameAr: "الشرقية للدخان", aliases: ["east", "eastern tobacco"] },
  { symbol: "HRHO.CA", nameEn: "EFG Holding", nameAr: "إي إف جي القابضة", aliases: ["hrho", "efg", "hermes"] },
  { symbol: "SWDY.CA", nameEn: "Suez Cement", nameAr: "سويس للأسمنت", aliases: ["swdy"] },
  { symbol: "ABUK.CA", nameEn: "Abu Qir Fertilizer", nameAr: "أبو قير للأسمدة", aliases: ["abuk"] },
  { symbol: "MFPC.CA", nameEn: "Misr Fertilizers (MOPCO)", nameAr: "موبكو للأسمدة", aliases: ["mfpc", "mopco"] },
  { symbol: "ORWE.CA", nameEn: "Oriental Weavers", nameAr: "النساجون الشرقيون", aliases: ["orwe"] },
  { symbol: "ESRS.CA", nameEn: "Ezz Steel", nameAr: "حديد عز", aliases: ["esrs", "ezz"] },
  { symbol: "SKPC.CA", nameEn: "Sidi Kerir Petrochemicals", nameAr: "سيدي كرير للبتروكيماويات", aliases: ["skpc"] },
  { symbol: "FWRY.CA", nameEn: "Fawry", nameAr: "فوري", aliases: ["fwry", "fawry", "فوري"] },
  { symbol: "EFIH.CA", nameEn: "e-finance", nameAr: "إي فاينانس", aliases: ["efih", "efinance"] },
  { symbol: "ETEL.CA", nameEn: "Telecom Egypt", nameAr: "المصرية للاتصالات", aliases: ["etel", "we"] },
  { symbol: "EKHO.CA", nameEn: "Egypt Kuwait Holding", nameAr: "القابضة المصرية الكويتية", aliases: ["ekho"] },
  { symbol: "ORAS.CA", nameEn: "Orascom Construction", nameAr: "أوراسكوم للإنشاءات", aliases: ["oras"] },
  { symbol: "CIEB.CA", nameEn: "Credit Agricole Egypt", nameAr: "كريدي أجريكول مصر", aliases: ["cieb"] },
  { symbol: "ADIB.CA", nameEn: "Abu Dhabi Islamic Bank Egypt", nameAr: "مصرف أبوظبي الإسلامي مصر", aliases: ["adib"] },
  { symbol: "HDBK.CA", nameEn: "Housing & Dev Bank", nameAr: "بنك التعمير والإسكان", aliases: ["hdbk"] },
  { symbol: "JUFO.CA", nameEn: "Juhayna Food", nameAr: "جهينة للصناعات الغذائية", aliases: ["jufo", "juhayna"] },
  { symbol: "PHDC.CA", nameEn: "Palm Hills", nameAr: "بالم هيلز", aliases: ["phdc", "palm hills"] },
  { symbol: "OCDI.CA", nameEn: "SODIC", nameAr: "سوديك", aliases: ["ocdi", "sodic"] },
  { symbol: "ISPH.CA", nameEn: "Ibnsina Pharma", nameAr: "ابن سينا فارما", aliases: ["isph"] },
  { symbol: "HELI.CA", nameEn: "Heliopolis Housing", nameAr: "مصر الجديدة للإسكان", aliases: ["heli"] },
  { symbol: "AMOC.CA", nameEn: "Alexandria Mineral Oils", nameAr: "أموك للزيوت المعدنية", aliases: ["amoc"] },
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

export const CRYPTO_INDEX_SYMBOLS = new Set([
  "BTC.D",
  "ETH.D",
  "USDT.D",
  "TOTAL",
  "TOTAL2",
  "TOTAL3",
]);

export function stripSymbolWorkspaceTag(symbol: string): string {
  const idx = symbol.indexOf("#");
  return (idx >= 0 ? symbol.slice(0, idx) : symbol).trim();
}

export function splitSymbolWorkspaceTag(symbol: string): { base: string; tag: string | null } {
  const idx = symbol.indexOf("#");
  if (idx < 0) return { base: symbol.trim(), tag: null };
  const base = symbol.slice(0, idx).trim();
  const tag = symbol.slice(idx + 1).trim();
  return { base, tag: tag || null };
}

export function isWatchlistSectionEntry(entry: string): boolean {
  const trimmed = entry.trim();
  return trimmed.startsWith("---") || trimmed.startsWith("===");
}

export function isCryptoGlobalIndexSymbol(symbol: string): boolean {
  return CRYPTO_INDEX_SYMBOLS.has(stripSymbolWorkspaceTag(symbol).toUpperCase());
}

export function isCryptoSymbol(symbol: string): boolean {
  const s = stripSymbolWorkspaceTag(symbol).toUpperCase();
  if (CRYPTO_ASSETS.some((a) => a.symbol === s)) return true;
  return s.endsWith("USDT");
}

// Resolve the asset class for a symbol. Curated lists win; otherwise fall back
// to lightweight suffix heuristics so arbitrary Yahoo/Binance symbols route OK.
export function detectAssetClass(symbol: string): AssetClass {
  const s = stripSymbolWorkspaceTag(symbol).toUpperCase();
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

export type SectorKey = "all" | "l1" | "defi" | "ai" | "exchange" | "infra" | "meme";

export const SECTOR_OPTIONS: { key: SectorKey; ar: string; en: string }[] = [
  { key: "all", ar: "الكل", en: "All" },
  { key: "l1", ar: "الطبقة الأولى L1", en: "Layer 1" },
  { key: "defi", ar: "تمويل لا مركزي DeFi", en: "DeFi" },
  { key: "exchange", ar: "منصات التداول", en: "Exchange" },
  { key: "infra", ar: "البنية التحتية", en: "Infrastructure" },
  { key: "ai", ar: "الذكاء الاصطناعي AI", en: "AI" },
  { key: "meme", ar: "عملات الميم Meme", en: "Meme" },
];

export const SECTOR_SYMBOLS: Record<Exclude<SectorKey, "all">, Set<string>> = {
  l1: new Set([
    "BTC", "ETH", "SOL", "ADA", "AVAX", "TRX", "TON", "DOT", "NEAR",
    "SUI", "APT", "ATOM", "ALGO", "SEI", "INJ", "KAS", "FTM", "XRP", "LTC", "BCH", "HBAR", "XLM",
  ]),
  defi: new Set([
    "UNI", "AAVE", "LINK", "MKR", "LDO", "CRV", "SNX", "COMP", "DYDX",
    "GMX", "PENDLE", "JUP", "RUNE", "CAKE", "SUSHI", "1INCH", "ENA", "ONDO",
  ]),
  exchange: new Set([
    "BNB", "OKB", "CRO", "KCS", "GT", "MX", "LEO", "WOO", "BGB",
  ]),
  infra: new Set([
    "ARB", "OP", "MATIC", "POL", "STRK", "ZK", "FIL", "AR", "PYTH", "TIA", "EIGEN", "GRT", "QNT",
  ]),
  ai: new Set([
    "TAO", "FET", "RENDER", "RNDR", "NEAR", "WLD", "ARKM", "AKT",
    "GRT", "THETA", "IO", "PHB", "NFP",
  ]),
  meme: new Set([
    "DOGE", "SHIB", "PEPE", "WIF", "BONK", "FLOKI", "BOME", "MEME",
    "TURBO", "PEOPLE", "NEIRO", "POPCAT", "NOT", "MUBARAK",
  ]),
};

export function getCryptoSector(symbol: string): Exclude<SectorKey, "all"> | null {
  const base = symbol.toUpperCase().replace(/USDT$/, "");
  for (const key of ["l1", "defi", "exchange", "infra", "ai", "meme"] as const) {
    if (SECTOR_SYMBOLS[key].has(base)) return key;
  }
  return null;
}

const CRYPTO_NAME_MAP: Record<string, { en: string; ar: string }> = {
  BTC: { en: "Bitcoin", ar: "بيتكوين" },
  ETH: { en: "Ethereum", ar: "إيثريوم" },
  SOL: { en: "Solana", ar: "سولانا" },
  BNB: { en: "BNB", ar: "بي إن بي" },
  XRP: { en: "XRP", ar: "ريبل" },
  USDC: { en: "USD Coin", ar: "يو إس دي كوين" },
  FDUSD: { en: "First Digital USD", ar: "فيرست ديجيتال" },
  ADA: { en: "Cardano", ar: "كاردانو" },
  DOGE: { en: "Dogecoin", ar: "دوجكوين" },
  AVAX: { en: "Avalanche", ar: "أفالانش" },
  TRX: { en: "TRON", ar: "ترون" },
  LINK: { en: "Chainlink", ar: "تشين لينك" },
  DOT: { en: "Polkadot", ar: "بولكادوت" },
  TON: { en: "Toncoin", ar: "تونكوين" },
  NEAR: { en: "NEAR Protocol", ar: "نير" },
  SUI: { en: "Sui", ar: "سوي" },
  PEPE: { en: "Pepe", ar: "بيبي" },
  SHIB: { en: "Shiba Inu", ar: "شيبا إينو" },
  WIF: { en: "dogwifhat", ar: "دوج ويف هات" },
  BONK: { en: "Bonk", ar: "بونك" },
  FLOKI: { en: "Floki", ar: "فلوكي" },
  UNI: { en: "Uniswap", ar: "يونيسواب" },
  AAVE: { en: "Aave", ar: "آفي" },
  APT: { en: "Aptos", ar: "أبتوس" },
  ARB: { en: "Arbitrum", ar: "أربيتروم" },
  OP: { en: "Optimism", ar: "أوبتيميزم" },
  STRK: { en: "Starknet", ar: "ستاركنت" },
  ZEC: { en: "Zcash", ar: "زكاش" },
  LTC: { en: "Litecoin", ar: "لايتكوين" },
  BCH: { en: "Bitcoin Cash", ar: "بيتكوين كاش" },
  TAO: { en: "Bittensor", ar: "بيتنسور" },
  FET: { en: "Fetch.ai", ar: "فيتش" },
  RENDER: { en: "Render", ar: "ريندر" },
  INJ: { en: "Injective", ar: "إنجكتيف" },
  SEI: { en: "Sei", ar: "سي" },
  TIA: { en: "Celestia", ar: "سيلستيا" },
  ENA: { en: "Ethena", ar: "إيثينا" },
  ONDO: { en: "Ondo", ar: "أوندو" },
  FIL: { en: "Filecoin", ar: "فايل كوين" },
  ATOM: { en: "Cosmos", ar: "كوزموس" },
  XLM: { en: "Stellar", ar: "ستيلار" },
  HBAR: { en: "Hedera", ar: "هيديرا" },
  PAXG: { en: "PAX Gold", ar: "باكس جولد" },
  POL: { en: "Polygon", ar: "بوليجون" },
  WLD: { en: "Worldcoin", ar: "وورلدكوين" },
  PENDLE: { en: "Pendle", ar: "بندل" },
  JUP: { en: "Jupiter", ar: "جوبيتر" },
};

const ASSET_BRAND_COLORS: Record<string, string> = {
  BTC: "#f7931a",
  ETH: "#627eea",
  SOL: "#14b8a6",
  BNB: "#f3ba2f",
  XRP: "#334155",
  USDC: "#2775ca",
  ADA: "#0033ad",
  DOGE: "#c2a633",
  AVAX: "#e84142",
  TRX: "#eb0029",
  PEPE: "#22c55e",
  ZEC: "#eab308",
  SHIB: "#f97316",
  LINK: "#2a5ada",
  UNI: "#ff007a",
  AAVE: "#b6509e",
  NEAR: "#16a34a",
  SUI: "#38bdf8",
  TON: "#0098ea",
};

const FALLBACK_PALETTE = [
  "#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#f43f5e",
];

/** Look up localized friendly name for crypto or curated multi-market symbols. */
export function getAssetDisplayName(symbol: string, locale: "ar" | "en" = "en"): string {
  const upper = stripSymbolWorkspaceTag(symbol).toUpperCase();
  for (const list of Object.values(CURATED_ASSETS)) {
    const found = list.find((a) => a.symbol === upper);
    if (found) return locale === "ar" ? found.nameAr : found.nameEn;
  }
  const base = upper.replace(/USDT$/, "");
  const crypto = CRYPTO_NAME_MAP[base];
  if (crypto) return locale === "ar" ? crypto.ar : crypto.en;
  return base;
}

/** Deterministic avatar badge color & short label for any trading symbol. */
export function getAssetBadgeInfo(symbol: string): { label: string; bg: string } {
  const upper = stripSymbolWorkspaceTag(symbol).toUpperCase();
  const base = upper.replace(/USDT$|=X$|=F$|\.CA$/g, "").replace(/^\^/, "");
  const bg = ASSET_BRAND_COLORS[base] ?? (() => {
    let h = 0;
    for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) >>> 0;
    return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length];
  })();
  return { label: base.slice(0, 3) || upper.slice(0, 2), bg };
}