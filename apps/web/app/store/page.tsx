"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { parseScriptInputDefs, resolveScriptInputValues, extractScriptCredit } from "@/lib/scripting/inputs";
import { CURATED_STORE_ITEMS, type StoreListing } from "@/lib/store-catalog";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate } from "@/lib/scripting/mersadscript/evaluator";
import { useToast } from "@/lib/toast";
import { Store as StoreIcon, CheckCircle2, Star, ArrowUpRight, User, Lock, ShieldCheck, RefreshCw } from "lucide-react";

const SAMPLE_PREVIEW_BARS = Array.from({ length: 32 }, (_, i) => {
  const base = 100 + Math.sin(i * 0.35) * 6 + i * 0.45;
  return { time: (i + 1) * 3600_000, open: base - 0.5, high: base + 1.2, low: base - 1.2, close: base, volume: 1000 + i * 20 };
});

function buildListingPreview(item: StoreListing): { mainPts: string; subPts: string } {
  if (!item.isPrivateRuntime && item.language === "mersadscript" && item.source.trim()) {
    try {
      const res = evaluate(parse(item.source), SAMPLE_PREVIEW_BARS);
      const vals = res.series[0]?.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) ?? [];
      if (vals.length >= 4) {
        const mn = Math.min(...vals);
        const mx = Math.max(...vals, mn + 1e-6);
        const toPts = (arr: number[]) =>
          arr
            .map((v, idx) => `${((idx / (arr.length - 1)) * 272 + 4).toFixed(1)},${(46 - ((v - mn) / (mx - mn)) * 38).toFixed(1)}`)
            .join(" ");
        const subVals = res.series[1]?.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) ?? [];
        return {
          mainPts: toPts(vals.slice(-24)),
          subPts: subVals.length >= 4 ? toPts(subVals.slice(-24)) : "4,44 276,22",
        };
      }
    } catch {
      // fallback cleanly to deterministic slug preview
    }
  }
  let h = 7;
  for (let i = 0; i < item.slug.length; i++) h = (h * 33 + item.slug.charCodeAt(i)) >>> 0;
  const pts = Array.from({ length: 9 }, (_, i) => {
    const x = 4 + i * 34;
    const y = 10 + ((h + i * 19 + ((i % 2) * 11)) % 34);
    return `${x},${y}`;
  }).join(" ");
  return { mainPts: pts, subPts: "4,46 90,46 140,28 276,28" };
}

