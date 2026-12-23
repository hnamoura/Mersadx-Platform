import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { render, fireEvent, screen, act, within } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  normalizeVenue,
  filterRowsByVenue,
  extractBaseAsset,
  findAlternativeListings,
} from "@/lib/symbol-search-helpers";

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

const mockFetchUnifiedQuote = vi.fn(async (symbol: string) => ({
  price: symbol === "AAPL" ? 228.45 : 64123.5,
  pct: symbol === "AAPL" ? 1.75 : 2.1,
}));

const mockFetchMarketSearch = vi.fn(
  async (
    _query: string,
    _kind?: "all" | "crypto" | "traditional",
    _limit?: number,
    _signal?: AbortSignal
  ) => [
  {
    symbol: "BYBIT:BTCUSDT",
    displaySymbol: "BTC/USDT",
    nameEn: "Bitcoin Perpetual (Bybit)",
    nameAr: "بيتكوين (بايبت)",
    exchange: "BYBIT",
    assetClass: "crypto" as const,
    delayed: false,
    price: 64110,
    changePercent: 1.9,
  },
  {
    symbol: "BTCUSDC",
    displaySymbol: "BTC/USDC",
    nameEn: "Bitcoin / USDC",
    nameAr: "بيتكوين / USDC",
    exchange: "BINANCE",
    assetClass: "crypto" as const,
    delayed: false,
    price: 64120,
    changePercent: 2.0,
  },
]);

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedQuote: (...args: Parameters<typeof actual.fetchUnifiedQuote>) =>
      mockFetchUnifiedQuote(...args),
    fetchMarketSearch: (...args: Parameters<typeof actual.fetchMarketSearch>) =>
      mockFetchMarketSearch(...args),
  };
});

const MOCK_TICKERS = [
  {
    symbol: "BTCUSDT",
    lastPrice: 64250,
    priceChangePercent: 2.35,
    quoteVolume: 1_500_000_000,
    highPrice: 65000,
    lowPrice: 62500,
    volume: 23000,
  },
  {
    symbol: "ETHUSDT",
    lastPrice: 3420,
    priceChangePercent: -0.85,
    quoteVolume: 900_000_000,
    highPrice: 3500,
    lowPrice: 3380,
    volume: 260000,
  },
];

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    allTickers: MOCK_TICKERS,
    loading: false,
    error: null,
  }),
}));

import { ChartProvider, useChartStore } from "@/lib/store";
import { useUIStore } from "@/lib/stores/ui-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { SymbolSearchModal } from "@/components/chart/SymbolSearchModal";

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

const ModalOpener: React.FC = () => {
  const { setSymbolSearchOpen, symbol } = useChartStore();
  return (
    <>
      <button data-testid="open-search" onClick={() => setSymbolSearchOpen(true)}>
        Open
      </button>
      <span data-testid="active-symbol">{symbol}</span>
      <SymbolSearchModal />
    </>
  );
};

