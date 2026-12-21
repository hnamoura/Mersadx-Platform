"use client";

import { create } from "zustand";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";
import type { Script } from "@/lib/supabase";

export interface ScriptInputDef {
  key: string;
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
  kind?: "number" | "bool" | "color" | "options" | "symbol" | "time" | "point";
  options?: string[];
  group?: string;
  pointPrice?: number;
}

export interface CustomChartScript {
  id: string;
  title: string;
  overlay: boolean;
  visible: boolean;
  result: EvalResult;
  source?: string;
  language?: "mersadscript" | "js_wasm";
  scriptId?: string;
  scriptKind?: "indicator" | "strategy" | "expert" | "tool";
  isPrivateRuntime?: boolean;
  otherNeeds?: string[];
  deepBacktest?: boolean;
  barMagnifier?: boolean;
  autoForwardPaper?: boolean;
  inputs?: Record<string, number | string | boolean>;
  inputDefs?: ScriptInputDef[];
  timestamps?: number[];
  lastError?: string | null;
  lastLogs?: string[];
  lastEvalSymbol?: string;
  lastEvalTimeframe?: string;
  lastEvalTimeMs?: number;
}

export interface ScriptRuntimeMeta {
  symbol?: string;
  timeframe?: string;
  evalTimeMs?: number;
  error?: string | null;
  logs?: string[];
}

export interface CustomScriptsStoreState {
  customScripts: CustomChartScript[];
  strategyMarkersVisible: boolean;
  strategyEquityDocked: boolean;
  scriptToEdit: Script | null;
  selectedCustomScriptId: string | null;
  editingChartScriptId: string | null;
  activeScriptToolId: string | null;
  activeScriptPointKey: string | null;

  setCustomScripts: (
    next: CustomChartScript[] | ((prev: CustomChartScript[]) => CustomChartScript[])
  ) => void;
  addCustomScriptToChart: (script: Omit<CustomChartScript, "id" | "visible">) => {
    id: string;
    activatesTool: boolean;
  };
  duplicateCustomScript: (id: string) => string | null;
  removeCustomScriptFromChart: (id: string) => void;
  toggleCustomScript: (id: string) => void;
  updateCustomScriptInputs: (
    id: string,
    inputs: Record<string, number | string | boolean>
  ) => void;
  updateCustomScriptResult: (
    id: string,
    result: EvalResult,
    timestamps?: number[],
    meta?: ScriptRuntimeMeta
  ) => void;
  setCustomScriptRuntimeError: (
    id: string,
    error: string | null,
    meta?: Omit<ScriptRuntimeMeta, "error">
  ) => void;
  updateCustomScriptSource: (
    id: string,
    patch: Partial<Omit<CustomChartScript, "id">>
  ) => void;
  reorderCustomScripts: (fromIndex: number, toIndex: number) => void;
  toggleCustomScriptOverlay: (id: string) => void;
  toggleScriptAutoPaper: (id: string) => void;

  setStrategyMarkersVisible: (visible: boolean) => void;
  setStrategyEquityDocked: (docked: boolean) => void;
  setScriptToEdit: (script: Script | null) => void;
  setSelectedCustomScriptId: (id: string | null) => void;
  setEditingChartScriptId: (id: string | null) => void;
  setActiveScriptToolId: (id: string | null, pointKey?: string | null) => void;
  clearActiveScriptTool: () => void;
  resetCustomScripts: () => void;
}

function createInitialCustomScriptsState() {
  return {
    customScripts: [] as CustomChartScript[],
    strategyMarkersVisible: true,
    strategyEquityDocked: false,
    scriptToEdit: null as Script | null,
    selectedCustomScriptId: null as string | null,
    editingChartScriptId: null as string | null,
    activeScriptToolId: null as string | null,
    activeScriptPointKey: null as string | null,
  };
}

/**
 * Focused Zustand slice for custom MersadScript chart scripts extracted from
 * ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useCustomScriptsStore((s) => s.customScripts)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 *
 * Imperative actions read/write synchronously through `useCustomScriptsStore.getState()`,
 * replacing the legacy `customScriptsRef` mirror.
 */
