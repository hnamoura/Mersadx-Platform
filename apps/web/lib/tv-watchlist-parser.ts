import {
  CRYPTO_INDEX_ALIASES,
  FOREX_ASSETS,
  US_ASSETS,
  normalizeCryptoIndexSymbol,
} from "@mersadx/shared";

export interface ParsedTradingViewWatchlist {
  items: string[];
  sectionsCount: number;
  symbolsCount: number;
}

const FOREX_PREFIXES = new Set([
  "FX",
  "FX_IDC",
  "OANDA",
  "FOREXCOM",
  "PEPPERSTONE",
  "CAPITALCOM",
  "ICMARKETS",
  "SAXO",
  "TWELVEDATA",
]);

const FOREX_ALIAS_MAP: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const entry of FOREX_ASSETS) {
    const sym = entry.symbol.toUpperCase();
    map.set(sym, sym);
    const bare = sym.replace(/=X$/i, "");
    map.set(bare, sym);
    for (const alias of entry.aliases ?? []) {
      map.set(alias.toUpperCase(), sym);
    }
  }
  return map;
})();

const US_SYMBOL_SET: ReadonlySet<string> = new Set(
  US_ASSETS.map((a) => a.symbol.toUpperCase())
);

const CSV_HEADER_TOKENS = new Set([
  "SYMBOL",
  "TICKER",
  "INSTRUMENT",
  "PAIR",
  "NAME",
  "MARKET",
]);

const KNOWN_INDEX_ALIASES = new Map<string, string>([
  ["SPX", "^GSPC"],
  ["SPX500", "^GSPC"],
  ["NDX", "^NDX"],
  ["NAS100", "^NDX"],
  ["IXIC", "^IXIC"],
  ["DJI", "^DJI"],
  ["US30", "^DJI"],
  ["VIX", "^VIX"],
  ["DXY", "DX-Y.NYB"],
]);

