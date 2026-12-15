"use client";

import * as React from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, LineChart } from "lucide-react";
import { useLocale } from "@/lib/locale";

export default function OfflinePage() {
  const { tx } = useLocale();

  return (
    <main className="min-h-dvh bg-bg text-text flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-2xl border border-border bg-surface p-6 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
          <WifiOff className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold">{tx("أنت غير متصل بالإنترنت", "You are currently offline")}</h1>
        <p className="text-xs text-muted leading-relaxed">
          {tx(
            "تعذر الوصول إلى الشبكة الآن. يمكنك إعادة المحاولة أو فتح صفحة الشارت إذا كانت مخزنة مؤقتاً.",
            "Network access is currently unavailable. Check your connection to resume live market feeds."
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-xs">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{tx("إعادة المحاولة", "Retry Connection")}</span>
          </button>
          <Link
            href="/chart"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-bg hover:border-accent"
          >
            <LineChart className="w-3.5 h-3.5" />
            <span>{tx("فتح الشارت", "Open Chart")}</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
