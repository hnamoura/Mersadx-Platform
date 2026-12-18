// Curated multi-market asset directory (shared between web and api).
// Crypto routes directly to Binance Vision (live). Every other asset class is
// proxied through the Render FastAPI backend (Yahoo Finance, delayed data).

export type AssetClass = "crypto" | "forex" | "us" | "metals" | "indices" | "egx" | "tadawul";

export type NonCryptoAssetClass = Exclude<AssetClass, "crypto">;

export interface AssetEntry {
  symbol: string;
  nameEn: string;
  nameAr: string;
  aliases?: string[];
  domain?: string;
  logoUrl?: string;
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
  { value: "tadawul", labelEn: "Tadawul", labelAr: "تداول السعودية", delayed: true },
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
  { symbol: "AAPL", nameEn: "Apple", nameAr: "أبل", aliases: ["apple", "iphone"], domain: "apple.com" },
  { symbol: "NVDA", nameEn: "NVIDIA", nameAr: "إنفيديا", aliases: ["nvidia", "gpu"], domain: "nvidia.com" },
  { symbol: "TSLA", nameEn: "Tesla", nameAr: "تسلا", aliases: ["tesla", "musk"], domain: "tesla.com" },
  { symbol: "MSFT", nameEn: "Microsoft", nameAr: "مايكروسوفت", aliases: ["microsoft"], domain: "microsoft.com" },
  { symbol: "AMZN", nameEn: "Amazon", nameAr: "أمازون", aliases: ["amazon"], domain: "amazon.com" },
  { symbol: "GOOGL", nameEn: "Alphabet", nameAr: "ألفابت", aliases: ["google", "alphabet", "جوجل"], domain: "abc.xyz" },
  { symbol: "META", nameEn: "Meta", nameAr: "ميتا", aliases: ["facebook", "meta", "فيسبوك"], domain: "meta.com" },
  { symbol: "AMD", nameEn: "AMD", nameAr: "إيه إم دي", aliases: ["amd"], domain: "amd.com" },
  { symbol: "NFLX", nameEn: "Netflix", nameAr: "نتفليكس", aliases: ["netflix"], domain: "netflix.com" },
  { symbol: "JPM", nameEn: "JPMorgan", nameAr: "جيه بي مورغان", aliases: ["jpmorgan", "chase"], domain: "jpmorganchase.com" },
  { symbol: "QQQ", nameEn: "Invesco QQQ", nameAr: "صندوق ناسداك QQQ", aliases: ["qqq", "nasdaq etf"], domain: "invesco.com" },
  { symbol: "SPY", nameEn: "SPDR S&P 500", nameAr: "صندوق SPY", aliases: ["spy", "sp500 etf"], domain: "ssga.com" },
  { symbol: "AVGO", nameEn: "Broadcom", nameAr: "برودكوم", aliases: ["broadcom", "avgo"], domain: "broadcom.com" },
  { symbol: "ORCL", nameEn: "Oracle", nameAr: "أوراكل", aliases: ["oracle"], domain: "oracle.com" },
  { symbol: "CRM", nameEn: "Salesforce", nameAr: "سيلزفورس", aliases: ["salesforce"], domain: "salesforce.com" },
  { symbol: "PLTR", nameEn: "Palantir", nameAr: "بالانتير", aliases: ["palantir"], domain: "palantir.com" },
  { symbol: "COIN", nameEn: "Coinbase", nameAr: "كوين بيس", aliases: ["coinbase"], domain: "coinbase.com" },
  { symbol: "MSTR", nameEn: "Strategy (MSTR)", nameAr: "مايكروستراتيجي", aliases: ["microstrategy", "strategy"], domain: "strategy.com" },
  { symbol: "ARM", nameEn: "Arm Holdings", nameAr: "آرم هولدينغز", aliases: ["arm"], domain: "arm.com" },
  { symbol: "INTC", nameEn: "Intel", nameAr: "إنتل", aliases: ["intel"], domain: "intel.com" },
  { symbol: "MU", nameEn: "Micron Technology", nameAr: "مايكرون", aliases: ["micron"], domain: "micron.com" },
  { symbol: "COST", nameEn: "Costco", nameAr: "كوستكو", aliases: ["costco"], domain: "costco.com" },
  { symbol: "WMT", nameEn: "Walmart", nameAr: "وول مارت", aliases: ["walmart"], domain: "walmart.com" },
  { symbol: "V", nameEn: "Visa", nameAr: "فيزا", aliases: ["visa"], domain: "visa.com" },
  { symbol: "MA", nameEn: "Mastercard", nameAr: "ماستركارد", aliases: ["mastercard"], domain: "mastercard.com" },
  { symbol: "DIS", nameEn: "Walt Disney", nameAr: "ديزني", aliases: ["disney"], domain: "disney.com" },
  { symbol: "UBER", nameEn: "Uber", nameAr: "أوبر", aliases: ["uber"], domain: "uber.com" },
  { symbol: "BRK-B", nameEn: "Berkshire Hathaway", nameAr: "بيركشاير هاثاواي", aliases: ["berkshire", "buffett"], domain: "berkshirehathaway.com" },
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

export const TRADITIONAL_INDICES_ASSETS: AssetEntry[] = [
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
];

export const CRYPTO_INDEX_ASSETS: AssetEntry[] = [
  { symbol: "BTC.D", nameEn: "Bitcoin Dominance %", nameAr: "هيمنة البيتكوين BTC.D", aliases: ["btcd", "btc.d", "btc dominance", "dominance", "هيمنة البيتكوين"] },
  { symbol: "ETH.D", nameEn: "Ethereum Dominance %", nameAr: "هيمنة الإيثريوم ETH.D", aliases: ["ethd", "eth.d", "eth dominance", "هيمنة الإيثريوم"] },
  { symbol: "USDT.D", nameEn: "Tether Dominance %", nameAr: "هيمنة التيثر USDT.D", aliases: ["usdtd", "usdt.d", "usdt dominance", "stablecoin dominance", "هيمنة التيثر"] },
  { symbol: "TOTAL", nameEn: "Crypto Total Market Cap ($B)", nameAr: "إجمالي القيمة السوقية ($B)", aliases: ["total", "total market cap", "crypto total", "القيمة السوقية"] },
  { symbol: "TOTAL2", nameEn: "Crypto Cap Excl. BTC ($B)", nameAr: "القيمة السوقية عدا بيتكوين ($B)", aliases: ["total2", "altcoin market cap", "altcoins"] },
  { symbol: "TOTAL3", nameEn: "Crypto Cap Excl. BTC & ETH ($B)", nameAr: "القيمة السوقية عدا BTC وETH ($B)", aliases: ["total3", "alts"] },
  { symbol: "OTHERS", nameEn: "Crypto Cap Excl. Top 10 ($B)", nameAr: "القيمة السوقية للعملات البديلة ($B)", aliases: ["others", "small caps", "عملات بديلة"] },
  { symbol: "OTHERS.D", nameEn: "Others Dominance %", nameAr: "هيمنة العملات الأخرى OTHERS.D", aliases: ["othersd", "others.d", "others dominance", "هيمنة العملات الأخرى"] },
];

export const INDICES_ASSETS: AssetEntry[] = [
  ...TRADITIONAL_INDICES_ASSETS,
  ...CRYPTO_INDEX_ASSETS,
];

export const EGX_ASSETS: AssetEntry[] = [
  { symbol: "COMI.CA", nameEn: "Commercial International Bank", nameAr: "البنك التجاري الدولي", aliases: ["cib", "comi", "التجاري الدولي"], domain: "cibeg.com" },
  { symbol: "TMGH.CA", nameEn: "Talaat Moustafa Group", nameAr: "طلعت مصطفى", aliases: ["tmgh", "talaat moustafa"], domain: "talaatmoustafa.com" },
  { symbol: "EAST.CA", nameEn: "Eastern Company", nameAr: "الشرقية للدخان", aliases: ["east", "eastern tobacco"], domain: "easternegypt.com" },
  { symbol: "HRHO.CA", nameEn: "EFG Holding", nameAr: "إي إف جي القابضة", aliases: ["hrho", "efg", "hermes"], domain: "efgholding.com" },
  { symbol: "SWDY.CA", nameEn: "Elsewedy Electric", nameAr: "السويدي إليكتريك", aliases: ["swdy", "elsewedy", "السويدي"], domain: "elsewedyelectric.com" },
  { symbol: "ABUK.CA", nameEn: "Abu Qir Fertilizer", nameAr: "أبو قير للأسمدة", aliases: ["abuk"], domain: "abuqir.com" },
  { symbol: "MFPC.CA", nameEn: "Misr Fertilizers (MOPCO)", nameAr: "موبكو للأسمدة", aliases: ["mfpc", "mopco"], domain: "mopco-eg.com" },
  { symbol: "ORWE.CA", nameEn: "Oriental Weavers", nameAr: "النساجون الشرقيون", aliases: ["orwe"], domain: "orientalweavers.com" },
  { symbol: "ESRS.CA", nameEn: "Ezz Steel", nameAr: "حديد عز", aliases: ["esrs", "ezz"], domain: "ezzsteel.com" },
  { symbol: "SKPC.CA", nameEn: "Sidi Kerir Petrochemicals", nameAr: "سيدي كرير للبتروكيماويات", aliases: ["skpc"], domain: "sidpec.com" },
  { symbol: "FWRY.CA", nameEn: "Fawry", nameAr: "فوري", aliases: ["fwry", "fawry", "فوري"], domain: "fawry.com" },
  { symbol: "EFIH.CA", nameEn: "e-finance", nameAr: "إي فاينانس", aliases: ["efih", "efinance"], domain: "efinance.com.eg" },
  { symbol: "ETEL.CA", nameEn: "Telecom Egypt", nameAr: "المصرية للاتصالات", aliases: ["etel", "we"], domain: "te.eg" },
  { symbol: "EKHO.CA", nameEn: "Egypt Kuwait Holding", nameAr: "القابضة المصرية الكويتية", aliases: ["ekho"], domain: "ekholding.com" },
  { symbol: "ORAS.CA", nameEn: "Orascom Construction", nameAr: "أوراسكوم للإنشاءات", aliases: ["oras"], domain: "orascom.com" },
  { symbol: "CIEB.CA", nameEn: "Credit Agricole Egypt", nameAr: "كريدي أجريكول مصر", aliases: ["cieb"], domain: "ca-egypt.com" },
  { symbol: "ADIB.CA", nameEn: "Abu Dhabi Islamic Bank Egypt", nameAr: "مصرف أبوظبي الإسلامي مصر", aliases: ["adib"], domain: "adib.eg" },
  { symbol: "HDBK.CA", nameEn: "Housing & Dev Bank", nameAr: "بنك التعمير والإسكان", aliases: ["hdbk"], domain: "hdb-egy.com" },
  { symbol: "JUFO.CA", nameEn: "Juhayna Food", nameAr: "جهينة للصناعات الغذائية", aliases: ["jufo", "juhayna"], domain: "juhayna.com" },
  { symbol: "PHDC.CA", nameEn: "Palm Hills", nameAr: "بالم هيلز", aliases: ["phdc", "palm hills"], domain: "palmhillsdevelopments.com" },
  { symbol: "OCDI.CA", nameEn: "SODIC", nameAr: "سوديك", aliases: ["ocdi", "sodic"], domain: "sodic.com" },
  { symbol: "ISPH.CA", nameEn: "Ibnsina Pharma", nameAr: "ابن سينا فارما", aliases: ["isph"], domain: "ibnsina-pharma.com" },
  { symbol: "HELI.CA", nameEn: "Heliopolis Housing", nameAr: "مصر الجديدة للإسكان", aliases: ["heli"], domain: "heliopoliscompany.com" },
  { symbol: "AMOC.CA", nameEn: "Alexandria Mineral Oils", nameAr: "أموك للزيوت المعدنية", aliases: ["amoc"], domain: "amoceg.com" },
];

export const TADAWUL_ASSETS: AssetEntry[] = [
  { symbol: "2222.SR", nameEn: "Saudi Aramco", nameAr: "أرامكو السعودية", aliases: ["aramco", "2222", "أرامكو"], domain: "aramco.com" },
  { symbol: "1120.SR", nameEn: "Al Rajhi Bank", nameAr: "مصرف الراجحي", aliases: ["alrajhi", "rajhi", "1120", "الراجحي"], domain: "alrajhibank.com.sa" },
  { symbol: "1180.SR", nameEn: "Saudi National Bank (SNB)", nameAr: "البنك الأهلي السعودي", aliases: ["snb", "ahli", "1180", "الأهلي"], domain: "alahli.com" },
  { symbol: "2010.SR", nameEn: "SABIC", nameAr: "سابك", aliases: ["sabic", "2010", "سابك"], domain: "sabic.com" },
  { symbol: "7010.SR", nameEn: "stc (Saudi Telecom)", nameAr: "إس تي سي", aliases: ["stc", "7010", "الاتصالات السعودية"], domain: "stc.com.sa" },
  { symbol: "1211.SR", nameEn: "Ma'aden", nameAr: "معادن", aliases: ["maaden", "1211", "معادن"], domain: "maaden.com.sa" },
  { symbol: "2082.SR", nameEn: "ACWA Power", nameAr: "أكوا باور", aliases: ["acwa", "2082", "أكوا باور"], domain: "acwapower.com" },
  { symbol: "1010.SR", nameEn: "Riyad Bank", nameAr: "بنك الرياض", aliases: ["riyad", "1010", "بنك الرياض"], domain: "riyadbank.com" },
  { symbol: "1150.SR", nameEn: "Alinma Bank", nameAr: "مصرف الإنماء", aliases: ["alinma", "1150", "الإنماء"], domain: "alinma.com" },
  { symbol: "1050.SR", nameEn: "Banque Saudi Fransi", nameAr: "البنك السعودي الفرنسي", aliases: ["bsf", "1050", "السعودي الفرنسي"], domain: "bsf.sa" },
  { symbol: "1080.SR", nameEn: "Arab National Bank", nameAr: "البنك العربي الوطني", aliases: ["anb", "1080", "العربي الوطني"], domain: "anb.com.sa" },
  { symbol: "1140.SR", nameEn: "Bank Albilad", nameAr: "بنك البلاد", aliases: ["albilad", "1140", "بنك البلاد"], domain: "bankalbilad.com" },
  { symbol: "5110.SR", nameEn: "Saudi Electricity", nameAr: "كهرباء السعودية", aliases: ["sec", "5110", "كهرباء السعودية"], domain: "se.com.sa" },
  { symbol: "7203.SR", nameEn: "Elm Company", nameAr: "شركة علم", aliases: ["elm", "7203", "علم"], domain: "elm.sa" },
  { symbol: "2020.SR", nameEn: "SABIC Agri-Nutrients", nameAr: "سابك للمغذيات الزراعية", aliases: ["safco", "2020"], domain: "sabic-agri.com" },
  { symbol: "2280.SR", nameEn: "Almarai", nameAr: "المراعي", aliases: ["almarai", "2280", "المراعي"], domain: "almarai.com" },
  { symbol: "4190.SR", nameEn: "Jarir Marketing", nameAr: "مكتبة جرير", aliases: ["jarir", "4190", "جرير"], domain: "jarir.com" },
  { symbol: "4013.SR", nameEn: "Dr. Sulaiman Al Habib", nameAr: "سليمان الحبيب", aliases: ["alhabib", "4013", "الحبيب"], domain: "hmg.com" },
  { symbol: "7020.SR", nameEn: "Mobily", nameAr: "موبايلي", aliases: ["mobily", "7020", "موبايلي"], domain: "mobily.com.sa" },
  { symbol: "7030.SR", nameEn: "Zain KSA", nameAr: "زين السعودية", aliases: ["zain", "7030", "زين"], domain: "sa.zain.com" },
  { symbol: "4300.SR", nameEn: "Dar Al Arkan", nameAr: "دار الأركان", aliases: ["dar al arkan", "4300", "دار الأركان"], domain: "alarkan.com" },
  { symbol: "1111.SR", nameEn: "Saudi Tadawul Group", nameAr: "مجموعة تداول السعودية", aliases: ["tadawul", "1111", "مجموعة تداول"], domain: "tadawulgroup.sa" },
  { symbol: "4030.SR", nameEn: "Bahri", nameAr: "البحري", aliases: ["bahri", "4030", "البحري"], domain: "bahri.sa" },
  { symbol: "2290.SR", nameEn: "Yansab", nameAr: "ينساب", aliases: ["yansab", "2290", "ينساب"], domain: "yansab.com.sa" },
];

export const CURATED_ASSETS: Record<AssetClass, AssetEntry[]> = {
  crypto: CRYPTO_ASSETS,
  forex: FOREX_ASSETS,
  us: US_ASSETS,
  metals: METALS_ASSETS,
  indices: INDICES_ASSETS,
  egx: EGX_ASSETS,
  tadawul: TADAWUL_ASSETS,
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
  "OTHERS",
  "OTHERS.D",
]);

