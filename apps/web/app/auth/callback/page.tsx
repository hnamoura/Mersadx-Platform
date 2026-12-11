"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, ensureUserProfile } from "@/lib/supabase";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Loader2 } from "lucide-react";

export default function AuthCallbackPage() {
  const router = useRouter();
  const { setProfile } = useChartStore();
  const { tx } = useLocale();
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        router.replace("/chart");
        return;
      }

      try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get("code");
        if (code) {
          const { error: exchErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exchErr) throw exchErr;
        }
        const { data } = await supabase.auth.getSession();
        if (data.session?.user) {
          try {
            const pendingInvite = localStorage.getItem("mersadx:pendingInviteCode");
            if (pendingInvite) {
              await supabase.rpc("redeem_invite_code", { p_code: pendingInvite });
              localStorage.removeItem("mersadx:pendingInviteCode");
            }
          } catch {
            // ignore invite redemption error
          }
          const profile = await ensureUserProfile(supabase, data.session.user);
          if (active && profile) {
            setProfile(profile);
          }
        }
        if (active) router.replace("/chart");
      } catch (err: any) {
        if (active) {
          setError(err?.message || "Authentication callback failed");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [router, setProfile]);

  return (
    <div className="flex h-dvh flex-col items-center justify-center bg-surface text-text gap-3">
      {error ? (
        <div className="p-4 rounded-xl border border-down/30 bg-down/10 text-sm text-down max-w-md text-center">
          <p className="mb-3">{error}</p>
          <button
            onClick={() => router.replace("/chart")}
            className="px-4 py-1.5 rounded bg-accent text-white text-xs font-medium"
          >
            {tx("العودة إلى الرسم البياني", "Back to Chart")}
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
