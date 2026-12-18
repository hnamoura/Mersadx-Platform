import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_FAVORITE_DRAWING_TOOLS,
  useDrawingStore,
  type Drawing,
} from "@/lib/stores/drawing-store";

const trendline: Drawing = {
  id: "d-1",
  tool: "trendline",
  symbol: "BTCUSDT",
  points: [
    { timestamp: 1_700_000_000_000, value: 100 },
    { timestamp: 1_700_000_060_000, value: 120 },
  ],
  color: "#7c3aed",
  visible: true,
  lineWidth: 2,
  lineStyle: "solid",
};

const hline: Drawing = {
  id: "d-2",
  tool: "horizontal-line",
  symbol: "BTCUSDT",
  points: [{ timestamp: 1_700_000_000_000, value: 110 }],
  color: "#22c55e",
  visible: true,
};

describe("useDrawingStore", () => {
  beforeEach(() => {
    useDrawingStore.getState().resetDrawings();
  });

  it("initializes with clean defaults", () => {
    const state = useDrawingStore.getState();
    expect(state.drawings).toEqual([]);
    expect(state.drawingsVisible).toBe(true);
    expect(state.allDrawingsLocked).toBe(false);
    expect(state.favoriteDrawingTools).toEqual(DEFAULT_FAVORITE_DRAWING_TOOLS);
    expect(state.favoritesBarOpen).toBe(false);
    expect(state.drawingTemplates).toEqual([]);
    expect(state.defaultDrawingStyles).toEqual({});
    expect(state.selectedDrawingIds).toEqual([]);
    expect(state.drawingGroups).toEqual([]);
    expect(state.magnetMode).toBe("off");
    expect(state.undoStack).toEqual([]);
    expect(state.redoStack).toEqual([]);
    expect(state.selectedTool).toBeNull();
    expect(state.selectedDrawingId).toBeNull();
  });

  it("applies default drawing styles on addDrawing and supports chained synchronous mutations", () => {
    const store = useDrawingStore.getState();
    store.saveDrawingAsDefault({
      ...trendline,
      color: "#ef4444",
      lineWidth: 4,
      lineStyle: "dashed",
    });

    const added = store.addDrawing(
      {
        id: "d-styled",
        tool: "trendline",
        points: [{ timestamp: 1000, value: 50 }],
        color: "#000000",
        visible: true,
      },
      "ETHUSDT"
    );

    expect(added.symbol).toBe("ETHUSDT");
    expect(added.color).toBe("#ef4444");
    expect(added.lineWidth).toBe(4);
    expect(added.lineStyle).toBe("dashed");
    expect(useDrawingStore.getState().drawings).toHaveLength(1);
    expect(useDrawingStore.getState().undoStack).toHaveLength(1);
  });

  it("supports clone, update, toggle, reorder, remove, clear, undo, and redo", () => {
    const { result } = renderHook(() => useDrawingStore());

    act(() => {
      result.current.addDrawing(trendline);
      result.current.addDrawing(hline);
    });
    expect(result.current.drawings.map((d) => d.id)).toEqual(["d-1", "d-2"]);

    act(() => {
      result.current.reorderDrawing("d-2", "back");
    });
    expect(result.current.drawings.map((d) => d.id)).toEqual(["d-2", "d-1"]);

    act(() => {
      result.current.toggleDrawing("d-1");
    });
    expect(result.current.drawings.find((d) => d.id === "d-1")?.visible).toBe(false);

    let cloned: Drawing | null = null;
    act(() => {
      cloned = result.current.cloneDrawing("d-1");
    });
    expect(cloned).not.toBeNull();
    expect(result.current.selectedDrawingId).toBe(cloned!.id);
    expect((cloned!.points[0] as { value: number }).value).toBeCloseTo(100.5, 4);

    act(() => {
      result.current.updateDrawing("d-1", { color: "#123456" });
    });
    expect(result.current.drawings.find((d) => d.id === "d-1")?.color).toBe("#123456");

    act(() => {
      const undoRes = result.current.undo();
      expect(undoRes).not.toBeNull();
    });
    expect(result.current.drawings.find((d) => d.id === "d-1")?.color).toBe("#7c3aed");

    act(() => {
      const redoRes = result.current.redo();
      expect(redoRes).not.toBeNull();
    });
    expect(result.current.drawings.find((d) => d.id === "d-1")?.color).toBe("#123456");

    act(() => {
      result.current.removeDrawing(cloned!.id);
    });
    expect(result.current.selectedDrawingId).toBeNull();

    act(() => {
      result.current.clearDrawings();
    });
    expect(result.current.drawings).toEqual([]);
    expect(result.current.undoStack.length).toBeGreaterThan(0);
  });

  it("caps updateDrawing undo history at 30 entries and clears redoStack on style/geometry updates", () => {
    const store = useDrawingStore.getState();
    store.addDrawing(trendline);

    for (let i = 0; i < 40; i += 1) {
      store.updateDrawing("d-1", { lineWidth: (i % 5) + 1 });
    }
    expect(useDrawingStore.getState().undoStack).toHaveLength(30);
    expect(useDrawingStore.getState().redoStack).toEqual([]);

    // Non-undo field (label) should not push another snapshot
    const lenBefore = useDrawingStore.getState().undoStack.length;
    store.updateDrawing("d-1", { label: "Support" });
    expect(useDrawingStore.getState().undoStack).toHaveLength(lenBefore);
    expect(useDrawingStore.getState().drawings[0].label).toBe("Support");
  });

  it("manages drawing templates, favorites, magnet mode, and lock-all", () => {
    const store = useDrawingStore.getState();
    store.addDrawing(trendline);

    store.toggleLockAllDrawings();
    expect(useDrawingStore.getState().allDrawingsLocked).toBe(true);
    expect(useDrawingStore.getState().drawings[0].locked).toBe(true);

    store.toggleFavoriteDrawingTool("trendline");
    expect(useDrawingStore.getState().favoriteDrawingTools).not.toContain("trendline");
    store.toggleFavoriteDrawingTool("trendline");
    expect(useDrawingStore.getState().favoriteDrawingTools).toContain("trendline");

    expect(store.saveDrawingTemplate("   ", trendline)).toBeNull();
    const tpl = store.saveDrawingTemplate("My Line", trendline);
    expect(tpl).not.toBeNull();
    expect(useDrawingStore.getState().drawingTemplates).toHaveLength(1);

    store.updateDrawingTemplate(tpl!.id, {
      name: "Renamed Line",
      drawing: { ...trendline, color: "#00ff00" },
    });
    expect(useDrawingStore.getState().drawingTemplates[0].name).toBe("Renamed Line");
    expect(useDrawingStore.getState().drawingTemplates[0].color).toBe("#00ff00");

    store.deleteDrawingTemplate(tpl!.id);
    expect(useDrawingStore.getState().drawingTemplates).toEqual([]);

    store.cycleMagnetMode();
    expect(useDrawingStore.getState().magnetMode).toBe("weak");
    store.cycleMagnetMode();
    expect(useDrawingStore.getState().magnetMode).toBe("strong");
    store.cycleMagnetMode();
    expect(useDrawingStore.getState().magnetMode).toBe("off");
    store.setMagnetEnabled(true);
    expect(useDrawingStore.getState().magnetMode).toBe("weak");
    store.setMagnetEnabled(false);
    expect(useDrawingStore.getState().magnetMode).toBe("off");
  });

  it("manages drawing groups cleanly (create, visibility, lock, rename, ungroup, delete)", () => {
    const store = useDrawingStore.getState();
    store.addDrawing(trendline);
    store.addDrawing(hline);

    store.toggleSelectDrawing("d-1");
    expect(store.groupSelectedDrawings("Solo")).toEqual([]);

    store.toggleSelectDrawing("d-2");
    const updated = store.groupSelectedDrawings("Swing Setup");
    expect(updated).toHaveLength(2);
    expect(useDrawingStore.getState().selectedDrawingIds).toEqual([]);

    const groupId = useDrawingStore.getState().drawingGroups[0].id;
    store.toggleDrawingGroupVisibility(groupId);
    expect(useDrawingStore.getState().drawingGroups[0].visible).toBe(false);

    store.toggleDrawingGroupLock(groupId);
    expect(useDrawingStore.getState().drawingGroups[0].locked).toBe(true);

    store.renameDrawingGroup(groupId, "Key Levels");
    expect(useDrawingStore.getState().drawingGroups[0].name).toBe("Key Levels");

    store.ungroupDrawingGroup(groupId);
    expect(useDrawingStore.getState().drawingGroups).toEqual([]);
    expect(useDrawingStore.getState().drawings.every((d) => d.groupId === undefined)).toBe(true);

    // Re-group and delete group
    store.toggleSelectDrawing("d-1");
    store.toggleSelectDrawing("d-2");
    store.groupSelectedDrawings("To Delete");
    const delGroupId = useDrawingStore.getState().drawingGroups[0].id;
    const deletedIds = store.deleteDrawingGroup(delGroupId);
    expect(deletedIds).toEqual(["d-1", "d-2"]);
    expect(useDrawingStore.getState().drawings).toEqual([]);
    expect(useDrawingStore.getState().drawingGroups).toEqual([]);
  });
});
