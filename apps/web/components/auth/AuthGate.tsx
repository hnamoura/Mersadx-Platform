"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { isSupabaseConfigured, getSupabaseClient } from "@/lib/supabase";
import { getApiBaseUrl, validateNextPath } from "@/lib/api";
import { useSiteConfig } from "@/lib/site-config";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { AuthModal } from "@/components/auth/AuthModal";
import { ProfileModal } from "@/components/auth/ProfileModal";
import { AlertsChecker } from "@/components/chart/AlertsChecker";
const SymbolSearchModal = dynamic(
  () => import("@/components/chart/SymbolSearchModal").then((m) => m.SymbolSearchModal),
  { ssr: false }
);
import {
  Ban,
  Clock,
  KeyRound,
  Loader2,
  LogOut,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from "lucide-react";

export function isPublicRoute(pathname: string | null): boolean {
  if (!pathname) return true;
  const p = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return (
    p === "/" ||
    p === "/intro" ||
    p === "/features" ||
    p === "/plans" ||
    p === "/docs" ||
    p === "/changelog" ||
    p === "/support" ||
    p === "/privacy" ||
    p === "/terms" ||
    p === "/auth/callback"
  );
}

export function isAdminRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function getDisabledModuleKey(pathname: string | null): string | null {
  if (!pathname) return null;
  if (pathname === "/ai" || pathname.startsWith("/ai/")) return "ai";
  if (pathname === "/store" || pathname.startsWith("/store/")) return "store";
  if (pathname === "/challenges" || pathname.startsWith("/challenges/")) return "challenges";
  if (pathname === "/live" || pathname.startsWith("/live/")) return "live";
  return null;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { tx, locale } = useLocale();
  const { siteConfig, siteConfigLoading } = useSiteConfig();
  const {
    profile,
    setProfile,
    authLoading,
    authModalOpen,
    authModalMode,
    setAuthModalOpen,
    profileModalOpen,
    setProfileModalOpen,
    signOut,
    refreshProfile,
    symbolSearchOpen,
    setSymbolSearchOpen,
  } = useChartStore();

  // Global Ctrl/Cmd+K command palette on every route (the chart terminal binds its own shortcut)
  React.useEffect(() => {
    if ((pathname ?? "").startsWith("/chart")) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSymbolSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, setSymbolSearchOpen]);

  const [inviteInput, setInviteInput] = React.useState("");
  const [inviteSubmitting, setInviteSubmitting] = React.useState(false);
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [dismissedAnnouncement, setDismissedAnnouncement] = React.useState(false);

  const configured = isSupabaseConfigured();
  const publicRoute = isPublicRoute(pathname);
  const adminRoute = isAdminRoute(pathname);
  const requiresAuth =
    configured &&
    !publicRoute &&
    !adminRoute &&
    siteConfig.require_auth_for_app &&
    !siteConfig.allow_guest_demo;

  React.useEffect(() => {
    if (!configured || publicRoute || adminRoute) return;
    if (authLoading || siteConfigLoading) return;
    if (!requiresAuth || profile) return;

    const search = typeof window !== "undefined" ? window.location.search : "";
    const fullTarget = validateNextPath(`${pathname || "/chart"}${search || ""}`, "/chart");
    try {
      sessionStorage.setItem("mersadx:nextPath", fullTarget);
    } catch {
      // ignore
    }
    router.replace(`/intro?next=${encodeURIComponent(fullTarget)}`);
  }, [
    configured,
    publicRoute,
    adminRoute,
    authLoading,
    siteConfigLoading,
    requiresAuth,
    profile,
    pathname,
    router,
  ]);

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    const code = inviteInput.trim().toUpperCase();
    if (!code) return;
    const sb = getSupabaseClient();
    if (!sb) return;
    setInviteSubmitting(true);
    try {
      const { data: sessionData } = await sb.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error(tx("الجلسة غير صالحة، أعد تسجيل الدخول", "Session expired; please sign in again"));
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/auth/redeem-invite`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.detail || tx("كود الدعوة غير صالح أو مستنفد", "Invite code invalid or exhausted"));
      }
      if (data?.profile) {
        setProfile(data.profile);
      } else {
        await refreshProfile();
      }
    } catch (err: any) {
      setInviteError(err?.message || tx("تعذر تفعيل كود الدعوة", "Could not redeem invite code"));
    } finally {
      setInviteSubmitting(false);
    }
  };

  const renderModals = () => (
    <>
      {authModalOpen && (
        <AuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={(p) => {
            setProfile(p);
            setAuthModalOpen(false);
          }}
        />
      )}
      {profileModalOpen && (
        <ProfileModal open={profileModalOpen} onClose={() => setProfileModalOpen(false)} />
      )}
      {symbolSearchOpen && <SymbolSearchModal />}
    </>
  );

  const annText =
    locale === "ar"
      ? siteConfig.announcement_ar || siteConfig.announcement_en
      : siteConfig.announcement_en || siteConfig.announcement_ar;

  const announcementBanner =
    siteConfig.announcement_enabled && annText && !dismissedAnnouncement ? (
      <div
        className={`w-full px-4 py-1.5 text-xs flex items-center justify-center gap-2 border-b ${
          siteConfig.announcement_type === "danger"
            ? "bg-down/15 border-down/30 text-down"
            : siteConfig.announcement_type === "warning"
              ? "bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300"
              : siteConfig.announcement_type === "success"
                ? "bg-up/15 border-up/30 text-up"
                : "bg-accent/15 border-accent/30 text-accent"
        }`}
      >
        <Megaphone className="w-3.5 h-3.5 shrink-0" />
        <span className="font-medium text-center">{annText}</span>
        <button
          type="button"
          onClick={() => setDismissedAnnouncement(true)}
          className="ms-2 text-xs opacity-75 hover:opacity-100 underline"
        >
          {tx("إخفاء", "Dismiss")}
        </button>
      </div>
    ) : null;

  // Offline / unconfigured test & local mode bypasses gating cleanly
  if (!configured) {
    return (
      <>
        {announcementBanner}
        {renderModals()}
        {children}
      </>
    );
  }

  // Maintenance lock (applies to protected app routes for non-admins)
  if (!publicRoute && !adminRoute && siteConfig.maintenance_mode && profile?.role !== "admin") {
    return (
      <>
        {renderModals()}
        <div className="min-h-dvh bg-surface text-text flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-surface-2 p-6 text-center space-y-4 shadow-xl">
            <Wrench className="w-10 h-10 text-amber-400 mx-auto" />
            <h1 className="text-lg font-bold">{tx("صيانة مؤقتة للمنصة", "Scheduled Maintenance")}</h1>
            <p className="text-xs text-muted leading-relaxed">
              {locale === "ar" ? siteConfig.maintenance_message_ar : siteConfig.maintenance_message_en}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              {!profile ? (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold"
                >
                  {tx("دخول المشرفين", "Admin Sign In")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-xs"
                >
                  {tx("تسجيل الخروج", "Sign Out")}
                </button>
              )}
              <Link href="/support" className="px-4 py-2 rounded-lg border border-border text-xs text-accent">
                {tx("الدعم الفني", "Support")}
              </Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  // Zero-flash loading gate while hydrating auth or site settings on protected app routes
  if (!publicRoute && !adminRoute && (authLoading || siteConfigLoading || (requiresAuth && !profile))) {
    return (
      <>
        {renderModals()}
        <div
          data-testid="auth-gate-loading"
          className="min-h-dvh bg-surface text-text flex flex-col items-center justify-center gap-3 p-4"
        >
          <div className="text-2xl font-extrabold text-accent tracking-tight" dir="ltr">
            MersadX
          </div>
          <Loader2 className="w-5 h-5 animate-spin text-accent" />
          <span className="text-xs text-muted">
            {tx("جاري التحقق من الحساب والصلاحيات…", "Verifying account access…")}
          </span>
        </div>
      </>
    );
  }

  // Account moderation status enforcement on non-public/non-admin routes
  if (!publicRoute && !adminRoute && profile) {
    const st = profile.status || "active";
    if (st === "pending_invite") {
      return (
        <>
          {renderModals()}
          <div className="min-h-dvh bg-surface text-text flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-surface-2 p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-base">
                <KeyRound className="w-5 h-5" />
                <span>{tx("مطلوب كود دعوة لتفعيل حسابك", "Invite Code Required")}</span>
              </div>
              <p className="text-xs text-muted leading-relaxed">
                {tx(
                  "التسجيل في المنصة حالياً بالدعوات الخاصة. أدخل كود الدعوة الخاص بك للمتابعة.",
                  "Platform registration is currently invite-only. Enter your invite code to unlock access."
                )}
              </p>
              <form onSubmit={handleRedeemInvite} className="space-y-3">
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="MX-XXXXXXXX"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-mono uppercase text-text outline-none focus:border-accent"
                />
                {inviteError && (
                  <div className="p-2.5 rounded bg-down/10 border border-down/30 text-xs text-down">
                    {inviteError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={inviteSubmitting || !inviteInput.trim()}
                  className="w-full py-2.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-50"
                >
                  {inviteSubmitting ? tx("جارٍ التحقق…", "Verifying…") : tx("تفعيل الحساب", "Activate Account")}
                </button>
              </form>
              <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                <Link href="/support" className="text-accent hover:underline">
                  {tx("تحتاج مساعدة؟ الدعم الفني", "Need help? Support")}
                </Link>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1 text-down hover:underline"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {tx("خروج", "Sign Out")}
                </button>
              </div>
            </div>
          </div>
        </>
      );
    }

    if (st === "pending") {
      return (
        <>
          {renderModals()}
          <div className="min-h-dvh bg-surface text-text flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-accent/40 bg-surface-2 p-6 text-center space-y-4 shadow-xl">
              <Clock className="w-10 h-10 text-accent mx-auto" />
              <h1 className="text-lg font-bold">
                {tx("حسابك بانتظار موافقة الإدارة", "Account Pending Admin Approval")}
              </h1>
              <p className="text-xs text-muted leading-relaxed">
                {tx(
                  "شكراً لتسجيلك في MersadX. سيقوم فريق الإدارة بمراجعة وتفعيل حسابك قريباً.",
                  "Thanks for registering! An administrator will review and activate your account shortly."
                )}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void refreshProfile()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {tx("تحديث الحالة", "Check Status")}
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-xs"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {tx("تسجيل الخروج", "Sign Out")}
                </button>
                <Link href="/support" className="px-4 py-2 rounded-lg border border-border text-xs text-accent">
                  {tx("الدعم الفني", "Support")}
                </Link>
              </div>
            </div>
          </div>
        </>
      );
    }

    if (st === "suspended" || st === "banned") {
      return (
        <>
          {renderModals()}
          <div className="min-h-dvh bg-surface text-text flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-down/40 bg-surface-2 p-6 text-center space-y-4 shadow-xl">
              <Ban className="w-10 h-10 text-down mx-auto" />
              <h1 className="text-lg font-bold text-down">
                {st === "banned"
                  ? tx("تم حظر هذا الحساب", "Account Banned")
                  : tx("تم إيقاف الحساب مؤقتاً", "Account Temporarily Suspended")}
              </h1>
              {profile.ban_reason && (
                <p className="text-xs text-text bg-down/10 border border-down/30 rounded-lg p-3">
                  {profile.ban_reason}
                </p>
              )}
              {st === "suspended" && profile.suspended_until && (
                <p className="text-xs text-muted font-mono">
                  {tx("حتى:", "Until:")}{" "}
                  {new Date(profile.suspended_until).toLocaleString()}
                </p>
              )}
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-xs font-medium"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {tx("تسجيل الخروج", "Sign Out")}
                </button>
                <Link href="/support" className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold">
                  {tx("التواصل مع الدعم", "Contact Support")}
                </Link>
              </div>
            </div>
          </div>
        </>
      );
    }

    // Per-module feature flag check (admins can still preview)
    const modKey = getDisabledModuleKey(pathname);
    if (modKey && siteConfig.feature_flags_json[modKey] === false && profile.role !== "admin") {
      return (
        <>
          {renderModals()}
          <div className="min-h-dvh bg-surface text-text flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-border bg-surface-2 p-6 text-center space-y-4 shadow-xl">
              <ShieldAlert className="w-10 h-10 text-amber-400 mx-auto" />
              <h1 className="text-lg font-bold">
                {tx("هذه الميزة معطّلة حالياً من الإدارة", "Feature Temporarily Disabled")}
              </h1>
              <Link
                href="/chart"
                className="inline-block px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold"
              >
                {tx("العودة للشارت", "Return to Chart")}
              </Link>
            </div>
          </div>
        </>
      );
    }
  }

  return (
    <>
      {announcementBanner}
      {renderModals()}
      {profile ? <AlertsChecker /> : null}
      {children}
    </>
  );
}