export default function StorePage() {
  const { tx } = useLocale();
  const { addCustomScriptToChart, profile, activeIndicators, drawings, alerts, paperOrders, customScripts } = useChartStore();
  const { add: addToast } = useToast();
  const [filterKind, setFilterKind] = React.useState<"all" | "indicator" | "strategy" | "tool">("all");
  const [communityItems, setCommunityItems] = React.useState<StoreListing[]>([]);
  const [predictions, setPredictions] = React.useState<
    Array<{
      id: string;
      user_id?: string | null;
      author_name: string;
      symbol: string;
      timeframe: string;
      direction: "long" | "short";
      entry_price: number;
      stop_price: number;
      target_price: number;
      status: string;
      pnl_pct?: number | null;
      notes?: string | null;
    }>
  >([]);
  const [predSym, setPredSym] = React.useState("BTCUSDT");
  const [predDir, setPredDir] = React.useState<"long" | "short">("long");
  const [predEntry, setPredEntry] = React.useState("95000");
  const [predStop, setPredStop] = React.useState("92500");
  const [predTarget, setPredTarget] = React.useState("102000");
  const [completedChecklist, setCompletedChecklist] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("mersadx:firstWeek");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [claimedSlugs, setClaimedSlugs] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("mersadx:storeClaims");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [reviewsMap, setReviewsMap] = React.useState<
    Record<string, { avg: number; count: number; myRating?: number; myComment?: string }>
  >({});
  const [reviewSlug, setReviewSlug] = React.useState<string | null>(null);
  const [reviewStars, setReviewStars] = React.useState(5);
  const [reviewText, setReviewText] = React.useState("");
  const [reviewSaving, setReviewSaving] = React.useState(false);
  const [verifyingPredId, setVerifyingPredId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    let active = true;
    void sb
      .from("script_reviews")
      .select("target_slug,user_id,rating,comment")
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        const grouped: Record<string, { sum: number; count: number; myRating?: number; myComment?: string }> = {};
        for (const r of data as any[]) {
          const slug = String(r.target_slug || "");
          if (!slug) continue;
          if (!grouped[slug]) grouped[slug] = { sum: 0, count: 0 };
          grouped[slug].sum += Number(r.rating || 0);
          grouped[slug].count += 1;
          if (profile && String(r.user_id || "") === profile.id) {
            grouped[slug].myRating = Number(r.rating || 5);
            grouped[slug].myComment = r.comment ? String(r.comment) : "";
          }
        }
        const out: typeof reviewsMap = {};
        for (const [k, v] of Object.entries(grouped)) {
          out[k] = {
            avg: v.count > 0 ? Number((v.sum / v.count).toFixed(1)) : 0,
            count: v.count,
            myRating: v.myRating,
            myComment: v.myComment,
          };
        }
        setReviewsMap(out);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  const submitReview = async (item: StoreListing) => {
    const sb = getSupabaseClient();
    if (!sb || !profile) {
      addToast({ title: tx("سجّل دخولك أولاً لتقييم السكربت", "Sign in to submit a rating"), type: "warning" });
      return;
    }
    setReviewSaving(true);
    try {
      const { error } = await sb.from("script_reviews").upsert(
        {
          target_slug: item.slug,
          script_id: item.scriptId ?? null,
          user_id: profile.id,
          rating: reviewStars,
          comment: reviewText.trim() || null,
        },
        { onConflict: "target_slug,user_id" }
      );
      if (error) throw error;
      setReviewsMap((prev) => {
        const cur = prev[item.slug];
        const hadMine = Boolean(cur?.myRating);
        const nextCount = hadMine ? (cur?.count ?? 1) : (cur?.count ?? 0) + 1;
        const prevSum = (cur?.avg ?? 0) * (cur?.count ?? 0) - (cur?.myRating ?? 0);
        const nextAvg = Number(((prevSum + reviewStars) / Math.max(1, nextCount)).toFixed(1));
        return {
          ...prev,
          [item.slug]: { avg: nextAvg, count: nextCount, myRating: reviewStars, myComment: reviewText.trim() },
        };
      });
      setReviewSlug(null);
      setReviewText("");
      addToast({ title: tx("تم حفظ تقييمك بنجاح", "Review Saved"), type: "success" });
    } catch (err: any) {
      addToast({ title: tx("تعذر حفظ التقييم", "Review Failed"), description: err?.message, type: "error" });
    } finally {
      setReviewSaving(false);
    }
  };

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    let active = true;

    void (async () => {
      try {
        let rows: Script[] = [];
        const rpcRes = await sb.rpc("list_public_scripts", { p_limit: 40 });
        if (!rpcRes.error && Array.isArray(rpcRes.data)) {
          rows = rpcRes.data as Script[];
        } else {
          const fb = await sb
            .from("scripts")
            .select("id,owner_id,title,kind,language,source_code,is_overlay,is_public,is_private_runtime,description,downloads,created_at")
            .eq("is_public", true)
            .eq("is_private_runtime", false)
            .order("downloads", { ascending: false })
            .limit(40);
          if (Array.isArray(fb.data)) rows = fb.data as Script[];
        }
        if (!active || rows.length === 0) return;
        const ownerIds = Array.from(new Set(rows.map((r) => r.owner_id).filter(Boolean)));
        const authorMap: Record<string, { name: string; verified: boolean }> = {};
        if (ownerIds.length > 0) {
          try {
            const { data: authors } = await sb.rpc("list_public_script_authors", { p_owner_ids: ownerIds });
            if (Array.isArray(authors)) {
              for (const a of authors as any[]) {
                authorMap[String(a.id)] = {
                  name: String(a.display_name || a.username || "Creator"),
                  verified: Boolean(a.is_verified_creator),
                };
              }
            }
          } catch {
            // Optional RPC before migration
          }
        }
        if (!active) return;
        setCommunityItems(
          rows.map((s: any) => ({
            slug: `community-${s.id}`,
            scriptId: s.id,
            ownerId: s.owner_id,
            developerKey: s.owner_id,
            developer: authorMap[s.owner_id]?.name || `Dev ${String(s.owner_id).slice(0, 6)}`,
            developerVerified: Boolean(authorMap[s.owner_id]?.verified),
            isFeatured: Boolean(s.is_featured),
            titleAr: s.title,
            titleEn: s.title,
            kind: s.kind === "strategy" ? "strategy" : s.kind === "tool" ? "tool" : "indicator",
            language: s.language === "js_wasm" ? "js_wasm" : "mersadscript",
            isOverlay: Boolean(s.is_overlay),
            isPrivateRuntime: Boolean(s.is_private_runtime),
            rating: typeof s.rating_avg === "number" ? Number(Number(s.rating_avg).toFixed(1)) : null,
            ratingCount: Number(s.rating_count ?? 0),
            users: Number(s.downloads ?? 0),
            priceLabelAr: "مجتمع (مجاني)",
            priceLabelEn: "Community Free",
            descAr: s.description || "مؤشر منشور بواسطة مطوّر على MersadX.",
            descEn: s.description || "Public community script published on MersadX.",
            source: s.is_private_runtime ? "" : s.source_code,
            isCommunity: true,
          }))
        );
      } catch {
        // Offline or Supabase unavailable
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb
      .from("analyst_predictions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(12)
      .then(({ data }) => {
        if (Array.isArray(data)) setPredictions(data as any);
      });
    if (!profile) return;
    void sb
      .from("store_claims")
      .select("listing_slug")
      .eq("user_id", profile.id)
      .then(({ data }) => {
        if (Array.isArray(data)) {
          const list = data.map((r: any) => String(r.listing_slug));
          setClaimedSlugs(list);
          localStorage.setItem("mersadx:storeClaims", JSON.stringify(list));
        }
      });
    void sb
      .from("first_week_progress")
      .select("completed_steps")
      .eq("user_id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data && Array.isArray((data as any).completed_steps)) {
          setCompletedChecklist((data as any).completed_steps);
        }
      });
  }, [profile]);

  const onboardingSteps = [
    { id: "ind", ar: "إضافة أول مؤشر فني للشارت", en: "Add 1st technical indicator", done: activeIndicators.length > 0 || completedChecklist.includes("ind") },
    { id: "draw", ar: "رسم خط اتجاه أو فيبوناتشي", en: "Draw 1st trendline or Fib", done: drawings.length > 0 || completedChecklist.includes("draw") },
    { id: "alert", ar: "ضبط تنبيه سعري أو تيليجرام", en: "Configure 1st price/Telegram alert", done: alerts.length > 0 || completedChecklist.includes("alert") },
    { id: "paper", ar: "فتح أول صفقة تجريبية", en: "Execute 1st paper trade", done: paperOrders.length > 0 || completedChecklist.includes("paper") },
    { id: "script", ar: "تفعيل سكربت من المتجر أو محرر MersadScript", en: "Claim/Run 1st MersadScript", done: customScripts.length > 0 || claimedSlugs.length > 0 || completedChecklist.includes("script") },
  ];

  const toggleOnboardingStep = (stepId: string) => {
    const next = completedChecklist.includes(stepId)
      ? completedChecklist.filter((x) => x !== stepId)
      : [...completedChecklist, stepId];
    setCompletedChecklist(next);
    try {
      localStorage.setItem("mersadx:firstWeek", JSON.stringify(next));
    } catch {
      // ignore
    }
    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb.from("first_week_progress").upsert({ user_id: profile.id, completed_steps: next });
    }
  };

  const handleClaim = (item: StoreListing) => {
    const next = Array.from(new Set([...claimedSlugs, item.slug]));
    setClaimedSlugs(next);
    try {
      localStorage.setItem("mersadx:storeClaims", JSON.stringify(next));
    } catch {
      // ignore
    }
    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb
        .from("store_claims")
        .upsert(
          { user_id: profile.id, listing_slug: item.slug },
          { onConflict: "user_id,listing_slug" }
        );
    }
    if (sb && item.scriptId) {
      void sb.rpc("increment_script_download", { p_script_id: item.scriptId });
      setCommunityItems((prev) =>
        prev.map((c) => (c.slug === item.slug ? { ...c, users: c.users + 1 } : c))
      );
    }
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
    addToast({
      title: tx("تمت الإضافة لمنتجاتك", "Added to Your Chart"),
      description: tx(item.titleAr, item.titleEn),
      type: "success",
      duration: 2500,
    });
  };

  const allItems = [...CURATED_STORE_ITEMS, ...communityItems];
  const visible = allItems.filter((it) => filterKind === "all" || it.kind === (filterKind as string));

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/store" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8 flex-1 w-full">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2 mb-2">
              <StoreIcon className="w-7 h-7 text-accent" />
              <span>{tx("متجر المؤشرات والاستراتيجيات", "Indicator & Expert Store")}</span>
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "اكتشف مؤشرات واستراتيجيات المطورين الموثقين ومجتمع المنصة وأضفها للشارت بضغطة واحدة.",
                "Discover vetted & community-published technical indicators and experts, ready in one click."
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: "all", ar: "الكل", en: "All" },
                { id: "indicator", ar: "المؤشرات", en: "Indicators" },
                { id: "strategy", ar: "الاستراتيجيات", en: "Experts" },
                { id: "tool", ar: "أدوات الرسم", en: "Tools" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterKind(f.id)}
                className={`px-3 py-1.5 rounded-lg border ${
                  filterKind === f.id ? "border-accent bg-accent text-white" : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {tx(f.ar, f.en)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {visible.map((item) => {
            const isOnLiveChart = customScripts.some(
              (cs) =>
                (item.scriptId && cs.scriptId === item.scriptId) ||
                cs.title === item.titleEn ||
                cs.title === item.titleAr ||
                (!item.isPrivateRuntime && item.source && (cs.source ?? "").trim() === item.source.trim())
            );
            const revStat = reviewsMap[item.slug];
            const displayRating = revStat?.count ? revStat.avg : item.rating;
            const displayReviewCount = revStat?.count ?? item.ratingCount ?? 0;
            const isReviewOpen = reviewSlug === item.slug;
            return (
              <div key={item.slug} className="rounded-2xl liquid-card p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono uppercase">
                        {item.kind === "strategy"
                          ? tx("استراتيجية", "Expert")
                          : (item.kind as string) === "tool"
                            ? tx("أداة رسم", "Drawing Tool")
                            : tx("مؤشر", "Indicator")}
                      </span>
                      {item.isPrivateRuntime && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px]">
                          <Lock className="w-2.5 h-2.5" />
                          {tx("تشغيل خاص", "Private")}
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-up">{tx(item.priceLabelAr, item.priceLabelEn)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-text">{tx(item.titleAr, item.titleEn)}</h2>
                  <p className="text-xs text-muted leading-relaxed">{tx(item.descAr, item.descEn)}</p>
                  {(() => {
                    const attr = extractScriptCredit(item.source);
                    if (!attr.credit && !attr.sourceUrl) return null;
                    return (
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted">
                        {attr.credit && (
                          <span className="px-2 py-0.5 rounded-full border border-border bg-surface text-text/90">
                            {tx("فكرة / إسناد:", "Original Idea / Credit:")} {attr.credit}
                          </span>
                        )}
                        {attr.sourceUrl && (
                          <a
                            href={attr.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-accent hover:underline"
                          >
                            <span>{tx("المصدر", "Source")}</span>
                            <ArrowUpRight className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    );
                  })()}
                  {(() => {
                    const prev = buildListingPreview(item);
                    return (
                      <div className="h-20 rounded-lg border border-border bg-surface flex items-center justify-center px-3">
                        <svg viewBox="0 0 280 54" className="w-full h-12">
                          <polyline
                            fill="none"
                            stroke="#7c3aed"
                            strokeWidth="2"
                            points={prev.mainPts}
                          />
                          <polyline
                            fill="none"
                            stroke="#22c55e"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                            points={prev.subPts}
                          />
                        </svg>
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-3 pt-2 border-t border-border/60 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-3 text-muted flex-wrap">
                      <Link
                        href={`/developers/${encodeURIComponent(item.developerKey)}`}
                        className="inline-flex items-center gap-1 hover:text-accent transition-colors font-medium"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>{item.developer}</span>
                        {item.developerVerified && (
                          <span title={tx("مطور موثق", "Verified Creator")}>
                            <ShieldCheck className="w-3.5 h-3.5 text-up" />
                          </span>
                        )}
                      </Link>
                      {displayRating !== null ? (
                        <span className="inline-flex items-center gap-1 text-amber-400 font-mono">
                          <Star className="w-3.5 h-3.5 fill-amber-400" />
                          <span>{displayRating}</span>
                          {displayReviewCount > 0 && (
                            <span className="text-[10px] text-muted">({displayReviewCount})</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted/80">{tx("بلا تقييمات", "No reviews")}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isReviewOpen) {
                            setReviewSlug(null);
                          } else {
                            setReviewSlug(item.slug);
                            setReviewStars(revStat?.myRating ?? 5);
                            setReviewText(revStat?.myComment ?? "");
                          }
                        }}
                        className="text-[11px] text-accent hover:underline"
                      >
                        {revStat?.myRating ? tx("تعديل تقييمك", "Edit Review") : tx("أضف تقييم", "Rate")}
                      </button>
                      <span className="font-mono">{item.users} {tx("تثبيت", "installs")}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isOnLiveChart && (
                        <Link
                          href="/chart"
                          className="px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:border-accent text-text font-medium"
                        >
                          {tx("فتح الشارت", "Open Chart")}
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => handleClaim(item)}
                        className={`flex items-center gap-1 px-3.5 py-1.5 rounded-lg font-semibold transition-colors ${
                          isOnLiveChart
                            ? "bg-up/15 border border-up/40 text-up"
                            : "bg-accent text-white hover:bg-accent-hover"
                        }`}
                      >
                        {isOnLiveChart ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{tx("مضاف للشارت", "On Chart")}</span>
                          </>
                        ) : (
                          <>
                            <span>{tx("تفعيل على الشارت", "Add to Chart")}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isReviewOpen && (
                    <div className="p-3 rounded-xl border border-border bg-surface space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted">{tx("تقييمك (1-5 نجوم)", "Your Rating")}</span>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setReviewStars(n)}
                              className="p-0.5"
                              aria-label={`${n} stars`}
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  n <= reviewStars ? "fill-amber-400 text-amber-400" : "text-muted/40"
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder={tx("تعليق مختصر (اختياري)…", "Short feedback (optional)…")}
                        className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewSlug(null)}
                          className="px-2.5 py-1 rounded border border-border text-muted hover:text-text text-[11px]"
                        >
                          {tx("إلغاء", "Cancel")}
                        </button>
                        <button
                          type="button"
                          disabled={reviewSaving}
                          onClick={() => void submitReview(item)}
                          className="px-3 py-1 rounded bg-accent text-white font-semibold text-[11px] disabled:opacity-50"
                        >
                          {reviewSaving ? tx("جاري الحفظ…", "Saving…") : tx("حفظ التقييم", "Submit")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* First-Week Onboarding Checklist */}
        <section className="rounded-2xl liquid-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-text">
                {tx("دليل الأسبوع الأول الاحترافي", "First-Week Trader Onboarding Checklist")}
              </h2>
              <p className="text-xs text-muted">
                {tx("أكمل الخطوات الخمس لإتقان بيئة MersadX بالكامل.", "Complete these 5 milestones to master your MersadX desk.")}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-accent/15 text-accent font-mono text-xs font-semibold">
              {onboardingSteps.filter((s) => s.done).length}/5
            </span>
          </div>
          <div className="grid sm:grid-cols-5 gap-2 text-xs">
            {onboardingSteps.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => toggleOnboardingStep(st.id)}
                className={`p-2.5 rounded-xl border text-start transition-colors flex items-start gap-2 ${
                  st.done
                    ? "border-up/50 bg-up/10 text-text"
                    : "border-border bg-surface hover:border-accent/50 text-muted"
                }`}
              >
                <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${st.done ? "text-up" : "text-muted/40"}`} />
                <span className="leading-snug">{tx(st.ar, st.en)}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Verified Analyst Predictions Ledger */}
        <section className="rounded-2xl liquid-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-text">
                {tx("سجل توقعات المحللين الموثق", "Verified Analyst Predictions Ledger")}
              </h2>
              <p className="text-xs text-muted">
                {tx("توثيق غير قابل للتعديل لإعدادات الدخول والوقف والأهداف.", "Immutable R:R predictions tracked transparently by entry, stop, and target.")}
              </p>
            </div>
            {profile && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const entryP = Number(predEntry);
                  const stopP = Number(predStop);
                  const targetP = Number(predTarget);
                  if (
                    !predSym.trim() ||
                    !Number.isFinite(entryP) ||
                    entryP <= 0 ||
                    !Number.isFinite(stopP) ||
                    stopP <= 0 ||
                    !Number.isFinite(targetP) ||
                    targetP <= 0
                  ) {
                    addToast({
                      title: tx("بيانات غير صالحة", "Invalid Prediction"),
                      description: tx(
                        "يرجى إدخال رمز وسعر دخول ووقف وهدف أكبر من صفر.",
                        "Please enter a symbol and positive entry, stop, and target prices."
                      ),
                      type: "warning",
                    });
                    return;
                  }
                  const row = {
                    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `pred-${Date.now()}`,
                    user_id: profile.id,
                    author_name: profile.display_name || profile.username || "Analyst",
                    symbol: predSym.trim().toUpperCase(),
                    timeframe: "4h",
                    direction: predDir,
                    entry_price: entryP,
                    stop_price: stopP,
                    target_price: targetP,
                    status: "open",
                  };
                  const sb = getSupabaseClient();
                  if (sb) {
                    const { error } = await sb.from("analyst_predictions").insert(row);
                    if (error) {
                      addToast({
                        title: tx("فشل نشر التوقع", "Prediction Failed"),
                        description: error.message,
                        type: "error",
                      });
                      return;
                    }
                  }
                  setPredictions((prev) => [row, ...prev]);
                  addToast({ title: tx("تم نشر التوقع الموثق", "Prediction Logged"), type: "success" });
                }}
                className="flex flex-wrap items-center gap-1.5 text-xs"
              >
                <input dir="ltr" value={predSym} onChange={(e) => setPredSym(e.target.value)} className="w-20 rounded border border-border bg-surface px-1.5 py-1 font-mono" aria-label="Prediction symbol" />
                <select value={predDir} onChange={(e) => setPredDir(e.target.value as "long" | "short")} className="rounded border border-border bg-surface px-1.5 py-1 font-mono">
                  <option value="long">{tx("شراء", "LONG")}</option>
                  <option value="short">{tx("بيع", "SHORT")}</option>
                </select>
                <input dir="ltr" type="number" step="any" value={predEntry} onChange={(e) => setPredEntry(e.target.value)} placeholder={tx("دخول", "Entry")} className="w-20 rounded border border-border bg-surface px-1.5 py-1 font-mono" title={tx("سعر الدخول", "Entry")} />
                <input dir="ltr" type="number" step="any" value={predStop} onChange={(e) => setPredStop(e.target.value)} placeholder={tx("وقف", "Stop")} className="w-20 rounded border border-border bg-surface px-1.5 py-1 font-mono" title={tx("وقف الخسارة", "Stop")} />
                <input dir="ltr" type="number" step="any" value={predTarget} onChange={(e) => setPredTarget(e.target.value)} placeholder={tx("هدف", "Target")} className="w-20 rounded border border-border bg-surface px-1.5 py-1 font-mono" title={tx("الهدف", "Target")} />
                <button type="submit" className="px-2.5 py-1 rounded bg-accent text-white font-semibold">
                  {tx("نشر التوقع", "Publish Call")}
                </button>
              </form>
            )}
          </div>

          {predictions.length === 0 ? (
            <div className="text-xs text-muted py-4 text-center">
              {tx("لا توجد توقعات مسجلة حالياً — سجل دخولك لنشر أول توصية موثقة.", "No verified calls logged yet — sign in to publish your first tracked setup.")}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs font-mono">
              {predictions.map((p) => {
                const rr = Math.abs(p.target_price - p.entry_price) / Math.max(1e-9, Math.abs(p.entry_price - p.stop_price));
                const isAuthor = Boolean(profile && p.user_id === profile.id);
                const verifyOnServer = async (action: "auto" | "close") => {
                  const sb = getSupabaseClient();
                  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
                  if (!token) {
                    addToast({ title: tx("سجّل دخولك للتحقق", "Sign in required"), type: "warning" });
                    return;
                  }
                  setVerifyingPredId(p.id);
                  try {
                    const resp = await fetch(
                      `${getApiBaseUrl()}/api/v1/predictions/${encodeURIComponent(p.id)}/verify`,
                      {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({ action }),
                      }
                    );
                    const json = await resp.json().catch(() => ({}));
                    if (!resp.ok) throw new Error(json.detail || `Error ${resp.status}`);
                    if (json.resolved && json.prediction) {
                      setPredictions((prev) =>
                        prev.map((row) => (row.id === p.id ? { ...row, ...json.prediction } : row))
                      );
                      addToast({
                        title: tx("تم التحقق الموثق من الخادم", "Server Verification Complete"),
                        description: `${json.prediction.status} (${json.prediction.pnl_pct}%)`,
                        type: "success",
                      });
                    } else {
                      addToast({
                        title: tx("التوقع ما زال مفتوحاً", "Call Still Active"),
                        description: `${tx("آخر سعر:", "Last price:")} ${json.last_price} (${json.unrealized_pnl_pct >= 0 ? "+" : ""}${json.unrealized_pnl_pct}%)`,
                        type: "info",
                      });
                    }
                  } catch (err: any) {
                    addToast({
                      title: tx("فشل التحقق", "Verification Failed"),
                      description: err?.message,
                      type: "error",
                    });
                  } finally {
                    setVerifyingPredId(null);
                  }
                };
                const statusLabel =
                  p.status === "hit_tp"
                    ? tx("تحقق الهدف", "HIT TP")
                    : p.status === "hit_sl"
                      ? tx("ضرب الوقف", "HIT SL")
                      : p.status === "closed"
                        ? tx("مغلق", "CLOSED")
                        : tx("مفتوح", "OPEN");
                return (
                  <div key={p.id} className="p-3 rounded-xl border border-border bg-surface space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span dir="ltr" className="font-bold text-text">{p.symbol} · {p.timeframe}</span>
                      <span className={p.direction === "long" ? "text-up font-bold" : "text-down font-bold"}>
                        {p.direction === "long" ? tx("شراء", "LONG") : tx("بيع", "SHORT")}{" "}
                        <span dir="ltr">({rr.toFixed(1)}R)</span>
                      </span>
                    </div>
                    <div dir="ltr" className="text-muted text-[11px]">
                      E: {p.entry_price} · SL: {p.stop_price} · TP: {p.target_price}
                    </div>
                    <div className="flex items-center justify-between pt-1 text-[10px]">
                      <span className="text-muted font-sans">{p.author_name}</span>
                      <div className="flex items-center gap-1.5">
                        {p.pnl_pct !== undefined && p.pnl_pct !== null && (
                          <span dir="ltr" className={p.pnl_pct >= 0 ? "text-up font-bold" : "text-down font-bold"}>
                            {p.pnl_pct >= 0 ? `+${p.pnl_pct}%` : `${p.pnl_pct}%`}
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-surface-2 uppercase text-accent">{statusLabel}</span>
                      </div>
                    </div>
                    {(isAuthor || profile?.role === "admin") && p.status === "open" && (
                      <div className="flex items-center gap-1.5 pt-1 border-t border-border/50 text-[10px] font-sans">
                        <button
                          type="button"
                          disabled={verifyingPredId === p.id}
                          onClick={() => void verifyOnServer("auto")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent/15 text-accent hover:bg-accent/25 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${verifyingPredId === p.id ? "animate-spin" : ""}`} />
                          <span>{tx("تحقق بالشموع الحية", "Verify Live Price")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={verifyingPredId === p.id}
                          onClick={() => void verifyOnServer("close")}
                          className="px-2 py-0.5 rounded border border-border bg-surface-2 text-muted hover:text-text ms-auto disabled:opacity-50"
                        >
                          {tx("إغلاق بالسعر الحالي", "Close at Market")}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <MobileNav />
    </div>
  );
}
