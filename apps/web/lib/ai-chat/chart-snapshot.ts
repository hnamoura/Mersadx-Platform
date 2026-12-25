"use client";

import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import { analyzeChartLocally, type SimpleBar } from "@/lib/ai/structural-engine";
import {
  normalizeSelectedSchools,
  SELECTABLE_SCHOOLS,
  type AIAnalysisPayload,
  type AISchool,
} from "@/lib/ai/types";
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
import {
  normalizeLookbackWindow,
  normalizeSchoolIds,
  resolveSchoolRequest,
  type AILookbackWindow,
} from "@/lib/ai-chat/school-resolver";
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
  QuantContextPayload,
  SchoolFinding,
  SchoolFindingStructure,
} from "@/lib/ai-chat/types";

export const MAX_SNAPSHOT_TOKENS = 550;
const MAX_TOP_LEVELS = 6;
const MAX_LIQUIDITY = 4;
const MAX_INDICATORS = 6;
const MIN_TRIGGER_SEPARATION = 0.0015; // 0.15%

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

/**
 * Collect distinct structural candidate prices from an analysis payload.
 */
function collectCandidatePrices(payload: AIAnalysisPayload): number[] {
  const pool: number[] = [];
  for (const z of payload.zones ?? []) {
    if (Number.isFinite(z.price_high) && z.price_high > 0) pool.push(z.price_high);
    if (Number.isFinite(z.price_low) && z.price_low > 0) pool.push(z.price_low);
  }
  for (const lvl of payload.keyLevels ?? []) {
    if (Number.isFinite(lvl) && lvl > 0) pool.push(lvl);
  }
  for (const brk of payload.structureBreaks ?? []) {
    if (Number.isFinite(brk.price) && brk.price > 0) pool.push(brk.price);
  }
  for (const eq of payload.liquidity?.equalLevels ?? []) {
    if (Number.isFinite(eq.price) && eq.price > 0) pool.push(eq.price);
  }
  if (payload.volumeProfile) {
    if (payload.volumeProfile.vah > 0) pool.push(payload.volumeProfile.vah);
    if (payload.volumeProfile.val > 0) pool.push(payload.volumeProfile.val);
    if (payload.volumeProfile.poc > 0) pool.push(payload.volumeProfile.poc);
  }
  for (const f of payload.fibLevels ?? []) {
    if (f.price > 0) pool.push(f.price);
  }
  if (payload.wyckoff) {
    if (payload.wyckoff.rangeHigh > 0) pool.push(payload.wyckoff.rangeHigh);
    if (payload.wyckoff.rangeLow > 0) pool.push(payload.wyckoff.rangeLow);
  }
  if (payload.primaryHarmonic?.prz) {
    pool.push(payload.primaryHarmonic.prz.high, payload.primaryHarmonic.prz.low);
  }
  if (payload.invalidationPrice && payload.invalidationPrice > 0) {
    pool.push(payload.invalidationPrice);
  }
  return Array.from(new Set(pool.filter((p) => Number.isFinite(p) && p > 0)));
}

/**
 * Guarantee distinct structural breakout/breakdown triggers:
 * - bullCase: trigger > lastPrice (>= 0.15%), target > trigger, invalidation < lastPrice
 * - bearCase: trigger < lastPrice (>= 0.15%), target < trigger, invalidation > lastPrice
 */
