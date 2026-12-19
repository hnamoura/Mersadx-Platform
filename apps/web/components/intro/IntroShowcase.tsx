"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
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
  CheckCircle2,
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

function useRevealOnScroll<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null);
  const [visible, setVisible] = React.useState(
    () => typeof IntersectionObserver === "undefined"
  );

  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return { ref, visible };
}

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

  // Interactive Bento widget states (strictly $0 client-side reactivity)
  const [waveMode, setWaveMode] = React.useState<"primary" | "alternate" | "harmonic">("primary");
  const [scriptLang, setScriptLang] = React.useState<"en" | "ar">("en");
  const [riskPresetPct, setRiskPresetPct] = React.useState<0.5 | 1 | 2>(1);

  const heroSectionRef = React.useRef<HTMLElement | null>(null);
  const bentoReveal = useRevealOnScroll<HTMLDivElement>();
  const secondaryReveal = useRevealOnScroll<HTMLDivElement>();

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
      void fetchIntroPreview("BTCUSDT", "1h").then((res) => {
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
        sym: "BNBUSDT",
        label: "BNB/USDT",
        price: binanceMap.get("BNBUSDT")?.price ?? undefined,
        pct: binanceMap.get("BNBUSDT")?.pct ?? undefined,
      },
      {
        sym: "XRPUSDT",
        label: "XRP/USDT",
        price: binanceMap.get("XRPUSDT")?.price ?? undefined,
        pct: binanceMap.get("XRPUSDT")?.pct ?? undefined,
      },
      {
        sym: "DOGEUSDT",
        label: "DOGE/USDT",
        price: binanceMap.get("DOGEUSDT")?.price ?? undefined,
        pct: binanceMap.get("DOGEUSDT")?.pct ?? undefined,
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

  // Subtle green/red highlight flash on real live ticks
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

  const handleHeroMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = heroSectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--hx", `${e.clientX - rect.left}px`);
    el.style.setProperty("--hy", `${e.clientY - rect.top}px`);
  };

  const formatStripVal = (item: TickerPill) => {
    if (item.price === undefined || !Number.isFinite(item.price)) return "—";
    if (item.isPctMetric) return `${item.price.toFixed(2)}%`;
    if (item.isBillions) return `$${item.price.toFixed(0)}B`;
    const usdPrefix = item.sym !== "EURUSD=X" ? "$" : "";
    if (item.price >= 1000) return `${usdPrefix}${item.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    if (item.price >= 10) return `${usdPrefix}${item.price.toFixed(2)}`;
    return `${usdPrefix}${item.price.toFixed(4)}`;
  };

  const selectedLivePrice =
    binanceMap.get(selectedSymbol)?.price ??
    previewQuoteMap.get(selectedSymbol)?.price ??
    undefined;

  const selectAndScrollToPreview = (sym: string) => {
    setSelectedSymbol(sym);
    if (typeof heroSectionRef.current?.scrollIntoView === "function") {
      heroSectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const paperAcct = 10000;
  const riskUsd = Math.round(paperAcct * (riskPresetPct / 100));
  const rewardUsd = Math.round(riskUsd * 2.5);

  return (
    <div className="min-h-screen text-text flex flex-col">
      <MarketingNav activePath={activePath} />

      {/* Seamless Infinite Multi-Market Live Marquee */}
      <div className="border-b border-border bg-surface/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-2.5 overflow-hidden">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-up/15 text-up text-xs font-semibold shrink-0 border border-up/25">
            <span className="w-1.5 h-1.5 rounded-full bg-up animate-pulse" />
            {tx("مباشر", "LIVE")}
          </span>

          <div dir="ltr" className="mx-marquee-wrap flex-1 overflow-hidden">
            <div className="mx-marquee-track">
              <div className="flex items-center gap-2 pe-2 shrink-0">
                {stripItems.map((item) => {
                  const active = selectedSymbol === item.sym;
                  const flash = flashMap[item.sym];
                  const flashCls = flash === "up" ? "mx-flash-up" : flash === "down" ? "mx-flash-down" : "";
                  return (
                    <button
                      key={`m1-${item.sym}`}
                      type="button"
                      onClick={() => setSelectedSymbol(item.sym)}
                      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition-all ${flashCls} ${
                        active
                          ? "border-accent bg-accent/15 text-text shadow-sm shadow-accent/20"
                          : "border-border/70 bg-surface-2/60 text-muted hover:text-text hover:border-border"
                      }`}
                    >
                      <AssetIcon symbol={item.sym} size={15} />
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
              {/* Duplicate visual loop hidden from screen readers so button counts remain exact */}
              <div aria-hidden="true" className="flex items-center gap-2 pe-2 shrink-0">
                {stripItems.map((item) => {
                  const active = selectedSymbol === item.sym;
                  const flash = flashMap[item.sym];
                  const flashCls = flash === "up" ? "mx-flash-up" : flash === "down" ? "mx-flash-down" : "";
                  return (
                    <span
                      key={`m2-${item.sym}`}
                      onClick={() => setSelectedSymbol(item.sym)}
                      className={`cursor-pointer inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition-all ${flashCls} ${
                        active
                          ? "border-accent bg-accent/15 text-text shadow-sm shadow-accent/20"
                          : "border-border/70 bg-surface-2/60 text-muted hover:text-text hover:border-border"
                      }`}
                    >
                      <AssetIcon symbol={item.sym} size={15} />
                      <span className="font-semibold text-text">{item.label}</span>
                      <span>{formatStripVal(item)}</span>
                      {item.pct !== undefined && Number.isFinite(item.pct) && (
                        <span className={item.pct >= 0 ? "text-up" : "text-down"}>
                          {item.pct >= 0 ? "+" : ""}
                          {item.pct.toFixed(2)}%
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <main className="flex-1">
        {/* Hero Stage with Pointer-Reactive Glow */}
        <section
          ref={heroSectionRef}
          onMouseMove={handleHeroMouseMove}
          className="relative overflow-hidden border-b border-border/60"
        >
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
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{
              background:
                "radial-gradient(520px circle at var(--hx, 65%) var(--hy, 35%), rgba(124, 58, 237, 0.16), transparent 60%), radial-gradient(circle at bottom left, rgba(6, 182, 212, 0.10), transparent 45%)",
            }}
          />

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
                  "منصة تحليل مالي عربية-إنجليزية فائقة السرعة بواجهة Liquid Glass / OLED متكيّفة، تجمع الكريبتو متعدد المنصات، مؤشرات الهيمنة BTC.D وTOTAL، السوق السعودي تداول (.SR)، المصري، الأسهم الأمريكية، الفوركس والذهب — مع أكثر من 10 مدارس AI محلية (هارمونيك، إليوت، وايكوف، SMC، سيولة، دايفرجنس)، مراجعة الصفقات A–F، لغة MersadScript وتنبيهات خادم 24/7.",
                  "Fast bilingual RTL/LTR terminal with adaptive Liquid Glass / OLED UI uniting multi-exchange crypto, BTC.D & TOTAL, Tadawul (.SR), EGX, US stocks, FX & metals — powered by 10+ local AI schools (Harmonics, Elliott, Wyckoff, SMC, Liquidity, Divergence), A–F Setup Review, MersadScript, and 24/7 cloud alerts."
                )}
              </p>

              {siteConfig.require_invite_code && !profile && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{tx("الدخول والتسجيل بالدعوات الخاصة حالياً", "Invite-Only Registration Enabled")}</span>
                </div>
              )}

              {inviteCode && !profile && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>
                    {tx(
                      `تم رصد كود دعوة (${inviteCode}) — أنشئ حسابك للاستفادة منه.`,
                      `Invite code detected (${inviteCode}) — create an account to redeem it.`
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true, "signup")}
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
                      <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent font-mono uppercase text-xs">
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
                        onClick={() => setAuthModalOpen(true, "signin")}
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent/25"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{tx("تسجيل الدخول", "Sign In")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true, "signup")}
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
                        <p className="text-xs text-muted text-center">
                          {tx(
                            "التصفح كضيف متاح مؤقتاً — سجّل لحفظ السكربتات والتنبيهات 24/7 والمزامنة السحابية.",
                            "Guest preview is active — sign in anytime to sync workspaces, scripts & 24/7 alerts."
                          )}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-muted text-center">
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
                { val: "50", labelAr: "أداة رسم وهارمونيك", labelEn: "Pro Drawing Tools" },
                { val: "10+", labelAr: "مدرسة AI محلية (إجماع)", labelEn: "Local AI Schools" },
                { val: "$0", labelAr: "تكلفة شهرية بلا مفاتيح", labelEn: "Monthly Core Cost" },
              ].map((stat) => (
                <div key={stat.val} className="space-y-0.5">
                  <div className="font-mono text-xl sm:text-2xl font-extrabold text-text">{stat.val}</div>
                  <div className="text-xs text-muted">{tx(stat.labelAr, stat.labelEn)}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Interactive 12-Column Bento Showcase */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-8">
          <div
            ref={bentoReveal.ref}
            className={`max-w-2xl space-y-2 transition-all duration-500 ${
              bentoReveal.visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
            }`}
          >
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

          {/* Interactive Bento Widgets Row */}
          <div className="grid lg:grid-cols-12 gap-4">
            {/* Widget 1: Interactive Elliott Wave & Cardinal Rules Card */}
            <div
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-5 relative overflow-hidden rounded-2xl liquid-card p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/30 text-accent flex items-center justify-center">
                    <Waves className="w-5 h-5" />
                  </div>
                  <div className="flex items-center rounded-lg border border-border/70 bg-bg/60 p-0.5 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setWaveMode("primary")}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        waveMode === "primary"
                          ? "bg-accent text-white font-semibold"
                          : "text-muted hover:text-text"
                      }`}
                    >
                      {tx("إليوت 86%", "Elliott 86%")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaveMode("harmonic")}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        waveMode === "harmonic"
                          ? "bg-pink-500 text-white font-semibold"
                          : "text-muted hover:text-text"
                      }`}
                    >
                      {tx("هارمونيك 92%", "Harmonic 92%")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaveMode("alternate")}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        waveMode === "alternate"
                          ? "bg-amber-500 text-black font-semibold"
                          : "text-muted hover:text-text"
                      }`}
                    >
                      {tx("البديل 68%", "Alt 68%")}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <h3 className="font-bold text-lg text-text">
                    {tx("10+ مدارس AI محلية، إجماع ومراجعة A–F", "10+ Local AI Schools & A–F Setup Review")}
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    {tx(
                      "كشف تلقائي لـ 10 نماذج هارمونيك + 3-Drives، موجات إليوت، وايكوف، SMC/ICT، سيولة، دايفرجنس، بروفايل الحجم، مصفوفة MTF ومراجعة صفقاتك المرسومة بتقييم A–F وتتبع دقة التحليلات.",
                      "Instant local detection for 10 Harmonics + 3-Drives, Elliott, Wyckoff, SMC/ICT, Liquidity, Divergence, Volume Profile & MTF — plus A–F Setup Review and outcome accuracy tracking."
                    )}
                  </p>
                </div>

                {/* Live Animated SVG Wave / Harmonic Mini-Diagram */}
                <div className="rounded-xl border border-border/70 bg-bg/75 p-3 space-y-2">
                  <svg viewBox="0 0 280 76" className="w-full h-16 overflow-visible">
                    {waveMode === "primary" ? (
                      <g key="w-prim">
                        <polyline
                          fill="none"
                          stroke="#8b5cf6"
                          strokeWidth="2.2"
                          points="10,64 56,28 84,50 156,10 192,32 246,8"
                          className="mx-wave-draw"
                        />
                        <line x1="8" y1="50" x2="270" y2="50" stroke="#ef4444" strokeDasharray="3 3" strokeOpacity="0.6" />
                        {[
                          [10, 64, "0"],
                          [56, 28, "1"],
                          [84, 50, "2"],
                          [156, 10, "3"],
                          [192, 32, "4"],
                          [246, 8, "5"],
                        ].map(([cx, cy, lbl]) => (
                          <g key={String(lbl)}>
                            <circle cx={Number(cx)} cy={Number(cy)} r="3.2" fill="#8b5cf6" />
                            <text x={Number(cx)} y={Number(cy) - 7} fontSize="9" textAnchor="middle" fill="var(--text)" fontFamily="var(--font-mono)">
                              {lbl}
                            </text>
                          </g>
                        ))}
                      </g>
                    ) : waveMode === "harmonic" ? (
                      <g key="w-harm">
                        <polygon points="18,62 76,12 132,44" fill="#ec489922" />
                        <polygon points="132,44 190,18 242,56" fill="#ec489922" />
                        <polyline
                          fill="none"
                          stroke="#ec4899"
                          strokeWidth="2.2"
                          points="18,62 76,12 132,44 190,18 242,56"
                          className="mx-wave-draw"
                        />
                        <rect x="228" y="48" width="28" height="16" rx="3" fill="#22c55e22" stroke="#22c55e" strokeWidth="1" strokeDasharray="3 2" />
                        {[
                          [18, 62, "X"],
                          [76, 12, "A"],
                          [132, 44, "B"],
                          [190, 18, "C"],
                          [242, 56, "D"],
                        ].map(([cx, cy, lbl]) => (
                          <g key={String(lbl)}>
                            <circle cx={Number(cx)} cy={Number(cy)} r="3.2" fill="#ec4899" />
                            <text x={Number(cx)} y={Number(cy) - 7} fontSize="9" textAnchor="middle" fill="var(--text)" fontFamily="var(--font-mono)">
                              {lbl}
                            </text>
                          </g>
                        ))}
                      </g>
                    ) : (
                      <g key="w-alt">
                        <polyline
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth="2.2"
                          strokeDasharray="4 3"
                          points="14,16 74,56 138,28 212,66 266,40"
                          className="mx-wave-draw-dashed"
                        />
                        {[
                          [14, 16, "0"],
                          [74, 56, "A"],
                          [138, 28, "B"],
                          [212, 66, "C"],
                          [266, 40, "D?"],
                        ].map(([cx, cy, lbl]) => (
                          <g key={String(lbl)}>
                            <circle cx={Number(cx)} cy={Number(cy)} r="3.2" fill="#f59e0b" />
                            <text x={Number(cx)} y={Number(cy) - 7} fontSize="9" textAnchor="middle" className="fill-amber-700 dark:fill-amber-200" fontFamily="var(--font-mono)">
                              {lbl}
                            </text>
                          </g>
                        ))}
                      </g>
                    )}
                  </svg>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-up">
                    {waveMode === "harmonic" ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> AB/XA 0.618
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> BC/AB 0.786
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Gartley PRZ
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> W2 &lt; 100% W1
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> W3 ≠ Shortest
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> No W4/W1 Overlap
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end">
                <Link
                  href="/ai"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                >
                  <span>{tx("جرّب المحلل التفاعلي", "Open AI Analyzer")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </Link>
              </div>
            </div>

            {/* Widget 2: Interactive Bilingual MersadScript Preview + Synchronized Study Curve */}
            <div
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-4 relative overflow-hidden rounded-2xl liquid-card p-5 space-y-3.5 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center">
                    <Code2 className="w-5 h-5" />
                  </div>
                  <div className="flex items-center rounded-lg border border-border/70 bg-bg/60 p-0.5 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setScriptLang("en")}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        scriptLang === "en" ? "bg-sky-500 text-black font-semibold" : "text-muted hover:text-text"
                      }`}
                    >
                      EN DSL
                    </button>
                    <button
                      type="button"
                      onClick={() => setScriptLang("ar")}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        scriptLang === "ar" ? "bg-sky-500 text-black font-semibold" : "text-muted hover:text-text"
                      }`}
                    >
                      عربي
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <h3 className="font-bold text-lg text-text">
                    {tx("لغة MersadScript ثنائية اللغة", "Bilingual Scripting + Verified AI")}
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    {tx(
                      "اكتب المؤشرات بالعربية أو الإنجليزية أو QuickJS-WASM مع إصلاح تلقائي من AI واختبار تاريخي.",
                      "Author studies in Arabic, English, or QuickJS-WASM with AI verification and Bar Magnifier testing."
                    )}
                  </p>
                </div>

                <pre
                  dir={scriptLang === "ar" ? "rtl" : "ltr"}
                  className="rounded-xl border border-border/70 bg-bg/80 p-2.5 font-mono text-xs text-sky-700 dark:text-sky-300 leading-relaxed overflow-x-auto no-scrollbar"
                >
                  {scriptLang === "ar"
                    ? `مؤشر "انحياز ذكي" تراكب\nليكن سريع = متوسط_اسي(اغلاق, 9)\nليكن بطيء = متوسط_اسي(اغلاق, 21)\nارسم سريع باسم "EMA9" بلون #38bdf8`
                    : `indicator "Smart Bias" overlay\nlet f = ema(close, 9)\nlet s = ema(close, 21)\ndraw f name "Fast" color mint\nif crossup(f, s) then mark below "▲"`}
                </pre>

                {/* Mini Curve Output */}
                <div className="rounded-xl border border-border/60 bg-bg/65 px-2.5 py-1.5">
                  <svg viewBox="0 0 240 44" className="w-full h-10">
                    <polyline fill="none" stroke="#f59e0b" strokeWidth="1.4" points="4,30 48,27 96,32 148,22 236,12" opacity="0.8" />
                    <polyline fill="none" stroke="#38bdf8" strokeWidth="1.8" points="4,34 48,29 96,24 148,14 236,6" />
                    <polygon points="86,29 91,37 81,37" fill="#22c55e" />
                  </svg>
                </div>
              </div>

              <div className="flex items-center justify-end">
                <Link
                  href="/chart/script"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  <span>{tx("افتح محرر السكربت", "Open Script Studio")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </Link>
              </div>
            </div>

            {/* Widget 3: Live Multi-Market Movers Mini-Table */}
            <div
              onMouseMove={handleCardMouseMove}
              className="lg:col-span-3 relative overflow-hidden rounded-2xl liquid-card p-5 space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
                    <Globe2 className="w-5 h-5" />
                  </div>
                  <span className="font-mono text-xs text-up font-semibold">{tx("بث مباشر", "Live Feed")}</span>
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-lg text-text">
                    {tx("أسواق العالم المباشرة", "Global Markets Live")}
                  </h3>
                  <p className="text-xs text-muted">
                    {tx("اضغط لأي أصل لعرضه بالشارت أعلى الصفحة.", "Click any ticker to preview live above.")}
                  </p>
                </div>

                <div className="space-y-1">
                  {stripItems.slice(0, 5).map((item) => {
                    const active = selectedSymbol === item.sym;
                    return (
                      <button
                        key={`tbl-${item.sym}`}
                        type="button"
                        onClick={() => selectAndScrollToPreview(item.sym)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs font-mono border transition-colors ${
                          active
                            ? "border-accent/50 bg-accent/15 text-text"
                            : "border-border/50 bg-bg/60 text-muted hover:text-text hover:border-border"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <AssetIcon symbol={item.sym} size={15} />
                          <span className="text-text font-semibold">{item.label}</span>
                        </span>
                        <span dir="ltr" className="flex items-center gap-1.5 shrink-0">
                          <span className="text-text">{formatStripVal(item)}</span>
                          {item.pct !== undefined && Number.isFinite(item.pct) && (
                            <span className={item.pct >= 0 ? "text-up" : "text-down"}>
                              {item.pct >= 0 ? "+" : ""}
                              {item.pct.toFixed(1)}%
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end">
                <Link
                  href="/markets"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline"
                >
                  <span>{tx("تصفح كل الأسواق", "Explore All Markets")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </Link>
              </div>
            </div>
          </div>

          {/* Interactive Secondary Cards */}
          <div
            ref={secondaryReveal.ref}
            className={`grid sm:grid-cols-3 gap-4 transition-all duration-500 ${
              secondaryReveal.visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
            }`}
          >
            {/* Card 4: Simulated Paper Trading R:R Calculator */}
            <div
              onMouseMove={handleCardMouseMove}
              className="rounded-2xl liquid-card p-5 space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center">
                    <Play className="w-5 h-5" />
                  </div>
                  <div className="flex items-center gap-1 font-mono text-xs">
                    {([0.5, 1, 2] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRiskPresetPct(r)}
                        className={`px-1.5 py-0.5 rounded border transition-colors ${
                          riskPresetPct === r
                            ? "border-accent bg-accent text-white"
                            : "border-border bg-bg/50 text-muted hover:text-text"
                        }`}
                      >
                        {r}%
                      </button>
                    ))}
                  </div>
                </div>
                <h3 className="font-bold text-base text-text">
                  {tx("إعادة التشغيل 100x واختبار المؤشرات والتداول الخادمي", "100x Replay, Indicator Tester & Paper Pro")}
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(
                    "اختبر مؤشرك أو استراتيجيتك على الشموع المغلقة حتى سرعة 100x مع منحنى رأس المال، وتنفيذ SL/TP خادمي مع انزلاق وهامش.",
                    "Step closed bars up to 100x with a live Replay Indicator Tester equity curve, server-side SL/TP fills, margin & risk sizing."
                  )}
                </p>
                <div dir="ltr" className="rounded-xl border border-border/60 bg-bg/70 px-3 py-2 flex items-center justify-between text-xs font-mono">
                  <span className="text-down">SL -${riskUsd}</span>
                  <span className="text-muted">1 : 2.5</span>
                  <span className="text-up font-bold">TP +${rewardUsd}</span>
                </div>
              </div>
              <Link href="/challenges" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline self-end">
                <span>{tx("التحديات والتمويل", "Challenges")}</span>
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </Link>
            </div>

            {/* Card 5: Multi-Pane Split Workspace */}
            <Link
              href="/chart"
              onMouseMove={handleCardMouseMove}
              className="group rounded-2xl liquid-card p-5 space-y-3"
            >
              <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-base text-text">
                {tx("50 أداة رسم، 8 شاشات وواجهة Liquid Glass / OLED", "50 Pro Drawings, 8 Panes & Glass / OLED UI")}
              </h3>
              <p className="text-xs text-muted leading-relaxed">
                {tx(
                  "شارات أسعار دائمة على المحور Y/X، مغناطيس OHLC، هارمونيك وإليوت، بروفايل الحجم، فحص جوال بالعدسة المكبّرة، وتبديل فوري بين Glass وSolid وOLED.",
                  "Persistent Y/X axis tags, OHLC Magnet, Harmonics & Elliott, Volume Profile, mobile touch loupe, and instant Liquid Glass / Solid / OLED modes."
                )}
              </p>
              <div className="grid grid-cols-4 gap-1 pt-1" dir="ltr">
                {["BTC", "ETH", "BTC.D", "GOLD"].map((lbl) => (
                  <div key={lbl} className="rounded border border-border/60 bg-bg/60 py-1.5 text-center font-mono text-xs text-muted">
                    {lbl}
                  </div>
                ))}
              </div>
            </Link>

            {/* Card 6: 24/7 Cloud Alerts */}
            <Link
              href="/store"
              onMouseMove={handleCardMouseMove}
              className="group rounded-2xl liquid-card p-5 space-y-3"
            >
              <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                <Bell className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-base text-text">
                {tx("تنبيهات 24/7، غرف صوتية مباشرة وأمان 2FA", "24/7 Alerts, Voice Rooms & TOTP 2FA")}
              </h3>
              <p className="text-xs text-muted leading-relaxed">
                {tx(
                  "تنبيهات خادم عبر تيليجرام وWeb Push والويب هوك، غرف بث صوتية WebRTC مجانية، وحماية الحساب بتحقق TOTP بخطوتين وإدارة الجلسات.",
                  "Server-side Telegram/Push/Webhook alerts, peer-to-peer WebRTC voice rooms, free TOTP 2FA, and active-device sign-out."
                )}
              </p>
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                <span>2FA · WEBRTC</span>
                <span>24/7 WORKER</span>
              </div>
            </Link>
          </div>

          <div className="rounded-2xl border border-border/60 bg-surface/40 p-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-accent me-1">
              {tx("أحدث الإضافات:", "What's New:")}
            </span>
            {[
              { href: "/markets", ar: "السوق السعودي تداول (.SR)", en: "Tadawul (.SR)" },
              { href: "/ai", ar: "10 نماذج هارمونيك + مراجعة A–F", en: "10 Harmonics + A–F Review" },
              { href: "/chart", ar: "50 أداة رسم ثابتة ومزامنة", en: "50 Synced Pro Drawings" },
              { href: "/screener", ar: "فرز MersadScript", en: "MersadScript Screener" },
              { href: "/live", ar: "بث صوتي WebRTC مجاني", en: "Free WebRTC Voice" },
              { href: "/changelog", ar: "كل التحديثات →", en: "Full Changelog →" },
            ].map((pill) => (
              <Link
                key={pill.href + pill.en}
                href={pill.href}
                className="px-2.5 py-1 rounded-full border border-border bg-bg/70 text-muted hover:text-text hover:border-accent/50 transition-colors"
              >
                {tx(pill.ar, pill.en)}
              </Link>
            ))}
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

          <MarketingFooter />
        </section>
      </main>
    </div>
  );
}
