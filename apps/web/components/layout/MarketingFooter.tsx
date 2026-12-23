"use client";

import Link from "next/link";
import { useLocale } from "@/lib/locale";

export function MarketingFooter() {
  const { tx } = useLocale();

  return (
    <footer className="border-t border-border/60 glass-bar">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span dir="ltr" className="font-mono">
          © {new Date().getFullYear()} MersadX
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/features" className="hover:text-text transition-colors">
            {tx("الميزات", "Features")}
          </Link>
          <Link href="/tools" className="hover:text-text transition-colors">
            {tx("الأدوات", "Tools")}
          </Link>
          <Link href="/journal" className="hover:text-text transition-colors">
            {tx("دفتر الصفقات", "Journal")}
          </Link>
          <Link href="/docs" className="hover:text-text transition-colors">
            {tx("التوثيق", "Docs")}
          </Link>
          <Link href="/plans" className="hover:text-text transition-colors">
            {tx("الباقات", "Plans")}
          </Link>
          <Link href="/changelog" className="hover:text-text transition-colors">
            {tx("سجل التحديثات", "Changelog")}
          </Link>
          <Link href="/support" className="hover:text-text transition-colors">
            {tx("الدعم", "Support")}
          </Link>
          <Link href="/privacy" className="hover:text-text transition-colors">
            {tx("الخصوصية", "Privacy")}
          </Link>
          <Link href="/terms" className="hover:text-text transition-colors">
            {tx("الشروط", "Terms")}
          </Link>
        </div>
      </div>
    </footer>
  );
}
