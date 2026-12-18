export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getAssetDisplayName } from "@mersadx/shared";
import MarketClient from "@/app/market/[symbol]/MarketClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ symbol: string }>;
}): Promise<Metadata> {
  const { symbol: raw } = await params;
  const sym = decodeURIComponent(raw).toUpperCase();
  const display = getAssetDisplayName(sym, "en") || sym;
  const title = `${sym} (${display}) — Price, Analytics & Technical Gauge | MersadX`;
  const description = `Dedicated ${sym} overview on MersadX: 24h range, 52-week high/low, 30d volatility, distance from ATH, perpetual futures metrics, multi-period returns, TA gauge, and private notes.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

export default async function SymbolDetailPage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol: symbolParam } = await params;
  return <MarketClient symbol={decodeURIComponent(symbolParam).toUpperCase()} />;
}
