import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LocaleProvider } from "@/lib/locale";
import { ChartProvider } from "@/lib/store";
import { ToastProvider } from "@/lib/toast";
import {
  SignalTransitionFeed,
  mergeSignalTransitions,
  RESET_EPOCH_STORAGE_KEY,
  TRANSITION_FEED_STORAGE_KEY,
  TRANSITION_CHIME_STORAGE_KEY,
} from "@/components/screener/SignalTransitionFeed";
import { ScriptScreenerPanel } from "@/components/screener/ScriptScreenerPanel";
import {
  buildCompactQuantContext,
  launchQuantAIChatHandoff,
} from "@/lib/ai-chat/quant-handoff";
import { buildDeterministicSnapshotSummary } from "@/lib/ai-chat/chart-snapshot";
import { parseTier1Command } from "@/lib/ai-chat/tier1-parser";
import {
  buildScreenerFilterUrl,
  sanitizeScreenerFilter,
} from "@/lib/ai-chat/screener-bridge";
import { ScreenerRowDrawer } from "@/components/screener/ScreenerRowDrawer";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import type { ScreenerCoinIntelligence } from "@/lib/screener-intelligence";
import type { CompactChartSnapshot } from "@/lib/ai-chat/types";

const mockFetchSymbolIntel = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/lib/screener-intelligence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/screener-intelligence")>();
  return {
    ...actual,
    fetchSymbolIntelligence: (...args: unknown[]) => mockFetchSymbolIntel(...args),
  };
});

const mockFetchUnifiedKlines = vi.fn();
vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: (...args: unknown[]) => mockFetchUnifiedKlines(...args),
  };
});

function makeCoin(
  symbol: string,
  overrides: Partial<ScreenerCoinIntelligence> = {}
): ScreenerCoinIntelligence {
  return {
    symbol,
    market: "crypto",
    timeframe: "1h",
    price: 100,
    atr: 2,
    price_change_pct: 2.5,
    z_vector: { whale_retail_divergence: 1.2 },
    market_ranks: { whale_retail_divergence: 0.9 },
    regime_probs: { coil: 0.62, trend: 0.18, chop: 0.12, squeeze_stress: 0.08 },
    derivatives: {
      mark_price: 100.1,
      index_price: 100,
      funding_rate: -0.00012,
      funding_interval_hours: 8,
      funding_annualized_pct: -13.14,
      basis_pct: null,
      open_interest_usd: 5_000_000_000,
      oi_to_mcap_pct: 0.5,
      oi_change_1h_pct: 1.2,
      oi_change_4h_pct: 4.5,
      oi_change_24h_pct: 8.1,
      perp_volume_24h_usd: 2_000_000_000,
      spot_volume_24h_usd: 800_000_000,
      spot_perp_vol_ratio: 0.4,
      global_ls_ratio: 1.15,
      top_accounts_ls_ratio: 1.4,
      top_positions_ls_ratio: 1.85,
      whale_retail_divergence: 0.475,
      taker_buy_sell_ratio: 1.18,
      taker_buy_sell_ratio_1h: null,
      taker_buy_sell_ratio_4h: null,
      exchange_source: "bybit",
      derivatives_updated_at: "2026-12-25T02:00:00Z",
      positioning_tier: "full",
    },
    quant: {
      expected_value_atr: 0.45,
      ev_lcb: 0.14,
      ev_std_err: 0.18,
      ev_ic_atr: 0.35,
      ev_knn_atr: 0.55,
      funding_carry_atr: 0.01,
      expected_mfe_atr: 1.6,
      expected_mae_atr: -0.5,
      win_prob_long: 0.64,
      win_prob_short: 0.36,
      win_prob_active: 0.64,
      effective_neighbors: 42.5,
      matched_count: 80,
      top_similarity: 0.89,
      confidence: 0.52,
      ev_market_rank: 0.94,
    },
    top_drivers: [
      {
        feature: "whale_retail_divergence",
        raw_value: 0.475,
        z_score: 1.6,
        market_rank: 0.92,
        learned_ic_weight: 0.18,
        contribution_atr: 0.21,
        label_en: "Whale-Retail Divergence",
        label_ar: "تباعد الحيتان عن الأفراد",
      },
    ],
    signal_state: {
      direction: "long",
      candidate_direction: "long",
      is_actionable: true,
      dominant_regime: "coil",
      transition: "entered",
    },
    ...overrides,
  };
}

function wrap(ui: React.ReactElement) {
  return render(
    <LocaleProvider>
      <ChartProvider>
        <ToastProvider>{ui}</ToastProvider>
      </ChartProvider>
    </LocaleProvider>
  );
}

function makeBullKlines(count = 60) {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => {
    const close = i === count - 1 ? 120 : 100 + Math.sin(i * 0.5) * 2;
    return {
      openTime: now - (count - i) * 3_600_000,
      open: close - 0.5,
      high: close + 1,
      low: close - 1,
      close,
      volume: 1000 + i * 10,
    };
  });
}

