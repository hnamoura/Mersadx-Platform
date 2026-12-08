"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { CURATED_STORE_ITEMS, type StoreListing } from "@/lib/store-catalog";
import { useToast } from "@/lib/toast";
import { Store as StoreIcon, CheckCircle2, Star, ArrowUpRight, User, Lock } from "lucide-react";

export default function StorePage() {
  const { tx } = useLocale();
  const { addCustomScriptToChart, profile } = useChartStore();
  const { add: addToast } = useToast();
  const [filterKind, setFilterKind] = React.useState<"all" | "indicator" | "strategy">("all");
  const [communityItems, setCommunityItems] = React.useState<StoreListing[]>([]);
  const [claimedSlugs, setClaimedSlugs] = React.useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("mersadx:storeClaims");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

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
        const authorMap: Record<string, string> = {};
        if (ownerIds.length > 0) {
          try {
            const { data: authors } = await sb.rpc("list_public_script_authors", { p_owner_ids: ownerIds });
            if (Array.isArray(authors)) {
              for (const a of authors as any[]) {
                authorMap[String(a.id)] = String(a.display_name || a.username || "Creator");
              }
            }
          } catch {
            // Optional RPC before migration
          }
        }
        if (!active) return;
        setCommunityItems(
          rows.map((s) => ({
            slug: `community-${s.id}`,
            scriptId: s.id,
            ownerId: s.owner_id,
            developerKey: s.owner_id,
            developer: authorMap[s.owner_id] || `Dev ${s.owner_id.slice(0, 6)}`,
            titleAr: s.title,
            titleEn: s.title,
            kind: s.kind === "strategy" ? "strategy" : "indicator",
            language: s.language === "js_wasm" ? "js_wasm" : "mersadscript",
            isOverlay: Boolean(s.is_overlay),
            isPrivateRuntime: Boolean(s.is_private_runtime),
            rating: null,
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
  }, [profile]);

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
  const visible = allItems.filter((it) => filterKind === "all" || it.kind === filterKind);

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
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
          <div className="flex items-center gap-1.5 text-xs">
            {(
              [
                { id: "all", ar: "الكل", en: "All" },
                { id: "indicator", ar: "المؤشرات", en: "Indicators" },
                { id: "strategy", ar: "الاستراتيجيات", en: "Experts" },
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
            const isClaimed = claimedSlugs.includes(item.slug);
            return (
              <div key={item.slug} className="rounded-2xl liquid-card p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono uppercase">
                        {item.kind === "strategy" ? tx("استراتيجية", "Expert") : tx("مؤشر", "Indicator")}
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
                  <div className="h-20 rounded-lg border border-border bg-surface flex items-center justify-center px-3">
                    <svg viewBox="0 0 280 54" className="w-full h-12">
                      <polyline
                        fill="none"
                        stroke="#7c3aed"
                        strokeWidth="2"
                        points="4,42 35,34 70,38 110,18 150,24 190,10 230,16 276,8"
                      />
                      <polyline
                        fill="none"
                        stroke="#22c55e"
                        strokeWidth="1.2"
                        strokeDasharray="4 3"
                        points="4,46 90,46 140,28 276,28"
                      />
                    </svg>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs gap-2 flex-wrap">
                  <div className="flex items-center gap-3 text-muted">
                    <Link
                      href={`/developers/${encodeURIComponent(item.developerKey)}`}
                      className="inline-flex items-center gap-1 hover:text-accent transition-colors font-medium"
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>{item.developer}</span>
                    </Link>
                    {item.rating !== null && (
                      <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        {item.rating}
                      </span>
                    )}
                    <span className="font-mono">{item.users} {tx("تثبيت", "installs")}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isClaimed && (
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
                        isClaimed
                          ? "bg-up/15 border border-up/40 text-up"
                          : "bg-accent text-white hover:bg-accent-hover"
                      }`}
                    >
                      {isClaimed ? (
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
              </div>
            );
          })}
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
