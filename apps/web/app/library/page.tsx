"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Copy, Check, Code2, ArrowUpRight } from "lucide-react";
import { extractScriptCredit } from "@/lib/scripting/inputs";

const LIBRARY_STUDIES = [
  {
    id: "ema-ribbon",
    titleAr: "شريط المتوسطات الأسي (EMA Ribbon)",
    titleEn: "Multi-EMA Trend Ribbon",
    category: "Trend",
    author: "MersadX Core",
    descAr: "يرسم 4 متوسطات أسية متدرجة لكشف زخم الاتجاه الصاعد والهابط بوضوح.",
    descEn: "Plots 4 stacked exponential moving averages to visualize directional expansion.",
    code: `indicator "EMA Ribbon" overlay
input fast = 9 "Fast EMA" (2..100)
input mid = 21 "Mid EMA" (5..200)
input slow = 55 "Slow EMA" (10..300)
draw ema(close, fast) name "EMA Fast" color blue width 2
draw ema(close, mid) name "EMA Mid" color yellow width 2
draw ema(close, slow) name "EMA Slow" color purple width 2`,
  },
  {
    id: "rsi-momentum-alert",
    titleAr: "مؤشر القوة النسبية مع تنبيه التشبع",
    titleEn: "RSI Extremes & Crossover Alert",
    category: "Momentum",
    author: "Dr. Mahdy Lab",
    descAr: "يحسب مؤشر RSI(14) ويرسل تنبيهات وإشارات تلقائية عند اختراق مستويات التشبع.",
    descEn: "Computes RSI(14) and triggers signals on overbought/oversold crossovers.",
    code: `indicator "RSI Extremes" pane
input len = 14 "Length" (2..100)
let r = rsi(close, len)
draw r name "RSI" color purple width 2
if crossup(r, 30) then
  mark below "▲" color green
  alert "RSI Bullish Reversal at {close}"
end`,
  },
  {
    id: "btc-relative-strength",
    titleAr: "القوة النسبية مقابل البيتكوين (Cross-Symbol)",
    titleEn: "Altcoin vs BTC Relative Strength",
    category: "Multi-Asset",
    author: "Quant Desk",
    descAr: "يستخدم دالة other() لمقارنة أداء العملة الحالية مقابل إغلاقات BTCUSDT مباشرة.",
    descEn: "Uses cross-symbol other() to measure ratio strength against BTCUSDT.",
    code: `indicator "Alt / BTC Strength" pane
let btc = other("BTCUSDT", "close")
let ratio = close / btc * 1000
draw ratio name "Ratio" color blue width 2
draw ema(ratio, 20) name "Ratio EMA" color orange width 1`,
  },
  {
    id: "lunar-cycle-filter",
    titleAr: "مؤشر دورات القمر (Astronomy Signal)",
    titleEn: "Lunar Phase Trend Filter",
    category: "Astronomy",
    author: "Cycle Research",
    descAr: "يحسب الطور الفلكي للقمر لكل شمعة باستخدام دالة moon_phase() المدمجة.",
    descEn: "Computes astronomical lunar phase [0..1] on every bar with moon_phase().",
    code: `indicator "Moon Phase Cycle" pane
let m = moon_phase()
draw m name "Moon Phase" color yellow width 2
if m > 0.48 and m < 0.52 then
  mark above "🌕" color yellow
end`,
  },
  {
    id: "ema-expert-strategy",
    titleAr: "استراتيجية تقاطع المتوسطات (Expert Backtest)",
    titleEn: "EMA Dual Crossover Strategy",
    category: "Strategy / Expert",
    author: "MersadX Strategy",
    descAr: "استراتيجية تداول متكاملة مع تقارير الأرباح ومنحنى حقوق الملكية.",
    descEn: "Automated long/short crossover strategy producing full trade & equity report.",
    code: `strategy "EMA Dual Crossover" overlay
input fast = 9 "Fast Period" (2..100)
input slow = 21 "Slow Period" (5..300)
let a = ema(close, fast)
let b = ema(close, slow)
draw a name "Fast" color blue width 2
draw b name "Slow" color orange width 2
if crossup(a, b) then
  buy
end
if crossdown(a, b) then
  sell
end`,
  },
  {
    id: "bollinger-squeeze",
    titleAr: "نطاقات بولنجر وزخم الاختراق",
    titleEn: "Bollinger Bands & Hull Filter",
    category: "Volatility",
    author: "MersadX Volatility",
    descAr: "يحسب انحراف بولنجر القياسي مع متوسط هال السريع لاكتشاف بداية الانطلاق السعري.",
    descEn: "Combines 20-period Bollinger envelope with fast Hull MA directional slope.",
    code: `indicator "Bollinger Hull Band" overlay
input len = 20 "Length" (5..100)
let basis = sma(close, len)
let dev = stdev(close, len) * 2
draw basis + dev name "BB Upper" color red width 1
draw basis - dev name "BB Lower" color green width 1
draw hma(close, 16) name "HMA 16" color blue width 2`,
  },
  {
    id: "roc-momentum-loop",
    titleAr: "متذبذب معدل التغير والتسارع",
    titleEn: "Rate of Change & Impulse Signal",
    category: "Momentum",
    author: "Quant Desk",
    descAr: "يقيس نسبة التسارع السعري عبر roc() ويرسم إشارة تنعطف إيجابياً فوق خط الصفر.",
    descEn: "Tracks percentage price velocity using roc() with zero-line impulse marks.",
    code: `indicator "ROC Impulse" pane
input len = 12 "ROC Period" (2..60)
let r = roc(close, len)
draw r name "ROC %" as area color (r > 0 ? mint : rose) width 2
level 0 name "Zero" color gray dashed
if crossup(r, 0) then
  mark below "▲" color mint
end`,
  },
  {
    id: "anchor-fib-tool",
    titleAr: "أداة فيبوناتشي والمرتكز التفاعلية (MersadScript Tool)",
    titleEn: "Anchor Fib & Projection Tool",
    category: "Drawing Tools",
    author: "MersadX Core",
    descAr: "أداة رسم تفاعلية بنقطتين على الشارت ترسم الاتجاه ومستوى 50% ودائرة النطاق ولوحة HUD.",
    descEn: "2-point interactive MersadScript chart tool plotting trend vector, mid-level, circle, and live delta panel.",
    code: `tool "Anchor Fib Tool" overlay
info credit "MersadX Quant Lab"
input a = point "Anchor Start"
input b = point "Anchor End"
let col = input color "Vector Color" = sky

if a > 0 and b > 0 then
  new_line(a_bar, a_price, b_bar, b_price, col, 2, "solid", "none")
  let mid = (a_price + b_price) / 2
  hline(mid, "50% Mid", gold, "dashed", 1, a_bar)
  new_circle(a_bar, a_price, b_bar, b_price, col, fade(col, 0.12))
  new_label(b_bar, b_price, "Δ " + to_text(round((b_price - a_price) / a_price * 100, 2)) + "%", col, "above", white, "small")
end

let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Range", gray)
cell_in(p, 0, 1, (a > 0 and b > 0 ? to_text(abs(round(b_price - a_price, 4))) : "Click 2 pts"), sky, null, "right", "small", true)`,
  },
  {
    id: "astro-mercury-cycle",
    titleAr: "مؤشر الكواكب وتراجع عطارد (Astro)",
    titleEn: "Planetary Longitude & Mercury Retrograde",
    category: "Astronomy",
    author: "Cycle Research",
    descAr: "يتتبع زاوية الكوكب بالدرجات وفترات تراجع عطارد والزهرة عبر الدوال الفلكية.",
    descEn: "Tracks ecliptic planetary longitude and Mercury retrograde regimes with HUD status panel.",
    code: `indicator "Astro Mercury Cycle" pane
info credit "MersadX Cycle Research"
let merc = planet("mercury")
let retro = retrograde("mercury")
draw merc name "Mercury °" as dots color (retro ? rose : sky) width 2
level 180 name "180°" color gray dashed
let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Mercury", gray)
cell_in(p, 0, 1, (retro ? "RETRO" : "DIRECT"), (retro ? rose : mint), null, "right", "small", true)`,
  },
  {
    id: "htf-structure-box",
    titleAr: "صناديق السيولة والإطار الأعلى (HTF)",
    titleEn: "4H Structure Band & Dynamic Box",
    category: "Multi-Asset",
    author: "MersadX Core",
    descAr: "يرسم نطاق الإطار الأعلى 4 ساعات عبر htf() مع خط امتداد لآخر شمعة.",
    descEn: "Projects 4H high/low range using htf() with live session HUD readout.",
    code: `indicator "4H HTF Range" overlay
let hi4 = htf("high", 240, 0)
let lo4 = htf("low", 240, 0)
draw hi4 name "4H High" as steps color gold width 1
draw lo4 name "4H Low" as steps color mint width 1`,
  },
];

