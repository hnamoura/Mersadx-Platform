"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { IntroChartPreview } from "@/components/intro/IntroChartPreview";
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
  Bot,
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

  const pillars = [
    {
      icon: Globe2,
      titleAr: "جميع الأسواق بلا مفاتيح أو اشتراكات",
      titleEn: "Keyless Multi-Market & Dominance Data",
      descAr:
        "كريبتو فوري وعقود من Binance وMEXC وBybit وOKX وGate وCoinGecko وGeckoTerminal مع هيمنة BTC.D وUSDT.D وTOTAL والفوركس والأسهم والذهب والبورصة المصرية بتكلفة 0$.",
      descEn:
        "Spot & perp feeds from Binance, MEXC, Bybit, OKX, Gate, CoinGecko & GeckoTerminal alongside BTC.D, USDT.D, TOTAL, Forex, US Stocks, Metals & EGX30 with zero API keys.",
      href: "/markets",
    },
    {
      icon: Bot,
      titleAr: "محلل AI Chart Copilot الذكي",
      titleEn: "AI Smart Money & SMC Chart Copilot",
      descAr:
        "رصد فوري لمناطق الطلب والعرض، الفجوات السعرية (FVG)، السيولة، وهياكل السعر بالعربية والإنجليزية مع توليد سكربتات مخصصة بالذكاء الاصطناعي.",
      descEn:
        "Instant bilingual SMC, ICT & Fibonacci zone analysis directly anchored to candle timestamps plus AI-generated custom scripts.",
      href: "/ai",
    },
    {
      icon: Layers,
      titleAr: "66+ مؤشر احترافي و8 شاشات مقسمة",
      titleEn: "66+ Indicators, TPO/Footprint & 8 Panes",
      descAr:
        "بروفايل الحجم، الفوتبرنت، التوقيت الفلكي، 38+ أداة رسم تفاعلية، حتى 8 نوافذ متزامنة، وحفظ سحابي تلقائي لمساحة العمل.",
      descEn:
        "Volume Profile, TPO, Footprint clusters, 38+ drawing tools, up to 8 synced split panes, and automatic cloud workspace persistence.",
      href: "/chart",
    },
    {
      icon: Code2,
      titleAr: "لغة MersadScript v2 ثنائية اللغة + Pro JS",
      titleEn: "MersadScript v2 Bilingual DSL + Pro JS",
      descAr:
        "اكتب مؤشرات واستراتيجيات وأدوات رسم باللغة العربية أو الإنجليزية، أو شغّل JavaScript في صندوق QuickJS-WASM مع محرر متكامل ومواصفة AI كاملة.",
      descEn:
        "Write indicators, strategies & custom tools in Arabic or English, or execute QuickJS-WASM studies with live Bar Magnifier backtesting and complete AI Spec.",
      href: "/chart/script",
    },
    {
      icon: Play,
      titleAr: "إعادة التشغيل 100x وتحديات المحاكاة",
      titleEn: "100x Bar Replay & Trading Challenges",
      descAr:
        "اختبر استراتيجيتك شمعة بشمعة بسرعة تصل إلى 100 ضعف مع التداول التجريبي وتحديات المتداولين والمنافسة على لوحة الشرف.",
      descEn:
        "Step through historical price action bar-by-bar at up to 100x speed with paper orders and structured funded-style challenges.",
      href: "/challenges",
    },
    {
      icon: Bell,
      titleAr: "تنبيهات سحابية 24/7 وسجل المحللين",
      titleEn: "24/7 Cloud Alerts & Verified Store Ledger",
      descAr:
        "تنبيهات السعر والمؤشرات والسكربتات والترندات تعمل على الخادم 24/7 حتى بعد إغلاق المتصفح عبر تيليجرام، البريد، إشعارات الدفع، وWebhooks المؤمّنة.",
      descEn:
        "Server-side alerts across price, drawings, indicators & scripts delivered on Telegram, Email, Web Push & SSRF-hardened Webhooks — plus public Store ledger.",
      href: "/store",
    },
  ];

  const formatStripVal = (item: TickerPill) => {
    if (item.price === undefined || !Number.isFinite(item.price)) return "—";
    if (item.isPctMetric) return `${item.price.toFixed(2)}%`;
    if (item.isBillions) return `$${item.price.toFixed(0)}B`;
    if (item.price >= 1000) return `$${item.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    if (item.price >= 10) return item.price.toFixed(2);
    return item.price.toFixed(4);
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath={activePath} />

      {/* Live Multi-Market Ticker Strip */}
      <div className="border-b border-border bg-surface-2/75 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-up/15 text-up text-[10px] font-semibold shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-up animate-pulse" />
            {tx("مباشر", "LIVE")}
          </span>
          {stripItems.map((item) => {
            const active = selectedSymbol === item.sym;
            return (
              <button
                key={item.sym}
                type="button"
                onClick={() => {
                  if (item.sym !== "ETHUSDT" && item.sym !== "SOLUSDT" && item.sym !== "TOTAL") {
                    setSelectedSymbol(item.sym);
                  } else {
                    setSelectedSymbol("BTCUSDT");
                  }
                }}
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-mono shrink-0 transition-colors ${
                  active
                    ? "border-accent bg-accent/15 text-text"
                    : "border-border/70 bg-surface/70 text-muted hover:text-text"
                }`}
              >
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
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(37,99,235,0.14),transparent_48%),radial-gradient(circle_at_bottom_left,rgba(56,189,248,0.10),transparent_42%)]" />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-accent/35 bg-accent/10 text-accent text-xs font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx("منصة مرصاد إكس للتحليل والتداول", "MersadX Multi-Market Terminal")}</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.15]">
                {tx(
                  "اقرأ السوق بوضوح، برمج أفكارك، واختبرها في مكان واحد",
                  "See every market clearly, script strategies, and test live in one workspace"
                )}
              </h1>

              <p className="text-sm sm:text-base text-muted leading-relaxed">
                {tx(
                  "منصة تحليل مالي عربية-إنجليزية فائقة السرعة تجمع الكريبتو متعدد المنصات، مؤشرات الهيمنة BTC.D وTOTAL، الفوركس، الذهب والأسهم مع لغة MersadScript وذكاء AI Copilot وتنبيهات خادم 24/7.",
                  "Bilingual RTL/LTR market terminal uniting multi-exchange crypto, BTC.D & TOTAL dominance indices, forex, metals & equities with MersadScript DSL, AI Chart Copilot, and 24/7 cloud alerts."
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

              {/* Explicit Auth + Guest Action Flow */}
              <div className="rounded-2xl border border-border bg-surface-2/85 backdrop-blur p-4 space-y-3 shadow-lg">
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
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent/20"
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
                        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-accent text-white font-semibold text-sm hover:bg-accent-hover transition-colors shadow-lg shadow-accent/20"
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
                            : "Sign in or create a free account to open the charting workspace, AI Copilot, and 24/7 alerts."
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

            <div className="lg:col-span-7">
              <IntroChartPreview symbol={selectedSymbol} onSelectSymbol={setSelectedSymbol} />
            </div>
          </div>
        </section>

        {/* Platform Architecture & Capabilities */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {tx("كل ما تحتاجه غرفة التداول الاحترافية", "Everything an independent desk needs in one terminal")}
            </h2>
            <p className="text-sm text-muted">
              {tx(
                "مصممة لتمنح المحلل والمتداول العربي والعالمي سرعة التنفيذ ودقة البيانات بلا تعقيد.",
                "Built from the ground up for crisp RTL Arabic & English workflows, transparent backtesting, and multi-exchange coverage."
              )}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {pillars.map((p) => {
              const Icon = p.icon;
              return (
                <Link
                  key={p.href}
                  href={p.href}
                  className="group rounded-2xl border border-border bg-surface-2/60 p-5 space-y-3 hover:border-accent/50 hover:bg-surface-2 transition-all"
                >
                  <div className="w-10 h-10 rounded-xl bg-accent/12 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-base text-text">{tx(p.titleAr, p.titleEn)}</h3>
                  <p className="text-xs text-muted leading-relaxed">{tx(p.descAr, p.descEn)}</p>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Bottom Journey Banner */}
        <section className="border-t border-border/60 bg-surface-2/40">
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
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
                >
                  <span>{tx("افتح الشارت الآن", "Open Chart Now")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
                >
                  <span>{tx("ابدأ الآن — تسجيل الدخول", "Get Started — Sign In")}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
