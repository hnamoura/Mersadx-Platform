"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { useToast } from "@/lib/toast";
import { Store as StoreIcon, CheckCircle2, Star, ArrowUpRight, User } from "lucide-react";

const STORE_ITEMS = [
  {
    slug: "smc-liquidity-sweep",
    titleAr: "كاشف سحب السيولة والأوردر بلوك",
    titleEn: "SMC Liquidity Sweep & Order Block",
    kind: "indicator",
    developer: "MersadLab",
    rating: 4.9,
    users: 1420,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد قمم وقيعان السيولة المكسورة مع مناطق الطلب المؤسسية FVG وOB تلقائياً.",
    descEn: "Highlights institutional stop-hunts, fair value gaps, and unmitigated order blocks.",
    source: `indicator "SMC Liquidity Pro" overlay
input lb = 20 "Sweep Lookback" (5..100)
let hh = highest(high, lb)
let ll = lowest(low, lb)
draw hh name "BSL" color blue width 1 style dashed
draw ll name "SSL" color orange width 1 style dashed`,
  },
  {
    slug: "adaptive-vwap-expert",
    titleAr: "خبير التداول على VWAP والانحراف",
    titleEn: "Mean Reversion VWAP Expert",
    kind: "strategy",
    developer: "QuantArabia",
    rating: 4.8,
    users: 890,
    priceLabelAr: "مجاني (نسخة المجتمع)",
    priceLabelEn: "Free Community",
    descAr: "استراتيجية ارتداد آلية تدخل عند انحراف السعر عن المتوسط الحجمي مع تقرير R:R كامل.",
    descEn: "Automated mean-reversion strategy with full trade list and drawdown telemetry.",
    source: `strategy "Adaptive Mean Expert" overlay
input len = 21 "Period" (5..100)
let mid = ema(close, len)
let dev = stdev(close, len)
draw mid + dev name "Upper" color red width 1
draw mid - dev name "Lower" color green width 1
if crossup(close, mid - dev) then
  buy
end
if crossdown(close, mid + dev) then
  sell
end`,
  },
  {
    slug: "gold-session-breakout",
    titleAr: "كسر جلسات الذهب والفوركس",
    titleEn: "London / NY Session Range Breakout",
    kind: "indicator",
    developer: "Dr. Mahdy Lab",
    rating: 4.7,
    users: 1150,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يرصد نطاق التجميع للجلسة الآسيوية وإشارات الاختراق الحقيقي في لندن ونيويورك.",
    descEn: "Tracks range contraction into high-probability London/NY breakout triggers.",
    source: `indicator "Session Breakout" overlay
input len = 14 "ATR Window" (5..50)
let hi = highest(high, len)
let lo = lowest(low, len)
draw hi name "Range High" color green width 1
draw lo name "Range Low" color red width 1`,
  },
  {
    slug: "btc-dominance-macro",
    titleAr: "مؤشر دوران السيولة مع البيتكوين",
    titleEn: "BTC Cross-Market Liquidity Gauge",
    kind: "indicator",
    developer: "CryptoPulse",
    rating: 4.9,
    users: 740,
    priceLabelAr: "مجاني",
    priceLabelEn: "Free",
    descAr: "يستخدم بيانات BTCUSDT المتقاطعة لقياس تفوق العملات البديلة عبر دالة other().",
    descEn: "Cross-symbol script benchmarking active chart performance vs BTCUSDT.",
    source: `indicator "BTC Benchmark" pane
let btc = other("BTCUSDT", "close")
let rel = (close / btc) * 1000
draw rel name "RelStrength" color purple width 2`,
  },
];

export default function StorePage() {
  const { tx } = useLocale();
  const { addCustomScriptToChart, profile } = useChartStore();
  const { add: addToast } = useToast();
  const [filterKind, setFilterKind] = React.useState<"all" | "indicator" | "strategy">("all");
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

  const handleClaim = (item: (typeof STORE_ITEMS)[number]) => {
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
    addCustomScriptToChart({
      title: tx(item.titleAr, item.titleEn),
      overlay: !item.source.includes(" pane"),
      source: item.source,
      language: "mersadscript",
      inputs: {},
      inputDefs: [],
      result: { series: [], markers: [], alerts: [] },
    });
    addToast({
      title: tx("تمت الإضافة لمنتجاتك", "Added to Your Chart"),
      description: tx(item.titleAr, item.titleEn),
      type: "success",
      duration: 2500,
    });
  };

  const visible = STORE_ITEMS.filter((it) => filterKind === "all" || it.kind === filterKind);

  return (
    <div className="min-h-screen bg-surface text-text">
      <MarketingNav activePath="/store" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2 mb-2">
              <StoreIcon className="w-7 h-7 text-accent" />
              <span>{tx("متجر المؤشرات والاستراتيجيات", "Indicator & Expert Store")}</span>
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "اكتشف مؤشرات واستراتيجيات المطورين الموثقين وأضفها للشارت بضغطة واحدة.",
                "Discover vetted technical indicators and strategy experts built in MersadScript."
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
              <div key={item.slug} className="rounded-xl border border-border bg-surface-2/60 p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="px-2 py-0.5 rounded bg-accent/15 text-accent font-mono uppercase">
                      {item.kind === "strategy" ? tx("استراتيجية", "Expert") : tx("مؤشر", "Indicator")}
                    </span>
                    <span className="font-semibold text-up">{tx(item.priceLabelAr, item.priceLabelEn)}</span>
                  </div>
                  <h2 className="text-lg font-bold text-text">{tx(item.titleAr, item.titleEn)}</h2>
                  <p className="text-xs text-muted leading-relaxed">{tx(item.descAr, item.descEn)}</p>
                  {/* Reference Preview Chart SVG */}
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

                <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                  <div className="flex items-center gap-3 text-muted">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      {item.developer}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono">
                      <Star className="w-3.5 h-3.5 fill-amber-400" />
                      {item.rating}
                    </span>
                    <span className="font-mono">{item.users} {tx("مستخدم", "users")}</span>
                  </div>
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
            );
          })}
        </div>
      </main>
    </div>
  );
}
