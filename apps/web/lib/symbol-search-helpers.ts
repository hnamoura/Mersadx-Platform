import { parseSymbolDescriptor } from "@mersadx/shared";

export type VenueFilterId = "ALL" | "BINANCE" | "BYBIT" | "OKX" | "YAHOO" | "INDEX";

export interface VenueChipMeta {
  id: VenueFilterId;
  labelAr: string;
  labelEn: string;
}

export const VENUE_FILTER_CHIPS: ReadonlyArray<VenueChipMeta> = [
  { id: "ALL", labelAr: "كل المنصات", labelEn: "ALL" },
  { id: "BINANCE", labelAr: "بينانس", labelEn: "BINANCE" },
  { id: "BYBIT", labelAr: "بايبت", labelEn: "BYBIT" },
  { id: "OKX", labelAr: "OKX", labelEn: "OKX" },
  { id: "YAHOO", labelAr: "ياهو", labelEn: "YAHOO" },
  { id: "INDEX", labelAr: "مؤشرات", labelEn: "INDEX" },
];

export interface VenueComparableRow {
  symbol: string;
  exchange?: string;
  isIndex?: boolean;
  delayed?: boolean;
}

const YAHOO_EXCHANGE_TOKENS = [
  "YAHOO",
  "NASDAQ",
  "NYSE",
  "AMEX",
  "TADAWUL",
  "EGX",
  "FOREX",
  "COMEX",
  "NYMEX",
  "CBOE",
  "LSE",
  "ADX",
  "DFM",
  "QSE",
  "IDX",
];

/**
 * Normalize a symbol row's venue/exchange identifier to one of the canonical
 * VenueFilterId values when applicable, otherwise return the uppercased exchange.
 */
export function normalizeVenue(row: VenueComparableRow): VenueFilterId | string {
  const desc = parseSymbolDescriptor(row.symbol);
  if (row.isIndex || desc.isCryptoIndex) {
    return "INDEX";
  }

  const rawEx = (row.exchange ?? desc.exchange ?? "").trim().toUpperCase();
  if (rawEx.includes("INDEX") || rawEx === "CRYPTOCAP") return "INDEX";
  if (rawEx.includes("BINANCE")) return "BINANCE";
  if (rawEx.includes("BYBIT")) return "BYBIT";
  if (rawEx.includes("OKX")) return "OKX";
  if (YAHOO_EXCHANGE_TOKENS.some((tok) => rawEx.includes(tok))) return "YAHOO";

  if (rawEx) return rawEx;
  if (row.delayed || desc.delayed) return "YAHOO";
  return desc.assetClass === "crypto" ? "BINANCE" : "YAHOO";
}

/**
 * Filter symbol rows by the active venue filter chip.
 */
export function filterRowsByVenue<T extends VenueComparableRow>(
  rows: readonly T[],
  venue: VenueFilterId
): T[] {
  if (venue === "ALL") return [...rows];
  return rows.filter((row) => normalizeVenue(row) === venue);
}

const QUOTE_SUFFIX_RE = /(USDT|USDC|FDUSD|BUSD|TUSD|USD|EUR|BTC|ETH|=F|=X|\.SR|\.CA|\.DU|\.AD|\.QA)$/i;

/**
 * Extract the normalized base asset ticker for grouping alternative listings
 * across venues and quote currencies (e.g., BYBIT:BTCUSDT, BTCUSDC, BTC-USD -> BTC).
 */
export function extractBaseAsset(symbol: string): string {
  const desc = parseSymbolDescriptor(symbol);
  if (desc.isCryptoIndex) {
    return desc.canonical.replace(/\.D$/i, "").toUpperCase();
  }
  const cleanBase = (desc.base ?? "").trim().toUpperCase();
  if (cleanBase && cleanBase !== desc.symbolWithoutPrefix.toUpperCase()) {
    return cleanBase.replace(/-USD$/i, "").replace(/-USDT$/i, "");
  }
  const withoutPrefix = desc.symbolWithoutPrefix.trim().toUpperCase();
  const hyphenIdx = withoutPrefix.indexOf("-");
  if (hyphenIdx > 0) {
    return withoutPrefix.slice(0, hyphenIdx);
  }
  const stripped = withoutPrefix.replace(QUOTE_SUFFIX_RE, "");
  return stripped || withoutPrefix;
}

/**
 * Find alternative venue or quote listings sharing the same base asset as `target`,
 * excluding `target` itself (matched by canonical symbol + normalized venue).
 */
export function findAlternativeListings<T extends VenueComparableRow>(
  target: T,
  pool: readonly T[],
  maxAlternatives = 5
): T[] {
  const targetBase = extractBaseAsset(target.symbol);
  if (!targetBase) return [];
  const targetSym = target.symbol.trim().toUpperCase();
  const targetVenue = normalizeVenue(target);
  const seen = new Set<string>([`${targetVenue}::${targetSym}`]);
  const out: T[] = [];

  for (const row of pool) {
    const rowSym = row.symbol.trim().toUpperCase();
    const rowVenue = normalizeVenue(row);
    const key = `${rowVenue}::${rowSym}`;
    if (seen.has(key)) continue;
    if (rowSym === targetSym && rowVenue === targetVenue) continue;
    if (extractBaseAsset(row.symbol) !== targetBase) continue;
    seen.add(key);
    out.push(row);
    if (out.length >= maxAlternatives) break;
  }

  return out;
}
