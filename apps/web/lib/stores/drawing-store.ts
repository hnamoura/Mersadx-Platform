"use client";

import { create } from "zustand";
import type { FibLevelConfig } from "@/lib/quant-indicators";

export const ELLIOTT_DEGREES = [
  "Grand Supercycle",
  "Supercycle",
  "Cycle",
  "Primary",
  "Intermediate",
  "Minor",
  "Minute",
  "Minuette",
  "Subminuette",
  "Micro",
  "Submicro",
  "Miniscule",
  "Supermillennium",
  "Millennium",
  "Submillennium",
] as const;

export type DrawingTool =
  | "crosshair"
  | "select-box"
  | "trendline"
  | "horizontal-line"
  | "vertical-line"
  | "horizontal-ray"
  | "vertical-ray"
  | "cross-line"
  | "extended-line"
  | "info-line"
  | "parallel-channel"
  | "price-channel"
  | "regression-channel"
  | "flat-channel"
  | "disjoint-channel"
  | "rectangle"
  | "circle"
  | "ellipse"
  | "triangle"
  | "arc"
  | "fib-retracement"
  | "fib-extension"
  | "fib-time"
  | "pitchfork"
  | "gann-box"
  | "elliott-wave"
  | "elliott-abc"
  | "elliott-wxy"
  | "xabcd"
  | "abcd"
  | "head-shoulders"
  | "brush"
  | "highlighter"
  | "text"
  | "callout"
  | "price-range"
  | "date-range"
  | "date-price-range"
  | "bars-pattern"
  | "ghost-feed"
  | "long-short"
  | "anchored-vwap"
  | "fixed-vp"
  | "gann-star"
  | "polyline"
  | "rotated-rect"
  | "pin"
  | "emoji"
  | "table-note"
  | "image-overlay"
  | "eraser"
  | "spotlight"
  | "magnet";

export type MagnetMode = "off" | "weak" | "strong";

export interface DrawingTemplate {
  id: string;
  name: string;
  tool: DrawingTool;
  color: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
  arrowHead?: "none" | "end" | "both";
  degree?: string;
  showPriceOnYAxis?: boolean;
  showStats?: boolean;
  showMidline?: boolean;
  fibReverse?: boolean;
  fibLogScale?: boolean;
  textVAlign?: "top" | "middle" | "bottom";
  riskPct?: number;
  updatedAt?: number;
  deletedAt?: number;
}

