"use client";

import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import { analyzeChartLocally, type SimpleBar } from "@/lib/ai/structural-engine";
import type { AIAnalysisPayload, AISchool } from "@/lib/ai/types";
import { useAIStore } from "@/lib/stores/ai-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useMarketStore } from "@/lib/stores/market-store";
import {
  applySymbolToActiveStore,
  applyTimeframeToActiveStore,
  buildChartNavPath,
  extractSymbolParam,
  extractTimeframeParam,
  getAppStoreBridge,
  isChartPathname,
  registerActionExecutor,
  resolveCurrentRoute,
} from "@/lib/ai-chat/action-bus";
import { normalizeCryptoSymbolAlias } from "@/lib/ai-chat/tier1-parser";
import {
  useAIChatStore,
  type PendingChartAnalysis,
} from "@/lib/stores/ai-chat-store";
import type {
  ActionExecutionContext,
  ActionExecutorResult,
  AIChatRequest,
  AIChatResponse,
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

const DEFAULT_DISCLAIMER_AR = "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول.";
const DEFAULT_DISCLAIMER_EN = "Educational analysis only — not financial advice.";
export const MIN_LIVE_ANALYSIS_BARS = 20;
export const DEFAULT_BAR_WAIT_TIMEOUT_MS = 8000;
export const DEFAULT_BAR_WAIT_POLL_MS = 180;

export interface WaitForChartBarsOptions {
  symbol?: string;
  timeframe?: string;
  minBars?: number;
  timeoutMs?: number;
  pollMs?: number;
  signal?: AbortSignal;
}

function symbolsMatch(actual: string, expected: string): boolean {
  return (
    normalizeCryptoSymbolAlias(actual) === normalizeCryptoSymbolAlias(expected)
  );
}

function timeframesMatch(actual: string, expected: string): boolean {
  const a = actual.trim();
  const e = expected.trim();
  if (!a || !e) return true;
  if (a === "1M" || e === "1M") return a === e;
  return a.toLowerCase() === e.toLowerCase();
}

/**
 * Poll the registered live chart snapshot provider until at least `minBars`
 * candles matching target symbol/timeframe are available (with timeout & abort safety).
 */
export async function waitForChartBars(
  options: WaitForChartBarsOptions = {}
): Promise<ActiveChartSnapshotInput | null> {
  const minBars = options.minBars ?? MIN_LIVE_ANALYSIS_BARS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_BAR_WAIT_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_BAR_WAIT_POLL_MS;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() <= deadline) {
    if (options.signal?.aborted) return null;
    const snap = getChartSnapshotFromActiveChart();
    if (snap && Array.isArray(snap.bars) && snap.bars.length >= minBars) {
      const symOk = !options.symbol || symbolsMatch(snap.symbol, options.symbol);
      const tfOk = !options.timeframe || timeframesMatch(snap.timeframe, options.timeframe);
      if (symOk && tfOk) {
        return snap;
      }
    }
    if (Date.now() + pollMs > deadline) break;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, pollMs);
      if (options.signal) {
        options.signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      }
    });
  }
  return null;
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return "—";
  if (Math.abs(val) >= 1000) return val.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (Math.abs(val) >= 1) return val.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return val.toPrecision(5);
}

/**
 * Deterministic bilingual 2-scenario educational summary built strictly from
 * `CompactChartSnapshot` so users always receive real levels if the LLM fails.
 */
