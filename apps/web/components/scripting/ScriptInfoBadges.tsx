"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import { useLocale } from "@/lib/locale";
import type { ScriptPackageInfo } from "@/lib/scripting/inputs";

export const ScriptInfoBadges: React.FC<{ info: ScriptPackageInfo }> = ({ info }) => {
  const { tx } = useLocale();
  const hasAny =
    info.version ||
    info.license ||
    info.id ||
    info.homepage ||
    info.credit ||
    info.sourceUrl;
  if (!hasAny) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs text-muted">
      {info.version && (
        <span className="px-2 py-0.5 rounded-full border border-border bg-surface font-mono text-text/90">
          v{info.version.replace(/^v/i, "")}
        </span>
      )}
      {info.license && (
        <span className="px-2 py-0.5 rounded-full border border-border bg-surface text-text/80">
          {tx("الترخيص:", "License:")} {info.license}
        </span>
      )}
      {info.id && (
        <span className="px-2 py-0.5 rounded-full border border-border bg-surface font-mono text-[11px] text-muted">
          {info.id}
        </span>
      )}
      {info.credit && (
        <span className="px-2 py-0.5 rounded-full border border-border bg-surface text-text/90">
          {tx("فكرة / إسناد:", "Original Idea / Credit:")} {info.credit}
        </span>
      )}
      {info.homepage && (
        <a
          href={info.homepage}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 text-accent hover:underline"
        >
          <span>{tx("الموقع", "Homepage")}</span>
          <ArrowUpRight className="w-2.5 h-2.5" />
        </a>
      )}
      {info.sourceUrl && (
        <a
          href={info.sourceUrl}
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
};