export interface DrawingGroup {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface Drawing {
  id: string;
  tool: DrawingTool;
  symbol?: string;
  points: Array<{ timestamp: number; value: number; dataIndex?: number }> | number[];
  color: string;
  visible: boolean;
  locked?: boolean;
  label?: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
  arrowHead?: "none" | "end" | "both";
  timeframe?: string;
  visibilityTf?: "all" | "current" | "above" | "below";
  textAlign?: "start" | "center" | "end";
  extendLeft?: boolean;
  extendRight?: boolean;
  degree?: string;
  fibLevels?: FibLevelConfig[];
  groupId?: string;
  vwapSource?: "hlc3" | "close" | "hl2" | "ohlc4";
  vwapBands?: number;
  ghostSeed?: number;
  showPriceOnYAxis?: boolean;
  showStats?: boolean;
  showMidline?: boolean;
  fibReverse?: boolean;
  fibLogScale?: boolean;
  textVAlign?: "top" | "middle" | "bottom";
  riskPct?: number;
  accountSize?: number;
  source?: "user" | "ai-promoted";
  updatedAt?: number;
}

export type DrawingDefaultStyle = Partial<
  Pick<
    Drawing,
    | "color"
    | "lineWidth"
    | "lineStyle"
    | "fillColor"
    | "fillOpacity"
    | "fontSize"
    | "arrowHead"
    | "degree"
    | "fibLevels"
    | "showPriceOnYAxis"
    | "showStats"
    | "showMidline"
    | "fibReverse"
    | "fibLogScale"
    | "textVAlign"
    | "riskPct"
  >
>;

export const DEFAULT_FAVORITE_DRAWING_TOOLS: DrawingTool[] = [
  "trendline",
  "horizontal-line",
  "parallel-channel",
  "fib-retracement",
  "rectangle",
  "long-short",
];

function createInitialDrawingState() {
  return {
    drawings: [] as Drawing[],
    drawingsVisible: true,
    allDrawingsLocked: false,
    favoriteDrawingTools: [...DEFAULT_FAVORITE_DRAWING_TOOLS] as DrawingTool[],
    favoritesBarOpen: false,
    drawingTemplates: [] as DrawingTemplate[],
    deletedDrawingTemplateIds: {} as Record<string, number>,
    defaultDrawingStyles: {} as Partial<Record<DrawingTool, DrawingDefaultStyle>>,
    selectedDrawingIds: [] as string[],
    drawingGroups: [] as DrawingGroup[],
    magnetMode: "off" as MagnetMode,
    undoStack: [] as Drawing[][],
    redoStack: [] as Drawing[][],
    selectedTool: null as DrawingTool | null,
    selectedDrawingId: null as string | null,
  };
}

function shouldPushUndoForUpdate(partial: Partial<Drawing>): boolean {
  return (
    partial.points !== undefined ||
    partial.color !== undefined ||
    partial.lineWidth !== undefined ||
    partial.lineStyle !== undefined ||
    partial.locked !== undefined ||
    partial.visibilityTf !== undefined ||
    partial.textAlign !== undefined ||
    partial.degree !== undefined ||
    partial.extendLeft !== undefined ||
    partial.extendRight !== undefined ||
    partial.fibLevels !== undefined ||
    partial.groupId !== undefined ||
    partial.showPriceOnYAxis !== undefined ||
    partial.showStats !== undefined ||
    partial.showMidline !== undefined ||
    partial.fibReverse !== undefined ||
    partial.fibLogScale !== undefined ||
    partial.textVAlign !== undefined ||
    partial.riskPct !== undefined ||
    partial.accountSize !== undefined ||
    partial.fillColor !== undefined ||
    partial.fillOpacity !== undefined ||
    partial.fontSize !== undefined ||
    partial.arrowHead !== undefined
  );
}

export interface DrawingStoreState {
  drawings: Drawing[];
  drawingsVisible: boolean;
  allDrawingsLocked: boolean;
  favoriteDrawingTools: DrawingTool[];
  favoritesBarOpen: boolean;
  drawingTemplates: DrawingTemplate[];
  deletedDrawingTemplateIds: Record<string, number>;
  defaultDrawingStyles: Partial<Record<DrawingTool, DrawingDefaultStyle>>;
  selectedDrawingIds: string[];
  drawingGroups: DrawingGroup[];
  magnetMode: MagnetMode;
  undoStack: Drawing[][];
  redoStack: Drawing[][];
  selectedTool: DrawingTool | null;
  selectedDrawingId: string | null;

  setDrawings: (next: Drawing[] | ((prev: Drawing[]) => Drawing[])) => void;
  setDrawingsVisible: (visible: boolean) => void;
  setAllDrawingsLocked: (locked: boolean) => void;
  setFavoriteDrawingTools: (
    next: DrawingTool[] | ((prev: DrawingTool[]) => DrawingTool[])
  ) => void;
  setFavoritesBarOpen: (open: boolean) => void;
  setDrawingTemplates: (
    next: DrawingTemplate[] | ((prev: DrawingTemplate[]) => DrawingTemplate[])
  ) => void;
  setDeletedDrawingTemplateIds: (next: Record<string, number>) => void;
  setDefaultDrawingStyles: (
    next:
      | Partial<Record<DrawingTool, DrawingDefaultStyle>>
      | ((
          prev: Partial<Record<DrawingTool, DrawingDefaultStyle>>
        ) => Partial<Record<DrawingTool, DrawingDefaultStyle>>)
  ) => void;
  setSelectedDrawingIds: (
    next: string[] | ((prev: string[]) => string[])
  ) => void;
  setDrawingGroups: (
    next: DrawingGroup[] | ((prev: DrawingGroup[]) => DrawingGroup[])
  ) => void;
  setMagnetMode: (mode: MagnetMode) => void;
  setMagnetEnabled: (enabled: boolean) => void;
  cycleMagnetMode: () => void;
  setUndoStack: (next: Drawing[][] | ((prev: Drawing[][]) => Drawing[][])) => void;
  setRedoStack: (next: Drawing[][] | ((prev: Drawing[][]) => Drawing[][])) => void;
  setSelectedTool: (tool: DrawingTool | null) => void;
  setSelectedDrawingId: (id: string | null) => void;

