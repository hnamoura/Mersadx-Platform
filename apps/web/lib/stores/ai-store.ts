"use client";

import { create } from "zustand";
import type { AIAnalysis } from "@/lib/supabase";
import {
  getDefaultLayersForSchool,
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
export const useAIStore = create<AIStoreState>((set) => ({
  ...createInitialAIState(),
  setAIZones: (zones) => set({ aiZones: zones }),
  setAIBias: (bias) => set({ aiBias: bias }),
  setAISummaryAr: (summaryAr) => set({ aiSummaryAr: summaryAr }),
  setAISummaryEn: (summaryEn) => set({ aiSummaryEn: summaryEn }),
  setAISchoolState: (school) => set({ aiSchool: school }),
  setAISchool: (next) =>
    set({
      aiSchool: next,
      aiLayerVisibility: getDefaultLayersForSchool(next),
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
    const nextLayers = getDefaultLayersForSchool(payload.school);
    if (payload.school === "fibonacci" && payload.zones.length > 0) {
      nextLayers.zones = true;
    }
    set({
      aiAnalysis: payload,
      selectedAIOverlayId: null,
      aiShowAlternateWave: false,
      aiShowAlternateHarmonic: false,
      aiSchool: payload.school,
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
