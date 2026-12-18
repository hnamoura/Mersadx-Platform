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
import { buildReferralInviteUrl, summarizeReferralStats } from "@/lib/store-bundles";
import { Check, Copy, Gift, Link2, Minus, Users } from "lucide-react";

type MatrixRow = {
  id: string;
  labelAr: string;
  labelEn: string;
  free: string | boolean;
  pro: string | boolean;
  premium: string | boolean;
};

const COMPARISON_MATRIX: MatrixRow[] = [
  { id: "ind", labelAr: "المؤشرات لكل رسم بياني", labelEn: "Indicators per chart", free: "5", pro: "15", premium: "30" },
  { id: "split", labelAr: "تخطيط الشاشات المتعددة", labelEn: "Multi-chart split layouts", free: "1×1", pro: "1×2 / 2×1", premium: "4×2 (8)" },
  { id: "ai", labelAr: "طلبات الذكاء الاصطناعي اليومية", labelEn: "Daily AI analysis requests", free: "10", pro: "50", premium: "∞" },
  { id: "scripts", labelAr: "السكربتات المحفوظة", labelEn: "Saved custom scripts", free: "2", pro: "10", premium: "∞" },
  { id: "alerts", labelAr: "التنبيهات النشطة (سعر / سكربت)", labelEn: "Active price & script alerts", free: "20", pro: "200", premium: "1,000" },
  { id: "screener", labelAr: "ماسح MersadScript وحزم المتجر", labelEn: "MersadScript Screener & Bundles", free: true, pro: true, premium: true },
  { id: "replay", labelAr: "مختبر المؤشرات داخل Replay", labelEn: "Replay Indicator Tester", free: true, pro: true, premium: true },
  { id: "voice", labelAr: "صوت الغرف المباشرة (WebRTC P2P)", labelEn: "Live Rooms WebRTC Voice", free: true, pro: true, premium: true },
  { id: "private_rt", labelAr: "تشغيل خاص للسكربتات (Private Runtime)", labelEn: "Private server-side script runtime", free: false, pro: true, premium: true },
  { id: "seller", labelAr: "لوحة البائع والتقاط صور الشارت", labelEn: "Seller Dashboard & Canvas Thumbnails", free: true, pro: true, premium: true },
  { id: "verified", labelAr: "أولوية توثيق المطورين", labelEn: "Verified creator review priority", free: false, pro: false, premium: true },
  { id: "support", labelAr: "قناة الدعم", labelEn: "Support level", free: "Community", pro: "Priority", premium: "Dedicated" },
];

