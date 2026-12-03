import { MarketingNav } from "@/components/layout/MarketingNav";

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
    desc: "فلترة الأزواج حسب الحجم، الارتفاع، الانخفاض، والسيولة مع حفظ الفلاتر في الرابط.",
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
    desc: "نظام مؤشرات بـ 6 تصنيفات و40 مؤشراً مدمجاً مع محرر معاملات ولوحات سعرية منفصلة ومحرك MersadScript + WASM.",
    descEn: "6 categories, 40 built-in indicators with parameter editor, separate price panels, and MersadScript + WASM.",
  },
  {
    icon: "✍️",
    title: "أدوات الرسم",
    titleEn: "Drawing Tools",
    desc: "خط اتجاه، شعاع، قناة، فيبوناتشي، إليوت، فرشاة، نص، نطاق سعري، لونغ/شورت، مغناطيس، مع تراجع وإعادة.",
    descEn: "Trendline, ray, channel, Fibonacci, Elliott Wave, brush, text, price range, long/short, magnet, with undo/redo.",
  },
  {
    icon: "🔄",
    title: "بث مباشر لحظي",
    titleEn: "Live Streaming",
    desc: "بث مباشر من باينانس فيجن عبر WebSocket مع تحليل بالذكاء الاصطناعي وتنبيهات فورية.",
    descEn: "Live WebSocket ticks from Binance Vision with AI chart analysis and real-time alerts.",
  },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/features" />

      <main className="max-w-6xl mx-auto px-6 py-12">
        <h1 className="text-4xl font-bold tracking-tight mb-12">الميزات / Features</h1>
        <div className="grid md:grid-cols-3 gap-6">
          {features.map((f, i) => (
            <div
              key={i}
              className="p-6 rounded-xl border border-border bg-surface-2/60 backdrop-blur-sm hover:bg-surface-2 transition-colors"
            >
              <div className="text-3xl mb-4">{f.icon}</div>
              <h3 className="text-xl font-bold text-text mb-3">{f.title}</h3>
              <p className="text-muted leading-relaxed mb-4">{f.desc}</p>
              <span className="text-xs text-accent">
                {f.titleEn} &middot; {f.descEn}
              </span>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
