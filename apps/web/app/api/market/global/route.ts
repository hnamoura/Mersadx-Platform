import { NextResponse } from "next/server";

export const revalidate = 300;

async function fetchFearGreedLatest() {
  try {
    const r = await fetch("https://api.alternative.me/fng/?limit=1", { next: { revalidate: 300 } });
    if (!r.ok) return undefined;
    const j = await r.json();
    const row = j?.data?.[0];
    const value = Number(row?.value ?? 0);
    if (!value) return undefined;
    return {
      value,
      classification: String(row?.value_classification || "Neutral"),
      classificationAr:
        value <= 24 ? "خوف شديد" : value <= 45 ? "خوف" : value <= 55 ? "محايد" : value <= 75 ? "جشع" : "جشع شديد",
    };
  } catch {
    return undefined;
  }
}

export async function GET() {
  try {
    const [res, fearGreed] = await Promise.all([
      fetch("https://api.coingecko.com/api/v3/global", {
        headers: { Accept: "application/json", "User-Agent": "MersadX/0.1" },
        next: { revalidate: 300 },
      }),
      fetchFearGreedLatest(),
    ]);
    if (res.ok) {
      const json = await res.json();
      const raw = json?.data ?? {};
      const pct = raw?.market_cap_percentage ?? {};
      const cap = raw?.total_market_cap ?? {};
      return NextResponse.json({
        btcDominance: Number((pct.btc ?? 0).toFixed(2)),
        ethDominance: Number((pct.eth ?? 0).toFixed(2)),
        usdtDominance: Number((pct.usdt ?? 4.8).toFixed(2)),
        totalMarketCapUsd: Number(cap.usd ?? 0),
        marketCapChange24h: Number((raw.market_cap_change_percentage_24h_usd ?? 0).toFixed(2)),
        activeCryptos: Number(raw.active_cryptocurrencies ?? 0),
        ...(fearGreed ? { fearGreed } : {}),
      });
    }
    const cp = await fetch("https://api.coinpaprika.com/v1/global", {
      headers: { Accept: "application/json", "User-Agent": "MersadX/0.1" },
      next: { revalidate: 300 },
    });
    if (cp.ok) {
      const data = await cp.json();
      return NextResponse.json({
        btcDominance: Number(Number(data?.bitcoin_dominance_percentage ?? 0).toFixed(2)),
        ethDominance: Number(Number(data?.ethereum_dominance_percentage ?? 0).toFixed(2)),
        usdtDominance: 4.8,
        totalMarketCapUsd: Number(data?.market_cap_usd ?? 0),
        marketCapChange24h: Number(Number(data?.market_cap_change_24h ?? 0).toFixed(2)),
        activeCryptos: Number(data?.cryptocurrencies_number ?? 0),
        ...(fearGreed ? { fearGreed } : {}),
      });
    }
    return NextResponse.json({ error: `Upstream ${res.status}` }, { status: 502 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load global stats";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
