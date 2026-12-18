"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  fullHeight?: boolean;
  testId?: string;
  ariaLabel?: string;
  dir?: "rtl" | "ltr";
  zIndexClass?: string;
}

const SWIPE_CLOSE_THRESHOLD_PX = 72;

export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  open,
  onClose,
  title,
  headerRight,
  children,
  fullHeight = false,
  testId,
  ariaLabel,
  dir,
  zIndexClass = "z-[105]",
}) => {
  const [dragY, setDragY] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const touchStartYRef = React.useRef<number | null>(null);
  const touchStartTimeRef = React.useRef<number>(0);

  React.useEffect(() => {
    if (!open) {
      setDragY(0);
      setDragging(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartTimeRef.current = Date.now();
    setDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    if (dy > 0) {
      setDragY(dy);
    } else {
      setDragY(0);
    }
  };

  const handleTouchEnd = () => {
    const startY = touchStartYRef.current;
    touchStartYRef.current = null;
    setDragging(false);
    if (startY === null) return;
    const elapsed = Math.max(1, Date.now() - touchStartTimeRef.current);
    const velocity = dragY / elapsed;
    if (dragY >= SWIPE_CLOSE_THRESHOLD_PX || (dragY > 28 && velocity > 0.45)) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel || (typeof title === "string" ? title : "Bottom sheet")}
      data-testid={testId}
      dir={dir}
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] transition-opacity" />
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragging ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`relative z-10 w-full max-w-2xl rounded-t-2xl border-t border-x border-border liquid-panel text-text shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] ${
          fullHeight ? "h-[92dvh]" : "max-h-[86dvh]"
        }`}
      >
        <div
          data-testid={testId ? `${testId}-handle` : "bottom-sheet-handle"}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="shrink-0 select-none touch-none cursor-grab active:cursor-grabbing"
        >
          <div className="flex justify-center pt-2.5 pb-1">
            <span className="w-10 h-1.5 rounded-full bg-border" />
          </div>
          {(title || headerRight) && (
            <div className="flex items-center justify-between gap-2 px-4 pb-2.5 border-b border-border/80">
              <div className="font-semibold text-sm text-text truncate">{title}</div>
              <div className="flex items-center gap-1.5 shrink-0">
                {headerRight}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-w-11 min-h-11 -me-2 flex items-center justify-center rounded-lg text-muted hover:text-text"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>,
    document.body
  );
};
