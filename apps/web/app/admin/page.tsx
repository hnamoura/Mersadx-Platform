"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { useSiteConfig } from "@/lib/site-config";
import { useChartStore } from "@/lib/store";
import { getApiBaseUrl } from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";
import { MobileNav } from "@/components/layout/MobileNav";
import { Globe, Loader2, Lock, Moon, Shield, Sun } from "lucide-react";
import {
  adminFetchWithToken,
  type AdminHealth,
  type AdminStats,
  type AdminTabKey,
} from "@/components/admin/types";
import { AdminOverviewTab, AdminSettingsTab } from "@/components/admin/AdminOverviewSettingsTabs";
import { AdminInvitesTab, AdminUsersTab } from "@/components/admin/AdminUsersInvitesTabs";
import { AdminChallengesTab, AdminModerationTab } from "@/components/admin/AdminModerationTabs";
import { AdminAlertsTab, AdminTicketsAuditTab } from "@/components/admin/AdminAlertsTicketsTabs";

export default function AdminPage() {
  const router = useRouter();
  const { locale, setLocale, dir, tx } = useLocale();
  const isAr = locale === "ar";
  const { refreshSiteConfig } = useSiteConfig();
  const { setAuthModalOpen, profile: storeProfile, theme, setTheme } = useChartStore();

  const [status, setStatus] = React.useState<"loading" | "unauth" | "forbidden" | "ready">("loading");
  const [tab, setTab] = React.useState<AdminTabKey>("overview");
  const [token, setToken] = React.useState<string | null>(null);
  const [stats, setStats] = React.useState<AdminStats | null>(null);
  const [health, setHealth] = React.useState<AdminHealth | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const verifyAdminSession = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      router.replace("/chart");
      return;
    }
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) {
      setStatus("unauth");
      return;
    }
    try {
      // Authoritative check against FastAPI (triggers ADMIN_EMAILS auto-promotion if matched)
      const meResp = await fetch(`${getApiBaseUrl()}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
      });
      if (!meResp.ok) {
        setStatus(meResp.status === 401 ? "unauth" : "forbidden");
        return;
      }
      const meJson = await meResp.json();
      if (meJson?.profile?.role !== "admin") {
        setStatus("forbidden");
        return;
      }
      setToken(session.access_token);
      setStatus("ready");
    } catch {
      setStatus("forbidden");
    }
  }, [router]);

  React.useEffect(() => {
    void verifyAdminSession();
  }, [verifyAdminSession, storeProfile]);

  const apiFetch = React.useCallback(
    async (path: string, init?: RequestInit) => {
      if (!token) throw new Error("No admin token");
      return adminFetchWithToken(token, path, init);
    },
    [token]
  );

  const loadOverview = React.useCallback(async () => {
    try {
      const [sData, hData] = await Promise.all([apiFetch("/stats"), apiFetch("/health")]);
      setStats(sData);
      setHealth(hData);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apiFetch]);

  React.useEffect(() => {
    if (status === "ready") {
      void loadOverview();
    }
  }, [status, loadOverview]);

  if (status === "loading") {
    return (
      <div className="flex h-dvh items-center justify-center bg-surface text-muted">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (status === "unauth") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-surface text-text p-4 gap-4 text-center">
        <Shield className="w-10 h-10 text-accent" />
        <h1 className="text-lg font-bold">{tx("تسجيل دخول المشرف مطلوب", "Admin Sign-In Required")}</h1>
        <p className="text-xs text-muted max-w-sm">
          {tx("يرجى تسجيل الدخول بحساب مشرف للوصول إلى لوحة تحكم المنصة.", "Sign in with an administrator account to access the control center.")}
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-white text-xs font-semibold"
        >
          <Lock className="w-3.5 h-3.5" />
          {tx("تسجيل الدخول", "Sign In")}
        </button>
      </div>
    );
  }

  if (status === "forbidden") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-surface text-text p-4 gap-3 text-center">
        <Shield className="w-10 h-10 text-down" />
        <h1 className="text-lg font-bold text-down">{tx("غير مصرح بالدخول", "Admin Access Forbidden")}</h1>
        <button
          type="button"
          onClick={() => router.replace("/intro")}
          className="px-4 py-2 rounded-lg border border-border bg-surface-2 text-xs"
        >
          {tx("العودة للمنصة", "Return")}
        </button>
      </div>
    );
  }

  const tabs: { key: AdminTabKey; label: string }[] = [
    { key: "overview", label: isAr ? "1. النظرة العامة" : "1. Overview" },
    { key: "settings", label: isAr ? "2. البوابة والإعدادات" : "2. Access & Settings" },
    { key: "users", label: isAr ? "3. المستخدمون" : "3. Users" },
    { key: "invites", label: isAr ? "4. الدعوات" : "4. Invites" },
    { key: "moderation", label: isAr ? "5. السكربتات والتوقعات" : "5. Scripts & Reviews" },
    { key: "challenges", label: isAr ? "6. التحديات" : "6. Challenges" },
    { key: "alerts", label: isAr ? "7. التنبيهات 24/7" : "7. Alerts Health" },
    { key: "tickets", label: isAr ? "8. التذاكر والسجل" : "8. Tickets & Audit" },
  ];

  return (
    <div className="flex h-dvh flex-col bg-surface text-text" dir={dir}>
      <header className="h-12 border-b border-border liquid-glass flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
          <Shield className="w-4 h-4" />
          <span className="text-sm">{isAr ? "مركز تحكم MersadX" : "MersadX Control Center"}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLocale(isAr ? "en" : "ar")}
            className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
            title={isAr ? "English" : "العربية"}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isAr ? "EN" : "عربي"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => router.push("/chart")}
            className="rounded border border-border bg-surface px-3 py-1 text-xs text-muted hover:text-text transition-colors"
          >
            {isAr ? "العودة للرسم" : "Back to Chart"}
          </button>
        </div>
      </header>

      <div className="flex gap-1 px-4 py-2 border-b border-border shrink-0 overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
              tab === t.key
                ? "bg-accent/10 text-accent border border-accent"
                : "bg-surface-2 text-muted border border-transparent hover:text-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mx-4 mt-3 p-2 rounded bg-down/10 border border-down/30 text-xs text-down">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {tab === "overview" && (
          <AdminOverviewTab stats={stats} health={health} isAr={isAr} loadFailed={Boolean(error)} onRefresh={() => void loadOverview()} />
        )}
        {tab === "settings" && (
          <AdminSettingsTab apiFetch={apiFetch} isAr={isAr} onSaved={refreshSiteConfig} />
        )}
        {tab === "users" && (
          <AdminUsersTab apiFetch={apiFetch} isAr={isAr} onStatsChanged={() => void loadOverview()} />
        )}
        {tab === "invites" && <AdminInvitesTab apiFetch={apiFetch} isAr={isAr} />}
        {tab === "moderation" && (
          <AdminModerationTab apiFetch={apiFetch} isAr={isAr} onStatsChanged={() => void loadOverview()} />
        )}
        {tab === "challenges" && <AdminChallengesTab apiFetch={apiFetch} isAr={isAr} />}
        {tab === "alerts" && (
          <AdminAlertsTab apiFetch={apiFetch} isAr={isAr} onStatsChanged={() => void loadOverview()} />
        )}
        {tab === "tickets" && (
          <AdminTicketsAuditTab apiFetch={apiFetch} isAr={isAr} onStatsChanged={() => void loadOverview()} />
        )}
      </div>
      <MobileNav />
    </div>
  );
}