  toggleLockAllDrawings: () => void;
  toggleFavoriteDrawingTool: (tool: DrawingTool) => void;
  saveDrawingTemplate: (name: string, drawing: Drawing) => DrawingTemplate | null;
  updateDrawingTemplate: (id: string, patch: { name?: string; drawing?: Drawing }) => void;
  deleteDrawingTemplate: (id: string) => void;
  saveDrawingAsDefault: (drawing: Drawing) => void;
  toggleSelectDrawing: (id: string) => void;
  clearSelection: () => void;
  groupSelectedDrawings: (name: string) => Drawing[];
  toggleDrawingGroupVisibility: (groupId: string) => void;
  toggleDrawingGroupLock: (groupId: string) => void;
  renameDrawingGroup: (groupId: string, name: string) => void;
  ungroupDrawingGroup: (groupId: string) => void;
  deleteDrawingGroup: (groupId: string) => string[];
  reorderDrawing: (id: string, direction: "up" | "down" | "front" | "back") => void;

  addDrawing: (drawing: Drawing, defaultSymbol?: string) => Drawing;
  cloneDrawing: (id: string) => Drawing | null;
  updateDrawing: (id: string, partial: Partial<Drawing>) => Drawing | null;
  bulkUpdateDrawings: (ids: string[], partial: Partial<Drawing>, activeSymbol?: string) => Drawing[];
  removeDrawing: (id: string) => void;
  removeDrawings: (
    ids: string[],
    opts?: { activeSymbol?: string; includeLocked?: boolean }
  ) => { deletedIds: string[]; skippedLockedCount: number; previous: Drawing[] };
  deleteDrawingsByFilter: (
    predicate: (d: Drawing) => boolean,
    opts?: { activeSymbol?: string; includeLocked?: boolean }
  ) => { deletedIds: string[]; skippedLockedCount: number; previous: Drawing[] };
  toggleDrawing: (id: string) => Drawing | null;
  clearDrawings: (activeSymbol?: string, opts?: { includeLocked?: boolean }) => {
    deletedIds: string[];
    skippedLockedCount: number;
    previous: Drawing[];
  };
  undo: () => { previous: Drawing[]; current: Drawing[] } | null;
  redo: () => { next: Drawing[]; current: Drawing[] } | null;
  resetDrawings: () => void;
}

/**
 * Focused Zustand slice for chart drawings, tools, templates, groups, favorites,
 * magnet mode, and undo/redo history extracted from ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useDrawingStore((s) => s.drawings)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 *
 * Imperative actions read/write synchronously through `useDrawingStore.getState()`,
 * replacing the legacy `drawingsRef` mirror.
 */
export const useDrawingStore = create<DrawingStoreState>((set, get) => ({
  ...createInitialDrawingState(),

  setDrawings: (next) =>
    set((state) => ({
      drawings: typeof next === "function" ? next(state.drawings) : next,
    })),
  setDrawingsVisible: (visible) => set({ drawingsVisible: visible }),
  setAllDrawingsLocked: (locked) => set({ allDrawingsLocked: locked }),
  setFavoriteDrawingTools: (next) =>
    set((state) => ({
      favoriteDrawingTools:
        typeof next === "function" ? next(state.favoriteDrawingTools) : next,
    })),
  setFavoritesBarOpen: (open) => set({ favoritesBarOpen: open }),
  setDrawingTemplates: (next) =>
    set((state) => ({
      drawingTemplates:
        typeof next === "function" ? next(state.drawingTemplates) : next,
    })),
  setDeletedDrawingTemplateIds: (next) =>
    set({ deletedDrawingTemplateIds: next }),
  setDefaultDrawingStyles: (next) =>
    set((state) => ({
      defaultDrawingStyles:
        typeof next === "function" ? next(state.defaultDrawingStyles) : next,
    })),
  setSelectedDrawingIds: (next) =>
    set((state) => {
      const resolved = Array.from(
        new Set(typeof next === "function" ? next(state.selectedDrawingIds) : next)
      );
      return {
        selectedDrawingIds: resolved,
        selectedDrawingId: resolved.length > 0 ? resolved[resolved.length - 1] : null,
      };
    }),
  setDrawingGroups: (next) =>
    set((state) => ({
      drawingGroups:
        typeof next === "function" ? next(state.drawingGroups) : next,
    })),
  setMagnetMode: (mode) => set({ magnetMode: mode }),
  setMagnetEnabled: (enabled) => set({ magnetMode: enabled ? "weak" : "off" }),
  cycleMagnetMode: () =>
    set((state) => ({
      magnetMode:
        state.magnetMode === "off"
          ? "weak"
          : state.magnetMode === "weak"
            ? "strong"
            : "off",
    })),
  setUndoStack: (next) =>
    set((state) => ({
      undoStack: typeof next === "function" ? next(state.undoStack) : next,
    })),
  setRedoStack: (next) =>
    set((state) => ({
      redoStack: typeof next === "function" ? next(state.redoStack) : next,
    })),
  setSelectedTool: (tool) => set({ selectedTool: tool }),
  setSelectedDrawingId: (id) =>
    set({
      selectedDrawingId: id,
      selectedDrawingIds: id ? [id] : [],
    }),

  toggleLockAllDrawings: () =>
    set((state) => {
      const next = !state.allDrawingsLocked;
      return {
        allDrawingsLocked: next,
        drawings: state.drawings.map((d) => ({ ...d, locked: next })),
      };
    }),
  toggleFavoriteDrawingTool: (tool) =>
    set((state) => ({
      favoriteDrawingTools: state.favoriteDrawingTools.includes(tool)
        ? state.favoriteDrawingTools.filter((t) => t !== tool)
        : [...state.favoriteDrawingTools, tool],
    })),
  saveDrawingTemplate: (name, d) => {
    const clean = name.trim();
    if (!clean) return null;
    const now = Date.now();
    const tpl: DrawingTemplate = {
      id: `dtpl-${now}`,
      name: clean,
      tool: d.tool,
      color: d.color,
      lineWidth: d.lineWidth,
      lineStyle: d.lineStyle,
      fillColor: d.fillColor,
      fillOpacity: d.fillOpacity,
      fontSize: d.fontSize,
      arrowHead: d.arrowHead,
      degree: d.degree,
      showPriceOnYAxis: d.showPriceOnYAxis,
      showStats: d.showStats,
      showMidline: d.showMidline,
      fibReverse: d.fibReverse,
      fibLogScale: d.fibLogScale,
      textVAlign: d.textVAlign,
      riskPct: d.riskPct,
      updatedAt: now,
    };
    set((state) => ({
      drawingTemplates: [tpl, ...state.drawingTemplates.slice(0, 19)],
    }));
    return tpl;
  },
  updateDrawingTemplate: (id, patch) =>
    set((state) => ({
      drawingTemplates: state.drawingTemplates.map((t) => {
        if (t.id !== id) return t;
        const d = patch.drawing;
        return {
          ...t,
          name: patch.name?.trim() ? patch.name.trim() : t.name,
          updatedAt: Date.now(),
          ...(d
            ? {
                tool: d.tool,
                color: d.color,
                lineWidth: d.lineWidth,
                lineStyle: d.lineStyle,
                fillColor: d.fillColor,
                fillOpacity: d.fillOpacity,
                fontSize: d.fontSize,
                arrowHead: d.arrowHead,
                degree: d.degree,
                showPriceOnYAxis: d.showPriceOnYAxis,
                showStats: d.showStats,
                showMidline: d.showMidline,
                fibReverse: d.fibReverse,
                fibLogScale: d.fibLogScale,
                textVAlign: d.textVAlign,
                riskPct: d.riskPct,
              }
            : {}),
        };
      }),
    })),
  deleteDrawingTemplate: (id) =>
    set((state) => ({
      drawingTemplates: state.drawingTemplates.filter((t) => t.id !== id),
      deletedDrawingTemplateIds: {
        ...state.deletedDrawingTemplateIds,
        [id]: Date.now(),
      },
    })),
  saveDrawingAsDefault: (d) =>
    set((state) => ({
      defaultDrawingStyles: {
        ...state.defaultDrawingStyles,
        [d.tool]: {
          color: d.color,
          lineWidth: d.lineWidth,
          lineStyle: d.lineStyle,
          fillColor: d.fillColor,
          fillOpacity: d.fillOpacity,
          fontSize: d.fontSize,
          arrowHead: d.arrowHead,
          degree: d.degree,
          fibLevels: d.fibLevels,
          showPriceOnYAxis: d.showPriceOnYAxis,
          showStats: d.showStats,
          showMidline: d.showMidline,
          fibReverse: d.fibReverse,
          fibLogScale: d.fibLogScale,
          textVAlign: d.textVAlign,
          riskPct: d.riskPct,
        },
      },
    })),
  toggleSelectDrawing: (id) =>
    set((state) => {
      const exists = state.selectedDrawingIds.includes(id);
      const nextIds = exists
        ? state.selectedDrawingIds.filter((x) => x !== id)
        : [...state.selectedDrawingIds, id];
      return {
        selectedDrawingIds: nextIds,
        selectedDrawingId: nextIds.length > 0 ? nextIds[nextIds.length - 1] : null,
      };
    }),
  clearSelection: () => set({ selectedDrawingIds: [], selectedDrawingId: null }),
  groupSelectedDrawings: (name) => {
    const state = get();
    if (state.selectedDrawingIds.length < 2) return [];
    const grpId = `grp-${Date.now()}`;
    const updatedRows: Drawing[] = [];
    const selectedSet = new Set(state.selectedDrawingIds);
    const nextDrawings = state.drawings.map((d) => {
      if (!selectedSet.has(d.id)) return d;
      const next = { ...d, groupId: grpId };
      updatedRows.push(next);
      return next;
    });
    set({
      drawingGroups: [
        ...state.drawingGroups,
        { id: grpId, name: name.trim() || "Group", visible: true, locked: false },
      ],
      drawings: nextDrawings,
      selectedDrawingIds: [],
      selectedDrawingId: null,
    });
    return updatedRows;
  },
  toggleDrawingGroupVisibility: (groupId) =>
    set((state) => ({
      drawingGroups: state.drawingGroups.map((g) =>
        g.id === groupId ? { ...g, visible: !g.visible } : g
      ),
    })),
  toggleDrawingGroupLock: (groupId) =>
    set((state) => ({
      drawingGroups: state.drawingGroups.map((g) =>
        g.id === groupId ? { ...g, locked: !g.locked } : g
      ),
    })),
  renameDrawingGroup: (groupId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((state) => ({
      drawingGroups: state.drawingGroups.map((g) =>
        g.id === groupId ? { ...g, name: trimmed } : g
      ),
    }));
  },
  ungroupDrawingGroup: (groupId) =>
    set((state) => ({
      drawings: state.drawings.map((d) =>
        d.groupId === groupId ? { ...d, groupId: undefined } : d
      ),
      drawingGroups: state.drawingGroups.filter((g) => g.id !== groupId),
    })),
  deleteDrawingGroup: (groupId) => {
    const state = get();
    const toDelete = state.drawings
      .filter((d) => d.groupId === groupId)
      .map((d) => d.id);
    set({
      drawings: state.drawings.filter((d) => d.groupId !== groupId),
      drawingGroups: state.drawingGroups.filter((g) => g.id !== groupId),
    });
    return toDelete;
  },
  reorderDrawing: (id, direction) =>
    set((state) => {
      const idx = state.drawings.findIndex((d) => d.id === id);
      if (idx < 0) return state;
      const next = [...state.drawings];
      const [item] = next.splice(idx, 1);
      if (direction === "front") next.push(item);
      else if (direction === "back") next.unshift(item);
      else if (direction === "up") next.splice(Math.min(next.length, idx + 1), 0, item);
      else next.splice(Math.max(0, idx - 1), 0, item);
      return { drawings: next };
    }),

  addDrawing: (drawing, defaultSymbol) => {
    const state = get();
    const defStyle = state.defaultDrawingStyles[drawing.tool];
    const baseDrawing: Drawing = {
      ...drawing,
      symbol: drawing.symbol ?? defaultSymbol,
      visibilityTf: drawing.visibilityTf ?? "all",
      updatedAt: drawing.updatedAt ?? Date.now(),
    };
    const styledDrawing: Drawing = defStyle
      ? {
          ...baseDrawing,
          color: defStyle.color ?? baseDrawing.color,
          lineWidth: defStyle.lineWidth ?? baseDrawing.lineWidth,
          lineStyle: defStyle.lineStyle ?? baseDrawing.lineStyle,
          fillColor: defStyle.fillColor ?? baseDrawing.fillColor,
          fillOpacity: defStyle.fillOpacity ?? baseDrawing.fillOpacity,
          fontSize: defStyle.fontSize ?? baseDrawing.fontSize,
          arrowHead: defStyle.arrowHead ?? baseDrawing.arrowHead,
          degree: defStyle.degree ?? baseDrawing.degree,
          fibLevels: defStyle.fibLevels ?? baseDrawing.fibLevels,
          showPriceOnYAxis: defStyle.showPriceOnYAxis ?? baseDrawing.showPriceOnYAxis,
          showStats: defStyle.showStats ?? baseDrawing.showStats,
          showMidline: defStyle.showMidline ?? baseDrawing.showMidline,
          fibReverse: defStyle.fibReverse ?? baseDrawing.fibReverse,
          fibLogScale: defStyle.fibLogScale ?? baseDrawing.fibLogScale,
          textVAlign: defStyle.textVAlign ?? baseDrawing.textVAlign,
          riskPct: defStyle.riskPct ?? baseDrawing.riskPct,
        }
      : baseDrawing;
    set({
      undoStack: [...state.undoStack, state.drawings],
      redoStack: [],
      drawings: [...state.drawings, styledDrawing],
    });
    return styledDrawing;
  },
  cloneDrawing: (id) => {
    const state = get();
    const target = state.drawings.find((d) => d.id === id);
    if (!target) return null;
    const cloneId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `draw-${Date.now()}`;
    const clonedPoints: Drawing["points"] = Array.isArray(target.points)
      ? typeof target.points[0] === "number"
        ? (target.points as number[]).map((n) => Number((n * 1.005).toPrecision(8)))
        : (target.points as { timestamp: number; value: number; dataIndex?: number }[]).map(
            (pt) => ({ ...pt, value: Number((pt.value * 1.005).toPrecision(8)) })
          )
      : [];
    const cloned: Drawing = {
      ...target,
      id: cloneId,
      points: clonedPoints,
      locked: false,
      updatedAt: Date.now(),
    };
    set({
      undoStack: [...state.undoStack, state.drawings],
      redoStack: [],
      drawings: [...state.drawings, cloned],
      selectedDrawingId: cloneId,
      selectedDrawingIds: [cloneId],
    });
    return cloned;
  },
  updateDrawing: (id, partial) => {
    const state = get();
    let updatedDrawing: Drawing | null = null;
    const nextDrawings = state.drawings.map((d) => {
      if (d.id !== id) return d;
      updatedDrawing = { ...d, ...partial, updatedAt: partial.updatedAt ?? Date.now() };
      return updatedDrawing;
    });
    const pushUndo = shouldPushUndoForUpdate(partial);
    set({
      ...(pushUndo
        ? {
            undoStack: [...state.undoStack.slice(-29), state.drawings],
            redoStack: [],
          }
        : {}),
      drawings: nextDrawings,
    });
    return updatedDrawing;
  },
  bulkUpdateDrawings: (ids, partial, activeSymbol) => {
    const state = get();
    const idSet = new Set(ids);
    if (idSet.size === 0) return [];
    const now = Date.now();
    const updatedRows: Drawing[] = [];
    const nextDrawings = state.drawings.map((d) => {
      if (!idSet.has(d.id)) return d;
      if (activeSymbol && (d.symbol ?? activeSymbol) !== activeSymbol) return d;
      const next = { ...d, ...partial, updatedAt: partial.updatedAt ?? now };
      updatedRows.push(next);
      return next;
    });
    if (updatedRows.length === 0) return [];
    set({
      undoStack: [...state.undoStack.slice(-29), state.drawings],
      redoStack: [],
      drawings: nextDrawings,
    });
    return updatedRows;
  },
  removeDrawing: (id) =>
    set((state) => {
      const nextSelectedIds = state.selectedDrawingIds.filter((x) => x !== id);
      return {
        undoStack: [...state.undoStack.slice(-29), state.drawings],
        redoStack: [],
        drawings: state.drawings.filter((d) => d.id !== id),
        selectedDrawingIds: nextSelectedIds,
        selectedDrawingId:
          state.selectedDrawingId === id
            ? nextSelectedIds.length > 0
              ? nextSelectedIds[nextSelectedIds.length - 1]
              : null
            : state.selectedDrawingId,
      };
    }),
  removeDrawings: (ids, opts) => {
    const state = get();
    const idSet = new Set(ids);
    const activeSymbol = opts?.activeSymbol;
    const includeLocked = Boolean(opts?.includeLocked);
    const previous = state.drawings;
    const deletedIds: string[] = [];
    let skippedLockedCount = 0;

    const nextDrawings = state.drawings.filter((d) => {
      if (!idSet.has(d.id)) return true;
      if (activeSymbol && (d.symbol ?? activeSymbol) !== activeSymbol) return true;
      if (d.locked && !includeLocked) {
        skippedLockedCount += 1;
        return true;
      }
      deletedIds.push(d.id);
      return false;
    });

    if (deletedIds.length === 0) {
      return { deletedIds, skippedLockedCount, previous };
    }
    const delSet = new Set(deletedIds);
    const nextSelectedIds = state.selectedDrawingIds.filter((x) => !delSet.has(x));
    set({
      undoStack: [...state.undoStack.slice(-29), previous],
      redoStack: [],
      drawings: nextDrawings,
      selectedDrawingIds: nextSelectedIds,
      selectedDrawingId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
    });
    return { deletedIds, skippedLockedCount, previous };
  },
  deleteDrawingsByFilter: (predicate, opts) => {
    const state = get();
    const activeSymbol = opts?.activeSymbol;
    const includeLocked = Boolean(opts?.includeLocked);
    const previous = state.drawings;
    const deletedIds: string[] = [];
    let skippedLockedCount = 0;

    const nextDrawings = state.drawings.filter((d) => {
      if (activeSymbol && (d.symbol ?? activeSymbol) !== activeSymbol) return true;
      if (!predicate(d)) return true;
      if (d.locked && !includeLocked) {
        skippedLockedCount += 1;
        return true;
      }
      deletedIds.push(d.id);
      return false;
    });

    if (deletedIds.length === 0) {
      return { deletedIds, skippedLockedCount, previous };
    }
    const delSet = new Set(deletedIds);
    const nextSelectedIds = state.selectedDrawingIds.filter((x) => !delSet.has(x));
    set({
      undoStack: [...state.undoStack.slice(-29), previous],
      redoStack: [],
      drawings: nextDrawings,
      selectedDrawingIds: nextSelectedIds,
      selectedDrawingId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
    });
    return { deletedIds, skippedLockedCount, previous };
  },
  toggleDrawing: (id) => {
    const state = get();
    let updatedDrawing: Drawing | null = null;
    const nextDrawings = state.drawings.map((d) => {
      if (d.id !== id) return d;
      updatedDrawing = { ...d, visible: !d.visible, updatedAt: Date.now() };
      return updatedDrawing;
    });
    set({ drawings: nextDrawings });
    return updatedDrawing;
  },
  clearDrawings: (activeSymbol, opts) => {
    const state = get();
    const previous = state.drawings;
    const includeLocked = Boolean(opts?.includeLocked);
    const deletedIds: string[] = [];
    let skippedLockedCount = 0;

    const nextDrawings = activeSymbol
      ? state.drawings.filter((d) => {
          if ((d.symbol ?? activeSymbol) !== activeSymbol) return true;
          if (d.locked && !includeLocked) {
            skippedLockedCount += 1;
            return true;
          }
          deletedIds.push(d.id);
          return false;
        })
      : state.drawings.filter((d) => {
          if (d.locked && !includeLocked) {
            skippedLockedCount += 1;
            return true;
          }
          deletedIds.push(d.id);
          return false;
        });

    if (deletedIds.length === 0) {
      return { deletedIds, skippedLockedCount, previous };
    }
    const delSet = new Set(deletedIds);
    const nextSelectedIds = state.selectedDrawingIds.filter((x) => !delSet.has(x));
    set({
      undoStack: [...state.undoStack.slice(-29), previous],
      redoStack: [],
      drawings: nextDrawings,
      selectedDrawingIds: nextSelectedIds,
      selectedDrawingId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
    });
    return { deletedIds, skippedLockedCount, previous };
  },
  undo: () => {
    const state = get();
    if (state.undoStack.length === 0) return null;
    const previous = state.undoStack[state.undoStack.length - 1];
    const current = state.drawings;
    const validIds = new Set(previous.map((d) => d.id));
    const nextSelectedIds = state.selectedDrawingIds.filter((id) => validIds.has(id));
    set({
      redoStack: [...state.redoStack, current],
      undoStack: state.undoStack.slice(0, -1),
      drawings: previous,
      selectedDrawingIds: nextSelectedIds,
      selectedDrawingId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
    });
    return { previous, current };
  },
  redo: () => {
    const state = get();
    if (state.redoStack.length === 0) return null;
    const next = state.redoStack[state.redoStack.length - 1];
    const current = state.drawings;
    const validIds = new Set(next.map((d) => d.id));
    const nextSelectedIds = state.selectedDrawingIds.filter((id) => validIds.has(id));
    set({
      undoStack: [...state.undoStack, current],
      redoStack: state.redoStack.slice(0, -1),
      drawings: next,
      selectedDrawingIds: nextSelectedIds,
      selectedDrawingId: nextSelectedIds.length > 0 ? nextSelectedIds[nextSelectedIds.length - 1] : null,
    });
    return { next, current };
  },
  resetDrawings: () => set(createInitialDrawingState()),
}));
