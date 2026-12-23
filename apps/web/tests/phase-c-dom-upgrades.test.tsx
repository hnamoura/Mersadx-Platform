import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import {
  MAX_DOM_SNAPSHOTS,
  DomHeatmapRingBuffer,
  buildDomSnapshot,
  computeDomImbalance,
  detectWhaleWalls,
} from "@/lib/dom-analytics";
import {
  CRYPTO_ONLY_BADGE_AR,
  CRYPTO_ONLY_BADGE_EN,
} from "@/lib/orderflow-types";
import { LocaleProvider } from "@/lib/locale";
import { ChartProvider } from "@/lib/store";
import { ToastProvider } from "@/lib/toast";
import { OrderBookTape } from "@/components/chart/OrderBookTape";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
  }
}

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <ToastProvider>
        <ChartProvider>{children}</ChartProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

describe("Phase C Slice C1 — Live L2 DOM Upgrades (G-06)", () => {
  const originalFetch = globalThis.fetch;
  const originalWS = globalThis.WebSocket;

  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.WebSocket = originalWS;
    vi.restoreAllMocks();
  });

  it("computeDomImbalance handles normal books and empty edge case accurately", () => {
    const balanced = computeDomImbalance(
      [[100, 10]],
      [[101, 10]]
    );
    expect(balanced.bidPct).toBeCloseTo(50);
    expect(balanced.askPct).toBeCloseTo(50);
    expect(balanced.imbalanceRatio).toBeCloseTo(0);

    const bidHeavy = computeDomImbalance(
      [[100, 30], [99, 30]],
      [[101, 20]]
    );
    expect(bidHeavy.totalBidQty).toBe(60);
    expect(bidHeavy.totalAskQty).toBe(20);
    expect(bidHeavy.bidPct).toBeCloseTo(75);
    expect(bidHeavy.askPct).toBeCloseTo(25);
    expect(bidHeavy.imbalanceRatio).toBeCloseTo(0.5);

    const empty = computeDomImbalance([], []);
    expect(empty.bidPct).toBe(50);
    expect(empty.askPct).toBe(50);
    expect(empty.imbalanceRatio).toBe(0);
  });

  it("detectWhaleWalls flags levels exceeding median * multiplier and $10k notional floor", () => {
    const levels = [
      { price: 50000, qty: 0.1, total: 0.1 },   // $5k
      { price: 49990, qty: 0.1, total: 0.2 },   // $4.99k
      { price: 49980, qty: 0.1, total: 0.3 },   // $4.99k
      { price: 49970, qty: 0.6, total: 0.9 },   // $29.98k (6x median) => whale wall at 4x
      { price: 1, qty: 100, total: 100 },       // $100 notional (< $10k floor) => NOT whale
    ];
    const flagged4x = detectWhaleWalls(levels, 4, 10_000);
    expect(flagged4x[0].isWhaleWall).toBe(false);
    expect(flagged4x[3].isWhaleWall).toBe(true);
    expect(flagged4x[3].wallRatio).toBeCloseTo(6, 1);
    expect(flagged4x[4].isWhaleWall).toBe(false);

    // Raising multiplier above 6x clears the 0.6 level
    const flagged8x = detectWhaleWalls(levels, 8, 10_000);
    expect(flagged8x[3].isWhaleWall).toBe(false);
  });

  it("DomHeatmapRingBuffer enforces strict 150-snapshot cap with FIFO eviction", () => {
    expect(MAX_DOM_SNAPSHOTS).toBe(150);
    const buf = new DomHeatmapRingBuffer(150);
    for (let i = 0; i < 185; i++) {
      const snap = buildDomSnapshot(
        [[String(101 + i), "1.5"]],
        [[String(100 + i), "2.0"]],
        1000 + i
      )!;
      buf.push(snap);
    }
    expect(buf.length).toBe(150);
    expect(buf.version).toBe(185);
    const ordered = buf.getOrderedSnapshots();
    expect(ordered).toHaveLength(150);
    expect(ordered[0].timestamp).toBe(1035);
    expect(ordered[149].timestamp).toBe(1184);
  });

  it("OrderBookTape opens at most 1 WebSocket, renders imbalance gauge, whale highlight, and heatmap strip", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        asks: [
          ["65000.00", "0.2"],
          ["65010.00", "0.2"],
          ["65020.00", "2.5"], // whale wall ($162.5k, >12x median)
        ],
        bids: [
          ["64990.00", "0.5"],
          ["64980.00", "0.5"],
          ["64970.00", "0.5"],
        ],
      }),
    } as Response);

    window.localStorage.setItem("mersadx:locale", "en");
    const { container } = render(
      <Wrapper>
        <OrderBookTape symbol="BTCUSDT" compact />
      </Wrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId("dom-imbalance-gauge")).toBeTruthy();
      expect(screen.getByTestId("dom-heatmap-strip")).toBeTruthy();
      expect(container.querySelector('[data-whale-wall="true"]')).toBeTruthy();
    });

    // Strictly 1 combined WebSocket opened (reuses depth20@100ms + aggTrade)
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toContain("@depth20@100ms");
    expect(MockWebSocket.instances[0].url).toContain("@aggTrade");

    // Push a live WS depth20 frame updating imbalance to bid-heavy
    act(() => {
      MockWebSocket.instances[0].onmessage?.({
        data: JSON.stringify({
          stream: "btcusdt@depth20@100ms",
          data: {
            asks: [["65000.00", "1.0"]],
            bids: [["64990.00", "3.0"]],
          },
        }),
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("dom-imbalance-gauge").textContent).toContain("75%");
    });
  });

  it("OrderBookTape renders canonical bilingual Crypto-Only badge on non-crypto symbols", () => {
    window.localStorage.setItem("mersadx:locale", "en");
    const enView = render(
      <Wrapper>
        <OrderBookTape symbol="AAPL" compact />
      </Wrapper>
    );
    expect(screen.getByTestId("dom-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_EN
    );
    expect(MockWebSocket.instances).toHaveLength(0);
    enView.unmount();

    window.localStorage.setItem("mersadx:locale", "ar");
    render(
      <Wrapper>
        <OrderBookTape symbol="EURUSD=X" compact />
      </Wrapper>
    );
    expect(screen.getByTestId("dom-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_AR
    );
    expect(MockWebSocket.instances).toHaveLength(0);
  });
});
