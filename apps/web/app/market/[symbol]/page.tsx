export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { getAssetDisplayName } from "@mersadx/shared";
import MarketClient from "./MarketClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ symbol: string }>;
}): Promise<Metadata> {
  const { symbol: raw } = await params;
  const sym = decodeURIComponent(raw).toUpperCase();
  const display = getAssetDisplayName(sym, "en") || sym;
  const title = `${sym} (${display}) — Price, Technical Gauge & Analysis`;
  const description = `Live ${sym} market overview, multi-timeframe technical indicator gauge, news feed, and interactive charting on MersadX.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

export default async function MarketPage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol: symbolParam } = await params;
  return <MarketClient symbol={decodeURIComponent(symbolParam).toUpperCase()} />;
}
