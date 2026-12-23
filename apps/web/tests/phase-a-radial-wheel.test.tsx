import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent, screen, act } from "@testing-library/react";
import * as React from "react";
import {
  resolveRadialTools,
  pickRadialSliceIndex,
  clampWheelAnchor,
  computeRadialSlotCoords,
  RADIAL_HOLD_DELAY_MS,
} from "@/lib/radial-wheel";
import {
  useDrawingStore,
  DEFAULT_FAVORITE_DRAWING_TOOLS,
  type DrawingTool,
} from "@/lib/stores/drawing-store";
import { LocaleProvider } from "@/lib/locale";
import { RadialToolWheel } from "@/components/chart/RadialToolWheel";

function TestHarness({
  onOuterKeyDown,
}: {
  onOuterKeyDown?: (e: KeyboardEvent) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!onOuterKeyDown) return;
    window.addEventListener("keydown", onOuterKeyDown);
    return () => window.removeEventListener("keydown", onOuterKeyDown);
  }, [onOuterKeyDown]);

  return (
    <LocaleProvider>
      <div
        ref={ref}
        data-testid="mock-chart-canvas"
        style={{ width: 800, height: 600 }}
      />
      <RadialToolWheel containerRef={ref} />
    </LocaleProvider>
  );
}

describe("G-10 Alt-Hold Radial Tool Wheel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useDrawingStore.getState().resetDrawings();
    // Ensure jsdom returns real bounds for container hit-testing
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("resolveRadialTools caps favorites at 8 and falls back to top 6 defaults when empty", () => {
    const fallback = resolveRadialTools([]);
    expect(fallback).toEqual(DEFAULT_FAVORITE_DRAWING_TOOLS.slice(0, 6));

    const tenFavorites: DrawingTool[] = [
      "trendline",
      "horizontal-line",
      "vertical-line",
      "parallel-channel",
      "fib-retracement",
      "rectangle",
      "circle",
      "triangle",
      "brush",
      "text",
    ];
    const capped = resolveRadialTools(tenFavorites);
    expect(capped).toHaveLength(8);
    expect(capped[0]).toBe("trendline");
    expect(capped[7]).toBe("triangle");
  });

  it("pickRadialSliceIndex respects 24px deadzone and maps cardinal/diagonal vectors accurately", () => {
    expect(pickRadialSliceIndex(0, 0, 4, 24)).toBeNull();
    expect(pickRadialSliceIndex(12, 12, 4, 24)).toBeNull();

    // 4 slices: 0=top, 1=right, 2=bottom, 3=left
    expect(pickRadialSliceIndex(0, -60, 4, 24)).toBe(0);
    expect(pickRadialSliceIndex(60, 0, 4, 24)).toBe(1);
    expect(pickRadialSliceIndex(0, 60, 4, 24)).toBe(2);
    expect(pickRadialSliceIndex(-60, 0, 4, 24)).toBe(3);

    // 8 slices: index 1 is top-right diagonal (45deg)
    expect(pickRadialSliceIndex(50, -50, 8, 24)).toBe(1);
    expect(pickRadialSliceIndex(-50, 50, 8, 24)).toBe(5);
  });

  it("clampWheelAnchor keeps radial wheel inside viewport bounds near corners", () => {
    const topLeft = clampWheelAnchor({ x: 5, y: 10 }, { width: 1000, height: 800 }, 112, 16);
    expect(topLeft).toEqual({ x: 128, y: 128 });

    const bottomRight = clampWheelAnchor(
      { x: 995, y: 790 },
      { width: 1000, height: 800 },
      112,
      16
    );
    expect(bottomRight).toEqual({ x: 872, y: 672 });

    const slots = computeRadialSlotCoords(["trendline", "rectangle", "circle", "text"], 78);
    expect(slots[0].x).toBeCloseTo(0, 4);
    expect(slots[0].y).toBeCloseTo(-78, 4);
  });

  it("opens on Alt hold >= 180ms, selects aimed slice on release, and prevents default on Alt keyup", () => {
    useDrawingStore
      .getState()
      .setFavoriteDrawingTools(["trendline", "horizontal-line", "rectangle", "fib-retracement"]);
    render(<TestHarness />);

    // Move pointer inside chart canvas at center (400, 300)
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    fireEvent.keyDown(window, { key: "Alt", altKey: true });

    // Not open yet before 180ms
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOLD_DELAY_MS - 30);
    });
    expect(screen.queryByTestId("radial-tool-wheel")).toBeNull();

    // Opens at >= 180ms with zero backdrop-filter classes
    act(() => {
      vi.advanceTimersByTime(40);
    });
    const wheel = screen.getByTestId("radial-tool-wheel");
    expect(wheel).toBeTruthy();
    expect(wheel.className).not.toContain("glass-floating");
    expect(wheel.className).not.toContain("backdrop-blur");

    // Aim right (slice index 1 -> horizontal-line)
    fireEvent.pointerMove(window, { clientX: 480, clientY: 300 });
    expect(screen.getByTestId("radial-slice-horizontal-line").getAttribute("data-active")).toBe(
      "true"
    );

    // Release Alt and verify preventDefault() was called for Windows toolbar focus fix
    const keyUpEvent = new KeyboardEvent("keyup", {
      key: "Alt",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(keyUpEvent);
    });
    expect(keyUpEvent.defaultPrevented).toBe(true);
    expect(screen.queryByTestId("radial-tool-wheel")).toBeNull();
    expect(useDrawingStore.getState().selectedTool).toBe("horizontal-line");
  });

  it("cancels and stays closed when pressing Alt+F before or after opening", () => {
    const outerKeySpy = vi.fn();
    render(<TestHarness onOuterKeyDown={outerKeySpy} />);

    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    // Press 'f' before hold timer fires
    act(() => {
      vi.advanceTimersByTime(50);
    });
    fireEvent.keyDown(window, { key: "f", altKey: true });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.queryByTestId("radial-tool-wheel")).toBeNull();
    expect(outerKeySpy).toHaveBeenCalledWith(expect.objectContaining({ key: "f", altKey: true }));
    expect(useDrawingStore.getState().selectedTool).toBeNull();

    // Also cancels if already open and a second key is pressed
    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOLD_DELAY_MS + 10);
    });
    expect(screen.getByTestId("radial-tool-wheel")).toBeTruthy();

    fireEvent.keyDown(window, { key: "f", altKey: true });
    expect(screen.queryByTestId("radial-tool-wheel")).toBeNull();
    expect(useDrawingStore.getState().selectedTool).toBeNull();
  });

  it("closes an open wheel cleanly on window blur", () => {
    render(<TestHarness />);

    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    act(() => {
      vi.advanceTimersByTime(RADIAL_HOLD_DELAY_MS + 20);
    });
    expect(screen.getByTestId("radial-tool-wheel")).toBeTruthy();

    fireEvent.blur(window);
    expect(screen.queryByTestId("radial-tool-wheel")).toBeNull();
  });
});