export const useCustomScriptsStore = create<CustomScriptsStoreState>((set, get) => ({
  ...createInitialCustomScriptsState(),
  setCustomScripts: (next) =>
    set((state) => ({
      customScripts: typeof next === "function" ? next(state.customScripts) : next,
    })),
  addCustomScriptToChart: (script) => {
    const id = `script-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const trimmedSrc = (script.source ?? "").trim();
    const inferredKind =
      script.scriptKind ??
      (/^(?:tool|أداة|اداة)(?=\s|"|'|“|$)/im.test(trimmedSrc)
        ? "tool"
        : /^(?:expert|خبير|strategy|استراتيجية)(?=\s|"|'|“|$)/im.test(trimmedSrc)
          ? "strategy"
          : "indicator");
    const nextOverlay = inferredKind === "tool" ? true : script.overlay;
    const ptDefs = (script.inputDefs ?? []).filter((d) => d.kind === "point");
    const hasUnsetPoint = ptDefs.some((d) => !script.inputs?.[d.key]);
    const activatesTool = (inferredKind === "tool" || hasUnsetPoint) && ptDefs.length > 0;
    set((state) => ({
      customScripts: [
        ...state.customScripts,
        { ...script, id, overlay: nextOverlay, scriptKind: inferredKind, visible: true },
      ],
      ...(activatesTool
        ? {
            activeScriptPointKey: null,
            activeScriptToolId: id,
          }
        : {}),
    }));
    return { id, activatesTool };
  },
  duplicateCustomScript: (id) => {
    const current = get().customScripts;
    const orig = current.find((s) => s.id === id);
    if (!orig) return null;
    const newId = `script-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const baseTitle = orig.title.replace(/\s+\(\d+\)$/, "");
    const copyCount = current.filter(
      (s) => s.title.replace(/\s+\(\d+\)$/, "") === baseTitle
    ).length;
    const clone: CustomChartScript = {
      ...orig,
      id: newId,
      title: `${baseTitle} (${copyCount + 1})`,
      inputs: orig.inputs ? { ...orig.inputs } : undefined,
      inputDefs: orig.inputDefs ? orig.inputDefs.map((d) => ({ ...d })) : undefined,
      timestamps: orig.timestamps ? [...orig.timestamps] : undefined,
      visible: true,
    };
    set({ customScripts: [...current, clone] });
    return newId;
  },
  removeCustomScriptFromChart: (id) =>
    set((state) => ({
      customScripts: state.customScripts.filter((s) => s.id !== id),
      selectedCustomScriptId:
        state.selectedCustomScriptId === id ? null : state.selectedCustomScriptId,
      editingChartScriptId:
        state.editingChartScriptId === id ? null : state.editingChartScriptId,
      activeScriptToolId: state.activeScriptToolId === id ? null : state.activeScriptToolId,
      activeScriptPointKey: state.activeScriptToolId === id ? null : state.activeScriptPointKey,
    })),
  toggleCustomScript: (id) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id ? { ...s, visible: !s.visible } : s
      ),
    })),
  updateCustomScriptInputs: (id, inputs) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id ? { ...s, inputs: { ...(s.inputs ?? {}), ...inputs } } : s
      ),
    })),
  updateCustomScriptResult: (id, result, timestamps, meta) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id
          ? {
              ...s,
              result,
              ...(timestamps ? { timestamps } : {}),
              lastError: meta?.error ?? null,
              lastLogs: meta?.logs ?? result.logs ?? [],
              ...(meta?.symbol ? { lastEvalSymbol: meta.symbol } : {}),
              ...(meta?.timeframe ? { lastEvalTimeframe: meta.timeframe } : {}),
              ...(meta?.evalTimeMs !== undefined ? { lastEvalTimeMs: meta.evalTimeMs } : {}),
            }
          : s
      ),
    })),
  setCustomScriptRuntimeError: (id, error, meta) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id
          ? {
              ...s,
              lastError: error,
              ...(meta?.logs ? { lastLogs: meta.logs } : {}),
              ...(meta?.symbol ? { lastEvalSymbol: meta.symbol } : {}),
              ...(meta?.timeframe ? { lastEvalTimeframe: meta.timeframe } : {}),
              ...(meta?.evalTimeMs !== undefined ? { lastEvalTimeMs: meta.evalTimeMs } : {}),
            }
          : s
      ),
    })),
  updateCustomScriptSource: (id, patch) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) => {
        if (s.id !== id) return s;
        const nextKind = patch.scriptKind ?? s.scriptKind;
        const nextOverlay =
          nextKind === "tool" ? true : patch.overlay !== undefined ? patch.overlay : s.overlay;
        return {
          ...s,
          ...patch,
          scriptKind: nextKind,
          overlay: nextOverlay,
        };
      }),
    })),
  reorderCustomScripts: (fromIndex, toIndex) =>
    set((state) => {
      const prev = state.customScripts;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return state;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return state;
      next.splice(toIndex, 0, moved);
      return { customScripts: next };
    }),
  toggleCustomScriptOverlay: (id) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id ? { ...s, overlay: !s.overlay } : s
      ),
    })),
  toggleScriptAutoPaper: (id) =>
    set((state) => ({
      customScripts: state.customScripts.map((s) =>
        s.id === id ? { ...s, autoForwardPaper: !s.autoForwardPaper } : s
      ),
    })),
  setStrategyMarkersVisible: (visible) => set({ strategyMarkersVisible: visible }),
  setStrategyEquityDocked: (docked) => set({ strategyEquityDocked: docked }),
  setScriptToEdit: (script) => set({ scriptToEdit: script }),
  setSelectedCustomScriptId: (id) => set({ selectedCustomScriptId: id }),
  setEditingChartScriptId: (id) => set({ editingChartScriptId: id }),
  setActiveScriptToolId: (id, pointKey = null) =>
    set({
      activeScriptToolId: id,
      activeScriptPointKey: id ? pointKey : null,
    }),
  clearActiveScriptTool: () =>
    set({
      activeScriptToolId: null,
      activeScriptPointKey: null,
    }),
  resetCustomScripts: () => set(createInitialCustomScriptsState()),
}));
