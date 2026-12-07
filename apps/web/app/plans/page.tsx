"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";

const TIERS = [
  {
    id: "free",
    nameAr: "مجاني",
    nameEn: "Free",
    price: "$0",
    periodAr: "دائماً",
    periodEn: "Forever",
    descAr: "للمبتدئين الراغبين في الرسم البياني الأساسي والبيانات المباشرة.",
    descEn: "For beginners wanting core charting and live market streams.",
    popular: false,
    featuresAr: [
      "5 مؤشرات لكل رسم بياني",
      "تقسيم شاشة واحد (1x1)",
      "10 طلبات ذكاء اصطناعي يومياً",
      "سكريبتات محفوظة: 2",
      "تنبيهات نشطة: 20",
    ],
    featuresEn: [
      "5 indicators per chart",
      "Single pane layout (1x1)",
      "10 AI analysis requests / day",
      "Saved custom scripts: 2",
      "Active price alerts: 20",
    ],
  },
  {
    id: "pro",
    nameAr: "محترف",
    nameEn: "Pro",
    price: "$19",
    periodAr: "شهرياً",
    periodEn: "per month",
    descAr: "للمتداولين النشطين الراغبين في المؤشرات المتقدمة والتقسيم.",
    descEn: "For active traders needing multi-pane layouts and advanced indicators.",
    popular: true,
    featuresAr: [
      "15 مؤشراً لكل رسم بياني",
      "تقسيم شاشتين (1x2, 2x1)",
      "50 طلب ذكاء اصطناعي يومياً",
      "سكريبتات محفوظة: 10",
      "تنبيهات نشطة: 200",
    ],
    featuresEn: [
      "15 indicators per chart",
      "Split-screen layouts (1x2, 2x1)",
      "50 AI analysis requests / day",
      "Saved custom scripts: 10",
      "Active price alerts: 200",
    ],
  },
  {
    id: "premium",
    nameAr: "مميز",
    nameEn: "Premium",
    price: "$49",
    periodAr: "شهرياً",
    periodEn: "per month",
    descAr: "للمحترفين الراغبين في كل الميزات بدون حدود.",
    descEn: "For professionals requiring full multi-chart workspaces without caps.",
    popular: false,
    featuresAr: [
      "30 مؤشراً لكل رسم بياني",
      "تقسيم أربع شاشات (2x2)",
      "طلبات ذكاء اصطناعي غير محدودة",
      "سكريبتات محفوظة: غير محدودة",
      "تنبيهات نشطة: 1000",
    ],
    featuresEn: [
      "30 indicators per chart",
      "Four-pane workspace (2x2)",
      "Unlimited AI analysis requests",
      "Saved custom scripts: Unlimited",
      "Active price alerts: 1,000",
    ],
  },
];

export default function PlansPage() {
  const router = useRouter();
  const { profile, setAuthModalOpen } = useChartStore();
  const { locale, tx } = useLocale();
  const { add } = useToast();

  const handleSelectPlan = (tierId: string) => {
    if (!profile) {
      setAuthModalOpen(true);
      return;
    }
    if (profile.plan_tier === tierId || tierId === "free") {
      router.push("/chart");
      return;
    }
    const tier = TIERS.find((t) => t.id === tierId);
    const tierName = locale === "ar" ? tier?.nameAr : tier?.nameEn;
    add({
      title: tx(`تم اختيار باقة ${tierName}`, `${tierName} plan selected`),
      description: tx(
        "يتم تفعيل الترقيات يدوياً عبر لوحة الإدارة أو التواصل مع الدعم.",
        "Plan upgrades are activated by an administrator in the Admin Dashboard."
      ),
      type: "info",
    });
  };

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/plans" />

      <main className="max-w-6xl mx-auto px-6 py-12">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold tracking-tight mb-4">
            {tx("الباقات والأسعار", "Plans & Pricing")}
          </h1>
          <p className="text-lg text-muted">
            {tx(
              "اختر الباقة التي تناسب أسلوب تداولك",
              "Choose the plan that fits your trading style"
            )}
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {TIERS.map((tier) => {
            const isCurrent = profile?.plan_tier === tier.id;
            const features = locale === "ar" ? tier.featuresAr : tier.featuresEn;
            return (
              <div
                key={tier.id}
                className={`p-6 rounded-2xl border border-border bg-surface-2/60 backdrop-blur-sm flex flex-col ${
                  tier.popular ? "ring-1 ring-accent md:scale-105" : ""
                }`}
              >
                {tier.popular && (
                  <div className="mb-2 w-fit px-2 py-0.5 rounded text-[10px] font-bold text-accent bg-accent/10 border border-accent/30">
                    {tx("الأكثر شعبية", "Most Popular")}
                  </div>
                )}
                <h3 className="text-xl font-bold text-text mb-1">
                  {locale === "ar" ? tier.nameAr : tier.nameEn}
                </h3>
                <div className="flex items-baseline gap-1 mb-2">
                  <span className="text-3xl font-bold text-text">{tier.price}</span>
                  <span className="text-sm text-muted">
                    {locale === "ar" ? tier.periodAr : tier.periodEn}
                  </span>
                </div>
                <p className="text-sm text-muted mb-6">
                  {locale === "ar" ? tier.descAr : tier.descEn}
                </p>
                <ul className="space-y-2 mb-6 flex-1">
                  {features.map((f, j) => (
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
                    ? tx("باقتك الحالية", "Current Plan")
                    : !profile
                      ? tx("سجّل للبدء", "Sign In to Start")
                      : tx("فتح المنصة", "Open Workbench")}
                </button>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
