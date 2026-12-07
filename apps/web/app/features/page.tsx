"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const FEATURES = [
  {
    icon: "📈",
    titleAr: "10 أنواع شارت ومقاييس متقدمة",
    titleEn: "10 Chart Types & Precision Scales",
    descAr:
      "KLineChart v10 بـ 10 أنواع شارت (بما فيها المجوف الصاعد/الهابط، خط الأساس، والمتدرج)، عكس المقياس Alt+I، محور يسار/يمين، وBid/Ask حي.",
    descEn:
      "KLineChart v10 with 10 chart types (incl. Hollow Up/Down, Baseline & Step-Line), Alt+I inverted scale, Left/Right Y-axis, and live Bid/Ask.",
  },
  {
    icon: "🧮",
    titleAr: "90+ أصل عالمي ومرشّح الفرص",
    titleEn: "Multi-Market Screener & Sectors",
    descAr: "تغطية العملات الرقمية + 90 أصلاً (فوركس، أسهم أمريكية، معادن، مؤشرات، البورصة المصرية) مع شارات ملونة وقطاعات L1/DeFi/Exchange/Infra/AI/Meme.",
    descEn: "Live Crypto + 90 curated global assets across Forex, US Stocks, Metals, Indices, and EGX with sector badges and day-range gauges.",
  },
  {
    icon: "🗺️",
    titleAr: "خريطة حرارة متوازنة Squarified Treemap",
    titleEn: "Squarified Sector Heatmap",
    descAr: "بلاطات متوازنة بدعم كامل لـ RTL مع الأسعار اللحظية، الأسماء الكاملة، وتدرج لوني واضح من -8% إلى +8%.",
    descEn: "RTL-safe squarified treemap displaying centered symbols, live prices, coin names, and a -8% to +8% color gradient legend.",
  },
  {
    icon: "🛠️",
    titleAr: "45 مؤشراً بنسخ متعددة + MersadScript",
    titleEn: "45 Multi-Instance Indicators & Scripts",
    descAr:
      "إضافة نسخ متعددة من نفس المؤشر (EMA 9 + EMA 50) مع تحكم مباشر على الشارت، إضافة لـ HMA وStochRSI وChandelier وAuto Key Levels، وحلقات while.",
    descEn:
      "45 built-in indicators with unlimited independent copies (EMA 9 + EMA 50), inline pane controls, HMA/StochRSI/Chandelier, and MersadScript while loops.",
  },
  {
    icon: "⌘",
    titleAr: "لوحة الأوامر Ctrl+K وأدوات الرسم",
    titleEn: "Ctrl+K Command Palette & Drawings",
    descAr:
      "اكتب > في البحث السريع لتنفيذ الأوامر والمقاييس فوراً، مع فلترة ظهور الرسومات حسب الإطار الزمني وربط إطارات التقسيم واختيار شمعة الإعادة بالضغط.",
    descEn:
      "Type > inside Ctrl+K to execute chart commands, scope drawings by timeframe, link split-pane timeframes, and click-to-pick bar replay.",
  },
  {
    icon: "📅",
    titleAr: "المفكرة الاقتصادية، الأعلام والملاحظات",
    titleEn: "Macro Calendar, Flags & Symbol Notes",
    descAr: "قوائم مراقبة متعددة مع إعادة التسمية، أعلام بـ 7 ألوان، ملاحظات خاصة مشتركة، المحفظة، والمفكرة الاقتصادية بتوقيتك المحلي.",
    descEn: "Renameable multi-watchlists, 7-color symbol flags, synced private symbol notes, portfolio PnL, and local-timezone Economic Calendar.",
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
