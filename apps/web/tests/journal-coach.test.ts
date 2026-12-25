import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import * as React from "react";
import {
  MAX_JOURNAL_SUMMARY_TOKENS,
  buildCompactJournalSummary,
  buildEmptyJournalReply,
  estimateJournalSummaryTokens,
  isJournalCoachingIntent,
} from "@/lib/ai-chat/journal-coach";
import {
  SCREENER_APPLY_FILTER_EVENT,
  buildScreenerFilterUrl,
  executeApplyScreenerFilter,
  sanitizeScreenerFilter,
} from "@/lib/ai-chat/screener-bridge";
import { createJournalAwareTier2Transport } from "@/lib/ai-chat/f3-extensions";
import { ConfirmationCard } from "@/components/ai-chat/ConfirmationCard";
import { VoiceInputButton } from "@/components/ai-chat/VoiceInputButton";
import { useJournalStore } from "@/lib/stores/journal-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import type { ActionExecutionContext, ConfirmationPayload } from "@/lib/ai-chat/types";

const mockSetPrefillSymbol = vi.fn();
const mockSetPrefillAlertPrice = vi.fn();
const mockSetAlertsModalOpen = vi.fn();
const mockPlacePaperOrder = vi.fn();

vi.mock("@/lib/store", () => ({
  useChartStore: () => ({
    setPrefillSymbol: mockSetPrefillSymbol,
    setPrefillAlertPrice: mockSetPrefillAlertPrice,
    setAlertsModalOpen: mockSetAlertsModalOpen,
    placePaperOrder: mockPlacePaperOrder,
  }),
}));

function makeContext(route = "/chart", locale: "ar" | "en" = "en"): ActionExecutionContext {
  return {
    currentRoute: route,
    locale,
    navigate: vi.fn(),
    setTheme: vi.fn(),
    setLocale: vi.fn(),
    tx: (ar, en) => (locale === "ar" ? ar : en),
  };
}

function seedRichJournal() {
  const base = Date.UTC(2026, 10, 2, 9, 0, 0); // Monday 09:00 UTC (London)
  const hour = 3_600_000;
  const min = 60_000;

  usePaperStore.getState().setPaperOrders([
    {
      id: "po-1",
      symbol: "BTCUSDT",
      side: "buy",
      orderType: "market",
      qty: 0.1,
      entryPrice: 68000,
      exitPrice: 69500,
      status: "closed",
      realizedPnl: 150,
      rMultiple: 1.8,
      createdAt: base,
      closedAt: base + 2 * hour,
      setupTag: "Breakout",
    },
    {
      id: "po-2",
      symbol: "ETHUSDT",
      side: "sell",
      orderType: "market",
      qty: 1,
      entryPrice: 3500,
      exitPrice: 3620,
      status: "closed",
      realizedPnl: -120,
      rMultiple: -1.0,
      createdAt: base + 3 * hour,
      closedAt: base + 3 * hour + 20 * min,
      mistakeTag: "FOMO",
    },
    {
      id: "po-3",
      symbol: "SOLUSDT",
      side: "buy",
      orderType: "market",
      qty: 10,
      entryPrice: 170,
      exitPrice: 162,
      status: "closed",
      realizedPnl: -80,
      rMultiple: -0.9,
      createdAt: base + 3 * hour + 25 * min, // <= 30m after loss (revenge)
      closedAt: base + 3 * hour + 40 * min,
      mistakeTag: "FOMO",
    },
  ] as any);

  const journal = useJournalStore.getState();
  journal.addManualEntry({
    symbol: "XAUUSD",
    side: "buy",
    qty: 1,
    entryPrice: 2700,
    exitPrice: 2740,
    sl: 2680,
    tp: 2760,
    realizedPnl: 220,
    rMultiple: 2.0,
    openedAt: Date.UTC(2026, 10, 4, 14, 0, 0), // Wednesday 14:00 UTC (NY)
    closedAt: Date.UTC(2026, 10, 4, 17, 0, 0),
    setupTags: ["Breakout"],
    emotionTags: ["Calm"],
    mistakeTags: [],
    notes: "Clean NY breakout.",
  });
  journal.addManualEntry({
    symbol: "BTCUSDT",
    side: "buy",
    qty: 0.2,
    entryPrice: 67000,
    exitPrice: 68500,
    realizedPnl: 300,
    rMultiple: 2.4,
    openedAt: Date.UTC(2026, 10, 4, 14, 30, 0),
    closedAt: Date.UTC(2026, 10, 4, 16, 30, 0),
    setupTags: ["Breakout"],
    emotionTags: ["Disciplined"],
    mistakeTags: [],
    notes: "Followed plan.",
  });
  journal.addManualEntry({
    symbol: "EURUSD",
    side: "sell",
    qty: 10000,
    entryPrice: 1.09,
    exitPrice: 1.095,
    realizedPnl: -50,
    rMultiple: -0.7,
    openedAt: Date.UTC(2026, 10, 5, 2, 0, 0), // Thursday 02:00 UTC (Asia)
    closedAt: Date.UTC(2026, 10, 5, 2, 10, 0),
    setupTags: ["Scalp"],
    emotionTags: ["FOMO"],
    mistakeTags: ["FOMO"],
    notes: "Chased candle.",
  });
}

