"use client";

import { create } from "zustand";
import type { AIAnalysis } from "@/lib/supabase";
import {
  deriveLegacySchool,
  getDefaultLayersForSchool,
  getDefaultLayersForSchools,
  nextSelectedSchools,
  normalizeSelectedSchools,
  SELECTABLE_SCHOOLS,
  type AIAnalysisPayload,
  type AILayerVisibility,
  type AISchool,
  type AIZone,
} from "@/lib/ai/types";

export interface AIStoreState {
  aiZones: AIZone[];
  aiBias: string;
  aiSummaryAr: string;
  aiSummaryEn: string;
  aiSchool: AISchool;
  /** Multi-select active schools (all 15 = الشامل / All). */
  selectedSchools: AISchool[];
  aiAnalysisLoading: boolean;
  aiBannerVisible: boolean;
  aiHistory: AIAnalysis[];
  aiAnalysis: AIAnalysisPayload | null;
  aiLayerVisibility: AILayerVisibility;
  selectedAIOverlayId: string | null;
  aiShowAlternateWave: boolean;
  aiShowAlternateHarmonic: boolean;

  setAIZones: (zones: AIZone[]) => void;
  setAIBias: (bias: string) => void;
  setAISummaryAr: (summaryAr: string) => void;
  setAISummaryEn: (summaryEn: string) => void;
  setAISchoolState: (school: AISchool) => void;
  setAISchool: (school: AISchool) => void;
  setSelectedSchools: (schools: readonly AISchool[]) => void;
  /** Sync selection without resetting layer visibility (history restore). */
  setSelectedSchoolsState: (schools: readonly AISchool[]) => void;
  toggleSchool: (school: AISchool) => void;
  selectAllSchools: () => void;
  setAIAnalysisLoading: (loading: boolean) => void;
  setAIBannerVisible: (visible: boolean) => void;
  setAIHistory: (history: AIAnalysis[]) => void;
  removeAIHistoryItem: (id: string) => void;
  setAIAnalysisState: (payload: AIAnalysisPayload | null) => void;
  setAILayerVisibilityState: (layers: AILayerVisibility) => void;
  setAILayerVisibility: (partial: Partial<AILayerVisibility>) => void;
  setSelectedAIOverlayId: (id: string | null) => void;
  setAIShowAlternateWave: (show: boolean) => void;
  setAIShowAlternateHarmonic: (show: boolean) => void;
  toggleAIZoneVisibility: (zoneId: string) => void;
  applyAIAnalysisPayload: (payload: AIAnalysisPayload | null) => void;
  applyAIAnalysis: (
    zones: AIZone[],
    bias: string,
    summaryAr?: string,
    summaryEn?: string
  ) => void;
  clearAIAnalysis: () => void;
  resetAI: () => void;
}

function createInitialAIState() {
  return {
    aiZones: [] as AIZone[],
    aiBias: "neutral",
    aiSummaryAr: "",
    aiSummaryEn: "",
    aiSchool: "confluence" as AISchool,
    selectedSchools: [...SELECTABLE_SCHOOLS] as AISchool[],
    aiAnalysisLoading: false,
    aiBannerVisible: true,
    aiHistory: [] as AIAnalysis[],
    aiAnalysis: null as AIAnalysisPayload | null,
    aiLayerVisibility: getDefaultLayersForSchool("confluence"),
    selectedAIOverlayId: null as string | null,
    aiShowAlternateWave: false,
    aiShowAlternateHarmonic: false,
  };
}

/**
 * Focused Zustand slice for AI chart analysis state extracted from
 * ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useAIStore((s) => s.aiBannerVisible)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 */
