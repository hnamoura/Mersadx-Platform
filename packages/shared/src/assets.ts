// Curated multi-market asset directory (shared between web and api).
// Crypto routes directly to Binance Vision (live). Every other asset class is
// proxied through the Render FastAPI backend (Yahoo Finance, delayed data).
import curatedCatalog from "./curated-assets.json";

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

export const CRYPTO_ASSETS: AssetEntry[] = curatedCatalog.crypto;

export const FOREX_ASSETS: AssetEntry[] = curatedCatalog.forex;

export const US_ASSETS: AssetEntry[] = curatedCatalog.us;

export const METALS_ASSETS: AssetEntry[] = curatedCatalog.metals;

export const TRADITIONAL_INDICES_ASSETS: AssetEntry[] = curatedCatalog.traditionalIndices;

export const CRYPTO_INDEX_ASSETS: AssetEntry[] = curatedCatalog.cryptoIndices;

export const INDICES_ASSETS: AssetEntry[] = [
  ...TRADITIONAL_INDICES_ASSETS,
  ...CRYPTO_INDEX_ASSETS,
];

export const EGX_ASSETS: AssetEntry[] = curatedCatalog.egx;

export const TADAWUL_ASSETS: AssetEntry[] = curatedCatalog.tadawul;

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

export const CRYPTO_INDEX_SYMBOLS = new Set(CRYPTO_INDEX_ASSETS.map((a) => a.symbol));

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

export const TRADITIONAL_EXCHANGE_PREFIXES = new Set([
  "FX",
  "FX_IDC",
  "OANDA",
  "FOREXCOM",
  "PEPPERSTONE",
  "CAPITALCOM",
  "ICMARKETS",
  "SAXO",
  "NASDAQ",
  "NYSE",
  "AMEX",
  "ARCA",
  "BATS",
  "TVC",
  "SP",
  "DJ",
  "COMEX",
  "NYMEX",
  "TADAWUL",
  "EGX",
  "INDEX",
]);

const EXCHANGE_ALIAS_MAP: Record<string, string> = {
  GATEIO: "GATE",
  COINGECKO: "CG",
  GECKOTERMINAL: "GT",
};

const FOREX_CURRENCY_CODES = new Set([
  "USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD",
  "TRY", "SAR", "AED", "EGP", "CNY", "CNH", "HKD", "SGD",
  "INR", "KRW", "MXN", "ZAR", "SEK", "NOK", "DKK", "PLN",
  "RUB", "BRL", "THB", "IDR", "MYR", "PHP", "TWD", "CZK",
  "HUF", "ILS", "QAR", "KWD", "BHD", "OMR", "JOD",
]);

const SPOT_COMMODITY_TO_VECTOR: Record<string, string> = {
  XAUUSD: "GC=F",
  XAUEUR: "GC=F",
  XAU: "GC=F",
  GOLD: "GC=F",
  XAGUSD: "SI=F",
  XAGEUR: "SI=F",
  XAG: "SI=F",
  SILVER: "SI=F",
  XPTUSD: "PL=F",
  XPT: "PL=F",
  XPDUSD: "PA=F",
  XPD: "PA=F",
  XCUUSD: "HG=F",
  USOIL: "CL=F",
  WTI: "CL=F",
  UKOIL: "BZ=F",
  BRENT: "BZ=F",
  NGAS: "NG=F",
};

const PERP_SUFFIX_RE = /(?:\.P|[-_](?:SWAP|PERP|FUT|FUTURE))$/i;
const MULTIPLIER_PREFIX_RE = /^(?:1000000|10000|1000|1M)(?=[A-Z0-9]{2,})/i;
const DOMINANCE_COIN_BASES = new Set([
  "btc", "eth", "sol", "usdt", "usdc", "bnb", "xrp",
]);

export function stripPerpSuffix(rawSymbol: string): string {
  return rawSymbol.trim().replace(PERP_SUFFIX_RE, "");
}

