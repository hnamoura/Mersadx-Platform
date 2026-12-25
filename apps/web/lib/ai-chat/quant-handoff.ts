"use client";

import {
  fetchSymbolIntelligence,
  isFiniteNumber,
  type ScreenerCoinIntelligence,
  type ScreenerIntelTimeframe,
  type ScreenerMarket,
} from "@/lib/screener-intelligence";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import type {
  QuantContextDerivatives,
  QuantContextPayload,
} from "@/lib/ai-chat/types";

function roundOpt(v: number | null | undefined, digits = 4): number | undefined {
  if (!isFiniteNumber(v)) return undefined;
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

/**
 * Compress a `ScreenerCoinIntelligence` record into a strict <= 300-token payload.
 * Strictly omits null/undefined/non-finite fields — NEVER fabricates zeros.
 */
export function buildCompactQuantContext(
  coin: ScreenerCoinIntelligence
): QuantContextPayload {
  const q = coin.quant;
  const d = coin.derivatives;

  const derivatives: QuantContextDerivatives = {};
  if (d) {
    const oiUsd = roundOpt(d.open_interest_usd, 0);
    if (oiUsd !== undefined) derivatives.open_interest_usd = oiUsd;
    const oi1h = roundOpt(d.oi_change_1h_pct, 2);
    if (oi1h !== undefined) derivatives.oi_change_1h_pct = oi1h;
    const oi4h = roundOpt(d.oi_change_4h_pct, 2);
    if (oi4h !== undefined) derivatives.oi_change_4h_pct = oi4h;
    const oi24h = roundOpt(d.oi_change_24h_pct, 2);
    if (oi24h !== undefined) derivatives.oi_change_24h_pct = oi24h;
    const oiMcap = roundOpt(d.oi_to_mcap_pct, 2);
    if (oiMcap !== undefined) derivatives.oi_to_mcap_pct = oiMcap;
    const fr = roundOpt(d.funding_rate, 6);
    if (fr !== undefined) derivatives.funding_rate = fr;
    const frAnn = roundOpt(d.funding_annualized_pct, 2);
    if (frAnn !== undefined) derivatives.funding_annualized_pct = frAnn;
    const basis = roundOpt(d.basis_pct, 3);
    if (basis !== undefined) derivatives.basis_pct = basis;
    const spRatio = roundOpt(d.spot_perp_vol_ratio, 3);
    if (spRatio !== undefined) derivatives.spot_perp_vol_ratio = spRatio;
    const gLs = roundOpt(d.global_ls_ratio, 3);
    if (gLs !== undefined) derivatives.global_ls_ratio = gLs;
    const taLs = roundOpt(d.top_accounts_ls_ratio, 3);
    if (taLs !== undefined) derivatives.top_accounts_ls_ratio = taLs;
    const tpLs = roundOpt(d.top_positions_ls_ratio, 3);
    if (tpLs !== undefined) derivatives.top_positions_ls_ratio = tpLs;
    const wDiv = roundOpt(d.whale_retail_divergence, 4);
    if (wDiv !== undefined) derivatives.whale_retail_divergence = wDiv;
    const taker = roundOpt(d.taker_buy_sell_ratio, 3);
    if (taker !== undefined) derivatives.taker_buy_sell_ratio = taker;
    if (typeof d.exchange_source === "string" && d.exchange_source && d.exchange_source !== "none") {
      derivatives.exchange_source = d.exchange_source;
    }
  }

  const regimeProbs: Record<string, number> = {};
  if (coin.regime_probs) {
    for (const [k, v] of Object.entries(coin.regime_probs)) {
      if (isFiniteNumber(v)) regimeProbs[k] = Math.round(v * 1000) / 1000;
    }
  }

  const topDrivers = (coin.top_drivers ?? []).slice(0, 3).map((drv) => ({
    feature: drv.feature,
    ...(drv.label_ar ? { label_ar: drv.label_ar } : {}),
    ...(drv.label_en ? { label_en: drv.label_en } : {}),
    ...(isFiniteNumber(drv.z_score) ? { z_score: Math.round(drv.z_score * 100) / 100 } : {}),
    ...(isFiniteNumber(drv.market_rank)
      ? { market_rank: Math.round(drv.market_rank * 100) / 100 }
      : {}),
    ...(isFiniteNumber(drv.contribution_atr)
      ? { contribution_atr: Math.round(drv.contribution_atr * 1000) / 1000 }
      : {}),
  }));

  const payload: QuantContextPayload = {
    symbol: coin.symbol.toUpperCase(),
    timeframe: coin.timeframe,
    direction: coin.signal_state.direction,
    is_actionable: Boolean(coin.signal_state.is_actionable),
    ...(roundOpt(q?.expected_value_atr, 3) !== undefined
      ? { expected_value_atr: roundOpt(q.expected_value_atr, 3) }
      : {}),
    ...(roundOpt(q?.ev_lcb, 3) !== undefined ? { ev_lcb: roundOpt(q.ev_lcb, 3) } : {}),
    ...(roundOpt(q?.win_prob_long, 3) !== undefined
      ? { win_prob_long: roundOpt(q.win_prob_long, 3) }
      : {}),
    ...(roundOpt(q?.win_prob_short, 3) !== undefined
      ? { win_prob_short: roundOpt(q.win_prob_short, 3) }
      : {}),
    ...(roundOpt(q?.expected_mfe_atr, 3) !== undefined
      ? { expected_mfe_atr: roundOpt(q.expected_mfe_atr, 3) }
      : {}),
    ...(roundOpt(q?.expected_mae_atr, 3) !== undefined
      ? { expected_mae_atr: roundOpt(q.expected_mae_atr, 3) }
      : {}),
    ...(roundOpt(q?.effective_neighbors, 1) !== undefined
      ? { effective_neighbors: roundOpt(q.effective_neighbors, 1) }
      : {}),
    ...(coin.signal_state.dominant_regime
      ? { dominant_regime: coin.signal_state.dominant_regime }
      : {}),
    ...(Object.keys(regimeProbs).length > 0 ? { regime_probs: regimeProbs } : {}),
    ...(topDrivers.length > 0 ? { top_drivers: topDrivers } : {}),
    ...(Object.keys(derivatives).length > 0 ? { derivatives } : {}),
  };

  return payload;
}

export interface LaunchQuantAIChatOptions {
  symbol: string;
  timeframe: ScreenerIntelTimeframe;
  market: ScreenerMarket;
  initialCoin?: ScreenerCoinIntelligence | null;
  locale: "ar" | "en";
  navigate: (url: string) => void;
  setPrefillSymbol?: (symbol: string) => void;
  timeoutMs?: number;
}

/**
 * 1-Click "Inspect & Auto-Draw in AI Chat" handoff:
 * 1) Reuses already-enriched Tier-2 coin detail if present, otherwise fetches
 *    `fetchSymbolIntelligence` with a 2.5s timeout fallback to row-level data.
 * 2) Queues `pendingChartAnalysis` with compact `quantContext` (omitting nulls).
 * 3) Opens MersadX AI Chat drawer and routes to `/chart?symbol=...&interval=...`.
 */
export async function launchQuantAIChatHandoff(
  opts: LaunchQuantAIChatOptions
): Promise<QuantContextPayload | null> {
  const cleanSym = opts.symbol.trim().toUpperCase();
  opts.setPrefillSymbol?.(cleanSym);

  let coin: ScreenerCoinIntelligence | null = opts.initialCoin ?? null;
  const needsTier2 =
    opts.market === "crypto" &&
    (!coin || coin.derivatives?.positioning_tier !== "full");

  if (needsTier2) {
    const timeoutMs = opts.timeoutMs ?? 2500;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const fetchPromise = fetchSymbolIntelligence(
        cleanSym,
        opts.timeframe,
        opts.market,
        controller.signal
      );
      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(null);
        }, timeoutMs);
      });
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (res && res.coin) {
        coin = res.coin;
      }
    } catch {
      // gracefully fall back to row-level coin data
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const quantContext = coin ? buildCompactQuantContext(coin) : null;
  const prompt =
    opts.locale === "ar"
      ? `حلل ${cleanSym} على إطار ${opts.timeframe} وارسم المستويات مع دمج بيانات المشتقات والتقييم الكمي`
      : `Analyze ${cleanSym} on ${opts.timeframe}, draw key levels, and fuse derivatives positioning with quant metrics`;

  const aiStore = useAIChatStore.getState();
  aiStore.setPendingChartAnalysis({
    symbol: cleanSym,
    timeframe: opts.timeframe,
    prompt,
    drawLevels: true,
    locale: opts.locale,
    quantContext,
  });
  aiStore.setOpen(true);

  opts.navigate(
    `/chart?symbol=${encodeURIComponent(cleanSym)}&interval=${encodeURIComponent(opts.timeframe)}`
  );

  return quantContext;
}
