import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ChartProvider } from "@/lib/store";
import { ToastProvider } from "@/lib/toast";
import {
  compareNullableNumbers,
  type EngineHealthResponse,
  type ScreenerCoinIntelligence,
  type ScreenerIntelligenceResponse,
  type SymbolIntelligenceResponse,
} from "@/lib/screener-intelligence";

const mockPush = vi.fn();
const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/screener",
  useSearchParams: () => new URLSearchParams(),
}));

const mockFetchIntelligence = vi.fn();
const mockFetchSymbolIntelligence = vi.fn();
const mockFetchEngineHealth = vi.fn();
const mockFetchTelegramHistory = vi.fn();

vi.mock("@/lib/screener-intelligence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/screener-intelligence")>();
  return {
    ...actual,
    fetchScreenerIntelligence: (...args: unknown[]) => mockFetchIntelligence(...args),
    fetchSymbolIntelligence: (...args: unknown[]) => mockFetchSymbolIntelligence(...args),
    fetchScreenerEngineHealth: (...args: unknown[]) => mockFetchEngineHealth(...args),
    fetchTelegramHistory: (...args: unknown[]) => mockFetchTelegramHistory(...args),
  };
});

const MOCK_TICKERS = [
  {
    symbol: "BTCUSDT",
    lastPrice: 95000,
    priceChange: 2500,
    priceChangePercent: 2.7,
    highPrice: 96000,
    lowPrice: 92000,
    volume: 12000,
    quoteVolume: 1_140_000_000,
  },
  {
    symbol: "ETHUSDT",
    lastPrice: 3400,
    priceChange: -40,
    priceChangePercent: -1.16,
    highPrice: 3500,
    lowPrice: 3320,
    volume: 180000,
    quoteVolume: 612_000_000,
  },
  {
    symbol: "SOLUSDT",
    lastPrice: 210,
    priceChange: 8,
    priceChangePercent: 3.96,
    highPrice: 215,
    lowPrice: 200,
    volume: 1500000,
    quoteVolume: 315_000_000,
  },
];
let CURRENT_TICKERS = [...MOCK_TICKERS];

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: CURRENT_TICKERS,
    isLoading: false,
    dataUpdatedAt: 1735092000000,
  }),
}));

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchMarketQuotes: vi.fn().mockResolvedValue([
      {
        symbol: "EURUSD=X",
        nameEn: "EUR / USD",
        nameAr: "يورو / دولار",
        price: 1.0842,
        change: 0.0021,
        changePercent: 0.19,
        high: 1.086,
        low: 1.081,
        volume: 0,
      },
    ]),
    fetchUnifiedKlines: vi.fn().mockResolvedValue({ klines: [], source: "mock" }),
  };
});

vi.mock("@/components/layout/MarketingNav", () => ({
  MarketingNav: () => <nav data-testid="mock-nav" />,
}));

vi.mock("@/components/layout/MobileNav", () => ({
  MobileNav: () => <nav data-testid="mock-mobile-nav" />,
}));

vi.mock("@/components/indicators/AlertsModal", () => ({
  AlertsModal: () => null,
}));

vi.mock("@/components/screener/ScriptScreenerPanel", () => ({
  ScriptScreenerPanel: () => <div data-testid="script-panel" />,
}));

import ScreenerPage from "@/app/screener/page";

const MOCK_BTC: ScreenerCoinIntelligence = {
  symbol: "BTCUSDT",
  market: "crypto",
  timeframe: "1h",
  price: 95000,
  atr: 1100,
  price_change_pct: 2.7,
  z_vector: { whale_retail_divergence: 1.65, oi_change_4h_pct: 1.4 },
  market_ranks: { whale_retail_divergence: 0.92, oi_change_4h_pct: 0.88 },
  regime_probs: { coil: 0.58, trend: 0.22, chop: 0.12, squeeze_stress: 0.08 },
  derivatives: {
    mark_price: 95020,
    index_price: 95000,
    funding_rate: -0.00012,
    funding_interval_hours: 8,
    funding_annualized_pct: -13.14,
    basis_pct: 0.021,
    open_interest_usd: 14_200_000_000,
    oi_to_mcap_pct: 0.76,
    oi_change_1h_pct: 1.25,
    oi_change_4h_pct: 4.82,
    oi_change_24h_pct: 9.15,
    perp_volume_24h_usd: 8_500_000_000,
    spot_volume_24h_usd: 2_300_000_000,
    spot_perp_vol_ratio: 0.27,
    global_ls_ratio: 1.15,
    top_accounts_ls_ratio: 1.48,
    top_positions_ls_ratio: 1.92,
    whale_retail_divergence: 0.513,
    taker_buy_sell_ratio: 1.24,
    taker_buy_sell_ratio_1h: 1.24,
    taker_buy_sell_ratio_4h: 1.18,
    exchange_source: "binance",
    derivatives_updated_at: "2026-12-25T02:00:00Z",
    positioning_tier: "full",
  },
  quant: {
    expected_value_atr: 0.62,
    ev_lcb: 0.24,
    ev_std_err: 0.23,
    ev_ic_atr: 0.55,
    ev_knn_atr: 0.71,
    funding_carry_atr: -0.012,
    expected_mfe_atr: 1.45,
    expected_mae_atr: -0.62,
    win_prob_long: 0.68,
    win_prob_short: 0.32,
    win_prob_active: 0.68,
    effective_neighbors: 42.5,
    matched_count: 68,
    top_similarity: 0.91,
    confidence: 0.52,
    ev_market_rank: 0.98,
  },
  top_drivers: [
    {
      feature: "whale_retail_divergence",
      raw_value: 0.513,
      z_score: 1.65,
      market_rank: 0.92,
      learned_ic_weight: 0.145,
      contribution_atr: 0.358,
      label_en: "Whale-Retail Divergence",
      label_ar: "تباعد الحيتان عن الأفراد",
    },
    {
      feature: "oi_change_4h_pct",
      raw_value: 4.82,
      z_score: 1.4,
      market_rank: 0.88,
      learned_ic_weight: 0.102,
      contribution_atr: 0.214,
      label_en: "OI Velocity 4h %",
      label_ar: "تسارع الفائدة المفتوحة 4س",
    },
  ],
  signal_state: {
    direction: "long",
    candidate_direction: "long",
    is_actionable: true,
    dominant_regime: "coil",
    transition: "entered",
  },
};

