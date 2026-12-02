import Link from "next/link";

export default function HomePage() {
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
            <Link href="/intro" className="hover:text-text transition-colors">المقدمة / Intro</Link>
            <Link href="/features" className="hover:text-text transition-colors">الميزات / Features</Link>
            <Link href="/plans" className="hover:text-text transition-colors">الباقات / Plans</Link>
            <Link href="/changelog" className="hover:text-text transition-colors">سجل التحديثات / Changelog</Link>
            <Link href="/chart" className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors">الرسوم البيانية / Chart</Link>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-6 py-12">
        <div className="text-center md:text-left">
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight mb-6">
            مرصاد إكس<span className="text-accent"> إكس</span>
          </h1>
          <p className="text-xl text-muted mb-8 max-w-2xl md:max-w-xl leading-relaxed">
            منصة رسم بياني للعملات الرقمية مبنية على بينايس فيجن، بدون تكلفة تحتية، وواجهة عربية أولوية.
            <br />
            MersadX — crypto charting workbench on Binance Vision. $0 infra, Arabic-first UI, no mock data.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
            <Link href="/chart" className="px-6 py-3 rounded-lg bg-accent text-white font-medium text-lg hover:bg-accent/90 transition-colors">
              بدء العرض / Open Chart
            </Link>
            <Link href="/markets" className="px-6 py-3 rounded-lg border border-border bg-surface/80 text-text font-medium text-lg hover:bg-surface hover:border-accent/50 transition-colors">
              استكشاف الأزواج / Markets
            </Link>
          </div>
        </div>

        <div className="mt-16 grid md:grid-cols-3 gap-6">
          <FeatureCard
            icon="📊"
            title="بيانات مباشرة"
            titleEn="Live Data"
            desc="شموع وبث مباشر من بينايس فيجن بدون وسيط وبدون بيانات وهمية."
            descEn="Live candles and WebSocket ticks from Binance Vision. No proxy, no mock data."
          />
          <FeatureCard
            icon="⚡"
            title="صفر تكلفة"
            titleEn="$0 Infra"
            desc="استضافة أمامية على فيرفاي، لا خادم للسوق، بيانات مباشرة من المتصفح."
            descEn="Vercel frontend, no market-data server, browser-direct Binance Vision."
          />
          <FeatureCard
            icon="🇸🇦"
            title="عربية أولوية"
            titleEn="Arabic First"
            desc="واجهة كاملة بالعربية مع دعم فوري لltr/rtl وتبديل اللغة الفوري."
            descEn="Full Arabic UI with instant RTL/LTR toggle and language switching."
          />
        </div>
      </main>
    </div>
  );
}

function FeatureCard({ icon, title, titleEn, desc, descEn }: { icon: string; title: string; titleEn: string; desc: string; descEn: string }) {
  return (
    <div className="p-6 rounded-xl border border-border bg-surface/80 backdrop-blur-sm">
      <div className="text-2xl mb-3">{icon}</div>
      <h3 className="text-lg font-bold text-text mb-2">{title}</h3>
      <p className="text-sm text-muted mb-3">{desc}</p>
      <span className="text-xs text-accent/60">{titleEn} &middot; {descEn}</span>
    </div>
  );
}
