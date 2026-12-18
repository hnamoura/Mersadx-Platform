import { describe, expect, it, beforeEach } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  formatAIPrice,
  formatAIPricePlain,
  solvePixelYCollisions,
} from "@/lib/ai/format";
import {
  analyzeChartLocally,
  evaluateTimeframeSignal,
} from "@/lib/ai/structural-engine";
import { computeScreenerTA } from "@/lib/screener-ta";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { useDrawingStore } from "@/lib/stores/drawing-store";

function makeTrendBars(count: number, direction: "up" | "down" = "up", base = 100): SimpleBar[] {
  const out: SimpleBar[] = [];
  for (let i = 0; i < count; i += 1) {
    const step = direction === "up" ? i * 0.8 : -i * 0.8;
    const wave = Math.sin(i / 4) * 1.6;
    const close = Math.max(1, base + step + wave);
    const open = close - (direction === "up" ? 0.35 : -0.35);
    out.push({
      timestamp: 1_733_000_000_000 + i * 3_600_000,
      open,
      high: Math.max(open, close) + 0.9,
      low: Math.min(open, close) - 0.9,
      close,
      volume: 1500 + i * 25,
    });
  }
  return out;
}

describe("v1.6.0 — Adaptive Formatting & Pixel-Space Collision Solver", () => {
  it("formats Forex, micro-cap tokens, and large-cap prices without precision loss", () => {
    expect(formatAIPrice(1.08456, "EURUSD=X")).toBe("1.08456");
    expect(formatAIPricePlain(154.321, "USDJPY=X")).toBe("154.321");
    expect(formatAIPrice(0.00001234, "PEPEUSDT")).toBe("0.00001234");
    expect(formatAIPrice(95123.45, "BTCUSDT")).toBe("95,123.45");
    expect(formatAIPricePlain(95123.45, "BTCUSDT")).toBe("95123.45");
  });

  it("separates clustered Y coordinates to satisfy minimum pixel spacing", () => {
    const offsets = solvePixelYCollisions(
      [
        { id: "a", y: 120 },
        { id: "b", y: 123 },
        { id: "c", y: 125 },
      ],
      18
    );
    const ys = [120 + offsets.a, 123 + offsets.b, 125 + offsets.c].sort((x, y) => x - y);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(17.99);
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(17.99);
  });
});

describe("v1.6.0 — Dual Bull/Bear AI Scenarios, Patterns & MTF Confluence", () => {
  it("produces Bull vs Bear scenarios, keyLevels, riskScore, and Forex decimals locally", () => {
    const fxBars = makeTrendBars(90, "up", 1.08).map((b) => ({
      ...b,
      open: 1.08 + (b.open - 100) * 0.0005,
      high: 1.08 + (b.high - 100) * 0.0005,
      low: 1.08 + (b.low - 100) * 0.0005,
      close: 1.08 + (b.close - 100) * 0.0005,
    }));
    const res = analyzeChartLocally(fxBars, "confluence", "EURUSD=X", "1h");

    expect(res.bullScenario).toBeDefined();
    expect(res.bearScenario).toBeDefined();
    expect((res.bullScenario?.probability ?? 0) + (res.bearScenario?.probability ?? 0)).toBe(100);
    expect(typeof res.riskScore).toBe("number");
    expect(Array.isArray(res.keyLevels)).toBe(true);
    expect(Array.isArray(res.chartPatterns)).toBe(true);
    expect(Array.isArray(res.candleConfirmations)).toBe(true);
  });

  it("evaluates directional MTF timeframe signals accurately", () => {
    const upSig = evaluateTimeframeSignal("1h", makeTrendBars(80, "up", 100));
    const downSig = evaluateTimeframeSignal("4h", makeTrendBars(80, "down", 220));
    const tinySig = evaluateTimeframeSignal("15m", makeTrendBars(5, "up", 100));

    expect(upSig.bias).toBe("bullish");
    expect(downSig.bias).toBe("bearish");
    expect(tinySig.bias).toBe("neutral");
  });
});

describe("v1.6.0 — Technical Screener Indicator Math", () => {
  it("computes RSI(14), EMA trend, MACD, ATR%, and bullish vs bearish ratings", () => {
    const accelUp: SimpleBar[] = Array.from({ length: 210 }, (_, i) => {
      const close = 100 + i * 0.8 + (i > 150 ? (i - 150) * 0.5 : 0);
      const open = close - 0.6;
      return {
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open,
        high: close + 0.9,
        low: open - 0.5,
        close,
        volume: 2000 + i * 20,
      };
    });
    const accelDown: SimpleBar[] = Array.from({ length: 210 }, (_, i) => {
      const close = 500 - i * 0.8 - (i > 150 ? (i - 150) * 0.5 : 0);
      const open = close + 0.6;
      return {
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open,
        high: open + 0.5,
        low: close - 0.9,
        close,
        volume: 2000 + i * 20,
      };
    });
    const up = computeScreenerTA(accelUp);
    const down = computeScreenerTA(accelDown);

    expect(up.rsi14).not.toBeNull();
    expect(up.emaTrend).toBe("bullish");
    expect(up.goldenCross).toBe(true);
    expect(up.macdCross).toBe("bull");
    expect(up.atrPct).toBeGreaterThan(0);
    expect(["buy", "strong_buy"]).toContain(up.rating);

    expect(down.emaTrend).toBe("bearish");
    expect(down.macdCross).toBe("bear");
    expect(["sell", "strong_sell"]).toContain(down.rating);
  });
});

