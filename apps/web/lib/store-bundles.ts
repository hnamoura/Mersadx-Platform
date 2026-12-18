import type { StoreListing } from "./store-catalog";

export const EDIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour post-publish edit window
export const SCRIPT_THUMBNAILS_STORAGE_KEY = "mersadx:scriptThumbnails";

export type StoreBundle = {
  id: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  scriptSlugs: string[];
  /** Reference standalone sum in USD for discount comparison display. */
  originalPriceUsd: number;
  /** Current bundle price in USD ($0 during free community launch). */
  bundlePriceUsd: number;
  /** Displayed bundle discount badge percentage (e.g., 30 for -30%). */
  discountPercent: number;
  badgeAr: string;
  badgeEn: string;
  accentClass: string;
};

export const CURATED_STORE_BUNDLES: StoreBundle[] = [
  {
    id: "smc-session-pack",
    titleAr: "حزمة السيولة وجلسات التداول (SMC + Sessions)",
    titleEn: "SMC Liquidity & Session Breakout Pack",
    descAr: "اجمع كاشف سحب السيولة والأوردر بلوك مع كسر الجلسة الآسيوية ولندن/نيويورك على شارت واحد.",
    descEn: "Pair BSL/SSL liquidity sweeps and FVGs with Asian-to-London/NY session breakout levels in one click.",
    scriptSlugs: ["smc-liquidity-sweep", "gold-session-breakout"],
    originalPriceUsd: 49,
    bundlePriceUsd: 0,
    discountPercent: 30,
    badgeAr: "الأكثر طلباً",
    badgeEn: "Popular Pair",
    accentClass: "from-violet-500/15 via-accent/10 to-sky-500/10",
  },
  {
    id: "quant-macro-suite",
    titleAr: "حزمة الكوانت والسيولة الكلية (VWAP + BTC.D)",
    titleEn: "Quant VWAP & Macro Rotation Suite",
    descAr: "استراتيجية ارتداد VWAP مع مقياس دوران السيولة وهيمنة البيتكوين لقراءة الاتجاه العام.",
    descEn: "Combine the automated VWAP mean-reversion expert with BTC.D dominance rotation analytics.",
    scriptSlugs: ["adaptive-vwap-expert", "btc-dominance-macro"],
    originalPriceUsd: 39,
    bundlePriceUsd: 0,
    discountPercent: 25,
    badgeAr: "تداول كمي",
    badgeEn: "Quant Stack",
    accentClass: "from-emerald-500/15 via-accent/10 to-amber-500/10",
  },
  {
    id: "full-analyst-collection",
    titleAr: "المجموعة الكاملة لمحللي MersadX",
    titleEn: "Complete MersadX Analyst Collection",
    descAr: "جميع مؤشرات واستراتيجيات MersadScript المختارة (4 أدوات) بضغطة معاينة واحدة.",
    descEn: "Preview all 4 curated MersadScript indicators and experts together on your live chart.",
    scriptSlugs: [
      "smc-liquidity-sweep",
      "adaptive-vwap-expert",
      "gold-session-breakout",
      "btc-dominance-macro",
    ],
    originalPriceUsd: 79,
    bundlePriceUsd: 0,
    discountPercent: 40,
    badgeAr: "أفضل توفير",
    badgeEn: "Best Value",
    accentClass: "from-accent/20 via-primary/10 to-emerald-500/10",
  },
];

export function resolveBundleItems(bundle: StoreBundle, catalog: StoreListing[]): StoreListing[] {
  const bySlug = new Map(catalog.map((item) => [item.slug, item]));
  const out: StoreListing[] = [];
  for (const slug of bundle.scriptSlugs) {
    const found = bySlug.get(slug);
    if (found) out.push(found);
  }
  return out;
}

export function computeBundleSavings(
  originalTotal: number,
  bundlePrice: number
): { savedAmount: number; discountPercent: number } {
  const orig = Number.isFinite(originalTotal) && originalTotal > 0 ? originalTotal : 0;
  const price = Number.isFinite(bundlePrice) && bundlePrice > 0 ? bundlePrice : 0;
  if (orig === 0) return { savedAmount: 0, discountPercent: 0 };
  const savedAmount = Math.max(0, Number((orig - price).toFixed(2)));
  const rawPct = Math.round((savedAmount / orig) * 100);
  return {
    savedAmount,
    discountPercent: Math.max(0, Math.min(100, rawPct)),
  };
}