const MOCK_ETH_NULLS: ScreenerCoinIntelligence = {
  symbol: "ETHUSDT",
  market: "crypto",
  timeframe: "1h",
  price: 3400,
  atr: 55,
  price_change_pct: -1.16,
  z_vector: {},
  market_ranks: {},
  regime_probs: { coil: 0.15, trend: 0.15, chop: 0.55, squeeze_stress: 0.15 },
  derivatives: {
    mark_price: 3400,
    index_price: 3400,
    funding_rate: 0.0001,
    funding_interval_hours: 8,
    funding_annualized_pct: 10.95,
    basis_pct: null,
    open_interest_usd: 5_100_000_000,
    oi_to_mcap_pct: null,
    oi_change_1h_pct: null,
    oi_change_4h_pct: null,
    oi_change_24h_pct: null,
    perp_volume_24h_usd: 4_000_000_000,
    spot_volume_24h_usd: null,
    spot_perp_vol_ratio: null,
    global_ls_ratio: null,
    top_accounts_ls_ratio: null,
    top_positions_ls_ratio: null,
    whale_retail_divergence: null,
    taker_buy_sell_ratio: null,
    taker_buy_sell_ratio_1h: null,
    taker_buy_sell_ratio_4h: null,
    exchange_source: "bybit",
    derivatives_updated_at: "2026-12-25T02:00:00Z",
    positioning_tier: "bulk_only",
  },
  quant: {
    expected_value_atr: -0.05,
    ev_lcb: -0.45,
    ev_std_err: 0.24,
    ev_ic_atr: -0.04,
    ev_knn_atr: -0.06,
    funding_carry_atr: 0.005,
    expected_mfe_atr: 0.85,
    expected_mae_atr: -0.92,
    win_prob_long: 0.49,
    win_prob_short: 0.51,
    win_prob_active: 0.51,
    effective_neighbors: 18.0,
    matched_count: 35,
    top_similarity: 0.72,
    confidence: 0.31,
    ev_market_rank: 0.25,
  },
  top_drivers: [],
  signal_state: {
    direction: "neutral",
    candidate_direction: "short",
    is_actionable: false,
    dominant_regime: "chop",
    transition: "steady",
  },
};

const MOCK_SOL: ScreenerCoinIntelligence = {
  ...MOCK_BTC,
  symbol: "SOLUSDT",
  price: 210,
  price_change_pct: 3.96,
  regime_probs: { coil: 0.1, trend: 0.65, chop: 0.15, squeeze_stress: 0.1 },
  derivatives: {
    ...MOCK_BTC.derivatives!,
    open_interest_usd: 2_800_000_000,
    global_ls_ratio: 1.4,
    top_accounts_ls_ratio: 1.1,
    top_positions_ls_ratio: 0.98,
    whale_retail_divergence: -0.357,
    funding_rate: 0.00018,
    funding_annualized_pct: 19.71,
    exchange_source: "okx",
    positioning_tier: "full",
  },
  quant: {
    ...MOCK_BTC.quant,
    expected_value_atr: 0.38,
    ev_lcb: 0.08,
    win_prob_active: 0.61,
  },
  signal_state: {
    direction: "long",
    candidate_direction: "long",
    is_actionable: true,
    dominant_regime: "trend",
    transition: "flipped",
  },
};

const MOCK_HEALTH: EngineHealthResponse = {
  sample_count: 420,
  oos_hit_rate: 0.584,
  mean_realized_ev_atr: 0.19,
  effective_n: { global: 290.5, coil: 84.2, trend: 112.7, chop: 65.1, squeeze_stress: 28.5 },
  learned_ic_weights: {
    coil: {
      whale_retail_divergence: 0.145,
      oi_change_4h_pct: 0.102,
      basis_pct: -0.064,
    },
    trend: {
      kaufman_efficiency: 0.188,
      mtf_alignment: 0.132,
    },
    chop: {
      vwap_stretch_atr: -0.095,
    },
    squeeze_stress: {
      funding_annualized_pct: -0.172,
    },
  },
  persistence_mode: "supabase",
  storage: {
    persistence_mode: "supabase",
    configured: true,
    memory_snapshot_count: 0,
    memory_ic_keys: 0,
    last_error: null,
  },
  exchange_health: {
    binance: { status: "ok", last_status_code: 200, last_ok_at: "2026-12-25T02:00:00Z", last_error: null, in_cooldown: false },
    bybit: { status: "ok", last_status_code: 200, last_ok_at: "2026-12-25T02:00:00Z", last_error: null, in_cooldown: false },
  },
  exchange_source: "hybrid",
  bootstrap_done: true,
  universe_total: 410,
  universe_studied: 382,
  full_ls_studied: 145,
  fast_tracked_count: 12,
  updated_at: "2026-12-25T02:00:00Z",
};