describe("journal-coach", () => {
  beforeEach(() => {
    useJournalStore.getState().resetJournal();
    usePaperStore.getState().resetPaper();
    useAIChatStore.getState().resetStore();
    useMarketStore.getState().setSymbol("BTCUSDT");
    vi.restoreAllMocks();
  });

  it("handles empty journal cleanly with zero fabricated stats", () => {
    const summary = buildCompactJournalSummary();
    expect(summary.tradeCount).toBe(0);
    expect(summary.winRate).toBe(0);
    expect(summary.profitFactor).toBeNull();
    expect(summary.bestWeekday).toBeNull();
    expect(summary.bestSession).toBeNull();
    expect(summary.holdEdge).toBeNull();
    expect(summary.topFindings).toEqual([]);
    expect(estimateJournalSummaryTokens(summary)).toBeLessThanOrEqual(
      MAX_JOURNAL_SUMMARY_TOKENS
    );
    expect(buildEmptyJournalReply("ar")).toContain("/journal");
    expect(buildEmptyJournalReply("en")).toContain("/journal");
  });

  it("builds a compact summary <= 220 tokens without raw trade list bloat", () => {
    seedRichJournal();
    const summary = buildCompactJournalSummary();
    const raw = JSON.stringify(summary);

    expect(summary.tradeCount).toBe(6);
    expect(summary.winRate).toBeGreaterThan(0);
    expect(summary.profitFactor).toBeGreaterThan(1);
    expect(summary.bestWeekday).not.toBeNull();
    expect(summary.worstWeekday).not.toBeNull();
    expect(summary.bestSession).not.toBeNull();
    expect(summary.holdEdge).not.toBeNull();
    expect(summary.topFindings.length).toBeGreaterThan(0);
    expect(summary.topFindings.length).toBeLessThanOrEqual(3);

    expect(estimateJournalSummaryTokens(summary)).toBeLessThanOrEqual(
      MAX_JOURNAL_SUMMARY_TOKENS
    );
    expect(raw).not.toContain("Clean NY breakout");
    expect(raw).not.toContain("entryPrice");
    expect(raw).not.toContain("exitPrice");
  });

  it("detects bilingual journal coaching intents", () => {
    expect(isJournalCoachingIntent("review my journal edge and win rate")).toBe(true);
    expect(isJournalCoachingIntent("راجع أدائي وعادات التداول في السجل")).toBe(true);
    expect(isJournalCoachingIntent("explain what RSI measures")).toBe(false);
  });

  it("returns instant local reply on empty journal and attaches journal_summary when trades exist", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        reply: "Your best edge is NY breakout.",
        actions: [],
        citations: [],
        quota_remaining: 9,
        provider: "groq",
      }),
    } as Response);

    const baseTransport = vi.fn().mockResolvedValue({
      reply: "base",
      actions: [],
      citations: [],
      quota_remaining: 9,
    });
    const wrapped = createJournalAwareTier2Transport(baseTransport);

    // 1. Empty journal -> zero network calls
    const emptyRes = await wrapped("review my journal edge", makeContext("/journal", "en"), []);
    expect(emptyRes.provider).toBe("local-journal-coach");
    expect(emptyRes.reply).toContain("no closed trades");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(baseTransport).not.toHaveBeenCalled();

    // 2. Non-journal prompt -> delegates to base transport
    await wrapped("what is inflation", makeContext("/chart", "en"), []);
    expect(baseTransport).toHaveBeenCalledTimes(1);

    // 3. Populated journal -> sends compact journal_summary payload
    seedRichJournal();
    const res = await wrapped("analyze my trading habits", makeContext("/journal", "en"), []);
    expect(res.reply).toBe("Your best edge is NY breakout.");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sentBody.journal_summary.tradeCount).toBe(6);
    expect(estimateJournalSummaryTokens(sentBody.journal_summary)).toBeLessThanOrEqual(
      MAX_JOURNAL_SUMMARY_TOKENS
    );
  });
});

