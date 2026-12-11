"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function IntroPage() {
  const { tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/intro" />

      <main className="max-w-4xl mx-auto px-6 py-12 flex-1 w-full">
        <h1 className="text-4xl font-bold tracking-tight mb-8">
          {tx("مرحباً في مرصاد إكس", "Welcome to MersadX")}
        </h1>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">{tx("فكرة المنصة", "The Concept")}</h2>
          <p className="text-lg text-muted leading-relaxed">
            {tx(
              "مرصاد إكس هي منصة رسم بياني وتحليل فني متكاملة للعملات الرقمية والأسواق العالمية تعتمد على بيانات باينانس فيجن العامة المباشرة دون أي بيانات وهمية. كل سطح (/chart، /screener، /heatmap) يقرأ مباشرة من باينانس فيجن عبر REST وWebSocket.",
              "MersadX is a charting and technical analysis workbench built on live public Binance Vision data with zero mock data. Every surface (/chart, /screener, /heatmap) streams directly from Binance Vision over REST and WebSocket."
            )}
          </p>
        </section>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">
            {tx("لماذا باينانس فيجن؟", "Why Binance Vision?")}
          </h2>
          <ul className="space-y-3 text-muted leading-relaxed">
            <li>
              {tx(
                "بيانات شموع وتيكرات عامة مجانية ومباشرة بدون وسيط.",
                "Direct public candlestick and ticker streams with zero synthetic fallbacks."
              )}
            </li>
            <li>
              {tx(
                "مضيفان منفصلان: REST على data-api.binance.vision، وWebSocket على data-stream.binance.vision.",
                "Dedicated endpoints: REST at data-api.binance.vision and WebSocket at data-stream.binance.vision."
              )}
            </li>
            <li>
              {tx(
                "فواصل زمنية دقيقة تشمل 1m، 5m، 15m، 1h، 4h، 1d، 1w.",
                "Full timeframe coverage including 1m, 5m, 15m, 1h, 4h, 1d, and 1w."
              )}
            </li>
          </ul>
        </section>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/chart"
            className="px-6 py-3 rounded-lg bg-accent text-white font-medium hover:bg-accent-hover transition-colors"
          >
            {tx("فتح الرسم البياني", "Open Chart")}
          </Link>
          <Link
            href="/markets"
            className="px-6 py-3 rounded-lg border border-border bg-surface-2 text-text font-medium hover:border-accent/50 transition-colors"
          >
            {tx("استكشاف الأزواج", "Explore Markets")}
          </Link>
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
