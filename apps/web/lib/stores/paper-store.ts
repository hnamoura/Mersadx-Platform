"use client";

import { create } from "zustand";
import type { PaperAccount, PaperOrder } from "@/lib/paper-trading";

export type PaperTerminalTab = "order" | "open" | "pending" | "history" | "stats" | "strategy";

export interface PaperStoreState {
  paperTerminalOpen: boolean;
  paperTerminalTab: PaperTerminalTab;
  quickTradeVisible: boolean;
  paperAccount: PaperAccount;
  paperOrders: PaperOrder[];
  paperLeverage: number;
  paperCommissionPct: number;
  paperSpreadBps: number;
  paperSlippageBps: number;

  setPaperTerminalOpen: (open: boolean) => void;
  setPaperTerminalTab: (tab: PaperTerminalTab) => void;
  setQuickTradeVisible: (visible: boolean) => void;
  setPaperAccount: (account: PaperAccount) => void;
  setPaperOrders: (orders: PaperOrder[]) => void;
  setPaperLeverageState: (lev: number) => void;
  setPaperCommissionPctState: (pct: number) => void;
  setPaperSpreadBpsState: (bps: number) => void;
  setPaperSlippageBpsState: (bps: number) => void;
  setPaperLeverage: (lev: number) => PaperAccount;
  setPaperCommissionPct: (pct: number) => PaperAccount;
  setPaperSpreadBps: (bps: number) => PaperAccount;
  setPaperSlippageBps: (bps: number) => PaperAccount;
  resetPaperAccount: (initialBalance?: number) => PaperAccount;
  resetPaper: () => void;
}

function createInitialPaperState() {
  return {
    paperTerminalOpen: false,
    paperTerminalTab: "order" as PaperTerminalTab,
    quickTradeVisible: false,
    paperAccount: {
      balance: 10000,
      initialBalance: 10000,
    } as PaperAccount,
    paperOrders: [] as PaperOrder[],
    paperLeverage: 1,
    paperCommissionPct: 0,
    paperSpreadBps: 0,
    paperSlippageBps: 0,
  };
}

/**
 * Focused Zustand slice for paper trading state extracted from
 * ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `usePaperStore((s) => s.paperOrders)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 *
 * Imperative actions in ChartStoreProvider read/write synchronously through
 * `usePaperStore.getState()`, replacing the legacy ref mirrors and preventing
 * stale-closure drift across chained order mutations in the same tick.
 */
export const usePaperStore = create<PaperStoreState>((set, get) => ({
  ...createInitialPaperState(),
  setPaperTerminalOpen: (open) => set({ paperTerminalOpen: open }),
  setPaperTerminalTab: (tab) => set({ paperTerminalTab: tab }),
  setQuickTradeVisible: (visible) => set({ quickTradeVisible: visible }),
  setPaperAccount: (account) => set({ paperAccount: account }),
  setPaperOrders: (orders) => set({ paperOrders: orders }),
  setPaperLeverageState: (lev) => set({ paperLeverage: lev }),
  setPaperCommissionPctState: (pct) => set({ paperCommissionPct: pct }),
  setPaperSpreadBpsState: (bps) => set({ paperSpreadBps: bps }),
  setPaperSlippageBpsState: (bps) => set({ paperSlippageBps: bps }),
  setPaperLeverage: (lev) => {
    const raw = Number(lev);
    const clean = Number.isFinite(raw) ? Math.max(1, Math.min(20, Math.round(raw))) : 1;
    const nextAcct: PaperAccount = { ...get().paperAccount, leverage: clean };
    set({ paperLeverage: clean, paperAccount: nextAcct });
    return nextAcct;
  },
  setPaperCommissionPct: (pct) => {
    const raw = Number(pct);
    const clean = Number.isFinite(raw) ? Math.max(0, Math.min(0.5, raw)) : 0;
    const nextAcct: PaperAccount = { ...get().paperAccount, commissionPct: clean };
    set({ paperCommissionPct: clean, paperAccount: nextAcct });
    return nextAcct;
  },
  setPaperSpreadBps: (bps) => {
    const raw = Number(bps);
    const clean = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    const nextAcct: PaperAccount = { ...get().paperAccount, spreadBps: clean };
    set({ paperSpreadBps: clean, paperAccount: nextAcct });
    return nextAcct;
  },
  setPaperSlippageBps: (bps) => {
    const raw = Number(bps);
    const clean = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    const nextAcct: PaperAccount = { ...get().paperAccount, slippageBps: clean };
    set({ paperSlippageBps: clean, paperAccount: nextAcct });
    return nextAcct;
  },
  resetPaperAccount: (initialBalance = 10000) => {
    const raw = Number(initialBalance);
    const cap = Number.isFinite(raw) ? Math.max(100, raw) : 10000;
    const nextAcct: PaperAccount = { balance: cap, initialBalance: cap };
    set({ paperAccount: nextAcct, paperOrders: [] });
    return nextAcct;
  },
  resetPaper: () => set(createInitialPaperState()),
}));
