"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function PrivacyPage() {
  const { tx } = useLocale();
  return (
    <div className="min-h-screen glass-app-bg text-text flex flex-col">
      <MarketingNav activePath="/privacy" />
      <main className="max-w-3xl mx-auto px-6 py-12 flex-1 w-full">
        <div className="rounded-xl glass-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <p className="text-xs font-mono text-accent">
            {tx("تاريخ السريان: 2026-12-01", "Effective Date: 2026-12-01")}
          </p>
          <h1 className="text-3xl font-bold">{tx("سياسة الخصوصية", "Privacy Policy")}</h1>
        </div>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "تحترم منصة مرصاد إكس خصوصيتك بالكامل. يتم حفظ مساحات العمل والرسومات والتنبيهات والملاحظات الخاصة بك في قاعدة بيانات آمنة مرتبطة بحسابك فقط عبر سياسات Row-Level Security.",
            "MersadX stores your chart workspaces, drawings, alerts, notes, and paper trading journal strictly isolated to your authenticated Supabase user account using Row-Level Security."
          )}
        </p>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "تفضيلات الواجهة المحلية تُخزَّن في المتصفح مؤقتاً للوصول السريع، ويمكنك طلب مراجعة أو حذف جميع بياناتك السحابية في أي وقت.",
            "Local UI preferences cache in your browser for responsiveness, and you can request full account export or deletion at any time."
          )}
        </p>
        <div className="pt-2 border-t border-border text-xs text-muted flex flex-wrap items-center gap-4">
          <Link href="/support" className="text-accent hover:underline font-medium">
            {tx("التواصل مع الدعم الفني وحذف البيانات", "Contact Support & Data Requests")}
          </Link>
          <Link href="/terms" className="hover:text-text underline">
            {tx("شروط الاستخدام", "Terms of Use")}
          </Link>
        </div>
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
