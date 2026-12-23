import { NextRequest, NextResponse } from "next/server";

export const revalidate = 300;

const FEED_TIMEOUT_MS = 4500;
const MAX_FEED_BYTES = 1_500_000;
const JACCARD_THRESHOLD = 0.72;

interface FeedSpec {
  name: string;
  url: string;
  lang: "en" | "ar";
  priority: number;
  cryptoNative?: boolean;
  isYahoo?: boolean;
}

const ARABIC_RE = /[\u0600-\u06FF]/;

const CRYPTO_KEYWORDS = [
  "crypto", "cryptocurrency", "bitcoin", "btc", "ethereum", "eth", "ether",
  "altcoin", "defi", "stablecoin", "blockchain", "web3", "nft", "token",
  "coinbase", "binance", "bybit", "okx", "kraken", "tether", "usdt", "usdc",
  "halving", "staking", "solana", "xrp", "ripple", "cardano", "dogecoin",
  "avalanche", "chainlink", "uniswap", "aave", "arbitrum", "optimism",
  "بيتكوين", "إيثريوم", "ايثريوم", "سولانا", "كريبتو", "عملات رقمية", "بلوكشين",
];

const EQUITY_LEAK_KEYWORDS = [
  "earnings", "quarterly results", "q1 ", "q2 ", "q3 ", "q4 ", "eps ",
  "dividend", "price target", "guidance", "stock split", "sector update",
  "wall street", "s&p 500", "dow jones", "nasdaq 100", "nvidia", "apple ",
  "microsoft", "amazon", "tesla", "netflix", "jpmorgan", "goldman sachs",
];

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "as", "is", "are", "was", "were", "be", "from", "that", "this",
  "it", "its", "will", "after", "before", "over", "into", "about", "amid",
]);

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "ref", "source", "ncid", "guccounter", "fbclid", "gclid",
]);

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .trim();
}

