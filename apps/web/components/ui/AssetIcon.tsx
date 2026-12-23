"use client";
/* eslint-disable @next/next/no-img-element -- Dynamic external CDN fallback cascade on img error across unenumerable crypto/favicon domains */

import * as React from "react";
import { getAssetIconSpec } from "@mersadx/shared";
import {
  ensureLogoManifestLoaded,
  getLogoManifestVersion,
  getManifestLogoUrl,
  getRuntimeLogoUrl,
  getServerLogoManifestVersion,
  subscribeLogoManifest,
} from "@/lib/logo-manifest";

const FAILED_LOGO_URLS = new Set<string>();

export function __resetFailedLogoUrlsForTests(): void {
  FAILED_LOGO_URLS.clear();
}

interface AssetIconProps {
  symbol: string;
  logoUrl?: string | null;
  size?: number;
  className?: string;
}

function findFirstValidAttempt(urls: string[]): number {
  let idx = 0;
  while (idx < urls.length && FAILED_LOGO_URLS.has(urls[idx])) {
    idx++;
  }
  return idx;
}

function CommodityVector({ base, size }: { base: string; size: number }) {
  if (base === "CL=F" || base === "BZ=F") {
    return (
      <span
        style={{ width: size, height: size }}
        className="rounded-full bg-slate-800 border border-slate-600/60 flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%] fill-amber-400">
          <path d="M12 2.5C12 2.5 5.5 10.2 5.5 14.8C5.5 18.5 8.4 21.5 12 21.5C15.6 21.5 18.5 18.5 18.5 14.8C18.5 10.2 12 2.5 12 2.5Z" />
        </svg>
      </span>
    );
  }
  if (base === "NG=F") {
    return (
      <span
        style={{ width: size, height: size }}
        className="rounded-full bg-sky-950 border border-sky-500/40 flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%] fill-sky-400">
          <path d="M13 2C13 6 18 8.5 18 14C18 18.2 15.3 21.5 12 21.5C8.7 21.5 6 18.5 6 14.5C6 11.2 8 8.5 9.5 6.8C9.8 9.2 11.2 10 11.2 10C10.5 7 12 3.8 13 2Z" />
        </svg>
      </span>
    );
  }
  const barColors: Record<string, { bg: string; fill: string }> = {
    "GC=F": { bg: "bg-amber-500/20 border-amber-400/50", fill: "#fbbf24" },
    "SI=F": { bg: "bg-slate-400/20 border-slate-300/50", fill: "#cbd5e1" },
    "HG=F": { bg: "bg-orange-500/20 border-orange-400/50", fill: "#fb923c" },
    "PL=F": { bg: "bg-indigo-400/20 border-indigo-300/50", fill: "#cbd5e1" },
    "PA=F": { bg: "bg-zinc-400/20 border-zinc-300/50", fill: "#d4d4d8" },
  };
  const palette = barColors[base] ?? barColors["GC=F"];
  return (
    <span
      style={{ width: size, height: size }}
      className={`rounded-full border ${palette.bg} flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="w-[65%] h-[65%]">
        <polygon points="5,16 8,9 16,9 19,16" fill={palette.fill} />
        <polygon points="8,9 10,7 14,7 16,9" fill="#ffffff" fillOpacity="0.45" />
      </svg>
    </span>
  );
}

export const AssetIcon: React.FC<AssetIconProps> = ({
  symbol,
  logoUrl,
  size = 22,
  className = "",
}) => {
  const manifestVersion = React.useSyncExternalStore(
    subscribeLogoManifest,
    getLogoManifestVersion,
    getServerLogoManifestVersion
  );

  React.useEffect(() => {
    void ensureLogoManifestLoaded();
  }, []);

  const spec = React.useMemo(() => {
    const runtimeUrl = getRuntimeLogoUrl(symbol);
    const manifestUrl = getManifestLogoUrl(symbol);
    return getAssetIconSpec(symbol, logoUrl || runtimeUrl, manifestUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- manifestVersion triggers re-lookup after manifest/runtime update
  }, [symbol, logoUrl, manifestVersion]);

  const specKey = React.useMemo(
    () => `${spec.kind}|${spec.base}|${spec.urls.join("\n")}`,
    [spec.kind, spec.base, spec.urls]
  );

  const [attemptIdx, setAttemptIdx] = React.useState<number>(() =>
    findFirstValidAttempt(spec.urls)
  );
  const [forexFailed, setForexFailed] = React.useState<{ base: boolean; quote: boolean }>(() => ({
    base: spec.kind === "forex" && spec.urls.length === 2 ? FAILED_LOGO_URLS.has(spec.urls[0]) : false,
    quote: spec.kind === "forex" && spec.urls.length === 2 ? FAILED_LOGO_URLS.has(spec.urls[1]) : false,
  }));

  const prevSpecKeyRef = React.useRef(specKey);
  if (prevSpecKeyRef.current !== specKey) {
    prevSpecKeyRef.current = specKey;
    const nextIdx = findFirstValidAttempt(spec.urls);
    if (nextIdx !== attemptIdx) {
      setAttemptIdx(nextIdx);
    }
    const nextBaseFailed =
      spec.kind === "forex" && spec.urls.length === 2 ? FAILED_LOGO_URLS.has(spec.urls[0]) : false;
    const nextQuoteFailed =
      spec.kind === "forex" && spec.urls.length === 2 ? FAILED_LOGO_URLS.has(spec.urls[1]) : false;
    if (nextBaseFailed !== forexFailed.base || nextQuoteFailed !== forexFailed.quote) {
      setForexFailed({ base: nextBaseFailed, quote: nextQuoteFailed });
    }
  }

  if (spec.kind === "forex" && spec.urls.length === 2) {
    const showBase = !forexFailed.base;
    const showQuote = !forexFailed.quote;
    if (!showBase && !showQuote) {
      const fontSize = Math.max(8, Math.round(size * 0.36));
      return (
        <span
          style={{ width: size, height: size, backgroundColor: spec.badge.bg, fontSize }}
          className={`rounded-full text-white font-bold inline-flex items-center justify-center shrink-0 tracking-tight ${className}`}
          aria-hidden="true"
        >
          {spec.badge.label}
        </span>
      );
    }
    const bothVisible = showBase && showQuote;
    const flagSz = bothVisible ? Math.max(12, Math.round(size * 0.66)) : Math.max(14, size);
    return (
      <span
        style={{ width: size, height: size }}
        className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
        aria-hidden="true"
      >
        {showBase && (
          <img
            src={spec.urls[0]}
            alt=""
            width={flagSz}
            height={flagSz}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              FAILED_LOGO_URLS.add(spec.urls[0]);
              setForexFailed((prev) => ({ ...prev, base: true }));
            }}
            style={{ width: flagSz, height: flagSz }}
            className={`rounded-full object-cover ring-1 ring-bg ${
              bothVisible ? "absolute top-0 start-0" : ""
            }`}
          />
        )}
        {showQuote && (
          <img
            src={spec.urls[1]}
            alt=""
            width={flagSz}
            height={flagSz}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              FAILED_LOGO_URLS.add(spec.urls[1]);
              setForexFailed((prev) => ({ ...prev, quote: true }));
            }}
            style={{ width: flagSz, height: flagSz }}
            className={`rounded-full object-cover ring-1 ring-bg ${
              bothVisible ? "absolute bottom-0 end-0 shadow" : ""
            }`}
          />
        )}
      </span>
    );
  }

  if (spec.kind === "commodity") {
    return <CommodityVector base={spec.base} size={size} />;
  }

  if (spec.kind === "crypto-index" && spec.urls.length === 0) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`rounded-full glass-badge-accent flex items-center justify-center shrink-0 ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%] stroke-violet-300 fill-none" strokeWidth="2">
          <circle cx="12" cy="12" r="8" />
          <path d="M4.5 12h15M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16" />
        </svg>
      </span>
    );
  }

  const activeUrl = attemptIdx < spec.urls.length ? spec.urls[attemptIdx] : null;
  if (activeUrl) {
    const advanceFallback = () => {
      FAILED_LOGO_URLS.add(activeUrl);
      let next = attemptIdx + 1;
      while (next < spec.urls.length && FAILED_LOGO_URLS.has(spec.urls[next])) {
        next++;
      }
      setAttemptIdx(next);
    };

    const isDominance = spec.kind === "crypto-index";
    return (
      <span
        style={{ width: size, height: size }}
        className={`relative inline-flex items-center justify-center rounded-full shrink-0 overflow-hidden ${
          spec.kind === "stock" ? "bg-white/95 ring-1 ring-border/70 p-[1px]" : "bg-surface-2/80"
        } ${className}`}
        aria-hidden="true"
      >
        <img
          src={activeUrl}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={advanceFallback}
          className="w-full h-full object-cover rounded-full"
        />
        {isDominance && (
          <span className="absolute -bottom-0.5 -end-0.5 px-0.5 rounded bg-accent text-[7px] font-bold text-white leading-tight">
            %
          </span>
        )}
      </span>
    );
  }

  const fontSize = Math.max(8, Math.round(size * 0.36));
  return (
    <span
      style={{ width: size, height: size, backgroundColor: spec.badge.bg, fontSize }}
      className={`rounded-full text-white font-bold inline-flex items-center justify-center shrink-0 tracking-tight ${className}`}
      aria-hidden="true"
    >
      {spec.badge.label}
    </span>
  );
};
