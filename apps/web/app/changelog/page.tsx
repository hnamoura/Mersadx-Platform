"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const RELEASES = [
  {
    version: "v0.2.0",
    date: "2026-12-02",
    titleAr: "المرحلة 2 — المؤشرات وأدوات الرسم والمراقبة",
    titleEn: "Phase 2 — Indicators, Drawing Tools & Watchlist",
    highlightsAr: [
      "نافذة المؤشرات بثلاث لوحات مع 40 مؤشراً مدمجاً في 6 تصنيفات",
      "سكة رسم كاملة مع 12 أداة وتراجع وإعادة",
      "مراقبة مباشرة مع بث MiniTicker من باينانس فيجن",
      "شريط المقارنة، رقعة المؤشرات، شريط تنقل الرسم البياني",
      "حفظ تلقائي للمساحات والرسومات والتنبيهات في Supabase",
    ],
    highlightsEn: [
      "3-pane Indicators Modal featuring 40 built-in indicators across 6 categories",
      "Complete drawing rail with 12 tools, magnet mode, and Undo/Redo history",
      "Live Watchlist backed by Binance Vision miniTicker WebSocket stream",
      "Overlay Compare bar, Indicator Fold chip, and quick chart navigation controls",
      "Cloud persistence for workspaces, drawings, and price alerts in Supabase",
    ],
  },
  {
    version: "v0.1.0",
    date: "2026-12-02",
    titleAr: "المرحلة 1 — القشرة الأساسية والرسم البياني المباشر",
    titleEn: "Phase 1 — Core Shell & Live Charting",
    highlightsAr: [
      "مونوريبو Next.js 15 + Tailwind v4 + Zustand + TanStack Query",
      "مهايئ KLineChart v10 مع بيانات باينانس فيجن وبث الشموع المباشر",
      "دعم فوري للغة العربية والإنجليزية مع اتجاه RTL/LTR",
      "تصميم أصلي لمنصة مرصاد إكس",
      "تطبيق ويب تقدمي (PWA) مع manifest وService Worker",
    ],
    highlightsEn: [
      "Next.js 15 + Tailwind v4 + Zustand + TanStack Query monorepo foundation",
      "KLineChart v10 adapter wired to Binance Vision REST klines and live candle WS",
      "Instant Arabic and English localization with RTL/LTR layout switching",
      "Native MersadX brand design and responsive workbench shell",
      "Progressive Web App (PWA) manifest and offline service worker setup",
    ],
  },
];

export default function ChangelogPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/changelog" />

      <main className="max-w-4xl mx-auto px-6 py-12">
        <div className="flex items-center gap-3 mb-10">
          <h1 className="text-3xl font-bold tracking-tight">
            {tx("سجل التحديثات", "Changelog")}
          </h1>
          <span className="px-2 py-0.5 rounded text-[10px] text-muted border border-border">
            {tx("الإصدارات", "Releases")}
          </span>
        </div>

        <div className="space-y-8">
          {RELEASES.map((r) => (
            <div key={r.version} className="border border-border rounded-xl p-6 bg-surface-2/50">
              <div className="flex items-start gap-4 mb-3">
                <span className="text-[11px] font-bold text-accent bg-accent/10 px-2 py-0.5 rounded">
                  {r.version}
                </span>
                <span className="text-xs text-muted">{r.date}</span>
              </div>
              <h2 className="text-xl font-bold text-text mb-3">
                {locale === "ar" ? r.titleAr : r.titleEn}
              </h2>
              <ul className="space-y-1.5 text-sm text-muted">
                {(locale === "ar" ? r.highlightsAr : r.highlightsEn).map((h, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
