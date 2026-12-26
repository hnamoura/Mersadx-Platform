import { getApiBaseUrl, getAuthFetchHeaders } from "@/lib/api";
import type { AssetClass } from "@mersadx/shared";

export type ScreenerIntelTimeframe = "15m" | "1h" | "4h" | "1d";

export type ScreenerMarket =
  | "crypto"
  | "forex"
  | "us"
  | "metals"
  | "indices"
  | "egx"
  | "tadawul";

export type RegimeKey = "coil" | "trend" | "chop" | "squeeze_stress";

export type SignalDirection = "long" | "short" | "neutral";

export type SignalTransition = "steady" | "entered" | "exited" | "flipped" | "building";

export type PreMoveStage = "actionable" | "building" | "neutral";

export type IgnitionStatus = "igniting" | "coiling" | "extended";

export type ConfluenceTier = "full_confluence" | "fuel_aligned" | "tech_only";

export type SetupArchetype =
  | "dip_accumulation"
  | "rip_distribution"
  | "squeeze_ignition"
  | "trend_continuation"
  | "extended_late";

export interface SetupPillars {
  edge: number | null;
  location: number | null;
  smart_money: number | null;
  ignition: number | null;
  regime: number | null;
}

export interface SetupRanking {
  direction: "long" | "short";
  setup_rank: number | null;
  setup_score: number;
  ignition_status: IgnitionStatus;
  confluence_tier: ConfluenceTier;
  setup_archetype: SetupArchetype;
  pillars: SetupPillars;
}

export type PositioningTier = "full" | "partial_ls" | "bulk_only";

export type ExchangeSource = "binance" | "bybit" | "okx" | "hybrid" | "none" | string;

export const REGIME_ORDER: readonly RegimeKey[] = [
  "coil",
  "trend",
  "chop",
  "squeeze_stress",
] as const;

export const FEATURE_LABELS_MAP: Record<
  string,
  { label_en: string; label_ar: string }
> = {
  atr_pct: { label_en: "ATR % Volatility", label_ar: "التذبذب النسبي ATR%" },
  atr_percentile: { label_en: "ATR Self-Percentile", label_ar: "رتبة التذبذب الذاتية" },
  kaufman_efficiency: { label_en: "Kaufman Efficiency", label_ar: "كفاءة الحركة الاتجاهية" },
  vwap_stretch_atr: { label_en: "VWAP Stretch (ATR)", label_ar: "التمدد عن VWAP (ATR)" },
  ema20_stretch_atr: { label_en: "EMA20 Stretch (ATR)", label_ar: "التمدد عن EMA20 (ATR)" },
  rvol_log: { label_en: "Log Relative Volume", label_ar: "الحجم النسبي اللوغاريتمي" },
  return_autocorr: { label_en: "Return Autocorrelation", label_ar: "الارتباط الذاتي للعوائد" },
  mtf_alignment: { label_en: "Multi-Horizon Alignment", label_ar: "توافق الأطر الزمنية" },
  oi_change_1h_pct: { label_en: "OI Velocity 1h %", label_ar: "تسارع الفائدة المفتوحة 1س" },
  oi_change_4h_pct: { label_en: "OI Velocity 4h %", label_ar: "تسارع الفائدة المفتوحة 4س" },
  oi_change_24h_pct: { label_en: "OI Velocity 24h %", label_ar: "تسارع الفائدة المفتوحة 24س" },
  oi_absorption: { label_en: "Silent OI Absorption", label_ar: "امتصاص OI الصامت" },
  oi_accel_15m: { label_en: "15m OI Acceleration", label_ar: "تسارع OI (15د)" },
  oi_to_mcap_pct: { label_en: "OI / Market Cap %", label_ar: "الفائدة المفتوحة للقيمة السوقية" },
  funding_annualized_pct: { label_en: "Annualized Funding %", label_ar: "التمويل السنوي %" },
  basis_pct: { label_en: "Perp-Spot Basis %", label_ar: "فارق العقود عن الفوري %" },
  spot_perp_vol_ratio: { label_en: "Spot / Perp Flow Ratio", label_ar: "نسبة سيولة الفوري للعقود" },
  global_ls_log: { label_en: "Global L/S (log)", label_ar: "نسبة الشراء/البيع العامة" },
  top_accounts_ls_log: { label_en: "Top Accounts L/S (log)", label_ar: "نسبة كبار الحسابات" },
  top_positions_ls_log: { label_en: "Top Positions L/S (log)", label_ar: "نسبة مراكز الحيتان" },
  whale_retail_divergence: { label_en: "Whale-Retail Divergence", label_ar: "تباعد الحيتان عن الأفراد" },
  taker_bs_log: { label_en: "Taker Buy/Sell (log)", label_ar: "نسبة المبادرين شراء/بيع" },
};

