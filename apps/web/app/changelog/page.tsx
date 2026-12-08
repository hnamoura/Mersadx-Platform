"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

const RELEASES: Array<{
  version: string;
  date: string;
  titleAr: string;
  titleEn: string;
  highlightsAr: string[];
  highlightsEn: string[];
}> = [];

export default function ChangelogPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/changelog" />

      <main className="max-w-4xl mx-auto px-6 py-12 flex-1 w-full">
        <div className="flex items-center gap-3 mb-10">
          <h1 className="text-3xl font-bold tracking-tight">
            {tx("سجل التحديثات", "Changelog")}
          </h1>
          <span className="px-2 py-0.5 rounded text-[10px] text-muted border border-border">
            {tx("الإصدارات", "Releases")}
          </span>
        </div>

        <div className="space-y-8">
          {RELEASES.map((r) => (
            <div key={r.version} className="border border-border rounded-xl p-6 bg-surface-2/50">
              <div className="flex items-start gap-4 mb-3">
                <span className="text-[11px] font-bold text-accent bg-accent/10 px-2 py-0.5 rounded">
                  {r.version}
                </span>
                <span className="text-xs text-muted">{r.date}</span>
              </div>
              <h2 className="text-xl font-bold text-text mb-3">
                {locale === "ar" ? r.titleAr : r.titleEn}
              </h2>
              <ul className="space-y-1.5 text-sm text-muted">
                {(locale === "ar" ? r.highlightsAr : r.highlightsEn).map((h, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
