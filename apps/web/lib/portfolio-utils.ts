import {
  detectAssetClass,
  getCryptoSector,
  parseSymbolDescriptor,
  SECTOR_OPTIONS,
  stripSymbolWorkspaceTag,
} from "@mersadx/shared";
import type { PortfolioEntry } from "./store";

export interface SimpleQuote {
  price: number;
  pct: number;
}

/**
 * Resolves live or delayed quote for any symbol variant (workspace tags,
 * exchange prefixes, or mixed casing) from Binance tickers + fallback quotes.
 */
export function resolvePortfolioQuote(
  sym: string,
  tickerMap: Map<string, { lastPrice: number; priceChangePercent: number }>,
  extraQuotes?: Record<string, SimpleQuote>
): SimpleQuote | null {
  const clean = stripSymbolWorkspaceTag(sym).trim();
  const upper = clean.toUpperCase();
  const desc = parseSymbolDescriptor(clean);
  const candidates = [
    sym,
    clean,
    upper,
    desc.canonical,
    desc.canonical.toUpperCase(),
    desc.symbolWithoutPrefix,
    desc.symbolWithoutPrefix.toUpperCase(),
  ];

  for (const key of candidates) {
    if (!key) continue;
    const t = tickerMap.get(key);
    if (t && Number.isFinite(t.lastPrice) && t.lastPrice > 0) {
      return { price: t.lastPrice, pct: t.priceChangePercent };
    }
    const extra = extraQuotes?.[key];
    if (extra && Number.isFinite(extra.price) && extra.price > 0) {
      return extra;
    }
  }
  return null;
}

export interface PortfolioAllocationSlice {
  label: string;
  value: number;
  sharePct: number;
  color: string;
}

export interface PortfolioSummary {
  openLots: PortfolioEntry[];
  closedLots: PortfolioEntry[];
  totalValue: number;
  openCostBasis: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  realizedPnl: number;
  totalFees: number;
  todaysPnl: number;
  assetAllocation: PortfolioAllocationSlice[];
  sectorAllocation: PortfolioAllocationSlice[];
}

const ALLOCATION_PALETTE = [
  "#2962ff",
  "#089981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f23645",
  "#84cc16",
];

const CLASS_LABELS: Record<string, string> = {
  crypto: "Crypto",
  us: "US Equities",
  stocks: "US Equities",
  forex: "Forex",
  metals: "Commodities",
  indices: "Indices",
  egx: "EGX",
  tadawul: "Tadawul",
};

export function computePortfolioSummary(
  entries: PortfolioEntry[],
  getQuote: (symbol: string) => SimpleQuote | null
): PortfolioSummary {
  const openLots: PortfolioEntry[] = [];
  const closedLots: PortfolioEntry[] = [];

  let totalValue = 0;
  let openCostBasis = 0;
  let realizedPnl = 0;
  let totalFees = 0;
  let todaysPnl = 0;

  const byAsset = new Map<string, number>();
  const bySector = new Map<string, number>();

  for (const lot of entries) {
    const fee = lot.fee && Number.isFinite(lot.fee) ? Math.max(0, lot.fee) : 0;
    totalFees += fee;
    if (lot.sellPrice && lot.sellPrice > 0) {
      closedLots.push(lot);
      realizedPnl += (lot.sellPrice - lot.buyPrice) * lot.qty - fee;
      continue;
    }

    openLots.push(lot);
    const quote = getQuote(lot.symbol);
    const curPrice = quote?.price ?? lot.buyPrice;
    const pct24h = quote?.pct ?? 0;
    const value = lot.qty * curPrice;
    const cost = lot.qty * lot.buyPrice + fee;
    totalValue += value;
    openCostBasis += cost;

    if (Number.isFinite(pct24h) && pct24h > -99.9) {
      const prevValue = value / (1 + pct24h / 100);
      todaysPnl += value - prevValue;
    }

    const baseKey = stripSymbolWorkspaceTag(lot.symbol).toUpperCase();
    byAsset.set(baseKey, (byAsset.get(baseKey) ?? 0) + value);

    const sector = getCryptoSector(baseKey);
    const sectorLabel = sector
      ? SECTOR_OPTIONS.find((o) => o.key === sector)?.en ?? sector.toUpperCase()
      : CLASS_LABELS[detectAssetClass(baseKey)] ?? "Other";
    bySector.set(sectorLabel, (bySector.get(sectorLabel) ?? 0) + value);
  }

  const unrealizedPnl = totalValue - openCostBasis;
  const unrealizedPnlPct = openCostBasis > 0 ? (unrealizedPnl / openCostBasis) * 100 : 0;

  const toSlices = (map: Map<string, number>): PortfolioAllocationSlice[] => {
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    return sorted.map(([label, value], idx) => ({
      label,
      value,
      sharePct: totalValue > 0 ? (value / totalValue) * 100 : 0,
      color: ALLOCATION_PALETTE[idx % ALLOCATION_PALETTE.length],
    }));
  };

  return {
    openLots,
    closedLots,
    totalValue,
    openCostBasis,
    unrealizedPnl,
    unrealizedPnlPct,
    realizedPnl,
    totalFees,
    todaysPnl,
    assetAllocation: toSlices(byAsset),
    sectorAllocation: toSlices(bySector),
  };
}

