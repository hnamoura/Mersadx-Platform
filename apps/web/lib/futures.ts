export interface PerpFuturesInfo {
  fundingRate: number | null;
  openInterest: number | null;
}

export async function fetchPerpFuturesInfo(
  symbol: string,
  signal?: AbortSignal
): Promise<PerpFuturesInfo | null> {
  const clean = encodeURIComponent(symbol.toUpperCase());
  const [premRes, oiRes] = await Promise.all([
    fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${clean}`, { signal }).catch(
      () => null
    ),
    fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${clean}`, { signal }).catch(
      () => null
    ),
  ]);

  let fundingRate: number | null = null;
  let openInterest: number | null = null;

  if (premRes && premRes.ok) {
    const d = await premRes.json().catch(() => null);
    if (d && d.lastFundingRate !== undefined) {
      const val = Number(d.lastFundingRate);
      if (Number.isFinite(val)) fundingRate = val;
    }
  }
  if (oiRes && oiRes.ok) {
    const d = await oiRes.json().catch(() => null);
    if (d && d.openInterest !== undefined) {
      const val = Number(d.openInterest);
      if (Number.isFinite(val)) openInterest = val;
    }
  }

  return fundingRate !== null || openInterest !== null ? { fundingRate, openInterest } : null;
}