type InviteCodeRow = {
  code: string;
  max_uses: number;
  used_count: number;
  created_at: string;
};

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
  const { profile, setProfile, setAuthModalOpen } = useChartStore();
  const { locale, tx } = useLocale();
  const { add } = useToast();
  const [requestedTier, setRequestedTier] = React.useState<string | null>(null);
  const [requestBusy, setRequestBusy] = React.useState<string | null>(null);
  const [invites, setInvites] = React.useState<InviteCodeRow[]>([]);
  const [inviteLoading, setInviteLoading] = React.useState(false);
  const [generatingInvite, setGeneratingInvite] = React.useState(false);
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb || !profile) {
      setInvites([]);
      return;
    }
    let active = true;
    setInviteLoading(true);
    void sb
      .from("invite_codes")
      .select("code, max_uses, used_count, created_at")
      .eq("creator_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(12)
      .then(({ data }) => {
        if (!active) return;
        if (Array.isArray(data)) setInvites(data as InviteCodeRow[]);
        setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  const referralStats = React.useMemo(() => summarizeReferralStats(invites), [invites]);

  const handleGenerateInvite = async () => {
    if (!profile) {
      setAuthModalOpen(true);
      return;
    }
    const sb = getSupabaseClient();
    if (!sb) return;
    setGeneratingInvite(true);
    try {
      const { data, error } = await sb.rpc("create_user_invite_code", { p_max_uses: 5 });
      if (error) throw error;
      const code = String(data);
      setInvites((prev) => [
        { code, max_uses: 5, used_count: 0, created_at: new Date().toISOString() },
        ...prev,
      ]);
      setProfile({ ...profile, invite_quota: Math.max(0, (profile.invite_quota ?? 1) - 1) });
      add({
        title: tx("تم إنشاء رابط الدعوة", "Referral Invite Created"),
        description: code,
        type: "success",
      });
    } catch (err: any) {
      add({
        title: tx("تعذر إنشاء رابط دعوة", "Could Not Generate Invite Link"),
        description: err?.message,
        type: "error",
      });
    } finally {
      setGeneratingInvite(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    const url = buildReferralInviteUrl(code);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 2000);
      add({
        title: tx("تم نسخ رابط الدعوة", "Invite Link Copied"),
        description: url,
        type: "success",
        duration: 2200,
      });
    } catch {
      add({
        title: tx("انسخ الرابط يدوياً", "Copy link manually"),
        description: url,
        type: "warning",
      });
    }
  };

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
                  <div className="mb-2 w-fit px-2 py-0.5 rounded text-xs font-bold text-accent bg-accent/10 border border-accent/30">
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
                      <span className="w-4 h-4 mt-0.5 rounded-full bg-accent/10 text-accent flex shrink-0 items-center justify-center text-xs">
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

        {/* Detailed Tier Comparison Matrix */}
        <section className="mt-12 rounded-2xl liquid-card overflow-hidden">
          <div className="px-6 py-4 border-b border-border/70">
            <h2 className="text-lg font-bold text-text">
              {tx("مقارنة تفصيلية بين الباقات", "Detailed Plan Comparison")}
            </h2>
            <p className="text-xs text-muted mt-0.5">
              {tx(
                "كل المزايا الأساسية متاحة مجاناً ($0/شهر) — الترقية لزيادة السعات والحدود فقط.",
                "Core charting, MersadScript, Replay Tester, and Screener stay free — upgrade only when you need higher limits."
              )}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-border/70 bg-surface/60 text-muted">
                  <th className="text-start py-3 px-5 font-semibold">
                    {tx("الميزة", "Feature")}
                  </th>
                  <th className="text-center py-3 px-4 font-bold text-text">
                    {tx("مجاني", "Free")}
                  </th>
                  <th className="text-center py-3 px-4 font-bold text-accent bg-accent/5">
                    {tx("محترف", "Pro")}
                  </th>
                  <th className="text-center py-3 px-4 font-bold text-text">
                    {tx("مميز", "Premium")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON_MATRIX.map((row) => {
                  const renderCell = (val: string | boolean) => {
                    if (val === true) {
                      return (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-up/15 text-up">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      );
                    }
                    if (val === false) {
                      return (
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-surface-2 text-muted/60">
                          <Minus className="w-3.5 h-3.5" />
                        </span>
                      );
                    }
                    return (
                      <span dir="ltr" className="font-mono text-text font-medium">
                        {val}
                      </span>
                    );
                  };
                  return (
                    <tr
                      key={row.id}
                      className="border-b last:border-b-0 border-border/50 hover:bg-surface/40 transition-colors"
                    >
                      <td className="py-3 px-5 text-text">{tx(row.labelAr, row.labelEn)}</td>
                      <td className="py-3 px-4 text-center">{renderCell(row.free)}</td>
                      <td className="py-3 px-4 text-center bg-accent/5">{renderCell(row.pro)}</td>
                      <td className="py-3 px-4 text-center">{renderCell(row.premium)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Referral Invite Links & Tracking */}
        <section className="mt-10 rounded-2xl liquid-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-text flex items-center gap-2">
                <Gift className="w-5 h-5 text-accent" />
                <span>{tx("روابط الدعوة والإحالة", "Referral Invite Links")}</span>
              </h2>
              <p className="text-xs text-muted">
                {tx(
                  "شارك رابط دعوتك المباشر مع المتداولين وتابع عدد التسجيلات من كل كود.",
                  "Share your direct invite link (?invite=CODE) and track how many traders joined with each code."
                )}
              </p>
            </div>
            {profile ? (
              <button
                type="button"
                disabled={generatingInvite || (profile.invite_quota ?? 1) <= 0}
                onClick={() => void handleGenerateInvite()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-50 shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>
                  {generatingInvite
                    ? tx("جاري الإنشاء…", "Creating…")
                    : tx("إنشاء رابط دعوة جديد", "Generate Invite Link")}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-accent/40 bg-accent/10 text-accent text-xs font-semibold hover:bg-accent/20 shrink-0"
              >
                <span>{tx("سجّل للحصول على رابطك", "Sign In for Invite Link")}</span>
              </button>
            )}
          </div>

          {profile && (
            <>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1 flex items-center gap-1">
                    <Link2 className="w-3 h-3" />
                    <span>{tx("الروابط المنشأة", "Codes Created")}</span>
                  </div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-text">
                    {referralStats.totalCodes}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1 flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    <span>{tx("إجمالي الإحالات", "Referred Signups")}</span>
                  </div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-up">
                    {referralStats.totalUses}
                    <span className="text-xs font-normal text-muted ms-1">
                      / {referralStats.totalCapacity}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1">{tx("رصيد الدعوات المتبقي", "Remaining Quota")}</div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-accent">
                    {Math.max(0, profile.invite_quota ?? 1)}
                  </div>
                </div>
              </div>

              {inviteLoading ? (
                <div className="text-xs text-muted py-3 text-center">
                  {tx("جاري تحميل روابط الدعوة…", "Loading invite codes…")}
                </div>
              ) : invites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface/60 p-5 text-center text-xs text-muted">
                  {tx(
                    "لم تنشئ أي رابط دعوة بعد. اضغط على «إنشاء رابط دعوة جديد» للبدء.",
                    "No invite links yet. Click \"Generate Invite Link\" to share MersadX with fellow traders."
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {invites.map((inv) => {
                    const url = buildReferralInviteUrl(inv.code);
                    const pct =
                      inv.max_uses > 0
                        ? Math.min(100, Math.round((inv.used_count / inv.max_uses) * 100))
                        : 0;
                    const isCopied = copiedCode === inv.code;
                    return (
                      <div
                        key={inv.code}
                        className="rounded-xl border border-border bg-surface p-3 flex flex-col sm:flex-row sm:items-center gap-3 text-xs"
                      >
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              dir="ltr"
                              className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono font-bold"
                            >
                              {inv.code}
                            </span>
                            <span dir="ltr" className="font-mono text-muted truncate max-w-xs sm:max-w-md">
                              {url}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="flex-1 max-w-48 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                              <div
                                className="h-full bg-up transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span dir="ltr" className="font-mono text-muted">
                              {inv.used_count} / {inv.max_uses} {tx("استخدام", "uses")}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyInvite(inv.code)}
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-colors shrink-0 ${
                            isCopied
                              ? "border-up/40 bg-up/10 text-up"
                              : "border-border bg-surface-2 text-text hover:border-accent/50"
                          }`}
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopied ? tx("تم النسخ", "Copied") : tx("نسخ الرابط", "Copy Link")}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>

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
