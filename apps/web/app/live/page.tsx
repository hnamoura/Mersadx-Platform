"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Radio, ArrowRight, Play, ShieldCheck, Globe2, Users } from "lucide-react";

export default function LiveBroadcastPage() {
  const router = useRouter();
  const { tx } = useLocale();
  const [roomCode, setRoomCode] = React.useState("");

  const joinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (!clean) return;
    router.push(`/chart?live=${encodeURIComponent(clean)}`);
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col selection:bg-accent/30">
      <MarketingNav activePath="/live" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8 flex-1 w-full">
        <section className="rounded-2xl liquid-panel p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-down/15 border border-down/30 text-down text-xs font-mono">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              <span>{tx("البث المباشر للرسوم البيانية", "Live Chart Broadcast")}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {tx("شارك تحليلك لحظياً مع المتداولين", "Stream Your Chart Setup in Real Time")}
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              {tx(
                "افتح جلسة بث مباشر من شريط الشارت العلوي لمزامنة الرمز والإطار الزمني ونوع الشموع تلقائياً عبر رابط الغرفة.",
                "Launch a live broadcast directly from the chart TopBar to sync symbol, timeframe, and chart style instantly across every viewer."
              )}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/chart"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors"
              >
                <Play className="w-4 h-4" />
                <span>{tx("ابدأ البث من الشارت", "Host from Chart")}</span>
              </Link>
            </div>
          </div>

          <form
            onSubmit={joinRoom}
            className="w-full md:w-80 rounded-2xl liquid-card p-5 space-y-3 shrink-0"
          >
            <h2 className="text-sm font-bold text-text">
              {tx("انضم إلى غرفة بث برمز الغرفة", "Join a Live Room by Code")}
            </h2>
            <p className="text-xs text-muted">
              {tx(
                "أدخل رمز البث الذي شاركه المحلل (مثال: BTC-PRO أو 8X4F2A).",
                "Enter the broadcast room ID shared by the host (e.g. BTC-PRO or 8X4F2A)."
              )}
            </p>
            <input
              type="text"
              dir="ltr"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              placeholder={tx("رمز الغرفة (مثلاً A7B9X2)", "Room code (e.g. A7B9X2)")}
              className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-sm font-mono uppercase text-text outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={!roomCode.trim()}
              className="w-full py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              <span>{tx("مشاهدة البث المباشر", "Watch Live Chart")}</span>
              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </form>
        </section>

        <section className="grid sm:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <Globe2 className="w-5 h-5 text-accent" />
            <h3 className="font-bold text-text">{tx("مزامنة فورية بالويب سوكيت", "Sub-second WebSocket Sync")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "كل تغيير في الرمز أو الإطار الزمني ينتقل لحظياً إلى المشاهدين دون الحاجة لتحديث الصفحة.",
                "Every symbol, timeframe, and chart type switch broadcasts in real time without page reloads."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <Users className="w-5 h-5 text-up" />
            <h3 className="font-bold text-text">{tx("رابط مشاركة بنقرة واحدة", "One-Click Share Link")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "نسخ تلقائي لرابط /chart?live=CODE عند الضغط على «بث مباشر» في منصة التحليل.",
                "Automatically copies a direct /chart?live=CODE invite link as soon as you go live."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-text">{tx("حماية أوامرك وخصوصيتك", "Private Execution Safe")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "يتشارك المشاهدون الشارت والإطار فقط دون كشف بيانات حسابك أو صفقاتك الورقية الخاصة.",
                "Viewers receive chart navigation only—never your private keys, account notes, or paper positions."
              )}
            </p>
          </div>
        </section>
      </main>

      <MobileNav />
    </div>
  );
}
