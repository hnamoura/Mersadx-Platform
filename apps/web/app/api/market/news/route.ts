import { NextRequest, NextResponse } from "next/server";

export const revalidate = 300;

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function toYahooTicker(raw?: string | null): string {
  if (!raw) return "BTC-USD,ETH-USD,EURUSD=X,GC=F,^GSPC";
  const clean = raw.trim().toUpperCase().split(/\s+/)[0];
  if (clean.endsWith("USDT") && clean.length > 4) {
    return `${clean.slice(0, -4)}-USD,BTC-USD`;
  }
  if (/^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE)$/.test(clean)) {
    return `${clean}-USD,BTC-USD`;
  }
  return clean;
}

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("q") || req.nextUrl.searchParams.get("s");
  const yahooSyms = toYahooTicker(sym);
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
    yahooSyms
  )}&region=US&lang=en-US`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 MersadX/0.1" },
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return NextResponse.json({ query: yahooSyms, articles: [] });
    }
    const xml = await res.text();
    const articles: Array<{ title: string; url: string; source: string; seendate: string }> = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && articles.length < 12) {
      const block = m[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const srcMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      if (!titleMatch || !linkMatch) continue;
      articles.push({
        title: decodeXml(titleMatch[1]),
        url: decodeXml(linkMatch[1]),
        source: srcMatch ? decodeXml(srcMatch[1]) : "Yahoo Finance",
        seendate: pubMatch ? decodeXml(pubMatch[1]) : "",
      });
    }
    return NextResponse.json({ query: yahooSyms, articles });
  } catch {
    return NextResponse.json({ query: yahooSyms, articles: [] });
  }
}
