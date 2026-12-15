"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import {
  PanelLeft,
  TrendingUp,
  Layout,
  Grid2X2,
  BarChart3,
  Menu,
  X,
  Store,
  Code2,
  Trophy,
  BookOpen,
  User,
  Lock,
  Wallet,
  Lightbulb,
} from "lucide-react";

export const MobileNav: React.FC = () => {
  const { tx } = useLocale();
  const pathname = usePathname();
  const { profile, setAuthModalOpen, setProfileModalOpen } = useChartStore();
  const [moreOpen, setMoreOpen] = React.useState(false);

  React.useEffect(() => {
    if (!moreOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [moreOpen]);

  const navCls = (href: string) =>
    `flex flex-col items-center gap-1 ${pathname === href ? "text-accent" : "text-muted hover:text-text"}`;

  return (
    <>
      {moreOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMoreOpen(false)}
          />
          <div className="md:hidden fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 border-t border-border bg-surface-2/95 backdrop-blur p-4 space-y-3 shadow-2xl">
          <div className="flex items-center justify-between text-xs font-semibold text-text">
            <span>{tx("أدوات وصفحات المنصة", "Platform Modules")}</span>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              className="p-1 rounded border border-border text-muted"
              aria-label={tx("إغلاق القائمة", "Close menu")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <Link href="/chart/script" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <Code2 className="w-3.5 h-3.5 text-accent" />
              <span>{tx("السكربت", "Studio")}</span>
            </Link>
            <Link href="/store" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <Store className="w-3.5 h-3.5 text-accent" />
              <span>{tx("المتجر", "Store")}</span>
            </Link>
            <Link href="/challenges" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>{tx("التحديات", "Challenges")}</span>
            </Link>
            <Link href="/library" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
              <span>{tx("المكتبة", "Library")}</span>
            </Link>
            <Link href="/live" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <TrendingUp className="w-3.5 h-3.5 text-up" />
              <span>{tx("بث مباشر", "Live")}</span>
            </Link>
            <Link href="/portfolio" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <Wallet className="w-3.5 h-3.5 text-primary" />
              <span>{tx("المحفظة", "Portfolio")}</span>
            </Link>
            <Link href="/ideas" onClick={() => setMoreOpen(false)} className="flex items-center gap-1.5 p-2 rounded border border-border bg-surface text-text">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
              <span>{tx("الأفكار", "Ideas")}</span>
            </Link>
            {profile ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setProfileModalOpen(true);
                }}
                className="flex items-center gap-1.5 p-2 rounded border border-accent/40 bg-accent/10 text-accent font-medium"
              >
                <User className="w-3.5 h-3.5" />
                <span>{tx("حسابي", "Account")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setAuthModalOpen(true);
                }}
                className="flex items-center gap-1.5 p-2 rounded bg-accent text-white font-medium"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{tx("دخول", "Sign In")}</span>
              </button>
            )}
          </div>
        </div>
        </>
      )}

      <nav className="min-h-14 pb-[env(safe-area-inset-bottom)] border-t border-border liquid-glass flex items-center justify-around px-2 md:hidden shrink-0 sticky bottom-0 z-30">
        <Link href="/chart" className={navCls("/chart")} aria-label={tx("الشارت", "Chart")}>
          <PanelLeft className="w-5 h-5" />
          <span className="text-xs">{tx("الشارت", "Chart")}</span>
        </Link>
        <Link href="/markets" className={navCls("/markets")} aria-label={tx("الأسواق", "Markets")}>
          <TrendingUp className="w-5 h-5" />
          <span className="text-xs">{tx("الأسواق", "Markets")}</span>
        </Link>
        <Link href="/screener" className={navCls("/screener")} aria-label={tx("الفرص", "Screener")}>
          <Layout className="w-5 h-5" />
          <span className="text-xs">{tx("الفرص", "Screener")}</span>
        </Link>
        <Link href="/heatmap" className={navCls("/heatmap")} aria-label={tx("الحرارة", "Heatmap")}>
          <Grid2X2 className="w-5 h-5" />
          <span className="text-xs">{tx("الحرارة", "Heatmap")}</span>
        </Link>
        <Link href="/ai" className={navCls("/ai")} aria-label={tx("الذكاء", "AI")}>
          <BarChart3 className="w-5 h-5" />
          <span className="text-xs">{tx("الذكاء", "AI")}</span>
        </Link>
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className="flex flex-col items-center gap-1 text-muted hover:text-text"
          aria-label={tx("المزيد", "More")}
        >
          <Menu className="w-5 h-5" />
          <span className="text-xs">{tx("المزيد", "More")}</span>
        </button>
      </nav>
    </>
  );
};
