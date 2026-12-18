"use client";

import * as React from "react";
import Link from "next/link";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { Sun, Moon, Lock, User, Menu, X, ChevronDown, Search } from "lucide-react";

const PRIMARY_NAV = [
  { href: "/intro", ar: "الجولة", en: "Intro" },
  { href: "/markets", ar: "الأسواق", en: "Markets" },
  { href: "/screener", ar: "الفرص", en: "Screener" },
  { href: "/ai", ar: "الذكاء الاصطناعي", en: "AI" },
  { href: "/chart/script", ar: "السكربت", en: "Studio" },
  { href: "/plans", ar: "الباقات", en: "Plans" },
];

const ECOSYSTEM_NAV = [
  { href: "/portfolio", ar: "المحفظة", en: "Portfolio" },
  { href: "/ideas", ar: "أفكار التداول", en: "Trade Ideas" },
  { href: "/heatmap", ar: "الخريطة الحرارية", en: "Heatmap" },
  { href: "/challenges", ar: "التحديات", en: "Challenges" },
  { href: "/store", ar: "المتجر", en: "Store" },
  { href: "/library", ar: "المكتبة", en: "Library" },
  { href: "/live", ar: "البث المباشر", en: "Live" },
  { href: "/docs", ar: "التوثيق", en: "Docs" },
  { href: "/features", ar: "الميزات", en: "Features" },
  { href: "/changelog", ar: "سجل التحديثات", en: "Changelog" },
  { href: "/app", ar: "تطبيق الويب", en: "App" },
  { href: "/support", ar: "الدعم الفني", en: "Support" },
];

const ALL_NAV_ITEMS = [...PRIMARY_NAV, ...ECOSYSTEM_NAV];

export function MarketingNav({ activePath = "/" }: { activePath?: string }) {
  const {
    theme,
    setTheme,
    profile,
    setAuthModalOpen,
    setProfileModalOpen,
    setSymbolSearchOpen,
  } = useChartStore();
  const { locale, setLocale } = useLocale();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [ecoOpen, setEcoOpen] = React.useState(false);
  const ecoRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!ecoOpen && !mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEcoOpen(false);
        setMobileOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (ecoOpen && ecoRef.current && !ecoRef.current.contains(e.target as Node)) {
        setEcoOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [ecoOpen, mobileOpen]);

  const ecoActive = ECOSYSTEM_NAV.some((item) => item.href === activePath);

  return (
    <header className="sticky top-0 z-50 relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-b border-border liquid-glass" />
      <nav className="relative h-14">
      <div className="max-w-7xl mx-auto px-4 flex items-center justify-between h-full gap-3 overflow-x-clip">
        <Link href="/" className="shrink-0">
          <BrandLogo />
        </Link>

        <div className="hidden lg:flex items-center gap-0.5 xl:gap-1 text-xs xl:text-sm text-muted min-w-0">
          {PRIMARY_NAV.map((item) => {
            const active = activePath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-2 xl:px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-colors ${
                  active
                    ? "bg-accent/15 text-accent font-medium"
                    : "hover:text-text hover:bg-surface-2/60"
                }`}
              >
                {locale === "ar" ? item.ar : item.en}
              </Link>
            );
          })}

          <div ref={ecoRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={ecoOpen}
              onClick={() => setEcoOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors ${
                ecoActive || ecoOpen
                  ? "bg-accent/15 text-accent font-medium"
                  : "hover:text-text hover:bg-surface-2/60"
              }`}
            >
              <span>{locale === "ar" ? "المزيد" : "Explore"}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${ecoOpen ? "rotate-180" : ""}`} />
            </button>
            {ecoOpen && (
              <div className="absolute top-full start-0 mt-2 w-56 rounded-xl border border-border liquid-panel p-1.5 grid grid-cols-1 gap-0.5 z-50 shadow-2xl">
                {ECOSYSTEM_NAV.map((item) => {
                  const active = activePath === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setEcoOpen(false)}
                      className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                        active
                          ? "bg-accent/15 text-accent font-semibold"
                          : "text-muted hover:text-text hover:bg-surface-2"
                      }`}
                    >
                      {locale === "ar" ? item.ar : item.en}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {profile?.role === "admin" && (
            <Link
              href="/admin"
              className={
                activePath === "/admin"
                  ? "px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-400 font-medium"
                  : "px-2.5 py-1.5 rounded-lg text-amber-400 hover:bg-amber-500/10 transition-colors"
              }
            >
              {locale === "ar" ? "الإدارة" : "Admin"}
            </Link>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSymbolSearchOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-2/80 px-2 py-1 text-xs text-muted hover:text-text hover:border-accent transition-colors"
            aria-label={locale === "ar" ? "بحث (Ctrl+K)" : "Search (Ctrl+K)"}
            title="Ctrl+K"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{locale === "ar" ? "بحث" : "Search"}</span>
            <kbd dir="ltr" className="font-mono text-xs opacity-70">⌘K</kbd>
          </button>
          <button
            type="button"
            onClick={() => setSymbolSearchOpen(true)}
            className="sm:hidden rounded-lg p-1.5 text-muted hover:text-text hover:bg-surface-2 transition-colors"
            aria-label={locale === "ar" ? "بحث" : "Search"}
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded-lg p-1.5 text-muted hover:text-text hover:bg-surface-2 transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded-lg px-2 py-1 text-xs font-medium text-muted hover:text-text hover:bg-surface-2 transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>

          {profile ? (
            <button
              onClick={() => setProfileModalOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2/80 px-2.5 py-1 text-xs text-muted hover:text-text hover:border-accent transition-colors"
              aria-label={locale === "ar" ? "إعدادات الحساب" : "Profile Settings"}
            >
              <span className="max-w-20 sm:max-w-24 truncate text-text">
                {profile.display_name || "Account"}
              </span>
              <User className="w-3.5 h-3.5 text-accent" />
            </button>
          ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex items-center gap-1 rounded-lg border border-border bg-surface-2/80 px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
                aria-label={locale === "ar" ? "تسجيل الدخول" : "Sign In"}
              >
              <Lock className="w-3.5 h-3.5" />
              <span>{locale === "ar" ? "دخول" : "Sign In"}</span>
            </button>
          )}

          <Link
            href="/chart"
            className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors shadow-sm shadow-accent/25"
          >
            {locale === "ar" ? "الشارت" : "Chart"}
          </Link>

          <button
            onClick={() => setMobileOpen((p) => !p)}
            className="lg:hidden rounded-lg p-1.5 text-muted hover:text-text hover:bg-surface-2"
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-b border-border bg-surface px-4 py-3 space-y-3 text-sm">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ALL_NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs flex items-center transition-colors ${
                  activePath === item.href
                    ? "border-accent/40 bg-accent/10 text-accent font-medium"
                    : "border-border/60 bg-surface-2/50 text-muted hover:text-text"
                }`}
              >
                {locale === "ar" ? item.ar : item.en}
              </Link>
            ))}
            {profile?.role === "admin" && (
              <Link
                href="/admin"
                onClick={() => setMobileOpen(false)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs font-medium flex items-center transition-colors"
              >
                {locale === "ar" ? "لوحة الإدارة" : "Admin"}
              </Link>
            )}
          </div>
          <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
            {profile ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setProfileModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-border bg-surface-2 text-xs text-text"
              >
                <User className="w-3.5 h-3.5 text-accent" />
                <span>{profile.display_name || (locale === "ar" ? "حسابي" : "My Account")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-accent text-white text-xs font-medium"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{locale === "ar" ? "تسجيل الدخول / حساب جديد" : "Sign In / Create Account"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </nav>
    </header>
  );
}
