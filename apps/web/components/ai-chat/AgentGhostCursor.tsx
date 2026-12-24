"use client";

import * as React from "react";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";

/**
 * Lightweight GPU-composited ghost cursor that glides to UI anchors
 * in "guided" execution mode. Strictly zero backdrop-filter and zero canvas blur.
 */
export const AgentGhostCursor: React.FC = () => {
  const ghostCursor = useAIChatStore((s) => s.ghostCursor);
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handler);
      return () => mq.removeEventListener("change", handler);
    }
    return undefined;
  }, []);

  if (!ghostCursor.visible) return null;

  const noTransition = ghostCursor.instant || reducedMotion;

  return (
    <div
      data-testid="agent-ghost-cursor-layer"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[160] overflow-hidden"
    >
      <div
        data-testid="agent-ghost-cursor"
        style={{
          transform: `translate3d(${ghostCursor.x}px, ${ghostCursor.y}px, 0)`,
          opacity: ghostCursor.visible ? 1 : 0,
          transition: noTransition
            ? "opacity 120ms ease"
            : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease",
          willChange: "transform, opacity",
        }}
        className="absolute top-0 left-0 -translate-x-1 -translate-y-1"
      >
        {/* Subtle click arrival ripple */}
        <span
          style={{
            transform: ghostCursor.clicking ? "scale(1.9)" : "scale(0.6)",
            opacity: ghostCursor.clicking ? 0.65 : 0,
            transition: reducedMotion
              ? "opacity 80ms ease"
              : "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease",
          }}
          className="absolute -left-3 -top-3 w-7 h-7 rounded-full border-2 border-accent pointer-events-none"
        />

        {/* Themed SVG pointer */}
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="block"
        >
          <path
            d="M4 3L19.5 11.2L12.6 13.4L10.4 20.3L4 3Z"
            fill="var(--accent)"
            stroke="var(--text)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>

        {/* Compact opaque step label pill (zero blur) */}
        {ghostCursor.label && (
          <div className="ms-4 -mt-1 inline-flex items-center whitespace-nowrap rounded-md bg-surface border border-accent px-2 py-0.5 text-[11px] font-medium text-text shadow-lg">
            {ghostCursor.label}
          </div>
        )}
      </div>
    </div>
  );
};