function formatSectionMarker(title: string): string {
  const cleaned = title.trim().replace(/^[-=#\s]+|[-=#\s]+$/g, "").trim();
  const label = (cleaned || "SECTION").toUpperCase();
  return `=== ${label} ===`;
}

/**
 * Normalizes a single TradingView/CSV symbol entry into its canonical MersadX format.
 * Preserves workspace `#TAG` suffixes when present.
 */
export function normalizeTradingViewSymbol(rawToken: string): string | null {
  const trimmed = rawToken.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!trimmed) return null;

  // Separate optional inline workspace tag (e.g. BTCUSDT#SMC) — exclude TradingView `###SECTION`
  const tagIdx = trimmed.indexOf("#");
  const baseRaw = (tagIdx > 0 ? trimmed.slice(0, tagIdx) : trimmed).trim();
  const wsTag = tagIdx > 0 ? trimmed.slice(tagIdx + 1).trim() : "";

  if (!baseRaw || baseRaw.length > 48) return null;

  let upper = baseRaw.toUpperCase();
  if (CSV_HEADER_TOKENS.has(upper) && !wsTag) return null;

  // Extract optional EXCHANGE: prefix
  let exchange = "";
  let body = upper;
  const colonIdx = upper.indexOf(":");
  if (colonIdx > 0) {
    exchange = upper.slice(0, colonIdx).trim();
    body = upper.slice(colonIdx + 1).trim();
  }
  if (!body) return null;

  // Crypto global dominance / market-cap indices
  const idxSym = normalizeCryptoIndexSymbol(exchange ? `${exchange}:${body}` : body);
  if (idxSym) return wsTag ? `${idxSym}#${wsTag}` : idxSym;
  if (exchange === "CRYPTOCAP" && CRYPTO_INDEX_ALIASES[body]) {
    const mapped = CRYPTO_INDEX_ALIASES[body];
    return wsTag ? `${mapped}#${wsTag}` : mapped;
  }

  // Strip TradingView perpetual futures suffix `.P` (e.g. BTCUSDT.P -> BTCUSDT)
  if (body.endsWith(".P") && body.length > 3) {
    body = body.slice(0, -2);
  }

  // Clean slash separators in FX/crypto pairs (e.g. EUR/USD -> EURUSD, BTC/USDT -> BTCUSDT)
  const compact = body.replace(/\//g, "");

  // Explicit TradingView FX exchange prefixes: map known pairs to canonical MersadX alias (e.g. FX:EURUSD -> EURUSD=X)
  // while keeping spot metals (e.g. OANDA:XAUUSD -> XAUUSD) intact.
  if (FOREX_PREFIXES.has(exchange)) {
    const fxMatch = FOREX_ALIAS_MAP.get(compact);
    if (fxMatch) {
      return wsTag ? `${fxMatch}#${wsTag}` : fxMatch;
    }
    // Preserve metals like XAUUSD / XAGUSD cleanly
    const clean = compact.replace(/[^A-Z0-9._=\-^]/g, "");
    if (!clean) return null;
    return wsTag ? `${clean}#${wsTag}` : clean;
  }

  // Indices prefix (TVC:SPX, TVC:DXY, TVC:NDX, etc.)
  if (exchange === "TVC" || exchange === "SP" || exchange === "DJ") {
    const mappedIdx = KNOWN_INDEX_ALIASES.get(compact);
    if (mappedIdx) return wsTag ? `${mappedIdx}#${wsTag}` : mappedIdx;
  }

  // Known bare FX pair (e.g. EURUSD=X stays EURUSD=X)
  if (compact.endsWith("=X") || compact.endsWith("=F") || compact.startsWith("^")) {
    return wsTag ? `${compact}#${wsTag}` : compact;
  }

  // US stocks (NASDAQ:AAPL -> AAPL) & crypto (BINANCE:BTCUSDT.P -> BTCUSDT)
  if (US_SYMBOL_SET.has(compact)) {
    return wsTag ? `${compact}#${wsTag}` : compact;
  }

  const sanitized = compact.replace(/[^A-Z0-9._=\-^]/g, "");
  if (!sanitized || sanitized.length > 32) return null;

  return wsTag ? `${sanitized}#${wsTag}` : sanitized;
}

/**
 * Parses TradingView `.txt` watchlists (both newline- and comma-separated),
 * section headers (`###SECTION NAME` → `=== SECTION NAME ===`), and raw/CSV symbol lists.
 * Deduplicates while preserving section order.
 */
export function parseTradingViewWatchlistText(raw: string): ParsedTradingViewWatchlist {
  if (!raw || typeof raw !== "string") {
    return { items: [], sectionsCount: 0, symbolsCount: 0 };
  }

  const normalizedLines = raw.replace(/\r\n?/g, "\n").split("\n");
  const items: string[] = [];
  const seenSymbols = new Set<string>();
  const seenSections = new Set<string>();
  let sectionsCount = 0;
  let symbolsCount = 0;

  const pushSection = (title: string) => {
    const marker = formatSectionMarker(title);
    if (seenSections.has(marker)) return;
    seenSections.add(marker);
    items.push(marker);
    sectionsCount += 1;
  };

  const pushSymbol = (rawToken: string) => {
    const sym = normalizeTradingViewSymbol(rawToken);
    if (!sym || seenSymbols.has(sym)) return;
    seenSymbols.add(sym);
    items.push(sym);
    symbolsCount += 1;
  };

  for (const rawLine of normalizedLines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    // TradingView single-line export often separates tokens (including ###SECTION) by commas
    const parts = line.includes(",")
      ? line.split(",").map((p) => p.trim()).filter(Boolean)
      : [line];

    for (const part of parts) {
      // ###SECTION NAME (TradingView header)
      if (part.startsWith("###")) {
        const title = part.slice(3).trim();
        if (title) pushSection(title);
        continue;
      }

      // Existing MersadX section marker (=== SECTION === or --- SECTION ---)
      if (part.startsWith("===") || part.startsWith("---")) {
        pushSection(part);
        continue;
      }

      // Skip single-hash comment lines (not inline BTCUSDT#TAG)
      if (part.startsWith("#")) continue;

      // Support whitespace/semicolon separated raw text lists when no colon/section
      if (/[\s;]+/.test(part)) {
        const subTokens = part.split(/[\s;]+/).filter(Boolean);
        for (const sub of subTokens) {
          if (sub.startsWith("###")) {
            const title = sub.slice(3).trim();
            if (title) pushSection(title);
          } else {
            pushSymbol(sub);
          }
        }
      } else {
        pushSymbol(part);
      }
    }
  }

  return { items, sectionsCount, symbolsCount };
}