export type EditWindowStatus = {
  isOpen: boolean;
  remainingMs: number;
  remainingLabel: string;
  progressPct: number;
};

/**
 * Evaluates whether a published script is still within its 1-hour post-publish edit window.
 */
export function getEditWindowStatus(
  publishedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
  windowMs: number = EDIT_WINDOW_MS
): EditWindowStatus {
  if (!publishedAtIso) {
    return { isOpen: false, remainingMs: 0, remainingLabel: "00:00", progressPct: 0 };
  }
  const parsedMs = Date.parse(publishedAtIso);
  if (!Number.isFinite(parsedMs)) {
    return { isOpen: false, remainingMs: 0, remainingLabel: "00:00", progressPct: 0 };
  }
  const elapsed = Math.max(0, nowMs - parsedMs);
  const remainingMs = Math.max(0, windowMs - elapsed);
  const isOpen = remainingMs > 0;
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const remainingLabel = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  const progressPct = windowMs > 0 ? Math.max(0, Math.min(100, Math.round((remainingMs / windowMs) * 100))) : 0;
  return { isOpen, remainingMs, remainingLabel, progressPct };
}

/**
 * Captures the largest rendered chart <canvas> into a scaled WebP/PNG data URL.
 * Returns null safely during SSR or when no chart canvas is mounted.
 */
export function captureChartCanvasThumbnail(
  root?: ParentNode | null,
  maxWidth: number = 480
): string | null {
  if (typeof document === "undefined") return null;
  const scope = root ?? document;
  const canvases = Array.from(scope.querySelectorAll("canvas"));
  if (canvases.length === 0) return null;

  let best: HTMLCanvasElement | null = null;
  let bestArea = 0;
  for (const canvas of canvases) {
    const w = canvas.width || canvas.clientWidth || 0;
    const h = canvas.height || canvas.clientHeight || 0;
    if (w < 120 || h < 80) continue;
    const area = w * h;
    if (area > bestArea) {
      best = canvas;
      bestArea = area;
    }
  }
  if (!best) return null;

  try {
    const srcW = best.width || best.clientWidth;
    const srcH = best.height || best.clientHeight;
    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));
    const off = document.createElement("canvas");
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(best, 0, 0, outW, outH);
    const webp = off.toDataURL("image/webp", 0.78);
    if (webp && webp.startsWith("data:image/")) return webp;
    return off.toDataURL("image/png");
  } catch {
    return null;
  }
}

export function loadScriptThumbnails(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(SCRIPT_THUMBNAILS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v.startsWith("data:image/")) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveScriptThumbnail(scriptId: string, dataUrl: string): Record<string, string> {
  const next = { ...loadScriptThumbnails(), [scriptId]: dataUrl };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SCRIPT_THUMBNAILS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors cleanly
    }
  }
  return next;
}

export function removeScriptThumbnail(scriptId: string): Record<string, string> {
  const next = { ...loadScriptThumbnails() };
  delete next[scriptId];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SCRIPT_THUMBNAILS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors cleanly
    }
  }
  return next;
}

/**
 * Builds a shareable signup invite link compatible with AuthModal (?invite=CODE).
 */
export function buildReferralInviteUrl(code: string, origin?: string): string {
  const cleaned = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (!cleaned) return "";
  const base =
    (origin ?? (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/+$/, "");
  const query = `?invite=${encodeURIComponent(cleaned)}`;
  return base ? `${base}/${query}` : `/${query}`;
}

export type InviteCodeSummaryInput = {
  code: string;
  max_uses?: number | null;
  used_count?: number | null;
};

export function summarizeReferralStats(rows: InviteCodeSummaryInput[]): {
  totalCodes: number;
  totalUses: number;
  totalCapacity: number;
  activeCodes: number;
} {
  let totalUses = 0;
  let totalCapacity = 0;
  let activeCodes = 0;
  for (const r of rows) {
    const used = Math.max(0, Number(r.used_count ?? 0) || 0);
    const max = Math.max(0, Number(r.max_uses ?? 0) || 0);
    totalUses += used;
    totalCapacity += max;
    if (max === 0 || used < max) activeCodes += 1;
  }
  return {
    totalCodes: rows.length,
    totalUses,
    totalCapacity,
    activeCodes,
  };
}