export const useAIStore = create<AIStoreState>((set, get) => ({
  ...createInitialAIState(),
  setAIZones: (zones) => set({ aiZones: zones }),
  setAIBias: (bias) => set({ aiBias: bias }),
  setAISummaryAr: (summaryAr) => set({ aiSummaryAr: summaryAr }),
  setAISummaryEn: (summaryEn) => set({ aiSummaryEn: summaryEn }),
  setAISchoolState: (school) =>
    set(() => {
      const schools = normalizeSelectedSchools(school);
      return { aiSchool: deriveLegacySchool(schools), selectedSchools: schools };
    }),
  setAISchool: (next) =>
    set(() => {
      const schools = normalizeSelectedSchools(next);
      return {
        aiSchool: deriveLegacySchool(schools),
        selectedSchools: schools,
        aiLayerVisibility: getDefaultLayersForSchools(schools),
      };
    }),
  setSelectedSchools: (next) =>
    set(() => {
      const schools = normalizeSelectedSchools(next);
      return {
        aiSchool: deriveLegacySchool(schools),
        selectedSchools: schools,
        aiLayerVisibility: getDefaultLayersForSchools(schools),
      };
    }),
  setSelectedSchoolsState: (next) =>
    set(() => {
      const schools = normalizeSelectedSchools(next);
      return { aiSchool: deriveLegacySchool(schools), selectedSchools: schools };
    }),
  toggleSchool: (school) =>
    set((state) => {
      const schools = nextSelectedSchools(state.selectedSchools, school);
      return {
        aiSchool: deriveLegacySchool(schools),
        selectedSchools: schools,
        aiLayerVisibility: getDefaultLayersForSchools(schools),
      };
    }),
  selectAllSchools: () =>
    set(() => {
      const schools: AISchool[] = [...SELECTABLE_SCHOOLS];
      return {
        aiSchool: "confluence" as AISchool,
        selectedSchools: schools,
        aiLayerVisibility: getDefaultLayersForSchools(schools),
      };
    }),
  setAIAnalysisLoading: (loading) => set({ aiAnalysisLoading: loading }),
  setAIBannerVisible: (visible) => set({ aiBannerVisible: visible }),
  setAIHistory: (history) => set({ aiHistory: history }),
  removeAIHistoryItem: (id) =>
    set((state) => ({
      aiHistory: state.aiHistory.filter((item) => item.id !== id),
    })),
  setAIAnalysisState: (payload) => set({ aiAnalysis: payload }),
  setAILayerVisibilityState: (layers) => set({ aiLayerVisibility: layers }),
  setAILayerVisibility: (partial) =>
    set((state) => ({
      aiLayerVisibility: { ...state.aiLayerVisibility, ...partial },
    })),
  setSelectedAIOverlayId: (id) => set({ selectedAIOverlayId: id }),
  setAIShowAlternateWave: (show) => set({ aiShowAlternateWave: show }),
  setAIShowAlternateHarmonic: (show) => set({ aiShowAlternateHarmonic: show }),
  toggleAIZoneVisibility: (zoneId) =>
    set((state) => ({
      aiZones: state.aiZones.map((z, idx) =>
        (z.id || `z-${idx}`) === zoneId ? { ...z, visible: z.visible === false } : z
      ),
      aiAnalysis: state.aiAnalysis
        ? {
            ...state.aiAnalysis,
            zones: state.aiAnalysis.zones.map((z, idx) =>
              (z.id || `z-${idx}`) === zoneId ? { ...z, visible: z.visible === false } : z
            ),
          }
        : null,
    })),
  applyAIAnalysisPayload: (payload) => {
    if (!payload) {
      set({
        aiAnalysis: null,
        selectedAIOverlayId: null,
        aiShowAlternateWave: false,
        aiShowAlternateHarmonic: false,
        aiZones: [],
        aiBias: "neutral",
        aiSummaryAr: "",
        aiSummaryEn: "",
        aiBannerVisible: false,
      });
      return;
    }
    const derived = normalizeSelectedSchools(payload.selectedSchools ?? payload.school);
    // Keep array identity when unchanged so effects keyed on it don't re-fire (scan loops)
    const cur = get().selectedSchools;
    const nextSchools =
      cur.length === derived.length && cur.every((s, i) => s === derived[i]) ? cur : derived;
    const nextLayers = getDefaultLayersForSchools(nextSchools);
    if (nextSchools.length === 1 && nextSchools[0] === "fibonacci" && payload.zones.length > 0) {
      nextLayers.zones = true;
    }
    set({
      aiAnalysis: payload,
      selectedAIOverlayId: null,
      aiShowAlternateWave: false,
      aiShowAlternateHarmonic: false,
      aiSchool: deriveLegacySchool(nextSchools),
      selectedSchools: nextSchools,
      aiLayerVisibility: nextLayers,
      aiZones: payload.zones,
      aiBias: payload.bias,
      aiSummaryAr: payload.summaryAr,
      aiSummaryEn: payload.summaryEn,
      aiBannerVisible: true,
    });
  },
  applyAIAnalysis: (zones, bias, summaryAr = "", summaryEn = "") =>
    set({
      aiAnalysis: null,
      selectedAIOverlayId: null,
      aiZones: zones,
      aiBias: bias,
      aiSummaryAr: summaryAr,
      aiSummaryEn: summaryEn,
      aiBannerVisible: zones.length > 0 || Boolean(summaryAr || summaryEn),
    }),
  clearAIAnalysis: () =>
    set({
      aiHistory: [],
      aiAnalysis: null,
      aiZones: [],
      aiBias: "neutral",
      aiSummaryAr: "",
      aiSummaryEn: "",
      selectedAIOverlayId: null,
    }),
  resetAI: () => set(createInitialAIState()),
}));
