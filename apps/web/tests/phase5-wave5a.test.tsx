import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, act } from "@testing-library/react";
import * as React from "react";
import {
  ASSET_CLASSES,
  TADAWUL_ASSETS,
  detectAssetClass,
  isDelayedSymbol,
  isCryptoSymbol,
  getCuratedAssets,
  getAssetIconSpec,
} from "@mersadx/shared";
import {
  applyPaperSpreadSlippage,
  calcPaperMarginRequired,
  calcPaperLiquidationPrice,
} from "@/lib/paper-trading";
import {
  BUILTIN_REPLAY_TEST_SCRIPTS,
  evaluateReplayStep,
  filterCandlesByDateRange,
} from "@/lib/replay-tester";
import { ReplayIndicatorTester } from "@/components/chart/ReplayIndicatorTester";
import { LiveRoomPanel } from "@/components/chart/LiveRoomPanel";
import { useLiveRoomVoice, type VoiceSignalPayload } from "@/lib/live-voice";
import { ChartProvider, useChartStore } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string): string | null => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", { value: localStorageMock });

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <ChartProvider>{children}</ChartProvider>
    </LocaleProvider>
  );
}

function buildTrendBars(count = 60): Candle[] {
  const start = Date.parse("2026-01-01T00:00:00Z");
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.35) * 6 + (i > 25 ? (i - 25) * 0.7 : -i * 0.25);
    const close = Number((100 + wave).toFixed(2));
    const open = Number((close - 0.6).toFixed(2));
    return {
      time: start + i * 86_400_000,
      open,
      high: Number((Math.max(open, close) + 1.4).toFixed(2)),
      low: Number((Math.min(open, close) - 1.4).toFixed(2)),
      close,
      volume: 1000 + i * 15,
    };
  });
}

