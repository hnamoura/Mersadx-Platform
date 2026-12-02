import Link from "next/link";

const releases = [
  {
    version: "v0.2.0",
    date: "2026-12-02",
    title: "المرحلة 2 — المؤشرات وأدوات الرسم والمراقبة",
    titleEn: "Phase 2 — Indicators, Drawing Tools, Watchlist",
    highlights: [
      "نافذة المؤشرات بثلاث لوحات مع 40 مؤشراً مدمجاً في 6 تصنيفات / 3-pane Indicators Modal with 40 built-in indicators in 6 categories",
      "سكة رسم كاملة مع 12 أداة وتراجع وإعادة / Full drawing rail with 12 tools and undo/redo",
      "مراقبة مباشرة مع بثMiniTicker من بينايس فيجن / Live watchlist with Binance miniTicker stream",
      "شريط المقارنة، رقعة المؤشرات، شريط تنقل الرسم البياني / Compare bar, fold chip, chart nav toolbar",
      "حفظ محلي للمؤشرات والرسم والمراقبة / localStorage persistence",
    ],
  },
  {
    version: "v0.1.0",
    date: "2026-12-02",
    title: "Phase 1 — القشرة الأساسية والرسم البياني المباشر",
    titleEn: "Phase 1 — Core Shell and Live Charting",
    highlights: [
      "مونوريبو Next.js 15 + Tailwind v4 +zustand + TanStack Query / Next.js 15 + Tailwind v4 + zustand + TanStack Query monorepo",
      "مهايئ KLineChart v10 مع بيانات بينايس فيجن وبث الشموع المباشر / KLineChart v10 adapter with Binance Vision data and live candle stream",
      "دعم فوري للغة العربية/الإنجليزية مع اتجاه rtl/ltr / Instant Arabic/English with RTL/LTR support",
      "تصميم أصلي لمنصة مرصاد إكس بدون نسخ ألوان أو نص من مراجع خارجية / Original MersadX branding, no copied colors or copy",
      "تطبيق ويب تقدمي (PWA) مع manifest وخادم خدمة / PWA with manifest and service worker",
    ],
  },
];

export default function ChangelogPage() {
  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <nav className="h-16 border-b border-border bg-surface/95 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 flex items-center justify-between h-full">
          <Link
            href="/"
            className="flex items-center gap-2 font-bold tracking-tight text-accent"
          >
            <span className="text-2xl">M</span>
            <span className="text-sm">ersadX</span>
          </Link>
          <div className="hidden md:flex items-center gap-6 text-sm text-muted">
            <Link href="/intro" className="hover:text-text transition-colors">المقدمة / Intro</Link>
            <Link href="/features" className="hover:text-text transition-colors">الميزات / Features</Link>
            <Link href="/plans" className="hover:text-text transition-colors">الباقات / Plans</Link>
            <Link href="/changelog" className="text-accent">سجل التحديثات / Changelog</Link>
            <Link href="/chart" className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors">الرسوم البيانية / Chart</Link>
          </div>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-6 py-12">
        <div className="flex items-center gap-3 mb-10">
          <h1 className="text-3xl font-bold tracking-tight">سجل التحديثات / Changelog</h1>
          <span className="px-2 py-0.5 rounded text-[10px] text-muted border border-border">إصدارات / Releases</span>
        </div>

        <div className="space-y-8">
          {releases.map((r) => (
            <div key={r.version} className="border border-border rounded-xl p-6 bg-surface/50">
              <div className="flex items-start gap-4 mb-3">
                <span className="text-[11px] font-bold text-accent/80 bg-accent/5 px-2 py-0.5 rounded">
                  {r.version}
                </span>
                <span className="text-xs text-muted">{r.date}</span>
              </div>
              <h2 className="text-xl font-bold text-text mb-2">{r.title}</h2>
              <p className="text-sm text-muted mb-3">{r.titleEn}</p>
              <ul className="space-y-1 text-sm text-muted">
                {r.highlights.map((h, i) => (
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
