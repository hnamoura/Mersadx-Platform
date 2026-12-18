import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAIStore } from "@/lib/stores/ai-store";
import type { AIAnalysisPayload, AIZone } from "@/lib/ai/types";
import type { AIAnalysis } from "@/lib/supabase";

const sampleZone: AIZone = {
  id: "z-1",
  type: "DEMAND",
  label: "Demand",
  price_low: 82000,
  price_high: 83000,
  time_start: 1700000000,
  time_end: 1700003600,
  color: "#16a34a",
  visible: true,
};

const samplePayload: AIAnalysisPayload = {
  id: "ai-1",
  symbol: "BTCUSDT",
  timeframe: "1h",
  school: "fibonacci",
  bias: "bullish",
  confidence: 0.78,
  summaryAr: "ملخص صاعد",
  summaryEn: "Bullish summary",
  zones: [sampleZone],
  primaryWave: null,
  alternateWave: null,
  structureBreaks: [],
  fibLevels: [],
  tradeSetup: null,
  invalidationPrice: null,
  source: "local",
  createdAt: "2026-12-19T00:00:00Z",
};

describe("useAIStore (Zustand slice)", () => {
  beforeEach(() => {
    useAIStore.getState().resetAI();
  });

  it("initializes with expected defaults", () => {
    const s = useAIStore.getState();
    expect(s.aiZones).toEqual([]);
    expect(s.aiBias).toBe("neutral");
    expect(s.aiSummaryAr).toBe("");
    expect(s.aiSummaryEn).toBe("");
    expect(s.aiSchool).toBe("confluence");
    expect(s.aiAnalysisLoading).toBe(false);
    expect(s.aiBannerVisible).toBe(true);
    expect(s.aiHistory).toEqual([]);
    expect(s.aiAnalysis).toBeNull();
    expect(s.selectedAIOverlayId).toBeNull();
    expect(s.aiShowAlternateWave).toBe(false);
    expect(s.aiShowAlternateHarmonic).toBe(false);
  });

  it("switches school and merges partial layer visibility", () => {
    const { result } = renderHook(() => useAIStore());
    act(() => result.current.setAISchool("elliott"));
    expect(result.current.aiSchool).toBe("elliott");
    expect(result.current.aiLayerVisibility.waves).toBe(true);

    act(() => result.current.setAILayerVisibility({ zones: false, structure: true }));
    expect(result.current.aiLayerVisibility.zones).toBe(false);
    expect(result.current.aiLayerVisibility.structure).toBe(true);
  });

  it("applies payload (including fibonacci zones auto-enable) and clears on null", () => {
    const { result } = renderHook(() => useAIStore());
    act(() => {
      result.current.setAIShowAlternateWave(true);
      result.current.setAIShowAlternateHarmonic(true);
      result.current.setSelectedAIOverlayId("ov-1");
      result.current.applyAIAnalysisPayload(samplePayload);
    });

    expect(result.current.aiSchool).toBe("fibonacci");
    expect(result.current.aiBias).toBe("bullish");
    expect(result.current.aiSummaryAr).toBe("ملخص صاعد");
    expect(result.current.aiSummaryEn).toBe("Bullish summary");
    expect(result.current.aiLayerVisibility.zones).toBe(true);
    expect(result.current.aiBannerVisible).toBe(true);
    expect(result.current.selectedAIOverlayId).toBeNull();
    expect(result.current.aiShowAlternateWave).toBe(false);
    expect(result.current.aiShowAlternateHarmonic).toBe(false);

    act(() => result.current.applyAIAnalysisPayload(null));
    expect(result.current.aiAnalysis).toBeNull();
    expect(result.current.aiZones).toEqual([]);
    expect(result.current.aiBias).toBe("neutral");
    expect(result.current.aiBannerVisible).toBe(false);
  });

  it("toggles zone visibility in both aiZones and aiAnalysis.zones", () => {
    const { result } = renderHook(() => useAIStore());
    act(() => result.current.applyAIAnalysisPayload(samplePayload));
    expect(result.current.aiZones[0].visible).toBe(true);

    act(() => result.current.toggleAIZoneVisibility("z-1"));
    expect(result.current.aiZones[0].visible).toBe(false);
    expect(result.current.aiAnalysis?.zones[0].visible).toBe(false);

    act(() => result.current.toggleAIZoneVisibility("z-1"));
    expect(result.current.aiZones[0].visible).toBe(true);
    expect(result.current.aiAnalysis?.zones[0].visible).toBe(true);
  });

  it("applies legacy analysis, filters history items, clears, and resets", () => {
    const { result } = renderHook(() => useAIStore());
    const hist: AIAnalysis[] = [
      {
        id: "h-1",
        user_id: "u-1",
        symbol: "BTCUSDT",
        timeframe: "1h",
        school: "confluence",
        zones_json: [],
        summary_ar: "أ",
        summary_en: "a",
        created_at: "2026-12-19T00:00:00Z",
      },
      {
        id: "h-2",
        user_id: "u-1",
        symbol: "ETHUSDT",
        timeframe: "1h",
        school: "confluence",
        zones_json: [],
        summary_ar: "ب",
        summary_en: "b",
        created_at: "2026-12-19T00:01:00Z",
      },
    ];

    act(() => {
      result.current.setAIHistory(hist);
      result.current.applyAIAnalysis([sampleZone], "bearish", "ملخص", "Summary");
    });
    expect(result.current.aiAnalysis).toBeNull();
    expect(result.current.aiBias).toBe("bearish");
    expect(result.current.aiBannerVisible).toBe(true);

    act(() => result.current.removeAIHistoryItem("h-1"));
    expect(result.current.aiHistory.map((h) => h.id)).toEqual(["h-2"]);

    act(() => result.current.clearAIAnalysis());
    expect(result.current.aiHistory).toEqual([]);
    expect(result.current.aiZones).toEqual([]);
    expect(result.current.aiBias).toBe("neutral");

    act(() => result.current.resetAI());
    expect(result.current.aiBannerVisible).toBe(true);
  });
});
