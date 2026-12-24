"use client";

import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import { analyzeChartLocally, type SimpleBar } from "@/lib/ai/structural-engine";
import type { AIAnalysisPayload, AISchool } from "@/lib/ai/types";
import { useAIStore } from "@/lib/stores/ai-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { getAppStoreBridge, registerActionExecutor } from "@/lib/ai-chat/action-bus";
import type {
  ActionExecutorResult,
  ChatAction,
  CompactChartSnapshot,
} from "@/lib/ai-chat/types";

export const MAX_SNAPSHOT_TOKENS = 500;
const MAX_TOP_LEVELS = 6;
const MAX_LIQUIDITY = 4;
const MAX_INDICATORS = 6;

export interface RawChartBar {
  timestamp?: number;
  time?: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ActiveChartSnapshotInput {
  symbol: string;
  timeframe: string;
  bars: RawChartBar[];
  indicators?: Array<{ name?: string; id?: string }>;
}

function normalizeBars(bars: RawChartBar[]): SimpleBar[] {
  return bars
    .map((b) => ({
      timestamp: Number(b.timestamp ?? b.time ?? 0),
      open: Number(b.open),
      high: Number(b.high),
      low: Number(b.low),
      close: Number(b.close),
      volume: b.volume !== undefined ? Number(b.volume) : undefined,
    }))
    .filter(
      (b) =>
        Number.isFinite(b.timestamp) &&
        Number.isFinite(b.open) &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close)
    );
}

export type ChartSnapshotProviderFn = () => ActiveChartSnapshotInput | null;

let chartSnapshotProvider: ChartSnapshotProviderFn | null = null;

/**
 * Optional hook for wiring live KLineChartAdapter `getSnapshot()` into the F2
 * snapshot builder without modifying F1 shell components.
 */
export function registerChartSnapshotProvider(
  fn: ChartSnapshotProviderFn | null
): void {
  chartSnapshotProvider = fn;
}

export function getChartSnapshotFromActiveChart(): ActiveChartSnapshotInput | null {
  try {
    return chartSnapshotProvider ? chartSnapshotProvider() : null;
  } catch {
    return null;
  }
}

export function estimateSnapshotTokens(snapshot: CompactChartSnapshot): number {
  return Math.ceil(JSON.stringify(snapshot).length / 4);
}

function roundNum(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const abs = Math.abs(val);
  if (abs >= 1000) return Math.round(val * 100) / 100;
  if (abs >= 1) return Math.round(val * 1000) / 1000;
  return Number(val.toPrecision(5));
}

function extractScenario(
  sc: AIAnalysisPayload["bullScenario"],
  fallbackTrigger: number
): { trigger: number; target: number; invalidation: number } | null {
  if (
    !sc ||
    !Number.isFinite(sc.targetPrice) ||
    !Number.isFinite(sc.invalidationPrice)
  ) {
    return null;
  }
  return {
    trigger: roundNum(fallbackTrigger),
    target: roundNum(sc.targetPrice),
    invalidation: roundNum(sc.invalidationPrice),
  };
}

function deriveTrend(payload: AIAnalysisPayload): "bullish" | "bearish" {
  if (payload.bias === "bearish") return "bearish";
  if (payload.bias === "bullish") return "bullish";
  if (payload.consensus?.overallBias === "bearish") return "bearish";
  if (payload.primaryWave?.direction === "bearish") return "bearish";
  return "bullish";
}

function trimToTokenBudget(snap: CompactChartSnapshot): CompactChartSnapshot {
  const out: CompactChartSnapshot = {
    ...snap,
    topLevels: snap.topLevels.slice(0, MAX_TOP_LEVELS).map((lv) => ({
      ...lv,
      label: lv.label.slice(0, 24),
    })),
    liquidity: snap.liquidity.slice(0, MAX_LIQUIDITY),
    activeIndicators: snap.activeIndicators
      .slice(0, MAX_INDICATORS)
      .map((name) => name.slice(0, 18)),
  };

  while (estimateSnapshotTokens(out) > MAX_SNAPSHOT_TOKENS) {
    if (out.topLevels.length > 2) {
      out.topLevels = out.topLevels.slice(0, out.topLevels.length - 1);
    } else if (out.liquidity.length > 0) {
      out.liquidity = out.liquidity.slice(0, out.liquidity.length - 1);
    } else if (out.activeIndicators.length > 0) {
      out.activeIndicators = out.activeIndicators.slice(
        0,
        out.activeIndicators.length - 1
      );
    } else if (out.topLevels.some((l) => l.label.length > 8)) {
      out.topLevels = out.topLevels.map((l) => ({
        ...l,
        label: l.label.slice(0, 8),
      }));
    } else {
      break;
    }
  }
  return out;
}