const MOCK_INTEL_RESPONSE: ScreenerIntelligenceResponse = {
  coins: [MOCK_BTC, MOCK_SOL, MOCK_ETH_NULLS],
  market_summary: {
    coin_count: 3,
    actionable_count: 2,
    building_count: 1,
    universe_total: 410,
    universe_studied: 382,
    full_ls_studied: 145,
    fast_tracked_count: 12,
    regime_distribution: { coil: 0.33, trend: 0.33, chop: 0.34, squeeze_stress: 0 },
    mean_ev_atr: 0.32,
    ev_dispersion_atr: 0.28,
    upper_tail_rank_threshold: 0.5,
    market: "crypto",
    timeframe: "1h",
    exchange_source: "hybrid",
  },
  model_transparency: {
    sample_count: 420,
    oos_hit_rate: 0.584,
    mean_realized_ev_atr: 0.19,
    learned_ic_weights: MOCK_HEALTH.learned_ic_weights,
    persistence_mode: "supabase",
  },
  engine_health: MOCK_HEALTH,
  updated_at: "2026-12-25T02:00:00Z",
};

function renderScreener() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider>
        <ToastProvider>
          <ChartProvider>
            <ScreenerPage />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase G Slice G2 — Adaptive Quant Screener UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchTelegramHistory.mockResolvedValue({
      items: [],
      active_positions: [],
      reset_epoch: null,
      bg_scanner: null,
    });
    CURRENT_TICKERS = [...MOCK_TICKERS];
    window.localStorage.setItem("mersadx:locale", "en");
    window.history.replaceState({}, "", "/screener");
    mockFetchIntelligence.mockResolvedValue(MOCK_INTEL_RESPONSE);
    mockFetchEngineHealth.mockResolvedValue(MOCK_HEALTH);
    mockFetchSymbolIntelligence.mockResolvedValue({
      coin: MOCK_BTC,
      matched_analogues: [
        {
          symbol: "SOLUSDT",
          created_at: "2026-12-20T00:00:00Z",
          similarity: 0.91,
          realized_y_atr: 1.2,
          mfe_4h_atr: 1.6,
          mae_4h_atr: -0.3,
        },
      ],
      updated_at: "2026-12-25T02:00:00Z",
    } as SymbolIntelligenceResponse);
  });

  it("places null/undefined/NaN values at the bottom in both ascending and descending sorts", () => {
    const rows = [
      { id: "a", v: 0.51 },
      { id: "n1", v: null },
      { id: "b", v: -0.35 },
      { id: "n2", v: undefined },
      { id: "c", v: 0.12 },
      { id: "nan", v: Number.NaN },
    ];

    const desc = [...rows].sort((x, y) => compareNullableNumbers(x.v, y.v, "desc"));
    expect(desc.map((r) => r.id).slice(0, 3)).toEqual(["a", "c", "b"]);
    expect(desc.slice(3).every((r) => r.v == null || Number.isNaN(r.v))).toBe(true);

    const asc = [...rows].sort((x, y) => compareNullableNumbers(x.v, y.v, "asc"));
    expect(asc.map((r) => r.id).slice(0, 3)).toEqual(["b", "c", "a"]);
    expect(asc.slice(3).every((r) => r.v == null || Number.isNaN(r.v))).toBe(true);
  });

  it("renders all 4 presets with exact derivatives, L/S, EV, regime values and — for nulls", async () => {
    renderScreener();

    // Wait for Overview preset with live intelligence data
    const btcRow = await screen.findByTestId("screener-row-BTCUSDT");
    expect(within(btcRow).getByText("+0.62 ATR")).toBeTruthy();
    expect(within(btcRow).getByText(/68%/)).toBeTruthy();
    expect(within(btcRow).getByText(/Coil/i)).toBeTruthy();
    expect(within(btcRow).getByText("NEW")).toBeTruthy();
    expect(screen.getByTestId("actionable-pulse-BTCUSDT")).toBeTruthy();

    // Switch to Derivatives & L/S preset
    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    await screen.findByTestId("screener-table-derivatives");

    const btcDeriv = screen.getByTestId("screener-row-BTCUSDT");
    expect(within(btcDeriv).getByText("1.15")).toBeTruthy(); // Global Accounts L/S
    expect(within(btcDeriv).getByText("1.48")).toBeTruthy(); // Top Accounts L/S
    expect(within(btcDeriv).getByText("1.92")).toBeTruthy(); // Top Positions L/S
    expect(within(btcDeriv).getByText("+0.513")).toBeTruthy(); // Whale–Retail Divergence
    expect(within(btcDeriv).getByText("+0.021%")).toBeTruthy(); // Basis %
    expect(within(btcDeriv).getByText("$14.20B")).toBeTruthy(); // Coin OI
    expect(within(btcDeriv).getByText("BN")).toBeTruthy(); // Source chip

    // ETHUSDT has null L/S and basis fields -> must display "—" cleanly, never NaN
    const ethDeriv = screen.getByTestId("screener-row-ETHUSDT");
    expect(ethDeriv.textContent).not.toMatch(/NaN/);
    expect(within(ethDeriv).getAllByText("—").length).toBeGreaterThanOrEqual(5);

    // Switch to Quant Signals preset
    fireEvent.click(screen.getByTestId("preset-tab-quant"));
    await screen.findByTestId("screener-table-quant");
    const btcQuant = screen.getByTestId("screener-row-BTCUSDT");
    expect(within(btcQuant).getByText("+0.62 ATR")).toBeTruthy();
    expect(within(btcQuant).getByText("+0.24 ATR")).toBeTruthy();
    expect(within(btcQuant).getByText("42.5")).toBeTruthy();

    // Switch to Spot vs. Perp Flow preset
    fireEvent.click(screen.getByTestId("preset-tab-flow"));
    await screen.findByTestId("screener-table-flow");
    const btcFlow = screen.getByTestId("screener-row-BTCUSDT");
    expect(within(btcFlow).getByText("0.27")).toBeTruthy();
    expect(within(btcFlow).getByText("$2.30B")).toBeTruthy();
    expect(within(btcFlow).getByText("$8.50B")).toBeTruthy();
  });

  it("expands ScreenerRowDrawer on row click, calls fetchSymbolIntelligence, and renders all 4 cards", async () => {
    renderScreener();

    const btcRow = await screen.findByTestId("screener-row-BTCUSDT");
    fireEvent.click(btcRow);

    const drawer = await screen.findByTestId("screener-row-drawer-BTCUSDT");
    await waitFor(() => {
      expect(mockFetchSymbolIntelligence).toHaveBeenCalledWith(
        "BTCUSDT",
        "1h",
        "crypto",
        expect.anything()
      );
    });

    expect(within(drawer).getByTestId("drawer-card-positioning")).toBeTruthy();
    expect(within(drawer).getByTestId("drawer-card-regime")).toBeTruthy();
    expect(within(drawer).getByTestId("drawer-card-drivers")).toBeTruthy();
    expect(within(drawer).getByTestId("drawer-card-envelope")).toBeTruthy();
    expect(within(drawer).getByTestId("drawer-open-chart-btn")).toBeTruthy();
    expect(within(drawer).getByTestId("drawer-analyze-ai-btn")).toBeTruthy();
  });

  it("sorts derivatives columns null-safely putting null rows at bottom in both asc and desc", async () => {
    renderScreener();
    await screen.findByTestId("screener-row-BTCUSDT");

    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    const table = await screen.findByTestId("screener-table-derivatives");

    // Click Whale–Retail header (first click -> desc, second -> asc)
    const whaleHeader = within(table).getByText(/Whale–Retail/i);
    fireEvent.click(whaleHeader);

    const getRowSymbols = () =>
      Array.from(table.querySelectorAll("tbody tr[data-testid^='screener-row-']"))
        .map((tr) => tr.getAttribute("data-testid")?.replace("screener-row-", ""));

    await waitFor(() => {
      expect(getRowSymbols()).toEqual(["BTCUSDT", "SOLUSDT", "ETHUSDT"]);
    });

    // Click again -> asc, ETHUSDT (null) MUST remain at the bottom!
    fireEvent.click(whaleHeader);
    await waitFor(() => {
      expect(getRowSymbols()).toEqual(["SOLUSDT", "BTCUSDT", "ETHUSDT"]);
    });
  });

  it("hides crypto-only derivatives and flow presets when switching to a non-crypto market", async () => {
    renderScreener();
    await screen.findByTestId("preset-tab-derivatives");

    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    await screen.findByTestId("screener-table-derivatives");

    // Switch to Forex market
    fireEvent.click(screen.getByTestId("market-tab-forex"));

    await waitFor(() => {
      expect(screen.queryByTestId("preset-tab-derivatives")).toBeNull();
      expect(screen.queryByTestId("preset-tab-flow")).toBeNull();
      expect(screen.getByTestId("preset-tab-overview")).toBeTruthy();
      expect(screen.getByTestId("preset-tab-quant")).toBeTruthy();
      expect(screen.getByTestId("screener-table-overview")).toBeTruthy();
    });
  });

  it("renders EngineHealthStrip metrics, persistence mode, and expandable learned IC weights", async () => {
    renderScreener();

    await waitFor(() => {
      expect(screen.getByTestId("engine-health-samples").textContent).toContain("420");
    });
    expect(screen.getByTestId("engine-health-hit-rate").textContent).toContain("58.4%");
    expect(screen.getByTestId("engine-health-mean-ev").textContent).toContain("+0.19 ATR");
    expect(screen.getByTestId("engine-health-source").textContent).toContain("HYB");
    expect(screen.getByTestId("engine-health-storage").textContent).toContain("Supabase");

    fireEvent.click(screen.getByTestId("engine-health-toggle-ic"));
    const icDrawer = await screen.findByTestId("engine-health-ic-drawer");
    expect(within(icDrawer).getByTestId("ic-weight-row-whale_retail_divergence").textContent).toContain("+0.145");

    // Switch regime tab inside EngineHealthStrip
    fireEvent.click(within(icDrawer).getByTestId("engine-ic-regime-trend"));
    await waitFor(() => {
      expect(within(icDrawer).getByTestId("ic-weight-row-kaufman_efficiency").textContent).toContain("+0.188");
    });

    // Coverage progress rendered inside dir="ltr"
    const covEl = screen.getByTestId("engine-health-coverage");
    expect(covEl.getAttribute("dir")).toBe("ltr");
    expect(covEl.textContent).toContain("382 / 410");

    // Full L/S coverage rendered right beside Studied inside dir="ltr"
    const fullLsEl = screen.getByTestId("engine-health-full-ls");
    expect(fullLsEl.getAttribute("dir")).toBe("ltr");
    expect(fullLsEl.textContent).toContain("145 / 410");
  });

  it("auto-upgrades bulk_only coin (CHIPUSDT) to Full L/S when search narrows to <= 5 crypto rows", async () => {
    const chipBulk: ScreenerCoinIntelligence = {
      ...MOCK_ETH_NULLS,
      symbol: "CHIPUSDT",
      derivatives: {
        ...MOCK_ETH_NULLS.derivatives!,
        global_ls_ratio: null,
        top_accounts_ls_ratio: null,
        top_positions_ls_ratio: null,
        whale_retail_divergence: null,
        taker_buy_sell_ratio: null,
        positioning_tier: "bulk_only",
      },
    };
    const chipFull: ScreenerCoinIntelligence = {
      ...chipBulk,
      derivatives: {
        ...chipBulk.derivatives!,
        global_ls_ratio: 0.78,
        top_accounts_ls_ratio: 1.22,
        top_positions_ls_ratio: 1.48,
        whale_retail_divergence: 0.641,
        taker_buy_sell_ratio: 1.31,
        positioning_tier: "full",
      },
    };

    CURRENT_TICKERS = [
      ...MOCK_TICKERS,
      {
        symbol: "CHIPUSDT",
        lastPrice: 0.42,
        priceChange: 0.02,
        priceChangePercent: 5.0,
        highPrice: 0.45,
        lowPrice: 0.39,
        volume: 1_000_000,
        quoteVolume: 420_000,
      },
    ];
    mockFetchIntelligence.mockResolvedValueOnce({
      ...MOCK_INTEL_RESPONSE,
      coins: [MOCK_BTC, MOCK_SOL, MOCK_ETH_NULLS, chipBulk],
    });
    mockFetchSymbolIntelligence.mockResolvedValueOnce({
      coin: chipFull,
      market_coverage: "perp_full",
      updated_at: "2026-12-25T02:00:00Z",
    });

    renderScreener();
    await screen.findByTestId("screener-row-CHIPUSDT");

    // Switch to Derivatives & L/S preset first to verify values upgrade in place without opening drawer
    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    await screen.findByTestId("screener-table-derivatives");

    const searchInput = screen.getByLabelText(/Filter symbol|بحث عن رمز/i);
    fireEvent.change(searchInput, { target: { value: "CHIP" } });

    await waitFor(
      () => {
        expect(mockFetchSymbolIntelligence).toHaveBeenCalledWith("CHIPUSDT", "1h", "crypto");
      },
      { timeout: 1500 }
    );

    const chipRow = await screen.findByTestId("screener-row-CHIPUSDT");
    await waitFor(() => {
      expect(within(chipRow).getByText("0.78")).toBeTruthy();
      expect(within(chipRow).getByText("1.22")).toBeTruthy();
      expect(within(chipRow).getByText("1.48")).toBeTruthy();
      expect(within(chipRow).getByText("+0.641")).toBeTruthy();
      expect(within(chipRow).getByText("1.31")).toBeTruthy();
    });
  });

  it("supports Pre-Move Building filter pill, 1-click watchlist add/remove toggle, RTL dir=ltr headers/ratios, and auto-study search", async () => {
    const buildingCoin: ScreenerCoinIntelligence = {
      ...MOCK_ETH_NULLS,
      symbol: "ETHUSDT",
      quant: {
        ...MOCK_ETH_NULLS.quant,
        expected_value_atr: 0.21,
        ev_lcb: -0.04,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "steady",
      },
    };
    mockFetchIntelligence.mockResolvedValueOnce({
      ...MOCK_INTEL_RESPONSE,
      coins: [MOCK_BTC, MOCK_SOL, buildingCoin],
    });
    CURRENT_TICKERS = [
      ...MOCK_TICKERS,
      {
        symbol: "CHIPUSDT",
        lastPrice: 0.42,
        priceChange: 0.02,
        priceChangePercent: 5.0,
        highPrice: 0.45,
        lowPrice: 0.39,
        volume: 1000000,
        quoteVolume: 420000,
      },
    ];

    renderScreener();
    await screen.findByTestId("screener-row-ETHUSDT");

    // Building badge rendered on non-actionable building row
    expect(screen.getByTestId("building-pill-ETHUSDT")).toBeTruthy();

    // Summary actionable ratio wrapped in dir="ltr"
    const ratioEl = screen.getByTestId("summary-actionable-ratio");
    expect(ratioEl.getAttribute("dir")).toBe("ltr");
    expect(ratioEl.textContent).toContain("2 / 3");

    // OI Δ 4h header wrapped in dir="ltr"
    const overviewTable = screen.getByTestId("screener-table-overview");
    const oiHeaderSpan = within(overviewTable).getByText(/OI Δ 4h/);
    expect(oiHeaderSpan.getAttribute("dir")).toBe("ltr");

    // Filter pill filters strictly to pre_move_stage === "building"
    fireEvent.click(screen.getByTestId("filter-pill-building"));
    await waitFor(() => {
      expect(screen.getByTestId("screener-row-ETHUSDT")).toBeTruthy();
      expect(screen.queryByTestId("screener-row-BTCUSDT")).toBeNull();
    });

    // Clear filter and verify 1-click watchlist add & remove toggle on table row
    fireEvent.click(screen.getByTestId("filter-pill-all"));
    await screen.findByTestId("screener-row-SOLUSDT");
    const wlBtn = screen.getByTestId("row-watchlist-btn-SOLUSDT");
    // SOLUSDT starts in default watchlist -> first click removes, second click re-adds
    expect(wlBtn.getAttribute("title")).toMatch(/Remove from watchlist|إزالة/i);
    fireEvent.click(wlBtn);
    await waitFor(() => {
      expect(wlBtn.getAttribute("title")).toMatch(/Watchlist|إضافة/i);
    });
    fireEvent.click(wlBtn);
    await waitFor(() => {
      expect(wlBtn.getAttribute("title")).toMatch(/Remove from watchlist|إزالة/i);
    });

    // Auto-study: searching an unstudied symbol triggers fetchSymbolIntelligence and merges score
    const chipCoin: ScreenerCoinIntelligence = {
      ...buildingCoin,
      symbol: "CHIPUSDT",
    };
    mockFetchSymbolIntelligence.mockResolvedValueOnce({
      coin: chipCoin,
      market_coverage: "perp_full",
      updated_at: "2026-12-25T02:00:00Z",
    });

    const searchInput = screen.getByLabelText(/Filter symbol|بحث عن رمز/i);
    fireEvent.change(searchInput, { target: { value: "CHIP" } });

    await waitFor(
      () => {
        expect(mockFetchSymbolIntelligence).toHaveBeenCalledWith("CHIPUSDT", "1h", "crypto");
      },
      { timeout: 1500 }
    );
    await waitFor(() => {
      expect(screen.getByTestId("building-pill-CHIPUSDT")).toBeTruthy();
    });
  });

  it("renders directional ▲ Long · BUILDING / ▼ Short · BUILDING, hides Strong Buy in Crypto Quant sidebar, shows 15m OI fallback, and uses singular 1 pair", async () => {
    const longBuilding: ScreenerCoinIntelligence = {
      ...MOCK_ETH_NULLS,
      symbol: "ETHUSDT",
      derivatives: {
        ...MOCK_ETH_NULLS.derivatives!,
        oi_change_1h_pct: null,
        oi_accel_15m: 1.35,
      },
      quant: {
        ...MOCK_ETH_NULLS.quant,
        expected_value_atr: 0.25,
        ev_lcb: -0.04,
        win_prob_active: 0.63,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "steady",
      },
    };
    const shortBuilding: ScreenerCoinIntelligence = {
      ...MOCK_SOL,
      symbol: "SOLUSDT",
      quant: {
        ...MOCK_SOL.quant,
        expected_value_atr: 0.21,
        ev_lcb: -0.03,
        win_prob_active: 0.61,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "short",
        building_direction: "short",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "squeeze_stress",
        transition: "steady",
      },
    };

    mockFetchIntelligence.mockResolvedValueOnce({
      ...MOCK_INTEL_RESPONSE,
      coins: [MOCK_BTC, longBuilding, shortBuilding],
    });

    renderScreener();
    await screen.findByTestId("screener-row-ETHUSDT");

    // Compact 2-line QuantScoreCell drops redundant direction text when ▲/▼ arrow is already shown
    const ethBadge = screen.getByTestId("building-pill-ETHUSDT");
    expect(ethBadge.textContent).toBe("BUILDING");
    const solBadge = screen.getByTestId("building-pill-SOLUSDT");
    expect(solBadge.textContent).toBe("BUILDING");

    // QuantScoreCell displays colored directional Win Prob (▲ 63% / ▼ 61%), not grey ● 63%
    const ethScoreBtn = screen.getByTestId("quant-score-btn-ETHUSDT");
    expect(ethScoreBtn.textContent).toContain("▲ 63%");
    expect(ethScoreBtn.textContent).not.toContain("● 63%");
    const solScoreBtn = screen.getByTestId("quant-score-btn-SOLUSDT");
    expect(solScoreBtn.textContent).toContain("▼ 61%");

    // Legacy Strong Buy / Strong Sell MUST NOT appear in Crypto Quant sidebar
    expect(screen.queryByTestId("sidebar-filter-strong-buy")).toBeNull();
    expect(screen.queryByTestId("sidebar-filter-strong-sell")).toBeNull();
    expect(screen.getByTestId("sidebar-filter-actionable")).toBeTruthy();
    expect(screen.getByTestId("sidebar-filter-building")).toBeTruthy();

    // Singular/plural grammar: 3 pairs initially, 1 pair when filtered to single match
    expect(screen.getByTestId("screener-pair-count").textContent?.trim()).toBe("3 pairs");
    const searchInput = screen.getByLabelText(/Filter symbol|بحث عن رمز/i);
    fireEvent.change(searchInput, { target: { value: "ETHUSDT" } });
    await waitFor(() => {
      expect(screen.getByTestId("screener-pair-count").textContent?.trim()).toBe("1 pair");
    });

    // Derivatives & L/S preset shows inline 15m OI fallback when 1h OI Δ is null
    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    await screen.findByTestId("screener-table-derivatives");
    const fallback15m = screen.getByTestId("oi-15m-fallback-ETHUSDT");
    expect(fallback15m.textContent).toContain("15m:");
    expect(fallback15m.textContent).toContain("+1.35%");
    // Compact Src header
    expect(screen.getByText("Src")).toBeTruthy();
  });

  it("searching LIGHTUSDT (bulk_only) triggers fetchSymbolIntelligence, renders Bybit partial_ls Global L/S + OI Δ 1h/4h/24h, and retries after failure", async () => {
    const lightBulk: ScreenerCoinIntelligence = {
      ...MOCK_ETH_NULLS,
      symbol: "LIGHTUSDT",
      derivatives: {
        ...MOCK_ETH_NULLS.derivatives!,
        exchange_source: "bybit",
        oi_change_1h_pct: null,
        oi_change_4h_pct: null,
        oi_change_24h_pct: null,
        global_ls_ratio: null,
        top_accounts_ls_ratio: null,
        top_positions_ls_ratio: null,
        whale_retail_divergence: null,
        taker_buy_sell_ratio: null,
        positioning_tier: "bulk_only",
      },
    };
    const lightPartial: ScreenerCoinIntelligence = {
      ...lightBulk,
      derivatives: {
        ...lightBulk.derivatives!,
        exchange_source: "bybit",
        oi_change_1h_pct: 3.45,
        oi_change_4h_pct: -2.15,
        oi_change_24h_pct: 12.8,
        global_ls_ratio: 1.54,
        top_accounts_ls_ratio: null,
        top_positions_ls_ratio: null,
        whale_retail_divergence: null,
        taker_buy_sell_ratio: null,
        positioning_tier: "partial_ls",
      },
    };

    CURRENT_TICKERS = [
      ...MOCK_TICKERS,
      {
        symbol: "LIGHTUSDT",
        lastPrice: 1.12,
        priceChange: 0.05,
        priceChangePercent: 4.67,
        highPrice: 1.18,
        lowPrice: 1.04,
        volume: 2_000_000,
        quoteVolume: 2_240_000,
      },
    ];
    mockFetchIntelligence.mockResolvedValueOnce({
      ...MOCK_INTEL_RESPONSE,
      coins: [MOCK_BTC, MOCK_SOL, MOCK_ETH_NULLS, lightBulk],
    });
    // First lookup fails -> must NOT permanently dedupe; second lookup succeeds!
    mockFetchSymbolIntelligence
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({
        coin: lightPartial,
        market_coverage: "perp_partial",
        updated_at: "2026-12-25T21:30:00Z",
      });

    renderScreener();
    await screen.findByTestId("screener-row-LIGHTUSDT");

    fireEvent.click(screen.getByTestId("preset-tab-derivatives"));
    await screen.findByTestId("screener-table-derivatives");

    const searchInput = screen.getByLabelText(/Filter symbol|بحث عن رمز/i);
    fireEvent.change(searchInput, { target: { value: "light" } });

    await waitFor(
      () => {
        expect(mockFetchSymbolIntelligence).toHaveBeenCalledTimes(1);
        expect(mockFetchSymbolIntelligence).toHaveBeenLastCalledWith("LIGHTUSDT", "1h", "crypto");
      },
      { timeout: 1500 }
    );
    // Ensure the failed lookup finished settling and cleared the in-flight indicator
    await waitFor(() => {
      expect(screen.queryByTestId("auto-study-indicator")).toBeNull();
    });

    // Advance past 60s failure retry cooldown and trigger a fresh search re-evaluation
    const baseNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(baseNow + 65_000);
    fireEvent.change(searchInput, { target: { value: "lightu" } });
    await waitFor(() => {
      expect(screen.getByTestId("screener-row-LIGHTUSDT")).toBeTruthy();
    });
    // Trigger effect re-run with a different narrowed match count / query
    fireEvent.change(searchInput, { target: { value: "zzzz_none" } });
    await waitFor(() => {
      expect(screen.queryByTestId("screener-row-LIGHTUSDT")).toBeNull();
    });
    fireEvent.change(searchInput, { target: { value: "light" } });

    await waitFor(
      () => {
        expect(mockFetchSymbolIntelligence).toHaveBeenCalledTimes(2);
      },
      { timeout: 1500 }
    );

    const lightRow = await screen.findByTestId("screener-row-LIGHTUSDT");
    await waitFor(() => {
      expect(within(lightRow).getByText("1.54")).toBeTruthy();
      expect(within(lightRow).getByText("+3.45%")).toBeTruthy();
      expect(within(lightRow).getByText("-2.15%")).toBeTruthy();
      expect(within(lightRow).getByText("+12.80%")).toBeTruthy();
    });
    vi.restoreAllMocks();
  });

  it("filters Top Longs & Top Shorts in ascending #1, #2 rank order and renders 5-pillar drawer breakdown with honest OOS note", async () => {
    const longRank1: ScreenerCoinIntelligence = {
      ...MOCK_BTC,
      symbol: "BTCUSDT",
      signal_state: {
        ...MOCK_BTC.signal_state,
        direction: "long",
        is_actionable: true,
        pre_move_stage: "actionable",
        setup_rank: 1,
        setup_score: 86.4,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 1,
        setup_score: 86.4,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.65, location: 0.58, smart_money: null, ignition: 0.44, regime: 0.36 },
      },
    };
    const longRank2: ScreenerCoinIntelligence = {
      ...MOCK_SOL,
      symbol: "SOLUSDT",
      signal_state: {
        ...MOCK_SOL.signal_state,
        direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        building_direction: "long",
        setup_rank: 2,
        setup_score: 72.1,
        ignition_status: "coiling",
        confluence_tier: "fuel_aligned",
        setup_archetype: "dip_accumulation",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 2,
        setup_score: 72.1,
        ignition_status: "coiling",
        confluence_tier: "fuel_aligned",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.35, location: 0.41, smart_money: 0.25, ignition: 0.08, regime: 0.22 },
      },
    };
    const shortRank1: ScreenerCoinIntelligence = {
      ...MOCK_ETH_NULLS,
      symbol: "ETHUSDT",
      signal_state: {
        ...MOCK_ETH_NULLS.signal_state,
        direction: "short",
        candidate_direction: "short",
        is_actionable: true,
        pre_move_stage: "actionable",
        setup_rank: 1,
        setup_score: 80.0,
        ignition_status: "igniting",
        confluence_tier: "fuel_aligned",
        setup_archetype: "rip_distribution",
      },
      setup_ranking: {
        direction: "short",
        setup_rank: 1,
        setup_score: 80.0,
        ignition_status: "igniting",
        confluence_tier: "fuel_aligned",
        setup_archetype: "rip_distribution",
        pillars: { edge: 0.55, location: 0.62, smart_money: 0.4, ignition: 0.3, regime: 0.28 },
      },
    };

    const lowOosHealth: EngineHealthResponse = {
      ...MOCK_HEALTH,
      oos_hit_rate: 0.44,
      mean_realized_ev_atr: -0.05,
    };

    mockFetchEngineHealth.mockResolvedValue(lowOosHealth);
    mockFetchIntelligence.mockResolvedValue({
      ...MOCK_INTEL_RESPONSE,
      coins: [longRank2, shortRank1, longRank1],
      engine_health: lowOosHealth,
    });
    mockFetchSymbolIntelligence.mockResolvedValue({
      coin: longRank1,
      matched_analogues: [],
      model_transparency: {
        ...MOCK_INTEL_RESPONSE.model_transparency,
        oos_hit_rate: 0.44,
        mean_realized_ev_atr: -0.05,
      },
      updated_at: "2026-12-25T22:00:00Z",
    });

    renderScreener();
    await screen.findByTestId("screener-row-BTCUSDT");

    // Click Top Longs (Dip -> Pump) -> strictly Longs in ascending #1, #2 rank order
    fireEvent.click(screen.getByTestId("filter-pill-top-longs"));
    const table = screen.getByTestId("screener-table-overview");
    await waitFor(() => {
      const syms = Array.from(
        table.querySelectorAll("tbody tr[data-testid^='screener-row-']")
      ).map((tr) => tr.getAttribute("data-testid")?.replace("screener-row-", ""));
      expect(syms).toEqual(["BTCUSDT", "SOLUSDT"]);
    });

    // Click Top Shorts (Rip -> Dump) -> strictly Shorts
    fireEvent.click(screen.getByTestId("filter-pill-top-shorts"));
    await waitFor(() => {
      const syms = Array.from(
        table.querySelectorAll("tbody tr[data-testid^='screener-row-']")
      ).map((tr) => tr.getAttribute("data-testid")?.replace("screener-row-", ""));
      expect(syms).toEqual(["ETHUSDT"]);
    });

    // Reset to All, expand BTCUSDT drawer -> verify 5-pillar card with "—" for null smart_money and OOS amber note
    fireEvent.click(screen.getByTestId("filter-pill-all"));
    const btcRow = await screen.findByTestId("screener-row-BTCUSDT");
    fireEvent.click(btcRow);

    const setupCard = await screen.findByTestId("drawer-card-setup-ranking");
    expect(setupCard.textContent).toContain("#1 Long");
    expect(setupCard.textContent).toContain("86/100");
    expect(setupCard.textContent).toContain("Dip → Pump");
    expect(within(setupCard).getByTestId("drawer-pillar-smart_money").textContent).toContain("—");
    expect(within(setupCard).getByTestId("drawer-calibration-note").textContent).toContain(
      "Model OOS calibration maturing"
    );
  });

  it("renders compact 2-line QuantScoreCell (max-w-[235px]) and wrapping filter pill strip", async () => {
    const rank1Squeeze: ScreenerCoinIntelligence = {
      ...MOCK_BTC,
      symbol: "BTCUSDT",
      signal_state: {
        ...MOCK_BTC.signal_state,
        direction: "long",
        is_actionable: true,
        pre_move_stage: "actionable",
        transition: "flipped",
        setup_rank: 1,
        setup_score: 78.4,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "squeeze_ignition",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 1,
        setup_score: 78.4,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "squeeze_ignition",
        pillars: { edge: 0.65, location: 0.52, smart_money: 0.4, ignition: 0.48, regime: 0.36 },
      },
    };
    mockFetchIntelligence.mockResolvedValue({
      ...MOCK_INTEL_RESPONSE,
      coins: [rank1Squeeze, MOCK_SOL, MOCK_ETH_NULLS],
    });

    renderScreener();
    const btn = await screen.findByTestId("quant-score-btn-BTCUSDT");
    // Stacked 2-line compact container with max-w-[235px]
    expect(btn.className).toContain("flex-col");
    expect(btn.className).toContain("max-w-[235px]");

    // Line 1: #1, win prob arrow, EV, FLIP stage tag (cyan)
    const line1 = btn.children[0] as HTMLElement;
    expect(line1.textContent).toContain("#1");
    expect(line1.textContent).toContain("▲ 68%");
    expect(line1.textContent).toContain("+0.62 ATR");
    expect(line1.textContent).toContain("FLIP");
    expect(line1.innerHTML).toContain("cyan");

    // Line 2: score · timing icon + short archetype ("Squeeze")
    const line2 = btn.children[1] as HTMLElement;
    expect(line2.textContent).toContain("78");
    expect(line2.textContent).toContain("⚡");
    expect(line2.textContent).toContain("Squeeze");

    // Filter pill bar wraps cleanly instead of clipping horizontally
    const negFundingPill = screen.getByTestId("filter-pill-negative-funding");
    expect(negFundingPill.parentElement?.className).toContain("flex-wrap");
    expect(negFundingPill.parentElement?.className).not.toContain("overflow-x-auto");
  });

  it("renders 24/7 Auto emerald pill when bg_scanner.is_running is true and hides it when false/absent", async () => {
    mockFetchIntelligence.mockResolvedValue(MOCK_INTEL_RESPONSE);
    mockFetchEngineHealth.mockResolvedValue(MOCK_HEALTH);
    mockFetchTelegramHistory.mockResolvedValue({
      items: [],
      active_positions: [],
      reset_epoch: null,
      bg_scanner: {
        is_running: true,
        last_success_at: "2026-12-26T02:30:00.000Z",
        interval_sec: 60,
        targets: ["crypto:1h", "crypto:4h"],
      },
    });

    const { unmount } = renderScreener();
    const pill = await screen.findByTestId("bg-scanner-auto-pill");
    expect(pill.textContent).toContain("24/7 Auto");
    expect(pill.className).toContain("emerald");
    expect(pill.getAttribute("title")).toContain("crypto:1h, crypto:4h every 60s");
    unmount();

    mockFetchTelegramHistory.mockResolvedValue({
      items: [],
      active_positions: [],
      reset_epoch: null,
      bg_scanner: {
        is_running: false,
        last_success_at: null,
        interval_sec: 60,
        targets: ["crypto:1h"],
      },
    });
    renderScreener();
    await screen.findByTestId("engine-health-strip");
    await waitFor(() => {
      expect(mockFetchTelegramHistory).toHaveBeenCalled();
    });
    expect(screen.queryByTestId("bg-scanner-auto-pill")).toBeNull();
  });
});
