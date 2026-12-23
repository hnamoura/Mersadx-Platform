"use client";

import { create } from "zustand";

export type IndicatorCategory =
  | "trend"
  | "momentum"
  | "volatility"
  | "volume"
  | "profile"
  | "patterns";

export type IndicatorSubFamily =
  | "all"
  | "trend"
  | "momentum"
  | "volatility"
  | "orderflow"
  | "smart-money"
  | "quant-ai"
  | "favorites"
  | "new";

export type IndicatorSource = "built-in" | "my-scripts" | "store";

export type IndicatorView = "all" | "on-chart" | "favorites";

export interface IndicatorParam {
  key: string;
  label: string;
  labelEn?: string;
  type: "number" | "select" | "boolean" | "color";
  default: number | string | boolean;
  options?: { label: string; labelEn?: string; value: string | number }[];
  min?: number;
  max?: number;
  step?: number;
}

export interface IndicatorDef {
  id: string;
  name: string;
  nameAr?: string;
  abbr: string;
  category: IndicatorCategory;
  description: string;
  descriptionEn?: string;
  formula?: string;
  native?: boolean;
  overlay?: boolean;
  isNew?: boolean;
  aliases?: string[];
  subFamilies?: IndicatorSubFamily[];
  params: IndicatorParam[];
}

export interface ActiveIndicator {
  id: string;
  defId: string;
  visible: boolean;
  panel: "price" | "separate";
  params: Record<string, number | string | boolean>;
  color?: string;
}

export interface IndicatorTemplate {
  id: string;
  name: string;
  items: Array<{
    defId: string;
    visible: boolean;
    panel: "price" | "separate";
    params: Record<string, number | string | boolean>;
    color?: string;
  }>;
  updatedAt?: number;
  deletedAt?: number;
}

export interface IndicatorStoreState {
  activeIndicators: ActiveIndicator[];
  favoriteIndicatorIds: string[];
  indicatorTemplates: IndicatorTemplate[];
  deletedIndicatorTemplateIds: Record<string, number>;
  indicatorView: IndicatorView;
  indicatorSource: IndicatorSource;
  indicatorCategory: IndicatorCategory | null;
  selectedIndicator: IndicatorDef | null;
  selectedIndicatorInstanceId: string | null;

  setActiveIndicators: (
    next: ActiveIndicator[] | ((prev: ActiveIndicator[]) => ActiveIndicator[])
  ) => void;
  setFavoriteIndicatorIds: (
    next: string[] | ((prev: string[]) => string[])
  ) => void;
  setIndicatorTemplates: (
    next: IndicatorTemplate[] | ((prev: IndicatorTemplate[]) => IndicatorTemplate[])
  ) => void;
  setDeletedIndicatorTemplateIds: (next: Record<string, number>) => void;
  setIndicatorView: (view: IndicatorView) => void;
  setIndicatorSource: (source: IndicatorSource) => void;
  setIndicatorCategory: (category: IndicatorCategory | null) => void;
  setSelectedIndicator: (def: IndicatorDef | null) => void;
  setSelectedIndicatorInstanceId: (id: string | null) => void;

  toggleFavoriteIndicator: (defId: string) => void;
  addIndicatorInstance: (instance: ActiveIndicator) => void;
  removeIndicator: (instanceId: string) => void;
  reorderIndicator: (fromIndex: number, toIndex: number) => void;
  toggleIndicator: (instanceId: string) => void;
  updateIndicatorParams: (
    instanceId: string,
    params: Partial<Record<string, number | string | boolean>>
  ) => void;
  setIndicatorPanel: (instanceId: string, panel: "price" | "separate") => void;
  setIndicatorColor: (instanceId: string, color: string) => void;
  saveIndicatorTemplate: (name: string) => IndicatorTemplate | null;
  deleteIndicatorTemplate: (id: string) => void;
  resetIndicators: () => void;
}

function createInitialIndicatorState() {
  return {
    activeIndicators: [] as ActiveIndicator[],
    favoriteIndicatorIds: [] as string[],
    indicatorTemplates: [] as IndicatorTemplate[],
    deletedIndicatorTemplateIds: {} as Record<string, number>,
    indicatorView: "all" as IndicatorView,
    indicatorSource: "built-in" as IndicatorSource,
    indicatorCategory: null as IndicatorCategory | null,
    selectedIndicator: null as IndicatorDef | null,
    selectedIndicatorInstanceId: null as string | null,
  };
}

