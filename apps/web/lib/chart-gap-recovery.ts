import { formatAssetPrice, stripSymbolWorkspaceTag, type Kline } from "@mersadx/shared";

export const WAKE_GAP_THRESHOLD_MS = 15_000;
export const RECOVERY_COOLDOWN_MS = 3_000;
export const MIN_BACKFILL_LIMIT = 10;
export const MAX_BACKFILL_LIMIT = 500;

export type GapRecoveryReason = "visibility" | "online";

export function shouldTriggerGapRecovery(
  hiddenDurationMs: number,
  reason: GapRecoveryReason
): boolean {
  if (reason === "online") return true;
  if (reason === "visibility") {
    return Number.isFinite(hiddenDurationMs) && hiddenDurationMs >= WAKE_GAP_THRESHOLD_MS;
  }
  return false;
}

export function computeBackfillLimit(
  lastOpenTimeMs: number | undefined,
  nowMs: number,
  intervalMs: number
): number {
  if (
    typeof lastOpenTimeMs !== "number" ||
    !Number.isFinite(lastOpenTimeMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(intervalMs) ||
    intervalMs <= 0
  ) {
    return MIN_BACKFILL_LIMIT;
  }
  const elapsedMs = Math.max(0, nowMs - lastOpenTimeMs);
  const needed = Math.ceil(elapsedMs / intervalMs) + 4;
  return Math.min(MAX_BACKFILL_LIMIT, Math.max(MIN_BACKFILL_LIMIT, needed));
}

function klinesEqual(a: Kline, b: Kline): boolean {
  return (
    a.openTime === b.openTime &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume &&
    a.closeTime === b.closeTime &&
    a.quoteVolume === b.quoteVolume &&
    a.trades === b.trades &&
    a.takerBuyBaseVolume === b.takerBuyBaseVolume &&
    a.takerBuyQuoteVolume === b.takerBuyQuoteVolume
  );
}

export function mergeBackfilledKlines(
  existing: readonly Kline[],
  incoming: readonly Kline[]
): {
  merged: Kline[];
  appendedOrUpdated: Kline[];
} {
  const byOpenTime = new Map<number, Kline>();
  const existingByOpenTime = new Map<number, Kline>();

  for (const bar of existing) {
    if (!Number.isFinite(bar.openTime) || !Number.isFinite(bar.close)) continue;
    byOpenTime.set(bar.openTime, bar);
    existingByOpenTime.set(bar.openTime, bar);
  }

  const changedMap = new Map<number, Kline>();
  for (const bar of incoming) {
    if (!Number.isFinite(bar.openTime) || !Number.isFinite(bar.close)) continue;
    const prev = existingByOpenTime.get(bar.openTime);
    if (!prev || !klinesEqual(prev, bar)) {
      changedMap.set(bar.openTime, bar);
    }
    byOpenTime.set(bar.openTime, bar);
  }

  const merged = Array.from(byOpenTime.values()).sort((a, b) => a.openTime - b.openTime);
  const appendedOrUpdated = Array.from(changedMap.values()).sort(
    (a, b) => a.openTime - b.openTime
  );

  return { merged, appendedOrUpdated };
}

export function formatLiveTabTitle(params: {
  symbol: string;
  price: number | null;
  changePct: number | null;
  isBlindReplay: boolean;
}): string {
  if (params.isBlindReplay) {
    return "Blind Replay | MersadX";
  }
  if (params.price === null || !Number.isFinite(params.price)) {
    return "MersadX";
  }
  const cleanSymbol = stripSymbolWorkspaceTag(params.symbol).toUpperCase();
  const formattedPrice = formatAssetPrice(params.price, params.symbol);
  if (params.changePct !== null && Number.isFinite(params.changePct)) {
    const sign = params.changePct >= 0 ? "+" : "";
    return `${cleanSymbol} · ${formattedPrice} (${sign}${params.changePct.toFixed(2)}%) — MersadX`;
  }
  return `${cleanSymbol} · ${formattedPrice} — MersadX`;
}
