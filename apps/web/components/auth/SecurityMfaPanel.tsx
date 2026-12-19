"use client";

import * as React from "react";
import { Check, Copy, Loader2, LogOut, ShieldCheck, ShieldOff } from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";
import { useLocale } from "@/lib/locale";

interface TotpFactor {
  id: string;
  friendly_name?: string | null;
  status: string;
}

export function SecurityMfaPanel() {
  const { tx } = useLocale();
  const [factors, setFactors] = React.useState<TotpFactor[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [signingOutOthers, setSigningOutOthers] = React.useState(false);
  const [enrollData, setEnrollData] = React.useState<{
    id: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [code, setCode] = React.useState("");
  const [copiedSecret, setCopiedSecret] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadFactors = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb?.auth?.mfa?.listFactors) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error: listErr } = await sb.auth.mfa.listFactors();
      if (listErr) throw listErr;
      setFactors((data?.totp ?? []) as TotpFactor[]);
    } catch (err: any) {
      setError(err?.message || tx("تعذر تحميل حالة التحقق بخطوتين", "Failed to load 2FA status"));
    } finally {
      setLoading(false);
    }
  }, [tx]);

  React.useEffect(() => {
    void loadFactors();
  }, [loadFactors]);

  const verifiedFactor = factors.find((f) => f.status === "verified");

  const handleEnroll = async () => {
    const sb = getSupabaseClient();
    if (!sb?.auth?.mfa?.enroll) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      // Remove any stale unverified factor before enrolling a fresh one
      const stale = factors.filter((f) => f.status !== "verified");
      for (const f of stale) {
        await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
      }
      const { data, error: enrollErr } = await sb.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "MersadX",
      });
      if (enrollErr || !data?.id || !data?.totp) {
        throw enrollErr || new Error(tx("تعذر بدء التفعيل", "Failed to start enrollment"));
      }
      setEnrollData({
        id: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode("");
    } catch (err: any) {
      setError(err?.message || tx("تعذر تفعيل التحقق بخطوتين", "Failed to enable 2FA"));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    const sb = getSupabaseClient();
    if (!sb?.auth?.mfa?.challengeAndVerify || !enrollData) return;
    const cleanCode = code.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setError(tx("أدخل رمز التحقق المكون من 6 أرقام", "Enter a valid 6-digit code"));
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const { error: verifyErr } = await sb.auth.mfa.challengeAndVerify({
        factorId: enrollData.id,
        code: cleanCode,
      });
      if (verifyErr) throw verifyErr;
      setEnrollData(null);
      setCode("");
      setNotice(tx("تم تفعيل التحقق بخطوتين (TOTP) بنجاح.", "Two-factor authentication (TOTP) enabled."));
      await loadFactors();
    } catch (err: any) {
      setError(err?.message || tx("رمز التحقق غير صحيح", "Invalid verification code"));
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    const sb = getSupabaseClient();
    if (!sb?.auth?.mfa?.unenroll || !verifiedFactor) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const { error: unenrollErr } = await sb.auth.mfa.unenroll({
        factorId: verifiedFactor.id,
      });
      if (unenrollErr) throw unenrollErr;
      setNotice(tx("تم إيقاف التحقق بخطوتين.", "Two-factor authentication disabled."));
      await loadFactors();
    } catch (err: any) {
      setError(err?.message || tx("تعذر إيقاف التحقق بخطوتين", "Failed to disable 2FA"));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOutOthers = async () => {
    const sb = getSupabaseClient();
    if (!sb?.auth?.signOut) return;
    setError(null);
    setNotice(null);
    setSigningOutOthers(true);
    try {
      const { error: outErr } = await sb.auth.signOut({ scope: "others" });
      if (outErr) throw outErr;
      setNotice(
        tx(
          "تم تسجيل الخروج من جميع الأجهزة الأخرى.",
          "Signed out of all other devices."
        )
      );
    } catch (err: any) {
      setError(err?.message || tx("تعذر إنهاء الجلسات الأخرى", "Failed to revoke other sessions"));
    } finally {
      setSigningOutOthers(false);
    }
  };

  const handleCopySecret = async () => {
    if (!enrollData?.secret) return;
    try {
      await navigator.clipboard.writeText(enrollData.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // clipboard optional
    }
  };

  return (
    <div className="border-t border-border pt-4 space-y-2.5" data-testid="security-mfa-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-text">
          {verifiedFactor ? (
            <ShieldCheck className="w-3.5 h-3.5 text-up" />
          ) : (
            <ShieldOff className="w-3.5 h-3.5 text-muted" />
          )}
          <span>{tx("الأمان والتحقق بخطوتين (2FA)", "Security & 2FA (TOTP)")}</span>
        </div>
        <span
          className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
            verifiedFactor ? "bg-up/15 text-up" : "bg-surface text-muted border border-border"
          }`}
        >
          {loading
            ? tx("...", "...")
            : verifiedFactor
              ? tx("مفعّل", "Enabled")
              : tx("غير مفعّل", "Disabled")}
        </span>
      </div>

      {error && (
        <div className="rounded border border-down/40 bg-down/10 px-2.5 py-1.5 text-down text-xs">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded border border-up/40 bg-up/10 px-2.5 py-1.5 text-up text-xs">
          {notice}
        </div>
      )}

      {!loading && verifiedFactor && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2">
          <span className="text-muted text-xs">
            {tx(
              "حسابك محمي بتطبيق المصادقة (TOTP).",
              "Your account is protected with an authenticator app (TOTP)."
            )}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDisable()}
            className="shrink-0 px-2.5 py-1 rounded border border-down/40 bg-down/10 text-down text-xs font-medium hover:bg-down/20 disabled:opacity-40"
          >
            {busy ? tx("جارٍ الإيقاف…", "Disabling…") : tx("إيقاف 2FA", "Disable 2FA")}
          </button>
        </div>
      )}

      {!loading && !verifiedFactor && !enrollData && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2">
          <span className="text-muted text-xs">
            {tx(
              "أضف طبقة حماية مجانية باستخدام تطبيق مصادقة.",
              "Add free two-factor protection with an authenticator app."
            )}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnroll()}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded border border-accent/40 bg-accent/10 text-accent text-xs font-medium hover:bg-accent/20 disabled:opacity-40"
          >
            {busy && <Loader2 className="w-3 h-3 animate-spin" />}
            {tx("تفعيل 2FA", "Enable 2FA")}
          </button>
        </div>
      )}

      {enrollData && (
        <div className="rounded-lg border border-accent/40 bg-surface p-3 space-y-2.5">
          <div className="text-xs text-muted">
            {tx(
              "امسح رمز QR بتطبيق المصادقة ثم أدخل الرمز المكون من 6 أرقام:",
              "Scan the QR code in your authenticator app, then enter the 6-digit code:"
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-3">
            {/* Supabase returns an inline SVG data URI */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={enrollData.qrCode}
              alt={tx("رمز QR للتحقق بخطوتين", "2FA TOTP QR code")}
              className="w-28 h-28 rounded-lg bg-white p-1 border border-border shrink-0"
            />
            <div className="flex-1 w-full space-y-2">
              <div className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2 py-1 font-mono text-[11px]">
                <span dir="ltr" className="truncate text-text flex-1">
                  {enrollData.secret}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopySecret()}
                  className="text-accent hover:underline shrink-0"
                  aria-label={tx("نسخ المفتاح السري", "Copy secret key")}
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  aria-label={tx("رمز التحقق من 6 أرقام", "6-digit verification code")}
                  className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-xs text-text outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleVerify()}
                  className="px-3 py-1.5 rounded bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-40"
                >
                  {busy ? tx("جارٍ التحقق…", "Verifying…") : tx("تأكيد", "Verify")}
                </button>
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setEnrollData(null);
                setCode("");
                setError(null);
              }}
              className="text-xs text-muted hover:text-text"
            >
              {tx("إلغاء", "Cancel")}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2">
        <span className="text-muted text-xs">
          {tx("إنهاء الجلسات على الأجهزة الأخرى", "Revoke sessions on other devices")}
        </span>
        <button
          type="button"
          disabled={signingOutOthers}
          onClick={() => void handleSignOutOthers()}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-surface-2 text-muted hover:text-down text-xs font-medium disabled:opacity-40"
        >
          <LogOut className="w-3 h-3" />
          {signingOutOthers
            ? tx("جارٍ الإنهاء…", "Revoking…")
            : tx("إخراج الأجهزة الأخرى", "Sign Out Others")}
        </button>
      </div>
    </div>
  );
}