export function normalizeIconTicker(rawBase: string): string {
  const cleaned = stripPerpSuffix(rawBase.trim().toUpperCase());
  if (!cleaned || cleaned.startsWith("CG:") || cleaned.startsWith("GT:")) {
    return "";
  }
  const stripped = cleaned.replace(MULTIPLIER_PREFIX_RE, "");
  return stripped.replace(/[^A-Z0-9]/g, "");
}

export function isSpotForexPair(rawSymbol: string): boolean {
  const cleaned = rawSymbol.trim().toUpperCase().replace(/=X$/i, "").replace(/[/\-_]/g, "");
  if (cleaned.length !== 6) return false;
  if (cleaned in SPOT_COMMODITY_TO_VECTOR) return false;
  const c1 = cleaned.slice(0, 3);
  const c2 = cleaned.slice(3, 6);
  return c1 !== c2 && FOREX_CURRENCY_CODES.has(c1) && FOREX_CURRENCY_CODES.has(c2);
}

function getSpotCommodityVector(rawSymbol: string): string | null {
  const cleaned = rawSymbol
    .trim()
    .toUpperCase()
    .replace(/=X$/i, "")
    .replace(/[/\-_]/g, "");
  return SPOT_COMMODITY_TO_VECTOR[cleaned] ?? null;
}

