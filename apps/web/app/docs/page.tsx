"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Download, Terminal } from "lucide-react";

const KEYWORDS_TABLE = [
  { en: 'indicator / expert / tool "Title" [overlay|pane]', ar: 'مؤشر / خبير / أداة "العنوان"', descAr: "تعريف مؤشر، خبير تداول بوقف/هدف، أو أداة رسم تفاعلية بنقاط الشارت", descEn: "Declares an indicator, backtested expert strategy, or interactive chart drawing tool" },
  { en: "option capital 10000 / fee 0.05 / size 50 / shorts false", ar: "خيار capital / fee / size", descAr: "تضبط رأس المال الافتراضي، العمولة، حجم الصفقة، والسماح بالبيع", descEn: "Configures backtester capital, fees, position sizing, and shorting" },
  { en: 'input a = point "Anchor" | color | options | time | symbol', ar: 'مدخل a = point "نقطة" | لون | خيارات', descAr: "مدخلات تفاعلية: نقاط الشارت، الألوان، القوائم، التواريخ والرموز", descEn: "Rich inputs: interactive chart points, color pickers, selects, UTC timestamps, symbols" },
  { en: "keep state = 0 / state := state + 1", ar: "احفظ state = 0 / :=", descAr: "متغيرات دائمة تحفظ قيمتها عبر الشموع المتعاقبة", descEn: "Persistent state variables carried forward bar-to-bar" },
  { en: "fn f(a, b) = (a + b) / 2 OR fn f(a, b) ... return ... end", ar: "دالة f(a, b) ... ارجع ... نهاية", descAr: "دوال من سطر واحد أو متعددة الأسطر مع إرجاع متعدد", descEn: "Single-line or multi-line user functions supporting tuple destructuring" },
  { en: "repeat N / while cond / for i = a to b step s ... end", ar: "كرر / طالما / لكل ... نهاية", descAr: "حلقات تكرار مرنة تدعم break و continue", descEn: "Loops with optional do keyword, repeat, step, break, and continue" },
  { en: 'draw expr as line|columns|dots|area|steps + level 50 dashed', ar: "ارسم ... كـ أعمدة/نقاط/مساحة + مستوى", descAr: "أنماط رسم متعددة مع مستويات أفقية وألوان ديناميكية لكل شمعة", descEn: "Line, columns, dots, area, steps styles plus horizontal reference levels" },
  { en: "new_line / new_box / new_label / vline / hline / new_circle", ar: "خط_جديد / صندوق_جديد / لافتة_جديدة / دائرة_جديدة", descAr: "كائنات رسم برمجية تدعم التمديد للمستقبل والتحديث والاختفاء", descEn: "Programmatic canvas drawings supporting future bars and live mutation" },
  { en: 'panel("top_right") / cell_in(p, 0, 0, "Text", mint)', ar: "لوحة / خلية_في", descAr: "لوحات HUD شبكية حتى 8 لوحات في 9 زوايا مع دمج الخلايا", descEn: "Up to 8 corner HUD grid panels across 9 anchors with frame & cell spans" },
  { en: 'htf("close", 240) / other("GOLD", "close")', ar: 'فريم_أعلى / رمز_آخر', descAr: "بيانات الإطارات الأعلى وتقارن الأصول المتقاطعة عبر كل المنصات", descEn: "Higher-timeframe resampling and multi-exchange cross-asset series" },
  { en: 'planet("mercury") / retrograde("venus") / moon_phase() / next_moon()', ar: "كوكب / تراجع / طور_القمر / القمر_التالي", descAr: "حسابات فلكية دقيقة لخطوط الطول وتراجع الكواكب وأطوار القمر", descEn: "Orbital ecliptic longitudes, retrograde windows, lunar phase, and next phase" },
  { en: "buy / sell / exit / stop px / target px", ar: "شراء / بيع / اخرج / وقف / هدف", descAr: "تنفيذ عند افتتاح الشمعة التالية مع التحقق اللحظي من الوقف والهدف", descEn: "Next-bar-open order fills with intrabar stop-wins-tie protection" },
];

