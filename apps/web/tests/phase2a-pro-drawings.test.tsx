import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";

vi.mock("@/lib/market-data", () => ({
  fetchUnifiedKlineChartPoints: vi.fn(async () => []),
  fetchUnifiedKlines: vi.fn(async () => ({ klines: [], source: "Mock", delayed: false })),
  fetchIntroPreview: vi.fn(async () => null),
  fetchCryptoIndicesQuotes: vi.fn(async () => []),
  fetchMarketQuotes: vi.fn(async () => []),
  fetchMarketQuoteSingle: vi.fn(async () => null),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

const registeredOverlays = new Map<string, any>();

vi.mock("klinecharts", () => ({
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn((tpl: any) => {
    registeredOverlays.set(tpl.name, tpl);
  }),
  registerFigure: vi.fn(),
}));

import {
  buildXAxisDateBadge,
  buildYAxisPriceBadge,
  computeFibLevelPrices,
  computePositionSizing,
  computeTrendlineStats,
  findNearestMagnetTarget,
  getContrastTextColor,
  snapAngle45Px,
} from "@/lib/drawing-pro";
import { ensureCustomChartRegistrations } from "@/lib/chart-indicators";
import { ChartProvider, useChartStore } from "@/lib/store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { DrawingPropertiesBar } from "@/components/chart/DrawingPropertiesBar";
import { DrawingPropertiesModal } from "@/components/chart/DrawingPropertiesModal";

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider defaultLocale="en">
      <ToastProvider>
        <ChartProvider>{children}</ChartProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

describe("Phase 2A — Professional Drawing Tools", () => {
  beforeEach(() => {
    localStorage.clear();
    useDrawingStore.getState().resetDrawings();
    vi.clearAllMocks();
  });

  it("computes contrast colors and persistent Y/X axis badge figures", () => {
    expect(getContrastTextColor("#7c3aed")).toBe("#ffffff");
    expect(getContrastTextColor("#facc15")).toBe("#0f172a");

    const yBadge = buildYAxisPriceBadge({
      y: 120,
      price: 64210.5,
      color: "#22c55e",
      symbol: "BTCUSDT",
      bounding: { width: 64, height: 400 },
      prefix: "TP",
    });
    expect(yBadge?.type).toBe("text");
    expect(yBadge?.attrs?.text).toBe("TP 64,210.50");
    expect(yBadge?.styles?.backgroundColor).toBe("#22c55e");

    const xBadge = buildXAxisDateBadge({
      x: 200,
      timestamp: Date.UTC(2026, 11, 18, 4, 30),
      color: "#3b82f6",
      bounding: { width: 800, height: 28 },
    });
    expect(xBadge?.type).toBe("text");
    expect(xBadge?.attrs?.text).toContain("12-18");
    expect(xBadge?.styles?.backgroundColor).toBe("#3b82f6");
  });

  it("computes Fibonacci retracement & extension with reverse and log-scale support", () => {
    const linear = computeFibLevelPrices(100, 200, [0, 0.5, 0.618, 1]);
    expect(linear.map((x) => Number(x.price.toFixed(2)))).toEqual([200, 150, 138.2, 100]);

    const reversed = computeFibLevelPrices(100, 200, [0, 0.618, 1], { reverse: true });
    expect(reversed.map((x) => Number(x.price.toFixed(2)))).toEqual([100, 161.8, 200]);

    const logLevels = computeFibLevelPrices(100, 400, [0, 0.5, 1], { logScale: true });
    expect(logLevels[0].price).toBeCloseTo(400, 4);
    expect(logLevels[1].price).toBeCloseTo(200, 4); // geometric mean sqrt(100*400) = 200
    expect(logLevels[2].price).toBeCloseTo(100, 4);

    const extLinear = computeFibLevelPrices(100, 150, [0, 1, 1.618], {
      isExtension: true,
      p2Value: 120,
    });
    expect(extLinear.map((x) => Number(x.price.toFixed(2)))).toEqual([120, 170, 200.9]);
  });

  it("computes trendline stats, position sizing, 45° snap, and OHLC/indicator magnet snap", () => {
    const mockChart = {
      getSymbol: () => ({ pricePrecision: 2 }),
      getDataList: () => [
        { timestamp: 1_000_000, close: 100 },
        { timestamp: 1_060_000, close: 105 },
        { timestamp: 1_120_000, close: 110 },
      ],
    };
    const stats = computeTrendlineStats({
      p1Px: { x: 100, y: 200 },
      p2Px: { x: 200, y: 100 },
      v1: 100,
      v2: 110,
      ts1: 1_000_000,
      ts2: 1_120_000,
      chart: mockChart,
      symbol: "BTCUSDT",
    });
    expect(stats.bars).toBe(3);
    expect(stats.pct).toBeCloseTo(10, 4);
    expect(stats.angleDeg).toBeCloseTo(45, 4);
    expect(stats.badgeText).toContain("45.0°");

    const sizing = computePositionSizing({
      entry: 100,
      tp: 115,
      sl: 95,
      accountBalance: 10_000,
      riskPct: 2,
      side: "long",
    });
    expect(sizing.isLong).toBe(true);
    expect(sizing.rr).toBeCloseTo(3, 4);
    expect(sizing.riskAmount).toBeCloseTo(200, 4);
    expect(sizing.qty).toBeCloseTo(40, 4);

    const snapped = snapAngle45Px({ x: 0, y: 0 }, { x: 98, y: 104 });
    expect(snapped.x).toBeCloseTo(snapped.y, 1);

    const magnetInd = findNearestMagnetTarget({
      rawValue: 104.2,
      dataIndex: 0,
      bars: [{ open: 100, high: 106, low: 98, close: 102 }],
      indicators: [{ result: [{ ema: 104.1 }] }],
      mode: "weak",
    });
    expect(magnetInd).toEqual({ value: 104.1, source: "IND", diff: expect.closeTo(0.1, 4) });
  });

  it("registers Phase 2A overlays with persistent Y/X-axis figures, live line tags, Fib prices, and Long/Short pills", async () => {
    await ensureCustomChartRegistrations();
    const overlays = registeredOverlays;

    for (const name of [
      "mxHorizontalLine",
      "mxRayArrow1pt",
      "mxCrossLine",
      "mxParallelChannel",
      "mxRegressionChannel",
      "mxDisjointChannel",
      "rectZone",
      "mxCustomFib",
      "mxFibExtension",
      "longShortPosition",
      "priceRange",
      "mxDatePriceRange",
    ]) {
      expect(typeof overlays.get(name)?.createYAxisFigures).toBe("function");
    }

    for (const name of ["mxVerticalLine", "mxCrossLine", "mxRayArrow1pt", "mxDateRange", "mxDatePriceRange"]) {
      expect(typeof overlays.get(name)?.createXAxisFigures).toBe("function");
    }

    for (const name of ["mxArrowSegment", "mxRayArrow2pt", "mxInfoLine"]) {
      const tpl = overlays.get(name);
      expect(tpl.needDefaultYAxisFigure).toBe(true);
      expect(tpl.needDefaultXAxisFigure).toBe(true);
      const pts = tpl.createPointFigures({
        chart: { getDataList: () => [], getSymbol: () => ({ pricePrecision: 2 }) },
        coordinates: [
          { x: 10, y: 100 },
          { x: 110, y: 50 },
        ],
        bounding: { width: 800, height: 400 },
        overlay: {
          points: [
            { timestamp: 1000, value: 100 },
            { timestamp: 2000, value: 120 },
          ],
          styles: { line: { color: "#3b82f6" } },
          extendData: { showStats: true, symbol: "BTCUSDT" },
        },
      });
      // Includes middle-point drag circle + stats badge
      expect(pts.some((f: any) => f.type === "circle" && f.attrs?.x === 60 && f.attrs?.y === 75)).toBe(true);
      expect(pts.some((f: any) => f.type === "text" && String(f.attrs?.text).includes("°"))).toBe(true);
    }

    // Respects showPriceOnYAxis: false override
    const hLine = overlays.get("mxHorizontalLine");
    const mockYAxis = { isFromZero: () => false, convertToPixel: (v: number) => 400 - v };
    const yShown = hLine.createYAxisFigures({
      chart: { getSymbol: () => ({ pricePrecision: 2 }) },
      coordinates: [{ x: 10, y: 120 }],
      bounding: { width: 64, height: 400 },
      yAxis: mockYAxis,
      overlay: {
        points: [{ timestamp: 1000, value: 64210.5 }],
        styles: { line: { color: "#22c55e" } },
        extendData: { symbol: "BTCUSDT", showPriceOnYAxis: true },
      },
    });
    expect(yShown).toHaveLength(1);
    expect(yShown[0].attrs.text).toBe("64,210.50");

    const yHidden = hLine.createYAxisFigures({
      chart: { getSymbol: () => ({ pricePrecision: 2 }) },
      coordinates: [{ x: 10, y: 120 }],
      bounding: { width: 64, height: 400 },
      yAxis: mockYAxis,
      overlay: {
        points: [{ timestamp: 1000, value: 64210.5 }],
        styles: { line: { color: "#22c55e" } },
        extendData: { symbol: "BTCUSDT", showPriceOnYAxis: false },
      },
    });
    expect(yHidden).toHaveLength(0);

    // Fib Retracement shows ratio + exact price
    const fib = overlays.get("mxCustomFib");
    const fibFigs = fib.createPointFigures({
      chart: { getSymbol: () => ({ pricePrecision: 2 }) },
      coordinates: [
        { x: 50, y: 50 },
        { x: 250, y: 250 },
      ],
      bounding: { width: 800, height: 400 },
      yAxis: mockYAxis,
      overlay: {
        points: [
          { timestamp: 1000, value: 200 },
          { timestamp: 2000, value: 100 },
        ],
        styles: { line: { color: "#7c3aed" } },
        extendData: { symbol: "BTCUSDT" },
      },
    });
    expect(fibFigs.some((f: any) => f.type === "text" && String(f.attrs?.text).includes("0.618 (161.80)"))).toBe(true);

    // Long/Short Position renders 3 colored Y-axis pills (TP, ENTRY, SL)
    const ls = overlays.get("longShortPosition");
    const lsY = ls.createYAxisFigures({
      chart: { getSymbol: () => ({ pricePrecision: 2 }) },
      coordinates: [
        { x: 50, y: 200 },
        { x: 150, y: 100 },
        { x: 150, y: 250 },
      ],
      bounding: { width: 64, height: 400 },
      yAxis: mockYAxis,
      overlay: {
        points: [
          { timestamp: 1000, value: 100 },
          { timestamp: 2000, value: 120 },
          { timestamp: 2000, value: 90 },
        ],
        extendData: { symbol: "BTCUSDT", showPriceOnYAxis: true },
      },
    });
    expect(lsY).toHaveLength(3);
    expect(lsY.map((b: any) => b.attrs.text)).toEqual(["TP 120.00", "ENTRY 100.00", "SL 90.00"]);
  });

  it("supports global/per-drawing Y-axis toggle, tabbed DrawingPropertiesModal, and 1-click Send to Paper Trade", () => {
    function Probe() {
      const s = useChartStore();
      return (
        <div>
          <span data-testid="global-yaxis">{String(s.showDrawingPriceOnYAxis)}</span>
          <span data-testid="orders-count">{s.paperOrders.length}</span>
          <button
            data-testid="add-pos"
            onClick={() => {
              s.addDrawing({
                id: "pos-1",
                tool: "long-short",
                symbol: "BTCUSDT",
                color: "#22c55e",
                visible: true,
                points: [
                  { timestamp: 1000, value: 60000, dataIndex: 10 },
                  { timestamp: 2000, value: 63000, dataIndex: 20 },
                  { timestamp: 2000, value: 59000, dataIndex: 20 },
                ],
                riskPct: 1,
              });
              s.setSelectedDrawingId("pos-1");
            }}
          >
            Add Position
          </button>
          <button
            data-testid="toggle-global-yaxis"
            onClick={() => s.setShowDrawingPriceOnYAxis(!s.showDrawingPriceOnYAxis)}
          >
            Toggle Global Y-Axis
          </button>
          <DrawingPropertiesBar inline />
          <DrawingPropertiesModal />
        </div>
      );
    }

    render(
      <Wrapper>
        <Probe />
      </Wrapper>
    );

    expect(screen.getByTestId("global-yaxis").textContent).toBe("true");
    fireEvent.click(screen.getByTestId("toggle-global-yaxis"));
    expect(screen.getByTestId("global-yaxis").textContent).toBe("false");

    fireEvent.click(screen.getByTestId("add-pos"));
    expect(screen.getByText("Paper Trade")).toBeTruthy();

    // 1-click Send to Paper Trade places a paper order
    fireEvent.click(screen.getByText("Paper Trade"));
    expect(screen.getByTestId("orders-count").textContent).toBe("1");

    // Open tabbed Drawing Properties modal and switch across Style / Text / Coordinates / Visibility tabs
    fireEvent.click(screen.getByLabelText("Drawing Properties"));
    expect(screen.getByRole("dialog", { name: "Drawing Properties" })).toBeTruthy();
    fireEvent.click(screen.getByText("Text"));
    expect(screen.getByText("Font Size")).toBeTruthy();
    fireEvent.click(screen.getByText("Coordinates"));
    expect(screen.getByText("P1 · ENTRY")).toBeTruthy();
    fireEvent.click(screen.getByText("Visibility"));
    expect(screen.getByText("Timeframe Visibility")).toBeTruthy();
  });
});
