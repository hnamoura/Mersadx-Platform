import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/journal",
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

import {
  buildDeterministicHabitCoach,
  buildMonthlyCalendarHeatmap,
  computeJournalAnalytics,
  projectJournalEntries,
  type JournalTradeEntry,
} from "@/lib/trade-journal";
import { JOURNAL_STORAGE_KEY, useJournalStore } from "@/lib/stores/journal-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { ChartProvider } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { JournalFullView } from "@/components/journal/JournalFullView";

function makeEntry(overrides: Partial<JournalTradeEntry> & { id: string }): JournalTradeEntry {
  const baseClosed = new Date(2026, 11, 10, 14, 0, 0).getTime();
  return {
    source: "manual",
    symbol: "BTCUSDT",
    side: "buy",
    qty: 1,
    entryPrice: 100,
    exitPrice: 110,
    realizedPnl: 100,
    openedAt: baseClosed - 3600_000,
    closedAt: baseClosed,
    setupTags: [],
    emotionTags: [],
    mistakeTags: [],
    notes: "",
    ...overrides,
  };
}

function Wrapper({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ToastProvider>
          <ChartProvider>{children}</ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase B1 — G-09 Trade Journal, Heatmap & Habit Coach", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("mersadx:locale", "en");
    useJournalStore.getState().resetJournal();
    usePaperStore.getState().resetPaper();
  });

  describe("computeJournalAnalytics", () => {
    it("computes expectancy $, expectancy R, profit factor, win rate, avg win/loss, streaks, and tag breakdowns", () => {
      const t0 = new Date(2026, 11, 1, 10, 0, 0).getTime();
      const entries: JournalTradeEntry[] = [
        makeEntry({
          id: "1",
          realizedPnl: 300,
          rMultiple: 3,
          closedAt: t0,
          setupTags: ["Breakout"],
          emotionTags: ["Calm"],
        }),
        makeEntry({
          id: "2",
          realizedPnl: 200,
          rMultiple: 2,
          closedAt: t0 + 10_000,
          setupTags: ["Breakout"],
          emotionTags: ["Disciplined"],
        }),
        makeEntry({
          id: "3",
          realizedPnl: -100,
          rMultiple: -1,
          closedAt: t0 + 20_000,
          setupTags: ["Scalp"],
          emotionTags: ["FOMO"],
          mistakeTags: ["Early Exit"],
        }),
        makeEntry({
          id: "4",
          realizedPnl: -150,
          rMultiple: -1.5,
          closedAt: t0 + 30_000,
          setupTags: ["Scalp"],
          emotionTags: ["Revenge"],
          mistakeTags: ["Early Exit"],
        }),
      ];

      const a = computeJournalAnalytics(entries);
      expect(a.totalTrades).toBe(4);
      expect(a.wins).toBe(2);
      expect(a.losses).toBe(2);
      expect(a.winRate).toBeCloseTo(50, 6);
      expect(a.netPnl).toBeCloseTo(250, 6);
      expect(a.grossProfit).toBeCloseTo(500, 6);
      expect(a.grossLoss).toBeCloseTo(250, 6);
      expect(a.profitFactor).toBeCloseTo(2, 6);
      expect(a.avgWin).toBeCloseTo(250, 6);
      expect(a.avgLoss).toBeCloseTo(125, 6);
      expect(a.expectancyDollars).toBeCloseTo(62.5, 6);
      expect(a.expectancyR).toBeCloseTo(0.625, 6);
      expect(a.maxWinStreak).toBe(2);
      expect(a.maxLossStreak).toBe(2);
      expect(a.bySetup.find((r) => r.tag === "Breakout")?.netPnl).toBe(500);
      expect(a.byEmotion.find((r) => r.tag === "FOMO")?.netPnl).toBe(-100);
      expect(a.byMistake.find((r) => r.tag === "Early Exit")?.netPnl).toBe(-250);
    });

    it("returns null profitFactor when empty and Infinity when zero losses with profits", () => {
      expect(computeJournalAnalytics([]).profitFactor).toBeNull();
      expect(
        computeJournalAnalytics([makeEntry({ id: "w1", realizedPnl: 250 })]).profitFactor
      ).toBe(Infinity);
    });
  });

  describe("buildMonthlyCalendarHeatmap", () => {
    it("aggregates multiple trades per day and assigns symmetric intensity buckets (-3..+3)", () => {
      const entries: JournalTradeEntry[] = [
        makeEntry({ id: "d1a", realizedPnl: 200, closedAt: new Date(2026, 11, 5, 10, 0).getTime() }),
        makeEntry({ id: "d1b", realizedPnl: 400, closedAt: new Date(2026, 11, 5, 15, 0).getTime() }),
        makeEntry({ id: "d2", realizedPnl: 150, closedAt: new Date(2026, 11, 6, 12, 0).getTime() }),
        makeEntry({ id: "d3", realizedPnl: -350, closedAt: new Date(2026, 11, 7, 12, 0).getTime() }),
      ];

      const map = buildMonthlyCalendarHeatmap(entries, 2026, 11);
      expect(map.cells.length === 35 || map.cells.length === 42).toBe(true);
      expect(map.monthNetPnl).toBeCloseTo(400, 6);
      expect(map.monthTradeCount).toBe(4);
      expect(map.greenDays).toBe(2);
      expect(map.redDays).toBe(1);

      const day5 = map.cells.find((c) => c.dateKey === "2026-12-05");
      const day6 = map.cells.find((c) => c.dateKey === "2026-12-06");
      const day7 = map.cells.find((c) => c.dateKey === "2026-12-07");
      expect(day5?.netPnl).toBe(600);
      expect(day5?.tradeCount).toBe(2);
      expect(day5?.intensity).toBe(3);
      expect(day6?.intensity).toBe(1);
      expect(day7?.intensity).toBe(-2);
    });
  });

  describe("buildDeterministicHabitCoach", () => {
    it("strictly returns [] when journal is empty (zero fake insights)", () => {
      expect(buildDeterministicHabitCoach([])).toEqual([]);
    });

    it("detects revenge clustering, costliest mistake, emotion WR gap, and best/worst setup from real trades", () => {
      const base = new Date(2026, 11, 10, 9, 0, 0).getTime();
      const entries: JournalTradeEntry[] = [
        // Loss 1 -> followed 10m later by losing revenge trade
        makeEntry({
          id: "t1",
          realizedPnl: -100,
          openedAt: base,
          closedAt: base + 15 * 60_000,
          setupTags: ["Scalp"],
          emotionTags: ["FOMO"],
          mistakeTags: ["Chased Entry"],
        }),
        makeEntry({
          id: "t2",
          realizedPnl: -150,
          openedAt: base + 25 * 60_000, // 10 min after t1 close
          closedAt: base + 40 * 60_000,
          setupTags: ["Scalp"],
          emotionTags: ["Revenge"],
          mistakeTags: ["Chased Entry"],
        }),
        makeEntry({
          id: "t3",
          realizedPnl: -80,
          openedAt: base + 50 * 60_000, // 10 min after t2 close
          closedAt: base + 65 * 60_000,
          setupTags: ["Scalp"],
          emotionTags: ["Anxious"],
        }),
        // Two disciplined Breakout winners
        makeEntry({
          id: "t4",
          realizedPnl: 300,
          openedAt: base + 4 * 3600_000,
          closedAt: base + 5 * 3600_000,
          setupTags: ["Breakout"],
          emotionTags: ["Calm"],
        }),
        makeEntry({
          id: "t5",
          realizedPnl: 250,
          openedAt: base + 6 * 3600_000,
          closedAt: base + 7 * 3600_000,
          setupTags: ["Breakout"],
          emotionTags: ["Disciplined"],
        }),
      ];

      const insights = buildDeterministicHabitCoach(entries);
      const ids = insights.map((i) => i.id);
      expect(ids).toContain("revenge-clustering");
      expect(ids).toContain("costliest-mistake");
      expect(ids).toContain("emotion-wr-delta");
      expect(ids).toContain("best-setup");
      expect(ids).toContain("worst-setup");
    });
  });

  describe("useJournalStore & projection", () => {
    it("persists manual entries and overrides to mersadx:journal:v1 and hydrates cleanly", () => {
      const store = useJournalStore.getState();
      const added = store.addManualEntry({
        symbol: "ETHUSDT",
        side: "buy",
        qty: 2,
        entryPrice: 3000,
        exitPrice: 3150,
        realizedPnl: 300,
        openedAt: Date.UTC(2026, 11, 10, 10, 0),
        closedAt: Date.UTC(2026, 11, 10, 11, 0),
        setupTags: ["Pullback"],
        emotionTags: ["Calm"],
        mistakeTags: [],
        notes: "Clean pullback",
      });
      store.setOrderOverride("po-1", {
        emotionTags: ["Disciplined"],
        rating: 5,
        notes: "Followed plan",
      });

      const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw!).version).toBe(1);

      // Reset in memory and re-hydrate from localStorage
      useJournalStore.setState({ hydrated: false, manualEntries: [], overridesByOrderId: {} });
      useJournalStore.getState().hydrateFromStorage();
      expect(useJournalStore.getState().hydrated).toBe(true);
      expect(useJournalStore.getState().manualEntries).toHaveLength(1);
      expect(useJournalStore.getState().manualEntries[0].id).toBe(added.id);

      const projected = projectJournalEntries(
        [
          {
            id: "po-1",
            symbol: "BTCUSDT",
            side: "buy",
            orderType: "market",
            qty: 0.5,
            entryPrice: 60000,
            exitPrice: 62000,
            realizedPnl: 1000,
            status: "closed",
            createdAt: Date.UTC(2026, 11, 9, 10, 0),
            closedAt: Date.UTC(2026, 11, 9, 12, 0),
            setupTag: "Breakout",
          },
        ],
        useJournalStore.getState().manualEntries,
        useJournalStore.getState().overridesByOrderId
      );
      expect(projected).toHaveLength(2);
      const paperRow = projected.find((e) => e.paperOrderId === "po-1");
      expect(paperRow?.emotionTags).toEqual(["Disciplined"]);
      expect(paperRow?.rating).toBe(5);
      expect(paperRow?.notes).toBe("Followed plan");
      expect(paperRow?.setupTags).toEqual(["Breakout"]);
    });
  });

  describe("JournalFullView", () => {
    it("renders honest empty state, logs a manual trade, filters by heatmap day, and supports AR/RTL", () => {
      const { unmount } = render(
        <Wrapper>
          <JournalFullView initialYear={2026} initialMonth={11} />
        </Wrapper>
      );

      // Empty state with zero mock trades
      expect(screen.getByTestId("journal-empty-state")).toBeTruthy();

      // Open Log Manual Trade modal and save a trade
      fireEvent.click(screen.getByTestId("journal-log-manual-btn"));
      const symbolInput = screen.getByPlaceholderText("BTCUSDT");
      fireEvent.change(symbolInput, { target: { value: "SOLUSDT" } });
      fireEvent.change(screen.getByLabelText("Entry"), { target: { value: "150" } });
      fireEvent.change(screen.getByLabelText("Exit"), { target: { value: "165" } });
      fireEvent.change(screen.getByLabelText("Closed At"), { target: { value: "2026-12-12T15:00" } });
      fireEvent.click(screen.getByTestId("journal-modal-submit"));

      // Trade table, heatmap, and coach appear
      expect(screen.queryByTestId("journal-empty-state")).toBeNull();
      expect(screen.getByTestId("journal-trades-table").textContent).toContain("SOLUSDT");
      expect(screen.getByTestId("monthly-pnl-heatmap")).toBeTruthy();

      // Click empty calendar day (2026-12-03) -> filters table to 0 matches
      fireEvent.click(screen.getByTestId("heatmap-day-2026-12-03"));
      expect(screen.queryByTestId("journal-trades-table")).toBeNull();

      // Click day 2026-12-12 -> shows SOLUSDT again
      fireEvent.click(screen.getByTestId("heatmap-day-2026-12-12"));
      expect(screen.getByTestId("journal-trades-table").textContent).toContain("SOLUSDT");
      unmount();

      // Re-render in Arabic RTL
      localStorage.setItem("mersadx:locale", "ar");
      render(
        <Wrapper>
          <JournalFullView initialYear={2026} initialMonth={11} />
        </Wrapper>
      );
      expect(screen.getByText("سجل الصفقات والتحليل السلوكي")).toBeTruthy();
      expect(screen.getByText("أحد")).toBeTruthy();
    });
  });
});
