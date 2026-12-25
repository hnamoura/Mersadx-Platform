"use client";

import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import {
  ArrowRight,
  Bot,
  CandlestickChart,
  Briefcase,
  PenTool,
  Code2,
  Mic,
  Radar,
  Sparkles,
  Trophy,
  Activity,
  Calculator,
  Webhook,
  Newspaper,
  PieChart,
  Wand2,
} from "lucide-react";

const AI_COPILOT_FEATURES = [
  {
    icon: Bot,
    titleAr: "معمارية من طبقتين (0 توكن + $0 AI)",
    titleEn: "2-Tier Copilot Architecture",
    descAr:
      "تنفيذ فوري محلي بـ 0 توكن للأوامر الحتمية (تبديل الرمز، الإطار، المؤشرات، الصفحات، السمات، القوائم)، مع تحويل سلس لنماذج Groq وGemini وOpenRouter المجانية للتحليل والاستدلال العميق.",
    descEn:
      "0-token deterministic local execution for instant chart, theme, route & indicator actions, seamlessly paired with $0 Groq, Gemini, and OpenRouter reasoning models for complex workflows.",
  },
  {
    icon: Sparkles,
    titleAr: "جميع مدارس التحليل الـ 15",
    titleEn: "All 15 Canonical AI Schools",
    descAr:
      "دعم كامل لتشغيل كل مدرسة بشكل منفرد أو مركب (إليوت، الهارمونيك، وايكوف، النماذج، حركة السعر، السيولة، الدايفرجنس، بروفايل الحجم، MTF، النظام، جان/الدورات، SMC، ICT، فيبوناتشي، الدعم والمقاومة) مع رسم تلقائي موثق.",
    descEn:
      "Single or multi-school combo orchestration across Elliott, Harmonics, Wyckoff, Patterns, Price Action, Liquidity, Divergence, Volume Profile, MTF, Regime, Gann/Cycles, SMC, ICT, Fib & S/R with zero-bluff auto-draw.",
  },
  {
    icon: Mic,
    titleAr: "تحكم صوتي حر بـ Groq Whisper",
    titleEn: "Hands-Free Groq Whisper Voice",
    descAr:
      "تفريغ صوتي فائق الدقة عبر whisper-large-v3-turbo مع تمييز صوتي للاختصارات العربية/الإنجليزية، عبارة الإرسال «أوكي أرسل»، إرسال ذكي عند الصمت، وحذف وتراجع فوري.",
    descEn:
      "High-accuracy whisper-large-v3-turbo transcription tuned for Arabic phonetic trading acronyms, \"OK send\" voice trigger, smart silence auto-submit, and instant delete/undo.",
  },
  {
    icon: Wand2,
    titleAr: "تحكم كامل بدون نقر + المؤشر الموجّه",
    titleEn: "Zero-Press Control & Ghost Cursor",
    descAr:
      "التحكم بالشارت، الرسومات، المؤشرات، التخطيطات متعددة الألواح، قوائم المراقبة، مع زر تراجع Undo، ووضع «موجّه» يُظهر مؤشراً ذكياً ينزلق إلى الهدف قبل التنفيذ.",
    descEn:
      "Hands-free control of symbols, drawings, indicators, multi-pane layouts & watchlists with full Undo plus an optional Guided Ghost Cursor mode.",
  },
  {
    icon: Code2,
    titleAr: "توليد السكربتات والإصلاح الذاتي",
    titleEn: "Script Generation & Auto-Repair",
    descAr:
      "كتابة مؤشرات واستراتيجيات MersadScript v2 وPro JS (QuickJS-WASM) مع إصلاح ذاتي للأخطاء وحقن فوري مباشر على الشارت من داخل الدردشة.",
    descEn:
      "Generates bilingual MersadScript v2 and sandboxed Pro JS (QuickJS-WASM) studies with self-healing Auto-Repair and direct live injection onto the active chart.",
  },
  {
    icon: PieChart,
    titleAr: "جسر السكرينر واليوميات والهيمنة CRYPTOCAP",
    titleEn: "Screener, Journal Coach & CRYPTOCAP",
    descAr:
      "بناء فلاتر /screener صوتاً وكتابةً، مدرب أداء /journal، إجابات أخبار وماكرو مؤرخة، ومقاييس هيمنة متوافقة مع TradingView CRYPTOCAP لأفضل 125 عملة أصلية بدون المشتقات المغلفة.",
    descEn:
      "Bridges chat prompts to /screener filters, /journal Edge Coach insights, date-cited live news/macro Q&A, and TradingView-aligned Top-125 ex-wrapped CRYPTOCAP dominance metrics.",
  },
];

