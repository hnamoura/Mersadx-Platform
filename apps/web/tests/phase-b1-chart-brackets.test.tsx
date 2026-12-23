import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockNowMs = Date.UTC(2026, 11, 20, 12, 0, 0);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: vi.fn(async () => ({
      klines: [
        { openTime: mockNowMs - 3_600_000, open: 63500, high: 64200, low: 63400, close: 64000, volume: 1000 },
        { openTime: mockNowMs, open: 64000, high: 64800, low: 63900, close: 64600, volume: 1200 },
      ],
      source: "Mock",
      delayed: false,
      supportsWs: false,
    })),
    fetchUnifiedQuote: vi.fn(async () => null),
    fetchMarketCalendar: vi.fn(async () => []),
  };
});

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

const mockChartInstance = {
  setLocale: vi.fn(),
  setTimezone: vi.fn(),
  setStyles: vi.fn(),
  setSymbol: vi.fn(),
  setPeriod: vi.fn(),
  setFormatter: vi.fn(),
  setDecimalFold: vi.fn(),
  setThousandsSeparator: vi.fn(),
  setBarSpace: vi.fn(),
  setPaneOptions: vi.fn(),
  resetData: vi.fn(),
  setDataLoader: vi.fn((loader: { getBars?: (params: any) => void }) => {
    void Promise.resolve().then(() => {
      loader?.getBars?.({ type: "init", callback: () => {} });
    });
  }),
  setLayoutOptions: vi.fn(),
  overrideYAxis: vi.fn(),
  resize: vi.fn(),
  subscribeAction: vi.fn(),
  unsubscribeAction: vi.fn(),
  createIndicator: vi.fn(() => "ind-1"),
  overrideIndicator: vi.fn(),
  removeIndicator: vi.fn(),
  createOverlay: vi.fn(() => "ov-1"),
  overrideOverlay: vi.fn(),
  removeOverlay: vi.fn(),
  getDataList: vi.fn(() => []),
  getVisibleRange: vi.fn(() => ({ from: 0, to: 10 })),
  getBarSpace: vi.fn(() => 10),
  getSize: vi.fn(() => ({ width: 900, height: 460 })),
  getDom: vi.fn(() => null),
  getConvertPictureUrl: vi.fn(() => "data:image/png;base64,abc"),
  convertToPixel: vi.fn(() => [{ x: 400, y: 180 }]),
  // Maps y=100 -> 66000 (above Long entry 64000), y=250 -> 63000 (below Long entry 64000)
  convertFromPixel: vi.fn((pts: Array<{ x?: number; y?: number }>) => {
    const py = pts?.[0]?.y ?? 200;
    return [{ value: 68000 - py * 20, timestamp: mockNowMs, dataIndex: 1 }];
  }),
  scrollToRealTime: vi.fn(),
  zoomAtCoordinate: vi.fn(),
  scrollByDistance: vi.fn(),
  scrollToTimestamp: vi.fn(),
  setOffsetRightDistance: vi.fn(),
  setLeftMinVisibleBarCount: vi.fn(),
  setRightMinVisibleBarCount: vi.fn(),
};

vi.mock("klinecharts", () => ({
  init: vi.fn(() => mockChartInstance),
  dispose: vi.fn(),
  registerLocale: vi.fn(),
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn(),
  registerFigure: vi.fn(),
}));

import {
  validateBracketPrice,
  computeBracketDragPreview,
  canMoveToBreakEven,
} from "@/lib/chart-order-brackets";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { useMarketStore } from "@/lib/stores/market-store";
import { usePaperStore } from "@/lib/stores/paper-store";