describe("screener-bridge", () => {
  it("sanitizes screener filter params and builds a clean URL", () => {
    const clean = sanitizeScreenerFilter({
      filter: "rsi-oversold",
      sort: "rvol_desc",
      minVol: 10000000,
      sector: "defi",
      mode: "script",
    });
    expect(clean).toEqual({
      filter: "rsi-oversold",
      sort: "rvol",
      order: "desc",
      minVol: "10000000",
      sector: "defi",
      mode: "script",
    });

    const bad = sanitizeScreenerFilter({
      filter: "drop-table",
      sort: "hacked",
      minVol: -500,
      sector: "invalid-sector",
      mode: "other",
    });
    expect(bad).toEqual({});

    expect(buildScreenerFilterUrl(clean)).toBe(
      "/screener?filter=rsi-oversold&sort=rvol&order=desc&minVol=10000000&sector=defi&mode=script"
    );
  });

  it("navigates with query params when off /screener and dispatches live event when on /screener", () => {
    const offCtx = makeContext("/chart", "en");
    executeApplyScreenerFilter(
      {
        type: "apply_screener_filter",
        params: { filter: "strong-buy", sort: "score", order: "desc", minVol: "1000000" },
      },
      offCtx
    );
    expect(offCtx.navigate).toHaveBeenCalledWith(
      "/screener?filter=strong-buy&sort=score&order=desc&minVol=1000000"
    );

    const listener = vi.fn();
    window.addEventListener(SCREENER_APPLY_FILTER_EVENT, listener);
    try {
      const onCtx = makeContext("/screener?filter=all", "en");
      executeApplyScreenerFilter(
        {
          type: "apply_screener_filter",
          params: { filter: "gainers", mode: "ta" },
        },
        onCtx
      );
      expect(onCtx.navigate).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledTimes(1);
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({
        filter: "gainers",
        mode: "ta",
      });
    } finally {
      window.removeEventListener(SCREENER_APPLY_FILTER_EVENT, listener);
    }
  });
});

