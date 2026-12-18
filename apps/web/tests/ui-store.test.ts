import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useUIStore } from "@/lib/stores/ui-store";
import { CURATED_ASSETS, CRYPTO_INDEX_SYMBOLS, getCuratedAssets } from "@mersadx/shared";

describe("useUIStore (Zustand slice)", () => {
  beforeEach(() => {
    useUIStore.getState().resetUI();
  });

  it("initializes all modal and mobile sheet flags to closed defaults", () => {
    const s = useUIStore.getState();
    expect(s.indicatorsModalOpen).toBe(false);
    expect(s.symbolSearchOpen).toBe(false);
    expect(s.symbolSearchPrefill).toBe("");
    expect(s.authModalOpen).toBe(false);
    expect(s.authModalMode).toBe("signin");
    expect(s.shortcutsModalOpen).toBe(false);
    expect(s.scriptEditorOpen).toBe(false);
    expect(s.alertsModalOpen).toBe(false);
    expect(s.profileModalOpen).toBe(false);
    expect(s.drawingPropertiesModalOpen).toBe(false);
    expect(s.mobileWatchlistOpen).toBe(false);
    expect(s.mobileDrawSheetOpen).toBe(false);
    expect(s.mobileDateRangeOpen).toBe(false);
  });

  it("updates authModalMode only when provided and keeps it on close", () => {
    const { result } = renderHook(() => useUIStore());
    act(() => result.current.setAuthModalOpen(true, "signup"));
    expect(result.current.authModalOpen).toBe(true);
    expect(result.current.authModalMode).toBe("signup");

    act(() => result.current.setAuthModalOpen(false));
    expect(result.current.authModalOpen).toBe(false);
    expect(result.current.authModalMode).toBe("signup");
  });

  it("updates modals and mobile sheets independently and resets cleanly", () => {
    const { result } = renderHook(() => useUIStore());
    act(() => {
      result.current.setIndicatorsModalOpen(true);
      result.current.setSymbolSearchOpen(true);
      result.current.setSymbolSearchPrefill("BTC");
      result.current.setShortcutsModalOpen(true);
      result.current.setScriptEditorOpen(true);
      result.current.setAlertsModalOpen(true);
      result.current.setProfileModalOpen(true);
      result.current.setDrawingPropertiesModalOpen(true);
      result.current.setMobileWatchlistOpen(true);
      result.current.setMobileDrawSheetOpen(true);
      result.current.setMobileDateRangeOpen(true);
    });
    expect(result.current.symbolSearchPrefill).toBe("BTC");
    expect(result.current.mobileDateRangeOpen).toBe(true);
    expect(result.current.scriptEditorOpen).toBe(true);

    act(() => result.current.resetUI());
    expect(result.current.indicatorsModalOpen).toBe(false);
    expect(result.current.symbolSearchPrefill).toBe("");
    expect(result.current.mobileWatchlistOpen).toBe(false);
  });
});

describe("shared curated-assets.json catalog", () => {
  it("loads every asset class and crypto index symbol consistently", () => {
    expect(CURATED_ASSETS.crypto.length).toBe(10);
    expect(getCuratedAssets("forex").length).toBe(20);
    expect(getCuratedAssets("us").length).toBe(28);
    expect(getCuratedAssets("metals").length).toBe(8);
    expect(getCuratedAssets("indices").length).toBe(19);
    expect(getCuratedAssets("egx").length).toBe(24);
    expect(getCuratedAssets("tadawul").length).toBe(24);
    expect(CRYPTO_INDEX_SYMBOLS.has("BTC.D")).toBe(true);
    expect(CRYPTO_INDEX_SYMBOLS.has("TOTAL3")).toBe(true);
    expect(CRYPTO_INDEX_SYMBOLS.size).toBe(8);
  });
});
