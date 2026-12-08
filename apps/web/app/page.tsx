"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function HomePage() {
  const { tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/" />

      <main className="max-w-7xl mx-auto px-6 py-12 flex-1 w-full">
        <div className="text-center md:text-start">
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight mb-6">
            {tx("مرصاد ", "Mersad")}
            <span className="text-accent">{tx("إكس", "X")}</span>
          </h1>
          <p className="text-xl text-muted mb-8 max-w-2xl leading-relaxed">
            {tx(
              "منصة رسم بياني للعملات الرقمية والأسواق العالمية مبنية على باينانس فيجن، وواجهة عربية متكاملة.",
              "MersadX — multi-asset charting workbench on Binance Vision with instant RTL/LTR localization and live market data."
            )}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
            <Link
              href="/chart"
              className="px-6 py-3 rounded-lg bg-accent text-white font-medium text-lg hover:bg-accent-hover transition-colors"
            >
              {tx("بدء العرض", "Open Chart")}
            </Link>
            <Link
              href="/markets"
              className="px-6 py-3 rounded-lg border border-border bg-surface-2 text-text font-medium text-lg hover:border-accent/50 transition-colors"
            >
              {tx("استكشاف الأزواج", "Explore Markets")}
            </Link>
          </div>
        </div>

        <div className="mt-16 grid md:grid-cols-2 gap-6">
          <FeatureCard
            icon="📊"
            title={tx("بيانات مباشرة", "Live Market Data")}
            desc={tx(
              "شموع وبث مباشر من باينانس فيجن بدون وسيط وبدون بيانات وهمية.",
              "Live candles and WebSocket ticks streamed directly from Binance Vision with zero mock data."
            )}
          />
          <FeatureCard
            icon="🇸🇦"
            title={tx("عربية وإنجليزية متكاملة", "Arabic & English Ready")}
            desc={tx(
              "واجهة كاملة بالعربية والإنجليزية مع دعم فوري لاتجاه RTL/LTR وتبديل اللغة والسمة.",
              "Full bilingual interface with instant RTL/LTR switching, language persistence, and crisp light/dark themes."
            )}
          />
        </div>
      </main>
      <MobileNav />
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  desc,
}: {
  icon: string;
  title: string;
  desc: string;
}) {
  return (
    <div className="p-6 rounded-xl border border-border bg-surface-2/60 backdrop-blur-sm">
      <div className="text-2xl mb-3">{icon}</div>
      <h3 className="text-lg font-bold text-text mb-2">{title}</h3>
      <p className="text-sm text-muted leading-relaxed">{desc}</p>
    </div>
  );
}
