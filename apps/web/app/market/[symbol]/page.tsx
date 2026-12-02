export const dynamic = "force-dynamic";

import MarketClient from "./MarketClient";

export default async function MarketPage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol: symbolParam } = await params;
  return <MarketClient symbol={symbolParam.toUpperCase()} />;
}
