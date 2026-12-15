"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { useToast } from "@/lib/toast";
import { CURATED_STORE_ITEMS, type StoreListing } from "@/lib/store-catalog";
import { computeAnalystStats, type AnalystPrediction, type AnalystStats } from "@/lib/ideas-utils";
import { User, ArrowLeft, ArrowUpRight, Code2, Lock, Download, ShieldCheck, Star, Award, TrendingUp } from "lucide-react";

const CURATED_BIOS: Record<string, { ar: string; en: string }> = {
  MersadLab: {
    ar: "مختبر MersadX الأساسي لأدوات تحليل السيولة وهيكل السوق المؤسسي.",
    en: "MersadX core engineering lab building institutional liquidity & market-structure studies.",
  },
  QuantArabia: {
    ar: "فريق أبحاث كمّية متخصص في استراتيجيات الارتداد المتوسط والحجم القياسي.",
    en: "Quantitative research team focused on VWAP mean-reversion and systematic backtests.",
  },
  "MersadX Session Lab": {
    ar: "أدوات اختراق الجلسات العالمية والانضباط السعري للذهب والفوركس.",
    en: "Session range contraction & breakout precision tools for FX and metals.",
  },
  CryptoPulse: {
    ar: "مؤشرات السيولة المتقاطعة بين البيتكوين والعملات البديلة.",
    en: "Cross-symbol crypto rotation and relative strength indicators.",
  },
};

