import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedQuote: vi.fn(async () => null),
    fetchUnifiedKlines: vi.fn(async () => ({
      klines: [],
      source: "Mock",
      delayed: false,
      supportsWs: false,
    })),
  };
});

import {
  ChartProvider,
  useChartStore,
  computeReplayTickParams,
  REPLAY_SPEEDS,
} from "@/lib/store";
import { useUIStore } from "@/lib/stores/ui-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartReplayBar } from "@/components/chart/ChartReplayBar";
import { TopBar, Footer } from "@/components/layout/shell";

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <QueryClientProvider client={qc}>
      <LocaleProvider>
        <ToastProvider>
          <ChartProvider>{children}</ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
  return Wrapper;
}

const ReplayIntegrationHarness: React.FC = () => {
  const {
    symbol,
    replayMode,
    setReplayMode,
    replayVisibleCount,
    setReplayVisibleCount,
    replayPlaying,
    setReplayPlaying,
    replaySpeed,
    setReplaySpeed,
    replayPickingBar,
    setReplayPickingBar,
    replayBlindMode,
    setReplayBlindMode,
    chartActionsRef,
  } = useChartStore();
  const [dateInput, setDateInput] = React.useState("2026-01-15");
  const [paperOpen, setPaperOpen] = React.useState(false);
  const [testerOpen, setTesterOpen] = React.useState(false);

  return (
    <div>
      <button
        type="button"
        data-testid="enter-replay-btn"
        onClick={() => setReplayMode(true)}
      >
        Enter Replay
      </button>
      <div data-testid="state-debug">
        {JSON.stringify({ symbol, replayMode, replaySpeed, replayBlindMode })}
      </div>
      <TopBar />
      {replayMode && (
        <ChartReplayBar
          replayVisibleCount={replayVisibleCount}
          setReplayVisibleCount={setReplayVisibleCount}
          replayPlaying={replayPlaying}
          setReplayPlaying={setReplayPlaying}
          replaySpeed={replaySpeed}
          setReplaySpeed={setReplaySpeed}
          replayDateInput={dateInput}
          setReplayDateInput={setDateInput}
          replayPickingBar={replayPickingBar}
          setReplayPickingBar={setReplayPickingBar}
          replayBlindMode={replayBlindMode}
          setReplayBlindMode={setReplayBlindMode}
          paperOpen={paperOpen}
          setPaperOpen={setPaperOpen}
          replayTesterOpen={testerOpen}
          setReplayTesterOpen={setTesterOpen}
          setReplayMode={setReplayMode}
          chartActionsRef={chartActionsRef}
        />
      )}
      <Footer />
    </div>
  );
};

describe("G-11 Sub-1x Replay Speeds & G-14 Blind Replay Mode", () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.getState().resetUI();
  });

  it("computeReplayTickParams returns exact intervalMs and stepBars across speeds", () => {
    expect(REPLAY_SPEEDS).toContain(0.1);
    expect(REPLAY_SPEEDS).toContain(0.25);
    expect(REPLAY_SPEEDS).toContain(0.5);

    expect(computeReplayTickParams(0.1)).toEqual({ stepBars: 1, intervalMs: 6000 });
    expect(computeReplayTickParams(0.25)).toEqual({ stepBars: 1, intervalMs: 2400 });
    expect(computeReplayTickParams(0.5)).toEqual({ stepBars: 1, intervalMs: 1200 });
    expect(computeReplayTickParams(1)).toEqual({ stepBars: 1, intervalMs: 600 });
    expect(computeReplayTickParams(25).stepBars).toBeGreaterThanOrEqual(2);
    expect(computeReplayTickParams(100).stepBars).toBeGreaterThanOrEqual(2);
  });

  it("renders 0.1x, 0.25x, 0.5x speed buttons and updates replaySpeed accurately", () => {
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ReplayIntegrationHarness />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("enter-replay-btn"));

    expect(screen.getByTestId("replay-speed-0.1").textContent).toBe("0.1x");
    expect(screen.getByTestId("replay-speed-0.25").textContent).toBe("0.25x");
    expect(screen.getByTestId("replay-speed-0.5").textContent).toBe("0.5x");

    fireEvent.click(screen.getByTestId("replay-speed-0.25"));
    expect(JSON.parse(screen.getByTestId("state-debug").textContent!).replaySpeed).toBe(0.25);

    fireEvent.click(screen.getByTestId("replay-speed-0.1"));
    expect(JSON.parse(screen.getByTestId("state-debug").textContent!).replaySpeed).toBe(0.1);
  });

  it("masks TopBar, Footer, and date input in Blind Mode, restores on Reveal, and resets on exit", () => {
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ReplayIntegrationHarness />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("enter-replay-btn"));

    // Unmasked initially
    expect(screen.getByLabelText("Replay start date")).toBeTruthy();
    expect(screen.queryByTestId("blind-symbol-mask")).toBeNull();
    expect(screen.getByTestId("footer-symbol-meta").textContent).toContain("BTCUSDT");

    // Toggle Blind Mode ON
    fireEvent.click(screen.getByTestId("replay-blind-toggle"));
    expect(JSON.parse(screen.getByTestId("state-debug").textContent!).replayBlindMode).toBe(true);
    expect(screen.queryByLabelText("Replay start date")).toBeNull();
    expect(screen.getByTestId("replay-blind-date-mask")).toBeTruthy();
    expect(screen.getByTestId("replay-blind-reveal")).toBeTruthy();

    // TopBar symbol masked (aria-label preserved)
    expect(screen.getByLabelText("Symbol search")).toBeTruthy();
    expect(screen.getByTestId("blind-symbol-mask")).toBeTruthy();

    // Footer symbol masked and bar countdown hidden
    expect(screen.getByTestId("footer-symbol-meta").textContent).toContain("••••");
    expect(screen.getByTestId("footer-symbol-meta").textContent).not.toContain("BTCUSDT");
    expect(screen.queryByTestId("footer-bar-countdown")).toBeNull();

    // Click Reveal -> unmasks while keeping replayMode = true
    fireEvent.click(screen.getByTestId("replay-blind-reveal"));
    const afterReveal = JSON.parse(screen.getByTestId("state-debug").textContent!);
    expect(afterReveal.replayBlindMode).toBe(false);
    expect(afterReveal.replayMode).toBe(true);
    expect(screen.queryByTestId("blind-symbol-mask")).toBeNull();
    expect(screen.getByTestId("footer-symbol-meta").textContent).toContain("BTCUSDT");

    // Re-enable Blind Mode then Exit Replay -> resets replayBlindMode = false
    fireEvent.click(screen.getByTestId("replay-blind-toggle"));
    expect(JSON.parse(screen.getByTestId("state-debug").textContent!).replayBlindMode).toBe(true);

    const exitBtn = screen.getByTitle(/Exit replay|إغلاق الإعادة/);
    fireEvent.click(exitBtn);
    const afterExit = JSON.parse(screen.getByTestId("state-debug").textContent!);
    expect(afterExit.replayMode).toBe(false);
    expect(afterExit.replayBlindMode).toBe(false);
    expect(useUIStore.getState().replayBlindMode).toBe(false);
  });
});
