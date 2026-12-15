"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Copy, Check, Code2, ArrowUpRight, Search, Terminal, Sparkles } from "lucide-react";
import { extractScriptCredit } from "@/lib/scripting/inputs";

const CATEGORY_LABELS: Record<string, { ar: string; en: string }> = {
  Averages: { ar: "المتوسطات", en: "Averages" },
  "Bands & Channels": { ar: "النطاقات والقنوات", en: "Bands & Channels" },
  "Classic Studies": { ar: "الدراسات الكلاسيكية", en: "Classic Studies" },
  "Trend & Structure": { ar: "الاتجاه والهيكل", en: "Trend & Structure" },
  Momentum: { ar: "الزخم", en: "Momentum" },
  Volatility: { ar: "التذبذب", en: "Volatility" },
  Volume: { ar: "أحجام التداول", en: "Volume" },
  Trend: { ar: "الاتجاه", en: "Trend" },
  "Multi-Asset": { ar: "متعدد الأصول", en: "Multi-Asset" },
  Astronomy: { ar: "الفلك الزمني", en: "Astronomy" },
  Strategy: { ar: "استراتيجيات", en: "Strategy" },
};

type CatalogStudy = {
  id: string;
  titleAr: string;
  titleEn: string;
  category: string;
  kind?: "indicator" | "strategy" | "tool";
  isOverlay?: boolean;
  author: string;
  credit?: string;
  sourceUrl?: string;
  descAr: string;
  descEn: string;
  code: string;
};

