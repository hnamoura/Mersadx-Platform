"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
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
      "تقسيم حتى 8 شاشات (4x2)",
      "طلبات ذكاء اصطناعي غير محدودة",
      "سكريبتات محفوظة: غير محدودة",
      "تنبيهات نشطة: 1000",
    ],
    featuresEn: [
      "30 indicators per chart",
      "Multi-pane workspace (up to 4x2)",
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
  const [requestedTier, setRequestedTier] = React.useState<string | null>(null);
  const [requestBusy, setRequestBusy] = React.useState<string | null>(null);

  const handleSelectPlan = async (tierId: string) => {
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
    setRequestBusy(tierId);
    try {
      const sb = getSupabaseClient();
      if (!sb) {
        throw new Error(tx("خدمة قاعدة البيانات غير متصلة حالياً.", "Database client is not configured."));
      }
      const { error } = await sb.from("support_tickets").insert({
        user_id: profile.id,
        category: "plan_upgrade",
        subject: `Plan Upgrade Request: ${tierId.toUpperCase()}`,
        message: `User ${profile.display_name || profile.id} requested upgrade from ${profile.plan_tier} to ${tierId}.`,
      });
      if (error) throw new Error(error.message);
      setRequestedTier(tierId);
      add({
        title: tx(`تم إرسال طلب ترقية لباقة ${tierName}`, `${tierName} Upgrade Request Logged`),
        description: tx(
          "تم تسجيل طلبك في قاعدة البيانات وسيتولى الفريق تفعيل الباقة قريباً.",
          "Your upgrade ticket has been saved and queued for admin activation."
        ),
        type: "success",
      });
    } catch (err: any) {
      add({
        title: tx("تعذر إرسال طلب الترقية", "Upgrade Request Failed"),
        description: err?.message || tx("حاول مرة أخرى لاحقاً.", "Please try again."),
        type: "error",
      });
    } finally {
      setRequestBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/plans" />

      <main className="max-w-6xl mx-auto px-6 py-12 flex-1 w-full">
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
                className={`p-6 rounded-2xl liquid-card flex flex-col ${
                  tier.popular ? "relative z-10 ring-1 ring-accent lg:scale-105" : ""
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
                  <span dir="ltr" className="font-mono text-3xl font-bold text-text">{tier.price}</span>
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
                      <span className="w-4 h-4 mt-0.5 rounded-full bg-accent/10 text-accent flex shrink-0 items-center justify-center text-[10px]">
                        ✓
                      </span>
                      <span className="text-text">{f}</span>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => void handleSelectPlan(tier.id)}
                  disabled={requestBusy === tier.id}
                  className={`w-full py-3 rounded-xl font-medium text-sm transition-colors disabled:opacity-50 ${
                    tier.popular
                      ? "bg-accent text-white hover:bg-accent-hover"
                      : "border border-border bg-surface text-text hover:border-accent/50"
                  }`}
                >
                  {isCurrent
                    ? tx("باقتك الحالية", "Current Plan")
                    : !profile
                      ? tx("سجّل للبدء", "Sign In to Start")
                      : requestedTier === tier.id
                        ? tx("تم إرسال طلب الترقية ✓", "Upgrade Request Sent ✓")
                        : tier.id === "free"
                          ? tx("فتح المنصة", "Open Workbench")
                          : tx("طلب الترقية لهذه الباقة", "Request Upgrade")}
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-10 rounded-2xl liquid-panel p-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="space-y-1 text-center sm:text-start">
            <div className="font-bold text-sm text-text">
              {tx("هل تحتاج باقة مخصصة للفرق أو الأكاديميات؟", "Need a team or institutional setup?")}
            </div>
            <p className="text-muted">
              {tx("تواصل مع فريق الدعم لتفعيل حدود مخصصة ودعوات جماعية.", "Reach out to our support team for custom quotas and team invite batches.")}
            </p>
          </div>
          <Link
            href="/support"
            className="px-4 py-2 rounded-xl border border-accent/40 bg-accent/10 text-accent font-semibold hover:bg-accent/20 transition-colors shrink-0"
          >
            {tx("تواصل مع الدعم", "Contact Support")}
          </Link>
        </div>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
