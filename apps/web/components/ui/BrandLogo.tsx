"use client";

import * as React from "react";

interface BrandLogoProps {
  compact?: boolean;
  className?: string;
}

export function BrandLogo({ compact = false, className = "" }: BrandLogoProps) {
  return (
    <span dir="ltr" className={`inline-flex items-center gap-2 select-none ${className}`}>
      <svg
        width="26"
        height="26"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="mxLogoGrad" x1="2" y1="2" x2="26" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8b5cf6" />
            <stop offset="100%" stopColor="#06b6d4" />
          </linearGradient>
        </defs>
        <rect
          x="1"
          y="1"
          width="26"
          height="26"
          rx="7"
          fill="url(#mxLogoGrad)"
          fillOpacity="0.16"
          stroke="url(#mxLogoGrad)"
          strokeWidth="1.4"
        />
        <path
          d="M6.5 19V11.2L11.2 16.3L14 12.6L16.9 16.3L21.5 9.2"
          stroke="url(#mxLogoGrad)"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="21.5" cy="9.2" r="1.9" fill="#22d3ee" />
      </svg>
      {!compact && (
        <span className="font-bold tracking-tight text-text text-sm sm:text-base">
          Mersad<span className="text-accent">X</span>
        </span>
      )}
    </span>
  );
}
