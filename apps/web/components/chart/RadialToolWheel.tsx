"use client";

import * as React from "react";
import { useDrawingStore, type DrawingTool } from "@/lib/stores/drawing-store";
import { getDrawingToolMeta } from "@/lib/drawing-catalog";
import { useLocale } from "@/lib/locale";
import {
  RADIAL_DEADZONE_PX,
  RADIAL_HOLD_DELAY_MS,
  RADIAL_OUTER_RADIUS_PX,
  RADIAL_RING_RADIUS_PX,
  clampWheelAnchor,
  computeRadialSlotCoords,
  pickRadialSliceIndex,
  resolveRadialTools,
  type RadialWheelAnchor,
} from "@/lib/radial-wheel";
import {
  TrendingUp,
  Minus,
  GitBranch,
  AlignJustify,
  Square,
  ArrowUpDown,
  Circle,
  Triangle,
  Type,
  Brush,
  Ruler,
  Crosshair,
  Eraser,
  Sparkles,
} from "lucide-react";

interface RadialToolWheelProps {
  containerRef: React.RefObject<HTMLElement | null>;
}

interface WheelOpenState {
  anchor: RadialWheelAnchor;
  tools: DrawingTool[];
  activeIndex: number | null;
}

function getToolIcon(tool: DrawingTool) {
  switch (tool) {
    case "trendline":
    case "extended-line":
    case "info-line":
      return TrendingUp;
    case "horizontal-line":
    case "horizontal-ray":
    case "vertical-line":
    case "vertical-ray":
      return Minus;
    case "parallel-channel":
    case "price-channel":
    case "regression-channel":
    case "flat-channel":
    case "disjoint-channel":
      return AlignJustify;
    case "fib-retracement":
    case "fib-extension":
    case "fib-time":
    case "pitchfork":
      return GitBranch;
    case "rectangle":
    case "rotated-rect":
    case "gann-box":
      return Square;
    case "circle":
    case "ellipse":
    case "arc":
      return Circle;
    case "triangle":
      return Triangle;
    case "long-short":
      return ArrowUpDown;
    case "text":
    case "callout":
    case "table-note":
      return Type;
    case "brush":
    case "highlighter":
    case "polyline":
      return Brush;
    case "price-range":
    case "date-range":
    case "date-price-range":
      return Ruler;
    case "eraser":
      return Eraser;
    case "crosshair":
    case "cross-line":
      return Crosshair;
    default:
      return Sparkles;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

function isDialogOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"]'));
}

export const RadialToolWheel: React.FC<RadialToolWheelProps> = ({ containerRef }) => {
  const favoriteDrawingTools = useDrawingStore((s) => s.favoriteDrawingTools);
  const { locale, dir, tx } = useLocale();

  const [wheelState, setWheelState] = React.useState<WheelOpenState | null>(null);
  const wheelStateRef = React.useRef<WheelOpenState | null>(null);
  wheelStateRef.current = wheelState;

  const favoritesRef = React.useRef(favoriteDrawingTools);
  favoritesRef.current = favoriteDrawingTools;

  const pointerRef = React.useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false,
  });
  const holdTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const altActiveRef = React.useRef(false);

  const clearHoldTimer = React.useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const cancelWheel = React.useCallback(() => {
    clearHoldTimer();
    altActiveRef.current = false;
    if (wheelStateRef.current !== null) {
      setWheelState(null);
    }
  }, [clearHoldTimer]);

  React.useEffect(() => {
    const checkInsideContainer = (clientX: number, clientY: number, target: EventTarget | null) => {
      const container = containerRef.current;
      if (!container) return false;
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        );
      }
      return target instanceof Node ? container.contains(target) : false;
    };

    const onPointerMove = (e: PointerEvent) => {
      const inside = checkInsideContainer(e.clientX, e.clientY, e.target);
      pointerRef.current = { x: e.clientX, y: e.clientY, inside };
      const current = wheelStateRef.current;
      if (!current) return;
      const nextIdx = pickRadialSliceIndex(
        e.clientX - current.anchor.x,
        e.clientY - current.anchor.y,
        current.tools.length,
        RADIAL_DEADZONE_PX
      );
      if (nextIdx !== current.activeIndex) {
        setWheelState((prev) => (prev ? { ...prev, activeIndex: nextIdx } : null));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        if (e.repeat) {
          // Prevent Windows browser toolbar focus steal while wheel is open
          if (wheelStateRef.current !== null) {
            e.preventDefault();
          }
          return;
        }
        if (e.ctrlKey || e.metaKey) return;
        if (isEditableTarget(e.target) || isDialogOpen()) return;
        if (!pointerRef.current.inside) return;

        altActiveRef.current = true;
        clearHoldTimer();
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          if (!altActiveRef.current || !pointerRef.current.inside || isDialogOpen()) return;
          const tools = resolveRadialTools(favoritesRef.current);
          const anchor = clampWheelAnchor(
            { x: pointerRef.current.x, y: pointerRef.current.y },
            { width: window.innerWidth || 1280, height: window.innerHeight || 720 },
            RADIAL_OUTER_RADIUS_PX,
            16
          );
          setWheelState({ anchor, tools, activeIndex: null });
        }, RADIAL_HOLD_DELAY_MS);
        return;
      }

      // Any second key (Alt+F, Alt+T, Shift, Escape, Control, etc.) cancels immediately
      if (holdTimerRef.current !== null || wheelStateRef.current !== null || altActiveRef.current) {
        cancelWheel();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Alt") return;
      const current = wheelStateRef.current;
      clearHoldTimer();
      altActiveRef.current = false;

      if (!current) return;
      // Prevent Windows Chrome/Edge from shifting focus to the browser menu bar on Alt release
      e.preventDefault();

      if (current.activeIndex !== null && current.tools[current.activeIndex]) {
        const chosen = current.tools[current.activeIndex];
        useDrawingStore.getState().setSelectedTool(chosen);
      }
      setWheelState(null);
    };

    const onVisibilityChange = () => {
      if (document.hidden) cancelWheel();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", cancelWheel);
    window.addEventListener("contextmenu", cancelWheel);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearHoldTimer();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", cancelWheel);
      window.removeEventListener("contextmenu", cancelWheel);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [containerRef, clearHoldTimer, cancelWheel]);

  const slots = React.useMemo(
    () => (wheelState ? computeRadialSlotCoords(wheelState.tools, RADIAL_RING_RADIUS_PX) : []),
    [wheelState]
  );

  if (!wheelState) return null;

  const activeTool =
    wheelState.activeIndex !== null ? wheelState.tools[wheelState.activeIndex] ?? null : null;
  const activeMeta = activeTool ? getDrawingToolMeta(activeTool) : null;
  const outerSize = RADIAL_OUTER_RADIUS_PX * 2;
  const center = RADIAL_OUTER_RADIUS_PX;

  return (
    <div
      data-testid="radial-tool-wheel"
      role="menu"
      aria-label={tx("عجلة أدوات الرسم السريعة", "Quick Drawing Tool Wheel")}
      dir={dir}
      className="fixed left-0 top-0 pointer-events-none z-[95] select-none"
      style={{
        width: outerSize,
        height: outerSize,
        transform: `translate3d(${Math.round(wheelState.anchor.x - center)}px, ${Math.round(
          wheelState.anchor.y - center
        )}px, 0)`,
      }}
    >
      {/* Ring guide (zero backdrop-filter for 60fps live canvas compositing) */}
      <svg
        width={outerSize}
        height={outerSize}
        viewBox={`0 0 ${outerSize} ${outerSize}`}
        className="absolute inset-0 overflow-visible"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={RADIAL_RING_RADIUS_PX}
          fill="none"
          stroke="var(--border)"
          strokeOpacity="0.85"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle
          cx={center}
          cy={center}
          r={RADIAL_DEADZONE_PX}
          fill="var(--surface)"
          fillOpacity="0.92"
          stroke="var(--border)"
          strokeWidth="1.5"
        />
        {slots.map((slot) => {
          const isActive = wheelState.activeIndex === slot.index;
          if (!isActive) return null;
          return (
            <line
              key={`ray-${slot.tool}`}
              x1={center}
              y1={center}
              x2={center + slot.x}
              y2={center + slot.y}
              stroke="var(--accent)"
              strokeWidth="2"
              strokeOpacity="0.9"
            />
          );
        })}
      </svg>

      {/* Center readout pill */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 min-w-[78px] max-w-[116px] px-2 py-1 rounded-full bg-surface border border-border shadow-xl text-center"
      >
        <span className="block text-[11px] font-semibold text-text truncate leading-tight">
          {activeMeta
            ? locale === "ar"
              ? activeMeta.ar
              : activeMeta.en
            : tx("إلغاء", "Cancel")}
        </span>
      </div>

      {/* Tool slices */}
      {slots.map((slot) => {
        const meta = getDrawingToolMeta(slot.tool);
        const Icon = getToolIcon(slot.tool);
        const isActive = wheelState.activeIndex === slot.index;
        return (
          <div
            key={slot.tool}
            role="menuitem"
            data-testid={`radial-slice-${slot.tool}`}
            aria-label={locale === "ar" ? meta.ar : meta.en}
            data-active={isActive ? "true" : "false"}
            style={{
              left: center + slot.x,
              top: center + slot.y,
            }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center w-12 h-12 rounded-full border shadow-xl transition-colors ${
              isActive
                ? "bg-accent/15 border-accent text-accent scale-110"
                : "bg-surface border-border text-text"
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="sr-only">{locale === "ar" ? meta.ar : meta.en}</span>
          </div>
        );
      })}
    </div>
  );
};