export const CRYPTO_INDEX_ALIASES: Record<string, string> = {
  BTCD: "BTC.D",
  "BTC.D": "BTC.D",
  ETHD: "ETH.D",
  "ETH.D": "ETH.D",
  USDTD: "USDT.D",
  "USDT.D": "USDT.D",
  TOTAL: "TOTAL",
  TOTAL1: "TOTAL",
  TOTAL2: "TOTAL2",
  TOTAL3: "TOTAL3",
  OTHERS: "OTHERS",
  OTHERSD: "OTHERS.D",
  "OTHERS.D": "OTHERS.D",
};

export const CRYPTO_EXCHANGE_PREFIXES = new Set([
  "BINANCE",
  "BINANCEF",
  "MEXC",
  "MEXCF",
  "BYBIT",
  "OKX",
  "GATE",
  "GATEIO",
  "KUCOIN",
  "BITGET",
  "CG",
  "COINGECKO",
  "GT",
  "GECKOTERMINAL",
]);

const EXCHANGE_ALIAS_MAP: Record<string, string> = {
  GATEIO: "GATE",
  COINGECKO: "CG",
  GECKOTERMINAL: "GT",
};

const CRYPTO_QUOTE_SUFFIXES = [
  "USDT",
  "USDC",
  "FDUSD",
  "BUSD",
  "TUSD",
  "USDE",
  "PYUSD",
  "USD",
  "BTC",
  "ETH",
  "BNB",
  "EUR",
  "TRY",
];

