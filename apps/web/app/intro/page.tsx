import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";

export default function IntroPage() {
  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/intro" />

      <main className="max-w-4xl mx-auto px-6 py-12">
        <h1 className="text-4xl font-bold tracking-tight mb-8">
          مرحباً في مرصاد إكس / Welcome to MersadX
        </h1>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">فكرة المنصة / The Concept</h2>
          <p className="text-lg text-muted leading-relaxed mb-4">
            مرصاد إكس هي منصة رسم بياني وتحليل فني متكاملة للعملات الرقمية والأسواق العالمية تعتمد على بيانات باينانس فيجن العامة المباشرة دون أي بيانات وهمية. كل سطح (/chart، /screener، /heatmap) يقرأ مباشرة من باينانس فيجن عبر REST وWebSocket.
          </p>
          <p className="text-lg text-muted leading-relaxed">
            MersadX is a charting and technical analysis workbench built on live public Binance Vision data — no mock data. Every surface (/chart, /screener, /heatmap) streams directly from Binance Vision via REST and WebSocket.
          </p>
        </section>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">لماذا باينانس فيجن؟ / Why Binance Vision?</h2>
          <ul className="space-y-3 text-muted leading-relaxed">
            <li>بيانات شموع وتيكرات عامة مجاناً / Public candle and ticker data for free.</li>
            <li>
              مضيفان منفصلان: REST على data-api.binance.vision، وWebSocket على
              data-stream.binance.vision / Two hosts: REST at data-api.binance.vision, WS at
              data-stream.binance.vision.
            </li>
            <li>
              فواصل زمنية دقيقة (1m، 5m، 15m، 1h، 4h، 1d، 1w) / Full interval coverage (1m, 5m, 15m,
              1h, 4h, 1d, 1w).
            </li>
          </ul>
        </section>

        <div className="flex gap-3">
          <Link
            href="/chart"
            className="px-6 py-3 rounded-lg bg-accent text-white font-medium hover:bg-accent-hover transition-colors"
          >
            فتح الرسم البياني / Open Chart
          </Link>
          <Link
            href="/markets"
            className="px-6 py-3 rounded-lg border border-border bg-surface-2 text-text font-medium hover:border-accent/50 transition-colors"
          >
            استكشاف الأزواج / Markets
          </Link>
        </div>
      </main>
    </div>
  );
}
