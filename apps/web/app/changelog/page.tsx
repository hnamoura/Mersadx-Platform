"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";

const RELEASES: Array<{
  version: string;
  date: string;
  titleAr: string;
  titleEn: string;
  highlightsAr: string[];
  highlightsEn: string[];
}> = [
  {
    version: "v2.8.0",
    date: "2026-12-25",
    titleAr: "المرحلة G: الماسح الكمي التكيفي، محرك المشتقات متعدد المنصات، شريط التحولات الحية، والتكامل مع مساعد مرصاد AI",
    titleEn: "Phase G: Adaptive Quant Screener, Multi-Exchange Derivatives Engine, Live Signal Transition Feed & AI Chat Bridge",
    highlightsAr: [
      "الشريحة G1 — محرك الذكاء الكمي الخادمي (/api/v1/screener/intelligence* و /engine-health): تجميع مشتقات متعدد المنصات (Binance → Bybit → OKX) لـ OI وتسارعه (1س/4س/24س)، التمويل الحالي والسنوي، Basis%، تدفق Spot/Perp، ونسب L/S ثلاثية المستويات مع تباين الحيتان عن التجزئة (ln) وتخزين Supabase مع بديل الذاكرة الآمن.",
      "نموذج رياضي ذاتي المعايرة بدون أي عتبات تداول ثابتة: Median/MAD Z-Scores ورتب سوقية حية، توزيع ناعم لـ 4 أنظمة سوق (Coil / Trend / Squeeze Stress / Chop)، أوزان Spearman IC متعلمة بالانكماش البايزي، ونظائر Cosine KNN مقنّعة لحساب EV وEV LCB وMFE وMAE.",
      "الشريحة G2 — واجهة السكرينر الاحترافية: 4 أوضاع عرض (نظرة عامة، المشتقات ونسب L/S، إشارات ما قبل الحركة، تدفق السبوت والمشتقات)، شريط شفافية المحرك وأوزان IC، لوحة تحليل تفصيلية للزوج مع نسب الحيتان/التجزئة وأبرز المحركات الإحصائية.",
      "الشريحة G3 — شريط التحولات الحية الآن (NEW/FLIP/EXIT) مع تنبيه صوتي اختياري عبر Web Audio API، تقاطع فلاتر Quant مع نتائج فاحص MersadScript الهجين، وتحويل بضغطة واحدة «تحليل بمرصاد AI» مع تمرير سياق المشتقات والـ EV المضغوط.",
      "جسر أوامر صوتية وكتابية من مساعد مرصاد AI إلى السكرينر (مثل «افتح السكرينر على المشتقات»، «اعرض عملات ضغط التقلب»، «اعرض الإشارات القابلة للتنفيذ») بالإضافة إلى استعلام مباشر داخل الدردشة عن وضع الحيتان والتمويل والـ OI لأي عملة.",
    ],
    highlightsEn: [
      "Slice G1 — Adaptive Quant Screener Backend (/api/v1/screener/intelligence* & /engine-health): multi-exchange derivatives waterfall (Binance → Bybit → OKX) for OI velocity (1h/4h/24h), current & annualized funding, Basis%, Spot/Perp flow ratio, 3-tier L/S ratios, and whale–retail log divergence with Supabase persistence + graceful memory fallback.",
      "Self-calibrating zero-hardcoded-threshold math: robust Median/MAD Z-scores + live cross-sectional ranks, soft 4-regime simplex (Coil / Trend / Squeeze Stress / Chop), online recency-weighted Spearman IC with Empirical Bayes shrinkage, and masked Cosine KNN analogues for EV, EV LCB, MFE, and MAE bounds.",
      "Slice G2 — Pro Screener UI: 4 view presets (Overview, Derivatives & L/S, Quant Signals, Spot vs. Perp Flow), EngineHealthStrip with expandable learned IC weights, QuantScoreCell attribution tooltips/popovers, and deep ScreenerRowDrawer positioning breakdown.",
      "Slice G3 — Live SignalTransitionFeed (NEW/FLIP/EXIT) with sessionStorage deduplication and optional Web Audio chime, Hybrid MersadScript × Quant dynamic filter intersection with QuantScoreCell alongside script hits, and 1-click Quant-to-AI-Chat handoff with compact non-null quant_context.",
      "AI Chat ↔ Quant Screener voice/text bridge (e.g., \"open screener derivatives\", \"show coil regime coins\", \"show actionable quant signals\") plus direct in-chat live derivatives & positioning lookups grounded strictly in non-null upstream telemetry.",
    ],
  },
  {
    version: "v2.7.0",
    date: "2026-12-25",
    titleAr: "المرحلة F: مساعد مرصاد AI التفاعلي، التحكم الصوتي Groq Whisper، وتوافق هيمنة TradingView CRYPTOCAP",
    titleEn: "Phase F: MersadX AI Chat Copilot, Groq Whisper Hands-Free Voice & TradingView CRYPTOCAP Dominance Parity",
    highlightsAr: [
      "إطلاق مساعد مرصاد الذكي العابر للصفحات (Ctrl+Shift+K / Alt+M) بمعمارية من طبقتين: أوامر محلية فورية بـ 0 توكن + استدلال $0 عبر Groq/Gemini/OpenRouter مع وضع «موجّه» بالمؤشر الذكي وتراجع فوري Undo.",
      "دعم جميع مدارس التحليل الـ 15 بشكل فردي أو مركّب (إليوت، الهارمونيك، وايكوف، النماذج، حركة السعر، السيولة، الدايفرجنس، بروفايل الحجم، MTF، النظام، جان، SMC، ICT، فيبوناتشي، الدعم والمقاومة) مع رسم تلقائي موثق.",
      "تحكم صوتي حر عبر Groq Whisper (whisper-large-v3-turbo) مع تمييز الاختصارات العربية/الإنجليزية، عبارة الإرسال «أوكي أرسل»، إرسال ذكي عند الصمت، وحذف وتراجع فوري دون استهلاك حصة المحادثة.",
      "توليد وإصلاح ذاتي وحقن مباشر لسكربتات MersadScript v2 وPro JS (WASM)، جسر فلاتر /screener، مدرب أداء /journal، وإجابات أخبار وماكرو بمصادر مؤرخة.",
      "توحيد حسابات TOTAL وTOTAL2 وTOTAL3 وOTHERS وهيمنة BTC.D/ETH.D/SOL.D/USDT.D/USDC.D/BNB.D/XRP.D/STABLE.D/OTHERS.D وفق منهجية TradingView CRYPTOCAP لأفضل 125 عملة أصلية بعد استبعاد المشتقات المغلفة والرهن السائل (stETH، wstETH، WBTC، WETH، sUSDe، BUIDL، figr_heloc) مع تغيير 24س النسبي.",
      "إصلاح اقتطاع أسماء TOTAL/TOTAL2/TOTAL3/OTHERS في واجهة /markets العربية (RTL) وإضافة حشوة سفلية تمنع تداخل زر المساعد العائم مع الصفوف السفلية.",
    ],
    highlightsEn: [
      "Launched persistent cross-route MersadX AI Chat Copilot (Ctrl+Shift+K / Alt+M) with 2-tier architecture: 0-token local deterministic commands + $0 Groq/Gemini/OpenRouter reasoning, Guided Ghost Cursor mode, and full Undo.",
      "Wired all 15 canonical AI analysis schools (single & multi-school combos) with zero-bluff Auto-Draw directly onto the active chart.",
      "Added hands-free Groq Whisper (whisper-large-v3-turbo) voice control with Arabic phonetic acronym recognition, \"OK send\" voice trigger, smart silence auto-submit, and instant delete/undo without deducting chat quota.",
      "Enabled MersadScript v2 / Pro JS (WASM) code generation with self-healing auto-repair and live chart injection, /screener filter bridge, /journal Edge Coach, and date-cited live news/macro Q&A.",
      "Aligned TOTAL, TOTAL2, TOTAL3, OTHERS, and BTC.D/ETH.D/SOL.D/USDT.D/USDC.D/BNB.D/XRP.D/STABLE.D/OTHERS.D with TradingView CRYPTOCAP Top-125 native coins (excluding wrapped, liquid-staked, staked-stable & private-credit RWA tokens like stETH, wstETH, WBTC, WETH, sUSDe, BUIDL, figr_heloc) using exact relative 24h % changes.",
      "Fixed RTL truncation of TOTAL/TOTAL2/TOTAL3/OTHERS cards in /markets and added bottom scroll padding across scrollable routes so the AI Chat FAB never overlaps bottom rows.",
    ],
  },
  {
    version: "v2.6",
    date: "2026-12-24",
    titleAr: "أخبار متعددة المصادر بالعربية الأصلية، شعارات أصول موحدة، وأدوات Phases D & E",
    titleEn: "Multi-Source Arabic News, Universal Asset Logos, Orderflow History & Phase D/E Hardening",
    highlightsAr: [
      "إطلاق مجمّع أخبار متعدد المصادر حسب فئة الأصل مع مصادر عربية أصلية وترجمة مالية مدعومة بقاموس متخصص وإزالة التكرار وتصحيح التفاف اللوحات في RTL.",
      "إضافة خريطة شعارات أصلية موحدة (CoinGecko/CoinPaprika يومية) مع تطبيع الرموز (.P، 1000*، -SWAP، FX، المعادن) وتغطية كاملة لأيقونات الأصول عبر جميع الشاشات.",
      "دعم تدفق الأوامر التاريخي المجاني aggTrades وبصمة Footprint بوضع Avg Size، وترحيل التنبيهات Trade Relay + قوالب JSON Webhook الآمنة.",
      "إطلاق حزمة 10/10 أدوات وساعات الجلسات في /tools، إحصائيات Edge Stats ومحاكاة What-If في /journal، مستورد TradingView .txt، الإصلاح التلقائي للسكربت، والرسم التلقائي AI بضغطة واحدة.",
      "تحسين التباين في الوضع الفاتح وتثبيت قوائم TopBar في RTL وتحصين عمليات الإدارة واستقرار اختبارات E2E.",
    ],
    highlightsEn: [
      "Launched asset-class-filtered multi-source news aggregation with native Arabic feeds, financial-glossary Arabic translation, deduplication, and RTL overlay/clipping fixes.",
      "Added a 24h server-cached universal coin logo manifest, symbol normalization (.P, 1000*, -SWAP, FX, metals), runtime CG:/GT: registry, and AssetIcon coverage across 7 additional surfaces.",
      "Shipped $0 paginated historical crypto Orderflow (aggTrades lookback + Footprint Avg Size mode), Alert Trade Relay (auto Paper Orders + SSRF-safe JSON Webhooks), Document PiP, and gapless wake-up recovery.",
      "Completed the 10/10 /tools hub, /journal Edge Stats & What-If simulator, TradingView .txt watchlist & Pine v5/v6 importers, deterministic 1-click Script Auto-Repair, and 1-click AI Auto-Draw.",
      "Hardened admin mutation error handling, fixed TopBar RTL viewport clamping, improved light-mode WCAG contrast across badges/bars, and eliminated flaky Playwright E2E waits.",
    ],
  },
  {
    version: "v2.5",
    date: "2026-12-11",
    titleAr: "دعم جميع المنصات بدون مفاتيح، مؤشرات الهيمنة الكاملة، وتوافق MersadScript v2",
    titleEn: "Keyless Multi-Exchange Crypto Feeds, Dominance Indices & MersadScript v2 Parity",
    highlightsAr: [
      "توسيع البحث والرسوم البيانية لتشمل Binance Spot/Futures، MEXC Spot/Futures، Bybit، OKX، Gate.io، CoinGecko وGeckoTerminal مجاناً وبدون مفاتيح API.",
      "إصلاح بحث واضافة مؤشرات الهيمنة والسيولة الرقمية (BTC.D, ETH.D, USDT.D, TOTAL, TOTAL2, TOTAL3, OTHERS, OTHERS.D) إلى قائمة المراقبة والمقارنة.",
      "ترقية لغة MersadScript إلى التوافق الكامل مع محرك MersadScript v2: أوامر expert وtool التفاعلية بالنقاط، متغيرات keep و:=، لوحات HUD بـ 9 زوايا، الحسابات الفلكية للكواكب وتراجع عطارد.",
      "دعم إشعارات الدفع الفورية Web Push والبريد الاختياري والتنبيهات المائلة للرسم.",
    ],
    highlightsEn: [
      "Expanded zero-cost, zero-API-key crypto search and OHLCV waterfalls across Binance Spot/Futures, MEXC Spot/Futures, Bybit v5, OKX v5, Gate.io v4, CoinGecko, CoinPaprika, and GeckoTerminal.",
      "Fixed Watchlist '+ Add', CompareBar, and Symbol Search for crypto global dominance/cap indices (BTC.D, ETH.D, USDT.D, TOTAL, TOTAL2, TOTAL3, OTHERS, OTHERS.D).",
      "Upgraded TypeScript & Python MersadScript runtimes to full MersadScript v2 parity: interactive chart-point tools, expert strategies with stop/target fills, keep/:=, 9-corner HUD panels, levels, drawings, and planetary astro.",
      "End-to-end 8-pane workspace layout sync, custom script cloud persistence, sloped trendline alerts, and browser Web Push notifications.",
    ],
  },
  {
    version: "v2.4",
    date: "2026-12-08",
    titleAr: "مراقب التنبيهات السحابي 24/7، سجل المحللين الموثق، والاختبار الخلفي العميق",
    titleEn: "24/7 Alert Worker, Verified Analyst Ledger & Deep Backtesting",
    highlightsAr: [
      "إطلاق محرك مراقبة التنبيهات على مدار الساعة مع Webhooks الآمنة وTelegram.",
      "سجل التوقعات الموثق للمحللين بقياس نسب المخاطرة والعائد R:R.",
      "دعم المحفظة الفورية ومكبر الشموع للأطر الدنيا أثناء الاختبار الخلفي.",
    ],
    highlightsEn: [
      "24/7 cloud alert evaluation engine with SSRF-safe webhooks and Telegram delivery.",
      "Verified Analyst Predictions Ledger with transparent Entry/Stop/Target tracking.",
      "Multi-pane workspace splitting up to 4x2 (8 charts) and Bar Magnifier backtesting.",
    ],
  },
];