const CURATED_NON_CRYPTO_SET = new Set<string>([
  ...FOREX_ASSETS.map((a) => a.symbol),
  ...US_ASSETS.map((a) => a.symbol),
  ...METALS_ASSETS.map((a) => a.symbol),
  ...TRADITIONAL_INDICES_ASSETS.map((a) => a.symbol),
  ...EGX_ASSETS.map((a) => a.symbol),
  ...TADAWUL_ASSETS.map((a) => a.symbol),
]);

export type SymbolSourceKind = "binance_spot" | "crypto_index" | "crypto_proxy" | "delayed_proxy";

export interface SymbolDescriptor {
  raw: string;
  canonical: string;
  tag: string | null;
  exchange: string | null;
  symbolWithoutPrefix: string;
  base: string;
  quote: string;
  assetClass: AssetClass;
  isCryptoIndex: boolean;
  delayed: boolean;
  sourceKind: SymbolSourceKind;
}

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

export function normalizeCryptoIndexSymbol(symbol: string): string | null {
  const clean = stripSymbolWorkspaceTag(symbol).trim().toUpperCase();
  if (!clean) return null;
  const noCap = clean.startsWith("CRYPTOCAP:") ? clean.slice("CRYPTOCAP:".length) : clean;
  return CRYPTO_INDEX_ALIASES[noCap] ?? (CRYPTO_INDEX_SYMBOLS.has(noCap) ? noCap : null);
}