function buildStructuralScenarios(
  payload: AIAnalysisPayload,
  lastPrice: number
): {
  bullCase: CompactChartSnapshot["bullCase"];
  bearCase: CompactChartSnapshot["bearCase"];
} {
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) {
    return { bullCase: null, bearCase: null };
  }

  const minBullTrigger = lastPrice * (1 + MIN_TRIGGER_SEPARATION);
  const maxBearTrigger = lastPrice * (1 - MIN_TRIGGER_SEPARATION);
  const candidates = collectCandidatePrices(payload);

  const above = candidates.filter((p) => p >= minBullTrigger).sort((a, b) => a - b);
  const below = candidates.filter((p) => p <= maxBearTrigger).sort((a, b) => b - a);

  const bullRaw = payload.bullScenario;
  const bearRaw = payload.bearScenario;

  const bullTrigger = above[0] ?? lastPrice * 1.003;
  const bullTargetCand =
    bullRaw && Number.isFinite(bullRaw.targetPrice) && bullRaw.targetPrice > bullTrigger
      ? bullRaw.targetPrice
      : above[1] ?? bullTrigger * 1.012;
  const bullInvCand =
    bullRaw && Number.isFinite(bullRaw.invalidationPrice) && bullRaw.invalidationPrice < lastPrice
      ? bullRaw.invalidationPrice
      : below[0] ?? lastPrice * 0.988;

  const bearTrigger = below[0] ?? lastPrice * 0.997;
  const bearTargetCand =
    bearRaw && Number.isFinite(bearRaw.targetPrice) && bearRaw.targetPrice < bearTrigger && bearRaw.targetPrice > 0
      ? bearRaw.targetPrice
      : below[1] ?? Math.max(lastPrice * 0.5, bearTrigger * 0.988);
  const bearInvCand =
    bearRaw && Number.isFinite(bearRaw.invalidationPrice) && bearRaw.invalidationPrice > lastPrice
      ? bearRaw.invalidationPrice
      : above[0] ?? lastPrice * 1.012;

  return {
    bullCase: {
      trigger: roundNum(bullTrigger),
      target: roundNum(Math.max(bullTargetCand, bullTrigger * 1.002)),
      invalidation: roundNum(Math.min(bullInvCand, lastPrice * 0.998)),
    },
    bearCase: {
      trigger: roundNum(bearTrigger),
      target: roundNum(Math.max(0.00001, Math.min(bearTargetCand, bearTrigger * 0.998))),
      invalidation: roundNum(Math.max(bearInvCand, lastPrice * 1.002)),
    },
  };
}

/**
 * Extract compact honest per-school findings across the requested schools.
 * If a school has zero detected structures, emits `status: "no_pattern"` so the LLM
 * never bluffs or invents patterns!
 */
