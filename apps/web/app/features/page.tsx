"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const FEATURES = [
  {
    icon: "📈",
    titleAr: "الرسم البياني المتقدم وإعدادات المظهر",
    titleEn: "Advanced Charting & Appearance",
    descAr:
      "KLineChart v10 بـ 8 أنواع شارت (تشمل خط الأساس والمتدرج)، تخطيطات محفوظة، ملء شاشة، مقارنة عبر الأصول، ونافذة بيانات CSV.",
    descEn:
      "KLineChart v10 with 8 chart types (incl. Baseline & Step-Line), Saved Workspace Layouts, Clean Fullscreen, cross-asset compare, and CSV Data Window.",
  },
  {
    icon: "🧮",
    titleAr: "منصة الفرص (Screener) والقطاعات",
    titleEn: "Multi-Sector Screener",
    descAr: "فلترة الأزواج حسب الحجم، الصاعدين، القريب من القمة/القاع، والقطاعات (L1/DeFi/AI/Meme) مع شريط مدى اليوم.",
    descEn: "Filter pairs by volume, gainers, near high/low, and crypto sectors with live 24h day-range bars.",
  },
  {
    icon: "🗺️",
    titleAr: "خريطة الحرارة بالقطاعات",
    titleEn: "Sector Heatmap",
    descAr: "Treemap مباشر بالقطاعات حيث مساحة البلاطة = حجم 24س واللون = التغير من -8% إلى +8% مع مؤقت تحديث.",
    descEn: "Live sector-filtered treemap where tile area equals 24h volume and color scales from -8% to +8%.",
  },
  {
    icon: "🛠️",
    titleAr: "41 مؤشراً وقوالب + محرر مرصاد",
    titleEn: "41 Indicators, Templates & MersadScript",
    descAr:
      "6 تصنيفات بـ 41 مؤشراً (مع نطاق 70/30 على RSI ونقاط ارتكاز قمم/قيعان)، مسودات تلقائية بـ Ctrl+/، وإعادة مع التداول الورقي.",
    descEn:
      "41 indicators across 6 categories (RSI 70/30 bands, Pivot HL, real delta), auto-saved script drafts with Ctrl+/, and Replay Paper Trading.",
  },
  {
    icon: "✍️",
    titleAr: "أدوات الرسم وإدارة الخصائص",
    titleEn: "Precision Drawing Tools",
    descAr:
      "13 أداة رسم مع شريط خصائص فوري، وضع الرسم المستمر، أنماط الخطوط، القفل والنسخ، وشجرة العناصر وتراجع/إعادة.",
    descEn:
      "13 drawing tools with instant floating properties bar, stay-in-drawing mode, dashed styles, lock/clone, and Objects tree.",
  },
  {
    icon: "🔄",
    titleAr: "العقود الدائمة، المحفظة، والتنبيهات",
    titleEn: "Perp Data, Portfolio & Smart Alerts",
    descAr: "قوائم مراقبة متعددة وتصدير TXT/CSV، هيمنة BTC.D، أخبار الأسواق، عقود باينانس، محفظة وجلسات تداول.",
    descEn: "Multi-watchlists with TXT/CSV import-export, BTC.D global dominance, market news headlines, futures OI/funding & portfolio PnL.",
  },
];

export default function FeaturesPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/features" />

      <main className="max-w-6xl mx-auto px-6 py-12">
        <h1 className="text-4xl font-bold tracking-tight mb-12">
          {tx("الميزات", "Features")}
        </h1>
        <div className="grid md:grid-cols-3 gap-6">
          {FEATURES.map((f, i) => (
            <div
              key={i}
              className="p-6 rounded-xl border border-border bg-surface-2/60 backdrop-blur-sm hover:bg-surface-2 transition-colors"
            >
              <div className="text-3xl mb-4">{f.icon}</div>
              <h3 className="text-xl font-bold text-text mb-3">
                {locale === "ar" ? f.titleAr : f.titleEn}
              </h3>
              <p className="text-muted leading-relaxed text-sm">
                {locale === "ar" ? f.descAr : f.descEn}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