/**
 * Compress an `AIAnalysisPayload` into a strict <= 500-token `CompactChartSnapshot`.
 * Never serializes raw OHLCV candle arrays.
 */
export function compressChartAnalysis(
  payload: AIAnalysisPayload,
  options?: {
    lastPrice?: number;
    changePct24h?: number;
    activeIndicators?: string[];
  }
): CompactChartSnapshot {
  const rawLastPrice =
    options?.lastPrice ??
    payload.tradeSetup?.entry ??
    payload.volumeProfile?.poc ??
    payload.keyLevels?.[0] ??
    payload.zones?.[0]?.price_low ??
    0;

  const topLevels: CompactChartSnapshot["topLevels"] = [];
  const seenLevelKeys = new Set<string>();
  const pushLevel = (item: CompactChartSnapshot["topLevels"][number]) => {
    if (topLevels.length >= MAX_TOP_LEVELS) return;
    if (!Number.isFinite(item.price) || item.price <= 0) return;
    const key = `${item.kind}:${roundNum(item.price)}`;
    if (seenLevelKeys.has(key)) return;
    seenLevelKeys.add(key);
    topLevels.push({
      kind: item.kind.slice(0, 12),
      price: roundNum(item.price),
      ...(item.high !== undefined && Number.isFinite(item.high)
        ? { high: roundNum(item.high) }
        : {}),
      ...(item.low !== undefined && Number.isFinite(item.low)
        ? { low: roundNum(item.low) }
        : {}),
      label: item.label.slice(0, 24),
    });
  };

  for (const z of payload.zones ?? []) {
    if (topLevels.length >= MAX_TOP_LEVELS) break;
    const mid = (z.price_high + z.price_low) / 2;
    pushLevel({
      kind: String(z.type || "ZONE"),
      price: mid,
      high: Math.max(z.price_high, z.price_low),
      low: Math.min(z.price_high, z.price_low),
      label: String(z.label || z.type || "Zone"),
    });
  }

  for (const lvl of payload.keyLevels ?? []) {
    if (topLevels.length >= MAX_TOP_LEVELS) break;
    pushLevel({
      kind: "SR",
      price: lvl,
      label: "Key Level",
    });
  }

  if (payload.volumeProfile?.poc && topLevels.length < MAX_TOP_LEVELS) {
    pushLevel({
      kind: "POC",
      price: payload.volumeProfile.poc,
      label: "VP POC",
    });
  }

  const liquidity: CompactChartSnapshot["liquidity"] = [];
  for (const eq of payload.liquidity?.equalLevels ?? []) {
    if (liquidity.length >= MAX_LIQUIDITY) break;
    if (Number.isFinite(eq.price) && eq.price > 0) {
      liquidity.push({ kind: eq.kind, price: roundNum(eq.price) });
    }
  }
  for (const sw of payload.liquidity?.sweeps ?? []) {
    if (liquidity.length >= MAX_LIQUIDITY) break;
    if (Number.isFinite(sw.levelPrice) && sw.levelPrice > 0) {
      liquidity.push({ kind: sw.kind, price: roundNum(sw.levelPrice) });
    }
  }

  const activeIndicators = (
    options?.activeIndicators ??
    useIndicatorStore
      .getState()
      .activeIndicators.filter((i) => i.visible)
      .map((i) => i.defId)
  )
    .filter((name) => Boolean(name && name.trim()))
    .slice(0, MAX_INDICATORS);

  const bullVotes = payload.consensus?.bullishCount ?? 0;
  const bearVotes = payload.consensus?.bearishCount ?? 0;
  const neutralVotes = payload.consensus?.neutralCount ?? 0;

  const bullTrigger =
    payload.tradeSetup?.direction === "long"
      ? payload.tradeSetup.entry
      : rawLastPrice;
  const bearTrigger =
    payload.tradeSetup?.direction === "short"
      ? payload.tradeSetup.entry
      : rawLastPrice;

  const bias: CompactChartSnapshot["bias"] =
    payload.verdictStatus ?? payload.consensus?.verdictStatus ?? payload.bias;

  const snapshot: CompactChartSnapshot = {
    symbol: payload.symbol,
    timeframe: payload.timeframe,
    lastPrice: roundNum(rawLastPrice),
    ...(options?.changePct24h !== undefined &&
    Number.isFinite(options.changePct24h)
      ? { changePct24h: roundNum(options.changePct24h) }
      : {}),
    bias,
    confidence: Math.round(
      Math.max(0, Math.min(100, Number(payload.confidence) || 0))
    ),
    trend: deriveTrend(payload),
    topLevels,
    liquidity,
    consensusSummary: { bullVotes, bearVotes, neutralVotes },
    bullCase: extractScenario(payload.bullScenario, bullTrigger),
    bearCase: extractScenario(payload.bearScenario, bearTrigger),
    activeIndicators,
  };

  return trimToTokenBudget(snapshot);
}

