import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/" />

      <main className="max-w-7xl mx-auto px-6 py-12">
        <div className="text-center md:text-start">
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight mb-6">
            مرصاد <span className="text-accent">إكس</span>
          </h1>
          <p className="text-xl text-muted mb-8 max-w-2xl leading-relaxed">
            منصة رسم بياني للعملات الرقمية والأسواق العالمية مبنية على باينانس فيجن، وواجهة عربية متكاملة.
            <br />
            MersadX — multi-asset charting workbench on Binance Vision. Arabic-first UI, live market data.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
            <Link
              href="/chart"
              className="px-6 py-3 rounded-lg bg-accent text-white font-medium text-lg hover:bg-accent-hover transition-colors"
            >
              بدء العرض / Open Chart
            </Link>
            <Link
              href="/markets"
              className="px-6 py-3 rounded-lg border border-border bg-surface-2 text-text font-medium text-lg hover:border-accent/50 transition-colors"
            >
              استكشاف الأزواج / Markets
            </Link>
          </div>
        </div>

        <div className="mt-16 grid md:grid-cols-2 gap-6">
          <FeatureCard
            icon="📊"
            title="بيانات مباشرة"
            titleEn="Live Data"
            desc="شموع وبث مباشر من باينانس فيجن بدون وسيط وبدون بيانات وهمية."
            descEn="Live candles and WebSocket ticks from Binance Vision. No mock data."
          />
          <FeatureCard
            icon="🇸🇦"
            title="عربية أولاً"
            titleEn="Arabic First"
            desc="واجهة كاملة بالعربية مع دعم فوري لاتجاه RTL/LTR وتبديل اللغة والسمة."
            descEn="Full Arabic UI with instant RTL/LTR toggle, language switching, and light/dark themes."
          />
        </div>
      </main>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  titleEn,
  desc,
  descEn,
}: {
  icon: string;
  title: string;
  titleEn: string;
  desc: string;
  descEn: string;
}) {
  return (
    <div className="p-6 rounded-xl border border-border bg-surface-2/60 backdrop-blur-sm">
      <div className="text-2xl mb-3">{icon}</div>
      <h3 className="text-lg font-bold text-text mb-2">{title}</h3>
      <p className="text-sm text-muted mb-3">{desc}</p>
      <span className="text-xs text-accent">
        {titleEn} &middot; {descEn}
      </span>
    </div>
  );
}
