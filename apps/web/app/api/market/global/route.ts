import { NextResponse } from "next/server";
import { fetchFearGreedCached, getTop125DominanceSnapshot } from "@/lib/server/dominance-cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [dominance, fearGreed] = await Promise.all([
      getTop125DominanceSnapshot(),
      fetchFearGreedCached(),
    ]);

    if (dominance) {
      const btcD = dominance.dominance["BTC.D"]?.value ?? null;
      const ethD = dominance.dominance["ETH.D"]?.value ?? null;
      const usdtD = dominance.dominance["USDT.D"]?.value ?? null;
      return NextResponse.json(
        {
          btcDominance: btcD,
          ethDominance: ethD,
          usdtDominance: usdtD,
          totalMarketCapUsd: dominance.totalUsd,
          marketCapChange24h: dominance.totalChange24hPct,
          activeCryptos: dominance.coinCount,
          basis: dominance.basis,
          source: dominance.source,
          stale: dominance.stale ?? false,
          dominance,
          ...(fearGreed ?? dominance.fearGreed ? { fearGreed: fearGreed ?? dominance.fearGreed } : {}),
        },
        {
          headers: {
            "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
          },
        }
      );
    }

    return NextResponse.json(
      { error: "Global crypto market data temporarily unavailable" },
      { status: 502 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load global stats";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