export function extractSchoolFindings(
  payload: AIAnalysisPayload,
  requestedSchools: readonly AISchool[]
): SchoolFinding[] {
  const voteBySchool = new Map(
    (payload.consensus?.votes ?? []).map((v) => [v.school, v])
  );
  const out: SchoolFinding[] = [];

  for (const school of requestedSchools) {
    const vote = voteBySchool.get(school);
    const structures: SchoolFindingStructure[] = [];
    let bias = vote?.bias ?? payload.bias ?? "neutral";
    let confidence = vote?.confidence ?? payload.confidence ?? 0;

    switch (school) {
      case "harmonic":
        if (payload.primaryHarmonic) {
          const ph = payload.primaryHarmonic;
          bias = ph.direction;
          confidence = ph.accuracyScore;
          structures.push({
            name: `${ph.pattern} (${ph.status})`,
            direction: ph.direction,
            prices: [roundNum(ph.prz.low), roundNum(ph.prz.high), roundNum(ph.tp1)],
          });
        }
        break;
      case "elliott":
        if (payload.primaryWave) {
          const pw = payload.primaryWave;
          bias = pw.actionableBias ?? pw.direction;
          confidence = pw.confidence;
          structures.push({
            name: `${pw.pattern} ${pw.activeWave}`,
            direction: pw.direction,
            prices: [roundNum(pw.invalidationPrice), roundNum(pw.targetZone.low), roundNum(pw.targetZone.high)],
          });
        }
        break;
      case "wyckoff":
        if (payload.wyckoff) {
          const wy = payload.wyckoff;
          bias = wy.direction;
          confidence = wy.confidence;
          structures.push({
            name: `${wy.schematic} Ph ${wy.phase}`,
            direction: wy.direction,
            prices: [roundNum(wy.rangeLow), roundNum(wy.rangeHigh), roundNum(wy.creekOrIce)],
          });
        }
        break;
      case "patterns":
        for (const p of (payload.chartPatterns ?? []).slice(0, 2)) {
          structures.push({
            name: p.name,
            direction: p.bias,
            prices: [p.necklinePrice, p.targetPrice]
              .filter((x): x is number => typeof x === "number" && x > 0)
              .map(roundNum),
          });
        }
        break;
      case "price_action":
        if (payload.priceAction) {
          const pa = payload.priceAction;
          bias = pa.direction;
          confidence = pa.confidence;
          if (pa.quasimodo) {
            structures.push({
              name: "Quasimodo QML",
              direction: pa.quasimodo.direction,
              prices: [roundNum(pa.quasimodo.qmlPrice)],
            });
          }
          for (const z of pa.zones.slice(0, 2)) {
            structures.push({
              name: z.type,
              prices: [roundNum(z.price_low), roundNum(z.price_high)],
            });
          }
        }
        break;
      case "liquidity":
        if (payload.liquidity) {
          const liq = payload.liquidity;
          bias = liq.direction;
          confidence = liq.confidence;
          for (const eq of liq.equalLevels.slice(0, 2)) {
            structures.push({ name: eq.kind, prices: [roundNum(eq.price)] });
          }
          for (const sw of liq.sweeps.slice(0, 2)) {
            structures.push({ name: sw.kind, direction: sw.direction, prices: [roundNum(sw.levelPrice)] });
          }
        }
        break;
      case "divergence":
        for (const d of (payload.divergences ?? []).slice(0, 2)) {
          structures.push({
            name: `${d.kind} ${d.indicator}`,
            direction: d.direction,
            prices: [roundNum(d.p2.price)],
          });
        }
        break;
      case "volume_profile":
        if (payload.volumeProfile) {
          const vp = payload.volumeProfile;
          bias = vp.direction;
          confidence = vp.confidence;
          structures.push({
            name: `POC/VA (${vp.pricePosition})`,
            prices: [roundNum(vp.val), roundNum(vp.poc), roundNum(vp.vah)],
          });
        }
        break;
      case "mtf":
        if (payload.mtfSignals?.length) {
          structures.push({
            name: "MTF",
            note: payload.mtfSignals.map((m) => `${m.timeframe}:${m.bias[0]}`).join(","),
          });
        }
        break;
      case "regime":
        if (payload.regime) {
          confidence = payload.regime.confidence;
          structures.push({
            name: payload.regime.regime,
            note: `ADX ${payload.regime.adx14}`,
          });
        }
        break;
      case "gann_cycles":
        if (payload.gannCycles) {
          const gc = payload.gannCycles;
          bias = gc.direction;
          confidence = gc.confidence;
          structures.push({
            name: `Cycle ${gc.dominantCycleBars}b`,
            prices: gc.squareOf9Levels.slice(0, 2).map((s) => roundNum(s.price)),
          });
        }
        break;
      case "smc": {
        const obs = (payload.zones ?? []).filter(
          (z) => z.type === "OB" || z.type === "FVG" || z.type === "SUPPLY" || z.type === "DEMAND"
        );
        for (const z of obs.slice(0, 3)) {
          structures.push({ name: z.type, prices: [roundNum(z.price_low), roundNum(z.price_high)] });
        }
        for (const b of (payload.structureBreaks ?? []).slice(-2)) {
          structures.push({ name: b.kind, direction: b.direction, prices: [roundNum(b.price)] });
        }
        break;
      }
      case "ict": {
        const fvgs = (payload.zones ?? []).filter((z) => z.type === "FVG" || z.type === "IFVG" || z.type === "OTE" || z.type === "LIQ");
        for (const z of fvgs.slice(0, 2)) {
          structures.push({ name: z.type, prices: [roundNum(z.price_low), roundNum(z.price_high)] });
        }
        break;
      }
      case "fibonacci": {
        const golden = (payload.fibLevels ?? []).filter((f) => f.isGolden);
        if (golden.length > 0) {
          structures.push({
            name: "Golden Pocket",
            prices: golden.map((f) => roundNum(f.price)),
          });
        }
        break;
      }
      case "sr": {
        const srs = (payload.zones ?? []).filter((z) => z.type === "SR" || z.type === "SR_FLIP");
        for (const z of srs.slice(0, 3)) {
          structures.push({
            name: z.label || "SR",
            prices: [roundNum((z.price_low + z.price_high) / 2)],
          });
        }
        break;
      }
      default:
        break;
    }

    out.push({
      school,
      status: structures.length > 0 ? "detected" : "no_pattern",
      bias,
      confidence: Math.round(Math.max(0, Math.min(100, confidence))),
      structures,
    });
  }

  return out;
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
    schoolFindings: snap.schoolFindings.slice(0, 15).map((f) => ({
      ...f,
      structures: f.structures.slice(0, snap.requestedSchools.length <= 3 ? 3 : 1),
    })),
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
    } else if (out.schoolFindings.some((f) => f.structures.length > 1)) {
      out.schoolFindings = out.schoolFindings.map((f) => ({
        ...f,
        structures: f.structures.slice(0, 1),
      }));
    } else if (out.schoolFindings.length > 4) {
      out.schoolFindings = out.schoolFindings.slice(0, 4);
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
 * Compress an `AIAnalysisPayload` into a strict <= 550-token `CompactChartSnapshot`.
 * Includes `requestedSchools`, honest `schoolFindings`, and distinct structural triggers.
 */
export function compressChartAnalysis(
  payload: AIAnalysisPayload,
  options?: {
    lastPrice?: number;
    changePct24h?: number;
    activeIndicators?: string[];
    requestedSchools?: readonly AISchool[];
  }
): CompactChartSnapshot {
  const rawLastPrice =
    options?.lastPrice ??
    payload.tradeSetup?.entry ??
    payload.volumeProfile?.poc ??
    payload.keyLevels?.[0] ??
    payload.zones?.[0]?.price_low ??
    0;

  const requestedSchools = normalizeSelectedSchools(
    options?.requestedSchools ?? payload.selectedSchools ?? payload.school
  );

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

  const { bullCase, bearCase } = buildStructuralScenarios(payload, rawLastPrice);
  const bias: CompactChartSnapshot["bias"] =
    payload.verdictStatus ?? payload.consensus?.verdictStatus ?? payload.bias;

  const schoolFindings = extractSchoolFindings(payload, requestedSchools);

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
    requestedSchools: [...requestedSchools],
    schoolFindings,
    topLevels,
    liquidity,
    consensusSummary: { bullVotes, bearVotes, neutralVotes },
    bullCase,
    bearCase,
    activeIndicators,
  };

  return trimToTokenBudget(snapshot);
}