export interface RegimeProbs {
  coil: number;
  trend: number;
  chop: number;
  squeeze_stress: number;
}

export interface ScreenerDerivatives {
  mark_price: number | null;
  index_price: number | null;
  funding_rate: number | null;
  funding_interval_hours: number | null;
  funding_annualized_pct: number | null;
  basis_pct: number | null;
  open_interest_usd: number | null;
  oi_to_mcap_pct: number | null;
  oi_change_1h_pct: number | null;
  oi_change_4h_pct: number | null;
  oi_change_24h_pct: number | null;
  oi_absorption?: number | null;
  oi_accel_15m?: number | null;
  perp_volume_24h_usd: number | null;
  spot_volume_24h_usd: number | null;
  spot_perp_vol_ratio: number | null;
  global_ls_ratio: number | null;
  top_accounts_ls_ratio: number | null;
  top_positions_ls_ratio: number | null;
  whale_retail_divergence: number | null;
  taker_buy_sell_ratio: number | null;
  taker_buy_sell_ratio_1h: number | null;
  taker_buy_sell_ratio_4h: number | null;
  exchange_source: ExchangeSource;
  derivatives_updated_at: string | null;
  positioning_tier: PositioningTier;
}

export interface QuantMetrics {
  expected_value_atr: number;
  ev_lcb: number;
  ev_std_err: number;
  ev_ic_atr: number;
  ev_knn_atr: number;
  funding_carry_atr: number;
  expected_mfe_atr: number | null;
  expected_mae_atr: number | null;
  win_prob_long: number;
  win_prob_short: number;
  win_prob_active: number;
  effective_neighbors: number;
  matched_count: number;
  top_similarity: number;
  confidence: number;
  ev_market_rank: number;
}

export interface TopDriver {
  feature: string;
  raw_value: number | null;
  z_score: number;
  market_rank: number | null;
  learned_ic_weight: number;
  contribution_atr: number;
  label_en: string;
  label_ar: string;
}

export interface SignalState {
  direction: SignalDirection;
  candidate_direction: "long" | "short";
  building_direction?: "long" | "short" | null;
  is_actionable: boolean;
  pre_move_stage?: PreMoveStage;
  delta_lcb?: number | null;
  dominant_regime: RegimeKey;
  transition: SignalTransition;
  smoothed_ev?: number | null;
  smoothed_ev_lcb?: number | null;
  entered_at?: string | null;
  building_entered_at?: string | null;
  entry_price?: number | null;
  return_since_entry_pct?: number | null;
  active_age_seconds?: number | null;
  setup_rank?: number | null;
  setup_score?: number | null;
  ignition_status?: IgnitionStatus;
  confluence_tier?: ConfluenceTier;
  setup_archetype?: SetupArchetype;
}

export const EXCLUDED_CROSS_PAIRS = new Set<string>([
  "ETHBTCUSDT",
  "SOLBTCUSDT",
  "BNBBTCUSDT",
  "XRPBTCUSDT",
  "ADABTCUSDT",
  "LTCBTCUSDT",
  "DOGEBTCUSDT",
  "AVAXBTCUSDT",
  "LINKBTCUSDT",
  "DOTBTCUSDT",
  "SUIBTCUSDT",
  "TRXBTCUSDT",
  "XMRBTCUSDT",
  "BCHBTCUSDT",
  "TONBTCUSDT",
  "NEARBTCUSDT",
  "ATOMBTCUSDT",
  "UNIBTCUSDT",
  "OPBTCUSDT",
  "ARBBTCUSDT",
  "AAVEBTCUSDT",
  "SOLETHUSDT",
  "BNBETHUSDT",
  "XRPETHUSDT",
  "ADAETHUSDT",
  "ETHBNBUSDT",
  "SOLBNBUSDT",
  "BTCBNBUSDT",
  "ETHSOLUSDT",
  "BTCSOLUSDT",
]);

