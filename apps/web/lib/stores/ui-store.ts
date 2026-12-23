"use client";

import { create } from "zustand";

export type AuthModalMode = "signin" | "signup";

export type RightRailSide = "end" | "start";

export const RIGHT_RAIL_MIN_WIDTH = 220;
export const RIGHT_RAIL_MAX_WIDTH = 480;
export const RIGHT_RAIL_DEFAULT_WIDTH = 276;

export const BOTTOM_DOCK_MIN_HEIGHT = 180;
export const BOTTOM_DOCK_MAX_HEIGHT = 460;
export const BOTTOM_DOCK_DEFAULT_HEIGHT = 258;

export const DOCK_LAYOUT_STORAGE_KEY = "mersadx:dockLayout:v1";

export function clampRightRailWidth(w: number): number {
  if (!Number.isFinite(w)) return RIGHT_RAIL_DEFAULT_WIDTH;
  return Math.round(Math.min(RIGHT_RAIL_MAX_WIDTH, Math.max(RIGHT_RAIL_MIN_WIDTH, w)));
}

export function clampBottomDockHeight(h: number): number {
  if (!Number.isFinite(h)) return BOTTOM_DOCK_DEFAULT_HEIGHT;
  return Math.round(Math.min(BOTTOM_DOCK_MAX_HEIGHT, Math.max(BOTTOM_DOCK_MIN_HEIGHT, h)));
}

export interface DockLayoutSnapshot {
  rightRailWidth: number;
  rightRailCollapsed: boolean;
  rightRailSide: RightRailSide;
  bottomDockHeight: number;
}

const DEFAULT_DOCK_LAYOUT: DockLayoutSnapshot = {
  rightRailWidth: RIGHT_RAIL_DEFAULT_WIDTH,
  rightRailCollapsed: false,
  rightRailSide: "end",
  bottomDockHeight: BOTTOM_DOCK_DEFAULT_HEIGHT,
};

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

  // Modular side/bottom panel docking & resizing (G-12, hydrated in useEffect only)
  rightRailWidth: number;
  rightRailCollapsed: boolean;
  rightRailSide: RightRailSide;
  bottomDockHeight: number;
  dockLayoutHydrated: boolean;
  setRightRailWidth: (w: number) => void;
  setRightRailCollapsed: (c: boolean) => void;
  setRightRailSide: (s: RightRailSide) => void;
  toggleRightRailSide: () => void;
  setBottomDockHeight: (h: number) => void;
  hydrateDockLayout: () => void;
  persistDockLayout: () => void;
  resetDockLayout: () => void;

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
  ...DEFAULT_DOCK_LAYOUT,
  dockLayoutHydrated: false,
};

function writeDockLayoutToStorage(snapshot: DockLayoutSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DOCK_LAYOUT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota / restricted storage errors
  }
}

/**
 * First focused Zustand slice extracted from ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useUIStore((s) => s.symbolSearchOpen)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and setter for backwards compatibility.
 */
export const useUIStore = create<UIStoreState>((set, get) => ({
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

  setRightRailWidth: (w) => set({ rightRailWidth: clampRightRailWidth(w) }),
  setRightRailCollapsed: (c) => set({ rightRailCollapsed: Boolean(c) }),
  setRightRailSide: (s) => set({ rightRailSide: s === "start" ? "start" : "end" }),
  toggleRightRailSide: () =>
    set((state) => ({
      rightRailSide: state.rightRailSide === "end" ? "start" : "end",
    })),
  setBottomDockHeight: (h) => set({ bottomDockHeight: clampBottomDockHeight(h) }),
  hydrateDockLayout: () => {
    if (typeof window === "undefined") {
      set({ ...DEFAULT_DOCK_LAYOUT, dockLayoutHydrated: true });
      return;
    }
    try {
      const raw = window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY);
      if (!raw) {
        set({ ...DEFAULT_DOCK_LAYOUT, dockLayoutHydrated: true });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<Record<keyof DockLayoutSnapshot, unknown>>;
      if (!parsed || typeof parsed !== "object") {
        set({ ...DEFAULT_DOCK_LAYOUT, dockLayoutHydrated: true });
        return;
      }
      const width =
        typeof parsed.rightRailWidth === "number"
          ? clampRightRailWidth(parsed.rightRailWidth)
          : RIGHT_RAIL_DEFAULT_WIDTH;
      const collapsed =
        typeof parsed.rightRailCollapsed === "boolean"
          ? parsed.rightRailCollapsed
          : false;
      const side: RightRailSide =
        parsed.rightRailSide === "start" ? "start" : "end";
      const bottomHeight =
        typeof parsed.bottomDockHeight === "number"
          ? clampBottomDockHeight(parsed.bottomDockHeight)
          : BOTTOM_DOCK_DEFAULT_HEIGHT;
      set({
        rightRailWidth: width,
        rightRailCollapsed: collapsed,
        rightRailSide: side,
        bottomDockHeight: bottomHeight,
        dockLayoutHydrated: true,
      });
    } catch {
      set({ ...DEFAULT_DOCK_LAYOUT, dockLayoutHydrated: true });
    }
  },
  persistDockLayout: () => {
    const s = get();
    writeDockLayoutToStorage({
      rightRailWidth: s.rightRailWidth,
      rightRailCollapsed: s.rightRailCollapsed,
      rightRailSide: s.rightRailSide,
      bottomDockHeight: s.bottomDockHeight,
    });
  },
  resetDockLayout: () => {
    set({ ...DEFAULT_DOCK_LAYOUT });
    writeDockLayoutToStorage({ ...DEFAULT_DOCK_LAYOUT });
  },

  resetUI: () => set({ ...INITIAL_UI_STATE }),
}));
