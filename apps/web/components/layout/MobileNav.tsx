"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { usePwaInstall } from "@/lib/pwa-install";
import { useIsMobileLandscape } from "@/lib/mobile-chart-ux";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import {
  List,
  SlidersHorizontal,
  PenTool,
  Bell,
  Menu,
  CandlestickChart,
  Sparkles,
  TrendingUp,
  Layout,
  Grid2X2,
  Store,
  Code2,
  Trophy,
  BookOpen,
  User,
  Lock,
  Wallet,
  Lightbulb,
  Zap,
  Calendar,
  Calculator,
  Download,
  Share,
} from "lucide-react";

const MobileDrawToolsSheet = dynamic(
  () => import("@/components/chart/MobileDrawToolsSheet").then((m) => m.MobileDrawToolsSheet),
  { ssr: false }
);

export const MobileNav: React.FC = () => {
  const { dir, tx } = useLocale();
  const {
    canPromptInstall,
    isIosSafari,
    isInstalled,
    promptInstall,
    setIosGuideOpen,
  } = usePwaInstall();
  const pathname = usePathname();
  const router = useRouter();
  const isLandscape = useIsMobileLandscape();
  const {
    profile,
    setAuthModalOpen,
    setProfileModalOpen,
    mobileSimpleMode,
    setMobileSimpleMode,
    mobileWatchlistOpen,
    setMobileWatchlistOpen,
    mobileDrawSheetOpen,
    setMobileDrawSheetOpen,
    setMobileDateRangeOpen,
    setIndicatorsModalOpen,
    setAlertsModalOpen,
    activeIndicators,
    selectedTool,
    alerts,
  } = useChartStore();
  const [moreOpen, setMoreOpen] = React.useState(false);
  const onChartRoute = pathname === "/chart";
  const activeAlertsCount = alerts.filter((a) => a.active).length;

  const handleWatchlistTap = () => {
    if (onChartRoute) {
      setMobileWatchlistOpen(!mobileWatchlistOpen);
    } else {
      router.push("/chart?panel=watchlist");
    }
  };

  const handleIndicatorsTap = () => {
    if (onChartRoute) {
      setIndicatorsModalOpen(true);
    } else {
      router.push("/chart?open=indicators");
    }
  };

  const handleDrawTap = () => {
    if (onChartRoute) {
      setMobileDrawSheetOpen(!mobileDrawSheetOpen);
    } else {
      router.push("/chart?open=draw");
    }
  };

  const handleAlertsTap = () => {
    if (onChartRoute) {
      setAlertsModalOpen(true);
    } else {
      router.push("/chart?open=alerts");
    }
  };

  if (isLandscape && onChartRoute) {
    return (
      <>
        {mobileDrawSheetOpen && <MobileDrawToolsSheet />}
      </>
    );
  }

  const tabBtnCls = (active: boolean) =>
    `relative flex-1 min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 transition-colors ${
      active ? "text-accent bg-accent/10" : "text-muted hover:text-text"
    }`;

  return (
    <>
      {mobileDrawSheetOpen && <MobileDrawToolsSheet />}

      <MobileBottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={tx("المزيد والأدوات", "More & Workspace")}
        testId="mobile-more-sheet"
        dir={dir}
      >
        <div className="p-4 space-y-4 text-xs">
          {/* Quick Access to Chart & AI */}
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/chart"
              onClick={() => setMoreOpen(false)}
              className={`min-h-11 px-3 rounded-xl border flex items-center justify-center gap-2 font-semibold ${
                onChartRoute
                  ? "border-accent bg-accent text-white"
                  : "border-border bg-surface-2 text-text"
              }`}
            >
              <CandlestickChart className="w-4 h-4" />
              <span>{tx("الشارت", "Chart")}</span>
            </Link>
            <Link
              href="/ai"
              onClick={() => setMoreOpen(false)}
              className={`min-h-11 px-3 rounded-xl border flex items-center justify-center gap-2 font-semibold ${
                pathname === "/ai"
                  ? "border-accent bg-accent text-white"
                  : "border-accent/40 bg-accent/10 text-accent"
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>{tx("الذكاء AI", "AI Copilot")}</span>
            </Link>
          </div>

          {/* 1-Tap Simple vs Advanced Mobile Mode Toggle */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-surface-2/70">
            <div className="min-w-0">
              <div className="font-semibold text-text flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>{tx("وضع الهاتف", "Mobile Mode")}</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {mobileSimpleMode
                  ? tx("وضع بسيط وسريع — الأدوات الأساسية فقط", "Simple fast mode — essential tools")
                  : tx("وضع متقدم — كل أدوات التحليل والرسم", "Advanced mode — full pro tools")}
              </div>
            </div>
            <button
              type="button"
              data-testid="mobile-mode-toggle"
              onClick={() => setMobileSimpleMode(!mobileSimpleMode)}
              className={`min-h-11 px-3.5 rounded-xl border font-semibold shrink-0 transition-colors ${
                mobileSimpleMode
                  ? "border-border bg-surface text-text hover:border-accent"
                  : "border-accent bg-accent text-white"
              }`}
              aria-pressed={!mobileSimpleMode}
            >
              {mobileSimpleMode ? tx("ترقية لمتقدم", "Advanced") : tx("وضع بسيط", "Simple")}
            </button>
          </div>

          {onChartRoute && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setMobileDateRangeOpen(true);
                }}
                className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
              >
                <Calendar className="w-4 h-4 text-accent" />
                <span>{tx("نطاق التاريخ", "Date Range")}</span>
              </button>
              <Link
                href="/chart/script"
                onClick={() => setMoreOpen(false)}
                className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
              >
                <Code2 className="w-4 h-4 text-accent" />
                <span>{tx("استوديو السكربت", "Script Studio")}</span>
              </Link>
            </div>
          )}

          {/* Platform Modules Grid */}
          <div className="grid grid-cols-3 gap-2">
            <Link
              href="/markets"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <TrendingUp className="w-4 h-4 text-up shrink-0" />
              <span className="truncate">{tx("الأسواق", "Markets")}</span>
            </Link>
            <Link
              href="/screener"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Layout className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{tx("الفرص", "Screener")}</span>
            </Link>
            <Link
              href="/heatmap"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Grid2X2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{tx("الحرارة", "Heatmap")}</span>
            </Link>
            <Link
              href="/portfolio"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Wallet className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{tx("المحفظة", "Portfolio")}</span>
            </Link>
            <Link
              href="/store"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Store className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{tx("المتجر", "Store")}</span>
            </Link>
            <Link
              href="/ideas"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Lightbulb className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{tx("الأفكار", "Ideas")}</span>
            </Link>
            <Link
              href="/tools"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <Calculator className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{tx("الحاسبات", "Tools")}</span>
            </Link>
            <Link
              href="/journal"
              onClick={() => setMoreOpen(false)}
              className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
            >
              <BookOpen className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{tx("السجل", "Journal")}</span>
            </Link>
            {!mobileSimpleMode && (
              <>
                <Link
                  href="/live"
                  onClick={() => setMoreOpen(false)}
                  className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
                >
                  <TrendingUp className="w-4 h-4 text-up shrink-0" />
                  <span className="truncate">{tx("بث مباشر", "Live")}</span>
                </Link>
                <Link
                  href="/library"
                  onClick={() => setMoreOpen(false)}
                  className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
                >
                  <BookOpen className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="truncate">{tx("المكتبة", "Library")}</span>
                </Link>
                <Link
                  href="/challenges"
                  onClick={() => setMoreOpen(false)}
                  className="min-h-11 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border bg-surface text-text"
                >
                  <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">{tx("التحديات", "Challenges")}</span>
                </Link>
              </>
            )}
          </div>

          {/* PWA Install CTA */}
          {!isInstalled && (canPromptInstall || isIosSafari) && (
            <button
              type="button"
              data-testid="mobile-nav-pwa-install"
              onClick={() => {
                setMoreOpen(false);
                if (canPromptInstall) {
                  void promptInstall();
                } else {
                  setIosGuideOpen(true);
                }
              }}
              className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl glass-chip-active font-semibold"
            >
              {canPromptInstall ? <Download className="w-4 h-4" /> : <Share className="w-4 h-4" />}
              <span>
                {canPromptInstall
                  ? tx("تثبيت تطبيق مرصاد X", "Install MersadX App")
                  : tx("إضافة إلى الشاشة الرئيسية (iOS)", "Add to Home Screen (iOS)")}
              </span>
            </button>
          )}

          {/* Account Button */}
          <div>
            {profile ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setProfileModalOpen(true);
                }}
                className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 text-accent font-semibold"
              >
                <User className="w-4 h-4" />
                <span>{profile.display_name || profile.username || tx("حسابي", "Account")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setAuthModalOpen(true);
                }}
                className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl bg-accent text-white font-semibold"
              >
                <Lock className="w-4 h-4" />
                <span>{tx("تسجيل الدخول", "Sign In")}</span>
              </button>
            )}
          </div>
        </div>
      </MobileBottomSheet>

      <nav
        data-testid="mobile-bottom-nav"
        aria-label={tx("التنقل السريع للهاتف", "Mobile bottom navigation")}
        className="md:hidden shrink-0 sticky bottom-0 z-30 border-t border-border glass-bar px-1.5 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] flex items-center justify-around gap-1"
      >
        <button
          type="button"
          onClick={handleWatchlistTap}
          className={tabBtnCls(mobileWatchlistOpen)}
          aria-label={tx("المراقبة", "Watchlist")}
        >
          <List className="w-5 h-5" />
          <span className="text-[11px] leading-tight">{tx("المراقبة", "Watchlist")}</span>
        </button>

        <button
          type="button"
          onClick={handleIndicatorsTap}
          className={tabBtnCls(false)}
          aria-label={tx("المؤشرات", "Indicators")}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span className="text-[11px] leading-tight">{tx("المؤشرات", "Indicators")}</span>
          {activeIndicators.length > 0 && (
            <span className="absolute top-1 end-2 min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[10px] font-mono leading-none flex items-center justify-center">
              {activeIndicators.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleDrawTap}
          className={tabBtnCls(Boolean(selectedTool) || mobileDrawSheetOpen)}
          aria-label={tx("رسم", "Draw")}
        >
          <PenTool className="w-5 h-5" />
          <span className="text-[11px] leading-tight">{tx("رسم", "Draw")}</span>
        </button>

        <button
          type="button"
          onClick={handleAlertsTap}
          className={tabBtnCls(false)}
          aria-label={tx("التنبيهات", "Alerts")}
        >
          <Bell className="w-5 h-5" />
          <span className="text-[11px] leading-tight">{tx("التنبيهات", "Alerts")}</span>
          {activeAlertsCount > 0 && (
            <span className="absolute top-1 end-2 min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[10px] font-mono leading-none flex items-center justify-center">
              {activeAlertsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={tabBtnCls(moreOpen)}
          aria-label={tx("المزيد", "More")}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[11px] leading-tight">{tx("المزيد", "More")}</span>
        </button>
      </nav>
    </>
  );
};
