"use client";

import * as React from "react";
import Link from "next/link";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { BrandLogo } from "@/components/ui/BrandLogo";
import {
  Sun,
  Moon,
  Lock,
  User,
  Menu,
  X,
  ChevronDown,
  Search,
  Wallet,
  Lightbulb,
  LayoutGrid,
  Trophy,
  Store,
  BookOpen,
  Radio,
  FileText,
  Sparkles,
  History,
  Smartphone,
  LifeBuoy,
  Calculator,
} from "lucide-react";

const PRIMARY_NAV = [
  { href: "/intro", ar: "الجولة", en: "Intro" },
  { href: "/markets", ar: "الأسواق", en: "Markets" },
  { href: "/screener", ar: "الفرص", en: "Screener" },
  { href: "/ai", ar: "الذكاء الاصطناعي", en: "AI" },
  { href: "/chart/script", ar: "السكربت", en: "Studio" },
  { href: "/plans", ar: "الباقات", en: "Plans" },
];

const ECOSYSTEM_NAV = [
  { href: "/tools", ar: "الأدوات والحاسبات", en: "Tools & Clock", icon: Calculator },
  { href: "/journal", ar: "سجل الصفقات", en: "Trade Journal", icon: BookOpen },
  { href: "/portfolio", ar: "المحفظة", en: "Portfolio", icon: Wallet },
  { href: "/ideas", ar: "أفكار التداول", en: "Trade Ideas", icon: Lightbulb },
  { href: "/heatmap", ar: "الخريطة الحرارية", en: "Heatmap", icon: LayoutGrid },
  { href: "/challenges", ar: "التحديات", en: "Challenges", icon: Trophy },
  { href: "/store", ar: "المتجر", en: "Store", icon: Store },
  { href: "/library", ar: "المكتبة", en: "Library", icon: BookOpen },
  { href: "/live", ar: "البث المباشر", en: "Live", icon: Radio },
  { href: "/docs", ar: "التوثيق", en: "Docs", icon: FileText },
  { href: "/features", ar: "الميزات", en: "Features", icon: Sparkles },
  { href: "/changelog", ar: "سجل التحديثات", en: "Changelog", icon: History },
  { href: "/app", ar: "تطبيق الويب", en: "App", icon: Smartphone },
  { href: "/support", ar: "الدعم الفني", en: "Support", icon: LifeBuoy },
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
    <header className="sticky top-0 z-50">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-b border-border glass-bar" />
      <nav className="relative h-14">
      <div className="max-w-7xl mx-auto px-4 flex items-center justify-between h-full gap-3">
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
                className={`px-2 xl:px-2.5 py-1.5 rounded-md whitespace-nowrap transition-colors ${
                  active
                    ? "glass-chip-active font-medium"
                    : "border border-transparent hover:text-text hover:bg-white/[0.06]"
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
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md transition-colors ${
                ecoActive || ecoOpen
                  ? "glass-chip-active font-medium"
                  : "border border-transparent hover:text-text hover:bg-white/[0.06]"
              }`}
            >
              <span>{locale === "ar" ? "المزيد" : "Explore"}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${ecoOpen ? "rotate-180" : ""}`} />
            </button>
            {ecoOpen && (
              <div
                role="menu"
                className="absolute top-full end-0 mt-2 w-[360px] rounded-xl glass-floating p-2 grid grid-cols-2 gap-1 z-[80]"
              >
                {ECOSYSTEM_NAV.map((item, idx) => {
                  const active = activePath === item.href;
                  const Icon = item.icon;
                  const spanFull = ECOSYSTEM_NAV.length % 2 === 1 && idx === 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setEcoOpen(false)}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        spanFull
                          ? `col-span-2 border border-border/50 ${
                              theme === "dark" ? "bg-white/[0.04]" : "bg-slate-900/[0.03]"
                            }`
                          : ""
                      } ${
                        active
                          ? "glass-chip-active font-semibold"
                          : theme === "dark"
                            ? "text-slate-100 hover:text-white hover:bg-white/[0.08]"
                            : "text-slate-800 hover:text-slate-950 hover:bg-slate-900/[0.06]"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? "text-accent"
                            : theme === "dark"
                              ? "text-slate-300"
                              : "text-slate-600"
                        }`}
                      />
                      <span className="truncate">{locale === "ar" ? item.ar : item.en}</span>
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
                  ? `px-2.5 py-1.5 rounded-lg bg-amber-500/15 font-medium ${
                      theme === "dark" ? "text-amber-400" : "text-amber-800"
                    }`
                  : `px-2.5 py-1.5 rounded-lg font-medium hover:bg-amber-500/10 transition-colors ${
                      theme === "dark"
                        ? "text-amber-400 hover:text-amber-300"
                        : "text-amber-700 hover:text-amber-800"
                    }`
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
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md glass-chip px-2 py-1 text-xs transition-colors"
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
        <div className="lg:hidden border-b border-border glass-floating px-4 py-3 space-y-3 text-sm z-[70]">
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
                className={`min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-medium flex items-center transition-colors ${
                  theme === "dark"
                    ? "text-amber-400 hover:text-amber-300"
                    : "text-amber-700 hover:text-amber-800"
                }`}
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