export function buildDeterministicSnapshotSummary(
  snapshot: CompactChartSnapshot,
  locale: "ar" | "en"
): { reply: string; disclaimer: string } {
  const levelsText = snapshot.topLevels
    .slice(0, 4)
    .map((l) => `${l.label} (${formatPrice(l.price)})`)
    .join(" · ");

  const bull = snapshot.bullCase;
  const bear = snapshot.bearCase;

  if (locale === "ar") {
    const biasAr =
      snapshot.bias === "bullish"
        ? "صاعد"
        : snapshot.bias === "bearish"
          ? "هابط"
          : snapshot.bias === "mixed"
            ? "مختلط"
            : "محايد";
    const lines = [
      `تحليل الشارت المباشر لـ ${snapshot.symbol} (${snapshot.timeframe}) — آخر سعر: ${formatPrice(snapshot.lastPrice)} · الاتجاه العام: ${biasAr} (الثقة ${snapshot.confidence}%).`,
    ];
    if (levelsText) lines.push(`أبرز المستويات: ${levelsText}`);
    if (bull) {
      lines.push(
        `1) السيناريو الصاعد: تفعيل فوق ${formatPrice(bull.trigger)} → هدف تعليمي ${formatPrice(bull.target)} · إبطال عند ${formatPrice(bull.invalidation)}.`
      );
    } else {
      lines.push(
        `1) السيناريو الصاعد: الحفاظ على الزخم فوق ${formatPrice(snapshot.lastPrice)} يستهدف أقرب مقاومة هيكلية.`
      );
    }
    if (bear) {
      lines.push(
        `2) السيناريو الهابط: تفعيل دون ${formatPrice(bear.trigger)} → هدف تعليمي ${formatPrice(bear.target)} · إبطال عند ${formatPrice(bear.invalidation)}.`
      );
    } else {
      lines.push(
        `2) السيناريو الهابط: كسر الزخم دون ${formatPrice(snapshot.lastPrice)} يختبر أقرب منطقة دعم هيكلية.`
      );
    }
    return { reply: lines.join("\n"), disclaimer: DEFAULT_DISCLAIMER_AR };
  }

  const lines = [
    `Live chart analysis for ${snapshot.symbol} (${snapshot.timeframe}) — Last price: ${formatPrice(snapshot.lastPrice)} · Bias: ${snapshot.bias} (${snapshot.confidence}% confidence).`,
  ];
  if (levelsText) lines.push(`Key levels: ${levelsText}`);
  if (bull) {
    lines.push(
      `1) Bullish scenario: trigger above ${formatPrice(bull.trigger)} -> target ${formatPrice(bull.target)} · invalidation ${formatPrice(bull.invalidation)}.`
    );
  } else {
    lines.push(
      `1) Bullish scenario: sustained momentum above ${formatPrice(snapshot.lastPrice)} targets the nearest structural resistance.`
    );
  }
  if (bear) {
    lines.push(
      `2) Bearish scenario: trigger below ${formatPrice(bear.trigger)} -> target ${formatPrice(bear.target)} · invalidation ${formatPrice(bear.invalidation)}.`
    );
  } else {
    lines.push(
      `2) Bearish scenario: breakdown below ${formatPrice(snapshot.lastPrice)} tests the nearest structural support.`
    );
  }
  return { reply: lines.join("\n"), disclaimer: DEFAULT_DISCLAIMER_EN };
}

function applyAutoDrawingsFromPayload(
  payload: AIAnalysisPayload,
  targetSymbol: string
): number {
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
  return added;
}

export type ChartFollowupFn = (
  req: AIChatRequest,
  locale: "ar" | "en"
) => Promise<AIChatResponse>;

export interface RunPendingChartAnalysisOptions {
  timeoutMs?: number;
  pollMs?: number;
  signal?: AbortSignal;
  followupFn?: ChartFollowupFn;
}

/**
 * Two-step live candle analysis runner executed after `/chart` mounts (or after switching symbol/TF):
 * 1. Waits for >= 20 live bars matching the target symbol/timeframe.
 * 2. Builds a real CompactChartSnapshot via `analyzeChartLocally`.
 * 3. Plots editable deduplicated levels via `AppStoreBridge.addDrawing` when `drawLevels` is true.
 * 4. Calls `POST /api/v1/ai/chat` with `mode: "chart_followup"` (zero double-charge on quota),
 *    falling back deterministically to a bilingual 2-scenario summary on LLM error/timeout.
 */
