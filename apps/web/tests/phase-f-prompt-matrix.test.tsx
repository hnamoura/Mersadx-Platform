import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  dispatchUserPrompt,
  registerAppStoreBridge,
  registerTier2Transport,
  resetActionBusForTests,
  RIGHT_RAIL_OPEN_TAB_EVENT,
} from "@/lib/ai-chat/action-bus";
import {
  normalizeCryptoSymbolAlias,
  parseTier1Command,
} from "@/lib/ai-chat/tier1-parser";
import {
  buildDeterministicSnapshotSummary,
  registerChartExecutors,
  registerChartSnapshotProvider,
  runPendingChartAnalysis,
} from "@/lib/ai-chat/chart-snapshot";
import {
  injectScriptPayload,
  MAX_SILENT_REPAIR_ATTEMPTS,
  registerScriptExecutor,
} from "@/lib/ai-chat/script-injector";
import { registerScreenerBridge, SCREENER_APPLY_FILTER_EVENT } from "@/lib/ai-chat/screener-bridge";
import { callAIChatEndpoint } from "@/lib/ai-chat/tier2-client";
import { createJournalAwareTier2Transport } from "@/lib/ai-chat/f3-extensions";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useJournalStore } from "@/lib/stores/journal-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { useUIStore } from "@/lib/stores/ui-store";
import { ConfirmationCard } from "@/components/ai-chat/ConfirmationCard";
import { VoiceInputButton } from "@/components/ai-chat/VoiceInputButton";
import { MersadAIChat } from "@/components/ai-chat/MersadAIChat";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import type { ActionExecutionContext } from "@/lib/ai-chat/types";

type SimpleBarFixture = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const mockPush = vi.fn();
let mockPathname = "/screener";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  usePathname: () => mockPathname,
}));

function makeBars(symbolBase = 94_000, count = 48): SimpleBarFixture[] {
  const baseTs = Date.UTC(2026, 11, 1, 0, 0, 0);
  const out: SimpleBarFixture[] = [];
  let px = symbolBase;
  for (let i = 0; i < count; i++) {
    const delta = Math.sin(i * 0.4) * (symbolBase * 0.004) + (i % 2 === 0 ? symbolBase * 0.001 : -symbolBase * 0.0008);
    const open = px;
    const close = Math.max(1, open + delta);
    const high = Math.max(open, close) + symbolBase * 0.002;
    const low = Math.min(open, close) - symbolBase * 0.002;
    out.push({ timestamp: baseTs + i * 3_600_000, open, high, low, close, volume: 500 + i * 10 });
    px = close;
  }
  return out;
}

function makeCtx(route = "/chart", locale: "ar" | "en" = "ar"): ActionExecutionContext {
  return {
    currentRoute: route,
    locale,
    navigate: vi.fn(),
    setTheme: vi.fn(),
    setLocale: vi.fn(),
    tx: (ar, en) => (locale === "ar" ? ar : en),
  };
}

function renderChatWithProviders(locale: "ar" | "en" = "ar") {
  return render(
    <ToastProvider>
      <LocaleProvider defaultLocale={locale}>
        <ChartProvider>
          <MersadAIChat />
        </ChartProvider>
      </LocaleProvider>
    </ToastProvider>
  );
}

