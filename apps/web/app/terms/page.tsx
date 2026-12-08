"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

export default function TermsPage() {
  const { tx } = useLocale();
  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath="/terms" />
      <main className="max-w-3xl mx-auto px-6 py-12 space-y-6 flex-1 w-full">
        <h1 className="text-3xl font-bold">{tx("شروط الاستخدام", "Terms of Use")}</h1>
        <p className="text-sm text-muted leading-relaxed">
          {tx(
            "جميع الأدوات والرسوم البيانية وتحليلات الذكاء الاصطناعي ومنصة التداول الورقي في مرصاد إكس مقدمة لأغراض التعلّم والبحث الفني فقط وليست نصيحة استثمارية أو مالية.",
            "All charts, technical studies, AI analysis outputs, and simulated paper trading tools on MersadX are provided strictly for informational and educational purposes and do not constitute investment advice."
          )}
        </p>
      </main>
      <MobileNav />
    </div>
  );
}