describe("Phase G Slice G3 — SignalTransitionFeed, Hybrid Scanner & AI Chat Bridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    useAIChatStore.getState().resetStore();
  });

  it("deduplicates entered/flipped transitions and respects sessionStorage cap", () => {
    const btcEntered = makeCoin("BTCUSDT");
    const ethFlipped = makeCoin("ETHUSDT", {
      signal_state: {
        direction: "short",
        candidate_direction: "short",
        is_actionable: true,
        dominant_regime: "squeeze_stress",
        transition: "flipped",
      },
    });
    const solSteady = makeCoin("SOLUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        dominant_regime: "chop",
        transition: "steady",
      },
    });

    const t0 = 1_766_628_000_000;
    const first = mergeSignalTransitions([], [btcEntered, ethFlipped, solSteady], "1h", t0);
    expect(first.entries).toHaveLength(2);
    expect(first.newlyActionable).toHaveLength(2);

    // Repeating same snapshot in the same minute bucket must deduplicate
    const second = mergeSignalTransitions(first.entries, [btcEntered, ethFlipped], "1h", t0 + 10_000);
    expect(second.entries).toHaveLength(2);
    expect(second.newlyActionable).toHaveLength(0);
  });

  it("renders SignalTransitionFeed with chime OFF by default and triggers 1-click AI handoff", () => {
    const onSelectSymbol = vi.fn();
    const onAnalyzeWithAI = vi.fn();
    const btc = makeCoin("BTCUSDT");
    const eth = makeCoin("ETHUSDT", {
      signal_state: {
        direction: "short",
        candidate_direction: "short",
        is_actionable: true,
        dominant_regime: "trend",
        transition: "flipped",
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[btc, eth]}
        timeframe="1h"
        onSelectSymbol={onSelectSymbol}
        onAnalyzeWithAI={onAnalyzeWithAI}
      />
    );

    expect(screen.getByTestId("signal-transition-feed")).toBeTruthy();
    expect(screen.getByTestId("transition-feed-count").textContent).toBe("2");
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-ETHUSDT-flipped")).toBeTruthy();

    // Audio chime defaults to OFF and persists to localStorage when toggled
    const chimeBtn = screen.getByTestId("transition-feed-chime-toggle");
    expect(chimeBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chimeBtn);
    expect(chimeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(window.localStorage.getItem(TRANSITION_CHIME_STORAGE_KEY)).toBe("1");

    // Clicking card opens drawer; clicking AI button triggers 1-click handoff
    fireEvent.click(screen.getByTestId("transition-entry-BTCUSDT-entered"));
    expect(onSelectSymbol).toHaveBeenCalledWith("BTCUSDT");

    fireEvent.click(screen.getByTestId("transition-ai-btn-ETHUSDT"));
    expect(onAnalyzeWithAI).toHaveBeenCalledWith("ETHUSDT", expect.objectContaining({ symbol: "ETHUSDT" }));

    expect(window.sessionStorage.getItem(TRANSITION_FEED_STORAGE_KEY)).toContain("BTCUSDT");
  });

  it("intersects MersadScript scan hits with dynamic Quant filters and shows QuantScoreCell", async () => {
    mockFetchUnifiedKlines.mockResolvedValue({ klines: makeBullKlines(), source: "mock" });

    const btc = makeCoin("BTCUSDT");
    const doge = makeCoin("DOGEUSDT", {
      derivatives: {
        ...makeCoin("DOGEUSDT").derivatives!,
        whale_retail_divergence: -0.25,
        funding_rate: 0.0002,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        dominant_regime: "chop",
        transition: "steady",
      },
      quant: {
        ...makeCoin("DOGEUSDT").quant,
        expected_value_atr: -0.1,
        ev_lcb: -0.4,
      },
    });

    const intelMap = new Map<string, ScreenerCoinIntelligence>([
      ["BTCUSDT", btc],
      ["DOGEUSDT", doge],
    ]);

    const onFilterChange = vi.fn();
    const onAnalyzeWithAI = vi.fn();

    const { rerender } = wrap(
      <ScriptScreenerPanel
        candidates={[
          { symbol: "BTCUSDT", lastPrice: 95000, priceChangePercent: 2.7, quoteVolume: 1e9 },
          { symbol: "DOGEUSDT", lastPrice: 0.35, priceChangePercent: 1.1, quoteVolume: 5e8 },
        ]}
        timeframe="1h"
        onTimeframeChange={vi.fn()}
        onOpenSymbol={vi.fn()}
        intelBySymbol={intelMap}
        activeFilter="all"
        onFilterChange={onFilterChange}
        availableFilters={[
          { value: "actionable", labelAr: "إشارات قابلة للتنفيذ", labelEn: "Actionable (EV LCB > 0)" },
          { value: "whale-gt-retail", labelAr: "تباين الحيتان > التجزئة", labelEn: "Whales > Retail" },
        ]}
        onAnalyzeWithAI={onAnalyzeWithAI}
      />
    );

    // Edit script to a guaranteed match (close > 0)
    const textarea = screen.getByRole("textbox");
    fireEvent.change(textarea, {
      target: {
        value: 'indicator "Always Match" overlay\nlet c = close\ndraw c name "C" color sky\nif c > 0 then\n  alert "hit at {close}"\nend',
      },
    });

    const scanBtn = screen.getByRole("button", { name: /Scan with Script|مسح بالسكربت/i });
    fireEvent.click(scanBtn);

    await waitFor(() => {
      expect(screen.getByTestId("script-result-row-BTCUSDT")).toBeTruthy();
      expect(screen.getByTestId("script-result-row-DOGEUSDT")).toBeTruthy();
    });

    // QuantScoreCell renders right alongside MersadScript output
    expect(screen.getByTestId("quant-score-btn-BTCUSDT")).toBeTruthy();
    expect(screen.getByTestId("quant-score-btn-DOGEUSDT")).toBeTruthy();

    // Click dynamic filter pill -> calls onFilterChange("actionable")
    fireEvent.click(screen.getByTestId("script-filter-pill-actionable"));
    expect(onFilterChange).toHaveBeenCalledWith("actionable");

    // Re-render with activeFilter="whale-gt-retail" -> intersects to BTCUSDT only
    rerender(
      <LocaleProvider>
        <ChartProvider>
          <ToastProvider>
            <ScriptScreenerPanel
              candidates={[
                { symbol: "BTCUSDT", lastPrice: 95000, priceChangePercent: 2.7, quoteVolume: 1e9 },
                { symbol: "DOGEUSDT", lastPrice: 0.35, priceChangePercent: 1.1, quoteVolume: 5e8 },
              ]}
              timeframe="1h"
              onTimeframeChange={vi.fn()}
              onOpenSymbol={vi.fn()}
              intelBySymbol={intelMap}
              activeFilter="whale-gt-retail"
              onFilterChange={onFilterChange}
              availableFilters={[
                { value: "actionable", labelAr: "إشارات قابلة للتنفيذ", labelEn: "Actionable (EV LCB > 0)" },
                { value: "whale-gt-retail", labelAr: "تباين الحيتان > التجزئة", labelEn: "Whales > Retail" },
              ]}
              onAnalyzeWithAI={onAnalyzeWithAI}
            />
          </ToastProvider>
        </ChartProvider>
      </LocaleProvider>
    );

    expect(screen.getByTestId("script-result-row-BTCUSDT")).toBeTruthy();
    expect(screen.queryByTestId("script-result-row-DOGEUSDT")).toBeNull();
    expect(screen.getByTestId("script-hybrid-count").textContent).toContain("1/2");

    fireEvent.click(screen.getByTestId("script-ai-btn-BTCUSDT"));
    expect(onAnalyzeWithAI).toHaveBeenCalledWith("BTCUSDT", btc);
  });

  it("launches 1-click Quant-to-AI-Chat handoff omitting null derivatives fields", async () => {
    const bulkOnlyCoin = makeCoin("SOLUSDT", {
      derivatives: {
        ...makeCoin("SOLUSDT").derivatives!,
        basis_pct: null,
        positioning_tier: "bulk_only",
        global_ls_ratio: null,
      },
    });
    const fullCoin = makeCoin("SOLUSDT", {
      derivatives: {
        ...makeCoin("SOLUSDT").derivatives!,
        basis_pct: null,
        positioning_tier: "full",
        global_ls_ratio: 1.22,
        top_positions_ls_ratio: 1.91,
      },
    });
    mockFetchSymbolIntel.mockResolvedValueOnce({ coin: fullCoin });

    const navigate = vi.fn();
    const setPrefillSymbol = vi.fn();

    const qc = await launchQuantAIChatHandoff({
      symbol: "SOLUSDT",
      timeframe: "4h",
      market: "crypto",
      initialCoin: bulkOnlyCoin,
      locale: "ar",
      navigate,
      setPrefillSymbol,
    });

    expect(mockFetchSymbolIntel).toHaveBeenCalledWith("SOLUSDT", "4h", "crypto", expect.anything());
    expect(qc).not.toBeNull();
    expect(qc?.derivatives?.top_positions_ls_ratio).toBe(1.91);
    expect("basis_pct" in (qc?.derivatives ?? {})).toBe(false);

    const store = useAIChatStore.getState();
    expect(store.open).toBe(true);
    expect(store.pendingChartAnalysis?.symbol).toBe("SOLUSDT");
    expect(store.pendingChartAnalysis?.timeframe).toBe("4h");
    expect(store.pendingChartAnalysis?.quantContext?.derivatives?.global_ls_ratio).toBe(1.22);
    expect(setPrefillSymbol).toHaveBeenCalledWith("SOLUSDT");
    expect(navigate).toHaveBeenCalledWith("/chart?symbol=SOLUSDT&interval=4h");

    // Deterministic fallback summary also fuses non-null quantContext
    const snap: CompactChartSnapshot = {
      symbol: "SOLUSDT",
      timeframe: "4h",
      lastPrice: 210,
      bias: "bullish",
      confidence: 70,
      trend: "bullish",
      requestedSchools: ["smc"],
      schoolFindings: [],
      topLevels: [{ kind: "SR", price: 215, label: "Res" }],
      liquidity: [],
      consensusSummary: { bullVotes: 1, bearVotes: 0, neutralVotes: 0 },
      bullCase: { trigger: 215, target: 225, invalidation: 205 },
      bearCase: { trigger: 205, target: 195, invalidation: 216 },
      activeIndicators: [],
    };
    const fallback = buildDeterministicSnapshotSummary(snap, "en", buildCompactQuantContext(fullCoin));
    expect(fallback.reply).toContain("EV +0.45 ATR");
    expect(fallback.reply).toContain("Global L/S 1.22");
    expect(fallback.reply).toContain("TopPos L/S 1.91");
    expect(fallback.reply).not.toContain("Basis ");
  });

  it("parses bilingual Tier-1 voice/text screener preset & quant filter commands", () => {
    const c1 = parseTier1Command("افتح السكرينر على المشتقات ونسب L/S");
    expect(c1?.actions[0].type).toBe("apply_screener_filter");
    expect(c1?.actions[0].params).toMatchObject({ preset: "derivatives" });

    const c2 = parseTier1Command("اعرض عملات ضغط التقلب");
    expect(c2?.actions[0].type).toBe("apply_screener_filter");
    expect(c2?.actions[0].params).toMatchObject({ preset: "quant", filter: "regime-coil" });

    const c3 = parseTier1Command("اعرض الإشارات القابلة للتنفيذ في السكرينر");
    expect(c3?.actions[0].type).toBe("apply_screener_filter");
    expect(c3?.actions[0].params).toMatchObject({ preset: "quant", filter: "actionable" });

    const c4 = parseTier1Command("اعرض العملات اللي الحيتان فيها أكثر من التجزئة");
    expect(c4?.actions[0].type).toBe("apply_screener_filter");
    expect(c4?.actions[0].params).toMatchObject({ preset: "derivatives", filter: "whale-gt-retail" });

    const c5 = parseTier1Command("show squeeze stress coins");
    expect(c5?.actions[0].params).toMatchObject({ preset: "quant", filter: "regime-squeeze_stress" });

    const c6 = parseTier1Command("open screener derivatives");
    expect(c6?.actions[0].params).toMatchObject({ preset: "derivatives" });

    const sanitized = sanitizeScreenerFilter({
      preset: "derivatives",
      filter: "whale-gt-retail",
      sort: "ev_lcb_desc",
    });
    expect(sanitized).toEqual({
      preset: "derivatives",
      filter: "whale-gt-retail",
      sort: "ev_lcb",
      order: "desc",
    });
    expect(buildScreenerFilterUrl(sanitized)).toBe(
      "/screener?preset=derivatives&filter=whale-gt-retail&sort=ev_lcb&order=desc"
    );
  });

  it("supports SignalTransitionFeed defaults (NEW/FLIP + Latest/Symbol), quant filters, since-entry tracking, and +Watchlist", () => {
    const onSelectSymbol = vi.fn();
    const onAnalyzeWithAI = vi.fn();

    const longSqueeze = makeCoin("BTCUSDT", {
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "squeeze_stress",
        transition: "entered",
        entered_at: "2026-12-25T14:40:00Z",
        entry_price: 90000,
        return_since_entry_pct: 1.65,
        active_age_seconds: 1080, // 18m
      },
      derivatives: {
        ...makeCoin("BTCUSDT").derivatives!,
        whale_retail_divergence: 0.42,
        funding_rate: -0.0002,
      },
    });
    const exitedEth = makeCoin("ETHUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        dominant_regime: "chop",
        transition: "exited",
      },
    });
    const shortSol = makeCoin("SOLUSDT", {
      signal_state: {
        direction: "short",
        candidate_direction: "short",
        is_actionable: false,
        dominant_regime: "trend",
        transition: "flipped",
        entry_price: 200,
        return_since_entry_pct: -0.35,
        active_age_seconds: 30,
      },
      quant: {
        ...makeCoin("SOLUSDT").quant,
        ev_lcb: -0.05,
      },
      derivatives: {
        ...makeCoin("SOLUSDT").derivatives!,
        whale_retail_divergence: -0.2,
        funding_rate: 0.0001,
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[longSqueeze, exitedEth, shortSol]}
        timeframe="1h"
        onSelectSymbol={onSelectSymbol}
        onAnalyzeWithAI={onAnalyzeWithAI}
      />
    );

    // Defaults: NEW / FLIP hides EXIT noise; Latest / Symbol ON
    expect(screen.getByTestId("transition-type-new_flip").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("transition-dedupe-latest").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-SOLUSDT-flipped")).toBeTruthy();
    expect(screen.queryByTestId("transition-entry-ETHUSDT-exited")).toBeNull();

    // Since-Entry Δ% & active duration render cleanly
    const tracking = screen.getByTestId("transition-entry-tracking-BTCUSDT");
    expect(tracking.textContent).toContain("18m");
    expect(tracking.textContent).toContain("+1.65%");

    // 1-click Watchlist toggle: BTCUSDT starts in default watchlist -> 1st click removes, 2nd click re-adds
    const wlBtn = screen.getByTestId("transition-watchlist-btn-BTCUSDT");
    expect(wlBtn.getAttribute("title")).toMatch(/Remove|إزالة/);
    fireEvent.click(wlBtn);
    expect(wlBtn.getAttribute("title")).not.toMatch(/Remove|إزالة/);
    fireEvent.click(wlBtn);
    expect(wlBtn.textContent).toMatch(/Watching|مراقبة/);
    expect(wlBtn.getAttribute("title")).toMatch(/Remove|إزالة/);

    // Filter pills: Long + Squeeze Stress + Actionable + Whales > Retail + Negative Funding
    fireEvent.click(screen.getByTestId("transition-dir-long"));
    fireEvent.click(screen.getByTestId("transition-qfilter-squeeze_stress"));
    fireEvent.click(screen.getByTestId("transition-qfilter-actionable"));
    fireEvent.click(screen.getByTestId("transition-qfilter-whale_gt_retail"));
    fireEvent.click(screen.getByTestId("transition-qfilter-negative_funding"));
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.queryByTestId("transition-entry-SOLUSDT-flipped")).toBeNull();

    // Search filters by symbol
    fireEvent.change(screen.getByTestId("transition-search-input"), { target: { value: "DOGE" } });
    expect(screen.queryByTestId("transition-entry-BTCUSDT-entered")).toBeNull();

    // Reset restores defaults
    fireEvent.click(screen.getByTestId("transition-filter-reset"));
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-SOLUSDT-flipped")).toBeTruthy();
  });

  it("renders em-dash instead of fake 0.00 ATR when N_eff is 0 or MFE/MAE is null", async () => {
    const zeroAnalogueCoin = makeCoin("POWRUSDT", {
      quant: {
        ...makeCoin("POWRUSDT").quant,
        effective_neighbors: 0,
        expected_mfe_atr: null,
        expected_mae_atr: null,
      },
    });
    mockFetchSymbolIntel.mockResolvedValueOnce({ coin: zeroAnalogueCoin, matched_analogues: [] });

    wrap(
      <table>
        <tbody>
          <ScreenerRowDrawer
            symbol="POWRUSDT"
            timeframe="1h"
            market="crypto"
            initialCoin={zeroAnalogueCoin}
            colSpan={10}
          />
        </tbody>
      </table>
    );

    const envCard = screen.getByTestId("drawer-card-envelope");
    expect(envCard.textContent).not.toContain("0.00 ATR");
    expect(envCard.textContent).toContain("—");
  });

  it("excludes malformed cross pairs like ETHBTCUSDT and filters pre-move building stage", () => {
    const crossCoin = makeCoin("ETHBTCUSDT", {
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "trend",
        transition: "entered",
      },
    });
    const buildingCoin = makeCoin("CHIPUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "entered",
      },
      quant: {
        ...makeCoin("CHIPUSDT").quant,
        expected_value_atr: 0.18,
        ev_lcb: -0.05,
      },
    });

    const merged = mergeSignalTransitions([], [crossCoin, buildingCoin], "1h", Date.now());
    expect(merged.entries.map((e) => e.symbol)).toEqual(["CHIPUSDT"]);

    wrap(
      <SignalTransitionFeed
        coins={[crossCoin, buildingCoin]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );
    expect(screen.queryByTestId("transition-entry-ETHBTCUSDT-entered")).toBeNull();
    expect(screen.getByTestId("transition-entry-CHIPUSDT-entered")).toBeTruthy();

    fireEvent.click(screen.getByTestId("transition-qfilter-building"));
    expect(screen.getByTestId("transition-entry-CHIPUSDT-entered")).toBeTruthy();
  });

  it("surfaces live active building setups (never 0 / N) when Pre-Move Building is clicked and prunes SAMSUNGUSDT/DUOLUSDT", () => {
    window.sessionStorage.setItem(
      TRANSITION_FEED_STORAGE_KEY,
      JSON.stringify([
        {
          key: "SAMSUNGUSDT:1h:entered:long:1",
          symbol: "SAMSUNGUSDT",
          timeframe: "1h",
          transition: "entered",
          direction: "long",
          isActionable: true,
          expectedValueAtr: 0.4,
          evLcb: 0.1,
          dominantRegime: "trend",
          dominantRegimeProb: 0.6,
          whaleRetailDivergence: null,
          fundingRate: null,
          positioningTier: "bulk_only",
          enteredAt: null,
          entryPrice: null,
          returnSinceEntryPct: null,
          activeAgeSeconds: null,
          topDriverLabelEn: null,
          topDriverLabelAr: null,
          topDriverFeature: null,
          timestampMs: Date.now(),
          coin: makeCoin("SAMSUNGUSDT"),
        },
        {
          key: "DUOLUSDT:1h:entered:short:1",
          symbol: "DUOLUSDT",
          timeframe: "1h",
          transition: "entered",
          direction: "short",
          isActionable: true,
          expectedValueAtr: 0.3,
          evLcb: 0.08,
          dominantRegime: "coil",
          dominantRegimeProb: 0.5,
          whaleRetailDivergence: null,
          fundingRate: null,
          positioningTier: "bulk_only",
          enteredAt: null,
          entryPrice: null,
          returnSinceEntryPct: null,
          activeAgeSeconds: null,
          topDriverLabelEn: null,
          topDriverLabelAr: null,
          topDriverFeature: null,
          timestampMs: Date.now(),
          coin: makeCoin("DUOLUSDT"),
        },
      ])
    );

    const steadyBuildingLong = makeCoin("AVAXUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "steady",
      },
      quant: {
        ...makeCoin("AVAXUSDT").quant,
        expected_value_atr: 0.22,
        ev_lcb: -0.04,
      },
    });
    const equityCoin = makeCoin("SAMSUNGUSDT");

    wrap(
      <SignalTransitionFeed
        coins={[steadyBuildingLong, equityCoin]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    expect(screen.queryByTestId("transition-entry-SAMSUNGUSDT-entered")).toBeNull();
    expect(screen.queryByTestId("transition-entry-DUOLUSDT-entered")).toBeNull();

    // Clicking Pre-Move Building immediately surfaces the live steady building coin
    fireEvent.click(screen.getByTestId("transition-qfilter-building"));
    expect(screen.getByTestId("transition-entry-AVAXUSDT-building")).toBeTruthy();
    expect(screen.getByTestId("transition-feed-count").textContent).toBe("1 / 1");
  });

  it("preserves sticky building_entered_at timestamp in place across live updates without duplicating", () => {
    const initialEnteredIso = "2026-12-25T17:32:00Z";
    const t0 = Date.parse(initialEnteredIso);
    const superBuild1 = makeCoin("SUPERUSDT", {
      quant: {
        ...makeCoin("SUPERUSDT").quant,
        expected_value_atr: 0.19,
        ev_lcb: -0.04,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "building",
        entered_at: initialEnteredIso,
        building_entered_at: initialEnteredIso,
        entry_price: 1.25,
        return_since_entry_pct: 0.0,
        active_age_seconds: 0,
      },
    });

    const first = mergeSignalTransitions([], [superBuild1], "1h", t0);
    expect(first.entries).toHaveLength(1);
    expect(first.entries[0].buildingEnteredAt).toBe(initialEnteredIso);
    expect(first.entries[0].enteredAt).toBe(initialEnteredIso);

    // 7 minutes later: backend holds SUPERUSDT in building with updated EV/LCB/age and same sticky timestamp
    const superBuild2 = makeCoin("SUPERUSDT", {
      quant: {
        ...makeCoin("SUPERUSDT").quant,
        expected_value_atr: 0.24,
        ev_lcb: -0.02,
      },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "building", // even if a re-emitted building transition arrives, MUST NOT duplicate!
        entered_at: "2026-12-25T17:39:00Z",
        building_entered_at: "2026-12-25T17:39:00Z",
        entry_price: 1.30,
        return_since_entry_pct: 2.4,
        active_age_seconds: 420,
      },
    });

    const second = mergeSignalTransitions(first.entries, [superBuild2], "1h", t0 + 420_000);
    expect(second.entries).toHaveLength(1);
    expect(second.entries[0].buildingEnteredAt).toBe(initialEnteredIso);
    expect(second.entries[0].enteredAt).toBe(initialEnteredIso);
    expect(second.entries[0].entryPrice).toBe(1.25);
    expect(second.entries[0].expectedValueAtr).toBe(0.24);
    expect(second.entries[0].evLcb).toBe(-0.02);
    expect(second.entries[0].activeAgeSeconds).toBe(420);
    expect(second.entries[0].returnSinceEntryPct).toBe(2.4);

    // UI render check: switching to Pre-Move Building displays the updated card with sticky timestamp
    window.localStorage.setItem("mersadx:locale", "en");
    wrap(
      <SignalTransitionFeed
        coins={[superBuild1]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId("transition-qfilter-building"));
    const card = screen.getByTestId("transition-entry-SUPERUSDT-building");
    expect(card.textContent).toContain("EV +0.19 ATR");
    const expectedTimeStr = new Date(initialEnteredIso).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    expect(card.textContent).toContain(expectedTimeStr);
  });

  it("strictly separates CONFIRMED vs amber WATCH · BUILDING, enforces mutual exclusion, sorts Best Rank, and filters Igniting Now", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    const confirmedRank2 = makeCoin("ETHUSDT", {
      quant: { ...makeCoin("ETHUSDT").quant, expected_value_atr: 0.42, ev_lcb: 0.18 },
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        pre_move_stage: "actionable",
        dominant_regime: "trend",
        transition: "entered",
        setup_rank: 2,
        setup_score: 76.5,
        ignition_status: "coiling",
        confluence_tier: "fuel_aligned",
        setup_archetype: "trend_continuation",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 2,
        setup_score: 76.5,
        ignition_status: "coiling",
        confluence_tier: "fuel_aligned",
        setup_archetype: "trend_continuation",
        pillars: { edge: 0.5, location: 0.2, smart_money: 0.3, ignition: 0.05, regime: 0.4 },
      },
    });
    const confirmedRank1 = makeCoin("BTCUSDT", {
      quant: { ...makeCoin("BTCUSDT").quant, expected_value_atr: 0.65, ev_lcb: 0.31 },
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        pre_move_stage: "actionable",
        dominant_regime: "coil",
        transition: "entered",
        setup_rank: 1,
        setup_score: 88.2,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 1,
        setup_score: 88.2,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.72, location: 0.64, smart_money: 0.55, ignition: 0.48, regime: 0.42 },
      },
    });
    const watchBuildingPositiveLcb = makeCoin("SOLUSDT", {
      quant: { ...makeCoin("SOLUSDT").quant, expected_value_atr: 0.32, ev_lcb: 0.09 },
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "building",
        setup_rank: 3,
        setup_score: 71.0,
        ignition_status: "igniting",
        confluence_tier: "tech_only",
        setup_archetype: "dip_accumulation",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 3,
        setup_score: 71.0,
        ignition_status: "igniting",
        confluence_tier: "tech_only",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.4, location: 0.5, smart_money: null, ignition: 0.35, regime: 0.3 },
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[confirmedRank2, confirmedRank1, watchBuildingPositiveLcb]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    // Default NEW / FLIP hides BUILDING cards
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-ETHUSDT-entered")).toBeTruthy();
    expect(screen.queryByTestId("transition-entry-SOLUSDT-building")).toBeNull();

    // Confirmed NEW badge label
    expect(screen.getByTestId("transition-badge-BTCUSDT").textContent).toBe("CONFIRMED · NEW");

    // Best Rank sort orders #1 BTCUSDT before #2 ETHUSDT
    fireEvent.click(screen.getByTestId("transition-sort-best_rank"));
    const cards = screen.getAllByTestId(/^transition-entry-/);
    expect(cards[0].getAttribute("data-testid")).toBe("transition-entry-BTCUSDT-entered");
    expect(cards[1].getAttribute("data-testid")).toBe("transition-entry-ETHUSDT-entered");

    // Actionable filter MUST exclude unconfirmed BUILDING even when evLcb > 0
    fireEvent.click(screen.getByTestId("transition-qfilter-actionable"));
    expect(screen.getByTestId("transition-qfilter-actionable").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("transition-qfilter-building").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("transition-entry-SOLUSDT-building")).toBeNull();

    // Mutual exclusion: clicking Pre-Move Building turns Actionable OFF and shows amber WATCH · BUILDING
    fireEvent.click(screen.getByTestId("transition-qfilter-building"));
    expect(screen.getByTestId("transition-qfilter-building").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("transition-qfilter-actionable").getAttribute("aria-pressed")).toBe("false");
    const solBadge = screen.getByTestId("transition-badge-SOLUSDT");
    expect(solBadge.textContent).toBe("WATCH · BUILDING");
    expect(solBadge.className).toContain("amber");
    expect(screen.queryByTestId("transition-entry-BTCUSDT-entered")).toBeNull();

    // Reset and filter ⚡ Igniting Now -> shows BTCUSDT (igniting), excludes ETHUSDT (coiling)
    fireEvent.click(screen.getByTestId("transition-filter-reset"));
    fireEvent.click(screen.getByTestId("transition-qfilter-igniting"));
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.queryByTestId("transition-entry-ETHUSDT-entered")).toBeNull();
  });

  it("shows inline 'Show all N transitions' reset link when filters hide available transitions", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    const coilingActionable = makeCoin("BTCUSDT", {
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        pre_move_stage: "actionable",
        dominant_regime: "coil",
        transition: "entered",
        ignition_status: "coiling",
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 1,
        setup_score: 72.0,
        ignition_status: "coiling",
        confluence_tier: "fuel_aligned",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.4, location: 0.3, smart_money: 0.2, ignition: 0.05, regime: 0.3 },
      },
    });
    const exitedEth = makeCoin("ETHUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        dominant_regime: "chop",
        transition: "exited",
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[coilingActionable, exitedEth]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    // Combine Actionable + ⚡ Igniting Now -> hides both available entries (0 shown, 2 exist)
    fireEvent.click(screen.getByTestId("transition-qfilter-actionable"));
    fireEvent.click(screen.getByTestId("transition-qfilter-igniting"));

    expect(screen.getByText("No transitions match the active filters.")).toBeTruthy();
    const showAllBtn = screen.getByTestId("transition-show-all-btn");
    expect(showAllBtn.textContent).toBe("Show all 2 transitions");

    // 1-click reset reveals all 2 transitions (including exited)
    fireEvent.click(showAllBtn);
    expect(screen.getByTestId("transition-entry-BTCUSDT-entered")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-ETHUSDT-exited")).toBeTruthy();
  });

  it("strips stale #rank pills from EXIT and neutral cards while keeping ranks on NEW and WATCH · BUILDING", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    // Seed sessionStorage with stale ranks on EXIT / neutral cards (ACEUSDT #4, ARPAUSDT #8)
    window.sessionStorage.setItem(
      TRANSITION_FEED_STORAGE_KEY,
      JSON.stringify([
        {
          key: "ACEUSDT:1h:exited:neutral:100",
          symbol: "ACEUSDT",
          timeframe: "1h",
          transition: "exited",
          direction: "neutral",
          isActionable: false,
          expectedValueAtr: 0.1,
          evLcb: -0.2,
          dominantRegime: "chop",
          dominantRegimeProb: 0.55,
          whaleRetailDivergence: null,
          fundingRate: null,
          positioningTier: "bulk_only",
          setupRank: 4,
          setupScore: 61,
          enteredAt: null,
          entryPrice: null,
          returnSinceEntryPct: null,
          activeAgeSeconds: null,
          topDriverLabelEn: null,
          topDriverLabelAr: null,
          topDriverFeature: null,
          timestampMs: Date.now() - 60_000,
          coin: makeCoin("ACEUSDT", {
            signal_state: {
              direction: "neutral",
              candidate_direction: "long",
              is_actionable: false,
              dominant_regime: "chop",
              transition: "exited",
              setup_rank: 4,
            },
          }),
        },
        {
          key: "ARPAUSDT:1h:exited:neutral:101",
          symbol: "ARPAUSDT",
          timeframe: "1h",
          transition: "exited",
          direction: "neutral",
          isActionable: false,
          expectedValueAtr: -0.1,
          evLcb: -0.3,
          dominantRegime: "chop",
          dominantRegimeProb: 0.6,
          whaleRetailDivergence: null,
          fundingRate: null,
          positioningTier: "bulk_only",
          setupRank: 8,
          setupScore: 54,
          enteredAt: null,
          entryPrice: null,
          returnSinceEntryPct: null,
          activeAgeSeconds: null,
          topDriverLabelEn: null,
          topDriverLabelAr: null,
          topDriverFeature: null,
          timestampMs: Date.now() - 50_000,
          coin: makeCoin("ARPAUSDT", {
            signal_state: {
              direction: "neutral",
              candidate_direction: "short",
              is_actionable: false,
              dominant_regime: "chop",
              transition: "exited",
              setup_rank: 8,
            },
          }),
        },
      ])
    );

    const liveAce = makeCoin("ACEUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        is_actionable: false,
        dominant_regime: "chop",
        transition: "exited",
        setup_rank: 4,
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 4,
        setup_score: 61,
        ignition_status: "coiling",
        confluence_tier: "tech_only",
        setup_archetype: "trend_continuation",
        pillars: { edge: 0.1, location: 0.1, smart_money: null, ignition: 0.0, regime: -0.2 },
      },
    });
    const newBtc = makeCoin("BTCUSDT", {
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "coil",
        transition: "entered",
        setup_rank: 1,
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 1,
        setup_score: 84,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.6, location: 0.5, smart_money: 0.4, ignition: 0.5, regime: 0.4 },
      },
    });
    const bldSol = makeCoin("SOLUSDT", {
      signal_state: {
        direction: "neutral",
        candidate_direction: "long",
        building_direction: "long",
        is_actionable: false,
        pre_move_stage: "building",
        dominant_regime: "coil",
        transition: "building",
        setup_rank: 2,
      },
      setup_ranking: {
        direction: "long",
        setup_rank: 2,
        setup_score: 77,
        ignition_status: "igniting",
        confluence_tier: "full_confluence",
        setup_archetype: "dip_accumulation",
        pillars: { edge: 0.4, location: 0.4, smart_money: 0.3, ignition: 0.4, regime: 0.3 },
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[liveAce, newBtc, bldSol]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    // Switch to All tab to inspect EXIT cards alongside NEW
    fireEvent.click(screen.getByTestId("transition-type-all"));
    expect(screen.getByTestId("transition-entry-ACEUSDT-exited")).toBeTruthy();
    expect(screen.getByTestId("transition-entry-ARPAUSDT-exited")).toBeTruthy();
    expect(screen.queryByTestId("transition-rank-ACEUSDT")).toBeNull();
    expect(screen.queryByTestId("transition-rank-ARPAUSDT")).toBeNull();

    // Active NEW card keeps #1 rank pill
    expect(screen.getByTestId("transition-rank-BTCUSDT").textContent).toBe("#1");

    // Pre-Move Building card keeps #2 rank pill
    fireEvent.click(screen.getByTestId("transition-qfilter-building"));
    expect(screen.getByTestId("transition-entry-SOLUSDT-building")).toBeTruthy();
    expect(screen.getByTestId("transition-rank-SOLUSDT").textContent).toBe("#2");
  });

  it("guards against bogus single-poll entry/live price jumps (e.g., -96.26% in 13m)", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    const bogusHnt = makeCoin("HNTUSDT", {
      price: 1.5,
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "coil",
        transition: "entered",
        entry_price: 40.0,
        return_since_entry_pct: -96.26,
        active_age_seconds: 780, // 13m
      },
    });
    const validSui = makeCoin("SUIUSDT", {
      price: 2.05,
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "trend",
        transition: "entered",
        entry_price: 2.0,
        return_since_entry_pct: 2.5,
        active_age_seconds: 300, // 5m
      },
    });

    wrap(
      <SignalTransitionFeed
        coins={[bogusHnt, validSui]}
        timeframe="1h"
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    const hntTracking = screen.getByTestId("transition-entry-tracking-HNTUSDT");
    expect(hntTracking.textContent).toContain("13m");
    expect(hntTracking.textContent).not.toContain("-96.26%");
    expect(hntTracking.textContent).toContain("—");

    const suiTracking = screen.getByTestId("transition-entry-tracking-SUIUSDT");
    expect(suiTracking.textContent).toContain("5m");
    expect(suiTracking.textContent).toContain("+2.50%");
  });

  it("renders Telegram tab with ONLY active_positions, live Δ%, Trail Armed, auto-remove on exit, and empty state", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    const btcActive = makeCoin("BTCUSDT", {
      price: 92700,
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "coil",
        transition: "entered",
        setup_rank: 1,
      },
    });
    const ethRegular = makeCoin("ETHUSDT", {
      price: 3400,
      signal_state: {
        direction: "long",
        candidate_direction: "long",
        is_actionable: true,
        dominant_regime: "trend",
        transition: "entered",
        setup_rank: 2,
      },
    });

    const telegramHistory = {
      reset_epoch: "2026-12-26T01:00:00Z",
      items: [
        {
          id: "SOLUSDT:1h:exit_flipped:2000:2",
          event_type: "exit_flipped" as const,
          symbol: "SOLUSDT",
          timeframe: "1h",
          direction: "long" as const,
          setup_rank: null,
          confluence_tier: "fuel_aligned",
          setup_archetype: "dip_accumulation",
          dominant_regime: "trend",
          entry_price: 200,
          exit_price: 210,
          delta_pct: 5.0,
          hold_duration: "1h 24m",
          ev_atr: -0.1,
          lcb_atr: -0.25,
          sent_at: "2026-12-26T00:00:00Z",
        },
      ],
      active_positions: [
        {
          symbol: "BTCUSDT",
          timeframe: "1h",
          direction: "long" as const,
          entry_price: 90000,
          current_price: 92700,
          delta_pct: 3.0,
          peak_pct: 4.5,
          phase: "runner" as const,
          exhaustion_score: 0.58,
          active_stop_price: 91200,
          breakeven_price: 90270,
          trail_atr_mult: 1.075,
          entry_mfe_atr: 2.1,
          trailing_armed: true,
          entered_at: "2026-12-25T23:00:00Z",
          sent_at: "2026-12-25T23:00:00Z",
          held_sec: 5400,
          setup_rank: 1,
          confluence_tier: "full_confluence",
          setup_archetype: "squeeze_ignition",
          dominant_regime: "coil",
          ev_atr: 0.55,
          lcb_atr: 0.24,
        },
      ],
    };

    const onAnalyzeWithAI = vi.fn();
    const { rerender } = wrap(
      <SignalTransitionFeed
        coins={[btcActive, ethRegular]}
        timeframe="1h"
        telegramHistory={telegramHistory}
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={onAnalyzeWithAI}
      />
    );

    // Subtle Sent badge appears ONLY on active Telegram position (BTCUSDT), not ETHUSDT
    expect(screen.getByTestId("transition-tg-sent-BTCUSDT")).toBeTruthy();
    expect(screen.queryByTestId("transition-tg-sent-ETHUSDT")).toBeNull();

    // Switch to Telegram (1) tab — closed SOLUSDT exit MUST NOT appear!
    const tgTab = screen.getByTestId("transition-type-telegram");
    expect(tgTab.textContent).toContain("Telegram (1)");
    fireEvent.click(tgTab);

    const cards = screen.getAllByTestId(/^telegram-active-entry-/);
    expect(cards).toHaveLength(1);
    expect(cards[0].getAttribute("data-testid")).toBe("telegram-active-entry-BTCUSDT");
    expect(screen.queryByTestId("telegram-active-entry-SOLUSDT")).toBeNull();

    expect(screen.getByTestId("telegram-badge-BTCUSDT-active").textContent).toContain("ACTIVE");
    expect(screen.getByTestId("telegram-rank-BTCUSDT").textContent).toBe("#1");
    expect(screen.getByTestId("telegram-delta-BTCUSDT").textContent).toBe("+3.00%");
    expect(screen.getByTestId("telegram-peak-BTCUSDT").textContent).toContain("+4.50%");
    expect(screen.getByTestId("telegram-phase-BTCUSDT").textContent).toContain("Runner");
    expect(screen.getByTestId("telegram-stop-BTCUSDT").textContent).toContain("$91,200.00");
    expect(screen.getByTestId("telegram-exhaustion-BTCUSDT").textContent).toContain("Top Exh 58%");
    expect(screen.getByTestId("telegram-hold-BTCUSDT").textContent).toContain("1h 30m");
    expect(cards[0].textContent).toContain("Full");
    expect(cards[0].textContent).toContain("$90,000.00");

    // Watchlist and AI buttons exist and work
    expect(screen.getByTestId("telegram-watchlist-btn-BTCUSDT")).toBeTruthy();
    fireEvent.click(screen.getByTestId("telegram-ai-btn-BTCUSDT"));
    expect(onAnalyzeWithAI).toHaveBeenCalledWith("BTCUSDT", expect.objectContaining({ symbol: "BTCUSDT" }));

    // When position exits (active_positions becomes empty), card vanishes and clean empty state renders
    rerender(
      <LocaleProvider>
        <ChartProvider>
          <ToastProvider>
            <SignalTransitionFeed
              coins={[btcActive, ethRegular]}
              timeframe="1h"
              telegramHistory={{ ...telegramHistory, active_positions: [] }}
              onSelectSymbol={vi.fn()}
              onAnalyzeWithAI={onAnalyzeWithAI}
            />
          </ToastProvider>
        </ChartProvider>
      </LocaleProvider>
    );
    expect(screen.getByTestId("transition-type-telegram").textContent).toContain("Telegram (0)");
    expect(screen.getByTestId("telegram-history-empty").textContent).toBe(
      "No active Telegram signals — closed exits stay archived as replies in Telegram."
    );
  });

  it("clears stale browser transition cards when backend reset_epoch advances", () => {
    window.localStorage.setItem("mersadx:locale", "en");
    window.sessionStorage.setItem(RESET_EPOCH_STORAGE_KEY, "2026-12-26T00:00:00Z");
    window.sessionStorage.setItem(
      TRANSITION_FEED_STORAGE_KEY,
      JSON.stringify([
        {
          key: "OLDUSDT:1h:entered:long:1",
          symbol: "OLDUSDT",
          timeframe: "1h",
          transition: "entered",
          direction: "long",
          isActionable: true,
          expectedValueAtr: 0.4,
          evLcb: 0.1,
          dominantRegime: "coil",
          dominantRegimeProb: 0.6,
          whaleRetailDivergence: null,
          fundingRate: null,
          positioningTier: "bulk_only",
          enteredAt: null,
          entryPrice: null,
          returnSinceEntryPct: null,
          activeAgeSeconds: null,
          topDriverLabelEn: null,
          topDriverLabelAr: null,
          topDriverFeature: null,
          timestampMs: Date.now(),
          coin: makeCoin("OLDUSDT"),
        },
      ])
    );

    const { rerender } = wrap(
      <SignalTransitionFeed
        coins={[]}
        timeframe="1h"
        telegramHistory={{
          items: [],
          active_positions: [],
          reset_epoch: "2026-12-26T00:00:00Z",
        }}
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );
    expect(screen.getByTestId("transition-entry-OLDUSDT-entered")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <ChartProvider>
          <ToastProvider>
            <SignalTransitionFeed
              coins={[]}
              timeframe="1h"
              telegramHistory={{
                items: [],
                active_positions: [],
                reset_epoch: "2026-12-26T05:00:00Z",
              }}
              onSelectSymbol={vi.fn()}
              onAnalyzeWithAI={vi.fn()}
            />
          </ToastProvider>
        </ChartProvider>
      </LocaleProvider>
    );

    expect(screen.queryByTestId("transition-entry-OLDUSDT-entered")).toBeNull();
    expect(window.sessionStorage.getItem(RESET_EPOCH_STORAGE_KEY)).toBe("2026-12-26T05:00:00Z");
    expect(window.sessionStorage.getItem(TRANSITION_FEED_STORAGE_KEY)).toBe("[]");
  });

  it("renders all 4 adaptive lifecycle phases, SL/Trail prices, and Top/Bot Exhaustion for Long & Short", () => {
    window.localStorage.setItem("mersadx:locale", "en");

    const telegramHistory = {
      items: [],
      active_positions: [
        {
          symbol: "DEVUSDT",
          timeframe: "1h",
          direction: "long" as const,
          entry_price: 10,
          current_price: 10.08,
          delta_pct: 0.8,
          peak_pct: 0.9,
          phase: "developing" as const,
          exhaustion_score: 0,
          active_stop_price: 9.4,
          breakeven_price: 10.03,
          trail_atr_mult: null,
          entry_mfe_atr: 2.0,
          entered_at: "2026-12-25T23:00:00Z",
          sent_at: "2026-12-25T23:00:00Z",
          held_sec: 1200,
          setup_rank: 1,
          confluence_tier: "fuel_aligned",
          setup_archetype: "dip_accumulation",
          dominant_regime: "coil",
        },
        {
          symbol: "BEUSDT",
          timeframe: "1h",
          direction: "short" as const,
          entry_price: 20,
          current_price: 19.1,
          delta_pct: 4.5,
          peak_pct: 5.0,
          phase: "free_roll" as const,
          exhaustion_score: 0.28,
          active_stop_price: 19.94,
          breakeven_price: 19.94,
          trail_atr_mult: null,
          entry_mfe_atr: 2.4,
          entered_at: "2026-12-25T22:00:00Z",
          sent_at: "2026-12-25T22:00:00Z",
          held_sec: 3600,
          setup_rank: 2,
          confluence_tier: "full_confluence",
          setup_archetype: "rip_distribution",
          dominant_regime: "trend",
        },
        {
          symbol: "CLMXUSDT",
          timeframe: "1h",
          direction: "short" as const,
          entry_price: 50,
          current_price: 44,
          delta_pct: 12.0,
          peak_pct: 13.0,
          phase: "climax" as const,
          exhaustion_score: 0.76,
          active_stop_price: 45.2,
          breakeven_price: 49.85,
          trail_atr_mult: 0.85,
          entry_mfe_atr: 2.6,
          entered_at: "2026-12-25T21:00:00Z",
          sent_at: "2026-12-25T21:00:00Z",
          held_sec: 7200,
          setup_rank: 3,
          confluence_tier: "full_confluence",
          setup_archetype: "rip_distribution",
          dominant_regime: "squeeze_stress",
        },
      ],
    };

    wrap(
      <SignalTransitionFeed
        coins={[]}
        timeframe="1h"
        telegramHistory={telegramHistory}
        onSelectSymbol={vi.fn()}
        onAnalyzeWithAI={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId("transition-type-telegram"));
    expect(screen.getByTestId("telegram-phase-DEVUSDT").textContent).toContain("Developing");
    expect(screen.getByTestId("telegram-stop-DEVUSDT").textContent).toContain("SL");
    expect(screen.getByTestId("telegram-stop-DEVUSDT").textContent).toContain("$9.400");
    expect(screen.queryByTestId("telegram-exhaustion-DEVUSDT")).toBeNull();

    expect(screen.getByTestId("telegram-phase-BEUSDT").textContent).toContain("Free-Roll");
    expect(screen.getByTestId("telegram-stop-BEUSDT").textContent).toContain("SL");
    expect(screen.getByTestId("telegram-exhaustion-BEUSDT").textContent).toContain("Bot Exh 28%");

    expect(screen.getByTestId("telegram-phase-CLMXUSDT").textContent).toContain("Climax");
    expect(screen.getByTestId("telegram-stop-CLMXUSDT").textContent).toContain("Trail");
    expect(screen.getByTestId("telegram-stop-CLMXUSDT").textContent).toContain("$45.200");
    expect(screen.getByTestId("telegram-exhaustion-CLMXUSDT").textContent).toContain("Bot Exh 76%");
  });
});
