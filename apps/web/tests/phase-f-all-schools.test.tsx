import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { SELECTABLE_SCHOOLS, type AISchool } from "@/lib/ai/types";
import {
  resolveSchoolRequest,
} from "@/lib/ai-chat/school-resolver";
import {
  applyAutoDrawingsFromPayload,
  buildCompactChartSnapshot,
  registerChartSnapshotProvider,
  resolveCurrentChartSnapshot,
} from "@/lib/ai-chat/chart-snapshot";
import {
  dispatchUserPrompt,
  registerAppStoreBridge,
  resetActionBusForTests,
} from "@/lib/ai-chat/action-bus";
import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import { getAllowedLayerKeysForSchools, getDefaultLayersForSchools } from "@/lib/ai/types";
import { useAIStore } from "@/lib/stores/ai-store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { renderSafeMarkdown, MersadAIChat } from "@/components/ai-chat/MersadAIChat";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import type { ActionExecutionContext } from "@/lib/ai-chat/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/chart",
}));

const SCHOOL_SAMPLE_PROMPTS: Record<string, { ar: string; en: string }> = {
  elliott: { ar: "موجات إليوت", en: "elliott wave" },
  harmonic: { ar: "مدرسة الهارمونك", en: "harmonic" },
  wyckoff: { ar: "وايكوف", en: "wyckoff" },
  patterns: { ar: "النماذج الكلاسيكية", en: "classical patterns" },
  price_action: { ar: "برايس أكشن", en: "price action" },
  liquidity: { ar: "مدرسة السيولة", en: "liquidity" },
  divergence: { ar: "الدايفرجنس", en: "divergence" },
  volume_profile: { ar: "فوليوم بروفايل", en: "volume profile" },
  mtf: { ar: "الأطر الزمنية المتعددة", en: "mtf" },
  regime: { ar: "نظام السوق", en: "market regime" },
  gann_cycles: { ar: "زوايا جان", en: "gann cycles" },
  smc: { ar: "سمارت موني", en: "smc" },
  ict: { ar: "آي سي تي", en: "ict" },
  fibonacci: { ar: "فيبوناتشي", en: "fibonacci" },
  sr: { ar: "الدعم والمقاومة", en: "support and resistance" },
};

function makeBars(count = 60, start = 65_000) {
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.4) * 600 + i * 25;
    const open = start + wave;
    const close = open + (i % 2 === 0 ? 180 : -140);
    return {
      timestamp: 1_700_000_000_000 + i * 3_600_000,
      open,
      high: Math.max(open, close) + 220,
      low: Math.min(open, close) - 210,
      close,
      volume: 1000 + (i % 7) * 250,
    };
  });
}

function makeCtx(locale: "ar" | "en" = "ar"): ActionExecutionContext {
  return {
    currentRoute: "/chart",
    locale,
    navigate: vi.fn(),
    setTheme: vi.fn(),
    setLocale: vi.fn(),
    tx: (ar, en) => (locale === "ar" ? ar : en),
  };
}

