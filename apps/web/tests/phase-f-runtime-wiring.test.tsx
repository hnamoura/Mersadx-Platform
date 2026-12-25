import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  dispatchUserPrompt,
  getChatSlot,
  registerActionExecutor,
  registerAppStoreBridge,
  registerChatSlot,
  registerTier2Transport,
  resetActionBusForTests,
  RIGHT_RAIL_OPEN_TAB_EVENT,
} from "@/lib/ai-chat/action-bus";
import { parseTier1Command } from "@/lib/ai-chat/tier1-parser";
import {
  callAIChatEndpoint,
  normalizeAIChatResponse,
} from "@/lib/ai-chat/tier2-client";
import { injectScriptPayload } from "@/lib/ai-chat/script-injector";
import { executeApplyScreenerFilter } from "@/lib/ai-chat/screener-bridge";
import { registerChartExecutors } from "@/lib/ai-chat/chart-snapshot";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useUIStore } from "@/lib/stores/ui-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { ConfirmationCard } from "@/components/ai-chat/ConfirmationCard";
import { MersadAIChat } from "@/components/ai-chat/MersadAIChat";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import type { ActionExecutionContext } from "@/lib/ai-chat/types";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  usePathname: () => "/chart",
}));

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ToastProvider>
      <LocaleProvider defaultLocale="en">
        <ChartProvider>{ui}</ChartProvider>
      </LocaleProvider>
    </ToastProvider>
  );
}