function stripAnyExchangePrefix(raw: string): { exchange: string | null; body: string } {
  const trimmed = raw.trim();
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx <= 0) return { exchange: null, body: trimmed };
  const prefix = trimmed.slice(0, colonIdx).trim().toUpperCase();
  const rest = trimmed.slice(colonIdx + 1).trim();
  const mappedPrefix = EXCHANGE_ALIAS_MAP[prefix] ?? prefix;
  if (
    mappedPrefix === "CRYPTOCAP" ||
    CRYPTO_EXCHANGE_PREFIXES.has(mappedPrefix) ||
    TRADITIONAL_EXCHANGE_PREFIXES.has(mappedPrefix)
  ) {
    return { exchange: mappedPrefix, body: rest };
  }
  return { exchange: null, body: trimmed };
}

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
  iconTicker: string;
  cgId?: string;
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
  const trimmed = rawSym.trim();
  if (/^(?:CG|GT):/i.test(trimmed)) {
    return { base: trimmed, quote: "" };
  }
  const upper = stripPerpSuffix(trimmed.toUpperCase());
  if (upper.includes("/") && upper.length > 24) {
    return { base: trimmed, quote: "" };
  }
  for (const sep of ["-", "_", "/"]) {
    if (upper.includes(sep)) {
      const parts = upper.split(sep).filter(Boolean);
      if (
        parts.length >= 3 &&
        ["SWAP", "PERP", "FUT", "FUTURE", "USDT", "USDC"].includes(parts[parts.length - 1])
      ) {
        return { base: parts[0], quote: parts[1] };
      }
      if (parts.length === 2) {
        if (["SWAP", "PERP", "FUT", "FUTURE"].includes(parts[1])) {
          return { base: parts[0], quote: "" };
        }
        return { base: parts[0], quote: parts[1] };
      }
    }
  }
  if (isSpotForexPair(upper) || getSpotCommodityVector(upper)) {
    const compact = upper.replace(/=X$/i, "");
    if (compact.length === 6) {
      return { base: compact.slice(0, 3), quote: compact.slice(3, 6) };
    }
    return { base: compact, quote: "" };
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
  const { exchange, body } = stripAnyExchangePrefix(trimmed);

  const idxCanonical = normalizeCryptoIndexSymbol(trimmed);
  if (idxCanonical) {
    const domBase = idxCanonical.endsWith(".D")
      ? idxCanonical.slice(0, -2)
      : idxCanonical;
    return {
      raw: rawInput.trim(),
      canonical: idxCanonical,
      tag,
      exchange: null,
      symbolWithoutPrefix: idxCanonical,
      base: idxCanonical,
      quote: "",
      iconTicker: DOMINANCE_COIN_BASES.has(domBase.toLowerCase()) ? domBase : "",
      assetClass: "indices",
      isCryptoIndex: true,
      delayed: false,
      sourceKind: "crypto_index",
    };
  }

  const isCg = exchange === "CG";
  const isGt = exchange === "GT";
  const upperBody = isCg || isGt ? body : body.toUpperCase();
  const normalizedBody = isCg || isGt ? body : stripPerpSuffix(upperBody);
  const canonical = exchange ? `${exchange}:${upperBody}` : upperBody;
  const assetClass = detectAssetClass(canonical);
  const pair = isCg || isGt
    ? { base: upperBody, quote: "" }
    : splitBaseQuotePair(normalizedBody);

  const iconTicker =
    isCg || isGt || assetClass !== "crypto" ? "" : normalizeIconTicker(pair.base);

  let sourceKind: SymbolSourceKind = "delayed_proxy";
  let delayed = assetClass !== "crypto";

  if (assetClass === "crypto") {
    delayed = false;
    const isBinanceDirectCandidate =
      (!exchange || exchange === "BINANCE") &&
      ["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "EUR", "TRY"].includes(pair.quote) &&
      !normalizedBody.includes("-") &&
      !normalizedBody.includes("_");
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
    iconTicker,
    ...(isCg && body ? { cgId: body.trim().toLowerCase() } : {}),
    assetClass,
    isCryptoIndex: false,
    delayed,
    sourceKind,
  };
}

export function isCryptoSymbol(symbol: string): boolean {
  const { base } = splitSymbolWorkspaceTag(symbol);
  const rawUpper = base.trim().toUpperCase();
  if (!rawUpper) return false;
  if (isCryptoGlobalIndexSymbol(rawUpper)) return false;
  if (CURATED_NON_CRYPTO_SET.has(rawUpper)) return false;

  const { exchange, body } = stripAnyExchangePrefix(rawUpper);
  if (exchange) {
    if (CRYPTO_EXCHANGE_PREFIXES.has(exchange)) return true;
    if (TRADITIONAL_EXCHANGE_PREFIXES.has(exchange)) return false;
  }

  const upper = stripPerpSuffix(body.toUpperCase());
  if (!upper) return false;
  if (CURATED_NON_CRYPTO_SET.has(upper)) return false;
  if (CRYPTO_ASSETS.some((a) => a.symbol === upper)) return true;
  if (upper.endsWith(".CA") || upper.endsWith(".SR") || upper.startsWith("^") || upper.endsWith("=F") || upper.endsWith("=X")) {
    return false;
  }
  if (getSpotCommodityVector(upper) || isSpotForexPair(upper)) {
    return false;
  }
  if (/^[A-Z0-9]{1,16}[-_/](USDT|USDC|FDUSD|BTC|ETH|USD)(?:[-_/](SWAP|PERP|FUT|FUTURE))?$/.test(body.toUpperCase())) {
    return true;
  }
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
  const untagged = stripSymbolWorkspaceTag(symbol).toUpperCase();
  if (!untagged) return "us";
  if (isCryptoGlobalIndexSymbol(untagged)) return "indices";

  const { exchange, body } = stripAnyExchangePrefix(untagged);
  if (exchange && CRYPTO_EXCHANGE_PREFIXES.has(exchange)) return "crypto";

  const s = stripPerpSuffix(body.toUpperCase());
  for (const def of ASSET_CLASSES) {
    if (CURATED_ASSETS[def.value].some((a) => a.symbol === s || a.symbol === untagged)) return def.value;
  }
  if (s.endsWith(".CA")) return "egx";
  if (s.endsWith(".SR")) return "tadawul";
  if (s.startsWith("^")) return "indices";
  if (s.endsWith("=F")) return "metals";
  if (getSpotCommodityVector(s)) return "metals";
  if (s.endsWith("=X") || isSpotForexPair(s)) return "forex";
  if (exchange && (exchange === "INDEX" || exchange === "TVC" || exchange === "SP" || exchange === "DJ")) {
    return "indices";
  }
  if (exchange === "TADAWUL") return "tadawul";
  if (exchange === "EGX") return "egx";
  if (exchange && (exchange === "FX" || exchange === "FX_IDC" || exchange === "OANDA" || exchange === "FOREXCOM")) {
    return "forex";
  }
  if (exchange && (exchange === "COMEX" || exchange === "NYMEX")) {
    return "metals";
  }
  if (isCryptoSymbol(untagged)) return "crypto";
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
  SPX: "us",
  NDX: "us",
  DJI: "us",
  DXY: "us",
  "^FTSE": "gb",
  "^GDAXI": "de",
  "^STOXX50E": "eu",
  "^N225": "jp",
  "^HSI": "hk",
  "^CASE30": "eg",
  "^TASI.SR": "sa",
};

function isSafeHttpsUrl(url?: string | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed);
}