describe("ConfirmationCard", () => {
  beforeEach(() => {
    mockSetPrefillSymbol.mockReset();
    mockSetPrefillAlertPrice.mockReset();
    mockSetAlertsModalOpen.mockReset();
    mockPlacePaperOrder.mockReset();
    usePaperStore.getState().resetPaper();
    useAIChatStore.getState().resetStore();
    useDrawingStore.getState().resetDrawings();
  });

  it("commits create_alert once on Confirm and prevents double-click", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const payload: ConfirmationPayload = {
      kind: "create_alert",
      title_ar: "تأكيد تنبيه",
      title_en: "Confirm Alert",
      summary_ar: "BTCUSDT @ 70000",
      summary_en: "BTCUSDT @ 70000",
      action: {
        type: "draft_alert",
        params: { symbol: "btcusdt", price: 70000, condition: "above" },
      },
    };

    render(
      React.createElement(ConfirmationCard, {
        messageId: "m-alert",
        payload,
        status: "pending",
        locale: "en",
        onConfirm,
        onCancel,
      })
    );

    const confirmBtn = screen.getByTestId("ai-chat-confirm-btn");
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(mockSetPrefillSymbol).toHaveBeenCalledTimes(1);
    expect(mockSetPrefillSymbol).toHaveBeenCalledWith("BTCUSDT");
    expect(mockSetPrefillAlertPrice).toHaveBeenCalledWith(70000);
    expect(mockSetAlertsModalOpen).toHaveBeenCalledWith(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("ai-chat-confirm-status").textContent).toMatch(
      /Confirmed/i
    );
  });

  it("commits place_paper_order and opens paper terminal on Confirm", () => {
    mockPlacePaperOrder.mockReturnValue({ id: "order-1" });
    const onConfirm = vi.fn();
    const payload: ConfirmationPayload = {
      kind: "place_paper_order",
      title_ar: "تأكيد أمر ورقي",
      title_en: "Confirm Paper Order",
      summary_ar: "BUY BTCUSDT",
      summary_en: "BUY BTCUSDT",
      action: {
        type: "draft_paper_order",
        params: {
          symbol: "BTCUSDT",
          side: "buy",
          orderType: "market",
          qty: 0.1,
          price: 68500,
          sl: 67500,
          tp: 71000,
        },
      },
    };

    render(
      React.createElement(ConfirmationCard, {
        messageId: "m-order",
        payload,
        status: "pending",
        locale: "en",
        onConfirm,
        onCancel: vi.fn(),
      })
    );

    fireEvent.click(screen.getByTestId("ai-chat-confirm-btn"));

    expect(mockPlacePaperOrder).toHaveBeenCalledWith({
      symbol: "BTCUSDT",
      side: "buy",
      orderType: "market",
      qty: 0.1,
      marketPrice: 68500,
      limitPrice: undefined,
      sl: 67500,
      tp: 71000,
    });
    expect(usePaperStore.getState().paperTerminalOpen).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("cancels destructive clear_drawings without clearing drawings", () => {
    useMarketStore.getState().setSymbol("BTCUSDT");
    useDrawingStore.getState().addDrawing({
      id: "d-1",
      tool: "horizontal-line",
      symbol: "BTCUSDT",
      points: [{ timestamp: 1, value: 68000 }],
      color: "#2962ff",
      visible: true,
    });
    const onCancel = vi.fn();
    const payload: ConfirmationPayload = {
      kind: "destructive",
      title_ar: "مسح الرسومات",
      title_en: "Clear Drawings",
      summary_ar: "مسح جميع الرسومات",
      summary_en: "Clear unlocked drawings",
      action: { type: "request_clear_drawings", params: {} },
    };

    render(
      React.createElement(ConfirmationCard, {
        messageId: "m-del",
        payload,
        status: "pending",
        locale: "ar",
        onConfirm: vi.fn(),
        onCancel,
      })
    );

    fireEvent.click(screen.getByTestId("ai-chat-cancel-btn"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(useDrawingStore.getState().drawings).toHaveLength(1);
    expect(screen.getByTestId("ai-chat-confirm-status").textContent).toContain("تم الإلغاء");
  });
});

describe("VoiceInputButton", () => {
  const originalSR = (window as any).SpeechRecognition;
  const originalWebkitSR = (window as any).webkitSpeechRecognition;

  afterEach(() => {
    (window as any).SpeechRecognition = originalSR;
    (window as any).webkitSpeechRecognition = originalWebkitSR;
  });

  it("hides gracefully when SpeechRecognition is unsupported", () => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;

    const { container } = render(
      React.createElement(VoiceInputButton, { locale: "en", onTranscript: vi.fn() })
    );
    expect(container.innerHTML).toBe("");
  });

  it("captures continuous multi-chunk Arabic speech across unexpected onend without premature submit", () => {
    vi.useFakeTimers();
    try {
      const instances: any[] = [];
      class MockSpeechRecognition {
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
      (window as any).SpeechRecognition = MockSpeechRecognition;

      const onTranscript = vi.fn();
      const { rerender, unmount } = render(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "",
          stopSignal: 0,
          onTranscript,
        })
      );

      const btn = screen.getByTestId("ai-chat-voice-btn");
      fireEvent.click(btn);
      expect(instances).toHaveLength(1);
      expect(instances[0].lang).toBe("ar-SA");
      expect(instances[0].continuous).toBe(true);
      expect(instances[0].interimResults).toBe(true);
      expect(btn.getAttribute("title")).toContain("راجع النص أو قل أوكي أرسل");
      expect(screen.getByTestId("voice-listening-dot")).toBeTruthy();

      // Chunk 1 interim
      act(() => {
        instances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: false, 0: { transcript: "افتح البيتكوين" } }],
        });
      });
      expect(screen.getByTestId("voice-interim-preview").textContent).toContain(
        "افتح البيتكوين"
      );
      expect(onTranscript).toHaveBeenLastCalledWith("افتح البيتكوين");

      // Chunk 1 final — must NOT stop recording or auto-submit
      act(() => {
        instances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "افتح البيتكوين ساعة" } }],
        });
      });
      expect(onTranscript).toHaveBeenLastCalledWith("افتح البيتكوين ساعة");
      expect(btn.getAttribute("aria-pressed")).toBe("true");

      // Unexpected Chrome onend mid-sentence -> restarts transparently without losing chunk 1
      act(() => {
        instances[0].onend();
        vi.advanceTimersByTime(150);
      });
      expect(instances).toHaveLength(2);
      expect(btn.getAttribute("aria-pressed")).toBe("true");

      // Chunk 2 final after pause -> combines cleanly with zero duplicate chunks
      act(() => {
        instances[1].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "وحلل الشارت وارسم المستويات" } }],
        });
      });
      expect(onTranscript).toHaveBeenLastCalledWith(
        "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات"
      );

      // User clicks Stop -> keeps full combined text editable and stops cleanly
      fireEvent.click(btn);
      expect(btn.getAttribute("aria-pressed")).toBe("false");
      expect(onTranscript).toHaveBeenLastCalledWith(
        "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات"
      );

      // Re-open with pre-existing composer text and verify stopSignal stops cleanly
      rerender(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "ملاحظة:",
          stopSignal: 0,
          onTranscript,
        })
      );
      fireEvent.click(btn);
      const activeRec = instances[instances.length - 1];
      act(() => {
        activeRec.onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "افتح الذهب" } }],
        });
      });
      expect(onTranscript).toHaveBeenLastCalledWith("ملاحظة: افتح الذهب");

      rerender(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "ملاحظة: افتح الذهب",
          stopSignal: 1,
          onTranscript,
        })
      );
      expect(activeRec.stop).toHaveBeenCalledTimes(1);
      expect(btn.getAttribute("aria-pressed")).toBe("false");

      // Re-open and verify unmount aborts cleanly
      fireEvent.click(btn);
      const unmountRec = instances[instances.length - 1];
      unmount();
      expect(unmountRec.abort).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("prevents duplicate words in fallback SpeechRecognition when resultIndex advances or restarts echo tail", () => {
    const instances: any[] = [];
    class MockSR {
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
    (window as any).SpeechRecognition = MockSR;

    const onTranscript = vi.fn();
    render(
      React.createElement(VoiceInputButton, {
        locale: "ar",
        value: "",
        onTranscript,
      })
    );

    fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
    act(() => {
      instances[0].onresult({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: "افتح البيتكوين" } }],
      });
    });
    // Second event replays results[0] while resultIndex is 1 — must NOT duplicate
    act(() => {
      instances[0].onresult({
        resultIndex: 1,
        results: [
          { isFinal: true, 0: { transcript: "افتح البيتكوين" } },
          { isFinal: true, 0: { transcript: "البيتكوين ساعة" } },
        ],
      });
    });
    expect(onTranscript).toHaveBeenLastCalledWith("افتح البيتكوين ساعة");
  });

  it("strips bilingual trailing voice send phrases cleanly", async () => {
    const { stripTrailingSendPhrase } = await import("@/lib/ai-chat/voice-commands");
    expect(stripTrailingSendPhrase("افتح الذهب 4 ساعات أوكي أرسل")).toEqual({
      text: "افتح الذهب 4 ساعات",
      matched: true,
      phrase: "أوكي أرسل",
    });
    expect(stripTrailingSendPhrase("حلل البيتكوين، اوكي ابعت")).toEqual({
      text: "حلل البيتكوين",
      matched: true,
      phrase: "أوكي ابعت",
    });
    expect(stripTrailingSendPhrase("open gold 4h ok send")).toEqual({
      text: "open gold 4h",
      matched: true,
      phrase: "ok send",
    });
    expect(stripTrailingSendPhrase("افتح البيتكوين ساعة")).toEqual({
      text: "افتح البيتكوين ساعة",
      matched: false,
      phrase: null,
    });
    expect(stripTrailingSendPhrase("افتح البتكوين ساعة وحلل الشارت وارسم المستويات وكى أرسل")).toEqual({
      text: "افتح البتكوين ساعة وحلل الشارت وارسم المستويات",
      matched: true,
      phrase: "أوكي أرسل",
    });
    expect(stripTrailingSendPhrase("حلل الذهب، وكي ارسل!")).toEqual({
      text: "حلل الذهب",
      matched: true,
      phrase: "أوكي أرسل",
    });
    expect(stripTrailingSendPhrase("افتح الفضة أوك أرسل")).toEqual({
      text: "افتح الفضة",
      matched: true,
      phrase: "أوكي أرسل",
    });
    expect(stripTrailingSendPhrase("open gold 4h, okay send.")).toEqual({
      text: "open gold 4h",
      matched: true,
      phrase: "okay send",
    });
    expect(stripTrailingSendPhrase("explain book send")).toEqual({
      text: "explain book send",
      matched: false,
      phrase: null,
    });
  });

  it("triggers auto-send on 'وكى أرسل', strips it from live preview & submitted prompt, and trims trailing silent chunks", async () => {
    const { trimTrailingSilentChunks } = await import("@/components/ai-chat/VoiceInputButton");
    const c0 = new Blob(["hdr"], { type: "audio/webm" });
    const c1 = new Blob(["speech"], { type: "audio/webm" });
    const c2 = new Blob(["grace"], { type: "audio/webm" });
    const c3 = new Blob(["silence-1"], { type: "audio/webm" });
    const c4 = new Blob(["silence-2"], { type: "audio/webm" });
    expect(
      trimTrailingSilentChunks(
        [
          { blob: c0, timestampMs: 1000 },
          { blob: c1, timestampMs: 1250 },
          { blob: c2, timestampMs: 1800 },
          { blob: c3, timestampMs: 2200 },
          { blob: c4, timestampMs: 4500 },
        ],
        1250,
        600
      )
    ).toEqual([c0, c1, c2]);

    const origMR = (window as any).MediaRecorder;
    const origMD = navigator.mediaDevices;
    const srInstances: any[] = [];
    let mrStartArg: number | undefined;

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
        srInstances.push(this);
      }
    }
    class FakeMR {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: any = null;
      ondataavailable: any = null;
      onstop: any = null;
      static isTypeSupported = () => true;
      start(timeslice?: number) {
        mrStartArg = timeslice;
        this.state = "recording";
        this.onstart?.();
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["opus-hdr"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }

    (window as any).SpeechRecognition = FakeSR;
    (window as any).MediaRecorder = FakeMR;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "افتح البتكوين ساعة وحلل الشارت وارسم المستويات وكى أرسل",
          provider: "groq-whisper",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const onTranscript = vi.fn();
    const onAutoSubmit = vi.fn();
    try {
      render(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "",
          onTranscript,
          onAutoSubmit,
        })
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
      });
      expect(mrStartArg).toBe(250);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });

      await act(async () => {
        srInstances[0].onresult({
          resultIndex: 0,
          results: [
            {
              isFinal: true,
              0: { transcript: "افتح البتكوين ساعة وحلل الشارت وارسم المستويات وكى أرسل" },
            },
          ],
        });
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      // Neither live preview nor submitted prompt should contain "وكى أرسل"
      for (const call of onTranscript.mock.calls) {
        expect(String(call[0])).not.toContain("وكى أرسل");
      }
      expect(onAutoSubmit).toHaveBeenCalledTimes(1);
      expect(onAutoSubmit).toHaveBeenCalledWith(
        "افتح البتكوين ساعة وحلل الشارت وارسم المستويات"
      );
    } finally {
      (window as any).MediaRecorder = origMR;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: origMD,
      });
    }
  });

  it("dual-track voice shows live preview, strips 'أوكي أرسل', polishes with Whisper, and auto-submits", async () => {
    const origMR = (window as any).MediaRecorder;
    const origMD = navigator.mediaDevices;
    const srInstances: any[] = [];
    let mrInstance: any = null;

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
        srInstances.push(this);
      }
    }
    class FakeMR {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: any = null;
      ondataavailable: any = null;
      onstop: any = null;
      static isTypeSupported = () => true;
      constructor() {
        mrInstance = this;
      }
      start() {
        this.state = "recording";
        this.onstart?.();
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["opus-bytes"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }

    (window as any).SpeechRecognition = FakeSR;
    (window as any).MediaRecorder = FakeMR;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ text: "افتح الذهب 4 ساعات", provider: "groq-whisper" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const onTranscript = vi.fn();
    const onAutoSubmit = vi.fn();
    try {
      render(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "",
          onTranscript,
          onAutoSubmit,
        })
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
      });
      expect(mrInstance?.state).toBe("recording");
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(srInstances).toHaveLength(1);

      // Live words appear in composer BEFORE saying send phrase
      act(() => {
        srInstances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: false, 0: { transcript: "افتح الذهب 4 ساعات" } }],
        });
      });
      expect(onTranscript).toHaveBeenLastCalledWith("افتح الذهب 4 ساعات");
      expect(onAutoSubmit).not.toHaveBeenCalled();

      // User says "أوكي أرسل" -> stops both tracks, polishes via Whisper, auto-submits clean text
      await act(async () => {
        srInstances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "افتح الذهب 4 ساعات أوكي أرسل" } }],
        });
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const sentForm = fetchSpy.mock.calls[0][1]?.body as FormData;
      expect(sentForm.get("strip_send_command")).toBe("true");
      expect(onAutoSubmit).toHaveBeenCalledTimes(1);
      expect(onAutoSubmit).toHaveBeenCalledWith("افتح الذهب 4 ساعات");
    } finally {
      (window as any).MediaRecorder = origMR;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: origMD,
      });
    }
  });

  it("silence auto-send waits 2.5s, shows 2s countdown, cancels on speech resume, supports Edit, and submits on 0", () => {
    vi.useFakeTimers();
    try {
      const srInstances: any[] = [];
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
          srInstances.push(this);
        }
      }
      (window as any).SpeechRecognition = FakeSR;
      const origMR = (window as any).MediaRecorder;
      (window as any).MediaRecorder = undefined;

      const onTranscript = vi.fn();
      const onAutoSubmit = vi.fn();
      try {
        render(
          React.createElement(VoiceInputButton, {
            locale: "ar",
            value: "",
            onTranscript,
            onAutoSubmit,
          })
        );

        fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));

        // Never starts countdown before user speaks
        act(() => {
          vi.advanceTimersByTime(4000);
        });
        expect(screen.queryByTestId("voice-countdown-pill")).toBeNull();
        expect(onAutoSubmit).not.toHaveBeenCalled();

        // User speaks
        act(() => {
          srInstances[0].onresult({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "افتح البيتكوين" } }],
          });
        });

        // 2.6s silence triggers 2s countdown
        act(() => {
          vi.advanceTimersByTime(2600);
        });
        expect(screen.getByTestId("voice-countdown-pill")).toBeTruthy();
        expect(onAutoSubmit).not.toHaveBeenCalled();

        // Resuming speech cancels countdown immediately
        act(() => {
          srInstances[0].onresult({
            resultIndex: 1,
            results: [
              { isFinal: true, 0: { transcript: "افتح البيتكوين" } },
              { isFinal: true, 0: { transcript: "ساعة" } },
            ],
          });
        });
        expect(screen.queryByTestId("voice-countdown-pill")).toBeNull();

        // 2.6s silence again + click Edit -> stops without auto-submit, keeps text editable
        act(() => {
          vi.advanceTimersByTime(2600);
        });
        expect(screen.getByTestId("voice-countdown-pill")).toBeTruthy();
        fireEvent.click(screen.getByTestId("voice-countdown-cancel-btn"));
        expect(onAutoSubmit).not.toHaveBeenCalled();
        expect(onTranscript).toHaveBeenLastCalledWith("افتح البيتكوين ساعة");

        // Start again -> speak -> 2.6s silence -> 2s countdown hits 0 -> auto-submits!
        fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
        const rec2 = srInstances[srInstances.length - 1];
        act(() => {
          rec2.onresult({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "افتح الذهب" } }],
          });
        });
        act(() => {
          vi.advanceTimersByTime(2600);
        });
        expect(screen.getByTestId("voice-countdown-pill")).toBeTruthy();
        act(() => {
          vi.advanceTimersByTime(2100);
        });
        expect(onAutoSubmit).toHaveBeenCalledTimes(1);
        expect(onAutoSubmit).toHaveBeenCalledWith("افتح الذهب");
      } finally {
        (window as any).MediaRecorder = origMR;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows 'initializing' before 'recording' and keeps live preview when Whisper returns rejected_garble", async () => {
    const origMR = (window as any).MediaRecorder;
    const origMD = navigator.mediaDevices;
    const srInstances: any[] = [];
    let mrInstance: any = null;
    let resolveMic!: (stream: any) => void;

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
        srInstances.push(this);
      }
    }
    class FakeMR {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: any = null;
      ondataavailable: any = null;
      onstop: any = null;
      static isTypeSupported = () => true;
      constructor() {
        mrInstance = this;
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["opus-bytes"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }

    (window as any).SpeechRecognition = FakeSR;
    (window as any).MediaRecorder = FakeMR;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveMic = resolve;
            })
        ),
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ text: "", provider: "groq-whisper", rejected_garble: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const onTranscript = vi.fn();
    try {
      render(
        React.createElement(VoiceInputButton, {
          locale: "ar",
          value: "",
          onTranscript,
        })
      );

      // Click mic -> shows initializing while getUserMedia is pending
      fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
      expect(screen.getByTestId("voice-initializing-pill").textContent).toContain(
        "جاري فتح الميكروفون..."
      );
      expect(screen.queryByTestId("voice-recording-pill")).toBeNull();

      // Resolve getUserMedia -> still initializing until MediaRecorder.onstart fires
      await act(async () => {
        resolveMic({ getTracks: () => [{ stop: vi.fn() }] });
      });
      expect(screen.getByTestId("voice-initializing-pill")).toBeTruthy();
      expect(screen.queryByTestId("voice-recording-pill")).toBeNull();

      // Fire onstart -> brief 120ms warmup settle -> transitions to recording ("تحدث الآن...") and starts SpeechRecognition
      act(() => {
        mrInstance.onstart?.();
      });
      expect(screen.getByTestId("voice-initializing-pill")).toBeTruthy();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(screen.getByTestId("voice-recording-pill").textContent).toContain("تحدث الآن...");
      expect(srInstances).toHaveLength(1);

      // Live browser speech preview captured clean Arabic phrase
      act(() => {
        srInstances[0].onresult({
          resultIndex: 0,
          results: [{ isFinal: true, 0: { transcript: "احذف جميع الرسومات من على الشارت" } }],
        });
      });

      // Stop -> Whisper returns rejected_garble: true -> keeps clean live preview text!
      await act(async () => {
        fireEvent.click(screen.getByTestId("ai-chat-voice-btn"));
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const sentForm = fetchSpy.mock.calls[0][1]?.body as FormData;
      expect(sentForm.get("locale")).toBe("ar");
      expect(onTranscript).toHaveBeenLastCalledWith("احذف جميع الرسومات من على الشارت");
    } finally {
      (window as any).MediaRecorder = origMR;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: origMD,
      });
    }
  });
});
