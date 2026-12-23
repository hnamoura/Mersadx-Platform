"use client";

import * as React from "react";
import { Calendar, ExternalLink, Newspaper } from "lucide-react";
import type { ChatCitation } from "@/lib/ai-chat/types";

export interface NewsCitationCardProps {
  citations: ChatCitation[];
  locale: "ar" | "en";
}

function isSafeHttpsUrl(raw?: string | null): raw is string {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function formatCitationDate(iso: string, locale: "ar" | "en"): string {
  const trimmed = (iso || "").trim();
  if (!trimmed) return "";
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return trimmed.slice(0, 19);
  try {
    const datePart = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      timeZone: "UTC",
    }).format(dt);
    const timePart = dt.toISOString().slice(11, 16);
    return `${datePart} · ${timePart} UTC`;
  } catch {
    return dt.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }
}

/**
 * Renders date-grounded MersadX news & macro citations inside AI Chat.
 * Strictly opaque (zero backdrop-filter), RTL/LTR logical spacing, HTTPS links only.
 */
export const NewsCitationCard: React.FC<NewsCitationCardProps> = ({
  citations,
  locale,
}) => {
  if (!citations || citations.length === 0) return null;
  const isAr = locale === "ar";

  return (
    <div
      data-testid="ai-news-citations"
      dir={isAr ? "rtl" : "ltr"}
      className="rounded-xl bg-surface-2 border border-border p-2 space-y-1.5 text-[11px]"
    >
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted px-0.5">
        <Newspaper className="w-3 h-3 text-accent shrink-0" />
        <span>{isAr ? "المصادر المؤرخة" : "Dated Sources"}</span>
      </div>

      <ul className="space-y-1">
        {citations.map((item, idx) => {
          const isMacro = item.kind === "macro";
          const safeUrl = isSafeHttpsUrl(item.url) ? item.url : null;
          const formattedDate = formatCitationDate(item.published_at, locale);

          return (
            <li
              key={`${item.kind}-${item.title}-${idx}`}
              data-testid="ai-news-citation-item"
              className="rounded-lg bg-surface border border-border px-2 py-1.5 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-surface-2 text-text border border-border">
                  {isMacro ? (
                    <Calendar className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                  ) : (
                    <Newspaper className="w-2.5 h-2.5 text-accent shrink-0" />
                  )}
                  <span className="truncate max-w-[140px]">{item.source}</span>
                </span>

                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-mono uppercase border ${
                    isMacro
                      ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                      : "bg-accent/10 text-accent border-accent/30"
                  }`}
                >
                  {isMacro
                    ? isAr
                      ? "اقتصادي"
                      : "macro"
                    : isAr
                      ? "أخبار"
                      : "news"}
                </span>
              </div>

              <div className="text-start leading-snug text-text">
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-start gap-1 hover:text-accent transition-colors break-words"
                  >
                    <span>{item.title}</span>
                    <ExternalLink className="w-3 h-3 mt-0.5 shrink-0 text-muted" />
                  </a>
                ) : (
                  <span className="break-words">{item.title}</span>
                )}
              </div>

              {formattedDate && (
                <div className="text-[10px] font-mono text-muted text-start">
                  {formattedDate}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
