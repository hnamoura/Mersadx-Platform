export interface PerpFuturesInfo {
  fundingRate: number | null;
  annualizedFundingPct?: number | null;
  markPrice?: number | null;
  nextFundingTime?: number | null;
  openInterest: number | null;
  longShortRatio?: number | null;
}

export async function fetchPerpFuturesInfo(
  symbol: string,
  signal?: AbortSignal
): Promise<PerpFuturesInfo | null> {
  const clean = encodeURIComponent(symbol.toUpperCase());
  const [premRes, oiRes, lsRes] = await Promise.all([
    fetch(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${clean}`, { signal }).catch(
      () => null
    ),
    fetch(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${clean}`, { signal }).catch(
      () => null
    ),
    fetch(
      `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${clean}&period=1h&limit=1`,
      { signal }
    ).catch(() => null),
  ]);

  let fundingRate: number | null = null;
  let markPrice: number | null = null;
  let nextFundingTime: number | null = null;
  let openInterest: number | null = null;
  let longShortRatio: number | null = null;

  if (premRes && premRes.ok) {
    const d = await premRes.json().catch(() => null);
    if (d && d.lastFundingRate !== undefined) {
      const val = Number(d.lastFundingRate);
      if (Number.isFinite(val)) fundingRate = val;
    }
    if (d && d.markPrice !== undefined) {
      const mp = Number(d.markPrice);
      if (Number.isFinite(mp)) markPrice = mp;
    }
    if (d && d.nextFundingTime !== undefined) {
      const nf = Number(d.nextFundingTime);
      if (Number.isFinite(nf) && nf > 0) nextFundingTime = nf;
    }
  }
  if (oiRes && oiRes.ok) {
    const d = await oiRes.json().catch(() => null);
    if (d && d.openInterest !== undefined) {
      const val = Number(d.openInterest);
      if (Number.isFinite(val)) openInterest = val;
    }
  }
  if (lsRes && lsRes.ok) {
    const arr = await lsRes.json().catch(() => null);
    if (Array.isArray(arr) && arr[0]?.longShortRatio !== undefined) {
      const ls = Number(arr[0].longShortRatio);
      if (Number.isFinite(ls)) longShortRatio = ls;
    }
  }

  return fundingRate !== null || openInterest !== null
    ? {
        fundingRate,
        annualizedFundingPct: fundingRate !== null ? fundingRate * 3 * 365 * 100 : null,
        markPrice,
        nextFundingTime,
        openInterest,
        longShortRatio,
      }
    : null;
}
