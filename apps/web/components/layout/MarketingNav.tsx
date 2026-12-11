"use client";

import * as React from "react";
import Link from "next/link";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { AuthModal } from "@/components/auth/AuthModal";
import { ProfileModal } from "@/components/auth/ProfileModal";
import { Sun, Moon, Lock, User, Menu, X } from "lucide-react";

const NAV_ITEMS = [
  { href: "/intro", ar: "الجولة", en: "Intro" },
  { href: "/markets", ar: "الأسواق", en: "Markets" },
  { href: "/screener", ar: "الفرص", en: "Screener" },
  { href: "/heatmap", ar: "الحرارة", en: "Heatmap" },
  { href: "/ai", ar: "الذكاء الاصطناعي", en: "AI" },
  { href: "/challenges", ar: "التحديات", en: "Challenges" },
  { href: "/store", ar: "المتجر", en: "Store" },
  { href: "/library", ar: "المكتبة", en: "Library" },
  { href: "/docs", ar: "التوثيق", en: "Docs" },
  { href: "/features", ar: "الميزات", en: "Features" },
  { href: "/plans", ar: "الباقات", en: "Plans" },
  { href: "/live", ar: "مباشر", en: "Live" },
  { href: "/app", ar: "التطبيق", en: "App" },
  { href: "/changelog", ar: "الجديد", en: "Changelog" },
];

export function MarketingNav({ activePath = "/" }: { activePath?: string }) {
  const {
    theme,
    setTheme,
    profile,
    setProfile,
    authModalOpen,
    setAuthModalOpen,
    profileModalOpen,
    setProfileModalOpen,
  } = useChartStore();
  const { locale, setLocale } = useLocale();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <>
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(p) => {
          setProfile(p);
          setAuthModalOpen(false);
        }}
      />
      <ProfileModal open={profileModalOpen} onClose={() => setProfileModalOpen(false)} />
      <nav className="h-16 border-b liquid-glass sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 flex items-center justify-between h-full gap-4">
          <Link
            href="/"
            className="flex items-center font-bold tracking-tight text-accent shrink-0"
          >
            <span dir="ltr" className="inline-flex items-baseline">
              <span className="text-2xl">M</span>
              <span className="text-sm">ersadX</span>
            </span>
          </Link>

          <div className="hidden lg:flex items-center gap-3.5 text-xs xl:text-sm text-muted">
            {NAV_ITEMS.map((item) => {
              const active = activePath === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={
                    active ? "text-accent font-medium" : "hover:text-text transition-colors"
                  }
                >
                  {locale === "ar" ? item.ar : item.en}
                </Link>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
              className="rounded border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
              aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            >
              {locale === "ar" ? "EN" : "AR"}
            </button>

            {profile ? (
              <button
                onClick={() => setProfileModalOpen(true)}
                className="hidden sm:flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text hover:border-accent transition-colors"
                aria-label={locale === "ar" ? "إعدادات الحساب" : "Profile Settings"}
              >
                <span className="max-w-24 truncate text-text">
                  {profile.display_name || "Account"}
                </span>
                <User className="w-3.5 h-3.5 text-accent" />
              </button>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="hidden sm:flex items-center gap-1 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
                aria-label="Sign In"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{locale === "ar" ? "دخول" : "Sign In"}</span>
              </button>
            )}

            <Link
              href="/chart"
              className="px-3 py-1.5 rounded border border-accent text-accent text-xs font-medium hover:bg-accent/10 transition-colors"
            >
              {locale === "ar" ? "الرسوم البيانية" : "Chart"}
            </Link>

            <button
              onClick={() => setMobileOpen((p) => !p)}
              className="lg:hidden rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-b border-border bg-surface px-4 py-3 flex flex-wrap gap-3 text-sm">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={
                  activePath === item.href
                    ? "text-accent font-medium"
                    : "text-muted hover:text-text"
                }
              >
                {locale === "ar" ? item.ar : item.en}
              </Link>
            ))}
          </div>
        )}
      </nav>
    </>
  );
}