/**
 * Focused Zustand slice for chart indicators and templates extracted from
 * ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useIndicatorStore((s) => s.activeIndicators)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 *
 * Imperative actions read/write synchronously through `useIndicatorStore.getState()`,
 * ensuring chained mutations in the same tick always observe the latest list.
 */
export const useIndicatorStore = create<IndicatorStoreState>((set, get) => ({
  ...createInitialIndicatorState(),
  setActiveIndicators: (next) =>
    set((state) => ({
      activeIndicators: typeof next === "function" ? next(state.activeIndicators) : next,
    })),
  setFavoriteIndicatorIds: (next) =>
    set((state) => ({
      favoriteIndicatorIds:
        typeof next === "function" ? next(state.favoriteIndicatorIds) : next,
    })),
  setIndicatorTemplates: (next) =>
    set((state) => ({
      indicatorTemplates:
        typeof next === "function" ? next(state.indicatorTemplates) : next,
    })),
  setDeletedIndicatorTemplateIds: (next) =>
    set({ deletedIndicatorTemplateIds: next }),
  setIndicatorView: (view) => set({ indicatorView: view }),
  setIndicatorSource: (source) => set({ indicatorSource: source }),
  setIndicatorCategory: (category) => set({ indicatorCategory: category }),
  setSelectedIndicator: (def) => set({ selectedIndicator: def }),
  setSelectedIndicatorInstanceId: (id) => set({ selectedIndicatorInstanceId: id }),

  toggleFavoriteIndicator: (defId) =>
    set((state) => ({
      favoriteIndicatorIds: state.favoriteIndicatorIds.includes(defId)
        ? state.favoriteIndicatorIds.filter((id) => id !== defId)
        : [...state.favoriteIndicatorIds, defId],
    })),
  addIndicatorInstance: (instance) =>
    set((state) => ({
      activeIndicators: [...state.activeIndicators, instance],
    })),
  removeIndicator: (instanceId) =>
    set((state) => ({
      activeIndicators: state.activeIndicators.filter((i) => i.id !== instanceId),
      selectedIndicatorInstanceId:
        state.selectedIndicatorInstanceId === instanceId
          ? null
          : state.selectedIndicatorInstanceId,
    })),
  reorderIndicator: (fromIndex, toIndex) =>
    set((state) => {
      const prev = state.activeIndicators;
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
      return { activeIndicators: next };
    }),
  toggleIndicator: (instanceId) =>
    set((state) => ({
      activeIndicators: state.activeIndicators.map((i) =>
        i.id === instanceId ? { ...i, visible: !i.visible } : i
      ),
    })),
  updateIndicatorParams: (instanceId, params) =>
    set((state) => ({
      activeIndicators: state.activeIndicators.map((i) => {
        if (i.id !== instanceId) return i;
        const next: Record<string, string | number | boolean> = { ...i.params };
        for (const [key, val] of Object.entries(params)) {
          if (val !== undefined) next[key] = val;
        }
        return { ...i, params: next };
      }),
    })),
  setIndicatorPanel: (instanceId, panel) =>
    set((state) => ({
      activeIndicators: state.activeIndicators.map((i) =>
        i.id === instanceId ? { ...i, panel } : i
      ),
    })),
  setIndicatorColor: (instanceId, color) =>
    set((state) => ({
      activeIndicators: state.activeIndicators.map((i) =>
        i.id === instanceId ? { ...i, color } : i
      ),
    })),
  saveIndicatorTemplate: (name) => {
    const clean = name.trim();
    const active = get().activeIndicators;
    if (!clean || active.length === 0) return null;
    const now = Date.now();
    const entry: IndicatorTemplate = {
      id: `tpl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      items: active.map((i) => ({
        defId: i.defId,
        visible: i.visible,
        panel: i.panel,
        params: i.params,
        color: i.color,
      })),
      updatedAt: now,
    };
    set((state) => ({
      indicatorTemplates: [entry, ...state.indicatorTemplates.slice(0, 19)],
    }));
    return entry;
  },
  deleteIndicatorTemplate: (id) =>
    set((state) => ({
      indicatorTemplates: state.indicatorTemplates.filter((t) => t.id !== id),
      deletedIndicatorTemplateIds: {
        ...state.deletedIndicatorTemplateIds,
        [id]: Date.now(),
      },
    })),
  resetIndicators: () => set(createInitialIndicatorState()),
}));