/**
 * Run the local 15-school structural engine on active chart bars (optionally sliced by `lookback`)
 * and compress the output into a <= 550-token `CompactChartSnapshot`.
 */
export function buildCompactChartSnapshot(
  bars: RawChartBar[],
  symbol: string,
  timeframe: string,
  options?: {
    selectedSchools?: readonly AISchool[];
    lookback?: AILookbackWindow | null;
    activeIndicators?: string[];
  }
): { snapshot: CompactChartSnapshot; payload: AIAnalysisPayload } {
  const allNorm = normalizeBars(bars);
  const normBars =
    options?.lookback && allNorm.length > options.lookback
      ? allNorm.slice(-options.lookback)
      : allNorm;
  const schools = normalizeSelectedSchools(
    options?.selectedSchools ?? useAIStore.getState().selectedSchools
  );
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
    requestedSchools: schools,
  });

  return { snapshot, payload };
}

/**
 * Apply school selection + analysis payload through AppStoreBridge (same setters TopBar uses),
 * falling back directly to `useAIStore` in headless/unit environments.
 */
export function commitAISchoolsAndAnalysis(
  schools: readonly AISchool[] | "all",
  payload?: AIAnalysisPayload | null,
  opts?: { enableOverlay?: boolean }
): AISchool[] {
  const normalized =
    schools === "all"
      ? [...SELECTABLE_SCHOOLS]
      : normalizeSelectedSchools(schools);
  const bridge = getAppStoreBridge();
  if (bridge?.setAISchools) {
    bridge.setAISchools(normalized, opts);
  } else {
    const aiStore = useAIStore.getState();
    if (normalized.length >= SELECTABLE_SCHOOLS.length) {
      aiStore.selectAllSchools();
    } else {
      aiStore.setSelectedSchools(normalized);
    }
    if (opts?.enableOverlay !== undefined) {
      aiStore.setAIBannerVisible(opts.enableOverlay);
    }
  }
  if (payload !== undefined) {
    if (bridge?.setAIAnalysis) {
      bridge.setAIAnalysis(payload);
    } else {
      useAIStore.getState().applyAIAnalysisPayload(payload);
    }
  }
  return normalized;
}

/**
 * Pre-flight school scoping before Tier-2 chat requests:
 * If the user asks for specific school(s) and we're on `/chart` with >= 20 live bars,
 * IMMEDIATELY switch TopBar/useAIStore to those schools, recompute locally, commit the
 * scoped payload, and return a fresh scoped `CompactChartSnapshot`.
 */
