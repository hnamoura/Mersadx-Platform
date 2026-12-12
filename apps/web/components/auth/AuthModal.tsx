"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  ensureUserProfile,
  type Profile,
} from "@/lib/supabase";
import { validateNextPath } from "@/lib/api";
import { useSiteConfig } from "@/lib/site-config";
import {
  X,
  Mail,
  Lock,
  User,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { useLocale } from "@/lib/locale";

interface AuthModalProps {
  open: boolean;
  initialMode?: "signin" | "signup";
  onClose: () => void;
  onAuthenticated: (profile: Profile) => void;
}

export function AuthModal({ open, initialMode = "signin", onClose, onAuthenticated }: AuthModalProps) {
  const { tx } = useLocale();
  const router = useRouter();
  const { siteConfig } = useSiteConfig();

  const [mode, setMode] = React.useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [inviteCode, setInviteCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [canResendEmail, setCanResendEmail] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

  const inviteInitRef = React.useRef(false);

  const normalizeArabicDigits = (s: string) =>
    s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();

  const passwordStrength = React.useMemo(() => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= 6) score += 1;
    if (password.length >= 10) score += 1;
    if (/[A-Z]/.test(password) && /[0-9]/.test(password)) score += 1;
    if (/[^a-zA-Z0-9]/.test(password)) score += 1;
    return score;
  }, [password]);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  React.useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  React.useEffect(() => {
    if (!open) {
      setError(null);
      setNotice(null);
      setCanResendEmail(false);
      inviteInitRef.current = false;
      return;
    }
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const nextParam = sp.get("next");
      if (nextParam) {
        try {
          sessionStorage.setItem("mersadx:nextPath", validateNextPath(nextParam));
        } catch {
          // ignore
        }
      }
      if (!inviteInitRef.current) {
        inviteInitRef.current = true;
        const invParam = sp.get("invite");
        if (invParam && invParam.trim()) {
          const cleaned = invParam.trim().toUpperCase();
          setInviteCode(cleaned);
          setMode("signup");
          try {
            localStorage.setItem("mersadx:pendingInviteCode", cleaned);
          } catch {
            // ignore
          }
        } else {
          setMode(initialMode);
        }
      }
    }
  }, [open, initialMode]);

  const navigateAfterAuth = React.useCallback(() => {
    if (typeof window === "undefined") return;
    let target = "";
    try {
      const sp = new URLSearchParams(window.location.search);
      const queryNext = sp.get("next");
      const storedNext = sessionStorage.getItem("mersadx:nextPath");
      if (queryNext) {
        target = validateNextPath(queryNext);
      } else if (storedNext) {
        target = validateNextPath(storedNext);
      }
      sessionStorage.removeItem("mersadx:nextPath");
    } catch {
      // ignore
    }
    if (target && target !== window.location.pathname) {
      router.push(target);
    } else if (
      window.location.pathname === "/" ||
      window.location.pathname === "/intro"
    ) {
      router.push("/chart");
    }
  }, [router]);

  const handleResendConfirmation = async () => {
    if (!configured || !supabase || !email.trim()) return;
    setResending(true);
    setError(null);
    try {
      const { error: err } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (err) throw err;
      setNotice(
        tx(
          "تمت إعادة إرسال رابط التأكيد إلى بريدك الإلكتروني.",
          "Confirmation link re-sent to your email."
        )
      );
    } catch (err: any) {
      setError(err?.message || tx("تعذر إعادة إرسال البريد", "Failed to resend confirmation email"));
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCanResendEmail(false);

    if (!configured || !supabase) {
      setError(
        tx(
          "مصادقة Supabase غير مضبوطة في متغيرات البيئة.",
          "Supabase authentication is not configured in environment variables."
        )
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = normalizeArabicDigits(password);

    setLoading(true);
    try {
      if (mode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
        });
        if (err) throw err;
        setNotice(
          tx(
            "تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.",
            "Password reset link sent to your email address."
          )
        );
        return;
      }

      if (mode === "signin") {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPass,
        });
        if (err) throw err;
        if (data.user) {
          const profile = await ensureUserProfile(supabase, data.user);
          if (profile) {
            onAuthenticated(profile);
          }
          onClose();
          navigateAfterAuth();
        }
      } else {
        const trimmedInvite = inviteCode.trim().toUpperCase();
        if (siteConfig.require_invite_code && !trimmedInvite) {
          throw new Error(
            tx("التسجيل يتطلب كود دعوة صالحاً", "A valid invite code is required to register")
          );
        }
        if (trimmedInvite) {
          const { data: valRows, error: valErr } = await supabase.rpc("validate_invite_code", {
            p_code: trimmedInvite,
          });
          const valRes = Array.isArray(valRows) ? valRows[0] : valRows;
          if (valErr || !valRes || !valRes.valid) {
            const rsn = String(valRes?.reason || "invalid");
            const msg =
              rsn === "expired"
                ? tx("انتهت صلاحية رمز الدعوة", "Invite code expired")
                : rsn === "exhausted"
                  ? tx("تم استنفاد عدد استخدامات رمز الدعوة", "Invite code limit reached")
                  : rsn === "revoked"
                    ? tx("تم إلغاء هذا الكود من الإدارة", "Invite code has been revoked")
                    : tx("رمز الدعوة غير صالح", "Invalid invite code");
            throw new Error(msg);
          }
        }

        const userMeta: Record<string, any> = {};
        if (displayName.trim()) userMeta.full_name = displayName.trim();
        if (trimmedInvite) userMeta.invite_code = trimmedInvite;

        const { data, error: err } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPass,
          options: {
            data: Object.keys(userMeta).length > 0 ? userMeta : undefined,
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (err) throw err;

        if (trimmedInvite && !data.session) {
          try {
            localStorage.setItem("mersadx:pendingInviteCode", trimmedInvite);
          } catch {
            // ignore
          }
        }

        if (data.user && data.session) {
          try {
            localStorage.removeItem("mersadx:pendingInviteCode");
          } catch {
            // ignore
          }
          const profile = await ensureUserProfile(supabase, data.user, displayName);
          if (profile) {
            onAuthenticated(profile);
          }
          onClose();
          navigateAfterAuth();
        } else if (data.user) {
          setCanResendEmail(true);
          setNotice(
            tx(
              "تم إنشاء الحساب! يرجى التحقق من بريدك الإلكتروني لتفعيل الدخول.",
              "Account created! Check your email to confirm sign-in."
            )
          );
        }
      }
    } catch (err: any) {
      setError(err?.message || tx("فشل المصادقة", "Authentication failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    if (!configured || !supabase) {
      setError(
        tx(
          "مصادقة Supabase غير مضبوطة في متغيرات البيئة.",
          "Supabase authentication is not configured in environment variables."
        )
      );
      return;
    }
    setGoogleLoading(true);
    try {
      const trimmedInvite = inviteCode.trim().toUpperCase();
      if (trimmedInvite) {
        try {
          localStorage.setItem("mersadx:pendingInviteCode", trimmedInvite);
        } catch {
          // ignore
        }
      }
      if (typeof window !== "undefined") {
        const queryNext = new URLSearchParams(window.location.search).get("next");
        if (queryNext) {
          try {
            sessionStorage.setItem("mersadx:nextPath", validateNextPath(queryNext));
          } catch {
            // ignore
          }
        }
      }
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (err) throw err;
    } catch (err: any) {
      setError(err?.message || tx("فشل تسجيل الدخول بجوجل", "Google sign-in failed"));
    } finally {
      setGoogleLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" aria-label="Auth Modal">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <div className="relative z-10 flex flex-col max-h-[90vh] w-full max-w-md liquid-panel border border-border rounded-2xl shadow-2xl overflow-hidden text-text">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
          <span className="font-bold text-text">
            {mode === "signin"
              ? tx("تسجيل الدخول", "Sign In")
              : mode === "signup"
                ? tx("إنشاء حساب", "Sign Up")
                : tx("استعادة كلمة المرور", "Reset Password")}
          </span>
          <button
            className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={onClose}
            title={tx("إغلاق", "Close")}
            aria-label={tx("إغلاق نافذة الدخول", "Close auth modal")}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {mode !== "forgot" && (
            <div className="grid grid-cols-2 rounded-xl border border-border bg-surface-2 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                  setNotice(null);
                }}
                className={`py-1.5 rounded-lg transition-colors ${
                  mode === "signin" ? "bg-accent text-white shadow-sm" : "text-muted hover:text-text"
                }`}
              >
                {tx("تسجيل الدخول", "Sign In")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setNotice(null);
                }}
                className={`py-1.5 rounded-lg transition-colors ${
                  mode === "signup" ? "bg-accent text-white shadow-sm" : "text-muted hover:text-text"
                }`}
              >
                {tx("إنشاء حساب", "Sign Up")}
              </button>
            </div>
          )}
          {!configured && (
            <div className="p-3 rounded bg-down/10 border border-down/30">
              <div className="flex items-start gap-2 text-xs">
                <AlertCircle className="w-4 h-4 text-down shrink-0 mt-0.5" />
                <span className="text-down">
                  {tx(
                    "متغيرات Supabase غير مضبوطة (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
                    "Supabase environment variables are not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY)."
                  )}
                </span>
              </div>
            </div>
          )}

          {mode === "signup" && siteConfig.require_invite_code && (
            <div className="p-2.5 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
              {tx(
                "التسجيل متاح حالياً بالدعوات الخاصة فقط — أدخل رمز الدعوة للمتابعة.",
                "Registration is currently invite-only — enter a valid invite code to proceed."
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                  <User className="w-3 h-3" />
                  {tx("الاسم المعروض", "Display Name")}
                </label>
                <input
                  type="text"
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={tx("متداول", "Trader")}
                />
              </div>
            )}

            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                <Mail className="w-3 h-3" />
                {tx("البريد الإلكتروني", "Email")}
              </label>
              <input
                type="email"
                dir="ltr"
                className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            {mode !== "forgot" && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="flex items-center gap-2 text-xs font-semibold text-text">
                    <Lock className="w-3 h-3" />
                    {tx("كلمة المرور", "Password")}
                  </label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode("forgot");
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-[11px] text-accent hover:underline"
                    >
                      {tx("نسيت كلمة المرور؟", "Forgot password?")}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    dir="ltr"
                    minLength={6}
                    className="w-full py-1.5 px-2 pe-8 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute inset-y-0 end-2 flex items-center text-muted hover:text-text"
                    aria-label={
                      showPassword
                        ? tx("إخفاء كلمة المرور", "Hide password")
                        : tx("إظهار كلمة المرور", "Show password")
                    }
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {mode === "signup" && password.length > 0 && (
                  <div className="mt-1.5 flex items-center gap-1">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`h-1 flex-1 rounded-full ${
                          passwordStrength >= lvl
                            ? passwordStrength >= 3
                              ? "bg-up"
                              : "bg-amber-400"
                            : "bg-border"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {mode === "signup" && (
              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                  <KeyRound className="w-3 h-3" />
                  {siteConfig.require_invite_code
                    ? tx("رمز الدعوة (إلزامي)", "Invite Code (Required)")
                    : tx("رمز الدعوة (اختياري)", "Invite Code (Optional)")}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm font-mono text-text outline-none focus:border-accent uppercase"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required={siteConfig.require_invite_code}
                  placeholder="MX-XXXXXXXX"
                />
              </div>
            )}

            {error && (
              <div className="p-3 rounded bg-down/10 border border-down/30">
                <span className="text-xs text-down">{error}</span>
              </div>
            )}

            {notice && (
              <div className="p-3 rounded bg-up/10 border border-up/30 space-y-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-up shrink-0 mt-0.5" />
                  <span className="text-xs text-up">{notice}</span>
                </div>
                {canResendEmail && (
                  <button
                    type="button"
                    disabled={resending}
                    onClick={handleResendConfirmation}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-up/40 bg-up/10 text-[11px] font-medium text-up hover:bg-up/20"
                  >
                    <RefreshCw className={`w-3 h-3 ${resending ? "animate-spin" : ""}`} />
                    {tx("إعادة إرسال رابط التفعيل", "Resend confirmation email")}
                  </button>
                )}
              </div>
            )}

            <button
              className="w-full py-2 rounded bg-accent text-white text-sm font-medium disabled:opacity-50 hover:bg-accent-hover transition-colors"
              type="submit"
              disabled={!configured || loading || !email || (mode !== "forgot" && !password)}
            >
              {loading
                ? tx("جاري المعالجة…", "Processing…")
                : mode === "forgot"
                  ? tx("إرسال رابط الاستعادة", "Send Reset Link")
                  : mode === "signin"
                    ? tx("تسجيل الدخول", "Sign In")
                    : tx("إنشاء حساب", "Sign Up")}
            </button>
          </form>

          {configured && mode !== "forgot" && (
            <>
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border"></span>
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-2 bg-surface text-muted">{tx("أو", "Or")}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={googleLoading}
                className="w-full py-2 rounded border border-border bg-surface-2 text-sm text-text flex items-center justify-center gap-2 hover:bg-surface transition-colors disabled:opacity-50"
              >
                {googleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.3-2.04 3.01l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.47 0-.72-.06-1.41-.19-2.08H12z" />
                    <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.3-2.56c-.9.61-2.05.98-3.32.98-2.55 0-4.71-1.72-5.48-4.04H3.1v2.64C4.75 19.86 8.11 22 12 22z" />
                    <path fill="#4A90E2" d="M6.52 13.95a5.88 5.88 0 0 1 0-3.9V7.41H3.1a9.98 9.98 0 0 0 0 9.18l3.42-2.64z" />
                    <path fill="#FBBC05" d="M12 6.01c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 2.98 14.7 2 12 2 8.11 2 4.75 4.14 3.1 7.41l3.42 2.64C7.29 7.73 9.45 6.01 12 6.01z" />
                  </svg>
                )}
                {googleLoading
                  ? tx("جاري المعالجة…", "Signing in…")
                  : tx("تسجيل الدخول بجوجل", "Sign in with Google")}
              </button>
            </>
          )}

          <p className="text-xs text-center text-muted">
            {mode === "forgot" ? (
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                  setNotice(null);
                }}
                className="text-accent hover:underline text-sm font-medium"
              >
                {tx("العودة إلى تسجيل الدخول", "Back to Sign In")}
              </button>
            ) : (
              <>
                {mode === "signin"
                  ? tx("ليس لديك حساب؟", "Don't have an account?")
                  : tx("لديك حساب بالفعل؟", "Already have an account?")}
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === "signin" ? "signup" : "signin");
                    setError(null);
                    setNotice(null);
                    setCanResendEmail(false);
                  }}
                  className="ms-1 text-accent hover:underline text-sm font-medium"
                >
                  {mode === "signin" ? tx("سجل الآن", "Sign up") : tx("تسجيل الدخول", "Sign in")}
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
