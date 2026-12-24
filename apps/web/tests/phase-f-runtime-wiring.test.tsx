import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  dispatchUserPrompt,
  getChatSlot,
  registerActionExecutor,
  registerAppStoreBridge,
  registerChatSlot,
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
        payload: {
          symbol: "BTCUSDT",
          timeframe: "1h",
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
      { type: "request_clear_drawings", params: {} },
      ctx,
      { confirmed: true, skipCursor: true }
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
});
