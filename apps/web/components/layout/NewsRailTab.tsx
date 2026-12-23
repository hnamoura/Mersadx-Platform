"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Newspaper, RefreshCw } from "lucide-react";
import { detectAssetClass, parseSymbolDescriptor } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import { fetchMarketNewsPayload, type MarketNewsPayload } from "@/lib/market-data";

export function formatNewsTimeAgo(
  raw: string | undefined,
  tx: (ar: string, en: string) => string
): string | null {
  if (!raw) return null;
  let ts = Date.parse(raw);
  if (!Number.isFinite(ts)) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw.trim());
    if (m) {
      ts = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6])
      );
    }
  }
  if (!Number.isFinite(ts)) return null;
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return tx("الآن", "just now");
  if (diffMin < 60) return tx(`منذ ${diffMin} د`, `${diffMin}m ago`);
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return tx(`منذ ${diffHr} س`, `${diffHr}h ago`);
  const diffDay = Math.floor(diffHr / 24);
  return tx(`منذ ${diffDay} ي`, `${diffDay}d ago`);
}

interface NewsRailTabProps {
  activeSymbol: string;
}

export const NewsRailTab: React.FC<NewsRailTabProps> = ({ activeSymbol }) => {
  const { locale, tx } = useLocale();
  const [newsLang, setNewsLang] = React.useState<"en" | "ar">(() => (locale === "ar" ? "ar" : "en"));
  const [newsLangTouched, setNewsLangTouched] = React.useState(false);

  React.useEffect(() => {
    if (!newsLangTouched) {
      setNewsLang(locale === "ar" ? "ar" : "en");
    }
  }, [locale, newsLangTouched]);

  const rawSymbol = activeSymbol || "BTCUSDT";
  const parsedSymbol = React.useMemo(() => parseSymbolDescriptor(rawSymbol), [rawSymbol]);
  const cleanTopic = parsedSymbol.symbolWithoutPrefix || "BTCUSDT";
  const assetClass = React.useMemo(() => detectAssetClass(rawSymbol), [rawSymbol]);

  const newsQuery = useQuery<MarketNewsPayload>({
    queryKey: ["market-news", cleanTopic, assetClass, newsLang],
    queryFn: () => fetchMarketNewsPayload(cleanTopic, newsLang, assetClass),
    staleTime: 60_000,
    retry: false,
  });

  const newsArticles = newsQuery.data?.articles ?? [];
  const newsLoading = newsQuery.isPending;
  const newsFetching = newsQuery.isFetching;

  const newsTransNote = React.useMemo(() => {
    if (newsLang !== "ar" || !newsQuery.data) return null;
    const res = newsQuery.data;
    const hasUntranslated = res.articles.some(
      (a) => !a.titleAr && !/[\u0600-\u06FF]/.test(a.title || "")
    );
    if (res.translationUnavailable) {
      return res.translationUnavailable;
    }
    if (res.articles.length > 0 && !res.translated && hasUntranslated) {
      return "unavailable";
    }
    return null;
  }, [newsLang, newsQuery.data]);

  return (
    <div className="flex-1 overflow-y-auto space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-1 px-1 pb-1">
        <span className="font-semibold text-muted flex items-center gap-1 min-w-0 truncate">
          <Newspaper className="w-3.5 h-3.5 text-accent shrink-0" />
          {tx("أخبار السوق", "Market News")}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="news-lang-toggle"
            aria-pressed={newsLang === "ar"}
            onClick={() => {
              setNewsLangTouched(true);
              setNewsLang((l) => (l === "ar" ? "en" : "ar"));
            }}
            disabled={newsFetching}
            className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors disabled:opacity-50 ${
              newsLang === "ar"
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("ترجمة عربية اختيارية للأخبار", "Toggle optional Arabic translation")}
          >
            {newsLang === "ar" ? tx("عربي", "AR") : "EN→ع"}
          </button>
          <button
            type="button"
            onClick={() => void newsQuery.refetch()}
            disabled={newsFetching}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text disabled:opacity-50"
            title={tx("تحديث الأخبار", "Refresh news")}
          >
            <RefreshCw className={`w-3 h-3 ${newsFetching ? "animate-spin" : ""}`} />
            <span>{tx("تحديث", "Refresh")}</span>
          </button>
        </div>
      </div>
      {newsLang === "ar" && newsTransNote && (
        <div
          data-testid="news-trans-note"
          className="mx-1 px-2 py-1 rounded border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-400"
        >
          {tx(
            "الترجمة الآلية غير متاحة حالياً — تم عرض العناوين الأصلية.",
            "Arabic translation currently unavailable — showing original headlines."
          )}
        </div>
      )}
      {newsLoading ? (
        <div className="py-8 text-center text-muted">{tx("جاري تحميل الأخبار…", "Loading news…")}</div>
      ) : newsArticles.length === 0 ? (
        <div className="py-8 text-center text-muted px-2">
          {tx("لا توجد أخبار حالياً لهذا الرمز.", "No headlines currently available.")}
        </div>
      ) : (
        newsArticles.map((art, idx) => {
          const relTime = formatNewsTimeAgo(art.seendate, tx);
          const displayTitle = newsLang === "ar" && art.titleAr ? art.titleAr : art.title;
          const isArTitle = /[\u0600-\u06FF]/.test(displayTitle || "");
          return (
            <a
              key={`${art.url}-${idx}`}
              href={art.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block p-2 rounded-lg glass-surface glass-surface-hover transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-muted font-mono min-w-0">
                <span className="inline-flex items-center gap-1 text-accent truncate min-w-0">
                  <Newspaper className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{art.source}</span>
                  {art.nativeAr && (
                    <span className="shrink-0 rounded px-1 py-0.5 bg-up/15 text-up text-[9px] font-sans font-semibold">
                      {tx("أصلي", "AR")}
                    </span>
                  )}
                </span>
                {relTime && <span className="shrink-0 text-muted">{relTime}</span>}
              </div>
              <p
                dir={isArTitle ? "rtl" : "ltr"}
                className="text-[13px] text-text line-clamp-3 leading-relaxed"
              >
                {displayTitle}
              </p>
            </a>
          );
        })
      )}
    </div>
  );
};
