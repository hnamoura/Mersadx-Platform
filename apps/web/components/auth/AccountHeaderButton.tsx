"use client";

import * as React from "react";
import { Lock, User } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";

export function AccountHeaderButton() {
  const { profile, setAuthModalOpen, setProfileModalOpen } = useChartStore();
  const { tx } = useLocale();

  if (profile) {
    return (
      <button
        type="button"
        onClick={() => setProfileModalOpen(true)}
        className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text hover:border-accent transition-colors"
        aria-label={tx("إعدادات الحساب", "Profile Settings")}
      >
        <User className="w-3.5 h-3.5 text-accent" />
        <span className="max-w-20 truncate text-text hidden sm:inline">
          {profile.display_name || tx("حسابي", "Account")}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setAuthModalOpen(true)}
      className="flex items-center gap-1 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text hover:border-accent transition-colors"
      aria-label={tx("تسجيل الدخول", "Sign In")}
    >
      <Lock className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">{tx("دخول", "Sign In")}</span>
    </button>
  );
}
