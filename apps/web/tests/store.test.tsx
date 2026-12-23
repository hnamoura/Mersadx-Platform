import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import * as React from "react";
import { ChartProvider, useChartStore } from "@/lib/store";
import { useMarketStore } from "@/lib/stores/market-store";
import { useCustomScriptsStore } from "@/lib/stores/custom-scripts-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { INDICATOR_DEFS } from "@/lib/indicators";

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((_key: string): string | null => store[_key] ?? null),
    setItem: vi.fn((_key: string, value: string) => {
      store[_key] = value;
    }),
    removeItem: vi.fn((_key: string) => {
      delete store[_key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", { value: localStorageMock });

function TestWrapper({ children }: { children: React.ReactNode }) {
  return <ChartProvider>{children}</ChartProvider>;
}

function Consumer() {
  const store = useChartStore();
  return (
    <div>
      <span data-testid="symbol">{store.symbol}</span>
      <button
        data-testid="add-indicator"
        onClick={() => store.addIndicator("rsi")}
      />
      <button
        data-testid="remove-indicator"
        onClick={() => store.removeIndicator(store.activeIndicators[0]?.id ?? "")}
      />
      <span data-testid="active-count">{store.activeIndicators.length}</span>
      <button data-testid="add-watchlist" onClick={() => store.addToWatchlist("ADAUSDT")} />
      <span data-testid="watchlist-count">{store.watchlist.length}</span>
      <button data-testid="undo" onClick={() => store.undo()} />
      <button data-testid="redo" onClick={() => store.redo()} />
      <button data-testid="set-tool" onClick={() => store.setSelectedTool("trendline")} />
      <span data-testid="tool">{store.selectedTool ?? "none"}</span>
      <button data-testid="open-modal" onClick={() => store.setIndicatorsModalOpen(true)} />
      <span data-testid="modal-open">{String(store.indicatorsModalOpen)}</span>
      <button
        data-testid="add-drawing"
        onClick={() =>
          store.addDrawing({
            id: "d1",
            tool: "trendline",
            points: [{ timestamp: 1, value: 100 }],
            color: "#7c3aed",
            visible: true,
          })
        }
      />
      <button data-testid="switch-eth" onClick={() => store.setSymbol("ETHUSDT")} />
      <button data-testid="switch-btc" onClick={() => store.setSymbol("BTCUSDT")} />
      <span data-testid="drawings-count">{store.drawings.length}</span>
      <button
        data-testid="set-candle-colors"
        onClick={() => store.setCandleColors("#00ff88", "#ff0055")}
      />
      <button data-testid="reset-candle-colors" onClick={() => store.resetCandleColors()} />
      <span data-testid="candle-up">{store.candleUpColor ?? "default"}</span>
      <span data-testid="candle-down">{store.candleDownColor ?? "default"}</span>
      <button data-testid="open-script-editor" onClick={() => store.setScriptEditorOpen(true)} />
      <span data-testid="script-editor-open">{String(store.scriptEditorOpen)}</span>
      <button
        data-testid="toggle-chart-prefs"
        onClick={() => {
          store.setGridStyle("dashed");
          store.setGridOpacity(0.25);
          store.setWatermarkVisible(false);
          store.setStayInDrawingMode(true);
        }}
      />
      <button data-testid="reset-chart-settings" onClick={() => store.resetChartSettings()} />
      <span data-testid="grid-style">{store.gridStyle}</span>
      <span data-testid="watermark">{String(store.watermarkVisible)}</span>
      <button
        data-testid="save-layout"
        onClick={() => store.saveWorkspaceLayout("Scalp Setup")}
      />
      <span data-testid="layouts-count">{store.savedLayouts.length}</span>
      <button
        data-testid="toggle-zen"
        onClick={() => store.setZenMode(!store.zenMode)}
      />
      <span data-testid="zen-mode">{String(store.zenMode)}</span>
      <button
        data-testid="add-cross-alert"
        onClick={() => store.addAlert({ symbol: "BTCUSDT", condition: "cross", value: 50000, active: true })}
      />
      <button
        data-testid="tick-49000"
        onClick={() => store.checkAlerts({ BTCUSDT: { symbol: "BTCUSDT", lastPrice: 49000, priceChange: 0, priceChangePercent: 0, highPrice: 49500, lowPrice: 48500, volume: 100, quoteVolume: 100 } })}
      />
      <button
        data-testid="tick-50100"
        onClick={() => store.checkAlerts({ BTCUSDT: { symbol: "BTCUSDT", lastPrice: 50100, priceChange: 0, priceChangePercent: 0, highPrice: 50200, lowPrice: 48500, volume: 100, quoteVolume: 100 } })}
      />
      <button
        data-testid="add-ema"
        onClick={() => store.addIndicator("ema")}
      />
      <button
        data-testid="update-drawing"
        onClick={() => store.updateDrawing("d1", { color: "#22c55e" })}
      />
      <button
        data-testid="set-4h-baseline"
        onClick={() => {
          store.setSymbol("ETHUSDT");
          store.setTimeframe("4h");
          store.setChartType("baseline");
        }}
      />
      <span data-testid="drawing-color">{store.drawings[0]?.color ?? "none"}</span>
      <span data-testid="timeframe">{store.timeframe}</span>
      <span data-testid="chart-type">{store.chartType}</span>
      <span data-testid="alert-triggered">{String(store.alerts[0]?.triggered ?? false)}</span>
      <span data-testid="paper-balance">{store.paperAccount.balance}</span>
      <span data-testid="paper-open-qty">{store.paperOrders.find((x) => x.status === "open")?.qty ?? 0}</span>
      <span data-testid="paper-status">{store.paperOrders.find((x) => x.status === "open")?.status ?? store.paperOrders[0]?.status ?? "none"}</span>
      <button
        data-testid="paper-place-close"
        onClick={() => {
          const orderId = store.placePaperOrder({
            symbol: "BTCUSDT",
            side: "buy",
            orderType: "market",
            qty: 2,
            marketPrice: 100,
            sl: 95,
            tp: 110,
            trailingStop: true,
          });
          if (orderId) store.partialClosePaperOrder(orderId, 0.5, 106);
        }}
      />
      <button
        data-testid="paper-tick-tp"
        onClick={() => store.evaluatePaperTick("BTCUSDT", 111)}
      />
      <button
        data-testid="add-ind-alert"
        onClick={() =>
          store.addAlert({
            symbol: "BTCUSDT",
            condition: "indicatorCross",
            value: 70,
            indicatorConfig: { indicatorName: "RSI" },
            active: true,
          })
        }
      />
      <button
        data-testid="tick-ind-72"
        onClick={() =>
          store.checkAlerts(
            {
              BTCUSDT: {
                symbol: "BTCUSDT",
                lastPrice: 50000,
                priceChange: 0,
                priceChangePercent: 0,
                highPrice: 50000,
                lowPrice: 49900,
                volume: 100,
                quoteVolume: 100,
              },
            },
            {
              indicatorsBySymbol: {
                BTCUSDT: [
                  {
                    id: "rsi1",
                    name: "RSI",
                    latest: { rsi: 72 },
                    history: [{ rsi: 68 }, { rsi: 72 }],
                  },
                ],
              },
            }
          )
        }
      />
    </div>
  );
}

describe("ChartStore", () => {
  beforeEach(() => {
    localStorageMock.clear();
    localStorageMock.getItem.mockImplementation((_key) => null);
    useMarketStore.getState().resetMarket();
    useCustomScriptsStore.getState().resetCustomScripts();
    useIndicatorStore.getState().resetIndicators();
    useDrawingStore.getState().resetDrawings();
  });

  it("provides default state", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    expect(getByTestId("symbol").textContent).toBe("BTCUSDT");
    expect(getByTestId("active-count").textContent).toBe("0");
    expect(getByTestId("watchlist-count").textContent).toBe("4");
    expect(getByTestId("tool").textContent).toBe("none");
  });

  it("has 63 deduplicated indicator definitions across 6 categories", () => {
    expect(INDICATOR_DEFS.length).toBe(63);
    const cats = new Set(INDICATOR_DEFS.map((d) => d.category));
    expect(cats.size).toBe(6);
  });

  it("saves workspace layouts and toggles zen mode", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    expect(getByTestId("layouts-count").textContent).toBe("0");
    fireEvent.click(getByTestId("save-layout"));
    expect(getByTestId("layouts-count").textContent).toBe("1");
    expect(getByTestId("zen-mode").textContent).toBe("false");
    fireEvent.click(getByTestId("toggle-zen"));
    expect(getByTestId("zen-mode").textContent).toBe("true");
  });

  it("adds and removes indicators", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    fireEvent.click(getByTestId("add-indicator"));
    expect(getByTestId("active-count").textContent).toBe("1");
    fireEvent.click(getByTestId("remove-indicator"));
    expect(getByTestId("active-count").textContent).toBe("0");
  });

  it("adds to watchlist", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    fireEvent.click(getByTestId("add-watchlist"));
    expect(getByTestId("watchlist-count").textContent).toBe("5");
  });

  it("toggles indicators modal", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    expect(getByTestId("modal-open").textContent).toBe("false");
    fireEvent.click(getByTestId("open-modal"));
    expect(getByTestId("modal-open").textContent).toBe("true");
  });

  it("sets selected drawing tool", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    fireEvent.click(getByTestId("set-tool"));
    expect(getByTestId("tool").textContent).toBe("trendline");
  });

  it("persists active indicators to localStorage", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    fireEvent.click(getByTestId("add-indicator"));
    expect(localStorageMock.setItem).toHaveBeenCalledWith(
      "mersadx:indicators",
      expect.any(String)
    );
  });

  it("persists watchlist to localStorage", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    fireEvent.click(getByTestId("add-watchlist"));
    expect(localStorageMock.setItem).toHaveBeenCalledWith(
      "mersadx:watchlist",
      expect.any(String)
    );
  });

  it("hydrates watchlist from localStorage", () => {
    (localStorageMock.getItem as any).mockImplementation((key: string) => {
      if (key === "mersadx:watchlist") {
        return JSON.stringify([{ symbol: "XRPUSDT", order: 0 }]);
      }
      return null;
    });
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );
    expect(getByTestId("watchlist-count").textContent).toBe("1");
  });

  it("isolates guest drawings per symbol and timeframe", () => {
    const storeMap: Record<string, string> = {};
    localStorageMock.getItem.mockImplementation((k: string) => storeMap[k] ?? null);
    localStorageMock.setItem.mockImplementation((k: string, v: string) => {
      storeMap[k] = v;
    });

    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );

    fireEvent.click(getByTestId("add-drawing"));
    expect(getByTestId("drawings-count").textContent).toBe("1");

    fireEvent.click(getByTestId("switch-eth"));
    expect(getByTestId("drawings-count").textContent).toBe("0");

    fireEvent.click(getByTestId("switch-btc"));
    expect(getByTestId("drawings-count").textContent).toBe("1");
  });

  it("persists and resets custom candle colors and opens script editor", () => {
    const storeMap: Record<string, string> = {};
    localStorageMock.getItem.mockImplementation((k: string) => storeMap[k] ?? null);
    localStorageMock.setItem.mockImplementation((k: string, v: string) => {
      storeMap[k] = v;
    });

    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );

    expect(getByTestId("candle-up").textContent).toBe("default");
    fireEvent.click(getByTestId("set-candle-colors"));
    expect(getByTestId("candle-up").textContent).toBe("#00ff88");
    expect(getByTestId("candle-down").textContent).toBe("#ff0055");
    expect(JSON.parse(storeMap["mersadx:prefs"]).candleUpColor).toBe("#00ff88");

    fireEvent.click(getByTestId("reset-candle-colors"));
    expect(getByTestId("candle-up").textContent).toBe("default");
    expect(getByTestId("candle-down").textContent).toBe("default");

    expect(getByTestId("script-editor-open").textContent).toBe("false");
    fireEvent.click(getByTestId("open-script-editor"));
    expect(getByTestId("script-editor-open").textContent).toBe("true");
  });

  it("resets chart settings and triggers crossing price alerts cleanly", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );

    fireEvent.click(getByTestId("toggle-chart-prefs"));
    expect(getByTestId("grid-style").textContent).toBe("dashed");
    expect(getByTestId("watermark").textContent).toBe("false");

    fireEvent.click(getByTestId("reset-chart-settings"));
    expect(getByTestId("grid-style").textContent).toBe("solid");
    expect(getByTestId("watermark").textContent).toBe("true");

    fireEvent.click(getByTestId("add-cross-alert"));
    expect(getByTestId("alert-triggered").textContent).toBe("false");
    fireEvent.click(getByTestId("tick-49000"));
    expect(getByTestId("alert-triggered").textContent).toBe("false");
    fireEvent.click(getByTestId("tick-50100"));
    expect(getByTestId("alert-triggered").textContent).toBe("true");
  });

  it("allows duplicate indicator copies, pushes undo on drawing edit, and saves session", () => {
    const storeMap: Record<string, string> = {};
    localStorageMock.getItem.mockImplementation((k: string) => storeMap[k] ?? null);
    localStorageMock.setItem.mockImplementation((k: string, v: string) => {
      storeMap[k] = v;
    });

    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );

    fireEvent.click(getByTestId("add-ema"));
    fireEvent.click(getByTestId("add-ema"));
    expect(getByTestId("active-count").textContent).toBe("2");

    fireEvent.click(getByTestId("add-drawing"));
    expect(getByTestId("drawing-color").textContent).toBe("#7c3aed");
    fireEvent.click(getByTestId("update-drawing"));
    expect(getByTestId("drawing-color").textContent).toBe("#22c55e");
    fireEvent.click(getByTestId("undo"));
    expect(getByTestId("drawing-color").textContent).toBe("#7c3aed");

    fireEvent.click(getByTestId("set-4h-baseline"));
    expect(getByTestId("timeframe").textContent).toBe("4h");
    expect(getByTestId("chart-type").textContent).toBe("baseline");
    const saved = JSON.parse(storeMap["mersadx:session"]);
    expect(saved.symbol).toBe("ETHUSDT");
    expect(saved.timeframe).toBe("4h");
    expect(saved.chartType).toBe("baseline");
  });

  it("handles partialClosePaperOrder, evaluatePaperTick TP hit, and indicatorCross alert", () => {
    const { getByTestId } = render(
      <TestWrapper>
        <Consumer />
      </TestWrapper>
    );

    fireEvent.click(getByTestId("paper-place-close"));
    // 50% of qty=2 closed at 106 vs 100 => +6 PnL => balance 10006, remaining qty 1
    expect(getByTestId("paper-balance").textContent).toBe("10006");
    expect(getByTestId("paper-open-qty").textContent).toBe("1");
    expect(getByTestId("paper-status").textContent).toBe("open");

    fireEvent.click(getByTestId("paper-tick-tp"));
    // Remaining qty=1 hits TP=110 => +10 PnL => balance 10016, order status closed
    expect(getByTestId("paper-balance").textContent).toBe("10016");
    expect(getByTestId("paper-status").textContent).toBe("closed");

    fireEvent.click(getByTestId("add-ind-alert"));
    expect(getByTestId("alert-triggered").textContent).toBe("false");
    fireEvent.click(getByTestId("tick-ind-72"));
    expect(getByTestId("alert-triggered").textContent).toBe("true");
  });

  it("preserves existing localStorage state across StrictMode mount & supports multi-lot portfolio entries", () => {
    localStorageMock.clear();
    const storeMap: Record<string, string> = {};
    localStorageMock.getItem.mockImplementation((k: string) => storeMap[k] ?? null);
    localStorageMock.setItem.mockImplementation((k: string, v: string) => {
      storeMap[k] = v;
    });

    storeMap["mersadx:drawings:BTCUSDT:all"] = JSON.stringify([
      {
        id: "all-tf-1",
        tool: "horizontal-line",
        points: [{ timestamp: 1, value: 90000 }],
        color: "#22c55e",
        visible: true,
        visibilityTf: "all",
      },
    ]);

    function MultiLotConsumer() {
      const store = useChartStore();
      return (
        <div>
          <span data-testid="strict-draw-count">{store.drawings.length}</span>
          <span data-testid="lock-rails">{String(store.lockTerminalRails)}</span>
          <span data-testid="lot-count">{store.portfolioEntries.length}</span>
          <button
            data-testid="add-lot-1"
            onClick={() => store.addPortfolioEntry({ symbol: "BTCUSDT", qty: 0.5, buyPrice: 80000 })}
          />
          <button
            data-testid="add-lot-2"
            onClick={() => store.addPortfolioEntry({ symbol: "BTCUSDT", qty: 0.5, buyPrice: 90000 })}
          />
        </div>
      );
    }

    const { getByTestId } = render(
      <React.StrictMode>
        <TestWrapper>
          <MultiLotConsumer />
        </TestWrapper>
      </React.StrictMode>
    );

    expect(getByTestId("lock-rails").textContent).toBe("true");
    // Multi-lot: adding BTCUSDT twice keeps both separate buy lots
    fireEvent.click(getByTestId("add-lot-1"));
    fireEvent.click(getByTestId("add-lot-2"));
    expect(getByTestId("lot-count").textContent).toBe("2");
    expect(JSON.parse(storeMap["mersadx:drawings:BTCUSDT:all"] ?? "[]")).toHaveLength(1);
  });

  it("supports script tool point-picking state, single-point repick, 8-pane layout modes, and live chart snapshot replacement", () => {
    function Phase5Consumer() {
      const store = useChartStore();
      return (
        <div>
          <span data-testid="layout">{store.splitLayout}</span>
          <span data-testid="active-script-tool">{store.activeScriptToolId ?? "none"}</span>
          <span data-testid="active-point-key">{store.activeScriptPointKey ?? "none"}</span>
          <span data-testid="script-count">{store.customScripts.length}</span>
          <span data-testid="ind-count">{store.activeIndicators.length}</span>
          <button data-testid="set-4x2" onClick={() => store.setSplitLayout("4x2")} />
          <button
            data-testid="add-script-tool"
            onClick={() =>
              store.addCustomScriptToChart({
                title: "Fib Anchors",
                overlay: false,
                source: 'tool "Fib Anchors" overlay\ninput a = point "Start"',
                language: "mersadscript",
                inputs: { a: 0 },
                inputDefs: [{ key: "a", label: "Start", default: 0, kind: "point" }],
                result: { series: [], markers: [], alerts: [] },
              })
            }
          />
          <button
            data-testid="repick-point-a"
            onClick={() => store.setActiveScriptToolId(store.customScripts[0]?.id ?? null, "a")}
          />
          <button data-testid="pick-builtin-tool" onClick={() => store.setSelectedTool("trendline")} />
          <button
            data-testid="apply-live"
            onClick={() =>
              store.applyLiveChartSnapshot({
                activeIndicators: [
                  { id: "live-ind-1", defId: "ema", params: { period: 20 }, visible: true, panel: "price" },
                ],
              })
            }
          />
        </div>
      );
    }

    const { getByTestId } = render(
      <TestWrapper>
        <Phase5Consumer />
      </TestWrapper>
    );

    fireEvent.click(getByTestId("set-4x2"));
    // Guests are capped to the free-tier pane limit, so an 8-pane layout is refused.
    expect(getByTestId("layout").textContent).toBe("1x1");

    fireEvent.click(getByTestId("add-script-tool"));
    expect(getByTestId("script-count").textContent).toBe("1");
    expect(getByTestId("active-script-tool").textContent).not.toBe("none");

    fireEvent.click(getByTestId("repick-point-a"));
    expect(getByTestId("active-point-key").textContent).toBe("a");

    fireEvent.click(getByTestId("pick-builtin-tool"));
    expect(getByTestId("active-script-tool").textContent).toBe("none");
    expect(getByTestId("active-point-key").textContent).toBe("none");

    fireEvent.click(getByTestId("apply-live"));
    expect(getByTestId("ind-count").textContent).toBe("1");
  });
});