const ALLOWED_WRAPPED_BASES = new Set<string>([
  "BTC", "WBTC", "TBTC", "CBTC", "FBTC",
  "ETH", "WETH", "STETH", "WSTETH", "RETH", "WBETH", "CBETH", "EETH", "METH",
  "BNB", "WBNB", "SLISBNB",
  "SOL", "WSOL", "JSOL", "MSOL", "BSOL", "JITOSOL", "BNSOL",
]);

export function isExcludedCrossPair(symbol: string): boolean {
  let clean = (symbol || "").split("#", 1)[0].trim().toUpperCase();
  if (clean.includes(":")) {
    clean = clean.slice(clean.indexOf(":") + 1);
  }
  clean = clean.replace(/[-_/]/g, "");
  if (EXCLUDED_CROSS_PAIRS.has(clean)) return true;
  if (clean.endsWith("USDT")) {
    const base = clean.slice(0, -4);
    if (!base || ALLOWED_WRAPPED_BASES.has(base)) return false;
    if ((base.endsWith("BTC") || base.endsWith("ETH")) && base.length >= 5) {
      return true;
    }
  }
  return false;
}

export const EXCLUDED_STABLECOIN_PAIRS = new Set<string>([
  "USDCUSDT",
  "FDUSDUSDT",
  "TUSDUSDT",
  "USDEUSDT",
  "USDPUSDT",
  "DAIUSDT",
  "BUSDUSDT",
  "PYUSDUSDT",
  "RLUSDUSDT",
  "USD1USDT",
  "UUSDT",
  "BFUSDUSDT",
  "EURUSDT",
  "AEURUSDT",
  "EURIUSDT",
]);

const EXCLUDED_STABLE_BASES = new Set<string>([
  "USDT",
  "USDC",
  "FDUSD",
  "TUSD",
  "USDE",
  "USDP",
  "DAI",
  "BUSD",
  "PYUSD",
  "RLUSD",
  "USD1",
  "U",
  "BFUSD",
  "USDD",
  "EUR",
  "AEUR",
  "EURI",
]);

export const EXCLUDED_EQUITY_TRADFI_BASES = new Set<string>([
  "SAMSUNG", "DUOL", "TSLA", "NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "GOOG",
  "META", "NFLX", "COIN", "MSTR", "QQQ", "SPY", "AMD", "INTC", "PLTR", "CRCL",
  "HOOD", "BABA", "TSM", "ASML", "AVGO", "SMCI", "ARM", "ORCL", "ADBE", "CRM",
  "IBM", "PYPL", "DIS", "UBER", "SHOP", "SNOW", "MARA", "RIOT", "GME", "AMC",
  "RIVN", "LCID", "NIO", "IWM", "DIA", "TLT", "GLD", "SLV", "SOXL", "TQQQ",
  "SQQQ", "HYUNDAI", "SKHYNIX", "SONY", "NOK", "QCOM", "TXN", "CSCO", "WMT",
  "COST", "JNJ", "LLY", "JPM", "BAC", "NET", "MU",
  "XAU", "XAG", "PAXG", "XAUT", "XPT", "XPD", "WTI", "BRENT", "NGAS",
  "SPX500", "NAS100", "US30", "US500", "USTEC", "DJ30", "NDX",
  "EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD",
]);

export function isExcludedEquityOrTradfiPair(symbol: string): boolean {
  let clean = (symbol || "").split("#", 1)[0].trim().toUpperCase();
  if (clean.includes(":")) {
    clean = clean.slice(clean.indexOf(":") + 1);
  }
  clean = clean.replace(/[-_/]/g, "");
  if (!clean) return false;
  const base = clean.endsWith("USDT") || clean.endsWith("USDC") ? clean.slice(0, -4) : clean;
  return EXCLUDED_EQUITY_TRADFI_BASES.has(base);
}

/** Combined Crypto perp universe guard: rejects cross pairs, stablecoin pegs & equity/TradFi perps. */
export function isExcludedNonCryptoPerp(symbol: string): boolean {
  return (
    isExcludedCrossPair(symbol) ||
    isExcludedStablecoinPair(symbol) ||
    isExcludedEquityOrTradfiPair(symbol)
  );
}

