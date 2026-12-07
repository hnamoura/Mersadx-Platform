"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const FEATURES = [
  {
    icon: "📈",
    titleAr: "الرسم البياني المتقدم وإعدادات المظهر",
    titleEn: "Advanced Charting & Appearance",
    descAr:
      "KLineChart v10 مع شموع مخصصة الألوان، شبكات، علامة مائية، شاشات مقسمة 4x، ونافذة بيانات مع تصدير CSV.",
    descEn:
      "KLineChart v10 with custom candle colors, grid styles, watermark, 4x split layouts, and Data Window + CSV export.",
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
    titleAr: "40 مؤشراً وقوالب + محرر مرصاد",
    titleEn: "40 Indicators, Templates & MersadScript",
    descAr:
      "6 تصنيفات بـ 40 مؤشراً (تشمل Delta الفعلي وSAR وأنماط الشموع) وقوالب جاهزة ومحرر MersadScript + Pro JS WASM.",
    descEn:
      "40 indicators across 6 categories (real volume delta, SAR, candlestick tags), saved templates, and MersadScript + QuickJS WASM.",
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
    descAr: "تمويل وعقود Binance Futures، محفظة ربح وخسارة، جلسات الأسواق العالمية، وتنبيهات بالمسافة % والاختراق.",
    descEn: "Live Binance Futures funding & OI, live portfolio PnL tracker, global session lights, and %-offset/crossing alerts.",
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
