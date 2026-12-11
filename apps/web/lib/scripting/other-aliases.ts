export const OTHER_SYMBOL_ALIASES: Record<string, string> = {
  GOLD: "GC=F",
  XAU: "GC=F",
  XAUUSD: "GC=F",
  SILVER: "SI=F",
  XAG: "SI=F",
  OIL: "CL=F",
  WTI: "CL=F",
  USOIL: "CL=F",
  BRENT: "BZ=F",
  UKOIL: "BZ=F",
  SPX: "^GSPC",
  SP500: "^GSPC",
  US500: "^GSPC",
  NDX: "^NDX",
  NAS100: "^NDX",
  US100: "^NDX",
  DJI: "^DJI",
  US30: "^DJI",
  DXY: "DX-Y.NYB",
  VIX: "^VIX",
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  SOL: "SOLUSDT",
};

/** Normalize cross-symbol reference while preserving CoinGecko/GeckoTerminal suffix casing. */
export function normalizeOtherScriptSymbol(raw: unknown): string {
  const clean = String(raw ?? "").trim();
  if (!clean) return "";
  if (/^(?:cg|gt):/i.test(clean)) {
    return clean.slice(0, 3).toUpperCase() + clean.slice(3);
  }
  const compact = clean.replace(/[\s/]/g, "").toUpperCase();
  return OTHER_SYMBOL_ALIASES[compact] ?? compact;
}