function sanitizeHeadline(raw: string): string {
  let clean = decodeXml(raw).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) {
    const next = clean
      .replace(/^(?:\s*(?:show\s+story|watch|live(?:\s+updates?)?|breaking(?:\s+news)?|exclusive|podcast|video|rpt|update\s*\d+|read\s+more)\s*[:\-–—|]*\s+)+/i, "")
      .replace(/(?:\s*(?:[\-|–—•]+)\s*(?:yahoo\s+finance|reuters|bloomberg|cnbc|wsj|marketwatch|investing\.com|coindesk|cointelegraph|fxstreet|the\s+block|decrypt)\s*$|\s*(?:\.{3}|…)?\s*(?:show\s+story|read\s+more)\s*$)/i, "")
      .replace(/^[\s\-–—|:•]+|[\s\-–—|:•]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

function stripSummary(raw: string, maxLen = 240): string {
  const txt = decodeXml(raw).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (txt.length <= maxLen) return txt;
  const cut = txt.slice(0, maxLen).replace(/\s+\S*$/, "");
  return `${(cut || txt.slice(0, maxLen)).replace(/[.,;:]+$/, "")}…`;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    u.hostname = u.hostname.replace(/^www\./i, "").toLowerCase();
    for (const k of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(k.toLowerCase())) u.searchParams.delete(k);
    }
    u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function headlineTokens(text: string): Set<string> {
  const matches = sanitizeHeadline(text).toLowerCase().match(/[a-z0-9\u0600-\u06FF]+/g) ?? [];
  const filtered = matches.filter((t) => t.length > 1 && !STOPWORDS.has(t));
  return new Set(filtered.length ? filtered : matches);
}

function tokenJaccard(a: string, b: string): number {
  const ta = headlineTokens(a);
  const tb = headlineTokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  return inter / (ta.size + tb.size - inter);
}

function normalizeAssetClass(rawClass: string | null, query: string | null): string {
  if (rawClass) {
    const low = rawClass.trim().toLowerCase();
    const map: Record<string, string> = {
      crypto: "crypto",
      forex: "forex",
      fx: "forex",
      metals: "metals",
      commodities: "metals",
      us: "us",
      stocks: "us",
      sa: "sa",
      tadawul: "sa",
      eg: "eg",
      egx: "eg",
      index: "index",
      indices: "index",
    };
    if (map[low]) return map[low];
  }
  const clean = (query || "").split("#")[0].trim().toUpperCase();
  if (!clean) return "crypto";
  if (clean.endsWith(".SR")) return "sa";
  if (clean.endsWith(".CA")) return "eg";
  if (clean.endsWith("=X")) return "forex";
  if (clean.endsWith("=F") || ["XAUUSD", "XAGUSD", "USOIL", "UKOIL"].includes(clean)) return "metals";
  if (clean.startsWith("^") || ["TOTAL", "TOTAL2", "TOTAL3", "BTC.D", "USDT.D", "OTHERS"].includes(clean)) return "index";
  if (clean.includes(":")) {
    const prefix = clean.split(":")[0];
    if (["BINANCE", "BYBIT", "OKX", "MEXC", "GATE", "CG", "GT"].includes(prefix)) return "crypto";
  }
  if (/(USDT|USDC|FDUSD|BUSD)$/.test(clean) || /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX|LINK|TRX)$/.test(clean)) {
    return "crypto";
  }
  return "us";
}

function toYahooTicker(raw: string | null, assetClass: string): string {
  const clean = (raw || "").split("#")[0].trim().toUpperCase().replace(/^[A-Z]+:/, "").split(/\s+/)[0];
  if (clean && !["OR", "AND", "TOTAL", "BTC.D", "USDT.D", "OTHERS"].includes(clean)) {
    return clean;
  }
  const defaults: Record<string, string> = {
    sa: "^TASI.SR",
    eg: "^CASE30",
    index: "^GSPC,^IXIC,^DJI",
    us: "^GSPC,^IXIC",
  };
  return defaults[assetClass] || "^GSPC";
}

function getFeeds(assetClass: string, query: string | null, lang: "en" | "ar"): FeedSpec[] {
  const feeds: FeedSpec[] = [];
  if (assetClass === "crypto") {
    if (lang === "ar") {
      feeds.push({ name: "كوينتيليغراف", url: "https://ar.cointelegraph.com/rss", lang: "ar", priority: 110, cryptoNative: true });
      feeds.push({ name: "Investing.com العربية", url: "https://sa.investing.com/rss/news_301.rss", lang: "ar", priority: 105, cryptoNative: true });
    }
    feeds.push(
      { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", lang: "en", priority: 100, cryptoNative: true },
      { name: "Cointelegraph", url: "https://cointelegraph.com/rss", lang: "en", priority: 95, cryptoNative: true },
      { name: "Decrypt", url: "https://decrypt.co/feed", lang: "en", priority: 90, cryptoNative: true },
      { name: "The Block", url: "https://www.theblock.co/rss.xml", lang: "en", priority: 92, cryptoNative: true }
    );
    return feeds;
  }
  if (assetClass === "forex") {
    if (lang === "ar") {
      feeds.push({ name: "Investing.com العربية", url: "https://sa.investing.com/rss/news_1.rss", lang: "ar", priority: 108 });
    }
    feeds.push(
      { name: "FXStreet", url: "https://www.fxstreet.com/rss/news", lang: "en", priority: 95 },
      { name: "Investing.com", url: "https://www.investing.com/rss/news_1.rss", lang: "en", priority: 90 },
      { name: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", lang: "en", priority: 85 }
    );
    return feeds;
  }
  if (assetClass === "metals") {
    if (lang === "ar") {
      feeds.push({ name: "Investing.com العربية", url: "https://sa.investing.com/rss/news_11.rss", lang: "ar", priority: 108 });
    }
    feeds.push(
      { name: "Investing.com Commodities", url: "https://www.investing.com/rss/news_11.rss", lang: "en", priority: 96 },
      { name: "FXStreet", url: "https://www.fxstreet.com/rss/news", lang: "en", priority: 92 }
    );
    return feeds;
  }
  if (lang === "ar" && (assetClass === "sa" || assetClass === "eg")) {
    feeds.push({ name: "Investing.com العربية", url: "https://sa.investing.com/rss/stock_Market_News.rss", lang: "ar", priority: 108 });
  }
  const yahooSyms = toYahooTicker(query, assetClass);
  feeds.push({
    name: "Yahoo Finance",
    url: `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(yahooSyms)}&region=US&lang=en-US`,
    lang: "en",
    priority: 80,
    isYahoo: true,
  });
  return feeds;
}

interface ParsedArticle {
  title: string;
  titleAr?: string;
  url: string;
  source: string;
  seendate: string;
  summary: string;
  nativeAr?: boolean;
  _priority: number;
  _ts: number;
  _cryptoNative?: boolean;
}

function isCryptoRelevant(title: string, summary: string, fromCryptoFeed: boolean): boolean {
  const combined = `${title} ${summary}`.toLowerCase();
  const hasCrypto = CRYPTO_KEYWORDS.some((kw) => combined.includes(kw));
  const hasLeak = EQUITY_LEAK_KEYWORDS.some((kw) => combined.includes(kw));
  if (hasLeak && !hasCrypto) return false;
  if (hasCrypto) return true;
  return fromCryptoFeed && !hasLeak;
}

async function fetchFeed(spec: FeedSpec): Promise<ParsedArticle[]> {
  try {
    const res = await fetch(spec.url, {
      headers: { "User-Agent": "Mozilla/5.0 MersadX/0.2" },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const contentLen = Number(res.headers.get("content-length") || "0");
    if (contentLen > MAX_FEED_BYTES) return [];
    const xml = await res.text();
    if (xml.length > MAX_FEED_BYTES || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml.slice(0, 4096))) return [];

    const items: ParsedArticle[] = [];
    const blockRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRegex.exec(xml)) !== null && items.length < 14) {
      const block = m[1];
      const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const linkHrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
      const linkTextMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
      const pubMatch = block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i);
      const descMatch = block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i);
      const srcMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

      const rawLink = linkHrefMatch ? linkHrefMatch[1] : linkTextMatch ? decodeXml(linkTextMatch[1]) : "";
      if (!titleMatch || !isSafeHttpUrl(rawLink)) continue;
      const title = sanitizeHeadline(titleMatch[1]);
      if (!title) continue;
      const summary = descMatch ? stripSummary(descMatch[1]) : "";
      const source = srcMatch && !spec.isYahoo ? sanitizeHeadline(srcMatch[1]) || spec.name : spec.name;
      const seendate = pubMatch ? decodeXml(pubMatch[1]) : "";
      const ts = Date.parse(seendate);
      const nativeAr = spec.lang === "ar" || ARABIC_RE.test(title);
      items.push({
        title,
        ...(nativeAr ? { titleAr: title, nativeAr: true } : {}),
        url: rawLink.trim(),
        source,
        seendate,
        summary,
        _priority: spec.priority,
        _ts: Number.isFinite(ts) ? ts : 0,
        _cryptoNative: spec.cryptoNative,
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("q") || req.nextUrl.searchParams.get("s");
  const langParam = (req.nextUrl.searchParams.get("lang") || "en").toLowerCase();
  const lang: "en" | "ar" = langParam === "ar" ? "ar" : "en";
  const assetClass = normalizeAssetClass(req.nextUrl.searchParams.get("asset_class"), sym);
  const feeds = getFeeds(assetClass, sym, lang);

  const settled = await Promise.allSettled(feeds.map((f) => fetchFeed(f)));
  let articles: ParsedArticle[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") articles.push(...r.value);
  }
  if (assetClass === "crypto") {
    articles = articles.filter((a) => isCryptoRelevant(a.title, a.summary, Boolean(a._cryptoNative)));
  }

  articles.sort((a, b) => {
    const arDiff = lang === "ar" ? Number(Boolean(b.nativeAr)) - Number(Boolean(a.nativeAr)) : 0;
    if (arDiff !== 0) return arDiff;
    if (b._ts !== a._ts) return b._ts - a._ts;
    return b._priority - a._priority;
  });

  const seenUrls = new Set<string>();
  const deduped: Array<{
    title: string;
    titleAr?: string;
    url: string;
    source: string;
    seendate: string;
    summary: string;
    nativeAr?: boolean;
  }> = [];

  for (const art of articles) {
    if (deduped.length >= 16) break;
    const canon = canonicalizeUrl(art.url);
    if (seenUrls.has(canon)) continue;
    if (deduped.some((existing) => tokenJaccard(existing.title, art.title) >= JACCARD_THRESHOLD)) continue;
    seenUrls.add(canon);
    deduped.push({
      title: art.title,
      ...(art.titleAr ? { titleAr: art.titleAr } : {}),
      url: art.url,
      source: art.source,
      seendate: art.seendate,
      summary: art.summary,
      ...(art.nativeAr ? { nativeAr: true } : {}),
    });
  }

  const translated = lang === "ar" && deduped.some((a) => Boolean(a.nativeAr || a.titleAr));
  return NextResponse.json({
    query: sym || assetClass,
    assetClass,
    articles: deduped,
    translated,
  });
}
