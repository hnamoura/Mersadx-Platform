"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { PanelLeft, TrendingUp, Layout, Grid2X2, BarChart3 } from "lucide-react";

export const MobileNav: React.FC = () => {
  const { tx } = useLocale();
  const pathname = usePathname();
  const navCls = (href: string) =>
    `flex flex-col items-center gap-1 ${pathname === href ? "text-accent" : "text-muted hover:text-text"}`;
  return (
    <nav className="h-14 border-t border-border liquid-glass flex items-center justify-around px-2 md:hidden shrink-0 sticky bottom-0 z-30">
      <Link href="/chart" className={navCls("/chart")} aria-label={tx("الشارت", "Chart")}>
        <PanelLeft className="w-5 h-5" />
        <span className="text-[10px]">{tx("الشارت", "Chart")}</span>
      </Link>
      <Link href="/markets" className={navCls("/markets")} aria-label={tx("الأسواق", "Markets")}>
        <TrendingUp className="w-5 h-5" />
        <span className="text-[10px]">{tx("الأسواق", "Markets")}</span>
      </Link>
      <Link href="/screener" className={navCls("/screener")} aria-label={tx("الفرص", "Screener")}>
        <Layout className="w-5 h-5" />
        <span className="text-[10px]">{tx("الفرص", "Screener")}</span>
      </Link>
      <Link href="/heatmap" className={navCls("/heatmap")} aria-label={tx("الحرارة", "Heatmap")}>
        <Grid2X2 className="w-5 h-5" />
        <span className="text-[10px]">{tx("الحرارة", "Heatmap")}</span>
      </Link>
      <Link href="/ai" className={navCls("/ai")} aria-label={tx("الذكاء", "AI")}>
        <BarChart3 className="w-5 h-5" />
        <span className="text-[10px]">{tx("الذكاء", "AI")}</span>
      </Link>
    </nav>
  );
};