describe("Phase F ALL 15 AI schools, hands-free execution & chart controls", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetActionBusForTests();
    registerChartSnapshotProvider(null);
    useAIStore.getState().resetAI();
    useAIChatStore.getState().resetStore();
    useDrawingStore.getState().resetDrawings();
    useIndicatorStore.getState().resetIndicators();
    useMarketStore.getState().resetMarket();
    usePaperStore.getState().resetPaper();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("covers exactly all 15 canonical school IDs", () => {
    expect(SELECTABLE_SCHOOLS).toHaveLength(15);
    expect(Object.keys(SCHOOL_SAMPLE_PROMPTS).sort()).toEqual([...SELECTABLE_SCHOOLS].sort());
  });

  it.each([...SELECTABLE_SCHOOLS])(
    "resolves AR & EN aliases and scopes pre-flight snapshot for school: %s",
    (schoolId) => {
      const sample = SCHOOL_SAMPLE_PROMPTS[schoolId];
      expect(resolveSchoolRequest(sample.ar).schools).toContain(schoolId);
      expect(resolveSchoolRequest(sample.en).schools).toContain(schoolId);

      // Register live bars & verify pre-flight switches useAIStore BEFORE snapshot return
      registerChartSnapshotProvider(() => ({
        symbol: "BTCUSDT",
        timeframe: "1h",
        bars: makeBars(60),
      }));

      const snap = resolveCurrentChartSnapshot(`حلل الشارت بمدرسة ${sample.ar}`);
      expect(snap).not.toBeNull();
      expect(snap!.requestedSchools).toEqual([schoolId]);
      expect(useAIStore.getState().selectedSchools).toEqual([schoolId]);
      expect(snap!.schoolFindings).toHaveLength(1);
      expect(snap!.schoolFindings[0].school).toBe(schoolId);
      expect(["detected", "no_pattern"]).toContain(snap!.schoolFindings[0].status);

      // Distinct structural triggers (never equal to lastPrice)
      expect(snap!.bullCase).not.toBeNull();
      expect(snap!.bearCase).not.toBeNull();
      expect(snap!.bullCase!.trigger).toBeGreaterThan(snap!.lastPrice);
      expect(snap!.bullCase!.target).toBeGreaterThan(snap!.bullCase!.trigger);
      expect(snap!.bullCase!.invalidation).toBeLessThan(snap!.lastPrice);
      expect(snap!.bearCase!.trigger).toBeLessThan(snap!.lastPrice);
      expect(snap!.bearCase!.target).toBeLessThan(snap!.bearCase!.trigger);
      expect(snap!.bearCase!.invalidation).toBeGreaterThan(snap!.lastPrice);
    }
  );

  it("supports multi-school combo, 'all' reset, and lookback windows", () => {
    const combo = resolveSchoolRequest("حلل بـ SMC والهارمونيك معاً على آخر 200 شمعة");
    expect(combo.schools).toEqual(expect.arrayContaining(["smc", "harmonic"]));
    expect(combo.lookback).toBe(200);

    const allReq = resolveSchoolRequest("ارجع إلى الشامل كل المدارس");
    expect(allReq.schools).toBe("all");
  });

  it("replaces prior ai-promoted drawings while preserving manual user drawings", () => {
    const store = useDrawingStore.getState();
    store.addDrawing(
      {
        id: "manual-1",
        tool: "trendline",
        color: "#00ff00",
        visible: true,
        source: "user",
        points: [{ timestamp: 1_700_000_000_000, value: 64000 }],
      },
      "BTCUSDT"
    );
    store.addDrawing(
      {
        id: "old-ai-1",
        tool: "horizontal-line",
        color: "#ff0000",
        visible: true,
        source: "ai-promoted",
        points: [{ timestamp: 1_700_000_000_000, value: 66000 }],
      },
      "BTCUSDT"
    );

    const payload = analyzeChartLocally(makeBars(60), ["sr"] as AISchool[], "BTCUSDT", "1h");
    applyAutoDrawingsFromPayload(payload, "BTCUSDT", ["sr"]);

    const after = useDrawingStore.getState().drawings;
    expect(after.some((d) => d.id === "manual-1")).toBe(true);
    expect(after.some((d) => d.id === "old-ai-1")).toBe(false);
  });

  it("executes instant clear drawings + undo and clear AI-only drawings with ZERO ConfirmationCard", async () => {
    const ctx = makeCtx("ar");
    useDrawingStore.getState().addDrawing(
      {
        id: "manual-keep",
        tool: "trendline",
        color: "#22c55e",
        visible: true,
        source: "user",
        points: [],
      },
      "BTCUSDT"
    );
    useDrawingStore.getState().addDrawing(
      {
        id: "ai-drop",
        tool: "horizontal-line",
        color: "#a855f7",
        visible: true,
        source: "ai-promoted",
        points: [],
      },
      "BTCUSDT"
    );

    // Clear AI-only drawings keeps manual drawing intact
    await dispatchUserPrompt("امسح رسومات الذكاء الاصطناعي", ctx);
    expect(useAIChatStore.getState().messages.at(-1)?.confirmationRequired).toBeUndefined();
    expect(useDrawingStore.getState().drawings.map((d) => d.id)).toEqual(["manual-keep"]);

    // Undo restores AI drawing
    await dispatchUserPrompt("تراجع", ctx);
    expect(useDrawingStore.getState().drawings).toHaveLength(2);

    // Clear ALL drawings immediately with ZERO confirm card
    await dispatchUserPrompt("امسح الرسومات", ctx);
    expect(useDrawingStore.getState().drawings).toHaveLength(0);
    expect(useAIChatStore.getState().messages.at(-1)?.confirmationRequired).toBeUndefined();

    // Undo restores all 2 drawings
    await dispatchUserPrompt("تراجع", ctx);
    expect(useDrawingStore.getState().drawings).toHaveLength(2);
  });

  it("clears BOTH drawings AND live AI overlay on 'احذف جميع الرسومات من على الشارت' (keeping indicators) and restores BOTH on undo", async () => {
    const ctx = makeCtx("ar");
    const clearDrawingsSpy = vi.fn(() => {
      useDrawingStore.getState().clearDrawings("BTCUSDT");
    });
    const clearAIOverlaySpy = vi.fn(() => {
      useAIStore.getState().applyAIAnalysisPayload(null);
    });
    const setAIAnalysisSpy = vi.fn((payload) => {
      useAIStore.getState().applyAIAnalysisPayload(payload);
    });
    registerAppStoreBridge({
      clearDrawings: clearDrawingsSpy,
      clearAIOverlay: clearAIOverlaySpy,
      setAIAnalysis: setAIAnalysisSpy,
    });

    // Seed manual drawing + technical indicator (EMA) + live AI overlay (patterns/zones/invalidation)
    useDrawingStore.getState().addDrawing(
      {
        id: "manual-1",
        tool: "trendline",
        color: "#22c55e",
        visible: true,
        source: "user",
        points: [],
      },
      "BTCUSDT"
    );
    useIndicatorStore.getState().addIndicatorInstance({
      id: "ema-20",
      defId: "ema",
      visible: true,
      panel: "price",
      params: { period: 20 },
    });
    const aiPayload = analyzeChartLocally(makeBars(60), ["patterns"] as AISchool[], "BTCUSDT", "1h");
    useAIStore.getState().applyAIAnalysisPayload(aiPayload);
    expect(useAIStore.getState().aiAnalysis).not.toBeNull();
    expect(useAIStore.getState().aiBannerVisible).toBe(true);

    // Exact live QA phrase must hit Tier 1 clear_drawings (NEVER navigate('/chart'))
    const res = await dispatchUserPrompt("احذف جميع الرسومات من على الشارت", ctx);
    expect(res.tier).toBe("tier1");
    expect(ctx.navigate).not.toHaveBeenCalled();
    expect(clearDrawingsSpy).toHaveBeenCalledTimes(1);
    expect(clearAIOverlaySpy).toHaveBeenCalledTimes(1);
    expect(useDrawingStore.getState().drawings).toHaveLength(0);
    expect(useAIStore.getState().aiAnalysis).toBeNull();
    expect(useAIStore.getState().aiZones).toHaveLength(0);
    expect(useAIStore.getState().aiBannerVisible).toBe(false);
    // Standard technical indicators (EMA) stay untouched
    expect(useIndicatorStore.getState().activeIndicators.map((i) => i.defId)).toEqual(["ema"]);

    // Undo restores BOTH drawings AND live AI overlay
    await dispatchUserPrompt("تراجع", ctx);
    expect(useDrawingStore.getState().drawings.map((d) => d.id)).toEqual(["manual-1"]);
    expect(useAIStore.getState().aiAnalysis).not.toBeNull();
    expect(useAIStore.getState().aiBannerVisible).toBe(true);
    expect(setAIAnalysisSpy).toHaveBeenCalledTimes(1);
  });

  it("executes chart types, indicator removal, layout split, watchlist add/remove, and view actions", async () => {
    const ctx = makeCtx("ar");
    const viewSpy = vi.fn();
    registerAppStoreBridge({
      chartViewAction: viewSpy,
    });

    await dispatchUserPrompt("هايكين آشي", ctx);
    expect(useMarketStore.getState().chartType).toBe("heikin-ashi");

    await dispatchUserPrompt("قسم الشاشة لشارتين", ctx);
    expect(useMarketStore.getState().splitLayout).toBe("2x1");

    await dispatchUserPrompt("أضف سولانا لقائمة المراقبة", ctx);
    const wl = useMarketStore.getState().watchlists[0].symbols.map((s) => s.symbol);
    expect(wl).toContain("SOLUSDT");

    await dispatchUserPrompt("احذف سولانا من المفضلة", ctx);
    const wlAfter = useMarketStore.getState().watchlists[0].symbols.map((s) => s.symbol);
    expect(wlAfter).not.toContain("SOLUSDT");

    useIndicatorStore.getState().addIndicatorInstance({
      id: "rsi-1",
      defId: "rsi",
      visible: true,
      panel: "separate",
      params: {},
    });
    await dispatchUserPrompt("احذف RSI", ctx);
    expect(useIndicatorStore.getState().activeIndicators).toHaveLength(0);

    await dispatchUserPrompt("صور الشارت", ctx);
    expect(viewSpy).toHaveBeenCalledWith("screenshot");
  });

  it("renders **bold** and `code` markdown safely without literal asterisks or HTML injection", () => {
    const { container } = render(
      <div>{renderSafeMarkdown("سيناريو **اختراق أعلى** `BTCUSDT`\n- نقطة أولى")}</div>
    );
    expect(container.querySelector("strong")?.textContent).toBe("اختراق أعلى");
    expect(container.querySelector("code")?.textContent).toBe("BTCUSDT");
    expect(container.querySelector("li")?.textContent).toBe("نقطة أولى");
    expect(container.textContent).not.toContain("**");
  });

  it("shows TTS toggle button in MersadAIChat header (default OFF)", () => {
    render(
      <ToastProvider>
        <LocaleProvider defaultLocale="ar">
          <ChartProvider>
            <MersadAIChat />
          </ChartProvider>
        </LocaleProvider>
      </ToastProvider>
    );
    act(() => {
      useAIChatStore.getState().setOpen(true);
    });
    const ttsBtn = screen.getByTestId("ai-chat-tts-toggle");
    expect(ttsBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps compact snapshot within 550-token budget even for all 15 schools", () => {
    const { snapshot } = buildCompactChartSnapshot(makeBars(80), "BTCUSDT", "1h", {
      selectedSchools: [...SELECTABLE_SCHOOLS],
    });
    expect(snapshot.requestedSchools).toHaveLength(15);
    expect(Math.ceil(JSON.stringify(snapshot).length / 4)).toBeLessThanOrEqual(550);
  });

  it("resolves exact live clipped Arabic prompt 'الهارمونيك + الاس ام سي' to 2 schools, combines overlay + drawings + findings", () => {
    const livePrompt =
      "الشارت باستخدام مدرسة الهارمونيك، مدرسة الاس ام سي معا، معا، وارسم التحليل على الشارت";
    const resolved = resolveSchoolRequest(livePrompt);
    expect(resolved.hasAnalysisIntent).toBe(true);
    expect(resolved.schools).toEqual(expect.arrayContaining(["harmonic", "smc"]));
    expect(Array.isArray(resolved.schools) ? resolved.schools.length : 0).toBe(2);

    // Phonetic Arabic acronyms for smc, ict, mtf, sr (and 2222.SR does not false-match sr)
    expect(resolveSchoolRequest("حلل بمدرسة الاس ام سي").schools).toContain("smc");
    expect(resolveSchoolRequest("حلل بإس إم سي").schools).toContain("smc");
    expect(resolveSchoolRequest("سمارت مني وفجوة سعرية").schools).toContain("smc");
    expect(resolveSchoolRequest("حلل بآي سي تي").schools).toContain("ict");
    expect(resolveSchoolRequest("الاي سي تي").schools).toContain("ict");
    expect(resolveSchoolRequest("ام تي اف متعدد الفريمات").schools).toContain("mtf");
    expect(resolveSchoolRequest("اس ار الدعوم والمقاومات").schools).toContain("sr");
    expect(resolveSchoolRequest("حلل أرامكو 2222.SR").schools).toBeNull();

    // Even without 'ارسم' or 'حلل', 'باستخدام مدرسة ...' retains analysis intent
    expect(
      resolveSchoolRequest("الشارت باستخدام مدرسة الهارمونيك ومدرسة الاس ام سي").hasAnalysisIntent
    ).toBe(true);

    const bars = makeBars(80);
    registerChartSnapshotProvider(() => ({
      symbol: "BTCUSDT",
      timeframe: "1h",
      bars,
    }));

    const snap = resolveCurrentChartSnapshot(livePrompt);
    expect(snap).not.toBeNull();
    expect(snap!.requestedSchools).toEqual(expect.arrayContaining(["harmonic", "smc"]));
    expect(snap!.requestedSchools).toHaveLength(2);
    expect(snap!.schoolFindings.map((f) => f.school)).toEqual(
      expect.arrayContaining(["harmonic", "smc"])
    );
    expect(useAIStore.getState().selectedSchools).toEqual(
      expect.arrayContaining(["harmonic", "smc"])
    );
    expect(useAIStore.getState().selectedSchools).toHaveLength(2);

    // Multi-school layer visibility enables BOTH harmonic AND smc layers simultaneously
    const allowed = getAllowedLayerKeysForSchools(["harmonic", "smc"]);
    expect(allowed.has("harmonics")).toBe(true);
    expect(allowed.has("zones")).toBe(true);
    expect(allowed.has("structure")).toBe(true);
    const defaultLayers = getDefaultLayersForSchools(["harmonic", "smc"]);
    expect(defaultLayers.harmonics).toBe(true);
    expect(defaultLayers.zones).toBe(true);
    expect(defaultLayers.structure).toBe(true);

    // analyzeChartLocally + buildAutoDrawingsFromAI preserve structures from BOTH schools
    const payload = analyzeChartLocally(bars, ["harmonic", "smc"], "BTCUSDT", "1h");
    expect(payload.selectedSchools).toEqual(expect.arrayContaining(["harmonic", "smc"]));
    const autoDrawings = buildAutoDrawingsFromAI(
      payload,
      payload.zones ?? [],
      [],
      "BTCUSDT",
      ["harmonic", "smc"]
    );
    expect(autoDrawings.length).toBeGreaterThan(0);
    // SMC zones or breaks must be promoted alongside harmonic (never silently dropped)
    const hasSmcDrawing = autoDrawings.some(
      (d) =>
        d.tool === "rectangle" ||
        d.tool === "trendline"
    );
    expect(hasSmcDrawing).toBe(true);
  });
});