function Wrapper({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ToastProvider>
          <ChartProvider>{children}</ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase B1 — G-07 Chart Order Brackets", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("mersadx:locale", "en");
    useMarketStore.getState().setSymbol("BTCUSDT");
    usePaperStore.getState().resetPaper();
    vi.clearAllMocks();
  });

  describe("validateBracketPrice", () => {
    it("enforces strict Long geometry (TP > Entry > SL > 0)", () => {
      expect(validateBracketPrice("buy", "tp", 100, 110).valid).toBe(true);
      expect(validateBracketPrice("buy", "tp", 100, 100).valid).toBe(false);
      expect(validateBracketPrice("buy", "tp", 100, 95)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "TP_WRONG_SIDE" })
      );

      expect(validateBracketPrice("buy", "sl", 100, 95).valid).toBe(true);
      expect(validateBracketPrice("buy", "sl", 100, 100).valid).toBe(false);
      expect(validateBracketPrice("buy", "sl", 100, 105)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "SL_WRONG_SIDE" })
      );
      expect(validateBracketPrice("buy", "sl", 100, 0)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "NON_POSITIVE" })
      );
    });

    it("enforces strict Short geometry (SL > Entry > TP > 0)", () => {
      expect(validateBracketPrice("sell", "tp", 100, 90).valid).toBe(true);
      expect(validateBracketPrice("sell", "tp", 100, 105)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "TP_WRONG_SIDE" })
      );

      expect(validateBracketPrice("sell", "sl", 100, 105).valid).toBe(true);
      expect(validateBracketPrice("sell", "sl", 100, 95)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "SL_WRONG_SIDE" })
      );
      expect(validateBracketPrice("sell", "tp", 100, -10)).toEqual(
        expect.objectContaining({ valid: false, reasonCode: "NON_POSITIVE" })
      );
    });
  });

  describe("computeBracketDragPreview", () => {
    it("computes exact projected $, %, and R for valid Long TP & SL drags", () => {
      const tpPreview = computeBracketDragPreview({
        side: "buy",
        kind: "tp",
        entryPrice: 100,
        targetPrice: 112,
        qty: 5,
        existingSl: 96,
      });
      expect(tpPreview.valid).toBe(true);
      expect(tpPreview.projectedPnlDollars).toBeCloseTo(60, 6);
      expect(tpPreview.projectedPnlPct).toBeCloseTo(12, 6);
      expect(tpPreview.projectedR).toBeCloseTo(3, 6);

      const slPreview = computeBracketDragPreview({
        side: "buy",
        kind: "sl",
        entryPrice: 100,
        targetPrice: 96,
        qty: 5,
      });
      expect(slPreview.valid).toBe(true);
      expect(slPreview.projectedPnlDollars).toBeCloseTo(-20, 6);
      expect(slPreview.projectedPnlPct).toBeCloseTo(-4, 6);
      expect(slPreview.projectedR).toBe(-1);
    });

    it("returns null projectedR when TP has no existing SL and flags invalid side drags", () => {
      const noSl = computeBracketDragPreview({
        side: "sell",
        kind: "tp",
        entryPrice: 200,
        targetPrice: 180,
        qty: 2,
      });
      expect(noSl.valid).toBe(true);
      expect(noSl.projectedPnlDollars).toBeCloseTo(40, 6);
      expect(noSl.projectedR).toBeNull();

      const invalid = computeBracketDragPreview({
        side: "buy",
        kind: "tp",
        entryPrice: 100,
        targetPrice: 90,
        qty: 2,
      });
      expect(invalid.valid).toBe(false);
      expect(invalid.reasonEn).toBeTruthy();
      expect(invalid.reasonAr).toBeTruthy();
    });
  });

  describe("canMoveToBreakEven", () => {
    it("disables BE for pending orders, losing positions, and orders already at/past BE", () => {
      expect(
        canMoveToBreakEven({ status: "pending", side: "buy", entryPrice: 100 }, 105).enabled
      ).toBe(false);
      expect(
        canMoveToBreakEven({ status: "open", side: "buy", entryPrice: 100, sl: 95 }, 99).enabled
      ).toBe(false);
      expect(
        canMoveToBreakEven({ status: "open", side: "buy", entryPrice: 100, sl: 100 }, 105).enabled
      ).toBe(false);
      expect(
        canMoveToBreakEven({ status: "open", side: "sell", entryPrice: 100, sl: 99 }, 95).enabled
      ).toBe(false);
      expect(
        canMoveToBreakEven({ status: "open", side: "sell", entryPrice: 100, sl: 105 }, 101).enabled
      ).toBe(false);
    });

    it("enables BE when position is in profit and SL is behind entry", () => {
      expect(
        canMoveToBreakEven({ status: "open", side: "buy", entryPrice: 100, sl: 95 }, 105).enabled
      ).toBe(true);
      expect(
        canMoveToBreakEven({ status: "open", side: "buy", entryPrice: 100 }, 102).enabled
      ).toBe(true);
      expect(
        canMoveToBreakEven({ status: "open", side: "sell", entryPrice: 100, sl: 105 }, 95).enabled
      ).toBe(true);
    });
  });

  describe("KLineChartAdapter bracket overlay & pills", () => {
    it("renders +TP, +SL, [BE], [Rev], [×]; rejects invalid TP drag and commits valid TP drag", async () => {
      usePaperStore.getState().setPaperOrders([
        {
          id: "ord-b1-1",
          symbol: "BTCUSDT",
          side: "buy",
          orderType: "market",
          qty: 0.5,
          entryPrice: 64000,
          status: "open",
          createdAt: mockNowMs - 60_000,
        },
      ]);

      render(
        <Wrapper>
          <div style={{ width: 900, height: 500 }}>
            <KLineChartAdapter symbol="BTCUSDT" interval="1h" chartType="candles" isPrimary />
          </div>
        </Wrapper>
      );

      const handles = await screen.findByTestId("position-bracket-handles");
      expect(handles).toBeTruthy();

      // Zero backdrop-filter class over live canvas
      expect(handles.className).not.toContain("glass-bar");
      expect(handles.className).not.toContain("glass-floating");
      expect(handles.className).not.toContain("backdrop-blur");

      const tpHandle = screen.getByLabelText("Drag to create TP");
      const bePill = screen.getByTestId("order-pill-be-ord-b1-1") as HTMLButtonElement;
      const revPill = screen.getByTestId("order-pill-rev-ord-b1-1") as HTMLButtonElement;
      const closePill = screen.getByTestId("order-pill-close-ord-b1-1") as HTMLButtonElement;
      expect(bePill).toBeTruthy();
      expect(revPill).toBeTruthy();
      expect(closePill).toBeTruthy();

      // Invalid TP drag: clientY=250 -> 63000 (below Long entry 64000) must NOT update order
      fireEvent.pointerDown(tpHandle, { clientY: 180, pointerId: 1, button: 0, pointerType: "mouse" });
      fireEvent.pointerMove(window, { clientY: 250, pointerId: 1 });
      const invalidPreview = screen.getByTestId("bracket-drag-preview");
      expect(invalidPreview.textContent).toContain("above entry");
      fireEvent.pointerUp(window, { clientY: 250, pointerId: 1 });
      expect(usePaperStore.getState().paperOrders[0].tp).toBeUndefined();

      // Valid TP drag: clientY=100 -> 66000 (above Long entry 64000) must commit TP=66000
      fireEvent.pointerDown(tpHandle, { clientY: 180, pointerId: 2, button: 0, pointerType: "mouse" });
      fireEvent.pointerMove(window, { clientY: 100, pointerId: 2 });
      const validPreview = screen.getByTestId("bracket-drag-preview");
      expect(validPreview.textContent).toContain("+$1000.00");
      fireEvent.pointerUp(window, { clientY: 100, pointerId: 2 });
      expect(usePaperStore.getState().paperOrders[0].tp).toBe(66000);

      // Click [BE] (live bar close is 64600 > entry 64000 -> enabled)
      expect(bePill.disabled).toBe(false);
      fireEvent.click(bePill);
      expect(usePaperStore.getState().paperOrders[0].sl).toBe(64000);

      // Click [Rev] -> closes original with closeReason="reverse" and opens opposite short order
      fireEvent.click(revPill);
      const afterRev = usePaperStore.getState().paperOrders;
      const closedOrig = afterRev.find((o) => o.id === "ord-b1-1");
      const newRev = afterRev.find((o) => o.id !== "ord-b1-1");
      expect(closedOrig?.status).toBe("closed");
      expect(closedOrig?.closeReason).toBe("reverse");
      expect(newRev?.status).toBe("open");
      expect(newRev?.side).toBe("sell");

      // Click [×] on the new reversed open order -> closes with closeReason="manual"
      const revCloseBtn = await screen.findByTestId(`order-pill-close-${newRev!.id}`);
      fireEvent.click(revCloseBtn);
      const closedRev = usePaperStore.getState().paperOrders.find((o) => o.id === newRev!.id);
      expect(closedRev?.status).toBe("closed");
      expect(closedRev?.closeReason).toBe("manual");
    });
  });
});
