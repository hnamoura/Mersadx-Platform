"use client";

import { create } from "zustand";

export type AuthModalMode = "signin" | "signup";

export interface UIStoreState {
  // Desktop / shared modals
  indicatorsModalOpen: boolean;
  setIndicatorsModalOpen: (open: boolean) => void;
  symbolSearchOpen: boolean;
  setSymbolSearchOpen: (open: boolean) => void;
  symbolSearchPrefill: string;
  setSymbolSearchPrefill: (q: string) => void;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  setAuthModalOpen: (open: boolean, mode?: AuthModalMode) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  scriptEditorOpen: boolean;
  setScriptEditorOpen: (open: boolean) => void;
  alertsModalOpen: boolean;
  setAlertsModalOpen: (open: boolean) => void;
  profileModalOpen: boolean;
  setProfileModalOpen: (open: boolean) => void;
  drawingPropertiesModalOpen: boolean;
  setDrawingPropertiesModalOpen: (open: boolean) => void;

  // Mobile modal sheets
  mobileWatchlistOpen: boolean;
  setMobileWatchlistOpen: (open: boolean) => void;
  mobileDrawSheetOpen: boolean;
  setMobileDrawSheetOpen: (open: boolean) => void;
  mobileDateRangeOpen: boolean;
  setMobileDateRangeOpen: (open: boolean) => void;

  // Replay blind mode (G-14)
  replayBlindMode: boolean;
  setReplayBlindMode: (blind: boolean) => void;

  // Bar stats strip visibility (G-05, hydrated from localStorage in useEffect only)
  barStatsVisible: boolean;
  setBarStatsVisible: (v: boolean) => void;

  resetUI: () => void;
}

const INITIAL_UI_STATE = {
  indicatorsModalOpen: false,
  symbolSearchOpen: false,
  symbolSearchPrefill: "",
  authModalOpen: false,
  authModalMode: "signin" as AuthModalMode,
  shortcutsModalOpen: false,
  scriptEditorOpen: false,
  alertsModalOpen: false,
  profileModalOpen: false,
  drawingPropertiesModalOpen: false,
  mobileWatchlistOpen: false,
  mobileDrawSheetOpen: false,
  mobileDateRangeOpen: false,
  replayBlindMode: false,
  barStatsVisible: false,
};

/**
 * First focused Zustand slice extracted from ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useUIStore((s) => s.symbolSearchOpen)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and setter for backwards compatibility.
 */
export const useUIStore = create<UIStoreState>((set) => ({
  ...INITIAL_UI_STATE,
  setIndicatorsModalOpen: (open) => set({ indicatorsModalOpen: open }),
  setSymbolSearchOpen: (open) => set({ symbolSearchOpen: open }),
  setSymbolSearchPrefill: (q) => set({ symbolSearchPrefill: q }),
  setAuthModalOpen: (open, mode) =>
    set((state) => ({
      authModalOpen: open,
      authModalMode: mode ?? state.authModalMode,
    })),
  setShortcutsModalOpen: (open) => set({ shortcutsModalOpen: open }),
  setScriptEditorOpen: (open) => set({ scriptEditorOpen: open }),
  setAlertsModalOpen: (open) => set({ alertsModalOpen: open }),
  setProfileModalOpen: (open) => set({ profileModalOpen: open }),
  setDrawingPropertiesModalOpen: (open) => set({ drawingPropertiesModalOpen: open }),
  setMobileWatchlistOpen: (open) => set({ mobileWatchlistOpen: open }),
  setMobileDrawSheetOpen: (open) => set({ mobileDrawSheetOpen: open }),
  setMobileDateRangeOpen: (open) => set({ mobileDateRangeOpen: open }),
  setReplayBlindMode: (blind) => set({ replayBlindMode: blind }),
  setBarStatsVisible: (v) => set({ barStatsVisible: v }),
  resetUI: () => set({ ...INITIAL_UI_STATE }),
}));