export function isExcludedStablecoinPair(symbol: string): boolean {
  let clean = (symbol || "").split("#", 1)[0].trim().toUpperCase();
  if (clean.includes(":")) {
    clean = clean.slice(clean.indexOf(":") + 1);
  }
  clean = clean.replace(/[-_/]/g, "");
  if (EXCLUDED_STABLECOIN_PAIRS.has(clean)) return true;
  if (EXCLUDED_CROSS_PAIRS.has(clean)) return true;
  if (clean.endsWith("USDT") || clean.endsWith("USDC")) {
    const base = clean.slice(0, -4);
    return base.length > 0 && EXCLUDED_STABLE_BASES.has(base);
  }
  return false;
}

export interface ScreenerCoinIntelligence {
  symbol: string;
  market: string;
  timeframe: string;
  price: number | null;
  atr: number | null;
  price_change_pct: number;
  z_vector: Record<string, number | null>;
  market_ranks: Record<string, number | null>;
  regime_probs: RegimeProbs;
  derivatives: ScreenerDerivatives | null;
  quant: QuantMetrics;
  top_drivers: TopDriver[];
  signal_state: SignalState;
  setup_ranking?: SetupRanking | null;
  market_coverage?: "perp_full" | "perp_partial" | "perp_bulk" | "spot_only" | string;
}

export interface MarketSummary {
  coin_count: number;
  actionable_count: number;
  building_count?: number;
  universe_total?: number;
  universe_studied?: number;
  full_ls_studied?: number;
  ls_studied?: number;
  fast_tracked_count?: number;
  regime_distribution: Record<RegimeKey, number>;
  mean_ev_atr: number;
  ev_dispersion_atr: number;
  upper_tail_rank_threshold: number;
  market: string;
  timeframe: string;
  exchange_source: ExchangeSource;
}

export interface ModelTransparency {
  sample_count: number;
  oos_hit_rate: number | null;
  mean_realized_ev_atr: number | null;
  learned_ic_weights: Record<RegimeKey, Record<string, number>>;
  persistence_mode: "supabase" | "memory_fallback" | string;
}

export interface ExchangeHealthEntry {
  status: string;
  last_status_code: number | null;
  last_ok_at: string | null;
  last_error: string | null;
  in_cooldown: boolean;
}

export interface StorageStatus {
  persistence_mode: "supabase" | "memory_fallback" | string;
  configured: boolean;
  memory_snapshot_count: number;
  memory_ic_keys: number;
  last_error: string | null;
}

export interface EngineHealthResponse {
  sample_count: number;
  oos_hit_rate: number | null;
  mean_realized_ev_atr: number | null;
  effective_n: Record<string, number>;
  learned_ic_weights: Record<RegimeKey, Record<string, number>>;
  persistence_mode: "supabase" | "memory_fallback" | string;
  storage: StorageStatus;
  exchange_health: Record<string, ExchangeHealthEntry>;
  exchange_source?: ExchangeSource;
  bootstrap_done: boolean;
  universe_total?: number;
  universe_studied?: number;
  full_ls_studied?: number;
  ls_studied?: number;
  fast_tracked_count?: number;
  updated_at: string | null;
}

export interface ScreenerIntelligenceResponse {
  coins: ScreenerCoinIntelligence[];
  market_summary: MarketSummary;
  model_transparency: ModelTransparency;
  engine_health: EngineHealthResponse;
  updated_at: string;
}

export interface MatchedAnalogue {
  symbol: string | null;
  created_at: string | null;
  similarity: number;
  realized_y_atr: number | null;
  mfe_4h_atr: number | null;
  mae_4h_atr: number | null;
}

export interface SymbolIntelligenceResponse {
  coin?: ScreenerCoinIntelligence;
  matched_analogues?: MatchedAnalogue[];
  model_transparency?: ModelTransparency;
  engine_health?: EngineHealthResponse;
  symbol?: string;
  market?: string;
  timeframe?: string;
  error?: string;
  derivatives?: ScreenerDerivatives | null;
  market_coverage?: "perp_full" | "perp_partial" | "perp_bulk" | "spot_only" | string;
  updated_at: string;
}

