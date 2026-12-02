"use client";

import * as React from "react";
import { getSupabaseClient, isSupabaseConfigured, type Profile } from "@/lib/supabase";
import { X, Mail, Lock, Send, ArrowRight, AlertCircle } from "lucide-react";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (profile: Profile) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = React.useState(false);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === "signin") {
        const { data, error: err } = await supabase!.auth.signInWithPassword({
          email,
          password,
        });
        if (err) throw err;
        if (data.user) {
          onAuthenticated(data.user as unknown as Profile);
          onClose();
        }
      } else {
        const { data, error: err } = await supabase!.auth.signUp({
          email,
          password,
        });
        if (err) throw err;
        if (data.user) {
          onAuthenticated(data.user as unknown as Profile);
          onClose();
        }
      }
    } catch (err: any) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const { error: err } = await supabase!.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (err) throw err;
    } catch (err: any) {
      setError(err.message || "Google sign-in failed");
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleLocalStorageFallback = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const usersKey = "mersadx:auth:users";
    const sessionKey = "mersadx:auth:session";

    const users: Array<{ email: string; password: string }> =
      JSON.parse(localStorage.getItem(usersKey) || "[]");

    if (mode === "signin") {
      const user = users.find((u) => u.email === email && u.password === password);
      if (user) {
        const profile: Profile = {
          id: email,
          display_name: email.split("@")[0],
          locale: "ar",
          theme: "dark",
          plan_tier: "free",
          ai_daily_used: 0,
          ai_quota_reset_at: new Date().toISOString(),
          invite_quota: 50,
        };
        localStorage.setItem(sessionKey, JSON.stringify({ user: profile }));
        onAuthenticated(profile);
        onClose();
      } else {
        setError("Invalid email or password");
      }
    } else {
      if (users.find((u) => u.email === email)) {
        setError("Account already exists");
        return;
      }
      users.push({ email, password });
      localStorage.setItem(usersKey, JSON.stringify(users));

      const profile: Profile = {
        id: email,
        display_name: email.split("@")[0],
        locale: "ar",
        theme: "dark",
        plan_tier: "free",
        ai_daily_used: 0,
        ai_quota_reset_at: new Date().toISOString(),
        invite_quota: 50,
      };
      localStorage.setItem(sessionKey, JSON.stringify({ user: profile }));
      onAuthenticated(profile);
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col" aria-label="Auth Modal">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => onClose()} />

      <div className="relative z-10 flex flex-col h-[90vh] w-full max-w-md mx-auto bg-surface border border-border rounded-xl shadow-2xl m-4">
        <header className="h-12 border-b border-border bg-surface/95 backdrop-blur flex items-center justify-between px-4 shrink-0 sticky top-0 z-10">
          <span className="font-bold text-text">
            {mode === "signin" ? "تسجيل الدخول / Sign In" : "إنشاء حساب / Sign Up"}
          </span>
          <button
            className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={() => onClose()}
            title="إغلاق / Close"
            aria-label="Close auth modal"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {!configured && (
            <div className="p-3 rounded bg-amber-900/20 border border-amber-500/30">
              <div className="flex items-start gap-2 text-xs">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="text-amber-300">
                  Supabase غير مضبط / Supabase not configured — باستخدام التخزين المحلي (للاختبار فقط)
                </span>
              </div>
            </div>
          )}

          <form onSubmit={configured ? handleSubmit : handleLocalStorageFallback} className="space-y-3">
            <div>
              <label className="flex items-center gap-2 text-xs font-semibold text-text mb-1">
                <Mail className="w-3 h-3" />
                البريد الإلكتروني / Email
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
                كلمة المرور / Password
              </label>
              <input
                type="password"
                className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {error && (
              <div className="p-3 rounded bg-red-900/50 border border-red-500/30">
                <span className="text-xs text-red-300">{error}</span>
              </div>
            )}

            <button
              className="w-full py-2 rounded bg-accent text-white text-sm font-medium disabled:opacity-50"
              type="submit"
              disabled={loading || !email || !password}
            >
              {loading ? "جاري المعالجة… / Processing…" : mode === "signin" ? "تسجيل الدخول / Sign In" : "إنشاء حساب / Sign Up"}
            </button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border"></span>
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-2 bg-surface text-muted">أو / Or</span>
            </div>
          </div>

          {configured && (
            <button
              onClick={handleGoogle}
              disabled={googleLoading}
              className="w-full py-2 rounded border border-border bg-surface-2 text-sm text-text flex items-center justify-center gap-2 hover:bg-surface/50 transition-colors disabled:opacity-50"
            >
              {googleLoading ? (
                <ArrowRight className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {googleLoading ? "جاري المعالجة…" : "تسجيل الدخول بجوجل / Sign in with Google"}
            </button>
          )}

          <p className="text-xs text-center text-muted">
            {mode === "signin"
              ? "ليس لديك حساب؟ / Don't have an account?"
              : "لديك حساب بالفعل؟ / Already have an account?"}
            <button
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
              className="ml-1 text-accent hover:underline text-sm font-medium"
            >
              {mode === "signin" ? "سجل الآن / Sign up" : "تسجيل الدخول / Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