export function resolveCurrentChartSnapshot(promptHint?: string): CompactChartSnapshot | null {
  const schoolReq = promptHint ? resolveSchoolRequest(promptHint) : null;
  const requestedSchools =
    schoolReq?.schools === "all"
      ? [...SELECTABLE_SCHOOLS]
      : schoolReq?.schools ?? null;
  const lookback = schoolReq?.lookback ?? null;

  const active = getChartSnapshotFromActiveChart();
  if (active && active.bars.length >= 10) {
    const names = (active.indicators ?? [])
      .map((i) => String(i.name || i.id || "").trim())
      .filter(Boolean);
    const schoolsToUse = requestedSchools ?? useAIStore.getState().selectedSchools;
    const { snapshot, payload } = buildCompactChartSnapshot(
      active.bars,
      active.symbol,
      active.timeframe,
      {
        selectedSchools: schoolsToUse,
        lookback,
        activeIndicators: names.length > 0 ? names : undefined,
      }
    );

    if (requestedSchools) {
      commitAISchoolsAndAnalysis(requestedSchools, payload, {
        enableOverlay: schoolReq?.enableOverlay ?? true,
      });
    }
    return snapshot;
  }

  const cachedAnalysis = useAIStore.getState().aiAnalysis;
  const activeSymbol = useMarketStore.getState().symbol;
  if (cachedAnalysis && cachedAnalysis.symbol === activeSymbol) {
    // If prompt asks for a different school than cached, don't return stale snapshot
    if (requestedSchools) {
      const cachedSchools = normalizeSelectedSchools(
        cachedAnalysis.selectedSchools ?? cachedAnalysis.school
      );
      const same =
        cachedSchools.length === requestedSchools.length &&
        cachedSchools.every((s) => requestedSchools.includes(s as typeof requestedSchools[number]));
      if (!same) return null;
    }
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

function formatQuantSummaryLines(
  qc: QuantContextPayload | null | undefined,
  locale: "ar" | "en"
): string[] {
  if (!qc) return [];
  const lines: string[] = [];
  const metaParts: string[] = [];
  if (typeof qc.expected_value_atr === "number" && Number.isFinite(qc.expected_value_atr)) {
    metaParts.push(`EV ${qc.expected_value_atr >= 0 ? "+" : ""}${qc.expected_value_atr.toFixed(2)} ATR`);
  }
  if (typeof qc.ev_lcb === "number" && Number.isFinite(qc.ev_lcb)) {
    metaParts.push(`LCB ${qc.ev_lcb >= 0 ? "+" : ""}${qc.ev_lcb.toFixed(2)} ATR`);
  }
  if (qc.dominant_regime) {
    const prob = qc.regime_probs?.[qc.dominant_regime];
    const pctStr = typeof prob === "number" && Number.isFinite(prob) ? ` (${Math.round(prob * 100)}%)` : "";
    metaParts.push(`${locale === "ar" ? "النظام" : "Regime"}: ${qc.dominant_regime}${pctStr}`);
  }
  if (metaParts.length > 0) {
    lines.push(
      locale === "ar"
        ? `التقييم الكمي: ${metaParts.join(" · ")}`
        : `Quant Context: ${metaParts.join(" · ")}`
    );
  }
  const d = qc.derivatives;
  if (d) {
    const dParts: string[] = [];
    if (typeof d.open_interest_usd === "number" && Number.isFinite(d.open_interest_usd)) {
      dParts.push(`OI $${Math.round(d.open_interest_usd).toLocaleString("en-US")}`);
    }
    if (typeof d.oi_change_4h_pct === "number" && Number.isFinite(d.oi_change_4h_pct)) {
      dParts.push(`OIΔ4h ${d.oi_change_4h_pct >= 0 ? "+" : ""}${d.oi_change_4h_pct.toFixed(2)}%`);
    }
    if (typeof d.funding_rate === "number" && Number.isFinite(d.funding_rate)) {
      dParts.push(`Funding ${(d.funding_rate * 100).toFixed(4)}%`);
    }
    if (typeof d.basis_pct === "number" && Number.isFinite(d.basis_pct)) {
      dParts.push(`Basis ${d.basis_pct >= 0 ? "+" : ""}${d.basis_pct.toFixed(3)}%`);
    }
    if (typeof d.global_ls_ratio === "number" && Number.isFinite(d.global_ls_ratio)) {
      dParts.push(`Global L/S ${d.global_ls_ratio.toFixed(2)}`);
    }
    if (typeof d.top_positions_ls_ratio === "number" && Number.isFinite(d.top_positions_ls_ratio)) {
      dParts.push(`TopPos L/S ${d.top_positions_ls_ratio.toFixed(2)}`);
    }
    if (typeof d.whale_retail_divergence === "number" && Number.isFinite(d.whale_retail_divergence)) {
      dParts.push(`Whale-Retail ${d.whale_retail_divergence >= 0 ? "+" : ""}${d.whale_retail_divergence.toFixed(3)}`);
    }
    if (typeof d.spot_perp_vol_ratio === "number" && Number.isFinite(d.spot_perp_vol_ratio)) {
      dParts.push(`Spot/Perp ${d.spot_perp_vol_ratio.toFixed(2)}`);
    }
    if (dParts.length > 0) {
      lines.push(
        locale === "ar"
          ? `المشتقات والتمركز: ${dParts.join(" · ")}`
          : `Derivatives & Positioning: ${dParts.join(" · ")}`
      );
    }
  }
  return lines;
}

/**
 * Deterministic bilingual 2-scenario educational summary built strictly from
 * `CompactChartSnapshot` (and optional `QuantContextPayload`) with distinct breakout/breakdown triggers.
 */
export function buildDeterministicSnapshotSummary(
  snapshot: CompactChartSnapshot,
  locale: "ar" | "en",
  quantContext?: QuantContextPayload | null
): { reply: string; disclaimer: string } {
  const levelsText = snapshot.topLevels
    .slice(0, 4)
    .map((l) => `${l.label} (${formatPrice(l.price)})`)
    .join(" · ");

  const bull = snapshot.bullCase;
  const bear = snapshot.bearCase;
  const quantLines = formatQuantSummaryLines(quantContext, locale);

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
    if (quantLines.length > 0) lines.push(...quantLines);
    if (levelsText) lines.push(`أبرز المستويات: ${levelsText}`);
    if (bull) {
      lines.push(
        `1) السيناريو الصاعد: **اختراق أعلى** ${formatPrice(bull.trigger)} → هدف تعليمي ${formatPrice(bull.target)} · إبطال عند ${formatPrice(bull.invalidation)}.`
      );
    }
    if (bear) {
      lines.push(
        `2) السيناريو الهابط: **كسر أسفل** ${formatPrice(bear.trigger)} → هدف تعليمي ${formatPrice(bear.target)} · إبطال عند ${formatPrice(bear.invalidation)}.`
      );
    }
    return { reply: lines.join("\n"), disclaimer: DEFAULT_DISCLAIMER_AR };
  }

  const lines = [
    `Live chart analysis for ${snapshot.symbol} (${snapshot.timeframe}) — Last price: ${formatPrice(snapshot.lastPrice)} · Bias: ${snapshot.bias} (${snapshot.confidence}% confidence).`,
  ];
  if (quantLines.length > 0) lines.push(...quantLines);
  if (levelsText) lines.push(`Key levels: ${levelsText}`);
  if (bull) {
    lines.push(
      `1) Bullish scenario: **breakout above** ${formatPrice(bull.trigger)} -> target ${formatPrice(bull.target)} · invalidation ${formatPrice(bull.invalidation)}.`
    );
  }
  if (bear) {
    lines.push(
      `2) Bearish scenario: **breakdown below** ${formatPrice(bear.trigger)} -> target ${formatPrice(bear.target)} · invalidation ${formatPrice(bear.invalidation)}.`
    );
  }
  return { reply: lines.join("\n"), disclaimer: DEFAULT_DISCLAIMER_EN };
}

/**
 * Remove prior `source === "ai-promoted"` drawings on `targetSymbol` (preserving manual user drawings),
 * then plot editable drawings scoped strictly to `allowedSchools`.
 */
export function applyAutoDrawingsFromPayload(
  payload: AIAnalysisPayload,
  targetSymbol: string,
  allowedSchools?: readonly AISchool[]
): number {
  const bridge = getAppStoreBridge();
  const drawingStore = useDrawingStore.getState();

  // Clear previous AI-promoted drawings on this symbol so unrelated schools never linger
  const hasPriorAI = drawingStore.drawings.some(
    (d) => d.source === "ai-promoted" && (!d.symbol || d.symbol === targetSymbol)
  );
  if (hasPriorAI) {
    if (bridge?.deleteAiPromotedDrawings) {
      bridge.deleteAiPromotedDrawings(targetSymbol);
    } else {
      drawingStore.deleteDrawingsByFilter((d) => d.source === "ai-promoted", {
        activeSymbol: targetSymbol,
      });
    }
  }

  const remainingDrawings = useDrawingStore.getState().drawings;
  const candidates = buildAutoDrawingsFromAI(
    payload,
    payload.zones ?? [],
    remainingDrawings,
    targetSymbol,
    allowedSchools
  );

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
      useDrawingStore.getState().addDrawing(nextDrawing);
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
    // Apply requested school scoping immediately on entry so TopBar matches
    const requestedSchools = pending.schools
      ? pending.schools === "all"
        ? [...SELECTABLE_SCHOOLS]
        : normalizeSelectedSchools(pending.schools)
      : null;
    if (requestedSchools) {
      commitAISchoolsAndAnalysis(requestedSchools, undefined, { enableOverlay: true });
    }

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

    const schoolsToUse = requestedSchools ?? useAIStore.getState().selectedSchools;
    const { snapshot, payload } = buildCompactChartSnapshot(
      active.bars,
      normalizedSymbol,
      active.timeframe,
      {
        selectedSchools: schoolsToUse,
        lookback: pending.lookback ?? null,
        activeIndicators: names.length > 0 ? names : undefined,
      }
    );

    // Commit scoped payload so TopBar & KLineChartAdapter overlay update cleanly
    commitAISchoolsAndAnalysis(schoolsToUse, payload, { enableOverlay: true });

    const drawingsAdded = pending.drawLevels
      ? applyAutoDrawingsFromPayload(payload, normalizedSymbol, schoolsToUse)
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
      ...(pending.quantContext ? { quant_context: pending.quantContext } : {}),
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
      const fallback = buildDeterministicSnapshotSummary(
        snapshot,
        pending.locale,
        pending.quantContext
      );
      store.updateMessage(statusMsg.id, {
        tier: "system",
        content: `${fallback.reply}${timeoutNote}`,
        disclaimer: fallback.disclaimer,
        provider: "local-snapshot-fallback",
      });
      return { ok: true, snapshot, drawingsAdded, usedFallback: true };
    }
  } catch (err) {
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

  const requestedSchools = normalizeSchoolIds(action.params.schools);
  const lookback = normalizeLookbackWindow(action.params.lookback);
  const schoolsToUse = requestedSchools ?? useAIStore.getState().selectedSchools;

  const switchedInBatch = Boolean(action.params._switchedInBatch);
  const marketBeforeSym = market.symbol;
  const marketBeforeTf = market.timeframe;

  if (!symbolsMatch(marketBeforeSym, targetSymbol)) {
    applySymbolToActiveStore(targetSymbol);
  }
  if (!timeframesMatch(marketBeforeTf, targetTf)) {
    applyTimeframeToActiveStore(targetTf);
  }
  if (requestedSchools) {
    commitAISchoolsAndAnalysis(requestedSchools, undefined, { enableOverlay: true });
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

    if (onChart && barsReady && active && !switchedInBatch) {
      const sliced =
        lookback && active.bars.length > lookback
          ? active.bars.slice(-lookback)
          : active.bars;
      payload = analyzeChartLocally(
        normalizeBars(sliced),
        schoolsToUse,
        targetSymbol,
        active.timeframe || targetTf
      );
      commitAISchoolsAndAnalysis(schoolsToUse, payload, { enableOverlay: true });
    } else {
      const existing = useAIStore.getState().aiAnalysis;
      if (
        onChart &&
        !active &&
        existing &&
        symbolsMatch(existing.symbol, targetSymbol) &&
        !requestedSchools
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
          schools: requestedSchools ?? undefined,
          lookback: lookback ?? undefined,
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

  const added = applyAutoDrawingsFromPayload(payload, targetSymbol, schoolsToUse);

  return {
    ok: true,
    messageAr:
      added > 0
        ? `تمت إضافة ${added} رسم تحليلي قابل للتعديل على ${targetSymbol}.`
        : `لا توجد هياكل جديدة للرسم على ${targetSymbol} للمدرسة المحددة.`,
    messageEn:
      added > 0
        ? `Added ${added} editable AI drawings on ${targetSymbol}.`
        : `No new structures to draw on ${targetSymbol} for the selected school.`,
  };
}

export function registerChartExecutors(): () => void {
  return registerActionExecutor("auto_draw_analysis", executeAutoDrawAnalysis);
}