const QUANT_SCREENER_FEATURES = [
  {
    icon: Radar,
    titleAr: "مشتقات متعددة المنصات بدون عتبات ثابتة",
    titleEn: "Multi-Exchange Derivatives (Zero Hardcoded Cutoffs)",
    descAr:
      "تجميع لحظي من Binance وBybit وOKX لـ OI وتسارعه (1س/4س/24س)، التمويل الحالي والسنوي، Basis%، تدفق Spot/Perp، ونسب L/S ثلاثية المستويات مع تباين الحيتان عن التجزئة.",
    descEn:
      "Live Binance/Bybit/OKX waterfall for OI velocity (1h/4h/24h), current & annualized funding, Basis%, Spot/Perp flow ratio, 3-tier L/S ratios, and whale-retail log divergence.",
  },
  {
    icon: Activity,
    titleAr: "توزيع 4 أنظمة + Spearman IC + KNN",
    titleEn: "Soft 4-Regime Simplex, Online IC & KNN",
    descAr:
      "معايرة ذاتية (Robust Median/MAD Z-Score) ورتب سوقية حية مع 4 أنظمة احتمالية (Coil/Trend/Squeeze Stress/Chop)، وأوزان Spearman IC متعلمة، ومحرك نظائر Cosine KNN لتقدير EV وMFE وMAE.",
    descEn:
      "Self-relative Median/MAD Z-scores and live peer ranks driving a soft 4-regime simplex (Coil/Trend/Squeeze Stress/Chop), online Spearman IC weights, and masked Cosine KNN EV/MFE/MAE bounds.",
  },
  {
    icon: Sparkles,
    titleAr: "شريط التحولات الحية ودمج MersadScript وAI",
    titleEn: "Live Transitions, Hybrid Scanner & AI Handoff",
    descAr:
      "شريط تنبيهات حية لحظية للتحولات (جديد/انقلب/خروج) مع تنبيه صوتي اختياري، تقاطع فلاتر Quant مع نتائج MersadScript، وتحويل بضغطة واحدة إلى مساعد مرصاد AI مع سياق المشتقات الكامل.",
    descEn:
      "Real-time collapsible signal transition feed (NEW/FLIP/EXIT) with optional Web Audio chime, hybrid MersadScript × Quant filtering, and 1-click Quant-to-AI-Chat handoff with live derivatives lookup.",
  },
];