export default function ChangelogPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-bg text-text selection:bg-accent/30 flex flex-col">
      <MarketingNav activePath="/changelog" />

      <main className="max-w-4xl mx-auto px-6 py-12 pb-20 flex-1 w-full">
        <div className="flex items-center gap-3 mb-10">
          <h1 className="text-3xl font-bold tracking-tight">
            {tx("سجل التحديثات", "Changelog")}
          </h1>
          <span className="px-2 py-0.5 rounded text-xs text-muted border border-border">
            {tx("الإصدارات", "Releases")}
          </span>
        </div>

        <div className="relative space-y-6 before:absolute before:inset-y-2 before:start-3 before:w-px before:bg-border/70 ps-8">
          {RELEASES.map((r) => (
            <div key={r.version} className="relative rounded-2xl p-6 liquid-card">
              <span className="w-2.5 h-2.5 rounded-full bg-accent ring-4 ring-bg absolute -start-[25px] top-7" />
              <div className="flex items-center gap-3 mb-3">
                <span dir="ltr" className="font-mono text-xs font-bold text-accent bg-accent/10 border border-accent/30 px-2.5 py-0.5 rounded">
                  {r.version}
                </span>
                <span dir="ltr" className="font-mono text-xs text-muted">{r.date}</span>
              </div>
              <h2 className="text-xl font-bold text-text mb-3">
                {locale === "ar" ? r.titleAr : r.titleEn}
              </h2>
              <ul className="space-y-2 text-sm text-muted leading-relaxed">
                {(locale === "ar" ? r.highlightsAr : r.highlightsEn).map((h, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent mt-2 shrink-0" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
