import { computeScreenerTA, type ScreenerBar } from "@/lib/screener-ta";

export type RadarSignalKind = "rvol" | "squeeze" | "breakout" | "funding";
export type RadarSeverity = "high" | "medium";
export type RadarDirection = "bull" | "bear" | "neutral";
export type RadarTimeframe = "15m" | "1h" | "4h";

export interface RadarTickerSummary {
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
  quoteVolume: number;
}

export interface RadarSignal {
  id: string;
  symbol: string;
  kind: RadarSignalKind;
  direction: RadarDirection;
  severity: RadarSeverity;
  score: number;
  metricLabel: string;
  detailAr: string;
  detailEn: string;
  price: number;
  changePct: number;
  cryptoOnly: boolean;
  detectedAt: number;
}

export interface BinancePremiumIndexRow {
  symbol: string;
  markPrice?: string;
  lastFundingRate: string;
  nextFundingTime?: number;
}

export const BINANCE_PREMIUM_INDEX_URL = "https://fapi.binance.com/fapi/v1/premiumIndex";
export const FUNDING_EXTREME_THRESHOLD = 0.0005; // 0.05% per 8h
export const FUNDING_HIGH_THRESHOLD = 0.001; // 0.10% per 8h
export const RVOL_SPIKE_THRESHOLD = 1.8;
export const RVOL_HIGH_THRESHOLD = 2.5;

export function detectTechnicalRadarSignals(
  symbol: string,
  bars: ScreenerBar[],
  ticker?: Partial<RadarTickerSummary>,
  detectedAt = Date.now()
): RadarSignal[] {
  if (!Array.isArray(bars) || bars.length < 22) return [];

  const ta = computeScreenerTA(bars);
  const lastBar = bars[bars.length - 1];
  const price =
    typeof ticker?.lastPrice === "number" && Number.isFinite(ticker.lastPrice) && ticker.lastPrice > 0
      ? ticker.lastPrice
      : lastBar.close;
  const changePct =
    typeof ticker?.priceChangePercent === "number" && Number.isFinite(ticker.priceChangePercent)
      ? ticker.priceChangePercent
      : 0;

  const signals: RadarSignal[] = [];

  // 1. RVOL Spike
  if (ta.rvol !== null && Number.isFinite(ta.rvol) && ta.rvol >= RVOL_SPIKE_THRESHOLD) {
    const isHigh = ta.rvol >= RVOL_HIGH_THRESHOLD;
    const barOpen = typeof lastBar.open === "number" ? lastBar.open : bars[bars.length - 2].close;
    const dir: RadarDirection =
      lastBar.close > barOpen ? "bull" : lastBar.close < barOpen ? "bear" : ta.score >= 0 ? "bull" : "bear";
    const score = Math.min(100, Math.round(55 + (ta.rvol - RVOL_SPIKE_THRESHOLD) * 20));
    signals.push({
      id: `${symbol}:rvol`,
      symbol,
      kind: "rvol",
      direction: dir,
      severity: isHigh ? "high" : "medium",
      score,
      metricLabel: `${ta.rvol.toFixed(1)}x RVOL`,
      detailAr: `قفزة في الحجم النسبي ${ta.rvol.toFixed(1)}x مقارنة بالمتوسط`,
      detailEn: `Relative volume surge at ${ta.rvol.toFixed(1)}x average`,
      price,
      changePct,
      cryptoOnly: false,
      detectedAt,
    });
  }

  // 2. BB / Keltner Squeeze
  if (ta.bbSqueeze || ta.keltnerSqueeze) {
    const isHigh = ta.keltnerSqueeze;
    const dir: RadarDirection = ta.superTrendDir;
    signals.push({
      id: `${symbol}:squeeze`,
      symbol,
      kind: "squeeze",
      direction: dir,
      severity: isHigh ? "high" : "medium",
      score: isHigh ? 82 : 62,
      metricLabel: isHigh ? "BB+KC SQZ" : "BB SQZ",
      detailAr: isHigh
        ? "ضغط سعري حاد (بولينجر داخل كيلتنر) — ترقّب انفجار سعري"
        : "تقلص نطاق بولينجر — احتمال تسارع قريب",
      detailEn: isHigh
        ? "Tight BB inside Keltner squeeze — expansion imminent"
        : "Bollinger Band compression — volatility expansion watch",
      price,
      changePct,
      cryptoOnly: false,
      detectedAt,
    });
  }

  // 3. 20-Bar Range Breakout
  const prior20 = bars.slice(-21, -1);
  if (prior20.length === 20) {
    const maxHigh = Math.max(...prior20.map((b) => b.high));
    const minLow = Math.min(...prior20.map((b) => b.low));
    const adxConfirmed = ta.adx14 === null || ta.adx14 >= 18;
    if (adxConfirmed && (lastBar.close > maxHigh || lastBar.close < minLow)) {
      const bull = lastBar.close > maxHigh;
      const rvolBoost = ta.rvol !== null && ta.rvol >= 1.5;
      const refLevel = bull ? maxHigh : minLow;
      const breakPct = refLevel > 0 ? Math.abs(((lastBar.close - refLevel) / refLevel) * 100) : 0;
      const score = Math.min(100, Math.round((rvolBoost ? 78 : 64) + breakPct * 4));
      signals.push({
        id: `${symbol}:breakout`,
        symbol,
        kind: "breakout",
        direction: bull ? "bull" : "bear",
        severity: rvolBoost ? "high" : "medium",
        score,
        metricLabel: bull ? "20B HIGH" : "20B LOW",
        detailAr: bull
          ? "اختراق قمة آخر 20 شمعة"
          : "كسر قاع آخر 20 شمعة",
        detailEn: bull
          ? "Breakout above prior 20-bar high"
          : "Breakdown below prior 20-bar low",
        price,
        changePct,
        cryptoOnly: false,
        detectedAt,
      });
    }
  }

  return signals;
}

