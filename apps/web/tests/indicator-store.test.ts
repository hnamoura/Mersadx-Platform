import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useIndicatorStore,
  type ActiveIndicator,
} from "@/lib/stores/indicator-store";

const emaInstance: ActiveIndicator = {
  id: "ema-1",
  defId: "ema",
  visible: true,
  panel: "price",
  params: { length: 20, color: "#7c3aed" },
  color: "#7c3aed",
};

const rsiInstance: ActiveIndicator = {
  id: "rsi-1",
  defId: "rsi",
  visible: true,
  panel: "separate",
  params: { length: 14 },
  color: "#06b6d4",
};

describe("useIndicatorStore (Zustand slice)", () => {
  beforeEach(() => {
    useIndicatorStore.getState().resetIndicators();
  });

  it("initializes with expected defaults", () => {
    const s = useIndicatorStore.getState();
    expect(s.activeIndicators).toEqual([]);
    expect(s.favoriteIndicatorIds).toEqual([]);
    expect(s.indicatorTemplates).toEqual([]);
    expect(s.indicatorView).toBe("all");
    expect(s.indicatorSource).toBe("built-in");
    expect(s.indicatorCategory).toBeNull();
    expect(s.selectedIndicator).toBeNull();
    expect(s.selectedIndicatorInstanceId).toBeNull();
  });

  it("adds, toggles, updates params/panel/color, reorders, and removes instances cleanly", () => {
    const { result } = renderHook(() => useIndicatorStore());

    act(() => {
      result.current.addIndicatorInstance(emaInstance);
      result.current.addIndicatorInstance(rsiInstance);
      result.current.toggleIndicator("ema-1");
      result.current.updateIndicatorParams("ema-1", {
        length: 50,
        ignored: undefined,
      });
      result.current.setIndicatorPanel("rsi-1", "price");
      result.current.setIndicatorColor("rsi-1", "#f59e0b");
    });

    expect(result.current.activeIndicators).toHaveLength(2);
    const ema = result.current.activeIndicators.find((i) => i.id === "ema-1")!;
    const rsi = result.current.activeIndicators.find((i) => i.id === "rsi-1")!;
    expect(ema.visible).toBe(false);
    expect(ema.params).toEqual({ length: 50, color: "#7c3aed" });
    expect("ignored" in ema.params).toBe(false);
    expect(rsi.panel).toBe("price");
    expect(rsi.color).toBe("#f59e0b");

    act(() => {
      result.current.reorderIndicator(0, 1);
    });
    expect(result.current.activeIndicators.map((i) => i.id)).toEqual(["rsi-1", "ema-1"]);

    act(() => {
      result.current.reorderIndicator(5, 0);
      result.current.reorderIndicator(0, 0);
    });
    expect(result.current.activeIndicators.map((i) => i.id)).toEqual(["rsi-1", "ema-1"]);

    act(() => {
      result.current.setSelectedIndicatorInstanceId("ema-1");
      result.current.removeIndicator("ema-1");
    });
    expect(result.current.activeIndicators.map((i) => i.id)).toEqual(["rsi-1"]);
    expect(result.current.selectedIndicatorInstanceId).toBeNull();
  });

  it("toggles favorites, saves/deletes templates with cap of 20, and resets state", () => {
    const store = useIndicatorStore.getState();

    // Saving with empty name or empty active indicators returns null
    expect(store.saveIndicatorTemplate("  ")).toBeNull();
    expect(store.saveIndicatorTemplate("Scalp")).toBeNull();

    store.toggleFavoriteIndicator("ema");
    store.toggleFavoriteIndicator("rsi");
    store.toggleFavoriteIndicator("ema");
    expect(useIndicatorStore.getState().favoriteIndicatorIds).toEqual(["rsi"]);

    store.addIndicatorInstance(emaInstance);
    const tpl = useIndicatorStore.getState().saveIndicatorTemplate("  Swing Setup  ");
    expect(tpl).not.toBeNull();
    expect(tpl?.name).toBe("Swing Setup");
    expect(tpl?.items).toEqual([
      {
        defId: "ema",
        visible: true,
        panel: "price",
        params: { length: 20, color: "#7c3aed" },
        color: "#7c3aed",
      },
    ]);
    expect(useIndicatorStore.getState().indicatorTemplates).toHaveLength(1);

    // Enforces max 20 saved templates
    for (let i = 0; i < 25; i++) {
      useIndicatorStore.getState().saveIndicatorTemplate(`Tpl ${i}`);
    }
    expect(useIndicatorStore.getState().indicatorTemplates).toHaveLength(20);
    expect(useIndicatorStore.getState().indicatorTemplates[0]?.name).toBe("Tpl 24");

    const dropId = useIndicatorStore.getState().indicatorTemplates[0]!.id;
    useIndicatorStore.getState().deleteIndicatorTemplate(dropId);
    expect(useIndicatorStore.getState().indicatorTemplates).toHaveLength(19);

    useIndicatorStore.getState().setIndicatorView("favorites");
    useIndicatorStore.getState().setIndicatorSource("my-scripts");
    useIndicatorStore.getState().setIndicatorCategory("trend");
    useIndicatorStore.getState().resetIndicators();

    const after = useIndicatorStore.getState();
    expect(after.activeIndicators).toEqual([]);
    expect(after.favoriteIndicatorIds).toEqual([]);
    expect(after.indicatorTemplates).toEqual([]);
    expect(after.indicatorView).toBe("all");
    expect(after.indicatorSource).toBe("built-in");
    expect(after.indicatorCategory).toBeNull();
  });
});
