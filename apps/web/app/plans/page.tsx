import Link from "next/link";

const tiers = [
  {
    name: "مجاني / Free",
    price: "0$",
    period: "دائماً / Forever",
    description: "للمبتدئين الراغبين في الرسم البياني الأساسي والبيانات المباشرة.",
    descriptionEn: "For beginners wanting basic charting and live data.",
    popular: false,
    features: [
      "5 مؤشرات لكل رسم بياني / 5 indicators per chart",
      "تقسيم شاشة واحد (1x1) / Single pane (1x1)",
      "10 طلبات ذكاء اصطناعي يومياً / 10 AI requests per day",
      "سكريبتات محفوظة: 2 / Saved scripts: 2",
      "تنبيهات نشطة: 20 / Active alerts: 20",
    ],
  },
  {
    name: "محترف / Pro",
    price: "19$",
    period: "شهرياً / month",
    description: "للمتداولين النشطين الراغبين في المؤشرات المتقدمة والتقسيم.",
    descriptionEn: "For active traders wanting advanced indicators and split charts.",
    popular: true,
    features: [
      "15 مؤشراً لكل رسم بياني / 15 indicators per chart",
      "تقسيم شاشتين (1x2, 2x1) / Two panes (1x2, 2x1)",
      "50 طلب ذكاء اصطناعي يومياً / 50 AI requests per day",
      "سكريبتات محفوظة: 10 / Saved scripts: 10",
      "تنبيهات نشطة: 200 / Active alerts: 200",
    ],
  },
  {
    name: "مميز / Premium",
    price: "49$",
    period: "شهرياً / month",
    description: "للمحترفين الراغبين في كل الميزات بدون حدود.",
    descriptionEn: "For professionals wanting every feature without limits.",
    popular: false,
    features: [
      "30 مؤشراً لكل رسم بياني / 30 indicators per chart",
      "تقسيم أربع شاشات (2x2) / Four panes (2x2)",
      "طلبات ذكاء اصطناعي غير محدودة / Unlimited AI requests",
      "سكريبتات محفوظة: غير محدودة / Saved scripts: Unlimited",
      "تنبيهات نشطة: 1000 / Active alerts: 1,000",
    ],
  },
];

export default function PlansPage() {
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
            <Link href="/plans" className="text-accent">الباقات / Plans</Link>
            <Link href="/changelog" className="hover:text-text transition-colors">سجل التحديثات / Changelog</Link>
            <Link href="/chart" className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors">الرسوم البيانية / Chart</Link>
          </div>
        </div>
      </nav>

      <main className="max-w-6xl mx-auto px-6 py-12">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold tracking-tight mb-4">الباقات والأسعار / Plans & Pricing</h1>
          <p className="text-lg text-muted">اختر الباقة التي تناسب أسلوب تداولك / Choose the plan that fits your trading style</p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {tiers.map((tier, i) => (
            <div
              key={i}
              className={`p-6 rounded-2xl border border-border bg-surface/80 backdrop-blur-sm flex flex-col ${
                tier.popular ? "ring-1 ring-accent scale-105" : ""
              }`}
            >
              {tier.popular && (
                <div className="mb-2 w-fit px-2 py-0.5 rounded text-[10px] font-bold text-accent bg-accent/10 border border-accent/30">
                  الأكثر شعبية / Most Popular
                </div>
              )}
              <h3 className="text-xl font-bold text-text mb-1">{tier.name}</h3>
              <div className="flex items-baseline gap-1 mb-1">
                <span className="text-3xl font-bold text-text">{tier.price}</span>
                <span className="text-sm text-muted">{tier.period}</span>
              </div>
              <p className="text-sm text-muted mb-6 line-clamp-2">{tier.description}</p>
              <p className="text-xs text-muted mb-4">{tier.descriptionEn}</p>
              <ul className="space-y-2 mb-6 flex-1">
                {tier.features.map((f, j) => (
                  <li key={j} className="flex items-start gap-2 text-sm">
                    <span className="w-4 h-4 rounded-full bg-accent/10 text-accent flex shrink-0 items-center justify-center text-[10px]">
                      ✓
                    </span>
                    <span className="text-text">{f}</span>
                  </li>
                ))}
              </ul>
              <button
                className={`w-full py-3 rounded-xl font-medium text-sm transition-colors ${
                  tier.popular
                    ? "bg-accent text-white hover:bg-accent/90"
                    : "border border-border bg-surface text-text hover:bg-surface/80"
                }`}
              >
                {tier.popular ? "ابدأ الآن / Get Started" : "اختر الباقة / Choose Plan"}
              </button>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
