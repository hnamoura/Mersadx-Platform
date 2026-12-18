"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import { parseScriptInputDefs, resolveScriptInputValues, extractScriptInfo } from "@/lib/scripting/inputs";
import { extractOtherSymbolRefs } from "@/lib/scripting/other-loader";
import { ScriptInfoBadges } from "@/components/scripting/ScriptInfoBadges";
import { CURATED_STORE_ITEMS, type StoreListing } from "@/lib/store-catalog";
import {
  CURATED_STORE_BUNDLES,
  resolveBundleItems,
  loadScriptThumbnails,
  type StoreBundle,
} from "@/lib/store-bundles";
import { SellerDashboardModal } from "@/components/store/SellerDashboardModal";
import { fetchIntroPreview } from "@/lib/market-data";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate, type Candle, type StrategyReport } from "@/lib/scripting/mersadscript/evaluator";
import { useToast } from "@/lib/toast";
import {
  Store as StoreIcon,
  CheckCircle2,
  Star,
  ArrowUpRight,
  User,
  Lock,
  ShieldCheck,
  Search,
  MessageSquare,
  Package,
  LayoutDashboard,
  Sparkles,
} from "lucide-react";

const SAMPLE_PREVIEW_BARS: Candle[] = Array.from({ length: 48 }, (_, i) => {
  const base = 100 + Math.sin(i * 0.35) * 6 + i * 0.45;
  return { time: (i + 1) * 3600_000, open: base - 0.5, high: base + 1.2, low: base - 1.2, close: base, volume: 1000 + i * 20 };
});

interface PreviewSummary {
  mainPts: string;
  subPts: string;
  candlesSlice: Candle[];
  strategy: StrategyReport | null;
}