export function isCryptoGlobalIndexSymbol(symbol: string): boolean {
  return normalizeCryptoIndexSymbol(symbol) !== null;
}

function splitBaseQuotePair(rawSym: string): { base: string; quote: string } {
  const upper = rawSym.toUpperCase();
  for (const sep of ["-", "_", "/"]) {
    if (upper.includes(sep)) {
      const parts = upper.split(sep).filter(Boolean);
      if (parts.length === 2) return { base: parts[0], quote: parts[1] };
    }
  }
  for (const q of CRYPTO_QUOTE_SUFFIXES) {
    if (upper.length > q.length && upper.endsWith(q)) {
      return { base: upper.slice(0, -q.length), quote: q };
    }
  }
  return { base: upper, quote: "" };
}

export function parseSymbolDescriptor(rawInput: string): SymbolDescriptor {
  const { base: untagged, tag } = splitSymbolWorkspaceTag(rawInput);
  const trimmed = untagged.trim();
  const colonIdx = trimmed.indexOf(":");
  let exchange: string | null = null;
  let body = trimmed;
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx).trim().toUpperCase();
    const rest = trimmed.slice(colonIdx + 1).trim();
    const mappedPrefix = EXCHANGE_ALIAS_MAP[prefix] ?? prefix;
    if (mappedPrefix === "CRYPTOCAP" || CRYPTO_EXCHANGE_PREFIXES.has(mappedPrefix)) {
      exchange = mappedPrefix;
      body = rest;
    }
  }

  const idxCanonical = normalizeCryptoIndexSymbol(trimmed);
  if (idxCanonical) {
    return {
      raw: rawInput.trim(),
      canonical: idxCanonical,
      tag,
      exchange: null,
      symbolWithoutPrefix: idxCanonical,
      base: idxCanonical,
      quote: "",
      assetClass: "indices",
      isCryptoIndex: true,
      delayed: false,
      sourceKind: "crypto_index",
    };
  }

  const upperBody = exchange && (exchange === "CG" || exchange === "GT")
    ? body
    : body.toUpperCase();
  const canonical = exchange ? `${exchange}:${upperBody}` : upperBody;
  const assetClass = detectAssetClass(canonical);
  const pair = splitBaseQuotePair(upperBody);

  let sourceKind: SymbolSourceKind = "delayed_proxy";
  let delayed = assetClass !== "crypto";

  if (assetClass === "crypto") {
    delayed = false;
    const isBinanceDirectCandidate =
      (!exchange || exchange === "BINANCE") &&
      ["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "EUR", "TRY"].includes(pair.quote) &&
      !upperBody.includes("-") &&
      !upperBody.includes("_");
    sourceKind = isBinanceDirectCandidate ? "binance_spot" : "crypto_proxy";
  }

  return {
    raw: rawInput.trim(),
    canonical,
    tag,
    exchange,
    symbolWithoutPrefix: upperBody,
    base: pair.base,
    quote: pair.quote,
    assetClass,
    isCryptoIndex: false,
    delayed,
    sourceKind,
  };
}