export interface FetchScreenerIntelligenceParams {
  timeframe?: ScreenerIntelTimeframe;
  limit?: number;
  market?: ScreenerMarket;
  extraSymbols?: string[];
  signal?: AbortSignal;
}

export function mapAssetClassToMarket(assetClass: AssetClass): ScreenerMarket {
  return assetClass as ScreenerMarket;
}

export async function fetchScreenerIntelligence(
  params: FetchScreenerIntelligenceParams = {}
): Promise<ScreenerIntelligenceResponse> {
  const { timeframe = "1h", limit = 500, market = "crypto", extraSymbols, signal } = params;
  const qs = new URLSearchParams({
    timeframe,
    limit: String(Math.max(1, Math.min(500, Math.round(limit)))),
    market,
  });
  if (extraSymbols && extraSymbols.length > 0) {
    const cleaned = Array.from(
      new Set(
        extraSymbols
          .map((s) => s.trim().toUpperCase())
          .filter((s) => s.length > 0 && s.length <= 32)
      )
    ).slice(0, 30);
    if (cleaned.length > 0) {
      qs.set("extra_symbols", cleaned.join(","));
    }
  }
  const url = `${getApiBaseUrl()}/api/v1/screener/intelligence?${qs.toString()}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Screener intelligence HTTP ${res.status}`);
  }
  return (await res.json()) as ScreenerIntelligenceResponse;
}

export async function fetchSymbolIntelligence(
  symbol: string,
  timeframe: ScreenerIntelTimeframe = "1h",
  market: ScreenerMarket = "crypto",
  signal?: AbortSignal
): Promise<SymbolIntelligenceResponse> {
  const cleanSym = encodeURIComponent(symbol.trim().toUpperCase());
  const qs = new URLSearchParams({ timeframe, market });
  const url = `${getApiBaseUrl()}/api/v1/screener/intelligence/${cleanSym}?${qs.toString()}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Symbol intelligence HTTP ${res.status}`);
  }
  return (await res.json()) as SymbolIntelligenceResponse;
}

export type TelegramHistoryEventType = "entry" | "flip" | "exit" | "exit_flipped";

export interface TelegramHistoryItem {
  id: string;
  event_type: TelegramHistoryEventType;
  symbol: string;
  timeframe: string;
  direction: SignalDirection | null;
  setup_rank: number | null;
  confluence_tier: string | null;
  setup_archetype: string | null;
  dominant_regime: string | null;
  entry_price: number | null;
  exit_price: number | null;
  delta_pct: number | null;
  hold_duration: string | null;
  ev_atr: number | null;
  lcb_atr: number | null;
  sent_at: string;
}

export type TelegramPositionPhase = "developing" | "free_roll" | "runner" | "climax";

export interface TelegramActivePosition {
  symbol: string;
  timeframe: string;
  direction: SignalDirection | null;
  entry_price: number | null;
  current_price?: number | null;
  peak_price?: number | null;
  delta_pct?: number | null;
  peak_pct?: number | null;
  phase?: TelegramPositionPhase | null;
  exhaustion_score?: number | null;
  exhaustion_drivers?: string[];
  trail_atr_mult?: number | null;
  breakeven_price?: number | null;
  active_stop_price?: number | null;
  entry_mfe_atr?: number | null;
  trailing_armed?: boolean;
  stop_price?: number | null;
  trail_stop_price?: number | null;
  entered_at: string | null;
  sent_at?: string | null;
  held_sec?: number | null;
  setup_rank: number | null;
  confluence_tier: string | null;
  setup_archetype: string | null;
  dominant_regime: string | null;
  ev_atr?: number | null;
  lcb_atr?: number | null;
}

export interface TelegramBgScannerStatus {
  is_running: boolean;
  last_success_at: string | null;
  interval_sec: number;
  targets: string[];
}

export interface TelegramHistoryResponse {
  items: TelegramHistoryItem[];
  active_positions: TelegramActivePosition[];
  reset_epoch?: string | null;
  bg_scanner?: TelegramBgScannerStatus | null;
}

export interface AdminScreenerResetPayload {
  reset_telegram?: boolean;
  reset_ic_weights?: boolean;
  reset_transitions?: boolean;
  notify_telegram?: boolean;
}

export interface AdminScreenerResetResponse {
  ok: boolean;
  reset_epoch: string;
  cleared: {
    telegram_positions: number;
    oos_rows_deleted: number;
    ic_weights_reset: boolean;
    telegram_notified: boolean;
  };
}