const FEATURES = [
  {
    icon: CandlestickChart,
    titleAr: "22 نوع شارت و21 إطاراً زمنياً",
    titleEn: "22 Chart Types & 21 Timeframes",
    descAr:
      "من 1 ثانية إلى 1 سنة بـ 22 نوع رسم بياني، عكس المقياس، محور يسار/يمين، منتقي المنطقة الزمنية، استعادة لحظية بلا فجوات عند الاستيقاظ، ونافذة عائمة Document PiP.",
    descEn:
      "From 1s–30s live crypto bars to 1Y across 22 chart styles, selectable timezone axis, Y-axis (+) quick alerts/orders, gapless wake-up candle recovery, and floating Document PiP.",
  },
  {
    icon: Activity,
    titleAr: "تدفق الأوامر الفوري والتاريخي",
    titleEn: "Live & Historical Crypto Orderflow",
    descAr:
      "بصمة Footprint بوضع Avg Size وبحث تاريخي مجاني aggTrades، فقاعات الحجم، دلتا الحجم التراكمية CVD، ملف TPO الحرفي، وإحصائيات الشموع Bar Stats مباشرة على الشارت.",
    descEn:
      "Footprint with Avg Size mode and $0 historical aggTrades lookback, Volume Bubbles, Cumulative Volume Delta (CVD), letter TPO Market Profile, and Bar Stats directly on the candle pane.",
  },
  {
    icon: PenTool,
    titleAr: "50 أداة رسم احترافية + Auto-Draw",
    titleEn: "50 Pro Drawing Tools & Auto-Draw",
    descAr:
      "قوائم مصنّفة للخطوط والقنوات وفيبوناتشي وجان وموجات إليوت والهارمونيك، مع شريط مفضلة عائم وقفل الكل وقوالب، ورسم تلقائي بضغطة واحدة من تحليل AI.",
    descEn:
      "Categorized flyouts for Channels, Fib/Gann, Elliott waves, Harmonics, Shapes & Brush, plus a draggable Favorites bar, Lock All, Templates, and 1-click AI Auto-Draw.",
  },
  {
    icon: Code2,
    titleAr: "63 مؤشراً، MersadScript وPro JS WASM",
    titleEn: "63 Indicators & Dual Script Engine",
    descAr:
      "63 مؤشراً مدمجاً (تشمل VRP، Vortex، Fisher، ZigZag، أنماط الشموع والبيفوت) مع محرك MersadScript ثنائي اللغة بإصلاح تلقائي بضغطة ومستورد Pine v5/v6 ومحرك Pro JS (QuickJS-WASM).",
    descEn:
      "63 built-in technical studies paired with bilingual MersadScript (deterministic 1-click Auto-Repair + Pine v5/v6 importer) and sandboxed Pro JS (QuickJS-WASM) with 20k deep backtesting.",
  },
  {
    icon: Sparkles,
    titleAr: "15 مدرسة AI محلية + مراجعة A–F",
    titleEn: "15 Local AI Schools & A–F Review",
    descAr:
      "محرك إجماع من 15 مدرسة تحليلية (هارمونيك، إليوت، وايكوف، SMC/ICT، سيولة، دايفرجنس، بروفايل الحجم، MTF)، رسم تلقائي على الشارت، ومراجعة الصفقات المرسومة A–F.",
    descEn:
      "15-school consensus engine (Harmonics, Elliott, Wyckoff, SMC/ICT, Liquidity, Divergence, Volume Profile, MTF), 1-click Auto-Draw, A–F Setup Review, and outcome tracking.",
  },
  {
    icon: Webhook,
    titleAr: "تنبيهات 24/7 وترحيل Trade Relay",
    titleEn: "24/7 Cloud Alerts & Trade Relay",
    descAr:
      "عامل خادمي 24/7 لتنبيهات السعر والمؤشرات والسكربتات عبر تيليجرام وWeb Push، مع ترحيل تلقائي لأوامر التداول التجريبي وقوالب ويب هوك JSON محمية ضد SSRF.",
    descEn:
      "Always-on server worker for price, indicator, and script alerts over Telegram & Web Push — plus Alert Trade Relay for automated Paper Orders and SSRF-safe JSON Webhooks.",
  },
  {
    icon: Calculator,
    titleAr: "حزمة 10/10 أدوات + Edge Stats وWhat-If",
    titleEn: "10/10 Tools Hub, Edge Stats & What-If",
    descAr:
      "9 حاسبات احترافية (حجم المركز، R:R، بيفوت، نمو مركب، نقطة، تعويض التراجع، خطر الإفلاس، هامش، ربح/خسارة) وساعة جلسات العالم، مع إحصائيات /journal ومحاكاة What-If.",
    descEn:
      "9 precision calculators plus the Global Sessions Clock in /tools, paired with /journal Edge Stats, What-If scenario grid, and TradingView .txt watchlist importing.",
  },
  {
    icon: Briefcase,
    titleAr: "تداول تجريبي ومونت كارلو وتحديات",
    titleEn: "Paper Trading, Monte Carlo & Challenges",
    descAr:
      "أوامر سوق ومحددة وإيقاف، سحب الوقف والهدف على الشارت، محاكاة مونت كارلو للتمويل Prop Firm، إعادة تشغيل 100x، ومبارزات 1v1.",
    descEn:
      "Market/Limit/Stop tickets with draggable SL/TP brackets, 100x Replay, Prop Firm Monte Carlo equity simulation, Blind Candle ELO puzzles, and 1v1 Duels.",
  },
  {
    icon: Newspaper,
    titleAr: "أخبار متعددة المصادر وشعارات موحدة",
    titleEn: "Multi-Source News & Universal Logos",
    descAr:
      "تجميع أخبار حسب فئة الأصل مع مصادر عربية أصلية وترجمة مالية بقاموس متخصص، ومصفوفة شعارات أصلية موحدة للعملات والأسهم والفوركس والسلع.",
    descEn:
      "Asset-class-filtered news aggregating crypto, FX, macro & equity feeds with native Arabic sources and financial glossary translation, plus daily-cached universal coin/asset logos.",
  },
  {
    icon: Radar,
    titleAr: "البحث، الفرز، الخريطة الحرارية والبث",
    titleEn: "Screener, Heatmap & Live Broadcast",
    descAr:
      "موجز أسعار مجاني متعدد المنصات (Binance، MEXC، Bybit، OKX، Gate.io، CoinGecko، GeckoTerminal) مع تداول (.SR) ومصر (.CA)، خريطة حرارية، فرز مباشر، وغرف صوتية WebRTC.",
    descEn:
      "Keyless multi-exchange waterfall (Binance, MEXC, Bybit, OKX, Gate.io, CoinGecko, GeckoTerminal) plus Tadawul (.SR) & EGX (.CA), squarified heatmap, screener & WebRTC voice rooms.",
  },
  {
    icon: Trophy,
    titleAr: "المتجر، الأفكار، المكتبة والمطورون",
    titleEn: "Store, Ideas, Library & Developers",
    descAr:
      "سوق مؤشرات واستراتيجيات المجتمع، صفحات الأفكار والرموز /symbols، المكتبة المفتوحة بنقرة تشغيل على الشارت، وملفات المطورين العامة.",
    descEn:
      "Community Script Store & Developer Profiles, Trading Ideas feed, /symbols overview pages, Open Script Library with 1-click chart launch, and full Arabic/English RTL parity.",
  },
];