describe("Phase F end-to-end runtime wiring regressions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    resetActionBusForTests();
    useAIChatStore.getState().resetStore();
    useUIStore.getState().resetUI();
    useDrawingStore.getState().resetDrawings();
    useMarketStore.getState().resetMarket();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does NOT swallow compound AR/EN prompts in Tier-1 parser", () => {
    expect(parseTier1Command("افتح الذهب 4 ساعات وحلل الشارت")).toBeNull();
    expect(parseTier1Command("افتح الذهب 4 ساعات وارسم المستويات")).toBeNull();
    expect(parseTier1Command("open gold 4h and draw levels")).toBeNull();
    expect(parseTier1Command("open gold 4h and add RSI")).toBeNull();
    expect(parseTier1Command("light mode and open screener")).toBeNull();

    // Pure single-intent commands stay fast on Tier 1
    expect(parseTier1Command("افتح الذهب 4 ساعات")?.intent).toBe("symbol_timeframe");
    expect(parseTier1Command("open gold on 4 hours")?.intent).toBe("symbol_timeframe");
    expect(parseTier1Command("light mode")?.intent).toBe("theme");
    expect(parseTier1Command("open news")?.intent).toBe("open_panel");
  });

  it("reactively renders plugin slots in MersadAIChat when registered after mount", () => {
    renderWithProviders(<MersadAIChat />);

    act(() => {
      useAIChatStore.getState().setOpen(true);
    });
    expect(screen.queryByTestId("mock-voice-slot")).toBeNull();

    act(() => {
      registerChatSlot("voice_input", () => (
        <button type="button" data-testid="mock-voice-slot">
          Mic
        </button>
      ));
    });

    expect(getChatSlot("voice_input")).toBeDefined();
    expect(screen.getByTestId("mock-voice-slot")).toBeTruthy();
  });

  it("normalizes snake_case and camelCase AI chat responses without losing fields", () => {
    const normalized = normalizeAIChatResponse({
      reply: "Summary",
      disclaimer: "Educational only",
      actions: [
        {
          type: "open_panel",
          targetAnchor: "right-rail-tab-news",
          labelAr: "الأخبار",
          labelEn: "News",
          params: { panel: "news" },
        },
      ],
      citations: [
        {
          title: "Fed Update",
          source: "Reuters",
          published_at: "2026-12-20T18:00:00Z",
          url: "https://example.com/fed",
          kind: "news",
        },
      ],
      script_payload: {
        title: "AI EMA",
        language: "mersadscript",
        code: 'indicator "AI EMA" overlay\nlet e = ema(close, 20)\ndraw e name "E" color sky',
        overlay: true,
        auto_run: true,
        auto_add_to_chart: true,
      },
      confirmation_required: {
        kind: "create_alert",
        title_ar: "تنبيه",
        title_en: "Alert",
        summary_ar: "BTC @ 70k",
        summary_en: "BTC @ 70k",
        action: { type: "draft_alert", params: { symbol: "BTCUSDT", price: 70000 } },
      },
      quota_remaining: 7,
      provider: "groq",
    });

    expect(normalized.actions[0].target_anchor).toBe("right-rail-tab-news");
    expect(normalized.actions[0].label_en).toBe("News");
    expect(normalized.citations[0].published_at).toBe("2026-12-20T18:00:00Z");
    expect(normalized.script_payload?.auto_add_to_chart).toBe(true);
    expect(normalized.confirmation_required?.title_en).toBe("Alert");
    expect(normalized.quota_remaining).toBe(7);
  });

  it("shows clear bilingual messages for 503 and network errors in callAIChatEndpoint", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "GROQ_API_KEY not configured" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      })
    );

    await expect(
      callAIChatEndpoint(
        {
          message: "analyze gold",
          locale: "ar",
          route: "/chart",
          history: [],
        },
        "ar"
      )
    ).rejects.toThrow("خدمة الذكاء غير متاحة حالياً");

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      callAIChatEndpoint(
        {
          message: "analyze gold",
          locale: "en",
          route: "/chart",
          history: [],
        },
        "en"
      )
    ).rejects.toThrow("Could not reach the MersadX AI server");
  });

  it("queues script injection payloads so dynamically mounted ScriptEditor never misses them", async () => {
    const validCode = [
      'indicator "Deferred RSI" pane',
      "let r = rsi(close, 14)",
      'draw r name "RSI" color sky',
    ].join("\n");

    // No window listener attached yet (simulating unmounted ScriptEditor chunk)
    const res = await injectScriptPayload({
      title: "Deferred RSI",
      language: "mersadscript",
      code: validCode,
      overlay: false,
      auto_run: true,
      auto_add_to_chart: true,
    });

    expect(res.ok).toBe(true);
    expect(useUIStore.getState().scriptEditorOpen).toBe(true);

    const queued = useAIChatStore.getState().consumePendingScriptInjection();
    expect(queued).not.toBeNull();
    expect(queued?.title).toBe("Deferred RSI");
    expect(queued?.code).toBe(validCode);
    expect(queued?.autoRun).toBe(true);
    expect(queued?.autoAddToChart).toBe(true);
    expect(useAIChatStore.getState().consumePendingScriptInjection()).toBeNull();
  });

  it("queues screener filters before navigation so /screener never misses them on mount", () => {
    const navigate = vi.fn();
    executeApplyScreenerFilter(
      {
        type: "apply_screener_filter",
        params: { filter: "strong-buy", sort: "rsi", order: "asc" },
      },
      {
        currentRoute: "/chart",
        locale: "en",
        navigate,
        setTheme: vi.fn(),
        setLocale: vi.fn(),
        tx: (_a, e) => e,
      }
    );

    expect(navigate).toHaveBeenCalledWith("/screener?filter=strong-buy&sort=rsi&order=asc");
    const queued = useAIChatStore.getState().consumePendingScreenerFilter();
    expect(queued).toEqual({ filter: "strong-buy", sort: "rsi", order: "asc" });
  });

  it("dispatches right-rail open event for unpinned tabs like news", async () => {
    let receivedTab: string | null = null;
    const handler = (ev: Event) => {
      receivedTab = (ev as CustomEvent<{ tab: string }>).detail?.tab ?? null;
    };
    window.addEventListener(RIGHT_RAIL_OPEN_TAB_EVENT, handler);
    try {
      const ctx: ActionExecutionContext = {
        currentRoute: "/chart",
        locale: "en",
        navigate: vi.fn(),
        setTheme: vi.fn(),
        setLocale: vi.fn(),
        tx: (_a, e) => e,
      };
      useAIChatStore.getState().setExecutionMode("instant");
      await dispatchUserPrompt("open news", ctx);
      expect(receivedTab).toBe("news");
    } finally {
      window.removeEventListener(RIGHT_RAIL_OPEN_TAB_EVENT, handler);
    }
  });

  it("routes auto_draw_analysis and destructive clear confirmations through AppStoreBridge", async () => {
    const addDrawingSpy = vi.fn();
    const clearDrawingsSpy = vi.fn();
    registerAppStoreBridge({
      addDrawing: addDrawingSpy,
      clearDrawings: clearDrawingsSpy,
    });
    registerChartExecutors();

    const ctx: ActionExecutionContext = {
      currentRoute: "/chart",
      locale: "en",
      navigate: vi.fn(),
      setTheme: vi.fn(),
      setLocale: vi.fn(),
      tx: (_a, e) => e,
    };

    const autoDrawAction = {
      type: "auto_draw_analysis" as const,
      params: {
        symbol: "BTCUSDT",
        schools: ["sr"],
        payload: {
          symbol: "BTCUSDT",
          timeframe: "1h",
          school: "sr",
          selectedSchools: ["sr"],
          bias: "bullish" as const,
          confidence: 80,
          keyLevels: [68000, 70000],
          zones: [],
        },
      },
    };
    const executor = registerActionExecutor("start_tour", () => ({ ok: true }));
    executor();
    const { executeChatAction } = await import("@/lib/ai-chat/action-bus");
    const drawRes = await executeChatAction(autoDrawAction, ctx, { skipCursor: true });
    expect(drawRes.ok).toBe(true);
    expect(addDrawingSpy).toHaveBeenCalledTimes(2);

    const confirmRes = await executeChatAction(
      { type: "clear_drawings", params: {} },
      ctx,
      { skipCursor: true }
    );
    expect(confirmRes.ok).toBe(true);
    expect(clearDrawingsSpy).toHaveBeenCalledTimes(1);
  });

  it("ConfirmationCard executes destructive clear via ChartProvider and confirms cleanly", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    useDrawingStore.getState().addDrawing({
      id: "d1",
      tool: "horizontal-line",
      points: [{ timestamp: 1_700_000_000_000, value: 65000 }],
      color: "#fff",
      visible: true,
      symbol: "BTCUSDT",
    });

    const msg = useAIChatStore.getState().addMessage({
      role: "assistant",
      tier: "system",
      content: "Confirm clear",
      confirmationStatus: "pending",
      confirmationRequired: {
        kind: "destructive",
        title_ar: "مسح",
        title_en: "Clear",
        summary_ar: "مسح الرسومات",
        summary_en: "Clear drawings",
        action: { type: "request_clear_drawings", params: {} },
      },
    });

    renderWithProviders(
      <ConfirmationCard
        messageId={msg.id}
        payload={msg.confirmationRequired!}
        status="pending"
        locale="en"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    fireEvent.click(screen.getByTestId("ai-chat-confirm-btn"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(useDrawingStore.getState().drawings).toHaveLength(0);
    expect(
      useAIChatStore.getState().messages.find((m) => m.id === msg.id)?.confirmationStatus
    ).toBe("confirmed");
  });

  it("reproduces BTCUSDT 1s -> 1h: never draws on stale 1s bars, waits for 1h, draws on 1h, and appends Arabic 2-scenario follow-up", async () => {
    const { registerChartSnapshotProvider, runPendingChartAnalysis } = await import(
      "@/lib/ai-chat/chart-snapshot"
    );
    registerChartExecutors();

    const setSymbolSpy = vi.fn((s: string) => useMarketStore.getState().setSymbol(s));
    const setTimeframeSpy = vi.fn((tf: any) => useMarketStore.getState().setTimeframe(tf));
    const drawnOnTimeframes: string[] = [];
    const addDrawingSpy = vi.fn(() => {
      drawnOnTimeframes.push(useMarketStore.getState().timeframe);
    });
    registerAppStoreBridge({
      setSymbol: setSymbolSpy,
      setTimeframe: setTimeframeSpy,
      addDrawing: addDrawingSpy,
    });

    // Active chart starts at BTCUSDT · 1s with 40 loaded 1s bars
    useMarketStore.getState().setSymbol("BTCUSDT");
    useMarketStore.getState().setTimeframe("1s");
    const makeBars = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        timestamp: 1_700_000_000_000 + i * 3_600_000,
        open: 94_000 + i * 25,
        high: 94_180 + i * 25,
        low: 93_850 + i * 25,
        close: 94_050 + i * 25,
        volume: 100 + i,
      }));
    let loadedTf = "1s";
    registerChartSnapshotProvider(() => ({
      symbol: "BTCUSDT",
      timeframe: loadedTf,
      bars: makeBars(40),
    }));

    // Simulate backend returning set_timeframe with `tf` alias + auto_draw_analysis missing `timeframe`
    registerTier2Transport(async () => ({
      reply: "جاري فتح مخطط BTCUSDT على الفاصل الزمني 1h، وسننتظر الشموع الحية لتحليل ورسم المستويات.",
      actions: [
        { type: "set_symbol", params: { symbol: "BTCUSDT" } },
        { type: "set_timeframe", params: { tf: "1h" } },
        { type: "auto_draw_analysis", params: { symbol: "BTCUSDT" } },
      ],
      citations: [],
      quota_remaining: 9,
      provider: "groq",
    }));

    const ctx: ActionExecutionContext = {
      currentRoute: "/chart",
      locale: "ar",
      navigate: vi.fn(),
      setTheme: vi.fn(),
      setLocale: vi.fn(),
      tx: (ar, en) => (ar ? ar : en),
    };

    await dispatchUserPrompt("افتح البتكوين ساعة، وحلل الشارت، ورسم المستويات", ctx);

    // 1. Timeframe switched through AppStoreBridge immediately to 1h
    expect(setTimeframeSpy).toHaveBeenCalledWith("1h");
    expect(useMarketStore.getState().timeframe).toBe("1h");

    // 2. Did NOT draw synchronously on stale 1s bars!
    expect(addDrawingSpy).not.toHaveBeenCalled();

    // 3. Pending analysis queued for BTCUSDT · 1h
    const pending = useAIChatStore.getState().consumePendingChartAnalysis();
    expect(pending).not.toBeNull();
    expect(pending?.symbol).toBe("BTCUSDT");
    expect(pending?.timeframe).toBe("1h");

    // 4. Live 1h candles arrive asynchronously -> draws on 1h and posts Arabic 2-scenario follow-up
    const runPromise = runPendingChartAnalysis(pending!, {
      pollMs: 15,
      timeoutMs: 1000,
      followupFn: vi.fn().mockResolvedValue({
        reply:
          "1) السيناريو الصاعد: اختراق 95200 يستهدف 96800 (إبطال عند 94400).\n2) السيناريو الهابط: كسر 94200 يستهدف 92600 (إبطال عند 95100).",
        disclaimer: "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول.",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      }),
    });

    await new Promise((r) => setTimeout(r, 40));
    loadedTf = "1h";

    const res = await runPromise;
    expect(res.ok).toBe(true);
    expect(res.drawingsAdded).toBeGreaterThan(0);
    expect(addDrawingSpy).toHaveBeenCalled();
    expect(drawnOnTimeframes.every((tf) => tf === "1h")).toBe(true);

    const lastMsg = useAIChatStore.getState().messages.at(-1)!;
    expect(lastMsg.role).toBe("assistant");
    expect(lastMsg.content).toContain("السيناريو الصاعد");
    expect(lastMsg.content).toContain("السيناريو الهابط");
    expect(lastMsg.disclaimer).toContain("تحليل تعليمي");
    registerChartSnapshotProvider(null);
  });
});