const FALLBACK_STUDIES: CatalogStudy[] = [
  {
    id: "ema-ribbon",
    titleAr: "شريط المتوسطات الأسي (EMA Ribbon)",
    titleEn: "Multi-EMA Trend Ribbon",
    category: "Trend",
    kind: "indicator",
    isOverlay: true,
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
    kind: "indicator",
    isOverlay: false,
    author: "MersadX Lab",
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
    kind: "indicator",
    isOverlay: false,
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
    kind: "indicator",
    isOverlay: false,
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
    category: "Strategy",
    kind: "strategy",
    isOverlay: true,
    author: "MersadX Strategy",
    descAr: "استراتيجية تداول متكاملة مع تقارير الأرباح ومنحنى حقوق الملكية.",
    descEn: "Automated long/short crossover strategy producing full trade & equity report.",
    code: `expert "EMA Dual Crossover" overlay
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
    id: "htf-range-box",
    titleAr: "نطاق الإطار الأعلى (4H HTF Range)",
    titleEn: "4H Structure Band",
    category: "Multi-Asset",
    kind: "indicator",
    isOverlay: true,
    author: "MersadX Core",
    descAr: "يرسم نطاق الإطار الأعلى 4 ساعات باستخدام htf() على الشموع الحالية.",
    descEn: "Projects 4H high/low range using htf() onto the active timeframe.",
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
  const [studies, setStudies] = React.useState<CatalogStudy[]>(FALLBACK_STUDIES);
  const [loadingCatalog, setLoadingCatalog] = React.useState(true);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [expandedCodeIds, setExpandedCodeIds] = React.useState<Record<string, boolean>>({});
  const [filterCat, setFilterCat] = React.useState("all");
  const [filterKind, setFilterKind] = React.useState<"all" | "indicator" | "strategy" | "tool">("all");
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    let active = true;
    fetch("/catalog/studies.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.studies) || data.studies.length === 0) return;
        setStudies(data.studies as CatalogStudy[]);
      })
      .catch(() => {
        // Fallback inline studies remain available offline
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = React.useMemo(() => {
    const uniq = Array.from(new Set(studies.map((s) => s.category).filter(Boolean)));
    return ["all", ...uniq];
  }, [studies]);

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return studies.filter((s) => {
      if (filterCat !== "all" && s.category !== filterCat) return false;
      const resolvedKind =
        s.kind ??
        (/^\s*(?:expert|خبير|strategy|استراتيجية)\b/i.test(s.code)
          ? "strategy"
          : /^\s*(?:tool|أداة|اداة)\b/i.test(s.code)
            ? "tool"
            : "indicator");
      if (filterKind !== "all" && resolvedKind !== filterKind) return false;
      if (!q) return true;
      return (
        s.titleEn.toLowerCase().includes(q) ||
        s.titleAr.toLowerCase().includes(q) ||
        s.descEn.toLowerCase().includes(q) ||
        s.descAr.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.author.toLowerCase().includes(q) ||
        (s.credit ?? "").toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q)
      );
    });
  }, [studies, filterCat, filterKind, search]);

  const copyCode = (id: string, code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const persistPendingStudy = (study: CatalogStudy) => {
    const isOverlay =
      typeof study.isOverlay === "boolean"
        ? study.isOverlay
        : !/^\s*(?:indicator|مؤشر|expert|خبير|strategy|استراتيجية|tool|أداة)\b[^\n]*\bpane\b/im.test(
            study.code
          );
    const kind =
      study.kind ??
      (/^\s*(?:expert|خبير|strategy|استراتيجية)\b/i.test(study.code)
        ? "strategy"
        : /^\s*(?:tool|أداة|اداة)\b/i.test(study.code)
          ? "tool"
          : "indicator");
    try {
      const payload = JSON.stringify({
        id: study.id,
        title: tx(study.titleAr, study.titleEn),
        overlay: isOverlay,
        kind,
        description: tx(study.descAr, study.descEn),
        source: study.code,
        language: "mersadscript",
      });
      localStorage.setItem("mersadx:pendingLibraryScript", payload);
      localStorage.setItem(
        "mersadx:script-draft",
        JSON.stringify({
          source: study.code,
          title: tx(study.titleAr, study.titleEn),
          language: "mersadscript",
          isOverlay,
          kind,
          description: tx(study.descAr, study.descEn),
        })
      );
    } catch {
      // ignore storage errors
    }
  };

  const handleTryOnChart = (study: CatalogStudy) => {
    persistPendingStudy(study);
    router.push(`/chart?addLibrary=${encodeURIComponent(study.id)}`);
  };

  const handleOpenInStudio = (study: CatalogStudy) => {
    persistPendingStudy(study);
    router.push(`/chart/script?addLibrary=${encodeURIComponent(study.id)}`);
  };

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/library" />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 flex-1 w-full">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent/15 text-accent text-xs font-semibold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {studies.length} {tx("دراسة جاهزة مفتوحة المصدر", "Open-Source Studies Ready")}
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight mb-2">
              {tx("مكتبة المؤشرات المفتوحة (MersadScript)", "Open Indicator & Strategy Library")}
            </h1>
            <p className="text-sm text-muted">
              {tx(
                "مجموعة مؤشرات واستراتيجيات وأدوات رسم مفتوحة المصدر بلغة MersadScript جاهزة للنسخ أو التعديل أو التشغيل الفوري.",
                "Curated open-source indicators, expert backtests, and interactive drawing tools ready to copy, edit in Studio, or run on chart."
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx("ابحث باسم المؤشر أو الدالة…", "Search study, author, function…")}
                className="w-full ps-9 pe-3 py-2 rounded-lg border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent"
              />
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-1 text-xs">
              {(["all", "indicator", "strategy", "tool"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    filterKind === k ? "bg-accent text-white font-semibold" : "text-muted hover:text-text"
                  }`}
                >
                  {k === "all"
                    ? tx("الكل", "All")
                    : k === "indicator"
                      ? tx("مؤشرات", "Indicators")
                      : k === "strategy"
                        ? tx("استراتيجيات", "Experts")
                        : tx("أدوات", "Tools")}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const count = c === "all" ? studies.length : studies.filter((s) => s.category === c).length;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFilterCat(c)}
                  className={`px-3 py-1.5 rounded-lg border text-xs transition-colors flex items-center gap-1.5 ${
                    filterCat === c
                      ? "border-accent bg-accent text-white"
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                >
                  <span>
                    {c === "all"
                      ? tx("الكل", "All")
                      : CATEGORY_LABELS[c]
                        ? tx(CATEGORY_LABELS[c].ar, CATEGORY_LABELS[c].en)
                        : c}
                  </span>
                  <span dir="ltr" className="opacity-75 text-xs">({count})</span>
                </button>
              );
            })}
          </div>
          <span className="text-xs text-muted">
            {loadingCatalog
              ? tx("جاري تحميل الكتالوج الكامل…", "Loading full catalog…")
              : <><span dir="ltr">{visible.length} / {studies.length}</span> {tx("نتيجة", "results")}</>}
          </span>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface-2/40 p-10 text-center space-y-2">
            <p className="text-sm font-medium text-text">
              {tx("لم يتم العثور على دراسات مطابقة للبحث", "No matching studies found")}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFilterCat("all");
                setFilterKind("all");
              }}
              className="text-xs text-accent hover:underline"
            >
              {tx("إعادة ضبط الفلاتر", "Reset filters")}
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            {visible.map((study) => {
              const attr = extractScriptCredit(study.code);
              const creditLabel = attr.credit || study.credit;
              const sourceLink = attr.sourceUrl || study.sourceUrl;
              const lines = study.code.split("\n");
              const isExpanded = Boolean(expandedCodeIds[study.id]);
              const previewCode =
                lines.length > 14 && !isExpanded
                  ? `${lines.slice(0, 14).join("\n")}\n// ... (${tx(`${lines.length - 14} أسطر إضافية`, `${lines.length - 14} more lines`)})`
                  : study.code;
              return (
                <div
                  key={study.id}
                  className="rounded-2xl liquid-card p-5 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-accent/15 text-accent">
                          {CATEGORY_LABELS[study.category]
                            ? tx(CATEGORY_LABELS[study.category].ar, CATEGORY_LABELS[study.category].en)
                            : study.category}
                        </span>
                        {study.kind && (
                          <span className="text-xs font-mono uppercase px-2 py-0.5 rounded border border-border bg-surface text-muted">
                            {study.kind === "strategy"
                              ? tx("استراتيجية", "Expert")
                              : study.kind === "tool"
                                ? tx("أداة", "Tool")
                                : tx("مؤشر", "Indicator")}
                          </span>
                        )}
                        <span className="text-xs px-1.5 py-0.5 rounded bg-surface border border-border/60 text-muted">
                          {study.isOverlay === false ? tx("لوحة منفصلة", "Pane") : tx("على الشارت", "Overlay")}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-text mt-2">{tx(study.titleAr, study.titleEn)}</h2>
                      <p className="text-xs text-muted mt-1">{tx(study.descAr, study.descEn)}</p>
                      {(creditLabel || sourceLink) && (
                        <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-muted">
                          {creditLabel && (
                            <span className="px-2 py-0.5 rounded-full border border-border bg-surface text-text/90">
                              {tx("فكرة / إسناد:", "Original Idea / Credit:")} {creditLabel}
                            </span>
                          )}
                          {sourceLink && (
                            <a
                              href={sourceLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-accent hover:underline"
                            >
                              <span>{tx("المصدر", "Source")}</span>
                              <ArrowUpRight className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="relative">
                    <pre
                      dir="ltr"
                      className="rounded-lg border border-border bg-surface p-3 text-xs font-mono text-text/90 overflow-x-auto leading-relaxed"
                    >
                      {previewCode}
                    </pre>
                    {lines.length > 14 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCodeIds((prev) => ({ ...prev, [study.id]: !prev[study.id] }))
                        }
                        className="mt-1.5 text-xs text-accent hover:underline"
                      >
                        {isExpanded
                          ? tx("إظهار أقل", "Collapse code")
                          : tx(`عرض كامل الكود (${lines.length} سطر)`, `Show full code (${lines.length} lines)`)}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 mt-auto">
                    <span className="text-xs text-muted">
                      <Code2 className="w-3.5 h-3.5 inline me-1" />
                      {study.author}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyCode(study.id, study.code)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
                      >
                        {copiedId === study.id ? <Check className="w-3.5 h-3.5 text-up" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === study.id ? tx("تم النسخ", "Copied") : tx("نسخ", "Copy")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenInStudio(study)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface hover:border-accent text-xs text-text"
                      >
                        <Terminal className="w-3.5 h-3.5 text-accent" />
                        <span>{tx("فتح بالمحرر", "Open in Studio")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTryOnChart(study)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded bg-accent text-white text-xs hover:bg-accent-hover"
                      >
                        <span>{tx("أضف للشارت", "Add to Chart")}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
