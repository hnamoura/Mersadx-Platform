"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { Radio, ArrowRight, Play, ShieldCheck, Globe2, Users, RefreshCw } from "lucide-react";

type LiveRoomItem = {
  id: string;
  host_name: string;
  title: string;
  symbol: string;
  timeframe: string;
  viewer_count: number;
  updated_at: string;
};

export default function LiveBroadcastPage() {
  const router = useRouter();
  const { tx } = useLocale();
  const [roomCode, setRoomCode] = React.useState("");
  const [rooms, setRooms] = React.useState<LiveRoomItem[]>([]);
  const [loadingRooms, setLoadingRooms] = React.useState(true);

  const loadRooms = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) {
      setLoadingRooms(false);
      return;
    }
    setLoadingRooms(true);
    try {
      const cutoffIso = new Date(Date.now() - 5 * 60_000).toISOString();
      const { data } = await sb
        .from("live_rooms")
        .select("id,host_name,title,symbol,timeframe,viewer_count,updated_at")
        .eq("is_active", true)
        .gte("updated_at", cutoffIso)
        .order("updated_at", { ascending: false })
        .limit(24);
      if (Array.isArray(data)) {
        const fresh = (data as LiveRoomItem[]).filter((rm) => {
          const ts = Date.parse(rm.updated_at);
          return !Number.isFinite(ts) || Date.now() - ts <= 5 * 60_000;
        });
        setRooms(fresh);
      }
    } catch {
      // ignore if unauthenticated or offline
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  React.useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const joinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (!clean) return;
    router.push(`/chart?live=${encodeURIComponent(clean)}`);
  };

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col selection:bg-accent/30">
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
                "افتح جلسة بث مباشر من شريط الشارت العلوي لمزامنة الرمز والإطار الزمني ونوع الشموع والرسومات تلقائياً.",
                "Launch a live broadcast directly from the chart TopBar to sync symbol, timeframe, chart style, and drawings in real time."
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

        {/* Active Broadcast Directory */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Radio className="w-5 h-5 text-down" />
              <span>{tx("الغرف النشطة الآن", "Active Broadcast Rooms")}</span>
            </h2>
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="px-3 py-1.5 rounded-lg border border-border bg-surface-2 text-xs text-muted hover:text-text flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? "animate-spin" : ""}`} />
              <span>{tx("تحديث", "Refresh")}</span>
            </button>
          </div>
          {rooms.length === 0 ? (
            <div className="p-8 rounded-2xl liquid-card text-center space-y-3">
              <Radio className="w-7 h-7 text-muted mx-auto opacity-70" />
              <div className="text-xs text-muted">
                {loadingRooms
                  ? tx("جاري البحث عن غرف بث مباشرة…", "Scanning active broadcast rooms…")
                  : tx("لا توجد غرف بث نشطة حالياً. يمكنك بدء بث جديد مباشرة من شريط الشارت العلوي.", "No live streams active right now. Start one anytime from the Chart TopBar.")}
              </div>
              {!loadingRooms && (
                <Link
                  href="/chart"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{tx("ابدأ من الشارت", "Host from Chart")}</span>
                </Link>
              )}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((rm) => (
                <div key={rm.id} className="p-4 rounded-2xl liquid-card flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="px-2 py-0.5 rounded bg-down/15 text-down font-bold">LIVE · {rm.id}</span>
                      <span className="text-muted flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {rm.viewer_count}
                      </span>
                    </div>
                    {rm.title && <div className="text-sm font-semibold text-text truncate">{rm.title}</div>}
                    <div className="flex items-center gap-2 font-bold text-text">
                      <AssetIcon symbol={rm.symbol} size={18} />
                      <span dir="ltr" className="font-mono text-xs">{rm.symbol} · {rm.timeframe}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted">
                      <span>{tx("المحلل:", "Host:")} {rm.host_name}</span>
                      {rm.updated_at && (
                        <span dir="ltr" className="font-mono text-up">
                          {Math.max(0, Math.round((Date.now() - Date.parse(rm.updated_at)) / 1000))}s
                        </span>
                      )}
                    </div>
                  </div>
                  <Link
                    href={`/chart?live=${encodeURIComponent(rm.id)}`}
                    className="w-full py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover text-center"
                  >
                    {tx("مشاهدة البث", "Watch Live")}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="grid sm:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl liquid-card space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center">
              <Globe2 className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-text">{tx("مزامنة فورية بالويب سوكيت", "Sub-second WebSocket Sync")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "كل تغيير في الرمز أو الإطار الزمني ينتقل لحظياً إلى المشاهدين دون الحاجة لتحديث الصفحة.",
                "Every symbol, timeframe, and chart type switch broadcasts in real time without page reloads."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-up/12 border border-up/25 text-up flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-text">{tx("رابط مشاركة بنقرة واحدة", "One-Click Share Link")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "نسخ تلقائي لرابط /chart?live=CODE عند الضغط على «بث مباشر» في منصة التحليل.",
                "Automatically copies a direct /chart?live=CODE invite link as soon as you go live."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-400 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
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

      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