export default function DocsPage() {
  const { tx } = useLocale();

  const downloadAiSpec = () => {
    const spec = `# MersadScript (Via 0.5 Compatible) AI Prompt Spec

Generate valid MersadScript / Via 0.5 code using this exact syntax:
- Comments: # Via comment (also supports // and /* ... */)
- Header: indicator "Name" [overlay|pane], expert "Name" overlay, strategy "Name" overlay, or tool "Name" overlay
- Metadata & Backtest Options: info credit "Author", option capital 10000, option fee 0.05, option size 50, option shorts true
- Inputs: input x = 14 "Label" (1..200), input a = point "Anchor", let c = input color "Color" = sky, let m = input ("EMA","SMA") = "EMA", input bool/symbol/time
- Persistent State & Destructuring: keep hits = 0; hits := hits + 1; let (macdLine, sig, hist) = macd(close, 12, 26, 9)
- Functions: fn weightedMid(a, b) = (a + b) / 2  OR  fn calc(x) ... return x end
- Cross-symbol & HTF: other("GOLD", "close"), htf("close", 240), bar_time(bar + 10), bar_date(bar), high_between(a_bar, b_bar), low_between(a_bar, b_bar)
- Astronomy: moon_phase(), next_moon(time, 0.5), planet("mercury"), retrograde("venus")
- Loops & Logic: repeat N ... end, while cond ... break / continue ... end, for i = 1 to 10 step 1 ... end, if ... elif ... else ... end, ternary cond ? a : b, and, or, not / !
- Builtins: open, high, low, close, volume, time, bar, last, hl2, hlc3, ohlc4, sma, avg, ema, smooth, wma, hma, rsi, atr, macd, bands, stoch, stdev, highest, lowest, sum, change, roc, crossup, crossdown, rising, falling, bars_since, abs, round, clamp, min, max, sqrt, nz, na, fade, to_text, list/push/pop/get/len
- Plots, Levels & Paint: draw x name "EMA" as line|columns|dots|area|steps color sky width 2, level 50 name "Mid" color gray dashed, paint rose, mark below "▲" color mint, alert "Crossed {close}"
- Drawings & Corner Panels: new_line, new_box, new_label, vline, hline, new_circle, panel("top_right"), cell_in(p, 0, 0, "Text", mint)
- Calm Palette: blue, white, ink, gray, sky, gold, sand, rose, mint, violet (or #rrggbb / #rrggbbaa / fade(col, 0.2))
- Orders: buy [size%], sell [size%], exit / close_pos, stop px, target px (filled at next bar open; stop wins if both hit)
- Bilingual Arabic aliases supported cleanly throughout.`;
    const blob = new Blob([spec], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mersadscript-ai-reference.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath="/docs" />
      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8 flex-1 w-full">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
              <Terminal className="w-7 h-7 text-accent" />
              <span>{tx("توثيق لغة MersadScript", "MersadScript Language Documentation")}</span>
            </h1>
            <p className="text-sm text-muted mt-1">
              {tx(
                "لغة ثنائية اللغة (العربية والإنجليزية) لبناء المؤشرات، الاستراتيجيات الآلية، وتحليلات الأصول المتقاطعة.",
                "Bilingual Arabic & English scripting DSL for indicators, automated backtested strategies, and cross-asset analytics."
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={downloadAiSpec}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{tx("تحميل ملف المواصفة للذكاء الاصطناعي", "Download AI Reference File")}</span>
          </button>
        </div>

        <div className="rounded-xl border border-border bg-surface-2/60 overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-surface-2 border-b border-border text-muted">
              <tr>
                <th className="p-3 text-start">{tx("الصياغة الإنجليزية", "English Syntax")}</th>
                <th className="p-3 text-start">{tx("المكافئ العربي", "Arabic Alias")}</th>
                <th className="p-3 text-start">{tx("الوظيفة", "Behavior")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {KEYWORDS_TABLE.map((row) => (
                <tr key={row.en} className="hover:bg-surface/40">
                  <td className="p-3 font-mono text-accent">{row.en}</td>
                  <td className="p-3 font-mono text-text">{row.ar}</td>
                  <td className="p-3 text-muted">{tx(row.descAr, row.descEn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-text">
            {tx("مقارنة بيئات التشغيل (MersadScript مقابل Pro JS)", "Runtime Compatibility Matrix (MersadScript vs. Pro JS)")}
          </h2>
          <div className="rounded-xl border border-border bg-surface-2/60 overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 border-b border-border text-muted">
                <tr>
                  <th className="p-3 text-start">{tx("الميزة", "Capability")}</th>
                  <th className="p-3 text-start">MersadScript DSL</th>
                  <th className="p-3 text-start">Pro JS (QuickJS WASM)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                <tr>
                  <td className="p-3 font-medium text-text">{tx("المساعدات الفنية (TA)", "Built-in TA Helpers")}</td>
                  <td className="p-3 font-mono text-muted">sma, ema, wma, hma, rsi, roc(9), crossup/down, min, max, round(x, nd), nz</td>
                  <td className="p-3 font-mono text-muted">ctx.ta.* (sma, ema, wma, hma, rsi, roc(9), crossup/down w/ scalars, min, max, round, nz)</td>
                </tr>
                <tr>
                  <td className="p-3 font-medium text-text">{tx("بيانات رمز آخر والفلك", "Cross-Symbol & Lunar")}</td>
                  <td className="p-3 font-mono text-muted">other(), symbol(), symbol_has(), moon_phase()</td>
                  <td className="p-3 font-mono text-muted">ctx.other(), ctx.symbol, ctx.symbolHas(), ctx.moonPhase()</td>
                </tr>
                <tr>
                  <td className="p-3 font-medium text-text">{tx("التشغيل الخاص على السيرفر", "Private Server Runtime")}</td>
                  <td className="p-3 text-up font-medium">{tx("مدعوم (execute-private)", "Supported (execute-private)")}</td>
                  <td className="p-3 text-muted">{tx("تشغيل محلي في WASM المعزول", "Client WASM Sandbox (16MB / 1.5s)")}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>
      <MobileNav />
    </div>
  );
}
