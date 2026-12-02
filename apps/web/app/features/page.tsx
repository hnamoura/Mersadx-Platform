import Link from "next/link";

const features = [
  {
    icon: "📈",
    title: "الرسم البياني المتقدم",
    titleEn: "Advanced Charting",
    desc: "KLineChart v10 مع شموع، خطوط، مؤشرات أصلية، وأدوات رسم كاملة (فيبوناتشي، موجات إليوت، قنوات).",
    descEn: "KLineChart v10 candles, native indicators, and full drawing tools (Fibonacci, Elliott Wave, channels).",
  },
  {
    icon: "🧮",
    title: "منصة الفرص (Screener)",
    titleEn: "Screener",
    desc: "فلترة الأزواج حسب الحجم، الارتفاع، الانخفاض، والسيولة مع احتفاظ العناوين by query params.",
    descEn: "Filter pairs by volume, gainers, losers, liquidity with URL query-param persistence.",
  },
  {
    icon: "🗺️",
    title: "خريطة الحرارة (Heatmap)",
    titleEn: "Heatmap",
    desc: "Treemap مباشر حيث مساحة البلاطة = حجم التداول 24س واللون = التغير من -8% إلى +8%.",
    descEn: "Live treemap: tile area = 24h quote volume, color = change from -8% red to +8% green.",
  },
  {
    icon: "🛠️",
    title: "مؤشرات قابلة للتخصيص",
    titleEn: "Custom Indicators",
    desc: "نظام مؤشرات 6 تصنيفات و40 مؤشر مدمج مع محرر معاملات ولوحات سعرية منفصلة.",
    descEn: "6 categories, 40 built-in indicators with parameter editor and separate price panels.",
  },
  {
    icon: "✍️",
    title: "أدوات الرسم",
    titleEn: "Drawing Tools",
    desc: "متوازي، شعاع، قناة، فيبوناتشي، إليوت، فرشاة، نص، نطاق سعري، Лонг/شورت، مغناطيس، مع تراجع وإعادة.",
    descEn: "Trendline, ray, channel, Fibonacci, Elliott Wave, brush, text, price range, long/short, magnet, with undo/redo.",
  },
  {
    icon: "🔄",
    title: "مباشر دون تكلفة",
    titleEn: "Live & $0",
    desc: "بث مباشر من بينايس فيجن عبر WebSocket واستضافة أمامية على فيرفاي بدون تكلفة تحتية.",
    descEn: "Live WebSocket ticks from Binance Vision and Vercel frontend hosting with $0 infra.",
  },
];

export default function FeaturesPage() {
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
            <Link href="/features" className="text-accent">الميزات / Features</Link>
            <Link href="/plans" className="hover:text-text transition-colors">الباقات / Plans</Link>
            <Link href="/changelog" className="hover:text-text transition-colors">سجل التحديثات / Changelog</Link>
            <Link href="/chart" className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors">الرسوم البيانية / Chart</Link>
          </div>
        </div>
      </nav>

      <main className="max-w-6xl mx-auto px-6 py-12">
        <h1 className="text-4xl font-bold tracking-tight mb-12">الميزات / Features</h1>
        <div className="grid md:grid-cols-3 gap-6">
          {features.map((f, i) => (
            <div key={i} className="p-6 rounded-xl border border-border bg-surface/80 backdrop-blur-sm hover:bg-surface transition-colors">
              <div className="text-3xl mb-4">{f.icon}</div>
              <h3 className="text-xl font-bold text-text mb-3">{f.title}</h3>
              <p className="text-muted leading-relaxed mb-4">{f.desc}</p>
              <span className="text-xs text-accent/60">{f.titleEn} &middot; {f.descEn}</span>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
