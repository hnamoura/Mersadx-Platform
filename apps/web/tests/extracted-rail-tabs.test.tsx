import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { ObjectsRailTab } from "@/components/layout/ObjectsRailTab";
import { ScreenerRailTab } from "@/components/layout/ScreenerRailTab";
import { PortfolioRailTab } from "@/components/layout/PortfolioRailTab";

const fetchMarketQuotesMock = vi.fn();

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchMarketQuotes: (...args: unknown[]) => fetchMarketQuotesMock(...args),
  };
});

const getSupabaseClientMock = vi.fn();
vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => getSupabaseClientMock(),
  };
});

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => "/live",
  useSearchParams: () => new URLSearchParams(),
}));

function renderWithProviders(ui: React.ReactElement, locale: "ar" | "en" = "en") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <LocaleProvider defaultLocale={locale}>
          <ChartProvider>{ui}</ChartProvider>
        </LocaleProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function ObjectsSeeder() {
  const { addIndicator, addCompareSymbol, addDrawing } = useChartStore();
  return (
    <button
      type="button"
      data-testid="seed-objects"
      onClick={() => {
        addIndicator("SMA");
        addCompareSymbol("ETHUSDT");
        addDrawing({
          id: "d-1",
          tool: "trendline",
          label: "Support Line",
          color: "#22c55e",
          visible: true,
          points: [{ timestamp: 1700000000000, value: 100 }],
        });
        addDrawing({
          id: "d-2",
          tool: "horizontal-line",
          label: "Resistance Line",
          color: "#ef4444",
          visible: true,
          points: [{ timestamp: 1700000060000, value: 120 }],
        });
      }}
    >
      Seed
    </button>
  );
}

describe("ObjectsRailTab", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders indicators, compare symbols, and drawings, and groups selected drawings", async () => {
    renderWithProviders(
      <>
        <ObjectsSeeder />
        <ObjectsRailTab />
      </>
    );

    expect(screen.getByText("No drawings or indicators on this chart")).toBeTruthy();

    fireEvent.click(screen.getByTestId("seed-objects"));

    expect(await screen.findByText(/Compare Symbols \(1\)/)).toBeTruthy();
    expect(screen.getByText("ETHUSDT")).toBeTruthy();
    expect(screen.getByText("Support Line")).toBeTruthy();
    expect(screen.getByText("Resistance Line")).toBeTruthy();

    // Select both drawings and group them
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBe(2);
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    const nameInput = await screen.findByPlaceholderText("Group name…");
    fireEvent.change(nameInput, { target: { value: "Key Levels" } });
    fireEvent.click(screen.getByRole("button", { name: /Group \(2\)/ }));

    expect(await screen.findByText("Key Levels (2)")).toBeTruthy();

    // Remove compare symbol
    const ethRow = screen.getByText("ETHUSDT").parentElement!;
    fireEvent.click(ethRow.querySelector("button")!);
    expect(screen.queryByText("ETHUSDT")).toBeNull();
  });
});