export function detectFundingRadarSignals(
  rows: readonly BinancePremiumIndexRow[],
  tickerMap: ReadonlyMap<string, RadarTickerSummary>,
  detectedAt = Date.now()
): RadarSignal[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const signals: RadarSignal[] = [];
  for (const row of rows) {
    if (!row || typeof row.symbol !== "string" || !row.symbol.endsWith("USDT")) continue;
    const rate = Number(row.lastFundingRate);
    if (!Number.isFinite(rate) || Math.abs(rate) < FUNDING_EXTREME_THRESHOLD) continue;

    const absRate = Math.abs(rate);
    const pct = rate * 100;
    const isHigh = absRate >= FUNDING_HIGH_THRESHOLD;
    const ticker = tickerMap.get(row.symbol);
    const markPrice = Number(row.markPrice);
    const price =
      ticker?.lastPrice && Number.isFinite(ticker.lastPrice)
        ? ticker.lastPrice
        : Number.isFinite(markPrice)
          ? markPrice
          : 0;
    const changePct = ticker?.priceChangePercent ?? 0;

    // Positive funding => crowded longs (bearish squeeze risk); negative => crowded shorts (bullish squeeze potential)
    const dir: RadarDirection = rate > 0 ? "bear" : "bull";
    const sign = pct > 0 ? "+" : "";
    const score = Math.min(100, Math.round(60 + (absRate / FUNDING_HIGH_THRESHOLD) * 28));

    signals.push({
      id: `${row.symbol}:funding`,
      symbol: row.symbol,
      kind: "funding",
      direction: dir,
      severity: isHigh ? "high" : "medium",
      score,
      metricLabel: `${sign}${pct.toFixed(3)}% / 8h`,
      detailAr:
        rate > 0
          ? "تمويل إيجابي متطرف (تكدّس عقود شراء)"
          : "تمويل سلبي متطرف (تكدّس عقود بيع)",
      detailEn:
        rate > 0
          ? "Extreme positive funding (crowded longs)"
          : "Extreme negative funding (crowded shorts)",
      price,
      changePct,
      cryptoOnly: true,
      detectedAt,
    });
  }

  return mergeAndSortRadarSignals(signals);
}

export async function fetchBinanceFundingRates(
  signal?: AbortSignal
): Promise<BinancePremiumIndexRow[]> {
  try {
    const res = await fetch(BINANCE_PREMIUM_INDEX_URL, {
      method: "GET",
      signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? (data as BinancePremiumIndexRow[]) : [];
  } catch {
    return [];
  }
}

export function mergeAndSortRadarSignals(signals: readonly RadarSignal[]): RadarSignal[] {
  return [...signals].sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === "high" ? -1 : 1;
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.symbol.localeCompare(b.symbol);
  });
}

export function selectTopLiquidUsdtSymbols(
  tickers: readonly RadarTickerSummary[],
  limit = 16
): RadarTickerSummary[] {
  return [...tickers]
    .filter((t) => t.symbol.endsWith("USDT") && Number.isFinite(t.quoteVolume) && t.quoteVolume > 0)
    .sort((a, b) => b.quoteVolume - a.quoteVolume)
    .slice(0, limit);
}
