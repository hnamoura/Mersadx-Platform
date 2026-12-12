"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { IntroChartPreview } from "@/components/intro/IntroChartPreview";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useChartStore } from "@/lib/store";
import { useSiteConfig } from "@/lib/site-config";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import {
  fetchIntroPreview,
  type IntroPreviewPayload,
} from "@/lib/market-data";
import {
  ArrowRight,
  Bell,
  BookOpen,
  CandlestickChart,
  Code2,
  Compass,
  Globe2,
  KeyRound,
  Layers,
  LogIn,
  Play,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Waves,
} from "lucide-react";

type TickerPill = {
  sym: string;
  label: string;
  price?: number;
  pct?: number;
  isPctMetric?: boolean;
  isBillions?: boolean;
};

export function IntroShowcase({ activePath = "/intro" }: { activePath?: "/" | "/intro" }) {
  const { tx } = useLocale();
  const { profile, authLoading, setAuthModalOpen } = useChartStore();
  const { siteConfig } = useSiteConfig();
  const { tickers } = useBinanceTickers();

  const [selectedSymbol, setSelectedSymbol] = React.useState("BTCUSDT");
  const [stripQuotes, setStripQuotes] = React.useState<IntroPreviewPayload["strip"]>([]);
  const [inviteCode, setInviteCode] = React.useState<string | null>(null);
  const [flashMap, setFlashMap] = React.useState<Record<string, "up" | "down">>({});
  const prevPriceRef = React.useRef<Record<string, number>>({});
  const nextAutoPromptRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const inv = sp.get("invite");
    if (inv && inv.trim()) {
      setInviteCode(inv.trim());
    }
    const nextTarget = sp.get("next");
    if (nextTarget && !profile && !authLoading && !nextAutoPromptRef.current) {
      nextAutoPromptRef.current = true;
      setAuthModalOpen(true);
    }
  }, [profile, authLoading, setAuthModalOpen]);

  React.useEffect(() => {
    let active = true;
    if (typeof fetchIntroPreview === "function") {
      void fetchIntroPreview("BTCUSDT").then((res) => {
        if (active && res && Array.isArray(res.strip)) {
          setStripQuotes(res.strip);
        }
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const binanceMap = React.useMemo(() => {
    const m = new Map<string, { price: number; pct: number }>();
    for (const t of tickers) {
      m.set(t.symbol, { price: t.lastPrice, pct: t.priceChangePercent });
    }
    return m;
  }, [tickers]);

  const previewQuoteMap = React.useMemo(() => {
    const m = new Map<string, { price?: number | null; pct?: number | null }>();
    for (const item of stripQuotes) {
      m.set(item.symbol, { price: item.price, pct: item.changePercent });
    }
    return m;
  }, [stripQuotes]);

  const stripItems: TickerPill[] = React.useMemo(
    () => [
      {
        sym: "BTCUSDT",
        label: "BTC/USDT",
        price: binanceMap.get("BTCUSDT")?.price ?? previewQuoteMap.get("BTCUSDT")?.price ?? undefined,
        pct: binanceMap.get("BTCUSDT")?.pct ?? previewQuoteMap.get("BTCUSDT")?.pct ?? undefined,
      },
      {
        sym: "ETHUSDT",
        label: "ETH/USDT",
        price: binanceMap.get("ETHUSDT")?.price ?? previewQuoteMap.get("ETHUSDT")?.price ?? undefined,
        pct: binanceMap.get("ETHUSDT")?.pct ?? previewQuoteMap.get("ETHUSDT")?.pct ?? undefined,
      },
      {
        sym: "SOLUSDT",
        label: "SOL/USDT",
        price: binanceMap.get("SOLUSDT")?.price ?? previewQuoteMap.get("SOLUSDT")?.price ?? undefined,
        pct: binanceMap.get("SOLUSDT")?.pct ?? previewQuoteMap.get("SOLUSDT")?.pct ?? undefined,
      },
      {
        sym: "GC=F",
        label: "GOLD",
        price: previewQuoteMap.get("GC=F")?.price ?? undefined,
        pct: previewQuoteMap.get("GC=F")?.pct ?? undefined,
      },
      {
        sym: "EURUSD=X",
        label: "EUR/USD",
        price: previewQuoteMap.get("EURUSD=X")?.price ?? undefined,
        pct: previewQuoteMap.get("EURUSD=X")?.pct ?? undefined,
      },
      {
        sym: "BTC.D",
        label: "BTC.D",
        price: previewQuoteMap.get("BTC.D")?.price ?? undefined,
        pct: previewQuoteMap.get("BTC.D")?.pct ?? undefined,
        isPctMetric: true,
      },
      {
        sym: "TOTAL",
        label: "TOTAL",
        price: previewQuoteMap.get("TOTAL")?.price ?? undefined,
        pct: previewQuoteMap.get("TOTAL")?.pct ?? undefined,
        isBillions: true,
      },
    ],
    [binanceMap, previewQuoteMap]
  );

  // Highlight subtle green/red flash when live ticker prices tick
  React.useEffect(() => {
    const nextFlash: Record<string, "up" | "down"> = {};
    let any = false;
    for (const item of stripItems) {
      if (item.price === undefined) continue;
      const prev = prevPriceRef.current[item.sym];
      if (prev !== undefined && prev !== item.price) {
        nextFlash[item.sym] = item.price > prev ? "up" : "down";
        any = true;
      }
      prevPriceRef.current[item.sym] = item.price;
    }
    if (!any) return;
    setFlashMap(nextFlash);
    const id = setTimeout(() => setFlashMap({}), 650);
    return () => clearTimeout(id);
  }, [stripItems]);

  const handleCardMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const formatStripVal = (item: TickerPill) => {
    if (item.price === undefined || !Number.isFinite(item.price)) return "—";
    if (item.isPctMetric) return `${item.price.toFixed(2)}%`;
    if (item.isBillions) return `$${item.price.toFixed(0)}B`;
    if (item.price >= 1000) return `$${item.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    if (item.price >= 10) return item.price.toFixed(2);
    return item.price.toFixed(4);
  };

  const selectedLivePrice =
    binanceMap.get(selectedSymbol)?.price ??
    previewQuoteMap.get(selectedSymbol)?.price ??
    undefined;

  const secondaryCapabilities = [
    {
      icon: Play,
      titleAr: "إعادة التشغيل 100x وتحديات التمويل",
      titleEn: "100x Bar Replay & Funded Challenges",
      descAr: "اختبر استراتيجيتك شمعة بشمعة بسرعة تصل إلى 100x مع التداول الورقي وتحديات الحساب المموّل.",
      descEn: "Step bar-by-bar at up to 100x speed with live script clipping, paper execution, and ELO duels.",
      href: "/challenges",
    },
    {
      icon: Layers,
      titleAr: "66+ مؤشراً فنياً و8 شاشات متزامنة",
      titleEn: "66+ Studies, TPO & 8 Synced Panes",
      descAr: "بروفايل الحجم، الفوتبرنت، 38+ أداة رسم في فئات، حتى 8 نوافذ متزامنة، وحفظ سحابي فوري.",
      descEn: "Volume Profile, Footprint clusters, 38+ drawing tools, 8 synchronized split panes, and cloud layout sync.",
      href: "/chart",
    },
    {
      icon: Bell,
      titleAr: "تنبيهات سحابية 24/7 وسجل المطورين",
      titleEn: "24/7 Cloud Alerts & Verified Store",
      descAr: "تنبيهات السعر والموجات والمؤشرات تعمل على الخادم 24/7 عبر تيليجرام، البريد، إشعارات الدفع وWebhook.",
      descEn: "Server-side alerts across price, indicators & scripts delivered cleanly when your browser is closed.",
      href: "/store",
    },
  ];

  return (
    <div className="min-h-screen text-text flex flex-col">
      <MarketingNav activePath={activePath} />

      {/* Live Multi-Market Ticker Ribbon */}
      <div className="border-b border-border bg-surface/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-up/15 text-up text-[10px] font-semibold shrink-0 border border-up/25">
            <span className="w-1.5 h-1.5 rounded-full bg-up animate-pulse" />
            {tx("مباشر", "LIVE")}
          </span>
          {stripItems.map((item) => {
            const active = selectedSymbol === item.sym;
            const flash = flashMap[item.sym];
            const flashCls = flash === "up" ? "mx-flash-up" : flash === "down" ? "mx-flash-down" : "";
            return (
              <button
                key={item.sym}
                type="button"
                onClick={() => setSelectedSymbol(item.sym)}
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition-all ${flashCls} ${
                  active
                    ? "border-accent bg-accent/15 text-text shadow-sm shadow-accent/20"
                    : "border-border/70 bg-surface-2/60 text-muted hover:text-text hover:border-border"
                }`}
              >
                <AssetIcon symbol={item.sym} size={16} />
                <span className="font-semibold text-text">{item.label}</span>
                <span>{formatStripVal(item)}</span>
                {item.pct !== undefined && Number.isFinite(item.pct) && (
                  <span className={item.pct >= 0 ? "text-up" : "text-down"}>
                    {item.pct >= 0 ? "+" : ""}
                    {item.pct.toFixed(2)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <main className="flex-1">
        {/* Hero Stage */}
        <section className="relative overflow-hidden border-b border-border/60">
          {/* Technical Grid + Brand Violet/Cyan Ambient Stage */}
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
              backgroundSize: "48px 48px",
              maskImage: "radial-gradient(ellipse 80% 70% at 50% 35%, #000 35%, transparent 100%)",
              WebkitMaskImage: "radial-gradient(ellipse 80% 70% at 50% 35%, #000 35%, transparent 100%)",
            }}
          />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(124,58,237,0.16),transparent_48%),radial-gradient(circle_at_bottom_left,rgba(6,182,212,0.10),transparent_45%)]" />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-6 mx-reveal">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-accent/35 bg-accent/10 text-accent text-xs font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx("منصة مرصاد إكس للتحليل والتداول", "MersadX Multi-Market Terminal")}</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.14]">
                {tx(
                  "اقرأ السوق بوضوح، برمج أفكارك، واختبرها في مكان واحد",
                  "See every market clearly, script strategies, and test live in one workspace"
                )}
              </h1>

              <p className="text-sm sm:text-base text-muted leading-relaxed">
                {tx(
                  "منصة تحليل مالي عربية-إنجليزية فائقة السرعة تجمع الكريبتو متعدد المنصات، مؤشرات الهيمنة BTC.D وTOTAL، الفوركس، الذهب والأسهم مع لغة MersadScript ومحلل موجات إليوت وSMC الذكي وتنبيهات خادم 24/7.",
                  "Bilingual RTL/LTR market terminal uniting multi-exchange crypto, BTC.D & TOTAL dominance indices, forex, metals & equities with MersadScript DSL, interactive Elliott Wave & SMC AI, and 24/7 cloud alerts."
                )}
              </p>

              {siteConfig.require_invite_code && !profile && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-medium">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{tx("الدخول والتسجيل بالدعوات الخاصة حالياً", "Invite-Only Registration Enabled")}</span>
                </div>
              )}

              {inviteCode && !profile && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-center justify-between gap-2">
                  <span>
                    {tx(
                      `تم رصد كود دعوة (${inviteCode}) — أنشئ حسابك للاستفادة منه.`,
                      `Invite code detected (${inviteCode}) — create an account to redeem it.`
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="px-2.5 py-1 rounded bg-amber-500 text-black font-semibold shrink-0"
                  >
                    {tx("تفعيل", "Redeem")}
                  </button>
                </div>
              )}

              {/* Action Stage */}
              <div className="rounded-2xl liquid-panel p-4 space-y-3">
                {profile ? (
                  <>
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>
                        {tx("مرحباً،", "Welcome back,")}{" "}
                        <strong className="text-text">
                          {profile.display_name || profile.username || "Trader"}
                        </strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent font-mono uppercase text-[10px]">
                        {profile.plan_tier}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <Link
                        href="/chart"
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent/25"
                      >
                        <CandlestickChart className="w-4 h-4" />
                        <span>{tx("افتح الشارت الخاص بي", "Open My Chart")}</span>
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </Link>
                      <Link
                        href="/chart/script"
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-border bg-surface text-sm font-medium hover:bg-surface-2 transition-colors"
                      >
                        <Code2 className="w-4 h-4 text-accent" />
                        <span>{tx("محرر السكربت", "Script Studio")}</span>
                      </Link>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent/25"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{tx("تسجيل الدخول", "Sign In")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-accent/45 bg-accent/10 text-accent font-semibold text-sm hover:bg-accent/20 transition-colors"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>{tx("إنشاء حساب جديد", "Create Account")}</span>
                      </button>
                    </div>
                    {siteConfig.allow_guest_demo ? (
                      <>
                        <Link
                          href="/chart"
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-surface text-sm font-medium text-text hover:border-accent/60 hover:bg-surface-2 transition-colors"
                        >
                          <Compass className="w-4 h-4 text-sky-400" />
                          <span>{tx("جرّب الشارت بدون تسجيل (ضيف)", "Try Chart as Guest")}</span>
                          <ArrowRight className="w-4 h-4 text-muted rtl:rotate-180" />
                        </Link>
                        <p className="text-[11px] text-muted text-center">
                          {tx(
                            "التصفح كضيف متاح مؤقتاً — سجّل لحفظ السكربتات والتنبيهات 24/7 والمزامنة السحابية.",
                            "Guest preview is active — sign in anytime to sync workspaces, scripts & 24/7 alerts."
                          )}
                        </p>
                      </>
                    ) : (
                      <p className="text-[11px] text-muted text-center">
                        {tx(
                          siteConfig.require_invite_code
                            ? "يتطلب فتح المنصة تسجيل الدخول بحساب مسجل وكود دعوة صالح."
                            : "يتطلب فتح المنصة وأدوات الشارت تسجيل الدخول أو إنشاء حساب مجاني.",
                          siteConfig.require_invite_code
                            ? "An active registered account with a valid invite code is required to enter the terminal."
                            : "Sign in or create a free account to open the charting workspace, AI Inspector, and 24/7 alerts."
                        )}
                      </p>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted pt-1">
                <Link href="/docs" className="inline-flex items-center gap-1 hover:text-text">
                  <BookOpen className="w-3.5 h-3.5 text-accent" />
                  <span>{tx("توثيق MersadScript", "MersadScript Docs")}</span>
                </Link>
                <a
                  href="/mersadscript-ai-spec.md"
                  download="mersadscript-ai-spec.md"
                  className="inline-flex items-center gap-1 hover:text-text"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  <span>{tx("مواصفة AI للنسخ واللصق", "AI Spec Reference")}</span>
                </a>
                <Link href="/plans" className="inline-flex items-center gap-1 hover:text-text">
                  <ShieldCheck className="w-3.5 h-3.5 text-up" />
                  <span>{tx("الباقات والمزايا", "Plans & Limits")}</span>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7 mx-reveal">
              <IntroChartPreview
                symbol={selectedSymbol}
                livePrice={selectedLivePrice}
                onSelectSymbol={setSelectedSymbol}
              />
            </div>
          </div>

          {/* Institutional Metrics Strip */}
          <div className="border-t border-border/60 bg-surface/50 backdrop-blur">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
              {[
                { val: "66+", labelAr: "مؤشر ودراسة فنية", labelEn: "Built-in Studies" },
                { val: "38+", labelAr: "أداة رسم وتوقيت", labelEn: "Drawing & Elliott Tools" },
                { val: "8×", labelAr: "نوافذ شارت متزامنة", labelEn: "Synced Split Panes" },
                { val: "$0", labelAr: "بيانات حية بلا مفاتيح", labelEn: "Keyless Market Feeds" },
              ].map((stat) => (
                <div key={stat.val} className="space-y-0.5">
                  <div className="font-mono text-xl sm:text-2xl font-extrabold text-text">{stat.val}</div>
                  <div className="text-[11px] text-muted">{tx(stat.labelAr, stat.labelEn)}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive 12-Column Bento Showcase */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-8">
          <div className="max-w-2xl space-y-2 mx-reveal">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {tx("كل ما تحتاجه غرفة التداول الاحترافية", "Everything an independent desk needs in one terminal")}
            </h2>
            <p className="text-sm text-muted">
              {tx(
                "مصممة لتمنح المحلل والمتداول العربي والعالمي سرعة التنفيذ ودقة البيانات بلا تعقيد.",
                "Engineered for crisp RTL Arabic & English workflows, transparent backtesting, and zero-cost multi-exchange coverage."
              )}
            </p>
          </div>

          {/* Featured Interactive Bento Row */}
          <div className="grid lg:grid-cols-12 gap-4">
            {/* Bento Card 1: Interactive Elliott Wave & SMC AI */}
            <Link
              href="/ai"
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-5 group relative overflow-hidden rounded-2xl liquid-card p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/30 text-accent flex items-center justify-center">
                  <Waves className="w-5 h-5" />
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  {tx("عد موجات إليوت + SMC", "Elliott + SMC Live")}
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-bold text-lg text-text">
                  {tx("محلل إليوت والهيكل السعري التفاعلي", "Interactive Elliott Wave & SMC Inspector")}
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(
                    "رصد تلقائي لموجات 0-5 وABC مع فحص القواعد الثلاث الأساسية، مناطق الفجوات FVG وOB، وأهداف Entry / SL / TP بضغطة واحدة.",
                    "Automatic 0-5 & ABC counting with 3 cardinal-rule validation, mitigated-aware FVG/OB zones, invalidation price, and 1-click Paper Execution."
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-bg/60 p-3 font-mono text-[10px] space-y-1.5">
                <div className="flex items-center justify-between text-muted">
                  <span>PRIMARY COUNT</span>
                  <span className="text-emerald-400">3/3 RULES PASSED · 86%</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded bg-surface-2/80 py-1 text-text">W2 61.8%</div>
                  <div className="rounded bg-accent/15 py-1 text-accent">W3 161.8%</div>
                  <div className="rounded bg-rose-500/15 py-1 text-rose-400">INV LOCK</div>
                </div>
              </div>
            </Link>

            {/* Bento Card 2: Bilingual MersadScript Preview */}
            <Link
              href="/chart/script"
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-4 group relative overflow-hidden rounded-2xl liquid-card p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center">
                  <Code2 className="w-5 h-5" />
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  MersadScript v2 + JS
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-bold text-lg text-text">
                  {tx("لغة برمجة ثنائية اللغة + ذكاء اصطناعي", "Bilingual Scripting + Verified AI")}
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(
                    "توليد سكربتات MersadScript وPro JS مع اختبار فوري وتقارير أداء Sharpe وBacktesting.",
                    "Write Arabic/English DSL or QuickJS-WASM studies with live Bar Magnifier backtesting and Sharpe metrics."
                  )}
                </p>
              </div>
              <pre
                dir="ltr"
                className="rounded-xl border border-border/70 bg-bg/75 p-2.5 font-mono text-[10px] text-sky-300 leading-relaxed overflow-x-auto no-scrollbar"
              >{`indicator "Smart Bias" overlay
let f = ema(close, 9)
let s = ema(close, 21)
draw f name "Fast" color mint
if crossup(f, s) then mark below "▲"`}</pre>
            </Link>

            {/* Bento Card 3: Multi-Market Logos & Dominance */}
            <Link
              href="/markets"
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-3 group relative overflow-hidden rounded-2xl liquid-card p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
                  <Globe2 className="w-5 h-5" />
                </div>
                <span className="font-mono text-[10px] text-up font-semibold">$0 Keyless</span>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-bold text-lg text-text">
                  {tx("تغطية شاملة لجميع الأسواق", "Every Global Market Unified")}
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(
                    "كريبتو، BTC.D، TOTAL، فوركس، أسهم أمريكية ومصرية ومعادن.",
                    "Crypto, BTC.D, TOTAL, Forex, US & EGX equities, Gold & Oil."
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {["BTCUSDT", "ETHUSDT", "AAPL", "NVDA", "EURUSD=X", "GC=F", "BTC.D"].map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-bg/60 px-2 py-0.5 text-[10px] font-mono text-text"
                  >
                    <AssetIcon symbol={s} size={14} />
                    <span>{s.replace("USDT", "").replace("=X", "")}</span>
                  </span>
                ))}
              </div>
            </Link>
          </div>

          {/* Secondary Capability Cards */}
          <div className="grid sm:grid-cols-3 gap-4">
            {secondaryCapabilities.map((p) => {
              const Icon = p.icon;
              return (
                <Link
                  key={p.href}
                  href={p.href}
                  onMouseMove={handleCardMouseMove}
                  className="group rounded-2xl liquid-card p-5 space-y-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-base text-text">{tx(p.titleAr, p.titleEn)}</h3>
                  <p className="text-xs text-muted leading-relaxed">{tx(p.descAr, p.descEn)}</p>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Bottom Journey Banner & Footer */}
        <section className="border-t border-border/60 bg-surface/50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-start">
              <h3 className="text-lg font-bold">
                {tx("جاهز لاستكشاف السوق الآن؟", "Ready to explore the terminal?")}
              </h3>
              <p className="text-xs text-muted">
                {tx(
                  siteConfig.allow_guest_demo
                    ? "افتح الشارت التفاعلي كضيف أو أنشئ حسابك السحابي في ثوانٍ."
                    : "أنشئ حسابك المجاني الآن وابدأ التحليل السحابي المتكامل.",
                  siteConfig.allow_guest_demo
                    ? "Launch the interactive chart as a guest or sign in for full cloud sync."
                    : "Create your free account in seconds to unlock the full terminal and cloud sync."
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/docs"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-surface text-xs font-semibold hover:border-accent/50"
              >
                <BookOpen className="w-3.5 h-3.5 text-accent" />
                <span>{tx("مرجع MersadScript", "MersadScript Docs")}</span>
              </Link>
              <Link
                href="/plans"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-surface text-xs font-semibold hover:border-accent/50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>{tx("الباقات", "Plans")}</span>
              </Link>
              {profile || siteConfig.allow_guest_demo ? (
                <Link
                  href="/chart"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover shadow-md shadow-accent/25"
                >
                  <span>{tx("افتح الشارت الآن", "Open Chart Now")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover shadow-md shadow-accent/25"
                >
                  <span>{tx("ابدأ الآن — تسجيل الدخول", "Get Started — Sign In")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </button>
              )}
            </div>
          </div>

          <footer className="border-t border-border/50 max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
            <span className="font-mono">© {new Date().getFullYear()} MersadX</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/features" className="hover:text-text">{tx("الميزات", "Features")}</Link>
              <Link href="/docs" className="hover:text-text">{tx("التوثيق", "Docs")}</Link>
              <Link href="/plans" className="hover:text-text">{tx("الباقات", "Plans")}</Link>
              <Link href="/support" className="hover:text-text">{tx("الدعم", "Support")}</Link>
              <Link href="/privacy" className="hover:text-text">{tx("الخصوصية", "Privacy")}</Link>
              <Link href="/terms" className="hover:text-text">{tx("الشروط", "Terms")}</Link>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