export interface AssetIconSpec {
  kind: "crypto" | "stock" | "forex" | "commodity" | "index" | "crypto-index";
  urls: string[];
  flags?: [string, string];
  countryIso2?: string;
  base: string;
  badge: { label: string; bg: string };
}

/** Build ordered zero-cost real logo/flag CDN URLs for any trading symbol. */
export function getAssetIconSpec(
  symbol: string,
  overrideLogoUrl?: string | null,
  manifestLogoUrl?: string | null
): AssetIconSpec {
  const desc = parseSymbolDescriptor(symbol);
  const badge = getAssetBadgeInfo(symbol);
  const cleanUpper = stripPerpSuffix(desc.symbolWithoutPrefix.toUpperCase());
  const base = desc.base.toUpperCase();

  // Dominance / crypto global index symbols (including SOL.D, USDC.D, BNB.D, XRP.D, STABLE.D)
  const domMatch = cleanUpper.match(/^(BTC|ETH|SOL|USDT|USDC|BNB|XRP|STABLE|OTHERS)\.D$/);
  if (desc.isCryptoIndex || domMatch) {
    const coinBase = (desc.isCryptoIndex ? desc.canonical : cleanUpper).split(".")[0].toLowerCase();
    const urls: string[] = [];
    if (DOMINANCE_COIN_BASES.has(coinBase)) {
      if (isSafeHttpsUrl(manifestLogoUrl)) urls.push(manifestLogoUrl.trim());
      urls.push(
        `https://assets.coincap.io/assets/icons/${coinBase}@2x.png`,
        `https://cdn.jsdelivr.net/gh/atomiclabs/cryptocurrency-icons@master/128/color/${coinBase}.png`,
        `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/${coinBase}.svg`
      );
    }
    return {
      kind: "crypto-index",
      urls,
      base: desc.isCryptoIndex ? desc.canonical : cleanUpper,
      badge,
    };
  }

  if (desc.assetClass === "forex") {
    const pair = cleanUpper.replace(/=X$/i, "").replace(/[/\-_]/g, "");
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
    const vecBase = getSpotCommodityVector(cleanUpper) ?? cleanUpper;
    return { kind: "commodity", urls: [], base: vecBase, badge };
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
    if (isSafeHttpsUrl(overrideLogoUrl)) urls.push(overrideLogoUrl.trim());
    if (curated?.logoUrl && isSafeHttpsUrl(curated.logoUrl)) urls.push(curated.logoUrl);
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
  // Cascade: (1) explicit/runtime override -> (2) daily manifest -> (3) coincap -> (4) atomiclabs -> (5) spothq -> (6) monogram
  const urls: string[] = [];
  const pushUnique = (u: string) => {
    if (!urls.includes(u)) urls.push(u);
  };
  if (isSafeHttpsUrl(overrideLogoUrl)) pushUnique(overrideLogoUrl.trim());
  if (isSafeHttpsUrl(manifestLogoUrl)) pushUnique(manifestLogoUrl.trim());

  const iconLow = desc.iconTicker.toLowerCase();
  if (desc.exchange !== "GT" && desc.exchange !== "CG" && iconLow && iconLow.length <= 16) {
    pushUnique(`https://assets.coincap.io/assets/icons/${iconLow}@2x.png`);
    pushUnique(`https://cdn.jsdelivr.net/gh/atomiclabs/cryptocurrency-icons@master/128/color/${iconLow}.png`);
    pushUnique(`https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/${iconLow}.svg`);
  }
  return { kind: "crypto", urls, base: desc.iconTicker || base || cleanUpper, badge };
}