export async function postAdminScreenerReset(
  payload: AdminScreenerResetPayload = {}
): Promise<AdminScreenerResetResponse> {
  const url = `${getApiBaseUrl()}/api/screener/admin/reset`;
  const headers = await getAuthFetchHeaders({
    "Content-Type": "application/json",
    Accept: "application/json",
  });
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      reset_telegram: true,
      reset_ic_weights: true,
      reset_transitions: true,
      notify_telegram: true,
      ...payload,
    }),
  });
  if (!res.ok) {
    throw new Error(`Admin reset HTTP ${res.status}`);
  }
  return (await res.json()) as AdminScreenerResetResponse;
}

export async function fetchTelegramHistory(
  limit = 50,
  signal?: AbortSignal
): Promise<TelegramHistoryResponse> {
  const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
  const url = `${getApiBaseUrl()}/api/screener/telegram/history?limit=${safeLimit}`;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) {
      return { items: [], active_positions: [], reset_epoch: null, bg_scanner: null };
    }
    const data = (await res.json()) as Partial<TelegramHistoryResponse>;
    const rawBg = data?.bg_scanner;
    const bg_scanner: TelegramBgScannerStatus | null =
      rawBg && typeof rawBg === "object" && typeof rawBg.is_running === "boolean"
        ? {
            is_running: rawBg.is_running,
            last_success_at: typeof rawBg.last_success_at === "string" ? rawBg.last_success_at : null,
            interval_sec: isFiniteNumber(rawBg.interval_sec) ? rawBg.interval_sec : 60,
            targets: Array.isArray(rawBg.targets)
              ? rawBg.targets.filter((t): t is string => typeof t === "string")
              : [],
          }
        : null;
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      active_positions: Array.isArray(data?.active_positions) ? data.active_positions : [],
      reset_epoch: typeof data?.reset_epoch === "string" ? data.reset_epoch : null,
      bg_scanner,
    };
  } catch {
    return { items: [], active_positions: [], reset_epoch: null, bg_scanner: null };
  }
}

export async function fetchScreenerEngineHealth(
  timeframe: ScreenerIntelTimeframe = "1h",
  market: ScreenerMarket = "crypto",
  signal?: AbortSignal
): Promise<EngineHealthResponse> {
  const qs = new URLSearchParams({ timeframe, market });
  const url = `${getApiBaseUrl()}/api/v1/screener/engine-health?${qs.toString()}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Engine health HTTP ${res.status}`);
  }
  return (await res.json()) as EngineHealthResponse;
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Null-safe numeric comparator that ALWAYS places null, undefined, and NaN
 * values at the bottom of the sorted list regardless of ascending/descending order.
 */
