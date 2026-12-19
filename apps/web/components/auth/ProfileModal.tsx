"use client";

import * as React from "react";
import Link from "next/link";
import {
  X,
  User,
  AtSign,
  Globe,
  BarChart2,
  KeyRound,
  Copy,
  Check,
  LogOut,
  Crown,
  Sparkles,
  Loader2,
  Bell,
  Lock,
} from "lucide-react";
import { getSupabaseClient, type Profile } from "@/lib/supabase";
import { TIMEZONE_OPTIONS, type ChartType, type TimeZoneOption, useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { SecurityMfaPanel } from "@/components/auth/SecurityMfaPanel";

interface InviteCodeRow {
  code: string;
  max_uses: number;
  used_count: number;
  created_at: string;
}

const DEFAULT_CHART_OPTIONS: Array<{ id: ChartType; ar: string; en: string }> = [
  { id: "candles", ar: "شموع يابانية", en: "Candles" },
  { id: "hollow-candles", ar: "شموع مفرغة", en: "Hollow Candles" },
  { id: "heikin-ashi", ar: "هايكين آشي", en: "Heikin Ashi" },
  { id: "ohlc", ar: "أعمدة OHLC", en: "OHLC Bars" },
  { id: "area", ar: "مساحة", en: "Area" },
  { id: "line", ar: "خط", en: "Line" },
];

export function ProfileModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { tx } = useLocale();
  const { profile, setProfile, signOut, setTimeZone, setChartType } = useChartStore();

  const [displayName, setDisplayName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [timezoneVal, setTimezoneVal] = React.useState<TimeZoneOption>("UTC");
  const [defaultChartType, setDefaultChartType] = React.useState<ChartType>("candles");
  const [telegramChatId, setTelegramChatId] = React.useState("");
  const [notificationEmail, setNotificationEmail] = React.useState("");
  const [pushSubscribed, setPushSubscribed] = React.useState(false);
  const [pushBusy, setPushBusy] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [invites, setInvites] = React.useState<InviteCodeRow[]>([]);
  const [generatingInvite, setGeneratingInvite] = React.useState(false);
  const [copiedCode, setCopiedCode] = React.useState<string | null>(null);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changingPass, setChangingPass] = React.useState(false);

  React.useEffect(() => {
    if (!open || !profile) return;
    setDisplayName(profile.display_name || "");
    setUsername(profile.username || "");
    setBio(profile.bio || "");
    setTelegramChatId(profile.telegram_chat_id || "");
    setNotificationEmail(profile.notification_email || "");
    setPushSubscribed(Boolean(profile.push_subscription_json && (profile.push_subscription_json as any).endpoint));
    setTimezoneVal((profile.timezone as TimeZoneOption) || "UTC");
    setDefaultChartType((profile.default_chart_type as ChartType) || "candles");
    setStatusMsg(null);
    setErrorMsg(null);

    const sb = getSupabaseClient();
    if (!sb) return;
    void sb
      .from("invite_codes")
      .select("code, max_uses, used_count, created_at")
      .eq("creator_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (Array.isArray(data)) setInvites(data as InviteCodeRow[]);
      });
  }, [open, profile]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !profile) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const sb = getSupabaseClient();
    if (!sb) return;
    const normalizedHandle = username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "");
    if (normalizedHandle && normalizedHandle.length < 3) {
      setErrorMsg(tx("اسم المستخدم يجب أن لا يقل عن 3 أحرف", "Username must be at least 3 characters"));
      return;
    }

    setSaving(true);
    try {
      const updates: Record<string, any> = {
        display_name: displayName.trim() || profile.display_name,
        username: normalizedHandle || null,
        bio: bio.trim() || null,
        timezone: timezoneVal,
        default_chart_type: defaultChartType,
        telegram_chat_id: telegramChatId.trim() || null,
        notification_email: notificationEmail.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await sb
        .from("profiles")
        .update(updates)
        .eq("id", profile.id)
        .select("*")
        .single();
      if (error) throw error;
      if (data) {
        setProfile(data as Profile);
      } else {
        setProfile({ ...profile, ...updates });
      }
      setTimeZone(timezoneVal);
      setChartType(defaultChartType);
      setStatusMsg(tx("تم حفظ إعدادات الحساب والمزامنة.", "Profile settings saved and synced."));
    } catch (err: any) {
      setErrorMsg(err?.message || tx("تعذر حفظ البيانات (قد يكون اسم المستخدم محجوزاً).", "Failed to save profile."));
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateInvite = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const sb = getSupabaseClient();
    if (!sb) return;
    setGeneratingInvite(true);
    try {
      const { data, error } = await sb.rpc("create_user_invite_code", { p_max_uses: 5 });
      if (error) throw error;
      const code = String(data);
      setInvites((prev) => [
        { code, max_uses: 5, used_count: 0, created_at: new Date().toISOString() },
        ...prev,
      ]);
      setProfile({ ...profile, invite_quota: Math.max(0, (profile.invite_quota ?? 1) - 1) });
      setStatusMsg(tx(`تم إنشاء كود الدعوة: ${code}`, `Generated invite code: ${code}`));
    } catch (err: any) {
      setErrorMsg(err?.message || tx("تعذر إنشاء كود دعوة.", "Could not create invite code."));
    } finally {
      setGeneratingInvite(false);
    }
  };

  const handleToggleWebPush = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const sb = getSupabaseClient();
    if (!sb || !profile) return;
    if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) {
      setErrorMsg(tx("المتصفح لا يدعم إشعارات الويب.", "Browser does not support Web Push notifications."));
      return;
    }
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) await sub.unsubscribe();
        await sb.from("profiles").update({ push_subscription_json: null }).eq("id", profile.id);
        setProfile({ ...profile, push_subscription_json: null });
        setPushSubscribed(false);
        setStatusMsg(tx("تم تعطيل إشعارات الدفع.", "Web Push notifications disabled."));
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setErrorMsg(tx("تم رفض إذن الإشعارات من المتصفح.", "Browser notification permission denied."));
        return;
      }
      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        setErrorMsg(tx("مفتاح VAPID غير مضبوط في إعدادات الخادم.", "Web Push VAPID public key is not configured."));
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const pad = "=".repeat((4 - (vapidKey.length % 4)) % 4);
      const b64 = (vapidKey + pad).replace(/-/g, "+").replace(/_/g, "/");
      const rawData = window.atob(b64);
      const appServerKey = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; i++) appServerKey[i] = rawData.charCodeAt(i);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appServerKey });
      const subJson = sub.toJSON() as Record<string, any>;
      await sb.from("profiles").update({ push_subscription_json: subJson }).eq("id", profile.id);
      setProfile({ ...profile, push_subscription_json: subJson });
      setPushSubscribed(true);
      setStatusMsg(tx("تم تفعيل إشعارات المتصفح الفورية.", "Web Push notifications enabled."));
    } catch (err: any) {
      setErrorMsg(err?.message || tx("تعذر ضبط إشعارات الدفع.", "Failed to configure Web Push."));
    } finally {
      setPushBusy(false);
    }
  };

  const handleCopyInvite = (code: string) => {
    try {
      const link = `${window.location.origin}/intro?invite=${encodeURIComponent(code)}`;
      void navigator.clipboard?.writeText(link);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleChangePassword = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const sb = getSupabaseClient();
    if (!sb) return;
    if (newPassword.length < 6) {
      setErrorMsg(tx("كلمة المرور يجب أن لا تقل عن 6 أحرف", "Password must be at least 6 characters"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(tx("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    setChangingPass(true);
    try {
      const { error } = await sb.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      setStatusMsg(tx("تم تحديث كلمة المرور بنجاح.", "Password updated successfully."));
    } catch (err: any) {
      setErrorMsg(err?.message || tx("تعذر تحديث كلمة المرور", "Failed to update password"));
    } finally {
      setChangingPass(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-surface-2 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-accent/15 text-accent border border-accent/30 flex items-center justify-center font-bold text-sm uppercase">
              {(profile.display_name || "M").slice(0, 2)}
            </div>
            <div>
              <h2 className="text-sm font-bold text-text">
                {profile.display_name || tx("حساب المتداول", "Trader Account")}
              </h2>
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent/15 text-accent font-semibold uppercase">
                  <Crown className="w-3 h-3" />
                  {profile.plan_tier || "free"}
                </span>
                {profile.username && <span>@{profile.username}</span>}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-surface-3 text-muted hover:text-text"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-muted mb-1">
                <User className="w-3.5 h-3.5" />
                <span>{tx("الاسم الظاهر", "Display Name")}</span>
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-muted mb-1">
                <AtSign className="w-3.5 h-3.5" />
                <span>{tx("اسم المستخدم", "Username")}</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="trader_handle"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent font-mono"
              />
            </div>
          </div>

          <div>
            <label className="text-muted block mb-1">{tx("نبذة قصيرة", "Bio")}</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder={tx("أسلوب التداول، الأسواق المفضلة...", "Trading style, favorite markets...")}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-muted mb-1">
                <Globe className="w-3.5 h-3.5" />
                <span>{tx("التوقيت الافتراضي", "Default Timezone")}</span>
              </label>
              <select
                value={timezoneVal}
                onChange={(e) => setTimezoneVal(e.target.value as TimeZoneOption)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.id} value={tz.id}>
                    {tx(tz.ar, tz.en)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1 text-muted mb-1">
                <BarChart2 className="w-3.5 h-3.5" />
                <span>{tx("نوع الشارت الافتراضي", "Default Chart Type")}</span>
              </label>
              <select
                value={defaultChartType}
                onChange={(e) => setDefaultChartType(e.target.value as ChartType)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
              >
                {DEFAULT_CHART_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {tx(opt.ar, opt.en)}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center justify-between text-muted mb-1">
                <span>{tx("معرّف تيليجرام للتنبيهات 24/7", "Telegram Chat ID (24/7 Alerts)")}</span>
                <span className="text-xs font-mono text-accent">@userinfobot</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="e.g. 123456789"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text font-mono outline-none focus:border-accent"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center justify-between text-muted mb-1">
                <span>{tx("بريد إشعارات التنبيهات 24/7", "24/7 Alerts Notification Email")}</span>
                <span className="text-xs text-muted">{tx("اختياري — بديل لبريد الحساب", "Optional override")}</span>
              </label>
              <input
                type="email"
                dir="ltr"
                value={notificationEmail}
                onChange={(e) => setNotificationEmail(e.target.value)}
                placeholder="alerts@example.com"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text outline-none focus:border-accent"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2">
              <div className="flex items-center gap-2">
                <Bell className={`w-4 h-4 ${pushSubscribed ? "text-up" : "text-muted"}`} />
                <div>
                  <div className="text-xs font-medium text-text">
                    {tx("إشعارات الدفع الفورية (Web Push)", "Instant Browser Web Push")}
                  </div>
                  <div className="text-xs text-muted">
                    {pushSubscribed
                      ? tx("مفعّل على هذا الجهاز", "Active on this browser")
                      : tx("استلم التنبيهات حتى عند إغلاق المنصة", "Receive alerts even when tabs are closed")}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={pushBusy}
                onClick={handleToggleWebPush}
                className={`px-3 py-1 rounded-md border text-xs font-medium transition-colors ${
                  pushSubscribed
                    ? "border-down/40 bg-down/10 text-down hover:bg-down/20"
                    : "border-accent/50 bg-accent/15 text-accent hover:bg-accent/25"
                }`}
              >
                {pushBusy ? "..." : pushSubscribed ? tx("إيقاف", "Disable") : tx("تفعيل", "Enable")}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-down/30 bg-down/10 px-3 py-2 text-down">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-lg border border-up/30 bg-up/10 px-3 py-2 text-up">
              {statusMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Link
              href="/plans"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {tx("ترقية الباقة وإدارة المزايا", "Manage Plan & Limits")}
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-accent text-white font-semibold hover:bg-accent/90 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {tx("حفظ التغييرات", "Save Changes")}
            </button>
          </div>

          <SecurityMfaPanel />

          <div className="border-t border-border pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-text">
              <Lock className="w-3.5 h-3.5 text-accent" />
              <span>{tx("تغيير كلمة المرور", "Change Password")}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                dir="ltr"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={tx("كلمة المرور الجديدة", "New password")}
                className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-text outline-none focus:border-accent"
              />
              <input
                type="password"
                dir="ltr"
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={tx("تأكيد كلمة المرور", "Confirm password")}
                className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-text outline-none focus:border-accent"
              />
            </div>
            <button
              type="button"
              disabled={changingPass || !newPassword || !confirmPassword}
              onClick={handleChangePassword}
              className="px-3 py-1.5 rounded border border-border bg-surface text-text font-medium hover:border-accent disabled:opacity-40"
            >
              {changingPass
                ? tx("جارٍ التحديث…", "Updating…")
                : tx("تحديث كلمة المرور", "Update Password")}
            </button>
          </div>

          <SecurityMfaPanel />

          <div className="border-t border-border pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-text">
                <KeyRound className="w-3.5 h-3.5 text-accent" />
                <span>{tx("أكواد الدعوة", "Invite Codes")}</span>
                <span className="text-xs text-muted">
                  ({tx("متاح", "Left")}: {profile.invite_quota ?? 0})
                </span>
              </div>
              <button
                type="button"
                disabled={generatingInvite || (profile.invite_quota ?? 0) <= 0}
                onClick={handleGenerateInvite}
                className="px-2.5 py-1 rounded border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40"
              >
                {generatingInvite
                  ? tx("جارٍ الإنشاء...", "Creating...")
                  : tx("+ إنشاء كود", "+ Create Invite")}
              </button>
            </div>

            {invites.length > 0 ? (
              <div className="space-y-1.5 max-h-28 overflow-y-auto">
                {invites.map((inv) => (
                  <div
                    key={inv.code}
                    className="flex items-center justify-between rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs"
                  >
                    <span className="text-text">{inv.code}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-muted">
                        {inv.used_count}/{inv.max_uses}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv.code)}
                        className="text-accent hover:underline inline-flex items-center gap-0.5"
                      >
                        {copiedCode === inv.code ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-muted">
                {tx("لم تقم بإنشاء أكواد دعوة بعد.", "No personal invite codes generated yet.")}
              </div>
            )}
          </div>
        </form>

        <div className="px-5 py-3 border-t border-border bg-surface flex items-center justify-between">
          <span className="text-xs text-muted">
            {tx(`المعرف: ${profile.id.slice(0, 8)}...`, `ID: ${profile.id.slice(0, 8)}...`)}
          </span>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-down/30 bg-down/10 text-down text-xs font-semibold hover:bg-down/20"
          >
            <LogOut className="w-3.5 h-3.5" />
            {tx("تسجيل الخروج", "Sign Out")}
          </button>
        </div>
      </div>
    </div>
  );
}