/**
 * Run the local 15-school structural engine on active chart bars and compress
 * the output into a <= 500-token `CompactChartSnapshot`.
 */
export function buildCompactChartSnapshot(
  bars: RawChartBar[],
  symbol: string,
  timeframe: string,
  options?: {
    selectedSchools?: readonly AISchool[];
    activeIndicators?: string[];
  }
): { snapshot: CompactChartSnapshot; payload: AIAnalysisPayload } {
  const normBars = normalizeBars(bars);
  const schools =
    options?.selectedSchools ?? useAIStore.getState().selectedSchools;
  const payload = analyzeChartLocally(normBars, schools, symbol, timeframe);
  const first = normBars[0]?.close;
  const last = normBars[normBars.length - 1]?.close;
  const changePct24h =
    first && last && Number.isFinite(first) && first > 0
      ? ((last - first) / first) * 100
      : undefined;

  const snapshot = compressChartAnalysis(payload, {
    lastPrice: last,
    changePct24h,
    activeIndicators: options?.activeIndicators,
  });

  return { snapshot, payload };
}

/**
 * Resolve the best available `CompactChartSnapshot` for Tier-2 chat requests
 * without sending raw OHLCV candle arrays.
 */
export function resolveCurrentChartSnapshot(): CompactChartSnapshot | null {
  const active = getChartSnapshotFromActiveChart();
  if (active && active.bars.length >= 10) {
    const names = (active.indicators ?? [])
      .map((i) => String(i.name || i.id || "").trim())
      .filter(Boolean);
    return buildCompactChartSnapshot(
      active.bars,
      active.symbol,
      active.timeframe,
      { activeIndicators: names.length > 0 ? names : undefined }
    ).snapshot;
  }

  const cachedAnalysis = useAIStore.getState().aiAnalysis;
  const activeSymbol = useMarketStore.getState().symbol;
  if (cachedAnalysis && cachedAnalysis.symbol === activeSymbol) {
    return compressChartAnalysis(cachedAnalysis);
  }
  return null;
}

function executeAutoDrawAnalysis(action: ChatAction): ActionExecutorResult {
  const market = useMarketStore.getState();
  const targetSymbol =
    typeof action.params.symbol === "string" && action.params.symbol.trim()
      ? action.params.symbol.trim().toUpperCase()
      : market.symbol;
  const targetTf =
    typeof action.params.timeframe === "string" && action.params.timeframe.trim()
      ? action.params.timeframe.trim()
      : market.timeframe;

  let payload: AIAnalysisPayload | null =
    (action.params.payload as AIAnalysisPayload | undefined) ?? null;

  if (!payload) {
    const active = getChartSnapshotFromActiveChart();
    if (active && active.bars.length >= 10) {
      payload = analyzeChartLocally(
        normalizeBars(active.bars),
        useAIStore.getState().selectedSchools,
        targetSymbol,
        active.timeframe || targetTf
      );
    } else {
      const existing = useAIStore.getState().aiAnalysis;
      if (existing) payload = existing;
    }
  }

  if (!payload) {
    return {
      ok: false,
      messageAr: "لا توجد بيانات شارت محمّلة حالياً للرسم التلقائي.",
      messageEn: "No loaded chart data is available yet for auto-drawing.",
    };
  }

  const drawingStore = useDrawingStore.getState();
  const candidates = buildAutoDrawingsFromAI(
    payload,
    payload.zones ?? [],
    drawingStore.drawings,
    targetSymbol
  );

  const bridge = getAppStoreBridge();
  const stamp = Date.now();
  let added = 0;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const nextDrawing = {
      ...candidate,
      id: `draw-auto-${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      source: "ai-promoted" as const,
    };
    if (bridge?.addDrawing) {
      bridge.addDrawing(nextDrawing);
    } else {
      drawingStore.addDrawing(nextDrawing);
    }
    added += 1;
  }

  return {
    ok: true,
    messageAr:
      added > 0
        ? `تمت إضافة ${added} رسم تحليلي قابل للتعديل على ${targetSymbol}.`
        : `جميع مستويات التحليل مرسومة مسبقاً على ${targetSymbol}.`,
    messageEn:
      added > 0
        ? `Added ${added} editable AI drawings on ${targetSymbol}.`
        : `All analysis levels are already drawn on ${targetSymbol}.`,
  };
}

export function registerChartExecutors(): () => void {
  return registerActionExecutor("auto_draw_analysis", executeAutoDrawAnalysis);
}