export function compareNullableNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
  order: "asc" | "desc"
): number {
  const aValid = isFiniteNumber(a);
  const bValid = isFiniteNumber(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return order === "asc" ? a - b : b - a;
}

export function formatRatio(v: number | null | undefined, digits = 2): string {
  if (!isFiniteNumber(v)) return "—";
  return v.toFixed(digits);
}

export function formatSignedLog(v: number | null | undefined, digits = 2): string {
  if (!isFiniteNumber(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;
}

export function formatSignedAtr(v: number | null | undefined, digits = 2): string {
  if (!isFiniteNumber(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)} ATR`;
}

export function formatNullablePercent(
  v: number | null | undefined,
  digits = 2,
  signed = true
): string {
  if (!isFiniteNumber(v)) return "—";
  const prefix = signed && v > 0 ? "+" : "";
  return `${prefix}${v.toFixed(digits)}%`;
}

export function formatFundingRatePct(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "—";
  const pct = v * 100;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(4)}%`;
}

export function formatZScore(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}σ`;
}

export function formatRankPct(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "—";
  return `${Math.round(v * 100)}%`;
}

export function formatExchangeChip(source: ExchangeSource | null | undefined): string {
  if (!source) return "—";
  const s = source.toLowerCase();
  if (s === "binance") return "BN";
  if (s === "bybit") return "BY";
  if (s === "okx") return "OKX";
  if (s === "hybrid") return "HYB";
  if (s === "none") return "—";
  return s.slice(0, 3).toUpperCase();
}

export function resolveActiveExchangeSource(
  health: EngineHealthResponse | null | undefined,
  summarySource?: ExchangeSource | null
): ExchangeSource {
  if (summarySource && summarySource !== "none") return summarySource;
  if (health?.exchange_source && health.exchange_source !== "none") {
    return health.exchange_source;
  }
  const ex = health?.exchange_health;
  if (!ex) return "none";
  const okList = Object.entries(ex)
    .filter(([, entry]) => entry?.status === "ok")
    .map(([name]) => name);
  if (okList.length > 1) return "hybrid";
  if (okList.length === 1) return okList[0];
  return "none";
}

export interface RegimeVisualMeta {
  key: RegimeKey;
  labelAr: string;
  labelEn: string;
  pillClass: string;
  barClass: string;
  textClass: string;
}

export function getRegimeMeta(regime: RegimeKey | string | undefined): RegimeVisualMeta {
  switch (regime) {
    case "coil":
      return {
        key: "coil",
        labelAr: "ضغط تقلب",
        labelEn: "Coil",
        pillClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35",
        barClass: "bg-amber-500",
        textClass: "text-amber-700 dark:text-amber-300",
      };
    case "trend":
      return {
        key: "trend",
        labelAr: "اتجاه",
        labelEn: "Trend",
        pillClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35",
        barClass: "bg-emerald-500",
        textClass: "text-emerald-700 dark:text-emerald-400",
      };
    case "squeeze_stress":
      return {
        key: "squeeze_stress",
        labelAr: "ضغط تصفية",
        labelEn: "Squeeze Stress",
        pillClass: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35",
        barClass: "bg-rose-500",
        textClass: "text-rose-700 dark:text-rose-400",
      };
    case "chop":
    default:
      return {
        key: "chop",
        labelAr: "تذبذب",
        labelEn: "Chop",
        pillClass: "bg-surface-2 text-muted border-border",
        barClass: "bg-slate-400 dark:bg-slate-500",
        textClass: "text-muted",
      };
  }
}

export function getFeatureLabel(
  featureKey: string,
  locale: "ar" | "en",
  override?: { label_ar?: string; label_en?: string }
): string {
  if (override) {
    const text = locale === "ar" ? override.label_ar : override.label_en;
    if (text) return text;
  }
  const meta = FEATURE_LABELS_MAP[featureKey];
  if (!meta) return featureKey;
  return locale === "ar" ? meta.label_ar : meta.label_en;
}

export function getArchetypeLabel(
  archetype: SetupArchetype | string | null | undefined,
  locale: "ar" | "en"
): string {
  switch (archetype) {
    case "dip_accumulation":
      return locale === "ar" ? "قاع ← صعود" : "Dip → Pump";
    case "rip_distribution":
      return locale === "ar" ? "قمة ← هبوط" : "Rip → Dump";
    case "squeeze_ignition":
      return locale === "ar" ? "انفجار ضغط" : "Squeeze Ignition";
    case "extended_late":
      return locale === "ar" ? "ممتد متأخر" : "Extended Late";
    case "trend_continuation":
    default:
      return locale === "ar" ? "استمرار اتجاه" : "Trend Cont.";
  }
}

export function getIgnitionBadge(
  status: IgnitionStatus | string | null | undefined,
  locale: "ar" | "en"
): { icon: string; label: string; shortLabel: string; className: string } {
  switch (status) {
    case "igniting":
      return {
        icon: "⚡",
        label: locale === "ar" ? "⚡ شرارة فورية" : "⚡ Igniting",
        shortLabel: locale === "ar" ? "⚡ فوري" : "⚡ Ign.",
        className:
          "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      };
    case "extended":
      return {
        icon: "⚠️",
        label: locale === "ar" ? "⚠️ ممتد" : "⚠️ Extended",
        shortLabel: locale === "ar" ? "⚠️ ممتد" : "⚠️ Ext.",
        className:
          "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300",
      };
    case "coiling":
    default:
      return {
        icon: "⏳",
        label: locale === "ar" ? "⏳ قيد التجهيز" : "⏳ Coiling",
        shortLabel: locale === "ar" ? "⏳ تجهيز" : "⏳ Coil",
        className:
          "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
  }
}

export function getConfluenceBadge(
  tier: ConfluenceTier | string | null | undefined,
  locale: "ar" | "en"
): { label: string; shortLabel: string; className: string } {
  switch (tier) {
    case "full":
    case "full_confluence":
      return {
        label: locale === "ar" ? "توافق كامل" : "Full Confluence",
        shortLabel: locale === "ar" ? "كامل" : "Full",
        className:
          "border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
      };
    case "fuel":
    case "fuel_aligned":
      return {
        label: locale === "ar" ? "وقود متوافق" : "Fuel Aligned",
        shortLabel: locale === "ar" ? "وقود" : "Fuel",
        className:
          "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "tech_only":
    default:
      return {
        label: locale === "ar" ? "فني فقط" : "Tech Only",
        shortLabel: locale === "ar" ? "فني" : "Tech",
        className: "border-border bg-surface text-muted",
      };
  }
}

/**
 * Resolve effective candidate direction from live signal state & setup ranking.
 */
export function resolveCandidateDirection(
  intel: ScreenerCoinIntelligence | null | undefined
): "long" | "short" | null {
  if (!intel) return null;
  const sig = intel.signal_state;
  if (sig.is_actionable && (sig.direction === "long" || sig.direction === "short")) {
    return sig.direction;
  }
  if (
    sig.pre_move_stage === "building" &&
    (sig.building_direction === "long" || sig.building_direction === "short")
  ) {
    return sig.building_direction;
  }
  if (intel.setup_ranking?.direction === "long" || intel.setup_ranking?.direction === "short") {
    return intel.setup_ranking.direction;
  }
  if (sig.candidate_direction === "long" || sig.candidate_direction === "short") {
    return sig.candidate_direction;
  }
  return null;
}

/**
 * Single source of truth for dynamic Phase G quant & positioning filters.
 * Shared across the main Quant Screener table and the Hybrid MersadScript scanner tab.
 */
export function matchesQuantFilter(
  intel: ScreenerCoinIntelligence | null | undefined,
  filter: string
): boolean {
  if (!filter || filter === "all") return true;
  if (!intel) return false;

  if (filter === "top-longs") {
    const stage = intel.signal_state.is_actionable
      ? "actionable"
      : intel.signal_state.pre_move_stage ?? "neutral";
    if (stage !== "actionable" && stage !== "building") return false;
    return resolveCandidateDirection(intel) === "long";
  }
  if (filter === "top-shorts") {
    const stage = intel.signal_state.is_actionable
      ? "actionable"
      : intel.signal_state.pre_move_stage ?? "neutral";
    if (stage !== "actionable" && stage !== "building") return false;
    return resolveCandidateDirection(intel) === "short";
  }
  if (filter === "igniting") {
    const status = intel.setup_ranking?.ignition_status ?? intel.signal_state.ignition_status;
    return status === "igniting";
  }
  if (filter === "actionable") {
    return intel.signal_state.is_actionable === true;
  }
  if (filter === "building") {
    return (
      intel.signal_state.pre_move_stage === "building" &&
      intel.signal_state.is_actionable !== true
    );
  }
  if (filter === "new-or-flipped") {
    const tr = intel.signal_state.transition;
    return tr === "entered" || tr === "flipped";
  }
  if (filter.startsWith("regime-")) {
    const targetRegime = filter.slice("regime-".length) as RegimeKey;
    return intel.signal_state.dominant_regime === targetRegime;
  }
  if (filter === "whale-gt-retail") {
    const v = intel.derivatives?.whale_retail_divergence;
    return isFiniteNumber(v) && v > 0;
  }
  if (filter === "negative-funding") {
    const v = intel.derivatives?.funding_rate;
    return isFiniteNumber(v) && v < 0;
  }
  if (filter === "full-ls") {
    return intel.derivatives?.positioning_tier === "full";
  }
  return true;
}

export const QUANT_FILTER_VALUES = new Set<string>([
  "top-longs",
  "top-shorts",
  "igniting",
  "actionable",
  "building",
  "new-or-flipped",
  "regime-coil",
  "regime-trend",
  "regime-squeeze_stress",
  "regime-chop",
  "whale-gt-retail",
  "negative-funding",
  "full-ls",
]);

export function isQuantFilterValue(filter: string): boolean {
  return QUANT_FILTER_VALUES.has(filter);
}