export async function runPendingChartAnalysis(
  pending: PendingChartAnalysis,
  options: RunPendingChartAnalysisOptions = {}
): Promise<{
  ok: boolean;
  snapshot: CompactChartSnapshot | null;
  drawingsAdded: number;
  usedFallback: boolean;
}> {
  const store = useAIChatStore.getState();
  store.setBusy(true);
  try {
    let active = await waitForChartBars({
      symbol: pending.symbol,
      timeframe: pending.timeframe,
      minBars: MIN_LIVE_ANALYSIS_BARS,
      timeoutMs: options.timeoutMs ?? DEFAULT_BAR_WAIT_TIMEOUT_MS,
      pollMs: options.pollMs ?? DEFAULT_BAR_WAIT_POLL_MS,
      signal: options.signal,
    });

    if (options.signal?.aborted) {
      return { ok: false, snapshot: null, drawingsAdded: 0, usedFallback: false };
    }

    let timedOutToLoadedBars = false;
    if (!active) {
      const current = getChartSnapshotFromActiveChart();
      if (current && Array.isArray(current.bars) && current.bars.length >= 10) {
        active = current;
        timedOutToLoadedBars = true;
      } else {
        const symLabel = pending.symbol ?? useMarketStore.getState().symbol;
        store.addMessage({
          role: "assistant",
          tier: "system",
          content:
            pending.locale === "ar"
              ? `لم تكتمل بيانات الشموع المباشرة لـ ${symLabel} خلال المهلة المتاحة. انتظر اكتمال التحميل ثم أعد طلب التحليل.`
              : `Live candles for ${symLabel} did not finish loading in time. Please wait for bars to load and retry.`,
        });
        return { ok: false, snapshot: null, drawingsAdded: 0, usedFallback: true };
      }
    }

    const normalizedSymbol = normalizeCryptoSymbolAlias(active.symbol);
    const names = (active.indicators ?? [])
      .map((i) => String(i.name || i.id || "").trim())
      .filter(Boolean);

    // Emit visible live progress update so the user knows bars loaded & analysis is running
    const statusMsg = store.addMessage({
      role: "assistant",
      tier: "system",
      content:
        pending.locale === "ar"
          ? timedOutToLoadedBars
            ? `تأخر تحميل شموع ${pending.timeframe ?? ""} — جاري الرسم والتحليل على الشموع المتاحة (${normalizedSymbol} · ${active.timeframe})...`
            : `تم تحميل شموع ${normalizedSymbol} (${active.timeframe}) — جاري الرسم والتحليل...`
          : timedOutToLoadedBars
            ? `Timed out waiting for ${pending.timeframe ?? ""} candles — drawing & analyzing loaded bars (${normalizedSymbol} · ${active.timeframe})...`
            : `Loaded ${normalizedSymbol} (${active.timeframe}) candles — drawing levels & analyzing...`,
    });

    const { snapshot, payload } = buildCompactChartSnapshot(
      active.bars,
      normalizedSymbol,
      active.timeframe,
      { activeIndicators: names.length > 0 ? names : undefined }
    );

    const drawingsAdded = pending.drawLevels
      ? applyAutoDrawingsFromPayload(payload, normalizedSymbol)
      : 0;

    const timeoutNoteAr = timedOutToLoadedBars && pending.timeframe
      ? `\n\nملاحظة: تأخر تحميل شموع ${pending.timeframe}، لذا تم التحليل على الشموع المتاحة حالياً (${active.timeframe}).`
      : "";
    const timeoutNoteEn = timedOutToLoadedBars && pending.timeframe
      ? `\n\nNote: Live ${pending.timeframe} candles timed out, so analysis used currently loaded bars (${active.timeframe}).`
      : "";
    const timeoutNote = pending.locale === "ar" ? timeoutNoteAr : timeoutNoteEn;

    const req: AIChatRequest = {
      message: pending.prompt.slice(0, 1200),
      locale: pending.locale,
      route: "/chart",
      symbol: normalizedSymbol,
      timeframe: active.timeframe,
      history: store.messages
        .filter((m) => m.id !== statusMsg.id)
        .slice(-6)
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, 400),
        })),
      chart_snapshot: snapshot,
      mode: "chart_followup",
      repair_attempt: 0,
    };

    try {
      const followup =
        options.followupFn ??
        (await import("@/lib/ai-chat/tier2-client")).callAIChatEndpoint;
      const res = await followup(req, pending.locale);
      if (typeof res.quota_remaining === "number") {
        store.setQuotaRemaining(res.quota_remaining);
      }
      store.updateMessage(statusMsg.id, {
        tier: "tier2",
        content: `${res.reply}${timeoutNote}`,
        disclaimer:
          res.disclaimer ??
          (pending.locale === "ar" ? DEFAULT_DISCLAIMER_AR : DEFAULT_DISCLAIMER_EN),
        actions: [],
        citations: res.citations,
        quotaRemaining: res.quota_remaining,
        provider: res.provider ?? null,
      });
      return { ok: true, snapshot, drawingsAdded, usedFallback: timedOutToLoadedBars };
    } catch {
      const fallback = buildDeterministicSnapshotSummary(snapshot, pending.locale);
      store.updateMessage(statusMsg.id, {
        tier: "system",
        content: `${fallback.reply}${timeoutNote}`,
        disclaimer: fallback.disclaimer,
        provider: "local-snapshot-fallback",
      });
      return { ok: true, snapshot, drawingsAdded, usedFallback: true };
    }
  } catch (err) {
    // Guaranteed fallback so pendingChartAnalysis NEVER swallows errors silently
    const detail = err instanceof Error ? err.message : "";
    store.addMessage({
      role: "assistant",
      tier: "system",
      isError: true,
      content:
        pending.locale === "ar"
          ? `تعذر إكمال التحليل التلقائي للشارت. ${detail ? `(${detail})` : "يرجى المحاولة مرة أخرى."}`
          : `Could not complete automatic chart analysis. ${detail ? `(${detail})` : "Please try again."}`,
    });
    return { ok: false, snapshot: null, drawingsAdded: 0, usedFallback: true };
  } finally {
    useAIChatStore.getState().setBusy(false);
  }
}