export function escapeCsvField(raw: unknown): string {
  const s = raw === null || raw === undefined ? "" : String(raw);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatPortfolioCsv(
  entries: PortfolioEntry[],
  getQuote: (symbol: string) => SimpleQuote | null
): string {
  const header = [
    "Symbol",
    "Status",
    "Qty",
    "BuyPrice",
    "SellPrice",
    "CurrentPrice",
    "Fee",
    "NetPnl",
    "BoughtAt",
    "ClosedAt",
    "Note",
  ].join(",");

  const rows = entries.map((p) => {
    const isClosed = Boolean(p.sellPrice && p.sellPrice > 0);
    const q = getQuote(p.symbol);
    const cur = q?.price ?? p.buyPrice;
    const exitOrCur = isClosed ? (p.sellPrice as number) : cur;
    const fee = p.fee ?? 0;
    const pnl = (exitOrCur - p.buyPrice) * p.qty - fee;
    return [
      escapeCsvField(p.symbol),
      escapeCsvField(isClosed ? "closed" : "open"),
      escapeCsvField(p.qty),
      escapeCsvField(p.buyPrice),
      escapeCsvField(isClosed ? p.sellPrice : ""),
      escapeCsvField(cur),
      escapeCsvField(fee),
      escapeCsvField(pnl.toFixed(2)),
      escapeCsvField(p.boughtAt ?? ""),
      escapeCsvField(p.closedAt ?? ""),
      escapeCsvField(p.note ?? ""),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}

function splitCsvRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function parsePortfolioCsv(csvText: string): Array<Omit<PortfolioEntry, "id">> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCells = splitCsvRow(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCells.includes("symbol") || firstCells.includes("qty") || firstCells.includes("buyprice");

  const colIndex = (names: string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    for (const n of names) {
      const idx = firstCells.indexOf(n);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const symIdx = colIndex(["symbol", "ticker", "asset"], 0);
  const qtyIdx = colIndex(["qty", "quantity", "amount"], 1);
  const buyIdx = colIndex(["buyprice", "buy_price", "entry", "price"], 2);
  const feeIdx = colIndex(["fee", "commission"], -1);
  const sellIdx = colIndex(["sellprice", "sell_price", "exit"], -1);
  const boughtAtIdx = colIndex(["boughtat", "bought_at", "date"], -1);
  const closedAtIdx = colIndex(["closedat", "closed_at"], -1);
  const noteIdx = colIndex(["note", "notes"], -1);

  const out: Array<Omit<PortfolioEntry, "id">> = [];
  const start = hasHeader ? 1 : 0;

  for (let i = start; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i]);
    const symbol = (cols[symIdx] ?? "").trim().toUpperCase();
    const qty = Number(cols[qtyIdx]);
    const buyPrice = Number(cols[buyIdx]);
    if (!symbol || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(buyPrice) || buyPrice <= 0) {
      continue;
    }
    const fee = feeIdx >= 0 ? Number(cols[feeIdx]) : undefined;
    const sellPrice = sellIdx >= 0 ? Number(cols[sellIdx]) : undefined;
    const boughtAt = boughtAtIdx >= 0 && cols[boughtAtIdx] ? cols[boughtAtIdx] : undefined;
    const closedAt = closedAtIdx >= 0 && cols[closedAtIdx] ? cols[closedAtIdx] : undefined;
    const note = noteIdx >= 0 && cols[noteIdx] ? cols[noteIdx] : undefined;
    out.push({
      symbol,
      qty,
      buyPrice,
      fee: fee !== undefined && Number.isFinite(fee) && fee >= 0 ? fee : undefined,
      sellPrice: sellPrice !== undefined && Number.isFinite(sellPrice) && sellPrice > 0 ? sellPrice : undefined,
      boughtAt,
      closedAt,
      note,
    });
  }

  return out;
}
