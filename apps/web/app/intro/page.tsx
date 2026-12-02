import Link from "next/link";

export default function IntroPage() {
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
            <Link href="/intro" className="text-accent">المقدمة / Intro</Link>
            <Link href="/features" className="hover:text-text transition-colors">الميزات / Features</Link>
            <Link href="/plans" className="hover:text-text transition-colors">الباقات / Plans</Link>
            <Link href="/changelog" className="hover:text-text transition-colors">سجل التحديثات / Changelog</Link>
            <Link href="/chart" className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors">الرسوم البيانية / Chart</Link>
          </div>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-6 py-12">
        <h1 className="text-4xl font-bold tracking-tight mb-8">مرحباً في مرصاد إكس / Welcome to MersadX</h1>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">فكرة المنصة / The Concept</h2>
          <p className="text-lg text-muted leading-relaxed mb-4">
            مرصاد إكس هي أداة رسم بياني للعملات الرقمية تبنى بالكامل على بيانات بينايس فيجن العامة، بدون خادم سوق، وبدون بيانات وهمية. كل سطح (/chart، /screener، /heatmap) يقرأ مباشرة من بينايس فيجن عبر REST وWebSocket.
          </p>
          <p className="text-lg text-muted leading-relaxed">
            MersadX is a crypto charting tool built entirely on public Binance Vision data — no market server, no mock data. Every surface (/chart, /screener, /heatmap) reads directly from Binance Vision via REST and WebSocket.
          </p>
        </section>

        <section className="mb-12">
          <h2 className="text-2xl font-bold mb-4">لماذا بينايس فيجن؟ / Why Binance Vision?</h2>
          <ul className="space-y-3 text-muted leading-relaxed">
            <li>بيانات شموع وتิกرات عامة مجاناً / Public candle and ticker data for free.</li>
            <li>مضيفان منفصلان: REST على data-api.binance.vision، وWebSocket على data-stream.binance.vision / Two hosts: REST at data-api.binance.vision, WS at data-stream.binance.vision.</li>
            <li>فواصل زمنية صغيرة الأحرف (1m، 5m، 1h، 4h، 1d، 1w) / Lowercase intervals (1m, 5m, 1h, 4h, 1d, 1w).</li>
          </ul>
        </section>

        <div className="flex gap-3">
          <Link href="/chart" className="px-6 py-3 rounded-lg bg-accent text-white font-medium hover:bg-accent/90 transition-colors">
            فتح الرسم البياني / Open Chart
          </Link>
          <Link href="/markets" className="px-6 py-3 rounded-lg border border-border bg-surface/80 text-text font-medium hover:bg-surface hover:border-accent/50 transition-colors">
            استكشاف الأزواج / Markets
          </Link>
        </div>
      </main>
    </div>
  );
}