describe("ScreenerRailTab (react-query)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("merges delayed quotes from react-query, filters gainers/losers/query, and selects symbols", async () => {
    fetchMarketQuotesMock.mockImplementation(async (cls: string) => {
      if (cls === "us") {
        return [{ symbol: "AAPL", price: 190.5, changePercent: 3.2, volume: 5000 }];
      }
      return [];
    });

    const setSymbol = vi.fn();
    const onCloseMobile = vi.fn();

    renderWithProviders(
      <ScreenerRailTab
        allTickers={[
          { symbol: "BTCUSDT", lastPrice: 95000, priceChangePercent: 4.5, quoteVolume: 10000 },
          { symbol: "ETHUSDT", lastPrice: 3200, priceChangePercent: -2.1, quoteVolume: 8000 },
        ]}
        activeSymbol="BTCUSDT"
        setSymbol={setSymbol}
        onCloseMobile={onCloseMobile}
      />
    );

    expect(await screen.findByText("AAPL")).toBeTruthy();
    expect(screen.getByText("BTCUSDT")).toBeTruthy();
    expect(screen.getByText("ETHUSDT")).toBeTruthy();

    // Filter gainers
    fireEvent.click(screen.getByRole("button", { name: "Gainers" }));
    expect(screen.getByText("BTCUSDT")).toBeTruthy();
    expect(screen.getByText("AAPL")).toBeTruthy();
    expect(screen.queryByText("ETHUSDT")).toBeNull();

    // Filter losers
    fireEvent.click(screen.getByRole("button", { name: "Losers" }));
    expect(screen.getByText("ETHUSDT")).toBeTruthy();
    expect(screen.queryByText("BTCUSDT")).toBeNull();

    // Click row triggers setSymbol & onCloseMobile
    fireEvent.click(screen.getByText("ETHUSDT"));
    expect(setSymbol).toHaveBeenCalledWith("ETHUSDT");
    expect(onCloseMobile).toHaveBeenCalledTimes(1);

    // Filter by query across all
    fireEvent.click(screen.getByRole("button", { name: "Volume" }));
    fireEvent.change(screen.getByPlaceholderText("Filter symbol…"), {
      target: { value: "aap" },
    });
    expect(screen.getByText("AAPL")).toBeTruthy();
    expect(screen.queryByText("BTCUSDT")).toBeNull();
  });
});

describe("PortfolioRailTab", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("adds lots, computes weighted average across multiple lots, and deletes entries", async () => {
    const getQuote = (sym: string) =>
      sym === "BTCUSDT" ? { price: 100000, pct: 2 } : null;

    renderWithProviders(
      <PortfolioRailTab activeSymbol="BTCUSDT" getQuote={getQuote} />
    );

    expect(screen.getByText("Add holdings to track live PnL")).toBeTruthy();

    const symInput = screen.getByPlaceholderText("BTCUSDT");
    const qtyInput = screen.getByPlaceholderText("Qty");
    const buyInput = screen.getByPlaceholderText("Buy");
    const submitBtn = screen.getByRole("button", { name: "+" });

    // Lot 1: 1 BTC @ 80000
    fireEvent.change(symInput, { target: { value: "BTCUSDT" } });
    fireEvent.change(qtyInput, { target: { value: "1" } });
    fireEvent.change(buyInput, { target: { value: "80000" } });
    fireEvent.click(submitBtn);

    expect((await screen.findAllByText("$100000.00")).length).toBeGreaterThanOrEqual(1);

    // Lot 2: 1 BTC @ 100000 -> weighted avg 90000
    fireEvent.change(qtyInput, { target: { value: "1" } });
    fireEvent.change(buyInput, { target: { value: "100000" } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/BTCUSDT \(2× avg @/)).toBeTruthy();
    expect(screen.getAllByText("$200000.00").length).toBeGreaterThanOrEqual(1);

    // Delete both lots
    const delButtons = screen.getAllByLabelText("Delete");
    expect(delButtons.length).toBe(2);
    fireEvent.click(delButtons[0]);
    fireEvent.click(screen.getAllByLabelText("Delete")[0]);

    expect(await screen.findByText("Add holdings to track live PnL")).toBeTruthy();
  });
});

describe("LiveBroadcastPage (react-query)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads active live rooms through react-query and refetches on Refresh", async () => {
    const mockLimit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "ROOM1",
          host_name: "Mersad Host",
          title: "BTC London Session",
          symbol: "BTCUSDT",
          timeframe: "15m",
          viewer_count: 14,
          updated_at: new Date().toISOString(),
        },
      ],
    });
    getSupabaseClientMock.mockReturnValue({
      auth: {
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => {} } },
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            gte: () => ({
              order: () => ({
                limit: mockLimit,
              }),
            }),
          }),
        }),
      }),
    });

    const { default: LiveBroadcastPage } = await import("@/app/live/page");
    renderWithProviders(<LiveBroadcastPage />);

    expect(await screen.findByText("BTC London Session")).toBeTruthy();
    expect(mockLimit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => {
      expect(mockLimit).toHaveBeenCalledTimes(2);
    });
  });
});
