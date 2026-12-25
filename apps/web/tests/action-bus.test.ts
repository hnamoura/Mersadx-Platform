import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  animateGhostCursorToAnchor,
  cancelChatAction,
  confirmChatAction,
  dispatchUserPrompt,
  executeChatAction,
  getChatSlot,
  registerActionExecutor,
  registerChatSlot,
  registerTier2Transport,
  resetActionBusForTests,
  shouldUseGhostCursor,
} from "@/lib/ai-chat/action-bus";
import type { ActionExecutionContext } from "@/lib/ai-chat/types";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useUIStore } from "@/lib/stores/ui-store";

function createMockContext(overrides: Partial<ActionExecutionContext> = {}): ActionExecutionContext {
  const locale = overrides.locale ?? "en";
  return {
    currentRoute: "/chart",
    locale,
    navigate: vi.fn(),
    setTheme: vi.fn(),
    setLocale: vi.fn(),
    tx: (ar, en) => (locale === "ar" ? ar : en),
    ...overrides,
  };
}

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("action-bus, safety gate, extension registry & ghost cursor", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetActionBusForTests();
    useAIChatStore.getState().resetStore();
    useMarketStore.getState().resetMarket();
    useIndicatorStore.getState().resetIndicators();
    useDrawingStore.getState().resetDrawings();
    useUIStore.getState().resetUI();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("handles Tier 1 commands with zero network calls and updates stores", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ctx = createMockContext({ currentRoute: "/chart" });
    useAIChatStore.getState().setExecutionMode("instant");

    const res = await dispatchUserPrompt("open gold on 4 hours", ctx);
    expect(res.tier).toBe("tier1");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(useMarketStore.getState().symbol).toBe("XAUUSD");
    expect(useMarketStore.getState().timeframe).toBe("4h");

    const msgs = useAIChatStore.getState().messages;
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe("user");
    expect(msgs[1]).toMatchObject({ role: "assistant", tier: "tier1" });
  });

  it("prepends navigation when issuing symbol command from non-chart route", async () => {
    const ctx = createMockContext({ currentRoute: "/screener" });
    useAIChatStore.getState().setExecutionMode("instant");

    await dispatchUserPrompt("افتح الذهب 4 ساعات", ctx);
    expect(ctx.navigate).toHaveBeenCalledWith("/chart?symbol=XAUUSD&interval=4h");
    expect(useMarketStore.getState().symbol).toBe("XAUUSD");
    expect(useMarketStore.getState().timeframe).toBe("4h");
  });

  it("executes core theme, locale, indicator, orderflow, drawings visibility & panel actions", async () => {
    const ctx = createMockContext();
    useAIChatStore.getState().setExecutionMode("instant");

    await dispatchUserPrompt("light mode", ctx);
    expect(ctx.setTheme).toHaveBeenCalledWith("light");

    await dispatchUserPrompt("switch to arabic", ctx);
    expect(ctx.setLocale).toHaveBeenCalledWith("ar");

    await dispatchUserPrompt("add RSI", ctx);
    expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "rsi" && i.visible)).toBe(true);

    await dispatchUserPrompt("enable footprint", ctx);
    expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "footprint" && i.visible)).toBe(true);

    await dispatchUserPrompt("volume bubbles", ctx);
    expect(useIndicatorStore.getState().activeIndicators.some((i) => i.defId === "volume-bubbles" && i.visible)).toBe(true);

    await dispatchUserPrompt("hide drawings", ctx);
    expect(useDrawingStore.getState().drawingsVisible).toBe(false);

    await dispatchUserPrompt("open script editor", ctx);
    expect(useUIStore.getState().scriptEditorOpen).toBe(true);

    await dispatchUserPrompt("open indicators", ctx);
    expect(useUIStore.getState().indicatorsModalOpen).toBe(true);

    await dispatchUserPrompt("open alerts", ctx);
    expect(useUIStore.getState().alertsModalOpen).toBe(true);

    const newsBtn = document.createElement("button");
    newsBtn.setAttribute("data-testid", "right-rail-tab-news");
    const clickSpy = vi.fn();
    newsBtn.addEventListener("click", clickSpy);
    document.body.appendChild(newsBtn);
    await dispatchUserPrompt("open news", ctx);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().rightRailCollapsed).toBe(false);
  });

  it("routes complex prompts to registered Tier 2 transport or shows friendly F1 notice", async () => {
    const ctx = createMockContext();
    const first = await dispatchUserPrompt("analyze gold and give two scenarios", ctx);
    expect(first.tier).toBe("system");
    expect(useAIChatStore.getState().messages.at(-1)?.content).toContain("Phase F2");

    const mockTransport = vi.fn().mockResolvedValue({
      reply: "Educational outlook ready.",
      disclaimer: "Educational analysis only.",
      actions: [{ type: "set_symbol", params: { symbol: "ETHUSDT" } }],
      citations: [],
      quota_remaining: 9,
      provider: "groq",
    });
    registerTier2Transport(mockTransport);

    const second = await dispatchUserPrompt("analyze ethereum outlook", ctx);
    expect(second.tier).toBe("tier2");
    expect(mockTransport).toHaveBeenCalledTimes(1);
    expect(useMarketStore.getState().symbol).toBe("ETHUSDT");
    expect(useAIChatStore.getState().quotaRemaining).toBe(9);
  });

  it("supports custom action executors and chat slot registration with cleanup", async () => {
    const customExec = vi.fn().mockReturnValue({ ok: true });
    const unregExec = registerActionExecutor("auto_draw_analysis", customExec);
    const ctx = createMockContext();

    await executeChatAction(
      { type: "auto_draw_analysis", params: { symbol: "BTCUSDT" } },
      ctx,
      { skipCursor: true }
    );
    expect(customExec).toHaveBeenCalledTimes(1);
    unregExec();

    const slotRenderer = () => "custom-citation";
    const unregSlot = registerChatSlot("news_citation", slotRenderer);
    expect(getChatSlot("news_citation")).toBe(slotRenderer);
    unregSlot();
    expect(getChatSlot("news_citation")).toBeUndefined();
  });

  it("executes clear drawings (+undo), explicit alerts, and paper orders hands-free while gating reset_paper_account", async () => {
    const ctx = createMockContext();
    const addAlertSpy = vi.fn();
    const placePaperOrderSpy = vi.fn();
    const resetPaperSpy = vi.fn();
    const { registerAppStoreBridge } = await import("@/lib/ai-chat/action-bus");
    registerAppStoreBridge({
      addAlert: addAlertSpy,
      placePaperOrder: placePaperOrderSpy,
      resetPaperAccount: resetPaperSpy,
    });

    // 1. Clear drawings via Tier 1 prompt -> executes IMMEDIATELY (ZERO ConfirmationCard)
    useDrawingStore.getState().addDrawing(
      {
        id: "d1",
        tool: "trendline",
        color: "#fff",
        visible: true,
        points: [],
      },
      "BTCUSDT"
    );
    await dispatchUserPrompt("clear drawings", ctx);
    expect(useDrawingStore.getState().drawings).toHaveLength(0);
    expect(useAIChatStore.getState().messages.at(-1)?.confirmationRequired).toBeUndefined();

    // Undo restores cleared drawing
    await dispatchUserPrompt("undo", ctx);
    expect(useDrawingStore.getState().drawings).toHaveLength(1);

    // 2. Explicit alert executes directly (no confirm gate)
    const alertRes = await executeChatAction(
      { type: "create_alert", params: { symbol: "BTCUSDT", price: 100000 } },
      ctx
    );
    expect(alertRes.gated).toBeUndefined();
    expect(addAlertSpy).toHaveBeenCalledTimes(1);

    // 3. Explicit paper order executes directly (no confirm gate)
    const orderRes = await executeChatAction(
      { type: "place_paper_order", params: { symbol: "ETHUSDT", side: "buy", qty: 1, marketPrice: 3500 } },
      ctx
    );
    expect(orderRes.gated).toBeUndefined();
    expect(placePaperOrderSpy).toHaveBeenCalledTimes(1);

    // 4. Irreversible reset_paper_account MUST remain confirmation-gated
    const resetRes = await executeChatAction(
      { type: "reset_paper_account", params: {} },
      ctx
    );
    expect(resetRes.gated).toBe(true);
    expect(resetPaperSpy).not.toHaveBeenCalled();
    const resetMsg = useAIChatStore.getState().messages.at(-1)!;
    expect(resetMsg.confirmationRequired?.kind).toBe("destructive");
    expect(resetMsg.confirmationStatus).toBe("pending");

    cancelChatAction(resetMsg.id);
    expect(useAIChatStore.getState().messages.at(-1)?.confirmationStatus).toBe("cancelled");
    expect(resetPaperSpy).not.toHaveBeenCalled();

    const resetRes2 = await executeChatAction({ type: "reset_paper_account", params: {} }, ctx);
    expect(resetRes2.gated).toBe(true);
    await confirmChatAction(useAIChatStore.getState().messages.at(-1)!.id, ctx);
    expect(resetPaperSpy).toHaveBeenCalledTimes(1);
  });

  it("handles guided vs instant mode, reduced motion, and missing/offscreen anchors", async () => {
    expect(shouldUseGhostCursor("guided")).toBe(true);
    expect(shouldUseGhostCursor("instant")).toBe(false);

    // Missing anchor resolves immediately without hanging
    const missing = await animateGhostCursorToAnchor("nonexistent-anchor", "Test", {
      glideMs: 5,
      clickMs: 5,
    });
    expect(missing).toBe(false);

    // Visible anchor in guided mode animates ghost cursor to element center
    const btn = document.createElement("button");
    btn.setAttribute("data-testid", "topbar-symbol-btn");
    btn.getBoundingClientRect = () =>
      ({
        left: 100,
        top: 20,
        right: 200,
        bottom: 50,
        width: 100,
        height: 30,
        x: 100,
        y: 20,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(btn);

    const moved = await animateGhostCursorToAnchor("topbar-symbol-btn", "Open Gold", {
      executionMode: "guided",
      glideMs: 5,
      clickMs: 5,
    });
    expect(moved).toBe(true);
    expect(useAIChatStore.getState().ghostCursor.x).toBe(150);
    expect(useAIChatStore.getState().ghostCursor.y).toBe(35);

    // Instant mode skips animation immediately
    const instantRes = await animateGhostCursorToAnchor("topbar-symbol-btn", "Open Gold", {
      executionMode: "instant",
      glideMs: 500,
      clickMs: 500,
    });
    expect(instantRes).toBe(false);

    // prefers-reduced-motion: reduce skips animation immediately
    mockMatchMedia(true);
    expect(shouldUseGhostCursor("guided")).toBe(false);
    const reducedRes = await animateGhostCursorToAnchor("topbar-symbol-btn", "Open Gold", {
      executionMode: "guided",
      glideMs: 500,
      clickMs: 500,
    });
    expect(reducedRes).toBe(false);
  });
});