function buildListingPreview(item: StoreListing, bars: Candle[]): PreviewSummary {
  const candlesSlice = bars.slice(-24);
  if (!item.isPrivateRuntime && item.language === "mersadscript" && item.source.trim()) {
    try {
      const res = evaluate(parse(item.source), bars);
      const vals = res.series[0]?.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) ?? [];
      if (vals.length >= 4) {
        const sliced = vals.slice(-24);
        const subVals = (res.series[1]?.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) ?? []).slice(-24);
        const allVals = item.isOverlay
          ? [...sliced, ...subVals, ...candlesSlice.map((b) => b.low), ...candlesSlice.map((b) => b.high)]
          : [...sliced, ...subVals];
        const mn = Math.min(...allVals);
        const mx = Math.max(...allVals, mn + 1e-6);
        const toPts = (arr: number[]) =>
          arr
            .map((v, idx) => `${((idx / Math.max(1, arr.length - 1)) * 272 + 4).toFixed(1)},${(46 - ((v - mn) / (mx - mn)) * 38).toFixed(1)}`)
            .join(" ");
        return {
          mainPts: toPts(sliced),
          subPts: subVals.length >= 4 ? toPts(subVals) : "",
          candlesSlice,
          strategy: res.strategy && res.strategy.totalTrades > 0 ? res.strategy : null,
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
  return { mainPts: pts, subPts: "4,46 90,46 140,28 276,28", candlesSlice, strategy: null };
}

const ScriptPreviewMini = React.memo(function ScriptPreviewMini({
  item,
  bars,
}: {
  item: StoreListing;
  bars: Candle[];
}) {
  const { tx } = useLocale();
  const prev = React.useMemo(() => buildListingPreview(item, bars), [item, bars]);
  const candleBars = React.useMemo(() => {
    const cs = prev.candlesSlice;
    if (cs.length === 0) return null;
    const mn = Math.min(...cs.map((b) => b.low));
    const mx = Math.max(...cs.map((b) => b.high), mn + 1e-6);
    const toY = (v: number) => 46 - ((v - mn) / (mx - mn)) * 38;
    return cs.map((b, i) => {
      const x = (i / Math.max(1, cs.length - 1)) * 272 + 4;
      return {
        x,
        yH: toY(b.high),
        yL: toY(b.low),
        yTop: Math.min(toY(b.open), toY(b.close)),
        h: Math.max(1.5, Math.abs(toY(b.close) - toY(b.open))),
        up: b.close >= b.open,
      };
    });
  }, [prev.candlesSlice]);

  return (
    <div className="space-y-1.5">
      <div className="h-20 rounded-lg border border-border bg-surface flex items-center justify-center px-3">
        <svg viewBox="0 0 280 54" className="w-full h-14">
          {candleBars &&
            candleBars.map((c, idx) => (
              <g key={idx} opacity={item.isOverlay ? 0.45 : 0.2}>
                <line x1={c.x} x2={c.x} y1={c.yH} y2={c.yL} stroke={c.up ? "#089981" : "#f23645"} strokeWidth="1" />
                <rect x={c.x - 2} y={c.yTop} width="4" height={c.h} fill={c.up ? "#089981" : "#f23645"} />
              </g>
            ))}
          <polyline fill="none" stroke="#7c3aed" strokeWidth="2" points={prev.mainPts} />
          {prev.subPts && (
            <polyline fill="none" stroke="#22c55e" strokeWidth="1.2" strokeDasharray="4 3" points={prev.subPts} />
          )}
        </svg>
      </div>
      {prev.strategy && (
        <div dir="ltr" className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted">
          <span className="px-2 py-0.5 rounded bg-surface border border-border/60">
            {prev.strategy.totalTrades} {tx("صفقة", "trades")}
          </span>
          <span className="px-2 py-0.5 rounded bg-surface border border-border/60 text-up">
            {prev.strategy.winRate.toFixed(0)}% {tx("فوز", "WR")}
          </span>
          <span className="px-2 py-0.5 rounded bg-surface border border-border/60">
            PF {Number.isFinite(prev.strategy.profitFactor) ? prev.strategy.profitFactor.toFixed(2) : "∞"}
          </span>
        </div>
      )}
    </div>
  );
});

export default function StorePage() {
  const { tx } = useLocale();
  const { addCustomScriptToChart, profile, activeIndicators, drawings, alerts, paperOrders, customScripts } = useChartStore();
  const { add: addToast } = useToast();
  const [filterKind, setFilterKind] = React.useState<"all" | "indicator" | "strategy" | "tool">("all");
  const [filterLang, setFilterLang] = React.useState<"all" | "mersadscript" | "js_wasm">("all");
  const [sortBy, setSortBy] = React.useState<"installs" | "rating" | "title">("installs");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [communityItems, setCommunityItems] = React.useState<StoreListing[]>([]);
  const [previewBars, setPreviewBars] = React.useState<Candle[]>(SAMPLE_PREVIEW_BARS);
  const [expandedCommentsSlug, setExpandedCommentsSlug] = React.useState<string | null>(null);
  const [reviewsListMap, setReviewsListMap] = React.useState<
    Record<string, Array<{ rating: number; comment: string; createdAt?: string; isMine?: boolean }>>
  >({});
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
  const [sellerModalOpen, setSellerModalOpen] = React.useState(false);
  const [expandedBundleId, setExpandedBundleId] = React.useState<string | null>(null);
  const [scriptThumbnails, setScriptThumbnails] = React.useState<Record<string, string>>(() =>
    loadScriptThumbnails()
  );

  React.useEffect(() => {
    let active = true;
    void fetchIntroPreview("BTCUSDT", "1h").then((payload) => {
      if (!active || !payload?.candles?.length) return;
      const mapped: Candle[] = payload.candles.slice(-64).map((c) => ({
        time: Number(c.timestamp ?? 0),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }));
      if (mapped.length >= 16) setPreviewBars(mapped);
    });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    let active = true;
    const slugs = Array.from(
      new Set([...CURATED_STORE_ITEMS.map((i) => i.slug), ...communityItems.map((i) => i.slug)])
    );
    if (slugs.length === 0) return;
    void sb
      .from("script_reviews")
      .select("target_slug,user_id,rating,comment,created_at")
      .in("target_slug", slugs)
      .order("created_at", { ascending: false })
      .limit(250)
      .then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        const grouped: Record<string, { sum: number; count: number; myRating?: number; myComment?: string }> = {};
        const listMap: Record<string, Array<{ rating: number; comment: string; createdAt?: string; isMine?: boolean }>> = {};
        for (const r of data as any[]) {
          const slug = String(r.target_slug || "");
          if (!slug) continue;
          if (!grouped[slug]) grouped[slug] = { sum: 0, count: 0 };
          const ratingNum = Number(r.rating || 0);
          grouped[slug].sum += ratingNum;
          grouped[slug].count += 1;
          const isMine = Boolean(profile && String(r.user_id || "") === profile.id);
          if (isMine) {
            grouped[slug].myRating = Number(r.rating || 5);
            grouped[slug].myComment = r.comment ? String(r.comment) : "";
          }
          if (r.comment && String(r.comment).trim()) {
            if (!listMap[slug]) listMap[slug] = [];
            listMap[slug].push({
              rating: ratingNum,
              comment: String(r.comment).trim(),
              createdAt: typeof r.created_at === "string" ? r.created_at : undefined,
              isMine,
            });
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
        setReviewsListMap(listMap);
      });
    return () => {
      active = false;
    };
  }, [profile, communityItems]);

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
    if (!sb || !profile) return;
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

  const handleClaim = (item: StoreListing, opts?: { silent?: boolean }) => {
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
    const otherNeeds = !item.isPrivateRuntime ? extractOtherSymbolRefs(item.source, inputs) : [];
    addCustomScriptToChart({
      title: tx(item.titleAr, item.titleEn),
      overlay: item.isOverlay,
      source: item.isPrivateRuntime ? "" : item.source,
      language: item.language,
      scriptId: item.scriptId,
      isPrivateRuntime: item.isPrivateRuntime,
      ...(otherNeeds.length > 0 ? { otherNeeds } : {}),
      inputs,
      inputDefs,
      result: { series: [], markers: [], alerts: [] },
    });
    if (!opts?.silent) {
      addToast({
        title: tx("تمت الإضافة لمنتجاتك", "Added to Your Chart"),
        description: tx(item.titleAr, item.titleEn),
        type: "success",
        duration: 2500,
      });
    }
  };

  const handlePreviewBundle = (bundle: StoreBundle) => {
    const items = resolveBundleItems(bundle, allItems);
    if (items.length === 0) return;
    let added = 0;
    for (const item of items) {
      const alreadyOnChart = customScripts.some(
        (cs) =>
          (item.scriptId && cs.scriptId === item.scriptId) ||
          cs.title === item.titleEn ||
          cs.title === item.titleAr ||
          (!item.isPrivateRuntime && item.source && (cs.source ?? "").trim() === item.source.trim())
      );
      if (!alreadyOnChart) {
        handleClaim(item, { silent: true });
        added += 1;
      }
    }
    addToast({
      title:
        added > 0
          ? tx(`تمت إضافة ${added} سكربتات من الحزمة للشارت`, `Added ${added} bundle scripts to chart`)
          : tx("جميع سكربتات الحزمة مضافة بالفعل على الشارت", "All bundle scripts are already on your chart"),
      description: tx(bundle.titleAr, bundle.titleEn),
      type: "success",
      duration: 3000,
    });
  };

  const allItems = React.useMemo(() => [...CURATED_STORE_ITEMS, ...communityItems], [communityItems]);
  const visible = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems
      .filter((it) => filterKind === "all" || it.kind === (filterKind as string))
      .filter((it) => filterLang === "all" || it.language === filterLang)
      .filter(
        (it) =>
          !q ||
          it.titleEn.toLowerCase().includes(q) ||
          it.titleAr.toLowerCase().includes(q) ||
          it.descEn.toLowerCase().includes(q) ||
          it.developer.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (sortBy === "title") return a.titleEn.localeCompare(b.titleEn);
        if (sortBy === "rating") {
          const ra = reviewsMap[a.slug]?.avg ?? a.rating ?? 0;
          const rb = reviewsMap[b.slug]?.avg ?? b.rating ?? 0;
          return rb - ra || b.users - a.users;
        }
        return b.users - a.users;
      });
  }, [allItems, filterKind, filterLang, searchQuery, sortBy, reviewsMap]);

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
            <button
              type="button"
              onClick={() => setSellerModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-accent/40 bg-accent/10 text-accent font-semibold hover:bg-accent/20 transition-colors me-1"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>{tx("لوحة البائع", "Seller Dashboard")}</span>
            </button>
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

        {/* Product Bundles */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-text flex items-center gap-2">
                <Package className="w-5 h-5 text-accent" />
                <span>{tx("حزم المؤشرات المجمعة", "Product Bundles")}</span>
              </h2>
              <p className="text-xs text-muted">
                {tx(
                  "فعّل مجموعة متكاملة من مؤشرات واستراتيجيات MersadScript بخصومات الحزم ومعاينة فورية بضغطة واحدة.",
                  "Bundle complementary MersadScript indicators and experts with bundle discounts and 1-click chart preview."
                )}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-up/15 border border-up/30 text-up text-xs font-semibold">
              <Sparkles className="w-3 h-3" />
              {tx("مجاني خلال الإطلاق", "Free During Launch")}
            </span>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {CURATED_STORE_BUNDLES.map((bundle) => {
              const items = resolveBundleItems(bundle, allItems);
              const isExpanded = expandedBundleId === bundle.id;
              const allOnChart =
                items.length > 0 &&
                items.every((item) =>
                  customScripts.some(
                    (cs) =>
                      (item.scriptId && cs.scriptId === item.scriptId) ||
                      cs.title === item.titleEn ||
                      cs.title === item.titleAr ||
                      (!item.isPrivateRuntime && item.source && (cs.source ?? "").trim() === item.source.trim())
                  )
                );
              return (
                <div
                  key={bundle.id}
                  className={`rounded-2xl liquid-card bg-gradient-to-br ${bundle.accentClass} p-4 flex flex-col justify-between gap-3`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded bg-surface/80 border border-border/60 text-text font-medium">
                        {tx(bundle.badgeAr, bundle.badgeEn)}
                      </span>
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded bg-up/15 text-up border border-up/30 font-mono font-bold"
                      >
                        -{bundle.discountPercent}%
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-text leading-snug">
                      {tx(bundle.titleAr, bundle.titleEn)}
                    </h3>
                    <p className="text-xs text-muted leading-relaxed">
                      {tx(bundle.descAr, bundle.descEn)}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {items.map((it) => (
                        <span
                          key={it.slug}
                          className="px-2 py-0.5 rounded-md bg-surface/80 border border-border/60 text-[11px] text-text/90"
                        >
                          {tx(it.titleAr, it.titleEn).split(" ")[0]}{" "}
                          {it.kind === "strategy" ? tx("(خبير)", "(Expert)") : ""}
                        </span>
                      ))}
                    </div>
                    {isExpanded && (
                      <ul className="mt-1 p-2.5 rounded-xl bg-surface/80 border border-border/60 space-y-1 text-[11px] text-text/90">
                        {items.map((it) => (
                          <li key={it.slug} className="flex items-center justify-between gap-2">
                            <span className="truncate">{tx(it.titleAr, it.titleEn)}</span>
                            <span className="text-muted shrink-0 uppercase font-mono text-[10px]">
                              {it.kind}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-2 border-t border-border/60">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span dir="ltr" className="font-mono text-base font-bold text-up">
                          ${bundle.bundlePriceUsd}
                        </span>
                        <span dir="ltr" className="font-mono text-xs text-muted line-through">
                          ${bundle.originalPriceUsd}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBundleId((prev) => (prev === bundle.id ? null : bundle.id))
                        }
                        className="text-[11px] text-accent hover:underline font-medium"
                      >
                        {isExpanded
                          ? tx("إخفاء المحتويات", "Hide Scripts")
                          : tx(`عرض ${items.length} سكربتات`, `Inspect ${items.length} Scripts`)}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePreviewBundle(bundle)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          allOnChart
                            ? "bg-up/15 border border-up/40 text-up"
                            : "bg-accent text-white hover:bg-accent-hover"
                        }`}
                      >
                        {allOnChart ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{tx("مضافة للشارت", "Loaded on Chart")}</span>
                          </>
                        ) : (
                          <>
                            <span>{tx("معاينة الحزمة على الشارت", "1-Click Preview")}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                      {allOnChart && (
                        <Link
                          href="/chart"
                          className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs text-text hover:border-accent font-medium"
                        >
                          {tx("الشارت", "Open")}
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tx("ابحث عن مؤشر أو مطور…", "Search scripts or developers…")}
              className="w-full rounded-lg border border-border bg-surface-2 ps-8 pe-3 py-1.5 text-text outline-none focus:border-accent"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "mersadscript", "js_wasm"] as const).map((langKey) => (
              <button
                key={langKey}
                type="button"
                onClick={() => setFilterLang(langKey)}
                className={`px-2.5 py-1 rounded border ${
                  filterLang === langKey ? "border-primary bg-primary/15 text-primary font-semibold" : "border-border text-muted"
                }`}
              >
                {langKey === "all" ? tx("كل اللغات", "All Runtimes") : langKey === "mersadscript" ? "MersadScript" : "JS / WASM"}
              </button>
            ))}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "installs" | "rating" | "title")}
              className="rounded border border-border bg-surface-2 px-2.5 py-1 text-text"
              aria-label={tx("ترتيب حسب", "Sort by")}
            >
              <option value="installs">{tx("الأكثر تثبيتاً", "Most Installed")}</option>
              <option value="rating">{tx("الأعلى تقييماً", "Highest Rated")}</option>
              <option value="title">{tx("أبجدي A-Z", "Title A-Z")}</option>
            </select>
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
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-xs">
                          <Lock className="w-2.5 h-2.5" />
                          {tx("تشغيل خاص", "Private")}
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-up">{tx(item.priceLabelAr, item.priceLabelEn)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-text">{tx(item.titleAr, item.titleEn)}</h2>
                  {(() => {
                    const info = extractScriptInfo(item.source);
                    const descText =
                      info.description && (!item.isCommunity || item.descEn.startsWith("Public community script"))
                        ? info.description
                        : tx(item.descAr, item.descEn);
                    return (
                      <>
                        <p className="text-xs text-muted leading-relaxed">{descText}</p>
                        <ScriptInfoBadges info={info} />
                      </>
                    );
                  })()}
                  {item.scriptId && scriptThumbnails[item.scriptId] ? (
                    <div className="h-24 rounded-lg border border-border bg-surface overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={scriptThumbnails[item.scriptId]}
                        alt={tx(item.titleAr, item.titleEn)}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <ScriptPreviewMini item={item} bars={previewBars} />
                  )}
                </div>

                <div className="space-y-3 pt-2 border-t border-border/60 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-3 text-muted flex-wrap">
                      <Link
                        href={`/developers/${encodeURIComponent(item.developerKey)}`}
                        className="inline-flex items-center gap-1 hover:text-accent transition-colors font-medium"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>{extractScriptInfo(item.source).author || item.developer}</span>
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
                            <span className="text-xs text-muted">({displayReviewCount})</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-xs text-muted/80">{tx("بلا تقييمات", "No reviews")}</span>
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
                        className="text-xs text-accent hover:underline"
                      >
                        {revStat?.myRating ? tx("تعديل تقييمك", "Edit Review") : tx("أضف تقييم", "Rate")}
                      </button>
                      {(reviewsListMap[item.slug]?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCommentsSlug((prev) => (prev === item.slug ? null : item.slug))
                          }
                          className="inline-flex items-center gap-1 text-xs text-muted hover:text-text"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>{reviewsListMap[item.slug].length}</span>
                        </button>
                      )}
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

                  {expandedCommentsSlug === item.slug && (reviewsListMap[item.slug]?.length ?? 0) > 0 && (
                    <div className="p-2.5 rounded-xl border border-border/70 bg-surface/80 space-y-1.5 max-h-36 overflow-y-auto">
                      {reviewsListMap[item.slug].map((rev, rIdx) => (
                        <div key={rIdx} className="text-xs border-b last:border-b-0 border-border/40 pb-1 last:pb-0">
                          <div className="flex items-center justify-between text-amber-400">
                            <span dir="ltr">{"★".repeat(Math.max(1, Math.min(5, rev.rating)))}</span>
                            {rev.createdAt && (
                              <span dir="ltr" className="text-muted font-mono">{rev.createdAt.slice(0, 10)}</span>
                            )}
                          </div>
                          <p className="text-text/90 mt-0.5">{rev.comment}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {isReviewOpen && (
                    <div className="p-3 rounded-xl border border-border bg-surface space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted">{tx("تقييمك (1-5 نجوم)", "Your Rating")}</span>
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
                          className="px-2.5 py-1 rounded border border-border text-muted hover:text-text text-xs"
                        >
                          {tx("إلغاء", "Cancel")}
                        </button>
                        <button
                          type="button"
                          disabled={reviewSaving}
                          onClick={() => void submitReview(item)}
                          className="px-3 py-1 rounded bg-accent text-white font-semibold text-xs disabled:opacity-50"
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

        <section className="rounded-2xl liquid-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-text">
              {tx("أفكار التداول وتوقعات المحللين", "Verified Trade Ideas & Analyst Calls")}
            </h2>
            <p className="text-xs text-muted">
              {tx(
                "انتقل سجل التوصيات الموثق إلى صفحة أفكار التداول المخصصة مع إرفاق الشارت وتصنيف المحللين.",
                "Live R:R trade ideas, thesis notes, and verified win-rate rankings now live in the dedicated Trade Ideas hub."
              )}
            </p>
          </div>
          <Link
            href="/ideas"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover shrink-0"
          >
            <span>{tx("تصفح أفكار التداول", "Open Trade Ideas")}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      </main>
      <SellerDashboardModal
        open={sellerModalOpen}
        onClose={() => setSellerModalOpen(false)}
        onThumbnailsChanged={setScriptThumbnails}
        onScriptUpdated={(updated) => {
          setCommunityItems((prev) =>
            prev.map((c) =>
              c.scriptId === updated.id
                ? {
                    ...c,
                    isPrivateRuntime: Boolean(updated.is_private_runtime),
                    source: updated.is_private_runtime ? "" : updated.source_code,
                  }
                : c
            )
          );
        }}
      />
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