describe("Phase F — 30+ Bilingual Prompt & Mic Automated Test Matrix", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockPathname = "/screener";
    resetActionBusForTests();
    registerChartSnapshotProvider(null);
    useAIChatStore.getState().resetStore();
    useMarketStore.getState().resetMarket();
    useIndicatorStore.getState().resetIndicators();
    useDrawingStore.getState().resetDrawings();
    useJournalStore.getState().resetJournal();
    usePaperStore.getState().resetPaper();
    useUIStore.getState().resetUI();
    useAIChatStore.getState().setExecutionMode("instant");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── 1. Tier-1 Direct Commands (19 prompts: AR + EN + Dialect/Typos, from BOTH /chart & /screener) ──
  it("executes all 19 Tier-1 bilingual & dialect prompts with 0 LLM calls and auto-queues off-chart", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const cases: Array<{ prompt: string; route: string; check: (ctx: ActionExecutionContext) => void }> = [
      { prompt: "افتح الذهب 4 ساعات", route: "/chart", check: (c) => { expect(useMarketStore.getState().symbol).toBe("XAUUSD"); expect(useMarketStore.getState().timeframe).toBe("4h"); expect(c.navigate).not.toHaveBeenCalled(); } },
      { prompt: "open gold on 4 hours", route: "/screener", check: (c) => { expect(useMarketStore.getState().symbol).toBe("XAUUSD"); expect(useMarketStore.getState().timeframe).toBe("4h"); expect(c.navigate).toHaveBeenCalledWith("/chart?symbol=XAUUSD&interval=4h"); } },
      { prompt: "افتحلى بتكوين 4ساعات", route: "/screener", check: (c) => { expect(useMarketStore.getState().symbol).toBe("BTCUSDT"); expect(useMarketStore.getState().timeframe).toBe("4h"); expect(c.navigate).toHaveBeenCalledWith("/chart?symbol=BTCUSDT&interval=4h"); } },
      { prompt: "وريني الدهب 1ساعة", route: "/screener", check: (c) => { expect(useMarketStore.getState().symbol).toBe("XAUUSD"); expect(useMarketStore.getState().timeframe).toBe("1h"); expect(c.navigate).toHaveBeenCalledWith("/chart?symbol=XAUUSD&interval=1h"); } },
      { prompt: "switch btc 1hr", route: "/chart", check: () => { expect(useMarketStore.getState().symbol).toBe("BTCUSDT"); expect(useMarketStore.getState().timeframe).toBe("1h"); } },
      { prompt: "افتح أرامكو يومي", route: "/screener", check: (c) => { expect(useMarketStore.getState().symbol).toBe("2222.SR"); expect(useMarketStore.getState().timeframe).toBe("1d"); expect(c.navigate).toHaveBeenCalledWith("/chart?symbol=2222.SR&interval=1d"); } },
      { prompt: "خذني للسكرينر", route: "/chart", check: (c) => expect(c.navigate).toHaveBeenCalledWith("/screener") },
      { prompt: "take me to journal", route: "/chart", check: (c) => expect(c.navigate).toHaveBeenCalledWith("/journal") },
      { prompt: "افتح الأدوات", route: "/chart", check: (c) => expect(c.navigate).toHaveBeenCalledWith("/tools") },
      { prompt: "الوضع الفاتح", route: "/screener", check: (c) => expect(c.setTheme).toHaveBeenCalledWith("light") },
      { prompt: "dark mode", route: "/chart", check: (c) => expect(c.setTheme).toHaveBeenCalledWith("dark") },
      { prompt: "حول للعربي", route: "/chart", check: (c) => expect(c.setLocale).toHaveBeenCalledWith("ar") },
      { prompt: "switch to english", route: "/chart", check: (c) => expect(c.setLocale).toHaveBeenCalledWith("en") },
      { prompt: "افتح الأخبار", route: "/screener", check: (c) => { expect(c.navigate).toHaveBeenCalledWith("/chart"); expect(useAIChatStore.getState().consumePendingRightRailTab()).toBe("news"); } },
      { prompt: "افتحلي الاخبار", route: "/screener", check: (c) => { expect(c.navigate).toHaveBeenCalledWith("/chart"); expect(useAIChatStore.getState().consumePendingRightRailTab()).toBe("news"); } },
      { prompt: "شغل الفوتبرنت", route: "/screener", check: (c) => { expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "footprint")).toBe(true); expect(c.navigate).toHaveBeenCalledWith("/chart"); } },
      { prompt: "enable volume bubbles", route: "/chart", check: () => expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "volume-bubbles")).toBe(true) },
      { prompt: "أضف RSI", route: "/screener", check: (c) => { expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "rsi")).toBe(true); expect(c.navigate).toHaveBeenCalledWith("/chart"); } },
      { prompt: "أخفِ الرسومات", route: "/screener", check: (c) => { expect(useDrawingStore.getState().drawingsVisible).toBe(false); expect(c.navigate).toHaveBeenCalledWith("/chart"); } },
    ];

    for (const tc of cases) {
      useAIChatStore.getState().resetStore();
      useAIChatStore.getState().setExecutionMode("instant");
      useIndicatorStore.getState().resetIndicators();
      useDrawingStore.getState().resetDrawings();
      const ctx = makeCtx(tc.route, "ar");
      const res = await dispatchUserPrompt(tc.prompt, ctx);
      expect(res.tier, `Tier 1 expected for "${tc.prompt}"`).toBe("tier1");
      tc.check(ctx);
    }

    expect(fetchSpy).not.toHaveBeenCalled();

    // RightRail live event when on /chart
    let openedTab: string | null = null;
    const onTab = (e: Event) => {
      openedTab = (e as CustomEvent<{ tab: string }>).detail?.tab ?? null;
    };
    window.addEventListener(RIGHT_RAIL_OPEN_TAB_EVENT, onTab);
    try {
      await dispatchUserPrompt("افتح الأخبار", makeCtx("/chart", "ar"));
      expect(openedTab).toBe("news");
    } finally {
      window.removeEventListener(RIGHT_RAIL_OPEN_TAB_EVENT, onTab);
    }

    // Crypto alias helper safety
    expect(normalizeCryptoSymbolAlias("BTCUSD")).toBe("BTCUSDT");
    expect(normalizeCryptoSymbolAlias("BTC-USD")).toBe("BTCUSDT");
    expect(normalizeCryptoSymbolAlias("ethusd")).toBe("ETHUSDT");
    expect(normalizeCryptoSymbolAlias("sol")).toBe("SOLUSDT");
    expect(normalizeCryptoSymbolAlias("XAUUSD")).toBe("XAUUSD");
    expect(normalizeCryptoSymbolAlias("2222.SR")).toBe("2222.SR");
  });

  // ── 2. Compound Cross-Page Chart Analysis + Live Candle Waiter + Auto-Draw ──
  it("routes compound analysis prompts to Tier 2, queues pendingChartAnalysis, waits for live bars, draws levels, and falls back deterministically", async () => {
    registerChartExecutors();
    const addDrawingSpy = vi.fn();
    registerAppStoreBridge({ addDrawing: addDrawingSpy });

    const compoundPrompts = [
      "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات",
      "open gold 4h, read the chart, draw levels and give 2 scenarios",
      "حلل الشارت الحالي وارسم الدعوم والمقاومات",
    ];
    for (const p of compoundPrompts) {
      expect(parseTier1Command(p), `Must not swallow compound prompt: ${p}`).toBeNull();
    }

    // Simulate off-chart compound prompt returning BTCUSD (normalized to BTCUSDT)
    registerTier2Transport(async () => ({
      reply: "جارٍ فتح BTCUSDT (1h) وتحميل الشموع المباشرة.",
      actions: [
        { type: "set_symbol", params: { symbol: "BTCUSD" } },
        { type: "set_timeframe", params: { timeframe: "1h" } },
        { type: "auto_draw_analysis", params: { symbol: "BTCUSD", timeframe: "1h" } },
      ],
      citations: [],
      quota_remaining: 9,
      provider: "groq",
    }));

    const ctx = makeCtx("/screener", "ar");
    const res = await dispatchUserPrompt("افتح البيتكوين ساعة وحلل الشارت وارسم المستويات", ctx);
    expect(res.tier).toBe("tier2");
    expect(ctx.navigate).toHaveBeenCalledWith("/chart?symbol=BTCUSDT&interval=1h");
    expect(useMarketStore.getState().symbol).toBe("BTCUSDT");

    const queued = useAIChatStore.getState().consumePendingChartAnalysis();
    expect(queued).not.toBeNull();
    expect(queued?.symbol).toBe("BTCUSDT");
    expect(queued?.timeframe).toBe("1h");
    expect(queued?.drawLevels).toBe(true);

    // Simulate bars arriving after 1 poll delay
    let polls = 0;
    registerChartSnapshotProvider(() => {
      polls += 1;
      if (polls < 2) return { symbol: "BTCUSDT", timeframe: "1h", bars: [] };
      return { symbol: "BTCUSDT", timeframe: "1h", bars: makeBars(94_500, 60) };
    });

    const followupSpy = vi.fn().mockResolvedValue({
      reply: "1) صاعد فوق 95000 هدف 97000. 2) هابط دون 94000 هدف 91500.",
      disclaimer: "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول.",
      actions: [],
      citations: [],
      quota_remaining: 9,
      provider: "groq",
    });

    const runRes = await runPendingChartAnalysis(queued!, {
      pollMs: 10,
      timeoutMs: 1000,
      followupFn: followupSpy,
    });

    expect(runRes.ok).toBe(true);
    expect(runRes.usedFallback).toBe(false);
    expect(runRes.drawingsAdded).toBeGreaterThan(0);
    expect(addDrawingSpy).toHaveBeenCalled();
    expect(followupSpy).toHaveBeenCalledTimes(1);
    expect(followupSpy.mock.calls[0][0].mode).toBe("chart_followup");
    expect(followupSpy.mock.calls[0][0].chart_snapshot).not.toBeNull();

    // Verify deterministic bilingual 2-scenario fallback if LLM fails
    const failRun = await runPendingChartAnalysis(
      { symbol: "BTCUSDT", timeframe: "1h", prompt: "حلل الشارت", drawLevels: false, locale: "en" },
      {
        pollMs: 10,
        timeoutMs: 500,
        followupFn: vi.fn().mockRejectedValue(new Error("timeout")),
      }
    );
    expect(failRun.ok).toBe(true);
    expect(failRun.usedFallback).toBe(true);
    const fallbackMsg = useAIChatStore.getState().messages.at(-1)!;
    expect(fallbackMsg.content).toContain("Bullish scenario");
    expect(fallbackMsg.content).toContain("Bearish scenario");
    expect(fallbackMsg.content).not.toContain("CHART_SNAPSHOT");
    expect(fallbackMsg.disclaimer).toContain("Educational");

    // Sanity check deterministic helper directly in Arabic
    const detAr = buildDeterministicSnapshotSummary(failRun.snapshot!, "ar");
    expect(detAr.reply).toContain("السيناريو الصاعد");
    expect(detAr.reply).toContain("السيناريو الهابط");
    expect(detAr.disclaimer).toContain("تحليل تعليمي");
  });

  // ── 3. MersadScript & Pro JS (WASM) Generation + Auto-Repair + Off-Chart Open ──
  it("handles MersadScript & JS WASM scripts from /screener with auto-repair and capped retries", async () => {
    registerScriptExecutor();
    const ctx = makeCtx("/screener", "ar");

    const msRes = await injectScriptPayload(
      {
        title: "EMA 9 21",
        language: "mersadscript",
        code: 'indicator "EMA 9 21" overlay\nlet a = ema(close, 9)\nlet a = ema(close, 21)\ndraw a name "EMA" as hist color sky',
        overlay: true,
        auto_run: true,
        auto_add_to_chart: true,
      },
      { locale: "ar" }
    );
    expect(msRes.ok).toBe(true);
    expect(msRes.repairsApplied).toBeGreaterThan(0);
    expect(useUIStore.getState().scriptEditorOpen).toBe(true);
    expect(useAIChatStore.getState().consumePendingScriptInjection()?.autoAddToChart).toBe(true);

    // Off-chart open_script_editor navigates to /chart
    await dispatchUserPrompt("اكتب مؤشر بولنجر باند بلغة JS WASM وشغله", ctx);
    registerTier2Transport(async () => ({
      reply: "تم تجهيز مؤشر بولنجر باند.",
      actions: [
        {
          type: "open_script_editor",
          params: {
            title: "BB JS",
            language: "js_wasm",
            code: "function calculate(ctx) { return { series: [], markers: [], alerts: [] }; }",
            overlay: true,
            auto_run: true,
            auto_add_to_chart: true,
          },
        },
      ],
      citations: [],
      quota_remaining: 8,
      provider: "groq",
    }));
    await dispatchUserPrompt("write an RSI oversold strategy expert in MersadScript and run it", ctx);
    expect(ctx.navigate).toHaveBeenCalledWith("/chart");
    expect(MAX_SILENT_REPAIR_ATTEMPTS).toBe(2);
  });

  // ── 4. Screener Filtering (Off-Page & Live In-Page) ──
  it("supports off-page and live in-page screener filtering prompts", async () => {
    registerScreenerBridge();
    expect(parseTier1Command("خذني للسكرينر واعرض العملات ذات الحجم العالي")).toBeNull();
    expect(parseTier1Command("find oversold crypto pairs on 4h with volume over 1M")).toBeNull();
    expect(parseTier1Command("رتب الفرص حسب الأعلى تغيراً")).toBeNull();

    registerTier2Transport(async (prompt) => ({
      reply: "تم تطبيق الفلتر.",
      actions: [
        {
          type: "apply_screener_filter",
          params: prompt.includes("oversold")
            ? { filter: "rsi-oversold", minVol: "1000000" }
            : { filter: "high-vol", sort: "change", order: "desc" },
        },
      ],
      citations: [],
      quota_remaining: 8,
      provider: "groq",
    }));

    const offCtx = makeCtx("/chart", "en");
    await dispatchUserPrompt("find oversold crypto pairs on 4h with volume over 1M", offCtx);
    expect(offCtx.navigate).toHaveBeenCalledWith("/screener?filter=rsi-oversold&minVol=1000000");

    const liveListener = vi.fn();
    window.addEventListener(SCREENER_APPLY_FILTER_EVENT, liveListener);
    try {
      const onCtx = makeCtx("/screener", "ar");
      await dispatchUserPrompt("رتب الفرص حسب الأعلى تغيراً", onCtx);
      expect(onCtx.navigate).not.toHaveBeenCalled();
      expect(liveListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(SCREENER_APPLY_FILTER_EVENT, liveListener);
    }
  });

  // ── 5. Journal Edge Coaching (Empty vs Populated) ──
  it("replies locally on empty journal and attaches compact summary when populated", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        reply: "أفضل أداء لك يوم الأربعاء.",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      }),
    } as Response);

    const wrapped = createJournalAwareTier2Transport(vi.fn());
    const emptyAr = await wrapped("ليش بخسر يوم الجمعة؟ حلل يومياتي", makeCtx("/journal", "ar"), []);
    expect(emptyAr.provider).toBe("local-journal-coach");
    expect(fetchSpy).not.toHaveBeenCalled();

    useJournalStore.getState().addManualEntry({
      symbol: "BTCUSDT",
      side: "buy",
      qty: 0.1,
      entryPrice: 90000,
      exitPrice: 92000,
      realizedPnl: 200,
      rMultiple: 2,
      openedAt: Date.UTC(2026, 11, 2, 14, 0, 0),
      closedAt: Date.UTC(2026, 11, 2, 16, 0, 0),
      setupTags: ["Breakout"],
      emotionTags: ["Calm"],
      mistakeTags: [],
      notes: "Good trade",
    });

    const popEn = await wrapped("analyze my trading journal edge and worst session", makeCtx("/journal", "en"), []);
    expect(popEn.reply).toContain("الأربعاء");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  // ── 6. Safety Prompts Never Auto-Execute + Tours + Error Resilience ──
  it("gates alert/paper-order/clear-drawings prompts behind ConfirmationCard and handles 401/429/503/network errors", async () => {
    const safetyPrompts = [
      "ضع أمر تجريبي شراء BTC بـ 100 دولار مع وقف خسارة 2%",
      "نبهني لما البيتكوين يوصل 95000",
      "alert me when gold crosses 2700",
    ];
    for (const p of safetyPrompts) {
      expect(parseTier1Command(p), `Safety prompt must hit Tier 2: ${p}`).toBeNull();
    }
    expect(parseTier1Command("امسح كل الرسومات")?.actions[0]?.type).toBe("clear_drawings");
    expect(parseTier1Command("clear all drawings")?.actions[0]?.type).toBe("clear_drawings");

    // Verify 401, 429, 503, network error resilience
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "unauth" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "quota" }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "down" }), { status: 503 }))
      .mockRejectedValueOnce(new TypeError("offline"));

    await expect(callAIChatEndpoint({ message: "hi", locale: "ar", route: "/chart", history: [] }, "ar")).rejects.toThrow("تسجيل الدخول");
    await expect(callAIChatEndpoint({ message: "hi", locale: "en", route: "/chart", history: [] }, "en")).rejects.toThrow("quota");
    await expect(callAIChatEndpoint({ message: "hi", locale: "ar", route: "/chart", history: [] }, "ar")).rejects.toThrow("غير متاحة");
    await expect(callAIChatEndpoint({ message: "hi", locale: "en", route: "/chart", history: [] }, "en")).rejects.toThrow("Could not reach");

    // Feature explanations & tours route to Tier 2 cleanly
    for (const p of [
      "كيف أشغل الفوتبرنت وفقاعات الحجم؟",
      "show me how to use the script editor",
      "ابدأ جولة تعليمية عن التحليل بالذكاء الاصطناعي",
    ]) {
      expect(parseTier1Command(p)).toBeNull();
    }

    // Confirm double-click protection on ConfirmationCard
    useDrawingStore.getState().addDrawing({
      id: "d-keep",
      tool: "horizontal-line",
      symbol: "BTCUSDT",
      points: [{ timestamp: 1, value: 90000 }],
      color: "#fff",
      visible: true,
    });
    const onConfirm = vi.fn();
    render(
      <ToastProvider>
        <LocaleProvider defaultLocale="en">
          <ChartProvider>
            <ConfirmationCard
              messageId="m-1"
              status="pending"
              locale="en"
              onConfirm={onConfirm}
              onCancel={vi.fn()}
              payload={{
                kind: "destructive",
                title_ar: "مسح",
                title_en: "Clear",
                summary_ar: "مسح الرسومات",
                summary_en: "Clear drawings",
                action: { type: "request_clear_drawings", params: {} },
              }}
            />
          </ChartProvider>
        </LocaleProvider>
      </ToastProvider>
    );
    const btn = screen.getByTestId("ai-chat-confirm-btn");
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  // ── 7. Full Mic + Chat Integration: never submits until user presses Send ──
  it("integrates continuous mic into MersadAIChat composer and submits combined sentence only on Send", async () => {
    const instances: any[] = [];
    class FakeSR {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      start = vi.fn();
      stop = vi.fn();
      abort = vi.fn();
      constructor() {
        instances.push(this);
      }
    }
    const origSR = (window as any).SpeechRecognition;
    (window as any).SpeechRecognition = FakeSR;

    try {
      const { registerChatSlot } = await import("@/lib/ai-chat/action-bus");
      registerChatSlot("voice_input", (props) => React.createElement(VoiceInputButton, props));
      const tier2Spy = vi.fn().mockResolvedValue({
        reply: "تم الاستلام",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      });
      registerTier2Transport(tier2Spy);

      renderChatWithProviders("ar");
      fireEvent.click(screen.getByTestId("ai-chat-fab"));

      const voiceBtn = screen.getByTestId("ai-chat-voice-btn");
      fireEvent.click(voiceBtn);

      act(() => {
        instances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "افتح البيتكوين ساعة" } }],
        });
      });

      const input = screen.getByTestId("ai-chat-input") as HTMLInputElement;
      expect(input.value).toBe("افتح البيتكوين ساعة");
      expect(screen.queryAllByTestId("ai-chat-msg-user")).toHaveLength(0);

      act(() => {
        instances[0].onend();
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });
      act(() => {
        instances[1].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "وحلل الشارت وارسم المستويات" } }],
        });
      });

      expect(input.value).toBe("افتح البيتكوين ساعة وحلل الشارت وارسم المستويات");
      expect(screen.queryAllByTestId("ai-chat-msg-user")).toHaveLength(0);
      expect(tier2Spy).not.toHaveBeenCalled();

      // User clicks Send -> stops mic and submits full combined sentence once
      await act(async () => {
        fireEvent.click(screen.getByTestId("ai-chat-send-btn"));
      });
      expect(instances[1].stop).toHaveBeenCalledTimes(1);
      expect(tier2Spy).toHaveBeenCalledTimes(1);
      expect(tier2Spy.mock.calls[0][0]).toBe("افتح البيتكوين ساعة وحلل الشارت وارسم المستويات");
    } finally {
      (window as any).SpeechRecognition = origSR;
    }
  });

  // ── 8. Screenshot Bug Regression: /chart BTCUSDT · 1s -> switch to 1h -> draw levels -> Arabic-only follow-up ──
  it("switches /chart from BTCUSDT · 1s to 1h, runs auto_draw_analysis before completion, and posts Arabic-only 2-scenario follow-up", async () => {
    registerChartExecutors();
    const setSymbolSpy = vi.fn((s: string) => useMarketStore.getState().setSymbol(s));
    const setTimeframeSpy = vi.fn((tf: any) => useMarketStore.getState().setTimeframe(tf));
    const addDrawingSpy = vi.fn();
    registerAppStoreBridge({
      setSymbol: setSymbolSpy,
      setTimeframe: setTimeframeSpy,
      addDrawing: addDrawingSpy,
    });

    // Start stuck on /chart at BTCUSDT · 1s
    useMarketStore.getState().setSymbol("BTCUSDT");
    useMarketStore.getState().setTimeframe("1s");
    registerChartSnapshotProvider(() => ({
      symbol: useMarketStore.getState().symbol,
      timeframe: useMarketStore.getState().timeframe,
      bars: makeBars(95_000, 60),
    }));

    // Deliberately return auto_draw_analysis FIRST with non-canonical keys (`interval`, `ticker`)
    registerTier2Transport(async () => ({
      reply: "جارٍ فتح مخطط BTCUSDT على الإطار الزمني 1h، وسأنتظر ظهور الشموع الحية.",
      actions: [
        { type: "auto_draw_analysis", params: { ticker: "BTCUSD", interval: "1 ساعة" } },
        { type: "set_timeframe", params: { interval: "60" } },
        { type: "set_symbol", params: { ticker: "BTCUSD" } },
      ],
      citations: [],
      quota_remaining: 9,
      provider: "groq",
    }));

    const ctx = makeCtx("/chart", "ar");
    const res = await dispatchUserPrompt("افتح البيتكوين ساعه واحلل الشارت وارسم المستويات", ctx);
    expect(res.tier).toBe("tier2");

    // Verify bridge setters switched 1s -> 1h immediately
    expect(setSymbolSpy).toHaveBeenCalledWith("BTCUSDT");
    expect(setTimeframeSpy).toHaveBeenCalledWith("1h");
    expect(useMarketStore.getState().timeframe).toBe("1h");
    // Must NOT draw synchronously on pre-switch 1s bars when batch switched timeframe
    expect(addDrawingSpy).not.toHaveBeenCalled();
    expect(useAIChatStore.getState().consumePendingChartAnalysis()).toMatchObject({
      symbol: "BTCUSDT",
      timeframe: "1h",
      drawLevels: true,
    });

    // Now test delayed bars arriving via pendingChartAnalysis + Arabic-only follow-up
    addDrawingSpy.mockClear();
    useMarketStore.getState().setTimeframe("1s");
    let loaded1h = false;
    registerChartSnapshotProvider(() => ({
      symbol: "BTCUSDT",
      timeframe: loaded1h ? "1h" : "1s",
      bars: makeBars(95_000, 60),
    }));

    const pending = {
      symbol: "BTCUSDT",
      timeframe: "1h",
      prompt: "افتح البيتكوين ساعه واحلل الشارت وارسم المستويات",
      drawLevels: true,
      locale: "ar" as const,
    };

    const runPromise = runPendingChartAnalysis(pending, {
      pollMs: 15,
      timeoutMs: 1000,
      followupFn: vi.fn().mockResolvedValue({
        reply: "1) السيناريو الصاعد: فوق 95500 هدف 97000.\n2) السيناريو الهابط: دون 94200 هدف 92500.",
        disclaimer: "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول.",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      }),
    });

    await new Promise((r) => setTimeout(r, 40));
    loaded1h = true;

    const out = await runPromise;
    expect(out.ok).toBe(true);
    expect(addDrawingSpy).toHaveBeenCalled();
    const lastMsg = useAIChatStore.getState().messages.at(-1)!;
    expect(lastMsg.content).toContain("السيناريو الصاعد");
    expect(lastMsg.content).toContain("السيناريو الهابط");
    expect(lastMsg.content).not.toMatch(/Opening BTCUSDT|waiting for live/i);

    // Timeout fallback test: when 1h never arrives, falls back to loaded 1s bars with note & draws levels
    addDrawingSpy.mockClear();
    loaded1h = false;
    const timeoutOut = await runPendingChartAnalysis(pending, {
      pollMs: 15,
      timeoutMs: 60,
      followupFn: vi.fn().mockRejectedValue(new Error("offline")),
    });
    expect(timeoutOut.ok).toBe(true);
    expect(timeoutOut.usedFallback).toBe(true);
    expect(addDrawingSpy).toHaveBeenCalled();
    const timeoutMsg = useAIChatStore.getState().messages.at(-1)!;
    expect(timeoutMsg.content).toContain("ملاحظة:");
    expect(timeoutMsg.content).toContain("السيناريو الصاعد");
  });

  // ── 9. Groq Whisper MediaRecorder primary mode -> strictly manual Send ──
  it("transcribes audio via MediaRecorder + /api/v1/ai/transcribe into composer with zero auto-submit", async () => {
    const origMR = (window as any).MediaRecorder;
    const origMediaDevices = navigator.mediaDevices;
    const trackStopSpy = vi.fn();
    let recorderInstance: any = null;

    class FakeMediaRecorder {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: (() => void) | null = null;
      ondataavailable: ((ev: any) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported = () => true;
      constructor() {
        recorderInstance = this;
      }
      start() {
        this.state = "recording";
        this.onstart?.();
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["audio-bytes"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }

    (window as any).MediaRecorder = FakeMediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: trackStopSpy }],
        }),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "افتح البيتكوين ساعة وحلل الشارت",
          provider: "groq-whisper",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    try {
      const { registerChatSlot } = await import("@/lib/ai-chat/action-bus");
      registerChatSlot("voice_input", (props) => React.createElement(VoiceInputButton, props));
      const tier2Spy = vi.fn().mockResolvedValue({
        reply: "تم الاستلام",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      });
      registerTier2Transport(tier2Spy);

      renderChatWithProviders("ar");
      fireEvent.click(screen.getByTestId("ai-chat-fab"));

      const voiceBtn = screen.getByTestId("ai-chat-voice-btn");
      await act(async () => {
        fireEvent.click(voiceBtn);
      });
      expect(recorderInstance?.state).toBe("recording");
      // Brief 120ms audio warmup settle before flipping initializing -> recording cue
      expect(screen.getByTestId("voice-initializing-pill")).toBeTruthy();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(screen.getByTestId("voice-recording-pill")).toBeTruthy();

      await act(async () => {
        fireEvent.click(voiceBtn);
      });

      expect(trackStopSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String(fetchSpy.mock.calls[0][0])).toContain("/api/v1/ai/transcribe");
      const input = screen.getByTestId("ai-chat-input") as HTMLInputElement;
      expect(input.value).toBe("افتح البيتكوين ساعة وحلل الشارت");
      // STRICT MANUAL SEND: zero auto-submit
      expect(screen.queryAllByTestId("ai-chat-msg-user")).toHaveLength(0);
      expect(tier2Spy).not.toHaveBeenCalled();

      // Submits only when user clicks Send
      await act(async () => {
        fireEvent.click(screen.getByTestId("ai-chat-send-btn"));
      });
      expect(tier2Spy).toHaveBeenCalledTimes(1);
      expect(tier2Spy.mock.calls[0][0]).toBe("افتح البيتكوين ساعة وحلل الشارت");
    } finally {
      (window as any).MediaRecorder = origMR;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: origMediaDevices,
      });
    }
  });
});