describe("Phase 5 Wave 5A", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it("1. supports Tadawul (.SR) curated assets, tab definition, detection & icons", () => {
    const tab = ASSET_CLASSES.find((c) => c.value === "tadawul");
    expect(tab).toBeDefined();
    expect(tab?.delayed).toBe(true);
    expect(tab?.labelEn).toBe("Tadawul");

    expect(TADAWUL_ASSETS.length).toBeGreaterThanOrEqual(20);
    expect(getCuratedAssets("tadawul")).toBe(TADAWUL_ASSETS);
    expect(TADAWUL_ASSETS.some((a) => a.symbol === "2222.SR")).toBe(true);
    expect(TADAWUL_ASSETS.some((a) => a.symbol === "1120.SR")).toBe(true);

    expect(detectAssetClass("2222.SR")).toBe("tadawul");
    expect(detectAssetClass("9999.SR")).toBe("tadawul");
    expect(isDelayedSymbol("1120.SR")).toBe(true);
    expect(isCryptoSymbol("1120.SR")).toBe(false);

    const icon = getAssetIconSpec("2222.SR");
    expect(icon.kind).toBe("stock");
    expect(icon.countryIso2).toBe("sa");
    expect(icon.urls.some((u) => u.includes("domain=aramco.com"))).toBe(true);
  });

  it("2. enforces spread, slippage, margin check, and liquidation in paper trading", () => {
    // 10 bps spread (5 bps half-spread) + 5 bps slippage = 10 bps = 0.1%
    const buyEntry = applyPaperSpreadSlippage(100, "buy", true, 10, 5);
    expect(buyEntry).toBeCloseTo(100.1, 4);
    const buyExit = applyPaperSpreadSlippage(100, "buy", false, 10, 5);
    expect(buyExit).toBeCloseTo(99.9, 4);

    expect(calcPaperMarginRequired(1000, 2, 10)).toBe(200);
    expect(calcPaperLiquidationPrice(100, "buy", 10)).toBeCloseTo(91, 4);
    expect(calcPaperLiquidationPrice(100, "sell", 10)).toBeCloseTo(109, 4);
    expect(calcPaperLiquidationPrice(100, "buy", 1)).toBeUndefined();

    function PaperProbe() {
      const store = useChartStore();
      const [lastResult, setLastResult] = React.useState<string>("none");
      return (
        <div>
          <span data-testid="res">{lastResult}</span>
          <span data-testid="orders">{JSON.stringify(store.paperOrders)}</span>
          <span data-testid="bal">{store.paperAccount.balance}</span>
          <button
            data-testid="too-big"
            onClick={() => {
              store.setPaperLeverage(2);
              // Needs $15,000 margin > $10,000 balance -> rejected
              const id = store.placePaperOrder({
                symbol: "BTCUSDT",
                side: "buy",
                orderType: "market",
                qty: 1,
                marketPrice: 30000,
              });
              setLastResult(id ? "ok" : "rejected");
            }}
          />
          <button
            data-testid="open-lev"
            onClick={() => {
              store.setPaperLeverage(10);
              store.setPaperSpreadBps(10);
              store.setPaperSlippageBps(5);
              const id = store.placePaperOrder({
                symbol: "ETHUSDT",
                side: "buy",
                orderType: "market",
                qty: 10,
                marketPrice: 100,
              });
              setLastResult(id ?? "rejected");
            }}
          />
          <button
            data-testid="tick-liq"
            onClick={() => {
              // Price drops below liquidation price (~91.09)
              store.evaluatePaperTick("ETHUSDT", 90, 95, 89);
            }}
          />
        </div>
      );
    }

    const { getByTestId } = render(
      <Wrapper>
        <PaperProbe />
      </Wrapper>
    );

    fireEvent.click(getByTestId("too-big"));
    expect(getByTestId("res").textContent).toBe("rejected");

    fireEvent.click(getByTestId("open-lev"));
    expect(getByTestId("res").textContent).not.toBe("rejected");
    const ordersAfterOpen = JSON.parse(getByTestId("orders").textContent || "[]");
    expect(ordersAfterOpen).toHaveLength(1);
    expect(ordersAfterOpen[0].entryPrice).toBeCloseTo(100.1, 3);
    expect(ordersAfterOpen[0].leverage).toBe(10);
    expect(ordersAfterOpen[0].liquidationPrice).toBeCloseTo(91.091, 2);

    fireEvent.click(getByTestId("tick-liq"));
    const ordersAfterLiq = JSON.parse(getByTestId("orders").textContent || "[]");
    expect(ordersAfterLiq[0].status).toBe("closed");
    expect(ordersAfterLiq[0].closeReason).toBe("liquidation");
    expect(Number(getByTestId("bal").textContent)).toBeLessThan(10000);
  });

  it("3. evaluates Replay Indicator Tester on closed bars with live equity & trades + UI step", () => {
    const bars = buildTrendBars(60);
    const filtered = filterCandlesByDateRange(bars, "2026-01-10", "2026-02-20");
    expect(filtered.length).toBeGreaterThan(20);
    expect(filtered.length).toBeLessThan(bars.length);

    const strategyScript = BUILTIN_REPLAY_TEST_SCRIPTS[0];
    const stepEarly = evaluateReplayStep(bars, 15, strategyScript, 10000);
    const stepFull = evaluateReplayStep(bars, 60, strategyScript, 10000);
    expect(stepEarly.stepCount).toBe(15);
    expect(stepEarly.equityCurve).toHaveLength(15);
    expect(stepFull.stepCount).toBe(60);
    expect(stepFull.equityCurve).toHaveLength(60);
    expect(stepFull.trades.length).toBeGreaterThanOrEqual(stepEarly.trades.length);

    const indicatorScript = BUILTIN_REPLAY_TEST_SCRIPTS[1];
    const indSnap = evaluateReplayStep(bars, 60, indicatorScript, 10000);
    expect(indSnap.mode).toBe("signal_sim");
    expect(indSnap.equityCurve).toHaveLength(60);

    // Render component with custom script and step +1 bar
    function TesterHost() {
      const store = useChartStore();
      React.useEffect(() => {
        store.addCustomScriptToChart({
          title: "My Custom Replay EMA",
          overlay: true,
          source: BUILTIN_REPLAY_TEST_SCRIPTS[3].source,
          language: "mersadscript",
          result: { series: [], markers: [], alerts: [] },
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <ReplayIndicatorTester
          open
          onClose={() => {}}
          candles={bars}
          symbol="BTCUSDT"
        />
      );
    }

    const { getByTestId, getByLabelText, getByText } = render(
      <Wrapper>
        <TesterHost />
      </Wrapper>
    );

    expect(getByTestId("replay-indicator-tester")).toBeTruthy();
    const select = getByLabelText(/Select script|اختر السكربت/) as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((o) => o.textContent || "");
    expect(optionTexts.some((t) => t.includes("[BUILTIN]"))).toBe(true);
    expect(optionTexts.some((t) => t.includes("[CUSTOM]"))).toBe(true);
    expect(optionTexts.some((t) => t.includes("[STORE]"))).toBe(true);

    expect(getByText(/Bar 25\/60/)).toBeTruthy();
    fireEvent.click(getByLabelText(/Step \+1 bar|تقدم شمعة/));
    expect(getByText(/Bar 26\/60/)).toBeTruthy();
  });

  it("4. provides free WebRTC Live Room voice controls and Supabase Realtime signaling", async () => {
    const startVoice = vi.fn(async () => {});
    const toggleMicMute = vi.fn();
    const stopVoice = vi.fn();
    const joinVoice = vi.fn();
    const leaveVoice = vi.fn();
    const toggleSpeakerMute = vi.fn();

    const baseVoice = {
      voiceSupported: true,
      voiceActive: false,
      micMuted: false,
      listenerJoined: false,
      speakerMuted: false,
      hostVoiceAvailable: true,
      hostMicMuted: false,
      listenerCount: 2,
      voiceError: null,
      remoteAudioRef: { current: null },
      startVoice,
      stopVoice,
      toggleMicMute,
      joinVoice,
      leaveVoice,
      toggleSpeakerMute,
      handleSignal: vi.fn(),
      announceStatus: vi.fn(),
    };

    const { getByText, rerender } = render(
      <LocaleProvider>
        <LiveRoomPanel
          roomId="RM1"
          isHost
          messages={[]}
          onSendMessage={() => {}}
          onCloseOrStop={() => {}}
          voice={baseVoice}
        />
      </LocaleProvider>
    );

    fireEvent.click(getByText(/^(Voice|صوت)$/));
    expect(startVoice).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <LiveRoomPanel
          roomId="RM1"
          isHost
          messages={[]}
          onSendMessage={() => {}}
          onCloseOrStop={() => {}}
          voice={{ ...baseVoice, voiceActive: true }}
        />
      </LocaleProvider>
    );
    fireEvent.click(getByText(/^(On Air|مباشر)$/));
    expect(toggleMicMute).toHaveBeenCalledTimes(1);
    fireEvent.click(getByText(/^(End|إيقاف)$/));
    expect(stopVoice).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <LiveRoomPanel
          roomId="RM1"
          isHost={false}
          messages={[]}
          onSendMessage={() => {}}
          onCloseOrStop={() => {}}
          voice={baseVoice}
        />
      </LocaleProvider>
    );
    fireEvent.click(getByText(/^(Join Voice|استماع)$/));
    expect(joinVoice).toHaveBeenCalledTimes(1);

    // Verify signaling hook exchanges offer/answer over channel
    const sentSignals: VoiceSignalPayload[] = [];
    const mockChannel = {
      send: vi.fn((msg: any) => {
        if (msg?.event === "voice-signal") sentSignals.push(msg.payload);
      }),
    };

    class MockRTCPeerConnection {
      onicecandidate: ((ev: any) => void) | null = null;
      ontrack: ((ev: any) => void) | null = null;
      onconnectionstatechange: (() => void) | null = null;
      connectionState = "connected";
      addTrack = vi.fn();
      createOffer = vi.fn(async () => ({ type: "offer", sdp: "mock-offer" }));
      createAnswer = vi.fn(async () => ({ type: "answer", sdp: "mock-answer" }));
      setLocalDescription = vi.fn(async () => {});
      setRemoteDescription = vi.fn(async () => {});
      addIceCandidate = vi.fn(async () => {});
      close = vi.fn();
    }
    (window as any).RTCPeerConnection = MockRTCPeerConnection;
    (window as any).RTCSessionDescription = class {
      constructor(public init: any) {}
    };
    (window as any).RTCIceCandidate = class {
      constructor(public init: any) {}
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getAudioTracks: () => [{ enabled: true, stop: vi.fn() }],
          getTracks: () => [{ enabled: true, stop: vi.fn() }],
        })),
      },
    });

    let hookApi: ReturnType<typeof useLiveRoomVoice> | null = null;
    function HookProbe({ isHost }: { isHost: boolean }) {
      const v = useLiveRoomVoice({ roomId: "RM1", isHost, channel: mockChannel });
      hookApi = v;
      return null;
    }

    render(<HookProbe isHost />);
    await act(async () => {
      await hookApi!.startVoice();
    });
    expect(sentSignals.some((s) => s.kind === "host-voice-status" && s.enabled)).toBe(true);

    await act(async () => {
      hookApi!.handleSignal({ kind: "listener-join", listenerPeerId: "viewer-99" });
      await Promise.resolve();
    });
    expect(sentSignals.some((s) => s.kind === "offer" && s.to === "viewer-99")).toBe(true);
  });
});
