import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: [{ symbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 1.5, quoteVolume: 1000000 }],
    loading: false,
  }),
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

import { calcOrderSizing } from "@/lib/paper-trading";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { PaperTradingPanel } from "@/components/chart/PaperTradingPanel";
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

describe("Phase B1 — G-08 Unified Smart Order Ticket Sizing", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("mersadx:locale", "en");
    useMarketStore.getState().setSymbol("BTCUSDT");
    usePaperStore.getState().resetPaper();
    usePaperStore.getState().setPaperTerminalOpen(true);
    usePaperStore.getState().setPaperTerminalTab("order");
  });

  describe("calcOrderSizing — all 4 modes + legacy aliases", () => {
    it("calculates units mode with leveraged requiredMargin, risk $, and R:R", () => {
      const res = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        sl: 95,
        tp: 115,
        side: "buy",
        sizingMode: "units",
        units: 20,
        leverage: 5,
      });
      expect(res.valid).toBe(true);
      expect(res.qty).toBe(20);
      expect(res.orderValue).toBe(2000);
      expect(res.requiredMargin).toBe(400);
      expect(res.riskDollars).toBe(100);
      expect(res.expectedProfit).toBe(300);
      expect(res.rr).toBeCloseTo(3, 6);
    });

    it("calculates cash_value mode ($2,500 notional at $100 -> qty 25)", () => {
      const res = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        sl: 98,
        side: "buy",
        sizingMode: "cash_value",
        cashValue: 2500,
        leverage: 2,
      });
      expect(res.valid).toBe(true);
      expect(res.qty).toBe(25);
      expect(res.orderValue).toBe(2500);
      expect(res.requiredMargin).toBe(1250);
      expect(res.riskDollars).toBe(50);
    });

    it("calculates equity_pct mode using equity (incl. unrealized PnL) and leverage", () => {
      const res = calcOrderSizing({
        balance: 10000,
        equity: 12000,
        entryPrice: 100,
        side: "buy",
        sizingMode: "equity_pct",
        equityPct: 50,
        leverage: 2,
      });
      expect(res.valid).toBe(true);
      expect(res.requiredMargin).toBeCloseTo(6000, 6);
      expect(res.orderValue).toBeCloseTo(12000, 6);
      expect(res.qty).toBeCloseTo(120, 6);
    });

    it("calculates cash_at_risk mode and strictly rejects missing or wrong-side SL", () => {
      const valid = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        sl: 97,
        tp: 109,
        side: "buy",
        sizingMode: "cash_at_risk",
        cashAtRisk: 150,
      });
      expect(valid.valid).toBe(true);
      expect(valid.qty).toBeCloseTo(50, 6);
      expect(valid.riskDollars).toBeCloseTo(150, 6);
      expect(valid.rr).toBeCloseTo(3, 6);

      const missingSl = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        side: "buy",
        sizingMode: "cash_at_risk",
        cashAtRisk: 150,
      });
      expect(missingSl.valid).toBe(false);
      expect(missingSl.qty).toBe(0);
      expect(missingSl.validationError).toBe("SL_REQUIRED_FOR_RISK_SIZING");

      const wrongSideSl = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        sl: 105,
        side: "buy",
        sizingMode: "cash_at_risk",
        cashAtRisk: 150,
      });
      expect(wrongSideSl.valid).toBe(false);
      expect(wrongSideSl.qty).toBe(0);
      expect(wrongSideSl.validationError).toBe("SL_REQUIRED_FOR_RISK_SIZING");
    });

    it("preserves legacy risk_pct and fixed_qty aliases identically", () => {
      const rPct = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        sl: 95,
        tp: 110,
        side: "buy",
        sizingMode: "risk_pct",
        riskPct: 1,
        fixedQty: 0,
      });
      expect(rPct.valid).toBe(true);
      expect(rPct.qty).toBeCloseTo(20, 6);
      expect(rPct.riskDollars).toBeCloseTo(100, 6);

      const fQty = calcOrderSizing({
        balance: 10000,
        entryPrice: 100,
        side: "buy",
        sizingMode: "fixed_qty",
        riskPct: 1,
        fixedQty: 7,
      });
      expect(fQty.valid).toBe(true);
      expect(fQty.qty).toBe(7);
      expect(fQty.orderValue).toBe(700);
    });
  });

  describe("PaperTradingPanel sizing UI", () => {
    it("switches across all 4 modes, applies preset chips, and disables submit when cash_at_risk lacks SL", () => {
      render(
        <Wrapper>
          <PaperTradingPanel livePriceHint={100} />
        </Wrapper>
      );

      // Default mode is equity_pct; switch to 50% preset
      const eqTab = screen.getByTestId("sizing-mode-equity_pct");
      expect(eqTab.getAttribute("aria-selected")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "50%" }));
      expect((screen.getByTestId("sizing-input-equity_pct") as HTMLInputElement).value).toBe("50");

      // Switch to cash_value and click 25% preset -> fills $2500
      fireEvent.click(screen.getByTestId("sizing-mode-cash_value"));
      fireEvent.click(screen.getByRole("button", { name: "25%" }));
      expect((screen.getByTestId("sizing-input-cash_value") as HTMLInputElement).value).toBe("2500");

      // Switch to units and click 5 preset
      fireEvent.click(screen.getByTestId("sizing-mode-units"));
      fireEvent.click(screen.getByRole("button", { name: "5" }));
      expect((screen.getByTestId("sizing-input-units") as HTMLInputElement).value).toBe("5");

      // Switch to cash_at_risk and clear Stop Loss -> inline SL alert shown & submit disabled
      fireEvent.click(screen.getByTestId("sizing-mode-cash_at_risk"));
      fireEvent.click(screen.getByRole("button", { name: "1%" }));
      expect((screen.getByTestId("sizing-input-cash_at_risk") as HTMLInputElement).value).toBe("100");

      const slInput = screen.getByLabelText("Stop Loss") as HTMLInputElement;
      fireEvent.change(slInput, { target: { value: "" } });

      expect(screen.getByTestId("sizing-sl-warning")).toBeTruthy();
      const submitBtn = screen.getByTestId("paper-submit-order") as HTMLButtonElement;
      expect(submitBtn.disabled).toBe(true);

      // Re-entering a valid Stop Loss clears warning and re-enables submit
      fireEvent.change(slInput, { target: { value: "95" } });
      expect(screen.queryByTestId("sizing-sl-warning")).toBeNull();
      expect(submitBtn.disabled).toBe(false);
    });
  });
});
