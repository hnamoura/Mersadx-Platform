"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { useChartStore } from "@/lib/store";

const tiers = [
  {
    id: "free",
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
    id: "pro",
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
    id: "premium",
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
  const router = useRouter();
  const { profile, setAuthModalOpen } = useChartStore();

  const handleSelectPlan = (tierId: string) => {
    if (!profile) {
      setAuthModalOpen(true);
      return;
    }
    if (profile.plan_tier === tierId || tierId === "free") {
      router.push("/chart");
      return;
    }
    router.push("/chart");
  };

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/plans" />

      <main className="max-w-6xl mx-auto px-6 py-12">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold tracking-tight mb-4">
            الباقات والأسعار / Plans & Pricing
          </h1>
          <p className="text-lg text-muted">
            اختر الباقة التي تناسب أسلوب تداولك / Choose the plan that fits your trading style
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {tiers.map((tier) => {
            const isCurrent = profile?.plan_tier === tier.id;
            return (
              <div
                key={tier.id}
                className={`p-6 rounded-2xl border border-border bg-surface-2/60 backdrop-blur-sm flex flex-col ${
                  tier.popular ? "ring-1 ring-accent md:scale-105" : ""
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
                <p className="text-sm text-muted mb-2">{tier.description}</p>
                <p className="text-xs text-muted mb-6">{tier.descriptionEn}</p>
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
                  onClick={() => handleSelectPlan(tier.id)}
                  className={`w-full py-3 rounded-xl font-medium text-sm transition-colors ${
                    tier.popular
                      ? "bg-accent text-white hover:bg-accent-hover"
                      : "border border-border bg-surface text-text hover:border-accent/50"
                  }`}
                >
                  {isCurrent
                    ? "باقتك الحالية / Current Plan"
                    : !profile
                      ? "سجّل للبدء / Sign In to Start"
                      : "فتح المنصة / Open Workbench"}
                </button>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