export default function FeaturesPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-bg text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/features" />

      <main className="max-w-6xl mx-auto px-6 py-12 pb-20 flex-1 w-full space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border/60 pb-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-accent/30 bg-accent/10 text-accent text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{tx("مكونات منصة مرصاد إكس", "Terminal Capabilities")}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {tx("الميزات والأدوات المتكاملة", "Institutional Features, Zero Cost")}
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "مصممة من الألف إلى الياء لدعم الشارت متعدد المنصات، تحليل موجات إليوت، ولغة MersadScript ثنائية اللغة.",
                "Built from the ground up for multi-exchange charting, isolated Chart AI methodologies, and bilingual MersadScript studies."
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/chart"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
            >
              <span>{tx("افتح الشارت", "Open Chart")}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </Link>
            <Link
              href="/plans"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-surface text-xs font-semibold hover:border-accent/50 transition-colors"
            >
              <span>{tx("الباقات", "Plans")}</span>
            </Link>
          </div>
        </div>
        {/* Dedicated Phase F Showcase: MersadX AI Chat Copilot */}
        <section
          data-testid="features-ai-copilot-section"
          className="space-y-6 pt-2"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border/60 pb-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-accent/35 bg-accent/10 text-accent text-xs font-semibold">
                <Bot className="w-3.5 h-3.5" />
                <span>{tx("المرحلة F · مساعد مرصاد AI", "Phase F · MersadX AI Chat Copilot")}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text">
                {tx(
                  "مساعد تداول صوتي وكتابي عابر للصفحات (Ctrl+Shift+K / Alt+M)",
                  "Persistent Cross-Route AI Trading Copilot (Ctrl+Shift+K / Alt+M)"
                )}
              </h2>
              <p className="text-sm text-muted">
                {tx(
                  "يدير الشارت، المدارس الـ 15، السكربتات، الفرز، اليوميات، وأخبار الماكرو بمعمارية هجينة مجانية.",
                  "Orchestrates charting, all 15 analysis schools, scripts, screener filters, journal coaching, and cited news in a zero-bluff hybrid engine."
                )}
              </p>
            </div>
            <Link
              href="/ai"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-accent/40 bg-accent/10 text-accent text-xs font-semibold hover:bg-accent/20 transition-colors shrink-0"
            >
              <span>{tx("افتح مساحة AI", "Open AI Workspace")}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </Link>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {AI_COPILOT_FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <div
                  key={i}
                  className="p-6 rounded-2xl liquid-card border border-accent/20"
                >
                  <div className="w-11 h-11 rounded-xl bg-accent/15 border border-accent/30 text-accent flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-bold text-text mb-2.5">
                    {locale === "ar" ? f.titleAr : f.titleEn}
                  </h3>
                  <p className="text-muted leading-relaxed text-sm">
                    {locale === "ar" ? f.descAr : f.descEn}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Dedicated Phase G Showcase: Adaptive Quant Screener & Derivatives Engine */}
        <section
          data-testid="features-quant-screener-section"
          className="space-y-6 pt-2"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border/60 pb-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
                <Activity className="w-3.5 h-3.5" />
                <span>{tx("المرحلة G · الماسح الكمي التكيفي", "Phase G · Adaptive Quant Screener")}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-text">
                {tx(
                  "محرك المشتقات والذكاء الكمي بدون عتبات ثابتة (v2.8.0)",
                  "Adaptive Quant Screener & Multi-Exchange Derivatives Engine (v2.8.0)"
                )}
              </h2>
              <p className="text-sm text-muted">
                {tx(
                  "يدمج OI، التمويل، Basis%، نسب L/S للحيتان والتجزئة، أنظمة السوق الاحتمالية، وتنبيهات التحول الحية مع MersadScript ومساعد AI.",
                  "Fuses multi-exchange OI, funding, basis, 3-tier L/S ratios, soft regime probabilities, and live state transitions with MersadScript and AI Chat."
                )}
              </p>
            </div>
            <Link
              href="/screener"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/20 transition-colors shrink-0"
            >
              <span>{tx("افتح السكرينر الكمي", "Open Quant Screener")}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </Link>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {QUANT_SCREENER_FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <div
                  key={i}
                  className="p-6 rounded-2xl liquid-card border border-emerald-500/20"
                >
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-bold text-text mb-2.5">
                    {locale === "ar" ? f.titleAr : f.titleEn}
                  </h3>
                  <p className="text-muted leading-relaxed text-sm">
                    {locale === "ar" ? f.descAr : f.descEn}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <div className="space-y-6">
          <h2 className="text-2xl font-bold tracking-tight text-text border-b border-border/60 pb-3">
            {tx("قدرات المنصة الأساسية", "Core Terminal Capabilities")}
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f, i) => {
            const Icon = f.icon;
            return (
              <div
                key={i}
                className="p-6 rounded-2xl liquid-card"
              >
                <div className="w-11 h-11 rounded-xl bg-accent/12 border border-accent/25 text-accent flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-bold text-text mb-3">
                  {locale === "ar" ? f.titleAr : f.titleEn}
                </h3>
                <p className="text-muted leading-relaxed text-sm">
                  {locale === "ar" ? f.descAr : f.descEn}
                </p>
              </div>
            );
          })}
          </div>
        </div>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