export default function LibraryPage() {
  const router = useRouter();
  const { tx } = useLocale();
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [filterCat, setFilterCat] = React.useState("all");

  const categories = ["all", ...Array.from(new Set(LIBRARY_STUDIES.map((s) => s.category)))];
  const visible = LIBRARY_STUDIES.filter((s) => filterCat === "all" || s.category === filterCat);

  const copyCode = (id: string, code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleTryOnChart = (study: (typeof LIBRARY_STUDIES)[number]) => {
    try {
      localStorage.setItem(
        "mersadx:pendingLibraryScript",
        JSON.stringify({
          id: study.id,
          title: tx(study.titleAr, study.titleEn),
          overlay: !study.code.includes(" pane"),
          source: study.code,
          language: "mersadscript",
        })
      );
    } catch {
      // ignore storage errors
    }
    router.push(`/chart?addLibrary=${encodeURIComponent(study.id)}`);
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath="/library" />
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8 flex-1 w-full">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight mb-2">
              {tx("مكتبة المؤشرات المفتوحة (MersadScript)", "Open Indicator & Strategy Library")}
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "مجموعة مؤشرات واستراتيجيات مفتوحة المصدر بلغة MersadScript جاهزة للنسخ والتشغيل.",
                "Community-contributed open-source indicators and strategies ready to copy and run."
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setFilterCat(c)}
                className={`px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                  filterCat === c ? "border-accent bg-accent text-white" : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {c === "all" ? tx("الكل", "All") : c}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {visible.map((study) => (
            <div key={study.id} className="rounded-xl border border-border bg-surface-2/60 p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-accent/15 text-accent">
                    {study.category}
                  </span>
                  <h2 className="text-lg font-bold text-text mt-1.5">{tx(study.titleAr, study.titleEn)}</h2>
                  <p className="text-xs text-muted mt-1">{tx(study.descAr, study.descEn)}</p>
                  {(() => {
                    const attr = extractScriptCredit(study.code);
                    if (!attr.credit && !attr.sourceUrl) return null;
                    return (
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] text-muted">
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
                </div>
              </div>
              <pre
                dir="ltr"
                className="rounded-lg border border-border bg-surface p-3 text-xs font-mono text-text/90 overflow-x-auto leading-relaxed"
              >
                {study.code}
              </pre>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-muted">
                  <Code2 className="w-3.5 h-3.5 inline me-1" />
                  {study.author}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyCode(study.id, study.code)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
                  >
                    {copiedId === study.id ? <Check className="w-3.5 h-3.5 text-up" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === study.id ? tx("تم النسخ", "Copied") : tx("نسخ الكود", "Copy Code")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTryOnChart(study)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-accent text-white text-xs hover:bg-accent-hover"
                  >
                    <span>{tx("جربه على الشارت", "Try on Chart")}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>
      <MobileNav />
    </div>
  );
}