describe("G-23 Symbol Search Venue Filter Chips & Live Preview Pane", () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.getState().resetUI();
    mockFetchUnifiedQuote.mockClear();
    mockFetchMarketSearch.mockClear();
    Object.defineProperty(window, "innerWidth", { value: 1280, writable: true, configurable: true });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizeVenue and filterRowsByVenue classify ALL, BINANCE, BYBIT, OKX, YAHOO, and INDEX", () => {
    const sample = [
      { symbol: "BTCUSDT", exchange: "BINANCE" },
      { symbol: "BYBIT:BTCUSDT", exchange: "BYBIT" },
      { symbol: "OKX:ETHUSDT", exchange: "OKX" },
      { symbol: "AAPL", exchange: "NASDAQ", delayed: true },
      { symbol: "BTC.D", exchange: "INDEX", isIndex: true },
    ];

    expect(normalizeVenue(sample[0])).toBe("BINANCE");
    expect(normalizeVenue(sample[1])).toBe("BYBIT");
    expect(normalizeVenue(sample[2])).toBe("OKX");
    expect(normalizeVenue(sample[3])).toBe("YAHOO");
    expect(normalizeVenue(sample[4])).toBe("INDEX");

    expect(filterRowsByVenue(sample, "ALL")).toHaveLength(5);
    expect(filterRowsByVenue(sample, "BINANCE").map((r) => r.symbol)).toEqual(["BTCUSDT"]);
    expect(filterRowsByVenue(sample, "BYBIT").map((r) => r.symbol)).toEqual(["BYBIT:BTCUSDT"]);
    expect(filterRowsByVenue(sample, "OKX").map((r) => r.symbol)).toEqual(["OKX:ETHUSDT"]);
    expect(filterRowsByVenue(sample, "YAHOO").map((r) => r.symbol)).toEqual(["AAPL"]);
    expect(filterRowsByVenue(sample, "INDEX").map((r) => r.symbol)).toEqual(["BTC.D"]);
  });

  it("extractBaseAsset and findAlternativeListings group matching venues/quotes excluding active target", () => {
    expect(extractBaseAsset("BTCUSDT")).toBe("BTC");
    expect(extractBaseAsset("BYBIT:BTCUSDT")).toBe("BTC");
    expect(extractBaseAsset("BTCUSDC")).toBe("BTC");
    expect(extractBaseAsset("BTC-USD")).toBe("BTC");

    const pool = [
      { symbol: "BTCUSDT", exchange: "BINANCE" },
      { symbol: "BYBIT:BTCUSDT", exchange: "BYBIT" },
      { symbol: "BTCUSDC", exchange: "BINANCE" },
      { symbol: "ETHUSDT", exchange: "BINANCE" },
    ];
    const alts = findAlternativeListings(pool[0], pool, 5);
    expect(alts.map((a) => a.symbol)).toEqual(["BYBIT:BTCUSDT", "BTCUSDC"]);
  });

  it("renders venue filter chips and desktop preview pane with tickerMap quote & alternative listings", async () => {
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ModalOpener />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("open-search"));
    const dialog = screen.getByRole("dialog", { name: "Symbol Search Modal" });
    expect(dialog).toBeTruthy();

    // Venue chips present
    expect(screen.getByTestId("symbol-search-venue-chips")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-ALL")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-BINANCE")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-BYBIT")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-OKX")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-YAHOO")).toBeTruthy();
    expect(screen.getByTestId("venue-chip-INDEX")).toBeTruthy();

    // Desktop preview pane present
    const preview = screen.getByTestId("symbol-search-preview-pane");
    expect(preview).toBeTruthy();

    // Search BTC -> triggers remote search & populates alternative listings
    const input = within(dialog).getByRole("textbox");
    fireEvent.change(input, { target: { value: "BTC" } });
    await act(async () => {
      vi.advanceTimersByTime(260);
      await Promise.resolve();
    });

    // Hover BTCUSDT row (from BINANCE tickers -> 0ms tickerMap quote, no fetchUnifiedQuote call)
    const btcRow = within(dialog)
      .getAllByText("BTCUSDT")
      .map((el) => el.closest("[data-kbd-idx]"))
      .find(Boolean);
    expect(btcRow).toBeTruthy();
    fireEvent.mouseEnter(btcRow!);

    expect(within(preview).getByText("BTCUSDT")).toBeTruthy();
    expect(within(preview).getByText("64,250.00")).toBeTruthy();
    expect(mockFetchUnifiedQuote).not.toHaveBeenCalledWith("BTCUSDT");

    // Alternative listing click switches active symbol immediately
    const altBtn = within(preview).getByText("BYBIT:BTCUSDT");
    fireEvent.click(altBtn);
    expect(screen.getByTestId("active-symbol").textContent).toBe("BYBIT:BTCUSDT");
  });

  it("debounces fetchUnifiedQuote fallback for non-ticker symbols and preserves > Command Palette", async () => {
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ModalOpener />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("open-search"));
    const dialog = screen.getByRole("dialog", { name: "Symbol Search Modal" });
    const input = within(dialog).getByRole("textbox");

    // Filter to YAHOO and search AAPL
    fireEvent.click(screen.getByTestId("venue-chip-YAHOO"));
    fireEvent.change(input, { target: { value: "AAPL" } });

    await act(async () => {
      vi.advanceTimersByTime(260);
      await Promise.resolve();
    });

    expect(mockFetchUnifiedQuote).toHaveBeenCalledWith("AAPL");
    const preview = screen.getByTestId("symbol-search-preview-pane");
    expect(within(preview).getByText("228.45")).toBeTruthy();

    // '>' Command Palette mode remains intact and hides preview pane + venue chips
    fireEvent.change(input, { target: { value: "> invert" } });
    expect(screen.queryByTestId("symbol-search-venue-chips")).toBeNull();
    expect(screen.queryByTestId("symbol-search-preview-pane")).toBeNull();
    expect(within(dialog).getByText(/Invert Price Scale|عكس محور السعر/)).toBeTruthy();
  });
});
