"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Download, Terminal, Search, BookOpen, Languages, Cpu } from "lucide-react";

type DocFunction = {
  signature: string;
  name: string;
  category: string;
  meaning: string;
  example?: string;
};

type DocSeries = {
  name: string;
  arabic: string;
  meaning: string;
};

type DocAlias = {
  arabic: string;
  english: string;
  type: string;
};

type DocsCatalog = {
  series: DocSeries[];
  functions: DocFunction[];
  arabicAliases: DocAlias[];
  counts?: { series: number; functions: number; arabicAliases: number };
};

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
  const [catalog, setCatalog] = React.useState<DocsCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<"functions" | "series" | "aliases">("functions");
  const [fnCat, setFnCat] = React.useState("all");
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    let active = true;
    fetch("/catalog/docs.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setCatalog(data as DocsCatalog);
      })
      .catch(() => {
        // Ignore fetch failure; static overview remains interactive
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const fnCategories = React.useMemo(() => {
    if (!catalog?.functions) return ["all"];
    return ["all", ...Array.from(new Set(catalog.functions.map((f) => f.category)))];
  }, [catalog]);

  const qLower = query.trim().toLowerCase();
  const filteredFunctions = React.useMemo(() => {
    if (!catalog?.functions) return [];
    return catalog.functions.filter((f) => {
      if (fnCat !== "all" && f.category !== fnCat) return false;
      if (!qLower) return true;
      return (
        f.signature.toLowerCase().includes(qLower) ||
        f.name.toLowerCase().includes(qLower) ||
        f.category.toLowerCase().includes(qLower) ||
        f.meaning.toLowerCase().includes(qLower)
      );
    });
  }, [catalog, fnCat, qLower]);

  const filteredSeries = React.useMemo(() => {
    if (!catalog?.series) return [];
    if (!qLower) return catalog.series;
    return catalog.series.filter(
      (s) =>
        s.name.toLowerCase().includes(qLower) ||
        s.arabic.toLowerCase().includes(qLower) ||
        s.meaning.toLowerCase().includes(qLower)
    );
  }, [catalog, qLower]);

  const filteredAliases = React.useMemo(() => {
    if (!catalog?.arabicAliases) return [];
    if (!qLower) return catalog.arabicAliases;
    return catalog.arabicAliases.filter(
      (a) =>
        a.arabic.toLowerCase().includes(qLower) ||
        a.english.toLowerCase().includes(qLower) ||
        a.type.toLowerCase().includes(qLower)
    );
  }, [catalog, qLower]);

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/docs" />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8 flex-1 w-full">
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
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/mersadscript-ai-spec.md"
              download="mersadscript-ai-spec.md"
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>{tx("تحميل ملف المواصفة للذكاء الاصطناعي", "Download AI Reference File")}</span>
            </a>
            <a
              href="/Mersadx-mersad-skill.zip"
              download="Mersadx-mersad-skill.zip"
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface-2 text-text text-xs font-semibold hover:border-accent/60 hover:bg-surface shrink-0"
            >
              <Download className="w-4 h-4 text-accent" />
              <span>{tx("تحميل حزمة المهارة (ZIP)", "Download AI Skill (.zip)")}</span>
            </a>
          </div>
        </div>

        <div className="rounded-xl border border-border liquid-panel overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-2/95 border-b border-border text-muted">
              <tr>
                <th className="p-3 text-start">{tx("الصياغة الإنجليزية", "English Syntax")}</th>
                <th className="p-3 text-start">{tx("المكافئ العربي", "Arabic Alias")}</th>
                <th className="p-3 text-start">{tx("الوظيفة", "Behavior")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {KEYWORDS_TABLE.map((row) => (
                <tr key={row.en} className="hover:bg-surface/40">
                  <td dir="ltr" className="p-3 font-mono text-accent">{row.en}</td>
                  <td className="p-3 font-mono text-text">{row.ar}</td>
                  <td className="p-3 text-muted">{tx(row.descAr, row.descEn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {catalogLoading && !catalog && (
          <div className="space-y-3 rounded-xl border border-border liquid-panel p-4">
            <div className="h-5 w-56 rounded mx-skeleton" />
            <div className="grid gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-9 rounded mx-skeleton" />
              ))}
            </div>
          </div>
        )}

        {catalog && (
          <section className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-text flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-accent" />
                  <span>{tx("المرجع التفاعلي الشامل للغة", "Interactive Standard Library Reference")}</span>
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  {tx(
                    `${catalog.functions.length} دالة مدمجة · ${catalog.series.length} سلاسل سعرية وزمنية · ${catalog.arabicAliases.length} كلمة ومكافئ عربي`,
                    `${catalog.functions.length} Built-in Functions · ${catalog.series.length} Series Variables · ${catalog.arabicAliases.length} Arabic Aliases`
                  )}
                </p>
              </div>
              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tx("ابحث عن دالة أو سلسلة أو كلمة عربية…", "Search function, series, or Arabic keyword…")}
                  className="w-full ps-9 pe-3 py-2 rounded-lg border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("functions")}
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === "functions"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>
                  {tx("الدوال المدمجة", "Functions")} ({catalog.functions.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("series")}
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === "series"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>
                  {tx("السلاسل المدمجة", "Built-in Series")} ({catalog.series.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("aliases")}
                className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  activeTab === "aliases"
                    ? "bg-accent text-white border-accent"
                    : "bg-surface-2 text-muted border-border hover:text-text"
                }`}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>
                  {tx("القاموس العربي", "Arabic Aliases")} ({catalog.arabicAliases.length})
                </span>
              </button>
            </div>

            {activeTab === "functions" && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {fnCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFnCat(cat)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] transition-colors ${
                        fnCat === cat
                          ? "border-accent bg-accent/15 text-accent font-semibold"
                          : "border-border bg-surface-2 text-muted hover:text-text"
                      }`}
                    >
                      {cat === "all" ? tx("كل الفئات", "All Categories") : cat}
                    </button>
                  ))}
                </div>
                <div className="rounded-xl border border-border liquid-panel overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-surface-2/95 backdrop-blur border-b border-border text-muted sticky top-0 z-10">
                      <tr>
                        <th className="p-3 text-start">{tx("التوقيع", "Signature")}</th>
                        <th className="p-3 text-start">{tx("الفئة", "Category")}</th>
                        <th className="p-3 text-start">{tx("الشرح والمثال", "Description & Example")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {filteredFunctions.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="p-8 text-center text-muted space-y-2">
                            <div>{tx("لا توجد دوال مطابقة لبحثك.", "No functions match your filter.")}</div>
                            {(query || fnCat !== "all") && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuery("");
                                  setFnCat("all");
                                }}
                                className="px-3 py-1 rounded border border-border bg-surface text-xs text-accent hover:border-accent"
                              >
                                {tx("مسح البحث", "Clear Search")}
                              </button>
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredFunctions.map((fn, idx) => (
                          <tr key={`${fn.name}-${idx}`} className="hover:bg-surface/40 align-top">
                            <td className="p-3 font-mono text-accent whitespace-nowrap" dir="ltr">
                              {fn.signature}
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-muted">
                                {fn.category}
                              </span>
                            </td>
                            <td className="p-3 space-y-1">
                              <div className="text-text">{fn.meaning}</div>
                              {fn.example && (
                                <code className="block text-[11px] font-mono text-muted bg-surface px-2 py-1 rounded border border-border/60" dir="ltr">
                                  {fn.example}
                                </code>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === "series" && (
              <div className="rounded-xl border border-border liquid-panel overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2/95 backdrop-blur border-b border-border text-muted sticky top-0 z-10">
                    <tr>
                      <th className="p-3 text-start">{tx("السلسلة", "Series")}</th>
                      <th className="p-3 text-start">{tx("الاسم العربي", "Arabic")}</th>
                      <th className="p-3 text-start">{tx("الوصف", "Description")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredSeries.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="p-8 text-center text-muted">
                          {tx("لا توجد سلاسل مطابقة.", "No matching series.")}
                        </td>
                      </tr>
                    ) : (
                      filteredSeries.map((s) => (
                        <tr key={s.name} className="hover:bg-surface/40">
                          <td dir="ltr" className="p-3 font-mono text-accent font-semibold">{s.name}</td>
                          <td className="p-3 font-mono text-text">{s.arabic}</td>
                          <td className="p-3 text-muted">{s.meaning}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === "aliases" && (
              <div className="rounded-xl border border-border liquid-panel overflow-x-auto max-h-[500px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2/95 backdrop-blur border-b border-border text-muted sticky top-0 z-10">
                    <tr>
                      <th className="p-3 text-start">{tx("الكلمة العربية", "Arabic Token")}</th>
                      <th className="p-3 text-start">{tx("المكافئ الإنجليزي", "English Token")}</th>
                      <th className="p-3 text-start">{tx("النوع", "Kind")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredAliases.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="p-8 text-center text-muted">
                          {tx("لا توجد كلمات عربية مطابقة.", "No matching Arabic aliases.")}
                        </td>
                      </tr>
                    ) : (
                      filteredAliases.map((a, i) => (
                        <tr key={`${a.arabic}-${i}`} className="hover:bg-surface/40">
                          <td className="p-3 font-mono text-text font-semibold">{a.arabic}</td>
                          <td dir="ltr" className="p-3 font-mono text-accent">{a.english}</td>
                          <td className="p-3 text-muted font-mono text-[11px]">{a.type}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-text">
            {tx("مقارنة بيئات التشغيل (MersadScript مقابل Pro JS)", "Runtime Compatibility Matrix (MersadScript vs. Pro JS)")}
          </h2>
          <div className="rounded-xl border border-border liquid-panel overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-2/95 border-b border-border text-muted">
                <tr>
                  <th className="p-3 text-start">{tx("الميزة", "Capability")}</th>
                  <th className="p-3 text-start">MersadScript DSL</th>
                  <th className="p-3 text-start">Pro JS (QuickJS WASM)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                <tr>
                  <td className="p-3 font-medium text-text">{tx("المساعدات الفنية (TA)", "Built-in TA Helpers")}</td>
                  <td dir="ltr" className="p-3 font-mono text-muted">sma, ema, wma, hma, rsi, roc(9), crossup/down, min, max, round(x, nd), nz</td>
                  <td dir="ltr" className="p-3 font-mono text-muted">ctx.ta.* (sma, ema, wma, hma, rsi, roc(9), crossup/down w/ scalars, min, max, round, nz)</td>
                </tr>
                <tr>
                  <td className="p-3 font-medium text-text">{tx("بيانات رمز آخر والفلك", "Cross-Symbol & Lunar")}</td>
                  <td dir="ltr" className="p-3 font-mono text-muted">other(), symbol(), symbol_has(), moon_phase()</td>
                  <td dir="ltr" className="p-3 font-mono text-muted">ctx.other(), ctx.symbol, ctx.symbolHas(), ctx.moonPhase()</td>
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
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
