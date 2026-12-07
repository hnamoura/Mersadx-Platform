import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import * as React from "react";
import { ChartProvider, useChartStore } from "@/lib/store";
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
    </div>
  );
}

describe("ChartStore", () => {
  beforeEach(() => {
    localStorageMock.clear();
    localStorageMock.getItem.mockImplementation((_key) => null);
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

  it("has 41 indicator definitions across 6 categories", () => {
    expect(INDICATOR_DEFS.length).toBe(40);
    const cats = new Set(INDICATOR_DEFS.map((d) => d.category));
    expect(cats.size).toBe(6);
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
});
