"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import {
  ArrowRight,
  CandlestickChart,
  Briefcase,
  PenTool,
  Code2,
  Radar,
  Sparkles,
  Trophy,
} from "lucide-react";

const FEATURES = [
  {
    icon: CandlestickChart,
    titleAr: "20 نوع شارت و21 إطاراً زمنياً",
    titleEn: "20 Chart Types & 21 Timeframes",
    descAr:
      "من 1 ثانية إلى 1 سنة بـ 20 نوع رسم بياني، عكس المقياس، محور يسار/يمين، منتقي المنطقة الزمنية (Cairo/UTC/NY/London)، وأحداث الاقتصاد على خط الزمن.",
    descEn:
      "From 1s–30s live crypto bars to 1Y across 20 chart styles, selectable timezone axis, Y-axis (+) quick alerts/orders, and timeline macro event pins.",
  },
  {
    icon: Briefcase,
    titleAr: "منصة التداول التجريبي + مونت كارلو",
    titleEn: "Docked Paper Trading & Monte Carlo",
    descAr: "أوامر سوق ومحددة وإيقاف، تحجيم بالمخاطرة %، سحب الوقف والهدف على الشارت، أزرار شراء/بيع عائمة، المدرب التلقائي، ومحاكاة 1000 سيناريو.",
    descEn: "Market/Limit/Stop tickets, % risk sizing, draggable canvas SL/TP/Entry brackets, floating 1-click Buy/Sell, Automatic Coach, Monte Carlo & What-If grid.",
  },
  {
    icon: PenTool,
    titleAr: "38+ أداة رسم في فئات + قوالب والمفضلة",
    titleEn: "Categorized Drawing Tools & Favorites",
    descAr:
      "قوائم منبثقة للقنوات والهارمونيك وفيبوناتشي وجان وموجات إليوت بـ 15 درجة، مع شريط المفضلة العائم وقفل الكل وقوالب الرسم.",
    descEn:
      "Flyout groups for Channels, Fib/Gann, 15-degree Elliott waves, Harmonics, Shapes, Bars Pattern, draggable Star Favorites bar, Lock All, and Named Templates.",
  },
  {
    icon: Code2,
    titleAr: "66 مؤشراً فنياً ولغة MersadScript",
    titleEn: "66 Indicators & Bilingual Scripting",
    descAr:
      "66 مؤشراً مدمجاً (ALMA، VWMA، VRP Volume Profile، Vortex، Fisher، ZigZag، Auto Fib) مع قوالب المؤشرات، دوال fn، قراءة other()، واستراتيجيات الاختبار الخلفي.",
    descEn:
      "66 built-in technical studies (including VRP binned histogram, ZigZag, STC, Elder Ray) with Indicator Templates plus bilingual Arabic/English MersadScript supporting multi-line fn, other(), moon_phase(), and Strategy Backtesting.",
  },
  {
    icon: Radar,
    titleAr: "اللحظات المشابهة، البث المباشر والشريط الجانبي",
    titleEn: "Similar Moments, Live Broadcast & Screener",
    descAr:
      "اكتشف التطابقات التاريخية المشابهة لحركة السعر الحالية، شارك بثاً حياً للشارت، واستخدم فرز السوق المباشر واسأل الشارت من الشريط الجانبي.",
    descEn:
      "Historical fractal pattern matcher, Go-Live room sharing, 10-icon Right Rail with In-Chart Screener & Ask-Chart Q&A, plus interactive Chart AI Inspector.",
  },
  {
    icon: Trophy,
    titleAr: "المتجر، التحديات والمبارزات، والمكتبة",
    titleEn: "Store, Funded Challenges & Library",
    descAr: "متجر مؤشرات المجتمع وملفات المطورين، تصويت Crowd Trade وتحديات التمويل ومبارزات 1v1، المكتبة المفتوحة، بيانات الأسهم الأمريكية، الخريطة الحرارية، وتنبيهات Webhook.",
    descEn: "Community Script Store & Developer Profiles, Crowd Trade, Funded Challenge & 1v1 Duels, Open Library, DXY & US Equity Fundamentals, Squarified Heatmap, and HTTPS Alert Webhooks.",
  },
];

export default function FeaturesPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-bg text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/features" />

      <main className="max-w-6xl mx-auto px-6 py-12 flex-1 w-full space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border/60 pb-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-accent/30 bg-accent/10 text-accent text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{tx("مكونات منصة مرصاد إكس", "Terminal Capabilities")}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {tx("الميزات والأدوات المتكاملة", "Institutional Features, Zero Cost")}
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "مصممة من الألف إلى الياء لدعم الشارت متعدد المنصات، تحليل موجات إليوت، ولغة MersadScript ثنائية اللغة.",
                "Built from the ground up for multi-exchange charting, isolated Chart AI methodologies, and bilingual MersadScript studies."
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/chart"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
            >
              <span>{tx("افتح الشارت", "Open Chart")}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </Link>
            <Link
              href="/plans"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-surface text-xs font-semibold hover:border-accent/50 transition-colors"
            >
              <span>{tx("الباقات", "Plans")}</span>
            </Link>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f, i) => {
            const Icon = f.icon;
            return (
              <div
                key={i}
                className="p-6 rounded-2xl liquid-card"
              >
                <div className="w-11 h-11 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-bold text-text mb-3">
                  {locale === "ar" ? f.titleAr : f.titleEn}
                </h3>
                <p className="text-muted leading-relaxed text-sm">
                  {locale === "ar" ? f.descAr : f.descEn}
                </p>
              </div>
            );
          })}
        </div>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
