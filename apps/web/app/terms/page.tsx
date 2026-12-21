"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function TermsPage() {
  const { tx } = useLocale();
  return (
    <div className="min-h-screen glass-app-bg text-text flex flex-col">
      <MarketingNav activePath="/terms" />
      <main className="max-w-3xl mx-auto px-6 py-12 flex-1 w-full">
        <div className="rounded-xl glass-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <p className="text-xs font-mono text-accent">
            {tx("تاريخ السريان: 2026-12-01", "Effective Date: 2026-12-01")}
          </p>
          <h1 className="text-3xl font-bold">{tx("شروط الاستخدام", "Terms of Use")}</h1>
        </div>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "جميع الأدوات والرسوم البيانية وتحليلات الذكاء الاصطناعي ومنصة التداول الورقي في مرصاد إكس مقدمة لأغراض التعلّم والبحث الفني فقط وليست نصيحة استثمارية أو مالية.",
            "All charts, technical studies, AI analysis outputs, and simulated paper trading tools on MersadX are provided strictly for informational and educational purposes and do not constitute investment advice."
          )}
        </p>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "يجب استخدام أدوات النشر المجتمعي والتنبيهات والوصول البرمجي بمسؤولية وفق ضوابط المنصة، ويحتفظ المشرفون بحق مراجعة أو تعليق السكربتات أو الحسابات المخالفة.",
            "Community scripts, webhooks, and platform endpoints must be used responsibly within plan limits. Platform administrators reserve the right to moderate abusive scripts or restricted accounts."
          )}
        </p>
        <div className="pt-2 border-t border-border text-xs text-muted flex flex-wrap items-center gap-4">
          <Link href="/support" className="text-accent hover:underline font-medium">
            {tx("الدعم الفني والاستفسارات", "Contact Support")}
          </Link>
          <Link href="/privacy" className="hover:text-text underline">
            {tx("سياسة الخصوصية", "Privacy Policy")}
          </Link>
        </div>
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
