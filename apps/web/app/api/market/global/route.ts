import { NextResponse } from "next/server";

export const revalidate = 300;

export async function GET() {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/global", {
      headers: { Accept: "application/json", "User-Agent": "MersadX/0.1" },
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return NextResponse.json({ error: `Upstream ${res.status}` }, { status: 502 });
    }
    const json = await res.json();
    const raw = json?.data ?? {};
    const pct = raw?.market_cap_percentage ?? {};
    const cap = raw?.total_market_cap ?? {};
    return NextResponse.json({
      btcDominance: Number((pct.btc ?? 0).toFixed(2)),
      ethDominance: Number((pct.eth ?? 0).toFixed(2)),
      totalMarketCapUsd: Number(cap.usd ?? 0),
      marketCapChange24h: Number((raw.market_cap_change_percentage_24h_usd ?? 0).toFixed(2)),
      activeCryptos: Number(raw.active_cryptocurrencies ?? 0),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load global stats";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