export function isCryptoSymbol(symbol: string): boolean {
  const { base } = splitSymbolWorkspaceTag(symbol);
  const upper = base.trim().toUpperCase();
  if (!upper) return false;
  if (isCryptoGlobalIndexSymbol(upper)) return false;
  if (CURATED_NON_CRYPTO_SET.has(upper)) return false;
  const colonIdx = upper.indexOf(":");
  if (colonIdx > 0) {
    const prefix = upper.slice(0, colonIdx);
    const mapped = EXCHANGE_ALIAS_MAP[prefix] ?? prefix;
    if (CRYPTO_EXCHANGE_PREFIXES.has(mapped)) return true;
  }
  if (CRYPTO_ASSETS.some((a) => a.symbol === upper)) return true;
  if (upper.endsWith(".CA") || upper.endsWith(".SR") || upper.startsWith("^") || upper.endsWith("=F") || upper.endsWith("=X")) {
    return false;
  }
  if (/^[A-Z0-9]{1,14}[-_/](USDT|USDC|FDUSD|BTC|ETH|USD)$/.test(upper)) return true;
  if (/(USDT|USDC|FDUSD|BUSD|TUSD|USDE|PYUSD)$/.test(upper) && upper.length > 4) return true;
  if (upper.length >= 6 && /(BTC|ETH|BNB)$/.test(upper)) return true;
  if (upper in CRYPTO_NAME_MAP) return true;
  for (const key of ["l1", "defi", "exchange", "infra", "ai", "meme"] as const) {
    if (SECTOR_SYMBOLS[key].has(upper)) return true;
  }
  return false;
}

