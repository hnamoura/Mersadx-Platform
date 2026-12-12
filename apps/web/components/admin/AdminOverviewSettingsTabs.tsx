"use client";

import * as React from "react";
import {
  Activity,
  Ban,
  Bell,
  Clock,
  Crown,
  FileCode,
  Loader2,
  Radio,
  Save,
  Server,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import type { SiteConfig } from "@/lib/site-config";
import type { AdminApiFn, AdminHealth, AdminStats } from "./types";

export function AdminOverviewTab({
  stats,
  health,
  isAr,
  loadFailed = false,
  onRefresh,
}: {
  stats: AdminStats | null;
  health: AdminHealth | null;
  isAr: boolean;
  loadFailed?: boolean;
  onRefresh: () => void;
}) {
  const kpis = [
    { label: isAr ? "إجمالي المستخدمين" : "Total Users", value: stats?.total_users ?? 0, icon: Users },
    { label: isAr ? "نشطون" : "Active Users", value: stats?.active_users ?? 0, icon: ShieldCheck },
    { label: isAr ? "بانتظار التفعيل / الدعوة" : "Pending / Invite", value: stats?.pending_users ?? 0, icon: Clock },
    { label: isAr ? "محظور / موقوف" : "Banned / Suspended", value: stats?.banned_users ?? 0, icon: Ban },
    {
      label: isAr ? "برو / بريميوم" : "Pro / Premium",
      value: (stats?.plan_breakdown?.pro ?? 0) + (stats?.plan_breakdown?.premium ?? 0),
      icon: Crown,
    },
    { label: isAr ? "تحليلات AI اليوم" : "AI Analyses Today", value: stats?.ai_analyses_today ?? 0, icon: Activity },
    { label: isAr ? "السكربتات (معلقة)" : "Scripts (Pending)", value: `${stats?.total_scripts ?? 0} (${stats?.pending_scripts ?? 0})`, icon: FileCode },
    { label: isAr ? "تذاكر مفتوحة" : "Open Tickets", value: stats?.open_tickets ?? 0, icon: Ticket },
    { label: isAr ? "تنبيهات نشطة" : "Active Alerts", value: stats?.active_alerts ?? 0, icon: Bell },
    { label: isAr ? "إخفاقات تنبيه 24س" : "Failed Alerts 24h", value: stats?.failed_alerts_24h ?? 0, icon: Server },
    { label: isAr ? "غرف بث نشطة" : "Active Live Rooms", value: stats?.active_live_rooms ?? 0, icon: Radio },
    { label: isAr ? "أخطاء 5xx للخادم" : "API 5xx Errors", value: health?.errors_5xx ?? 0, icon: Activity },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-text">
          {isAr ? "ملخص المنصة الفوري" : "Live Platform Telemetry"}
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          className="px-3 py-1.5 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text"
        >
          {isAr ? "تحديث" : "Refresh"}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-border bg-surface-2 p-4 flex flex-col gap-1.5">
            <k.icon className="w-4 h-4 text-accent" />
            {stats === null && !loadFailed ? (
              <div className="h-7 w-16 rounded mx-skeleton" />
            ) : (
              <span dir="ltr" className="text-xl font-bold font-mono text-text">
                {stats === null ? "—" : k.value}
              </span>
            )}
            <span className="text-xs text-muted">{k.label}</span>
          </div>
        ))}
      </div>

      {health && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2 text-xs">
            <div className="font-bold text-text">{isAr ? "حالة الخادم والبيانات" : "Runtime & Feed Status"}</div>
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="text-muted">
                {isAr ? "مدة التشغيل:" : "Uptime:"}{" "}
                <span dir="ltr" className="text-text">{Math.floor(health.uptime_sec / 60)}m</span>
              </div>
              <div className="text-muted">
                {isAr ? "الطلبات:" : "Requests:"}{" "}
                <span dir="ltr" className="text-text">{health.requests_total}</span>
              </div>
              <div className="text-muted">
                {isAr ? "الاستجابة:" : "Latency:"}{" "}
                <span dir="ltr" className="text-text">{health.last_latency_ms}ms</span>
              </div>
              <div className="text-muted">
                Binance Vision:{" "}
                <span className={health.binance_vision_cooldown ? "text-down" : "text-up"}>
                  {health.binance_vision_cooldown
                    ? isAr
                      ? "فترة تهدئة"
                      : "Cooldown"
                    : isAr
                      ? "مستقر"
                      : "Healthy"}
                </span>
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2 text-xs">
            <div className="font-bold text-text">{isAr ? "آخر دورات عامل التنبيهات" : "Recent Alerts Worker Runs"}</div>
            {health.recent_worker_runs.length === 0 ? (
              <div className="text-muted">{isAr ? "لا توجد دورات مسجلة بعد" : "No worker runs recorded yet"}</div>
            ) : (
              <div className="space-y-1 font-mono text-[11px]">
                {health.recent_worker_runs.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 border-b border-border/50 pb-1">
                    <span dir="ltr" className="text-muted">{new Date(r.ran_at).toLocaleTimeString()}</span>
                    <div dir="ltr" className="flex items-center gap-2">
                      <span className="text-text">{isAr ? "فحص" : "eval"}:{r.evaluated}</span>
                      <span className="text-up">{isAr ? "إطلاق" : "trig"}:{r.triggered}</span>
                      <span className={r.errors_count > 0 ? "text-down" : "text-muted"}>
                        {isAr ? "أخطاء" : "err"}:{r.errors_count}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminSettingsTab({
  apiFetch,
  isAr,
  onSaved,
}: {
  apiFetch: AdminApiFn;
  isAr: boolean;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = React.useState<SiteConfig | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    void apiFetch("/site-settings")
      .then((res) => {
        if (active && res?.settings) setForm(res.settings as SiteConfig);
      })
      .catch((e) => {
        if (active) setErr((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/site-settings", {
        method: "PATCH",
        body: JSON.stringify({
          require_auth_for_app: form.require_auth_for_app,
          allow_guest_demo: form.allow_guest_demo,
          require_invite_code: form.require_invite_code,
          approval_required_on_signup: form.approval_required_on_signup,
          maintenance_mode: form.maintenance_mode,
          maintenance_message_ar: form.maintenance_message_ar,
          maintenance_message_en: form.maintenance_message_en,
          announcement_enabled: form.announcement_enabled,
          announcement_type: form.announcement_type,
          announcement_ar: form.announcement_ar,
          announcement_en: form.announcement_en,
          ai_limits_json: form.ai_limits_json,
          feature_flags_json: form.feature_flags_json,
        }),
      });
      await onSaved();
      setMsg(isAr ? "تم حفظ إعدادات الموقع وتطبيقها فوراً." : "Site settings saved and live immediately.");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex items-center justify-center py-12 text-muted">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl text-xs">
      <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
        <h3 className="font-bold text-sm text-text">
          {isAr ? "بوابة التسجيل والدخول" : "Registration & Access Gate"}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              key: "require_auth_for_app" as const,
              ar: "إلزام تسجيل الدخول لدخول المنصة",
              en: "Require Sign-In for All App Routes",
            },
            {
              key: "allow_guest_demo" as const,
              ar: "السماح بتجربة الشارت كضيف في /intro",
              en: "Allow Guest Chart Demo on /intro",
            },
            {
              key: "require_invite_code" as const,
              ar: "التسجيل بكود دعوة فقط (البريد + جوجل)",
              en: "Invite-Only Registration (Email + OAuth)",
            },
            {
              key: "approval_required_on_signup" as const,
              ar: "مراجعة وموافقة الإدارة على الحسابات الجديدة",
              en: "Require Admin Approval for New Signups",
            },
            {
              key: "maintenance_mode" as const,
              ar: "تفعيل وضع الصيانة (توقف المنصة لغير المشرفين)",
              en: "Enable Maintenance Mode",
            },
            {
              key: "announcement_enabled" as const,
              ar: "عرض شريط إعلان عام في أعلى الموقع",
              en: "Show Global Top Announcement Banner",
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 cursor-pointer"
            >
              <span className="font-medium text-text">{isAr ? item.ar : item.en}</span>
              <input
                type="checkbox"
                checked={Boolean(form[item.key])}
                onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                className="w-4 h-4 accent-accent"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
        <h3 className="font-bold text-sm text-text">
          {isAr ? "الإعلان العام ورسالة الصيانة" : "Announcement Banner & Maintenance Text"}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-muted mb-1">{isAr ? "نوع الإعلان" : "Banner Style"}</label>
            <select
              value={form.announcement_type}
              onChange={(e) => setForm({ ...form, announcement_type: e.target.value as any })}
              className="w-full rounded border border-border bg-surface px-2.5 py-2 text-text"
            >
              <option value="info">info</option>
              <option value="success">success</option>
              <option value="warning">warning</option>
              <option value="danger">danger</option>
            </select>
          </div>
          <div>
            <label className="block text-muted mb-1">{isAr ? "نص الإعلان (عربي)" : "Announcement (AR)"}</label>
            <input
              type="text"
              value={form.announcement_ar}
              onChange={(e) => setForm({ ...form, announcement_ar: e.target.value })}
              className="w-full rounded border border-border bg-surface px-2.5 py-2 text-text"
            />
          </div>
          <div>
            <label className="block text-muted mb-1">{isAr ? "نص الإعلان (إنجليزي)" : "Announcement (EN)"}</label>
            <input
              type="text"
              value={form.announcement_en}
              onChange={(e) => setForm({ ...form, announcement_en: e.target.value })}
              className="w-full rounded border border-border bg-surface px-2.5 py-2 text-text"
            />
          </div>
          <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-muted mb-1">{isAr ? "رسالة الصيانة (عربي)" : "Maintenance Message (AR)"}</label>
              <input
                type="text"
                value={form.maintenance_message_ar}
                onChange={(e) => setForm({ ...form, maintenance_message_ar: e.target.value })}
                className="w-full rounded border border-border bg-surface px-2.5 py-2 text-text"
              />
            </div>
            <div>
              <label className="block text-muted mb-1">{isAr ? "رسالة الصيانة (إنجليزي)" : "Maintenance Message (EN)"}</label>
              <input
                type="text"
                value={form.maintenance_message_en}
                onChange={(e) => setForm({ ...form, maintenance_message_en: e.target.value })}
                className="w-full rounded border border-border bg-surface px-2.5 py-2 text-text"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
          <h3 className="font-bold text-sm text-text">
            {isAr ? "حصص AI اليومية حسب الخطة" : "Daily AI Request Quotas"}
          </h3>
          {(["free", "pro", "premium"] as const).map((tier) => (
            <div key={tier} className="flex items-center justify-between gap-3">
              <span className="uppercase font-mono font-semibold text-text">{tier}</span>
              <input
                type="number"
                min={0}
                max={1000000}
                value={form.ai_limits_json?.[tier] ?? 10}
                onChange={(e) =>
                  setForm({
                    ...form,
                    ai_limits_json: {
                      ...form.ai_limits_json,
                      [tier]: Math.max(0, Number(e.target.value || 0)),
                    },
                  })
                }
                className="w-28 rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-text"
              />
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2.5">
          <h3 className="font-bold text-sm text-text">
            {isAr ? "تفعيل الأقسام وبيانات السوق" : "Module & Market API Toggles"}
          </h3>
          {[
            { key: "ai", ar: "قسم AI Copilot", en: "AI Copilot Module" },
            { key: "store", ar: "متجر السكربتات والمحللين", en: "Script Store & Analysts" },
            { key: "challenges", ar: "تحديات التداول", en: "Trading Challenges" },
            { key: "pro_js", ar: "محرر Pro JS WASM", en: "Pro JS (QuickJS-WASM)" },
            { key: "live", ar: "غرف البث المباشر /live", en: "Live Rooms (/live)" },
            { key: "public_market_api", ar: "فتح /api/v1/market للزوار", en: "Allow Public /api/v1/market Access" },
          ].map((flag) => (
            <label key={flag.key} className="flex items-center justify-between cursor-pointer py-1">
              <span className="text-text">{isAr ? flag.ar : flag.en}</span>
              <input
                type="checkbox"
                checked={Boolean(form.feature_flags_json?.[flag.key])}
                onChange={(e) =>
                  setForm({
                    ...form,
                    feature_flags_json: {
                      ...form.feature_flags_json,
                      [flag.key]: e.target.checked,
                    },
                  })
                }
                className="w-4 h-4 accent-accent"
              />
            </label>
          ))}
        </div>
      </div>

      {err && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{err}</div>}
      {msg && <div className="p-2.5 rounded bg-up/10 border border-up/30 text-up">{msg}</div>}

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover disabled:opacity-50"
      >
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        <span>{isAr ? "حفظ الإعدادات" : "Save Settings"}</span>
      </button>
    </form>
  );
}
