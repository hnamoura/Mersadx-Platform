"use client";

import { SECTOR_OPTIONS } from "@mersadx/shared";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { registerActionExecutor } from "@/lib/ai-chat/action-bus";
import type {
  ActionExecutionContext,
  ActionExecutorResult,
  ChatAction,
} from "@/lib/ai-chat/types";

export const SCREENER_APPLY_FILTER_EVENT = "mersadx:screener-apply-filter";

export interface ScreenerFilterDetail {
  preset?: "overview" | "derivatives" | "quant" | "flow";
  filter?: string;
  sort?: string;
  order?: "asc" | "desc";
  minVol?: string;
  sector?: string;
  mode?: "ta" | "script";
}

export const VALID_SCREENER_PRESETS = new Set([
  "overview",
  "derivatives",
  "quant",
  "flow",
]);

export const VALID_SCREENER_FILTERS = new Set([
  "all",
  "actionable",
  "new-or-flipped",
  "regime-coil",
  "regime-trend",
  "regime-squeeze_stress",
  "regime-chop",
  "whale-gt-retail",
  "negative-funding",
  "full-ls",
  "strong-buy",
  "strong-sell",
  "high-rvol",
  "above-vwap-bull",
  "mfi-oversold",
  "gainers",
  "losers",
  "rsi-oversold",
  "rsi-overbought",
  "stoch-oversold",
  "adx-trend",
  "bb-squeeze",
  "macd-bull",
  "golden-cross",
  "high-vol",
  "high-liquidity",
  "near-high",
  "near-low",
]);

export const VALID_SCREENER_SORTS = new Set([
  "change",
  "volume",
  "price",
  "symbol",
  "rsi",
  "rating",
  "score",
  "rvol",
  "expected_value_atr",
  "ev_lcb",
  "win_prob_active",
  "expected_mfe_atr",
  "effective_neighbors",
  "funding_rate",
  "funding_annualized_pct",
  "basis_pct",
  "open_interest_usd",
  "oi_to_mcap_pct",
  "oi_change_1h_pct",
  "oi_change_4h_pct",
  "oi_change_24h_pct",
  "global_ls_ratio",
  "top_accounts_ls_ratio",
  "top_positions_ls_ratio",
  "whale_retail_divergence",
  "taker_buy_sell_ratio",
  "spot_volume_24h_usd",
  "perp_volume_24h_usd",
  "spot_perp_vol_ratio",
]);

export const VALID_SCREENER_SECTORS = new Set(
  SECTOR_OPTIONS.map((opt) => opt.key)
);

const ALLOWED_MIN_VOL = new Set(["0", "1000000", "10000000", "100000000"]);

/**
 * Sanitize untrusted screener action parameters from Tier-1 or Tier-2 LLM output.
 */
export function sanitizeScreenerFilter(
  params: Record<string, unknown>
): ScreenerFilterDetail {
  const detail: ScreenerFilterDetail = {};

  if (typeof params.preset === "string") {
    const cleanPreset = params.preset.trim().toLowerCase();
    if (VALID_SCREENER_PRESETS.has(cleanPreset)) {
      detail.preset = cleanPreset as ScreenerFilterDetail["preset"];
    }
  }

  if (typeof params.filter === "string") {
    const clean = params.filter.trim().toLowerCase();
    if (VALID_SCREENER_FILTERS.has(clean)) detail.filter = clean;
  }

  if (typeof params.sort === "string") {
    const raw = params.sort.trim().toLowerCase();
    if (VALID_SCREENER_SORTS.has(raw)) {
      detail.sort = raw;
    } else if (raw.includes("_")) {
      const parts = raw.split("_");
      const ord = parts[parts.length - 1];
      const k = parts.slice(0, -1).join("_");
      if (VALID_SCREENER_SORTS.has(k)) detail.sort = k;
      if (ord === "asc" || ord === "desc") detail.order = ord;
    }
  }

  if (params.order === "asc" || params.order === "desc") {
    detail.order = params.order;
  }

  if (params.minVol !== undefined && params.minVol !== null) {
    const rawVol = String(params.minVol).trim();
    if (ALLOWED_MIN_VOL.has(rawVol)) {
      detail.minVol = rawVol;
    } else {
      const num = Number(rawVol);
      if (Number.isFinite(num) && num >= 0) {
        detail.minVol = String(Math.round(num));
      }
    }
  }

  if (typeof params.sector === "string") {
    const cleanSector = params.sector.trim().toLowerCase();
    if (VALID_SCREENER_SECTORS.has(cleanSector as any)) {
      detail.sector = cleanSector;
    }
  }

  if (params.mode === "ta" || params.mode === "script") {
    detail.mode = params.mode;
  }

  return detail;
}

export function buildScreenerFilterUrl(detail: ScreenerFilterDetail): string {
  const sp = new URLSearchParams();
  if (detail.preset) sp.set("preset", detail.preset);
  if (detail.filter) sp.set("filter", detail.filter);
  if (detail.sort) sp.set("sort", detail.sort);
  if (detail.order) sp.set("order", detail.order);
  if (detail.minVol !== undefined) sp.set("minVol", detail.minVol);
  if (detail.sector) sp.set("sector", detail.sector);
  if (detail.mode) sp.set("mode", detail.mode);
  const qs = sp.toString();
  return qs ? `/screener?${qs}` : "/screener";
}

export function isOnScreenerRoute(route: string): boolean {
  return route === "/screener" || route.startsWith("/screener?");
}

export function executeApplyScreenerFilter(
  action: ChatAction,
  context: ActionExecutionContext
): ActionExecutorResult {
  const detail = sanitizeScreenerFilter(action.params ?? {});

  // Queue so /screener consumes the filter reliably even if mounting asynchronously
  useAIChatStore.getState().setPendingScreenerFilter(detail);

  if (isOnScreenerRoute(context.currentRoute) && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<ScreenerFilterDetail>(SCREENER_APPLY_FILTER_EVENT, {
        detail,
      })
    );
    return {
      ok: true,
      messageAr: "تم تحديث فلاتر الماسح الفني مباشرة.",
      messageEn: "Applied screener filters live.",
    };
  }

  const url = buildScreenerFilterUrl(detail);
  context.navigate(url);
  return {
    ok: true,
    messageAr: "تم فتح الماسح الفني مع الفلاتر المطلوبة.",
    messageEn: "Opened Screener with the requested filters.",
  };
}

export function registerScreenerBridge(): () => void {
  return registerActionExecutor(
    "apply_screener_filter",
    executeApplyScreenerFilter
  );
}
