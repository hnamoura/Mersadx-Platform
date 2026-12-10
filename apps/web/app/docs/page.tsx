"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Download, Terminal } from "lucide-react";

const KEYWORDS_TABLE = [
  { en: 'indicator "Title" [overlay|pane]', ar: 'مؤشر "العنوان"', descAr: "تعريف مؤشر فني على السعر أو نافذة منفصلة", descEn: "Declares an overlay or sub-pane technical indicator" },
  { en: 'strategy "Title" overlay', ar: 'استراتيجية "العنوان"', descAr: "تعريف استراتيجية باختبار خلفي وإشارات شراء/بيع", descEn: "Declares an automated strategy with backtest report" },
  { en: 'input x = 14 "Label" (1..200)', ar: 'مدخل x = 14 "تسمية"', descAr: "متغير قابل للتعديل من واجهة الإعدادات", descEn: "Creates a configurable numeric/string/bool parameter" },
  { en: "fn myFn(a, b) ... return ... end", ar: "دالة ... ارجع ... نهاية", descAr: "دوال متعددة الأسطر مع قيمة إرجاع", descEn: "Multi-line user function with return statement" },
  { en: "while cond do ... break end", ar: "طالما ... نهاية", descAr: "حلقات تكرار شرطية مع break و continue", descEn: "Conditional loops supporting break and continue" },
  { en: 'other("BTCUSDT", "close")', ar: 'other("BTCUSDT", "close")', descAr: "قراءة بيانات عملة أخرى على نفس الإطار", descEn: "Reads another asset series aligned bar-by-bar" },
  { en: 'symbol() / symbol_has("BTC")', ar: 'symbol()', descAr: "التعرف على اسم الزوج المفتوح حالياً", descEn: "Detects current active ticker symbol" },
  { en: "moon_phase()", ar: "moon_phase()", descAr: "حساب الطور الفلكي للقمر لكل شمعة", descEn: "Computes astronomical lunar phase [0..1] per bar" },
  { en: "buy / sell / close_pos", ar: "شراء / بيع / اغلاق", descAr: "أوامر فتح وإغلاق الصفقات في الاستراتيجيات", descEn: "Strategy entry & exit orders inside conditions" },
];

export default function DocsPage() {
  const { tx } = useLocale();

  const downloadAiSpec = () => {
    const spec = `# MersadScript (Via 0.5 Compatible) AI Prompt Spec

Generate valid MersadScript code using this exact syntax:
- Header: indicator "Name" [overlay|pane] OR strategy "Name" overlay
- Inputs: input period = 14 "Period" (2..200)
- Variables: let x = ema(close, period)
- Functions: fn weightedMid(a, b) ... return (a + b) / 2 end
- Cross-symbol: other("BTCUSDT", "close")
- Astronomy & Meta: moon_phase(), symbol(), symbol_has("BTC")
- Loops: while cond do ... break / continue ... end, for i = 1 to 10 do ... end
- Control flow & Logic: if ... elif ... else ... end, ternary cond ? a : b, and, or, not / !
- Builtins: open, high, low, close, volume, hl2, hlc3, ohlc4, sma, ema, wma, hma, rsi, atr, stdev, highest, lowest, change, roc, crossup, crossdown, abs, min, max, sqrt, round, nz, na
- Plot & Signals: draw x name "EMA" color blue width 2, mark below "▲" color green, alert "Crossed {close}"
- Strategy orders inside if blocks: buy, sell, close_pos
- Bilingual Arabic aliases supported: مؤشر، استراتيجية، مدخل، متغير، دالة، ارجع، ارسم، شراء، بيع، اذا، طالما، نهاية.`;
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
