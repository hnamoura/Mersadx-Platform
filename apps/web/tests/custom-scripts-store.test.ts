import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  useCustomScriptsStore,
  type CustomChartScript,
} from "@/lib/stores/custom-scripts-store";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";

const emptyResult = { plots: [], alerts: [] } as unknown as EvalResult;

const baseScriptInput: Omit<CustomChartScript, "id" | "visible"> = {
  title: "EMA Cross",
  overlay: true,
  result: emptyResult,
  source: 'indicator "EMA Cross" overlay\nplot(close)',
  inputs: { length: 20 },
  inputDefs: [{ key: "length", label: "Length", default: 20, kind: "number" }],
};

describe("useCustomScriptsStore (Zustand slice)", () => {
  beforeEach(() => {
    useCustomScriptsStore.getState().resetCustomScripts();
  });

  it("initializes with expected defaults", () => {
    const s = useCustomScriptsStore.getState();
    expect(s.customScripts).toEqual([]);
    expect(s.strategyMarkersVisible).toBe(true);
    expect(s.strategyEquityDocked).toBe(false);
    expect(s.scriptToEdit).toBeNull();
    expect(s.selectedCustomScriptId).toBeNull();
    expect(s.editingChartScriptId).toBeNull();
    expect(s.activeScriptToolId).toBeNull();
    expect(s.activeScriptPointKey).toBeNull();
  });

  it("infers scriptKind, activates tool scripts with unset points, and duplicates cleanly", () => {
    const { result } = renderHook(() => useCustomScriptsStore());

    let indId = "";
    let stratId = "";
    let toolAdded = { id: "", activatesTool: false };

    act(() => {
      indId = result.current.addCustomScriptToChart(baseScriptInput).id;
      stratId = result.current.addCustomScriptToChart({
        title: "Arabic Expert",
        overlay: false,
        result: emptyResult,
        source: 'خبير "Arabic Expert"\nbuy',
      }).id;
      toolAdded = result.current.addCustomScriptToChart({
        title: "Anchor Tool",
        overlay: false,
        result: emptyResult,
        source: 'tool "Anchor Tool"',
        inputDefs: [{ key: "p1", label: "Point 1", default: "", kind: "point" }],
        inputs: {},
      });
    });

    expect(result.current.customScripts).toHaveLength(3);
    expect(result.current.customScripts.find((s) => s.id === indId)?.scriptKind).toBe("indicator");
    expect(result.current.customScripts.find((s) => s.id === stratId)?.scriptKind).toBe("strategy");
    const tool = result.current.customScripts.find((s) => s.id === toolAdded.id);
    expect(tool?.scriptKind).toBe("tool");
    expect(tool?.overlay).toBe(true);
    expect(toolAdded.activatesTool).toBe(true);
    expect(result.current.activeScriptToolId).toBe(toolAdded.id);

    // Chained duplicates read synchronous getState() and increment copy suffix
    let copy1: string | null = null;
    let copy2: string | null = null;
    act(() => {
      copy1 = result.current.duplicateCustomScript(indId);
      copy2 = result.current.duplicateCustomScript(indId);
    });
    expect(copy1).toBeTruthy();
    expect(copy2).toBeTruthy();
    expect(result.current.customScripts.find((s) => s.id === copy1)?.title).toBe("EMA Cross (2)");
    expect(result.current.customScripts.find((s) => s.id === copy2)?.title).toBe("EMA Cross (3)");
    expect(result.current.duplicateCustomScript("missing-id")).toBeNull();
  });

  it("supports toggles, input/source/result updates, reordering, and clears selection on remove", () => {
    const added = useCustomScriptsStore.getState().addCustomScriptToChart(baseScriptInput);
    const second = useCustomScriptsStore.getState().addCustomScriptToChart({
      title: "RSI Pane",
      overlay: false,
      result: emptyResult,
    });

    useCustomScriptsStore.getState().toggleCustomScript(added.id);
    useCustomScriptsStore.getState().toggleCustomScriptOverlay(added.id);
    useCustomScriptsStore.getState().toggleScriptAutoPaper(added.id);
    useCustomScriptsStore.getState().updateCustomScriptInputs(added.id, { length: 50 });
    useCustomScriptsStore
      .getState()
      .updateCustomScriptSource(added.id, { scriptKind: "tool", overlay: false });
    const updatedRes = { plots: [{ id: "p" }], alerts: ["a"] } as unknown as EvalResult;
    useCustomScriptsStore.getState().updateCustomScriptResult(added.id, updatedRes, [100, 200]);

    const item = useCustomScriptsStore.getState().customScripts.find((s) => s.id === added.id)!;
    expect(item.visible).toBe(false);
    expect(item.autoForwardPaper).toBe(true);
    expect(item.inputs).toEqual({ length: 50 });
    // Tool scripts are always forced to overlay: true
    expect(item.scriptKind).toBe("tool");
    expect(item.overlay).toBe(true);
    expect(item.result).toBe(updatedRes);
    expect(item.timestamps).toEqual([100, 200]);

    // Reorder valid and out-of-bounds indices
    useCustomScriptsStore.getState().reorderCustomScripts(0, 1);
    expect(useCustomScriptsStore.getState().customScripts.map((s) => s.id)).toEqual([
      second.id,
      added.id,
    ]);
    useCustomScriptsStore.getState().reorderCustomScripts(-1, 1);
    useCustomScriptsStore.getState().reorderCustomScripts(0, 5);
    expect(useCustomScriptsStore.getState().customScripts.map((s) => s.id)).toEqual([
      second.id,
      added.id,
    ]);

    // Removing the selected/active script clears all related pointers
    useCustomScriptsStore.getState().setSelectedCustomScriptId(added.id);
    useCustomScriptsStore.getState().setEditingChartScriptId(added.id);
    useCustomScriptsStore.getState().setActiveScriptToolId(added.id, "p1");
    expect(useCustomScriptsStore.getState().activeScriptPointKey).toBe("p1");

    useCustomScriptsStore.getState().removeCustomScriptFromChart(added.id);
    expect(useCustomScriptsStore.getState().selectedCustomScriptId).toBeNull();
    expect(useCustomScriptsStore.getState().editingChartScriptId).toBeNull();
    expect(useCustomScriptsStore.getState().activeScriptToolId).toBeNull();
    expect(useCustomScriptsStore.getState().activeScriptPointKey).toBeNull();

    // UI flags and reset
    useCustomScriptsStore.getState().setStrategyMarkersVisible(false);
    useCustomScriptsStore.getState().setStrategyEquityDocked(true);
    useCustomScriptsStore.getState().resetCustomScripts();
    expect(useCustomScriptsStore.getState().customScripts).toEqual([]);
    expect(useCustomScriptsStore.getState().strategyMarkersVisible).toBe(true);
    expect(useCustomScriptsStore.getState().strategyEquityDocked).toBe(false);
  });
});