export default function DeveloperClient() {
  const params = useParams<{ id: string }>();
  const devKey = decodeURIComponent(String(params?.id || ""));
  const { tx } = useLocale();
  const { addCustomScriptToChart } = useChartStore();
  const { add: addToast } = useToast();

  const [devName, setDevName] = React.useState(devKey);
  const [devBio, setDevBio] = React.useState<string | null>(null);
  const [devVerified, setDevVerified] = React.useState<boolean>(() => Boolean(CURATED_BIOS[devKey]));
  const [joinedAt, setJoinedAt] = React.useState<string | null>(null);
  const [communityScripts, setCommunityScripts] = React.useState<StoreListing[]>([]);
  const [reviewsMap, setReviewsMap] = React.useState<Record<string, { avg: number; count: number }>>({});
  const [analystStats, setAnalystStats] = React.useState<AnalystStats | null>(null);
  const [recentCalls, setRecentCalls] = React.useState<AnalystPrediction[]>([]);
  const [loading, setLoading] = React.useState(true);

  const curatedMatches = React.useMemo(
    () => CURATED_STORE_ITEMS.filter((it) => it.developerKey.toLowerCase() === devKey.toLowerCase()),
    [devKey]
  );

  React.useEffect(() => {
    const sb = getSupabaseClient();
    const curatedBio = CURATED_BIOS[devKey];
    if (curatedBio) {
      setDevBio(tx(curatedBio.ar, curatedBio.en));
    }
    if (!sb || !devKey) {
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const { data: devRows } = await sb.rpc("get_developer_public_profile", { p_key: devKey });
        const dev = Array.isArray(devRows) && devRows.length > 0 ? devRows[0] : null;
        if (!active) return;
        let resolvedDevId: string | null = null;
        if (dev) {
          resolvedDevId = String(dev.id);
          setDevName(dev.display_name || dev.username || devKey);
          setDevVerified(Boolean(dev.is_verified_creator));
          if (dev.bio) setDevBio(dev.bio);
          if (dev.created_at) setJoinedAt(dev.created_at);
          let scriptsData: Script[] = [];
          const rpcRes = await sb.rpc("list_developer_public_scripts", { p_owner_id: dev.id });
          if (!rpcRes.error && Array.isArray(rpcRes.data)) {
            scriptsData = rpcRes.data as Script[];
          } else {
            const fb = await sb
              .from("scripts")
              .select("id,owner_id,title,kind,language,source_code,is_overlay,is_public,is_private_runtime,description,downloads,created_at")
              .eq("owner_id", dev.id)
              .eq("is_public", true)
              .eq("is_private_runtime", false)
              .order("downloads", { ascending: false });
            if (Array.isArray(fb.data)) scriptsData = fb.data as Script[];
          }
          if (active && scriptsData.length > 0) {
            setCommunityScripts(
              scriptsData.map((s: any) => ({
                slug: `community-${s.id}`,
                scriptId: s.id,
                ownerId: s.owner_id,
                developerKey: dev.id,
                developer: dev.display_name || dev.username || devKey,
                developerVerified: Boolean(dev.is_verified_creator),
                titleAr: s.title,
                titleEn: s.title,
                kind: s.kind === "strategy" ? "strategy" : s.kind === "tool" ? "tool" : "indicator",
                language: s.language === "js_wasm" ? "js_wasm" : "mersadscript",
                isOverlay: Boolean(s.is_overlay),
                isPrivateRuntime: Boolean(s.is_private_runtime),
                rating: typeof s.rating_avg === "number" ? Number(Number(s.rating_avg).toFixed(1)) : null,
                ratingCount: Number(s.rating_count ?? 0),
                users: Number(s.downloads ?? 0),
                priceLabelAr: "مجاني",
                priceLabelEn: "Free",
                descAr: s.description || "مؤشر منشور على MersadX.",
                descEn: s.description || "Published community script on MersadX.",
                source: s.is_private_runtime ? "" : s.source_code,
                isCommunity: true,
              }))
            );
          }
        }
        const targetSlugs = [
          ...curatedMatches.map((m) => m.slug),
          ...(resolvedDevId ? [] : []),
        ];
        // Also fetch verified analyst track record if user published trade ideas
        const predQuery = sb
          .from("analyst_predictions")
          .select("id,user_id,author_name,symbol,timeframe,direction,entry_price,stop_price,target_price,status,pnl_pct,notes,created_at")
          .order("created_at", { ascending: false })
          .limit(60);
        const { data: predRows } = resolvedDevId
          ? await predQuery.eq("user_id", resolvedDevId)
          : await predQuery.eq("author_name", devKey);
        if (active && Array.isArray(predRows) && predRows.length > 0) {
          const typed = predRows as AnalystPrediction[];
          setRecentCalls(typed.slice(0, 6));
          setAnalystStats(computeAnalystStats(typed)[0] ?? null);
        }

        const reviewSlugs = [
          ...targetSlugs,
          ...(Array.isArray(devRows) ? [] : []),
        ];
        const revReq = sb.from("script_reviews").select("target_slug,rating");
        const { data: revRows } =
          reviewSlugs.length > 0 ? await revReq.in("target_slug", reviewSlugs) : await revReq.limit(100);
        if (active && Array.isArray(revRows)) {
          const grp: Record<string, { sum: number; count: number }> = {};
          for (const r of revRows as any[]) {
            const slug = String(r.target_slug || "");
            if (!slug) continue;
            if (!grp[slug]) grp[slug] = { sum: 0, count: 0 };
            grp[slug].sum += Number(r.rating || 0);
            grp[slug].count += 1;
          }
          const map: Record<string, { avg: number; count: number }> = {};
          for (const [k, v] of Object.entries(grp)) {
            if (v.count > 0) map[k] = { avg: Number((v.sum / v.count).toFixed(1)), count: v.count };
          }
          setReviewsMap(map);
        }
      } catch {
        // Offline or RPC unavailable
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [devKey, tx, curatedMatches]);

  const scripts = [...curatedMatches, ...communityScripts];
  const totalInstalls = scripts.reduce((sum, s) => sum + s.users, 0);

  const handleAdd = (item: StoreListing) => {
    const inputDefs = !item.isPrivateRuntime ? parseScriptInputDefs(item.language, item.source) : [];
    const inputs = resolveScriptInputValues(inputDefs, {});
    addCustomScriptToChart({
      title: tx(item.titleAr, item.titleEn),
      overlay: item.isOverlay,
      source: item.isPrivateRuntime ? "" : item.source,
      language: item.language,
      scriptId: item.scriptId,
      isPrivateRuntime: item.isPrivateRuntime,
      inputs,
      inputDefs,
      result: { series: [], markers: [], alerts: [] },
    });
    const sb = getSupabaseClient();
    if (sb && item.scriptId) {
      void sb.rpc("increment_script_download", { p_script_id: item.scriptId });
    }
    addToast({
      title: tx("تمت الإضافة للشارت", "Added to Chart"),
      description: tx(item.titleAr, item.titleEn),
      type: "success",
      duration: 2500,
    });
  };

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/store" />
      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8 flex-1 w-full">
        <Link
          href="/store"
          className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-text transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
          <span>{tx("العودة إلى المتجر", "Back to Store")}</span>
        </Link>

        <section className="rounded-2xl liquid-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent font-bold text-xl shrink-0">
              {devName.slice(0, 2).toUpperCase()}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold text-text flex items-center gap-2">
                  <User className="w-5 h-5 text-accent" />
                  <span>{devName}</span>
                  {devVerified && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-up/15 text-up text-xs font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{tx("مطور موثق", "Verified")}</span>
                    </span>
                  )}
                </h1>
              </div>
              <p className="text-sm text-muted max-w-2xl">
                {devBio || tx("مطوّر مؤشرات واستراتيجيات على منصة MersadX.", "Indicator & strategy developer on MersadX.")}
              </p>
              {joinedAt && (
                <div className="text-xs text-muted font-mono">
                  {tx("عضو منذ:", "Member since:")} {new Date(joinedAt).toLocaleDateString()}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-border/60">
            <div className="text-center px-3">
              <div className="text-lg font-bold font-mono text-text">{scripts.length}</div>
              <div className="text-xs text-muted">{tx("سكربتات منشورة", "Public Scripts")}</div>
            </div>
            <div className="text-center px-3 border-s border-border">
              <div className="text-lg font-bold font-mono text-up flex items-center justify-center gap-1">
                <Download className="w-4 h-4" />
                <span>{totalInstalls.toLocaleString()}</span>
              </div>
              <div className="text-xs text-muted">{tx("تثبيت", "Installs")}</div>
            </div>
            {analystStats && (
              <>
                <div className="text-center px-3 border-s border-border">
                  <div className="text-lg font-bold font-mono text-accent flex items-center justify-center gap-1">
                    <Award className="w-4 h-4 text-amber-400" />
                    <span>{analystStats.eloScore}</span>
                  </div>
                  <div className="text-xs text-muted">{tx("تقييم المحلل", "Analyst ELO")}</div>
                </div>
                <div className="text-center px-3 border-s border-border">
                  <div dir="ltr" className="text-lg font-bold font-mono text-text">
                    {analystStats.winRatePct}% · {analystStats.avgR >= 0 ? `+${analystStats.avgR}R` : `${analystStats.avgR}R`}
                  </div>
                  <div className="text-xs text-muted">{tx("نسبة الفوز / متوسط R", "Win Rate · Avg R")}</div>
                </div>
              </>
            )}
          </div>
        </section>

        {analystStats && (
          <section className="rounded-2xl liquid-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-text flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-up" />
                <span>{tx("السجل التحليلي الموثق (منحنى R)", "Verified Analyst Track Record (Cumulative R)")}</span>
              </h2>
              <Link href="/ideas" className="text-xs text-accent hover:underline">
                {tx("كل أفكار التداول", "All Trade Ideas →")}
              </Link>
            </div>
            {analystStats.rCurve.length >= 2 && (() => {
              const pts = analystStats.rCurve;
              const min = Math.min(0, ...pts);
              const max = Math.max(1, ...pts);
              const span = max - min || 1;
              const coords = pts
                .map((v, i) => `${((i / (pts.length - 1)) * 580 + 10).toFixed(1)},${(74 - ((v - min) / span) * 62).toFixed(1)}`)
                .join(" ");
              const zeroY = 74 - ((0 - min) / span) * 62;
              return (
                <div className="rounded-lg border border-border bg-surface p-3">
                  <svg viewBox="0 0 600 84" className="w-full h-20" role="img" aria-label="Cumulative R Curve">
                    <line x1="10" x2="590" y1={zeroY} y2={zeroY} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 3" />
                    <polyline
                      fill="none"
                      stroke={analystStats.totalR >= 0 ? "#089981" : "#f23645"}
                      strokeWidth="2.5"
                      points={coords}
                    />
                  </svg>
                </div>
              );
            })()}
            <div className="grid sm:grid-cols-3 gap-2 text-xs font-mono">
              {recentCalls.map((c) => (
                <div key={c.id} className="rounded-lg border border-border bg-surface px-3 py-2 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-text">{c.symbol} · {c.timeframe}</div>
                    <div className="text-muted font-sans">{c.direction.toUpperCase()}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded font-semibold ${
                    c.status === "hit_target" || c.status === "hit_tp"
                      ? "bg-up/15 text-up"
                      : c.status === "stopped" || c.status === "hit_sl"
                        ? "bg-down/15 text-down"
                        : "bg-surface-2 text-muted"
                  }`}>
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-text flex items-center gap-2">
            <Code2 className="w-5 h-5 text-accent" />
            <span>{tx("الإصدارات العامة للمطور", "Published Indicators & Experts")}</span>
          </h2>

          {loading ? (
            <div className="p-8 text-center text-sm text-muted border border-border rounded-xl">
              {tx("جاري التحميل…", "Loading developer portfolio…")}
            </div>
          ) : scripts.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted border border-border rounded-xl">
              {tx("لا توجد سكربتات عامة منشورة لهذا الحساب حالياً.", "No public scripts published under this developer yet.")}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {scripts.map((s) => (
                <div key={s.slug} className="rounded-xl border border-border bg-surface-2/50 p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono uppercase">
                        {s.kind} · {s.language}
                      </span>
                      {s.isPrivateRuntime && (
                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                          <Lock className="w-3 h-3" />
                          {tx("محمي", "Private")}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-text">{tx(s.titleAr, s.titleEn)}</h3>
                    <p className="text-xs text-muted">{tx(s.descAr, s.descEn)}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-border/50 text-xs">
                    <div className="flex items-center gap-2.5 text-muted font-mono">
                      <span>
                        {s.users} {tx("تثبيت", "installs")}
                      </span>
                      {(reviewsMap[s.slug]?.count || s.rating !== null) && (
                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                          <Star className="w-3 h-3 fill-amber-400" />
                          <span>{reviewsMap[s.slug]?.avg ?? s.rating}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAdd(s)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-accent text-white font-semibold hover:bg-accent-hover"
                      >
                        <span>{tx("أضف للشارت", "Add to Chart")}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                      <Link
                        href="/chart"
                        className="px-2.5 py-1.5 rounded border border-border bg-surface text-muted hover:text-text"
                      >
                        {tx("الشارت", "Chart")}
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