// Resolve the asset class for a symbol. Curated lists and crypto indexes win;
// otherwise exchange prefixes and suffix heuristics route Binance/multi-exchange
// crypto, Yahoo Finance, EGX, and Tadawul symbols reliably.
export function detectAssetClass(symbol: string): AssetClass {
  const s = stripSymbolWorkspaceTag(symbol).toUpperCase();
  if (!s) return "us";
  if (isCryptoGlobalIndexSymbol(s)) return "indices";
  for (const def of ASSET_CLASSES) {
    if (CURATED_ASSETS[def.value].some((a) => a.symbol === s)) return def.value;
  }
  if (s.endsWith(".CA")) return "egx";
  if (s.endsWith(".SR")) return "tadawul";
  if (s.startsWith("^")) return "indices";
  if (s.endsWith("=F")) return "metals";
  if (s.endsWith("=X")) return "forex";
  if (isCryptoSymbol(s)) return "crypto";
  return "us";
}

// Returns the delayed (non-crypto, non-live-index) asset class for a symbol, or
// null when served live (crypto feeds or calculated live crypto indices).
export function delayedAssetClass(symbol: string): NonCryptoAssetClass | null {
  if (isCryptoGlobalIndexSymbol(symbol)) return null;
  const cls = detectAssetClass(symbol);
  return cls === "crypto" ? null : cls;
}

export function isDelayedSymbol(symbol: string): boolean {
  return delayedAssetClass(symbol) !== null;
}

