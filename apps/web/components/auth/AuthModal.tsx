"use client";

import * as React from "react";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  ensureUserProfile,
  type Profile,
} from "@/lib/supabase";
import { X, Mail, Lock, User, KeyRound, Send, ArrowRight, AlertCircle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { useLocale } from "@/lib/locale";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (profile: Profile) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const { tx } = useLocale();
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [inviteCode, setInviteCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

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
      return;
    }
    if (typeof window !== "undefined") {
      const invParam = new URLSearchParams(window.location.search).get("invite");
      if (invParam && !inviteCode) {
        setInviteCode(invParam.trim());
        setMode("signup");
        try {
          localStorage.setItem("mersadx:pendingInviteCode", invParam.trim());
        } catch {
          // ignore
        }
      }
    }
  }, [open, inviteCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

    setLoading(true);
    try {
      if (mode === "signin") {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password: normalizeArabicDigits(password),
        });
        if (err) throw err;
        if (data.user) {
          const profile = await ensureUserProfile(supabase, data.user);
          if (profile) {
            onAuthenticated(profile);
          }
          onClose();
        }
      } else {
        // Optional invite code check if supplied
        const trimmedInvite = inviteCode.trim();
        let validatedInviteCount: number | null = null;
        if (trimmedInvite) {
          const { data: inv, error: invErr } = await supabase
            .from("invite_codes")
            .select("code, max_uses, used_count, expires_at")
            .eq("code", trimmedInvite)
            .maybeSingle();
          if (invErr || !inv) {
            throw new Error(tx("رمز الدعوة غير صالح", "Invalid invite code"));
          }
          if (inv.used_count >= inv.max_uses) {
            throw new Error(tx("تم استنفاد رمز الدعوة", "Invite code limit reached"));
          }
          if (inv.expires_at && new Date(inv.expires_at).getTime() < Date.now()) {
            throw new Error(tx("انتهت صلاحية رمز الدعوة", "Invite code expired"));
          }
          validatedInviteCount = Number(inv.used_count ?? 0);
        }

        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: displayName.trim() ? { full_name: displayName.trim() } : undefined,
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (err) throw err;

        if (trimmedInvite && validatedInviteCount !== null && data.user) {
          if (data.session) {
            void supabase.rpc("redeem_invite_code", { p_code: trimmedInvite });
            try {
              localStorage.removeItem("mersadx:pendingInviteCode");
            } catch {
              // ignore
            }
          } else {
            try {
              localStorage.setItem("mersadx:pendingInviteCode", trimmedInvite);
            } catch {
              // ignore
            }
          }
        }

        if (data.user && data.session) {
          const profile = await ensureUserProfile(supabase, data.user, displayName);
          if (profile) {
            onAuthenticated(profile);
          }
          onClose();
        } else if (data.user) {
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
      const trimmedInvite = inviteCode.trim();
      if (trimmedInvite) {
        try {
          localStorage.setItem("mersadx:pendingInviteCode", trimmedInvite);
        } catch {
          // ignore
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

      <div className="relative z-10 flex flex-col max-h-[90vh] w-full max-w-md bg-surface border border-border rounded-xl shadow-2xl overflow-hidden text-text">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
          <span className="font-bold text-text">
            {mode === "signin" ? tx("تسجيل الدخول", "Sign In") : tx("إنشاء حساب", "Sign Up")}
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
                className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                <Lock className="w-3 h-3" />
                {tx("كلمة المرور", "Password")}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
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
                  aria-label={showPassword ? tx("إخفاء كلمة المرور", "Hide password") : tx("إظهار كلمة المرور", "Show password")}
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
            {mode === "signup" && (
              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                  <KeyRound className="w-3 h-3" />
                  {tx("رمز الدعوة (اختياري)", "Invite Code (Optional)")}
                </label>
                <input
                  type="text"
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                />
              </div>
            )}

            {error && (
              <div className="p-3 rounded bg-down/10 border border-down/30">
                <span className="text-xs text-down">{error}</span>
              </div>
            )}

            {notice && (
              <div className="p-3 rounded bg-up/10 border border-up/30 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-up shrink-0 mt-0.5" />
                <span className="text-xs text-up">{notice}</span>
              </div>
            )}

            <button
              className="w-full py-2 rounded bg-accent text-white text-sm font-medium disabled:opacity-50 hover:bg-accent-hover transition-colors"
              type="submit"
              disabled={!configured || loading || !email || !password}
            >
              {loading
                ? tx("جاري المعالجة…", "Processing…")
                : mode === "signin"
                  ? tx("تسجيل الدخول", "Sign In")
                  : tx("إنشاء حساب", "Sign Up")}
            </button>
          </form>

          {configured && (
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
                  <ArrowRight className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                {googleLoading
                  ? tx("جاري المعالجة…", "Signing in…")
                  : tx("تسجيل الدخول بجوجل", "Sign in with Google")}
              </button>
            </>
          )}

          <p className="text-xs text-center text-muted">
            {mode === "signin"
              ? tx("ليس لديك حساب؟", "Don't have an account?")
              : tx("لديك حساب بالفعل؟", "Already have an account?")}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError(null);
                setNotice(null);
              }}
              className="ms-1 text-accent hover:underline text-sm font-medium"
            >
              {mode === "signin" ? tx("سجل الآن", "Sign up") : tx("تسجيل الدخول", "Sign in")}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
