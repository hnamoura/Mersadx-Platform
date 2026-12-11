"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function PrivacyPage() {
  const { tx } = useLocale();
  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath="/privacy" />
      <main className="max-w-3xl mx-auto px-6 py-12 space-y-6 flex-1 w-full">
        <h1 className="text-3xl font-bold">{tx("سياسة الخصوصية", "Privacy Policy")}</h1>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "تحترم منصة مرصاد إكس خصوصيتك بالكامل. يتم حفظ مساحات العمل والرسومات والتنبيهات والملاحظات الخاصة بك في قاعدة بيانات آمنة مرتبطة بحسابك فقط عبر سياسات Row-Level Security.",
            "MersadX stores your chart workspaces, drawings, alerts, notes, and paper trading journal strictly isolated to your authenticated Supabase user account using Row-Level Security."
          )}
        </p>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "البيانات المحلية في وضع الزائر تُخزَّن في المتصفح (localStorage) فقط، ويمكنك حذف جميع بياناتك السحابية في أي وقت عبر مراسلة الدعم الفني.",
            "Guest mode preferences stay exclusively in your browser localStorage, and you can request full account deletion at any time through support."
          )}
        </p>
      </main>
      <MobileNav />
    </div>
  );
}