export function getSymbolSourceKind(symbol: string): SymbolSourceKind {
  return parseSymbolDescriptor(symbol).sourceKind;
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
    "SUI", "APT", "ATOM", "ALGO", "SEI", "INJ", "KAS", "FTM", "S", "XRP", "LTC", "BCH", "HBAR", "XLM",
    "PI", "BERA", "MOVE", "IP",
  ]),
  defi: new Set([
    "UNI", "AAVE", "LINK", "MKR", "LDO", "CRV", "SNX", "COMP", "DYDX",
    "GMX", "PENDLE", "JUP", "RUNE", "CAKE", "SUSHI", "1INCH", "ENA", "ONDO",
    "HYPE", "AERO", "MORPHO",
  ]),
  exchange: new Set([
    "BNB", "OKB", "CRO", "KCS", "GT", "MX", "LEO", "WOO", "BGB",
  ]),
  infra: new Set([
    "ARB", "OP", "MATIC", "POL", "STRK", "ZK", "FIL", "AR", "PYTH", "TIA", "EIGEN", "GRT", "QNT",
    "GRASS", "ME",
  ]),
  ai: new Set([
    "TAO", "FET", "RENDER", "RNDR", "NEAR", "WLD", "ARKM", "AKT",
    "GRT", "THETA", "IO", "PHB", "NFP", "VIRTUAL", "AI16Z", "GRIFFAIN", "ZEREBRO",
  ]),
  meme: new Set([
    "DOGE", "SHIB", "PEPE", "WIF", "BONK", "FLOKI", "BOME", "MEME",
    "TURBO", "PEOPLE", "NEIRO", "POPCAT", "NOT", "MUBARAK",
    "FARTCOIN", "BRETT", "MOG", "TRUMP", "PENGU", "SPX",
  ]),
};

export function getCryptoSector(symbol: string): Exclude<SectorKey, "all"> | null {
  const { base } = parseSymbolDescriptor(symbol);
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
  KAS: { en: "Kaspa", ar: "كاسبا" },
  HYPE: { en: "Hyperliquid", ar: "هايبرليكويد" },
  PI: { en: "Pi Network", ar: "باي نتورك" },
  OKB: { en: "OKB", ar: "أو كي بي" },
  MX: { en: "MX Token", ar: "إم إكس" },
  BGB: { en: "Bitget Token", ar: "بيت جيت" },
  KCS: { en: "KuCoin Token", ar: "كوكوين" },
  GT: { en: "GateToken", ar: "جيت توكن" },
  VIRTUAL: { en: "Virtuals Protocol", ar: "فيرتشوالز" },
  FARTCOIN: { en: "Fartcoin", ar: "فارت كوين" },
  POPCAT: { en: "Popcat", ar: "بوب كات" },
  BRETT: { en: "Brett", ar: "بريت" },
  MOG: { en: "Mog Coin", ar: "موج" },
  BERA: { en: "Berachain", ar: "بيراتشين" },
  IP: { en: "Story Protocol", ar: "ستوري" },
  PENGU: { en: "Pudgy Penguins", ar: "بينجو" },
  MOVE: { en: "Movement", ar: "موفمنت" },
  AERO: { en: "Aerodrome", ar: "أيرودروم" },
  MORPHO: { en: "Morpho", ar: "مورفو" },
  GRASS: { en: "Grass", ar: "جراس" },
  TRUMP: { en: "Official Trump", ar: "ترامب" },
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
  const desc = parseSymbolDescriptor(symbol);
  const lookup = desc.isCryptoIndex ? desc.canonical : desc.symbolWithoutPrefix.toUpperCase();
  for (const list of Object.values(CURATED_ASSETS)) {
    const found = list.find((a) => a.symbol === lookup);
    if (found) return locale === "ar" ? found.nameAr : found.nameEn;
  }
  const crypto = CRYPTO_NAME_MAP[desc.base];
  if (crypto) return locale === "ar" ? crypto.ar : crypto.en;
  return desc.base || lookup;
}

/** Deterministic avatar badge color & short label for any trading symbol. */
export function getAssetBadgeInfo(symbol: string): { label: string; bg: string } {
  const desc = parseSymbolDescriptor(symbol);
  const cleanUpper = desc.symbolWithoutPrefix.toUpperCase();
  const base = desc.isCryptoIndex
    ? desc.canonical
    : desc.base.replace(/=X$|=F$|\.CA$/g, "").replace(/^\^/, "");
  const bg = ASSET_BRAND_COLORS[base] ?? (() => {
    let h = 0;
    for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) >>> 0;
    return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length];
  })();
  return { label: base.slice(0, 3) || cleanUpper.slice(0, 2), bg };
}

const CURRENCY_TO_ISO2: Record<string, string> = {
  USD: "us",
  EUR: "eu",
  GBP: "gb",
  JPY: "jp",
  AUD: "au",
  CAD: "ca",
  CHF: "ch",
  NZD: "nz",
  TRY: "tr",
  SAR: "sa",
  AED: "ae",
  EGP: "eg",
  CNY: "cn",
  HKD: "hk",
  SGD: "sg",
  INR: "in",
  KRW: "kr",
};