function executeAutoDrawAnalysis(
  action: ChatAction,
  context: ActionExecutionContext
): ActionExecutorResult {
  const market = useMarketStore.getState();
  const targetSymbol = extractSymbolParam(action.params) ?? normalizeCryptoSymbolAlias(market.symbol);
  const targetTf = extractTimeframeParam(action.params) ?? market.timeframe;

  const switchedInBatch = Boolean(action.params._switchedInBatch);
  const marketBeforeSym = market.symbol;
  const marketBeforeTf = market.timeframe;

  // Ensure store symbol & timeframe always reflect the target before polling live bars
  if (!symbolsMatch(marketBeforeSym, targetSymbol)) {
    applySymbolToActiveStore(targetSymbol);
  }
  if (!timeframesMatch(marketBeforeTf, targetTf)) {
    applyTimeframeToActiveStore(targetTf);
  }

  const onChart = isChartPathname(resolveCurrentRoute(context.currentRoute));
  let payload: AIAnalysisPayload | null =
    (action.params.payload as AIAnalysisPayload | undefined) ?? null;

  if (!payload) {
    const active = getChartSnapshotFromActiveChart();
    const barsReady =
      Boolean(active) &&
      active!.bars.length >= MIN_LIVE_ANALYSIS_BARS &&
      symbolsMatch(active!.symbol, targetSymbol) &&
      timeframesMatch(active!.timeframe, targetTf);

    // NEVER draw synchronously against pre-switch bars when the batch switched symbol/timeframe
    if (onChart && barsReady && active && !switchedInBatch) {
      payload = analyzeChartLocally(
        normalizeBars(active.bars),
        useAIStore.getState().selectedSchools,
        targetSymbol,
        active.timeframe || targetTf
      );
    } else {
      const existing = useAIStore.getState().aiAnalysis;
      if (
        onChart &&
        !active &&
        existing &&
        symbolsMatch(existing.symbol, targetSymbol)
      ) {
        payload = existing;
      } else {
        const promptText =
          typeof action.params.prompt === "string" && action.params.prompt.trim()
            ? action.params.prompt.trim()
            : context.locale === "ar"
              ? `حلل ${targetSymbol} على إطار ${targetTf} وارسم المستويات`
              : `Analyze ${targetSymbol} on ${targetTf} and draw levels`;
        useAIChatStore.getState().setPendingChartAnalysis({
          symbol: targetSymbol,
          timeframe: targetTf,
          prompt: promptText,
          drawLevels: true,
          locale: context.locale,
        });
        if (!onChart) {
          context.navigate(buildChartNavPath(targetSymbol, targetTf));
        }
        return {
          ok: true,
          messageAr: `جاري فتح ${targetSymbol} (${targetTf}) وانتظار الشموع المباشرة للتحليل ورسم المستويات.`,
          messageEn: `Opening ${targetSymbol} (${targetTf}) and waiting for live candles to analyze and draw levels.`,
        };
      }
    }
  }

  if (!payload) {
    return {
      ok: false,
      messageAr: "لا توجد بيانات شارت محمّلة حالياً للرسم التلقائي.",
      messageEn: "No loaded chart data is available yet for auto-drawing.",
    };
  }

  const added = applyAutoDrawingsFromPayload(payload, targetSymbol);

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
