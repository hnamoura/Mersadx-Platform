import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePaperStore } from "@/lib/stores/paper-store";
import type { PaperOrder } from "@/lib/paper-trading";

const sampleOrder: PaperOrder = {
  id: "po-1",
  symbol: "BTCUSDT",
  side: "buy",
  orderType: "market",
  qty: 0.1,
  entryPrice: 80000,
  leverage: 2,
  commissionPaid: 0,
  spreadBps: 0,
  slippageBps: 0,
  status: "open",
  createdAt: 1700000000000,
};

describe("usePaperStore (Zustand slice)", () => {
  beforeEach(() => {
    usePaperStore.getState().resetPaper();
  });

  it("initializes with expected defaults", () => {
    const s = usePaperStore.getState();
    expect(s.paperTerminalOpen).toBe(false);
    expect(s.paperTerminalTab).toBe("order");
    expect(s.quickTradeVisible).toBe(false);
    expect(s.paperAccount).toEqual({ balance: 10000, initialBalance: 10000 });
    expect(s.paperOrders).toEqual([]);
    expect(s.paperLeverage).toBe(1);
    expect(s.paperCommissionPct).toBe(0);
    expect(s.paperSpreadBps).toBe(0);
    expect(s.paperSlippageBps).toBe(0);
  });

  it("updates paper terminal UI flags and active tab", () => {
    const { result } = renderHook(() => usePaperStore());
    act(() => {
      result.current.setPaperTerminalOpen(true);
      result.current.setPaperTerminalTab("open");
      result.current.setQuickTradeVisible(true);
    });
    expect(result.current.paperTerminalOpen).toBe(true);
    expect(result.current.paperTerminalTab).toBe("open");
    expect(result.current.quickTradeVisible).toBe(true);
  });

  it("clamps risk parameters, guards non-finite inputs, and mirrors into paperAccount", () => {
    const { result } = renderHook(() => usePaperStore());

    let acct;
    act(() => {
      acct = result.current.setPaperLeverage(50);
    });
    expect(result.current.paperLeverage).toBe(20);
    expect(result.current.paperAccount.leverage).toBe(20);
    expect(acct).toEqual(result.current.paperAccount);

    act(() => {
      result.current.setPaperLeverage(0);
    });
    expect(result.current.paperLeverage).toBe(1);

    act(() => {
      result.current.setPaperLeverage(Number.NaN);
    });
    expect(result.current.paperLeverage).toBe(1);

    act(() => {
      result.current.setPaperLeverage(3.7);
    });
    expect(result.current.paperLeverage).toBe(4);

    act(() => {
      result.current.setPaperCommissionPct(1.2);
      result.current.setPaperSpreadBps(150);
      result.current.setPaperSlippageBps(-5);
    });
    expect(result.current.paperCommissionPct).toBe(0.5);
    expect(result.current.paperSpreadBps).toBe(100);
    expect(result.current.paperSlippageBps).toBe(0);
    expect(result.current.paperAccount.commissionPct).toBe(0.5);
    expect(result.current.paperAccount.spreadBps).toBe(100);
    expect(result.current.paperAccount.slippageBps).toBe(0);

    act(() => {
      result.current.setPaperCommissionPct(Number.POSITIVE_INFINITY);
      result.current.setPaperSpreadBps(Number.NaN);
      result.current.setPaperSlippageBps(Number.NaN);
    });
    expect(result.current.paperCommissionPct).toBe(0);
    expect(result.current.paperSpreadBps).toBe(0);
    expect(result.current.paperSlippageBps).toBe(0);
  });

  it("keeps synchronous getState() consistent across chained updates and resets cleanly", () => {
    usePaperStore.getState().setPaperOrders([sampleOrder]);
    usePaperStore.getState().setPaperAccount({ balance: 9500, initialBalance: 10000 });
    expect(usePaperStore.getState().paperOrders).toHaveLength(1);
    expect(usePaperStore.getState().paperAccount.balance).toBe(9500);

    // Chained reads/writes in the same tick see latest values without stale closures
    const nextAcct = usePaperStore.getState().setPaperLeverage(5);
    expect(nextAcct.balance).toBe(9500);
    expect(nextAcct.leverage).toBe(5);
    expect(usePaperStore.getState().paperAccount).toEqual(nextAcct);

    // resetPaperAccount enforces min balance of 100 and clears orders
    const lowReset = usePaperStore.getState().resetPaperAccount(10);
    expect(lowReset).toEqual({ balance: 100, initialBalance: 100 });
    expect(usePaperStore.getState().paperOrders).toEqual([]);

    const defaultReset = usePaperStore.getState().resetPaperAccount(Number.NaN);
    expect(defaultReset).toEqual({ balance: 10000, initialBalance: 10000 });

    // resetPaper restores UI flags and risk parameters too
    usePaperStore.getState().setPaperTerminalOpen(true);
    usePaperStore.getState().setPaperTerminalTab("history");
    usePaperStore.getState().resetPaper();
    expect(usePaperStore.getState().paperTerminalOpen).toBe(false);
    expect(usePaperStore.getState().paperTerminalTab).toBe("order");
    expect(usePaperStore.getState().paperLeverage).toBe(1);
  });
});