function StoreHarness() {
  const store = useChartStore();
  return (
    <div>
      <span data-testid="density">{store.uiDensity}</span>
      <span data-testid="magnet">{store.magnetMode}</span>
      <span data-testid="lev">{store.paperLeverage}</span>
      <span data-testid="comm">{store.paperCommissionPct}</span>
      <span data-testid="orders">{store.paperOrders.length}</span>
      <span data-testid="drawings">{store.drawings.map((d) => d.id).join(",")}</span>
      <button onClick={() => store.setUiDensity("compact")}>set-compact</button>
      <button onClick={() => store.cycleMagnetMode()}>cycle-magnet</button>
      <button onClick={() => store.setPaperLeverage(10)}>set-lev-10</button>
      <button onClick={() => store.setPaperCommissionPct(0.05)}>set-comm</button>
      <button
        onClick={() =>
          store.placePaperOrder({
            symbol: "BTCUSDT",
            side: "buy",
            orderType: "market",
            qty: 0.1,
            marketPrice: 50000,
            sl: 49000,
            tp: 52000,
            setupTag: "Breakout",
          })
        }
      >
        open-order
      </button>
      <button
        onClick={() => {
          const open = store.paperOrders.find((o) => o.status === "open");
          if (open) store.reversePaperOrder(open.id, 50500);
        }}
      >
        reverse-order
      </button>
      <button onClick={() => store.closeAllPaperOrders({ BTCUSDT: 50600 })}>close-all</button>
      <button
        onClick={() => {
          store.addDrawing({
            id: "d-v16-1",
            tool: "trendline",
            points: [{ timestamp: 1, value: 10 }],
            color: "#38bdf8",
            lineWidth: 2,
            visible: true,
          });
          store.addDrawing({
            id: "d-v16-2",
            tool: "horizontal-ray",
            points: [{ timestamp: 2, value: 20 }],
            color: "#f59e0b",
            lineWidth: 2,
            visible: true,
          });
        }}
      >
        add-drawings
      </button>
      <button
        onClick={() => {
          const first = store.drawings[0];
          if (first) store.reorderDrawing(first.id, "up");
        }}
      >
        reorder-first
      </button>
    </div>
  );
}

describe("v1.6.0 — Store Controls: UI Density, 3-State Magnet, Paper Pro & Object Reorder", () => {
  beforeEach(() => {
    useDrawingStore.getState().resetDrawings();
  });
  it("syncs UI density, cycles 3-state magnet, handles Paper Pro reverse/closeAll & object ordering", () => {
    window.localStorage.clear();
    render(
      <LocaleProvider>
        <ToastProvider>
          <ChartProvider>
            <StoreHarness />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );

    expect(screen.getByTestId("density").textContent).toBe("comfortable");
    fireEvent.click(screen.getByText("set-compact"));
    expect(screen.getByTestId("density").textContent).toBe("compact");
    expect(document.documentElement.getAttribute("data-ui-density")).toBe("compact");

    expect(screen.getByTestId("magnet").textContent).toBe("off");
    fireEvent.click(screen.getByText("cycle-magnet"));
    expect(screen.getByTestId("magnet").textContent).toBe("weak");
    fireEvent.click(screen.getByText("cycle-magnet"));
    expect(screen.getByTestId("magnet").textContent).toBe("strong");
    fireEvent.click(screen.getByText("cycle-magnet"));
    expect(screen.getByTestId("magnet").textContent).toBe("off");

    fireEvent.click(screen.getByText("set-lev-10"));
    fireEvent.click(screen.getByText("set-comm"));
    expect(screen.getByTestId("lev").textContent).toBe("10");
    expect(screen.getByTestId("comm").textContent).toBe("0.05");

    fireEvent.click(screen.getByText("open-order"));
    expect(screen.getByTestId("orders").textContent).toBe("1");
    fireEvent.click(screen.getByText("reverse-order"));
    expect(screen.getByTestId("orders").textContent).toBe("2");
    fireEvent.click(screen.getByText("close-all"));

    fireEvent.click(screen.getByText("add-drawings"));
    const beforeIds = (screen.getByTestId("drawings").textContent ?? "").split(",");
    expect(beforeIds.length).toBe(2);
    fireEvent.click(screen.getByText("reorder-first"));
    const afterIds = (screen.getByTestId("drawings").textContent ?? "").split(",");
    expect(afterIds).toEqual([beforeIds[1], beforeIds[0]]);
  });
});

describe("v1.6.0 — Security, Lookahead & Symbol-Bleed Regression Guards", () => {
  it("guards against Bar Replay AI lookahead, cross-symbol AI bleed & missing script inputs persistence", () => {
    const chartPage = fs.readFileSync(path.resolve("app/chart/page.tsx"), "utf8");
    expect(chartPage).toContain("if (replayMode && snap?.bars?.length)");
    expect(chartPage).toContain("chartActionsRef.current?.getSnapshot?.()?.bars");

    const adapter = fs.readFileSync(path.resolve("components/chart/KLineChartAdapter.tsx"), "utf8");
    expect(adapter).toContain("if (aiAnalysis?.symbol && aiAnalysis.symbol !== symbol) return;");

    const editor = fs.readFileSync(path.resolve("components/scripting/ScriptEditor.tsx"), "utf8");
    expect(editor).toContain("inputs_json");
  });
});
