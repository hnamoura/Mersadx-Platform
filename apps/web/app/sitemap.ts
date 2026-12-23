import type { MetadataRoute } from "next";
import { CRYPTO_ASSETS, FOREX_ASSETS, METALS_ASSETS, US_ASSETS } from "@mersadx/shared";

const STATIC_ROUTES = [
  "",
  "/chart",
  "/markets",
  "/screener",
  "/heatmap",
  "/tools",
  "/journal",
  "/portfolio",
  "/ideas",
  "/ai",
  "/chart/script",
  "/store",
  "/library",
  "/challenges",
  "/live",
  "/docs",
  "/features",
  "/plans",
  "/intro",
  "/changelog",
  "/app",
  "/support",
  "/privacy",
  "/terms",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://mersadx.app").replace(/\/$/, "");
  const now = new Date();
  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${base}${route}`,
    lastModified: now,
    changeFrequency: route === "" || route === "/markets" || route === "/chart" ? "hourly" : "daily",
    priority: route === "" || route === "/chart" ? 1 : 0.7,
  }));

  const marketSymbols = [
    ...CRYPTO_ASSETS.slice(0, 10),
    ...US_ASSETS.slice(0, 8),
    ...FOREX_ASSETS.slice(0, 6),
    ...METALS_ASSETS.slice(0, 4),
  ];

  const marketEntries: MetadataRoute.Sitemap = marketSymbols.map((a) => ({
    url: `${base}/market/${encodeURIComponent(a.symbol)}`,
    lastModified: now,
    changeFrequency: "hourly",
    priority: 0.6,
  }));

  return [...staticEntries, ...marketEntries];
}
