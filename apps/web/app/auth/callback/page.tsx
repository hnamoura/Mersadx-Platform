"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, ensureUserProfile } from "@/lib/supabase";
import { getApiBaseUrl, validateNextPath } from "@/lib/api";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { CheckCircle2, Loader2, Lock } from "lucide-react";

export default function AuthCallbackPage() {
  const router = useRouter();
  const { setProfile } = useChartStore();
  const { tx } = useLocale();
  const [error, setError] = React.useState<string | null>(null);
  const [recoveryMode, setRecoveryMode] = React.useState(false);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [savingPassword, setSavingPassword] = React.useState(false);
  const [recoveryDone, setRecoveryDone] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) {
      router.replace("/chart");
      return;
    }

    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (active && event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
      }
    });

    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        const isRecovery =
          params.get("type") === "recovery" || hashParams.get("type") === "recovery";
        if (isRecovery && active) {
          setRecoveryMode(true);
        }

        const code = params.get("code");
        if (code) {
          const { error: exchErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exchErr) throw exchErr;
        }

        if (isRecovery) {
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (data.session?.user) {
          let prof = await ensureUserProfile(supabase, data.session.user);
          if (prof?.status === "pending_invite") {
            try {
              const pendingInvite = localStorage.getItem("mersadx:pendingInviteCode")?.trim();
              if (pendingInvite && data.session.access_token) {
                const invResp = await fetch(`${getApiBaseUrl()}/api/v1/auth/redeem-invite`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${data.session.access_token}`,
                  },
                  body: JSON.stringify({ code: pendingInvite }),
                });
                if (invResp.ok) {
                  const invJson = await invResp.json();
                  if (invJson?.profile) {
                    prof = invJson.profile;
                  }
                  localStorage.removeItem("mersadx:pendingInviteCode");
                }
              }
            } catch {
              // pending_invite gate in AuthGate handles retry cleanly
            }
          }
          if (active && prof) {
            setProfile(prof);
          }
        }

        let target = "/chart";
        try {
          const queryNext = params.get("next");
          const storedNext = sessionStorage.getItem("mersadx:nextPath");
          target = validateNextPath(queryNext || storedNext, "/chart");
          sessionStorage.removeItem("mersadx:nextPath");
        } catch {
          target = "/chart";
        }

        if (active && !isRecovery) {
          router.replace(target);
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || "Authentication callback failed");
        }
      }
    })();

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [router, setProfile]);

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const supabase = getSupabaseClient();
    if (!supabase) return;
    if (newPassword.length < 6) {
      setError(tx("كلمة المرور يجب أن لا تقل عن 6 أحرف", "Password must be at least 6 characters"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(tx("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    setSavingPassword(true);
    try {
      const { error: updErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updErr) throw updErr;
      setRecoveryDone(true);
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        const prof = await ensureUserProfile(supabase, data.session.user);
        if (prof) setProfile(prof);
      }
      setTimeout(() => {
        router.replace("/chart");
      }, 1200);
    } catch (err: any) {
      setError(err?.message || tx("تعذر تحديث كلمة المرور", "Failed to reset password"));
    } finally {
      setSavingPassword(false);
    }
  };

  if (recoveryMode) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-surface text-text p-4">
        <div className="w-full max-w-md rounded-2xl border border-border bg-surface-2 p-6 space-y-4 shadow-xl">
          <div className="flex items-center gap-2 text-accent font-bold text-base">
            <Lock className="w-4 h-4" />
            <span>{tx("تعيين كلمة مرور جديدة", "Set New Password")}</span>
          </div>
          {recoveryDone ? (
            <div className="p-3 rounded-lg bg-up/10 border border-up/30 text-up text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {tx("تم تحديث كلمة المرور! جاري نقلك للمنصة…", "Password updated! Redirecting to terminal…")}
              </span>
            </div>
          ) : (
            <form onSubmit={handleSetNewPassword} className="space-y-3">
              <div>
                <label className="text-xs text-muted block mb-1">
                  {tx("كلمة المرور الجديدة", "New Password")}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="text-xs text-muted block mb-1">
                  {tx("تأكيد كلمة المرور", "Confirm New Password")}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  minLength={6}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
                />
              </div>
              {error && (
                <div className="p-2.5 rounded bg-down/10 border border-down/30 text-xs text-down">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={savingPassword}
                className="w-full py-2.5 rounded-lg bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50"
              >
                {savingPassword ? tx("جارٍ الحفظ…", "Saving…") : tx("حفظ كلمة المرور", "Save Password")}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col items-center justify-center bg-surface text-text gap-3">
      {error ? (
        <div className="p-4 rounded-xl border border-down/30 bg-down/10 text-sm text-down max-w-md text-center">
          <p className="mb-3">{error}</p>
          <button
            onClick={() => router.replace("/intro")}
            className="px-4 py-1.5 rounded bg-accent text-white text-xs font-medium"
          >
            {tx("العودة للرئيسية", "Back to Intro")}
          </button>
        </div>
      ) : (
        <>
          <Loader2 className="w-6 h-6 animate-spin text-accent" />
          <span className="text-sm text-muted">
            {tx("جاري إتمام تسجيل الدخول…", "Completing sign-in…")}
          </span>
        </>
      )}
    </div>
  );
}
