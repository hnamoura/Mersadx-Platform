"use client";

import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";

const RELEASES = [
  {
    version: "v0.7.0",
    date: "2026-12-08",
    titleAr: "المرحلة 7 — منصة التداول التجريبي الكاملة، مطابقة شارتاڤيا الشاملة (Full Stack)، وبيئة البناء والمجتمع",
    titleEn: "Phase 7 — Complete Docked Paper Trading Terminal, Full-Stack Chartavia Parity & Ecosystem",
    highlightsAr: [
      "لوحة التداول التجريبي السفلية القابلة للتوسيع مع تذكرة أوامر Market/Limit/Stop، تحجيم المخاطرة %، أزرار 1:1..1:3 R:R، سحب خطوط SL/TP مباشرة على الشارت، أزرار Buy/Sell العائمة، والمدرب التلقائي + مونت كارلو (1,000 سيناريو) وشبكة ماذا لو؟",
      "أدوات المحور التفاعلية: زر + السريع على محور السعر، العد التنازلي المدمج للشمعة، علامات الأحداث الاقتصادية على خط الزمن، منحنيات MA5/10/20 للحجم، واختيار المنطقة الزمنية العالمي (Cairo/UTC/NY/London/Tokyo)",
      "شريط الرسم المجمّع بالفئات (خطوط، قنوات 5 أدوات، فيبو وجان، إليوت بـ 15 درجة، هارمونيك، أنماط الشموع) + شريط الأدوات المفضلة العائم + قفل الكل + قوالب الرسم",
      "شريط الأيقونات الجانبي (10 أدوات) متضمناً مرشّح السوق المباشر داخل الشارت، اسأل الشارت الفوري، اللحظات المشابهة تاريخياً، والبث المباشر",
      "ترقية لغة MersadScript بدعم العربية/الإنجليزية، دوال fn وother() متعددة العملات، أطوار القمر، ومحرك الاختبار الخلفي للاستراتيجيات + 66 مؤشراً فنياً و20 نوع شارت و21 إطاراً زمنياً (تشمل 1s–30s و1Y)",
      "إضافة الصفحات الجديدة (/store، /challenges وCrowd Trade، /library، /docs، /privacy، /terms، /support) ولوحة التحليل التفاعلي بالسحب على /ai + توسيع FastAPI (DXY وبيانات الشركات وWebhooks) وهجرة Supabase الشاملة",
    ],
    highlightsEn: [
      "Full expandable Bottom Paper Trading Terminal with Market/Limit/Stop tickets, % Risk sizing, 1:1..1:3 R:R presets, draggable canvas SL/TP/Entry brackets, floating 1-Click Buy/Sell pills, Equity Curve, Automatic Coach, 1,000-run Monte Carlo & What-If grid",
      "Interactive canvas & axis controls: Y-axis crosshair (+) quick-action pill, Y-axis stacked bar countdown, X-axis Macro Calendar event pins, Volume MA5/10/20 overlay curves, and clickable global Timezone Picker syncing clock & candle axis",
      "Categorized Drawing Rail flyout menus (Lines, Channels, Fib/Gann, Elliott 15-Degree, Harmonics, Shapes, Bars Pattern/Date Range), per-tool Star favorites floating toolbar, Lock All, and Named Drawing Templates",
      "Slim 10-icon Right Edge Rail with In-Chart Live Screener & Ask-the-Chart Q&A alongside Similar Historical Moments pattern matcher, Live Broadcast sharing, and Cloud Sync pill",
      "Bilingual MersadScript (Via 0.5 parity) adding multi-line fn/return, cross-symbol other(), moon_phase(), Strategy/Expert Backtester report & equity curve, plus 66 indicators, 20 chart types & 21 timeframes (1s–30s & 1Y)",
      "Launched interactive drag-zone canvas on /ai plus /store, /challenges (Crowd Trade & Blind Candle Game), /library, /docs, /privacy, /terms, /support, FastAPI DXY + US Fundamentals + HTTPS Webhooks, and full multi-pane Supabase cloud sync",
    ],
  },
  {
    version: "v0.6.0",
    date: "2026-12-07",
    titleAr: "المرحلة 6 — خريطة الحرارة الجديدة، مطابقة شارتاڤيا، وإصلاحات الاستقرار الشاملة",
    titleEn: "Phase 6 — Squarified Heatmap, Full UI Collision Fixes & Chartavia Parity",
    highlightsAr: [
      "إعادة بناء خريطة الحرارة بخوارزمية Squarified Treemap متوافقة مع العربية RTL، مع عرض السعر، اسم العملة، ومفتاح التدرج (-8%..+8%)",
      "فصل شريط أدوات الشارت العلوي والسفلي لمنع أي تداخل مع شريط OHLC، وإضافة أزرار/عجلة تمرير الشريط وتصحيح شعار MersadX في RTL",
      "إغلاق WebSocket تلقائياً عند الخروج من الشارتات المقسمة، حفظ جلسة الزائر والسكربتات في localStorage، والتراجع Ctrl+Z عند تعديل الرسومات",
      "دعم النسخ المتعددة من نفس المؤشر (EMA 9 + EMA 50) مع تحكم مباشر على الشارت و4 مؤشرات جديدة (45 إجمالاً) و10 أنواع شارت",
      "عكس المقياس Alt+I، محور يسار/يمين، تحجيم السعر فقط، خطوط Bid/Ask الحية، حجم السعر الرئيسي، لوحة أوامر Ctrl+K (> )، وتحديث محرك MersadScript بـ while",
      "توسيع الأصول متعددة الأسواق (90 أصلاً غير رقمي + أخبار RSS في FastAPI + تحليل AI لكامل الشموع) وأعلام المراقبة، ملاحظات الرموز، والمفكرة الاقتصادية",
    ],
    highlightsEn: [
      "Rebuilt Heatmap with an RTL-safe Squarified Treemap showing prices, coin names, mobile layout fixes, and a -8%..+8% color gradient legend",
      "Moved FoldChip, AI Region, and CompareBar into a non-overlapping Chart HUD bar; fixed DateRangeBar 1024px collision, LTR brand wordmark, and TopBar edge scroll arrows + wheel slide",
      "Fixed 2x2 split WebSocket cleanup leak, guest session/script persistence across reloads, Escape tool cancellation, Undo on drawing edits, Screener debug text leak, and mobile ScriptEditor responsiveness",
      "Enabled multi-instance duplicate indicators (e.g. EMA 9 + EMA 50) with inline eye/settings/move-pane/remove chips plus 4 new indicators (HMA, StochRSI, Chandelier, Key Levels — 45 total)",
      "Added 10 chart types (Hollow Up/Down), Alt+I invert scale, Left/Right axis, Scale Price Only, live crypto Bid/Ask lines, main-pane Volume overlay, Ctrl+K command palette (>), Replay bar-pick, and while loops in MersadScript",
      "Expanded multi-market assets (90+ Forex/US/Metals/Indices/EGX), upgraded FastAPI AI window sampling & RSS news, Watchlist rename/7-color flags/notes, and Economic Calendar",
    ],
  },
  {
    version: "v0.5.0",
    date: "2026-12-07",
    titleAr: "المرحلة 5 — محاذاة التوقيت والمقارنة، التخطيطات المحفوظة، والتداول الورقي",
    titleEn: "Phase 5 — Multi-Market Time Sync, Saved Layouts, Date Navigation & Replay Paper Trading",
    highlightsAr: [
      "تطبيع توقيت أصول الفوركس والأسهم والمعادن إلى مللي ثانية ومواءمة المقارنة عبر الأصول، مع تقييم فوري لمدخلات السكربت",
      "تثبيت 3 أطر زمنية، شريط النطاق السريع (1D..ALL)، الانتقال لتاريخ (Alt+G)، الكتابة السريعة، ونافذة السعر العائم",
      "نوعا شارت خط الأساس والخط المتدرج، نطاق RSI 70/30، نقاط ارتكاز القمم/القيعان (41 مؤشراً)، وتخطيطات مساحة العمل",
      "محاكي التداول الورقي داخل الإعادة مع حفظ التقدم لـ 30 يوماً واختيار تاريخ عشوائي ووضع التركيز الكامل",
      "قوائم مراقبة متعددة مع استيراد/تصدير، حفظ المسودة و Ctrl+/ في المحرر، وهيمنة BTC.D وأخبار الأسواق",
    ],
    highlightsEn: [
      "Normalized delayed forex/stocks/metals candles to epoch ms, added cross-asset compare bar matching, live custom script input re-evaluation, and reactive footer source/connection state",
      "Header live price pill, pinned favorite timeframes, Date Range strip (1D..ALL), Go to Date (Alt+G), Just-Type jumping, Floating Price PiP, and cursor-price context menu",
      "Added Baseline and Step-Line chart types, RSI 70/30 bands, Pivot Points High/Low (41 indicators), Named Workspace Layouts, and Clean Fullscreen mode",
      "Upgraded Replay with 30-day progress memory, Random Bar jump, and interactive Paper Trading simulator (balance, open/realized PnL, win rate)",
      "Multi-watchlists with TXT/CSV import/export, Script Editor draft auto-save & Ctrl+/ comments, BTC.D global market cap stats, and Market Headlines feed",
    ],
  },
  {
    version: "v0.4.0",
    date: "2026-12-07",
    titleAr: "المرحلة 4 — محرك السكربت الدقيق، نافذة البيانات، المحفظة، وجلسات السوق",
    titleEn: "Phase 4 — Precise Scripting Engine, Data CSV, Portfolio & Market Sessions",
    highlightsAr: [
      "إصلاح محرك MersadScript (بث القيم الأحادية، العلامات على الشموع الفعلية، #hex، والعمليات المنطقية and/or)",
      "محاذاة QuickJS WASM لقيم البداية (null) وعلامات السكربت النقطية على الشارت",
      "اختصارات الأدوات والمقاييس (Alt+T/H/J/V/F/L/P/S) ومرادفات البحث (Gold, US100, CIB)",
      "نافذة البيانات وتصدير CSV، متتبع المحفظة بالربح والخسارة الحية، وجلسات الأسواق العالمية",
      "ترقية الفرص (قريب من القاع، القطاعات، شريط مدى اليوم) وملاحظات العملة والعملات المرتبطة وحاسبة R:R",
    ],
    highlightsEn: [
      "Fixed MersadScript evaluator/parser (bar-accurate markers, scalar broadcasting, unquoted #hex, and/or)",
      "Aligned QuickJS WASM warmup padding (null) and crisp point-positioned mxScriptMarker overlays",
      "Full keyboard shortcuts (Alt+T/H/J/V/F/L/P/S), modal Escape closing, and multi-market search aliases",
      "Live Data Window & CSV Export, Portfolio PnL tracker, and UTC Trading Sessions indicators",
      "Screener Near-Low/Sector/Day-Range bars, Symbol notes & related coins, and instant Ask-the-Chart Q&A + R:R",
    ],
  },
  {
    version: "v0.3.0",
    date: "2026-12-06",
    titleAr: "المرحلة 3 — دلتا الحجم الفعلية، SAR المخصص، وأنماط الشموع وبيانات العقود الدائمة",
    titleEn: "Phase 3 — Real Orderflow Delta, Custom SAR, Candle Patterns & Futures Details",
    highlightsAr: [
      "إصلاح التوسيط RTL للهاتف وشريط خصائص الرسم مع النسخ والوسوم المباشرة",
      "مؤشر MX_DELTA باستخدام حجم الشراء الفعلي وMX_SAR بالألوان المخصصة و5 أنماط شموع مرقمة",
      "ألوان الشموع المخصصة، تعديل وحذف السكربتات، تمويل Binance Futures وقطاعات الخريطة الحرارية",
    ],
    highlightsEn: [
      "Fixed mobile RTL overlay centering and added interactive DrawingPropertiesBar with cloning and badges",
      "Upgraded MX_DELTA using Binance takerBuyBaseVolume, customizable MX_SAR, and 5 labeled candlestick patterns",
      "Custom candle color pickers, My Scripts editing/deletion/inputs, Futures funding & OI, and Heatmap sectors",
    ],
  },
  {
    version: "v0.2.0",
    date: "2026-12-02",
    titleAr: "المرحلة 2 — المؤشرات وأدوات الرسم والمراقبة",
    titleEn: "Phase 2 — Indicators, Drawing Tools & Watchlist",
    highlightsAr: [
      "نافذة المؤشرات بثلاث لوحات مع 40 مؤشراً مدمجاً في 6 تصنيفات",
      "سكة رسم كاملة مع 12 أداة وتراجع وإعادة",
      "مراقبة مباشرة مع بث MiniTicker من باينانس فيجن",
      "شريط المقارنة، رقعة المؤشرات، شريط تنقل الرسم البياني",
      "حفظ تلقائي للمساحات والرسومات والتنبيهات في Supabase",
    ],
    highlightsEn: [
      "3-pane Indicators Modal featuring 40 built-in indicators across 6 categories",
      "Complete drawing rail with 12 tools, magnet mode, and Undo/Redo history",
      "Live Watchlist backed by Binance Vision miniTicker WebSocket stream",
      "Overlay Compare bar, Indicator Fold chip, and quick chart navigation controls",
      "Cloud persistence for workspaces, drawings, and price alerts in Supabase",
    ],
  },
  {
    version: "v0.1.0",
    date: "2026-12-02",
    titleAr: "المرحلة 1 — القشرة الأساسية والرسم البياني المباشر",
    titleEn: "Phase 1 — Core Shell & Live Charting",
    highlightsAr: [
      "مونوريبو Next.js 15 + Tailwind v4 + Zustand + TanStack Query",
      "مهايئ KLineChart v10 مع بيانات باينانس فيجن وبث الشموع المباشر",
      "دعم فوري للغة العربية والإنجليزية مع اتجاه RTL/LTR",
      "تصميم أصلي لمنصة مرصاد إكس",
      "تطبيق ويب تقدمي (PWA) مع manifest وService Worker",
    ],
    highlightsEn: [
      "Next.js 15 + Tailwind v4 + Zustand + TanStack Query monorepo foundation",
      "KLineChart v10 adapter wired to Binance Vision REST klines and live candle WS",
      "Instant Arabic and English localization with RTL/LTR layout switching",
      "Native MersadX brand design and responsive workbench shell",
      "Progressive Web App (PWA) manifest and offline service worker setup",
    ],
  },
];