const INDEX_TO_COUNTRY_ISO2: Record<string, string> = {
  "^GSPC": "us",
  "^IXIC": "us",
  "^NDX": "us",
  "^DJI": "us",
  "^RUT": "us",
  "^VIX": "us",
  "DX-Y.NYB": "us",
  "^FTSE": "gb",
  "^GDAXI": "de",
  "^N225": "jp",
  "^CASE30": "eg",
};

export interface AssetIconSpec {
  kind: "crypto" | "stock" | "forex" | "commodity" | "index" | "crypto-index";
  urls: string[];
  flags?: [string, string];
  countryIso2?: string;
  base: string;
  badge: { label: string; bg: string };
}

/** Build ordered zero-cost real logo/flag CDN URLs for any trading symbol. */
export function getAssetIconSpec(symbol: string, overrideLogoUrl?: string | null): AssetIconSpec {
  const desc = parseSymbolDescriptor(symbol);
  const badge = getAssetBadgeInfo(symbol);
  const cleanUpper = desc.symbolWithoutPrefix.toUpperCase();
  const base = desc.base.toUpperCase();

  if (desc.isCryptoIndex) {
    const coinBase = desc.canonical.split(".")[0].toLowerCase();
    const urls: string[] = [];
    if (desc.canonical.endsWith(".D") && (coinBase === "btc" || coinBase === "eth" || coinBase === "usdt")) {
      urls.push(
        `https://assets.coincap.io/assets/icons/${coinBase}@2x.png`,
        `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/${coinBase}.svg`
      );
    }
    return { kind: "crypto-index", urls, base: desc.canonical, badge };
  }

  if (desc.assetClass === "forex") {
    const pair = cleanUpper.replace(/=X$/i, "");
    const f1 = CURRENCY_TO_ISO2[pair.slice(0, 3)];
    const f2 = CURRENCY_TO_ISO2[pair.slice(3, 6)];
    if (f1 && f2) {
      return {
        kind: "forex",
        urls: [
          `https://flagcdn.com/w40/${f1}.png`,
          `https://flagcdn.com/w40/${f2}.png`,
        ],
        flags: [f1, f2],
        base: pair,
        badge,
      };
    }
  }

  if (desc.assetClass === "metals") {
    return { kind: "commodity", urls: [], base: cleanUpper, badge };
  }

  if (desc.assetClass === "indices") {
    const iso = INDEX_TO_COUNTRY_ISO2[cleanUpper];
    return {
      kind: "index",
      urls: iso ? [`https://flagcdn.com/w40/${iso}.png`] : [],
      countryIso2: iso,
      base: cleanUpper,
      badge,
    };
  }

  if (desc.assetClass === "us" || desc.assetClass === "egx" || desc.assetClass === "tadawul" || cleanUpper.endsWith(".SR") || cleanUpper.endsWith(".CA")) {
    const curated = [...US_ASSETS, ...EGX_ASSETS, ...TADAWUL_ASSETS].find((a) => a.symbol === cleanUpper);
    const urls: string[] = [];
    if (overrideLogoUrl) urls.push(overrideLogoUrl);
    if (curated?.logoUrl) urls.push(curated.logoUrl);
    urls.push(`https://assets.parqet.com/logos/symbol/${encodeURIComponent(cleanUpper)}?format=png`);
    if (!cleanUpper.includes(".")) {
      urls.push(
        `https://cdn.jsdelivr.net/gh/nvstly/icons@main/ticker_icons/${encodeURIComponent(cleanUpper)}.png`,
        `https://financialmodelingprep.com/image-stock/${encodeURIComponent(cleanUpper)}.png`
      );
    }
    if (curated?.domain) {
      urls.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(curated.domain)}&sz=128`);
    }
    const iso = cleanUpper.endsWith(".CA") ? "eg" : cleanUpper.endsWith(".SR") ? "sa" : undefined;
    return { kind: "stock", urls, countryIso2: iso, base: cleanUpper, badge };
  }

  // Crypto default (Spot, Perps, CG:, GT:)
  const symLow = base.replace(/[^A-Z0-9]/g, "").toLowerCase();
  const urls: string[] = [];
  if (overrideLogoUrl) urls.push(overrideLogoUrl);
  if (symLow) {
    urls.push(
      `https://assets.coincap.io/assets/icons/${symLow}@2x.png`,
      `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/${symLow}.svg`
    );
  }
  return { kind: "crypto", urls, base: base || cleanUpper, badge };
}