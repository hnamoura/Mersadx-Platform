"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const FEATURES = [
  {
    icon: "📈",
    titleAr: "الرسم البياني المتقدم",
    titleEn: "Advanced Charting",
    descAr:
      "KLineChart v10 مع شموع، خطوط، مؤشرات أصلية، وأدوات رسم كاملة (فيبوناتشي، موجات إليوت، قنوات).",
    descEn:
      "KLineChart v10 candles, native indicators, and full drawing tools (Fibonacci, Elliott Wave, channels).",
  },
  {
    icon: "🧮",
    titleAr: "منصة الفرص (Screener)",
    titleEn: "Screener",
    descAr: "فلترة الأزواج حسب الحجم، الارتفاع، الانخفاض، والسيولة مع حفظ الفلاتر في الرابط.",
    descEn: "Filter pairs by volume, gainers, losers, and liquidity with URL query-param persistence.",
  },
  {
    icon: "🗺️",
    titleAr: "خريطة الحرارة (Heatmap)",
    titleEn: "Heatmap",
    descAr: "Treemap مباشر حيث مساحة البلاطة = حجم التداول 24س واللون = التغير من -8% إلى +8%.",
    descEn: "Live treemap where tile area reflects 24h quote volume and color maps change from -8% to +8%.",
  },
  {
    icon: "🛠️",
    titleAr: "مؤشرات قابلة للتخصيص",
    titleEn: "Custom Indicators",
    descAr:
      "نظام مؤشرات بـ 6 تصنيفات و40 مؤشراً مدمجاً مع محرر معاملات ولوحات سعرية منفصلة ومحرك MersadScript + WASM.",
    descEn:
      "6 categories and 40 built-in indicators with a live parameter editor, separate panels, and MersadScript + WASM.",
  },
  {
    icon: "✍️",
    titleAr: "أدوات الرسم",
    titleEn: "Drawing Tools",
    descAr:
      "خط اتجاه، شعاع، قناة، فيبوناتشي، إليوت، فرشاة، نص، نطاق سعري، لونغ/شورت، مغناطيس، مع تراجع وإعادة.",
    descEn:
      "Trendline, ray, channel, Fibonacci, Elliott Wave, brush, text, price range, long/short, magnet, with undo/redo.",
  },
  {
    icon: "🔄",
    titleAr: "بث مباشر لحظي",
    titleEn: "Live Streaming",
    descAr: "بث مباشر من باينانس فيجن عبر WebSocket مع تحليل بالذكاء الاصطناعي وتنبيهات فورية.",
    descEn: "Live WebSocket ticks from Binance Vision paired with AI chart analysis and real-time alerts.",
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