export default function ChangelogPage() {
  const { locale, tx } = useLocale();

  return (
    <div className="min-h-screen bg-surface text-text selection:bg-accent/30">
      <MarketingNav activePath="/changelog" />

      <main className="max-w-4xl mx-auto px-6 py-12">
        <div className="flex items-center gap-3 mb-10">
          <h1 className="text-3xl font-bold tracking-tight">
            {tx("سجل التحديثات", "Changelog")}
          </h1>
          <span className="px-2 py-0.5 rounded text-[10px] text-muted border border-border">
            {tx("الإصدارات", "Releases")}
          </span>
        </div>

        <div className="space-y-8">
          {RELEASES.map((r) => (
            <div key={r.version} className="border border-border rounded-xl p-6 bg-surface-2/50">
              <div className="flex items-start gap-4 mb-3">
                <span className="text-[11px] font-bold text-accent bg-accent/10 px-2 py-0.5 rounded">
                  {r.version}
                </span>
                <span className="text-xs text-muted">{r.date}</span>
              </div>
              <h2 className="text-xl font-bold text-text mb-3">
                {locale === "ar" ? r.titleAr : r.titleEn}
              </h2>
              <ul className="space-y-1.5 text-sm text-muted">
                {(locale === "ar" ? r.highlightsAr : r.highlightsEn).map((h, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
