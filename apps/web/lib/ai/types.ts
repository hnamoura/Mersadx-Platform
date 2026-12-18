export type AISchool =
  | "elliott"
  | "harmonic"
  | "wyckoff"
  | "patterns"
  | "price_action"
  | "liquidity"
  | "divergence"
  | "volume_profile"
  | "mtf"
  | "regime"
  | "gann_cycles"
  | "smc"
  | "ict"
  | "fibonacci"
  | "sr"
  | "confluence"
  | "general";

export type AIZoneType =
  | "OB"
  | "FVG"
  | "IFVG"
  | "OTE"
  | "SR"
  | "SR_FLIP"
  | "SUPPLY"
  | "DEMAND"
  | "QML"
  | "BREAKER"
  | "MITIGATION"
  | "LIQ";

export interface AIZone {
  id?: string;
  type: AIZoneType | string;
  label: string;
  price_high: number;
  price_low: number;
  time_start: number;
  time_end: number;
  color: string;
  status?: "fresh" | "mitigated";
  confidence?: number;
  rationale?: string;
  patternTag?: string;
  visible?: boolean;
}

export interface AIWavePoint {
  label: "0" | "1" | "2" | "3" | "4" | "5" | "A" | "B" | "C" | string;
  price: number;
  timestamp: number;
  barIndex: number;
  kind: "high" | "low";
  projected?: boolean;
  fibRatioLabel?: string;
}

export interface AICardinalCheck {
  id: string;
  labelEn: string;
  labelAr: string;
  passed: boolean;
  detail: string;
}

export interface AIElliottSubWave {
  parentLeg: string;
  label: string;
  price: number;
  timestamp: number;
  barIndex: number;
  kind: "high" | "low";
  degree: "Minor" | "Minute" | "Minuette";
}

export interface AIElliottChannel {
  baseStart: { timestamp: number; price: number };
  baseEnd: { timestamp: number; price: number };
  parallelStart: { timestamp: number; price: number };
  parallelEnd: { timestamp: number; price: number };
  label: string;
}

export interface AIElliottCount {
  id: string;
  pattern: "impulse" | "zigzag" | "flat" | "forming_impulse";
  direction: "bullish" | "bearish";
  actionableBias?: "bullish" | "bearish";
  degree: "Primary" | "Intermediate" | "Minor";
  activeWave: string;
  confidence: number;
  invalidationPrice: number;
  targetZone: { low: number; high: number; label: string };
  points: AIWavePoint[];
  projectedPoints: AIWavePoint[];
  subWaves?: AIElliottSubWave[];
  channel?: AIElliottChannel | null;
  cardinalRules: AICardinalCheck[];
  guidelines: string[];
  summaryEn: string;
  summaryAr: string;
}

export interface AIStructureBreak {
  id: string;
  kind: "BOS" | "CHoCH";
  direction: "bullish" | "bearish";
  price: number;
  fromTime: number;
  toTime: number;
  swingTag?: "HH" | "HL" | "LH" | "LL";
}

export interface AIFibLevel {
  ratio: number;
  label: string;
  price: number;
  isGolden?: boolean;
  fromTime: number;
  toTime: number;
}

export interface AITradeSetup {
  id: string;
  direction: "long" | "short";
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  riskReward: number;
  timeStart: number;
  timeEnd: number;
  rationaleEn: string;
  rationaleAr: string;
}

export type HarmonicPatternName =
  | "Gartley"
  | "Bat"
  | "Alt Bat"
  | "Butterfly"
  | "Crab"
  | "Deep Crab"
  | "Cypher"
  | "Shark"
  | "5-0"
  | "AB=CD"
  | "3-Drives";

export interface AIHarmonicPoint {
  label: "X" | "A" | "B" | "C" | "D" | "0" | "1" | "2" | "3" | string;
  price: number;
  timestamp: number;
  barIndex: number;
  kind: "high" | "low";
  projected?: boolean;
}

export interface AIHarmonicRatio {
  leg: string;
  actual: number;
  ideal: number;
  min: number;
  max: number;
  passed: boolean;
  accuracy: number;
}

export interface AIHarmonicConfirmation {
  rsiDivergence: boolean;
  macdDivergence: boolean;
  reversalCandle: string | null;
  reversalCandleAr?: string | null;
  summaryEn: string;
  summaryAr: string;
}

export interface AIHarmonicPattern {
  id: string;
  pattern: HarmonicPatternName;
  patternAr: string;
  direction: "bullish" | "bearish";
  status: "completed" | "forming";
  sensitivity: number;
  accuracyScore: number;
  points: AIHarmonicPoint[];
  ratios: AIHarmonicRatio[];
  prz: { low: number; high: number; center: number; label: string };
  invalidationPrice: number;
  tp1: number;
  tp2: number;
  formingDTarget?: {
    low: number;
    high: number;
    projectedPrice: number;
    projectedTime: number;
  } | null;
  confirmation: AIHarmonicConfirmation;
  summaryEn: string;
  summaryAr: string;
}

export interface AILayerVisibility {
  waves: boolean;
  harmonics: boolean;
  zones: boolean;
  fib: boolean;
  structure: boolean;
  setup: boolean;
  invalidation: boolean;
  wyckoff?: boolean;
  patterns?: boolean;
  liquidity?: boolean;
  divergences?: boolean;
  volumeProfile?: boolean;
  cycles?: boolean;
}

export function getDefaultLayersForSchool(school: AISchool): AILayerVisibility {
  switch (school) {
    case "elliott":
      return { waves: true, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true };
    case "harmonic":
      return { waves: false, harmonics: true, zones: false, fib: false, structure: false, setup: false, invalidation: true };
    case "wyckoff":
      return {
        waves: false, harmonics: false, zones: true, fib: false, structure: false, setup: false, invalidation: true,
        wyckoff: true, patterns: false, liquidity: false, divergences: false, volumeProfile: false, cycles: false,
      };
    case "patterns":
      return {
        waves: false, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true,
        wyckoff: false, patterns: true, liquidity: false, divergences: false, volumeProfile: false, cycles: false,
      };
    case "price_action":
      return {
        waves: false, harmonics: false, zones: true, fib: false, structure: true, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: false, volumeProfile: false, cycles: false,
      };
    case "liquidity":
      return {
        waves: false, harmonics: false, zones: true, fib: false, structure: true, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: true, divergences: false, volumeProfile: false, cycles: false,
      };
    case "divergence":
      return {
        waves: false, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: true, volumeProfile: false, cycles: false,
      };
    case "volume_profile":
      return {
        waves: false, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: false, volumeProfile: true, cycles: false,
      };
    case "mtf":
      return {
        waves: false, harmonics: false, zones: true, fib: false, structure: true, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: false, volumeProfile: false, cycles: false,
      };
    case "regime":
      return {
        waves: false, harmonics: false, zones: false, fib: false, structure: true, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: false, volumeProfile: false, cycles: false,
      };
    case "gann_cycles":
      return {
        waves: false, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true,
        wyckoff: false, patterns: false, liquidity: false, divergences: false, volumeProfile: false, cycles: true,
      };
    case "ict":
      return { waves: false, harmonics: false, zones: true, fib: false, structure: true, setup: false, invalidation: true };
    case "smc":
      return { waves: false, harmonics: false, zones: true, fib: false, structure: true, setup: false, invalidation: true };
    case "fibonacci":
      return { waves: false, harmonics: false, zones: false, fib: true, structure: false, setup: false, invalidation: true };
    case "sr":
      return { waves: false, harmonics: false, zones: true, fib: false, structure: false, setup: false, invalidation: true };
    case "confluence":
    case "general":
    default:
      return {
        waves: true,
        harmonics: true,
        zones: true,
        fib: false,
        structure: true,
        setup: false,
        invalidation: true,
        wyckoff: false,
        patterns: true,
        liquidity: true,
        divergences: true,
        volumeProfile: false,
        cycles: false,
      };
  }
}

export const DEFAULT_AI_LAYERS: AILayerVisibility = getDefaultLayersForSchool("confluence");

export interface AIScenarioCase {
  probability: number;
  conditionEn: string;
  conditionAr: string;
  targetPrice: number;
  invalidationPrice: number;
}

export type ClassicalPatternName =
  | "Double Top"
  | "Double Bottom"
  | "Triple Top"
  | "Triple Bottom"
  | "Head & Shoulders"
  | "Inverse Head & Shoulders"
  | "Rising Wedge"
  | "Falling Wedge"
  | "Broadening Wedge"
  | "Symmetrical Triangle"
  | "Ascending Triangle"
  | "Descending Triangle"
  | "Bull Flag"
  | "Bear Flag"
  | "Bullish Pennant"
  | "Bearish Pennant"
  | "Cup & Handle"
  | "Rounding Top"
  | "Rounding Bottom";

export interface AIChartPatternPoint {
  label?: string;
  price: number;
  timestamp: number;
  barIndex?: number;
}

export interface AIChartPattern {
  id: string;
  name: ClassicalPatternName;
  nameAr: string;
  bias: "bullish" | "bearish" | "neutral";
  confidence: number;
  targetPrice: number | null;
  necklinePrice: number | null;
  status?: "completed" | "forming";
  points?: AIChartPatternPoint[];
  upperTrendline?: [AIChartPatternPoint, AIChartPatternPoint] | null;
  lowerTrendline?: [AIChartPatternPoint, AIChartPatternPoint] | null;
  necklineLine?: [AIChartPatternPoint, AIChartPatternPoint] | null;
  targetTime?: number | null;
  summaryEn?: string;
  summaryAr?: string;
}

export interface AICandleConfirmation {
  patternKey: string;
  nameEn: string;
  nameAr: string;
  bias: "bullish" | "bearish" | "neutral";
  price: number;
  timestamp: number;
}

export interface MtfTimeframeSignal {
  timeframe: string;
  bias: "bullish" | "bearish" | "neutral";
  emaAligned: boolean;
  emaStack?: "bullish" | "bearish" | "mixed";
  rsi14: number;
  lastBos: "bullish" | "bearish" | "none";
  lastStructureKind?: "BOS" | "CHoCH" | "none";
  nearestLevelPrice?: number;
  keyLevelProximityPct?: number;
}

export type WyckoffEventCode =
  | "SC"
  | "BC"
  | "AR"
  | "ST"
  | "Spring"
  | "UTAD"
  | "SOS"
  | "SOW"
  | "LPS"
  | "LPSY";

export interface AIWyckoffEvent {
  id: string;
  code: WyckoffEventCode;
  labelEn: string;
  labelAr: string;
  price: number;
  timestamp: number;
  barIndex: number;
  kind: "bullish" | "bearish" | "neutral";
}

export interface AIWyckoffAnalysis {
  schematic: "accumulation" | "distribution" | "reaccumulation" | "redistribution";
  phase: "A" | "B" | "C" | "D" | "E";
  direction: "bullish" | "bearish";
  rangeLow: number;
  rangeHigh: number;
  creekOrIce: number;
  timeStart: number;
  timeEnd: number;
  effortVsResultScore: number;
  effortVsResultLabelEn: string;
  effortVsResultLabelAr: string;
  events: AIWyckoffEvent[];
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AIPriceActionQuasimodo {
  direction: "bullish" | "bearish";
  qmlPrice: number;
  qmlTime: number;
  mplPrice: number;
  overUnderTime: number;
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AIPriceActionBreakout {
  id: string;
  kind: "Inside Bar" | "Fakey Bullish" | "Fakey Bearish";
  direction: "bullish" | "bearish";
  price: number;
  motherHigh: number;
  motherLow: number;
  timestamp: number;
}

export interface AIPriceActionCluster {
  id: string;
  labelEn: string;
  labelAr: string;
  direction: "bullish" | "bearish";
  price: number;
  timestamp: number;
  count: number;
}

export interface AIPriceActionAnalysis {
  zones: AIZone[];
  quasimodo: AIPriceActionQuasimodo | null;
  breakouts: AIPriceActionBreakout[];
  clusters: AIPriceActionCluster[];
  direction: "bullish" | "bearish" | "neutral";
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AILiquidityEqualLevel {
  id: string;
  kind: "EQH" | "EQL";
  price: number;
  timeStart: number;
  timeEnd: number;
  touchCount: number;
  swept: boolean;
}

export interface AILiquiditySweep {
  id: string;
  kind: "BSL Sweep" | "SSL Sweep";
  direction: "bullish" | "bearish";
  levelPrice: number;
  wickExtreme: number;
  closePrice: number;
  timestamp: number;
}

export interface AILiquidityAnalysis {
  equalLevels: AILiquidityEqualLevel[];
  sweeps: AILiquiditySweep[];
  equilibrium: {
    high: number;
    low: number;
    eq50: number;
    zone: "premium" | "discount" | "equilibrium";
    timeStart: number;
    timeEnd: number;
  };
  zones: AIZone[];
  direction: "bullish" | "bearish" | "neutral";
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AIDivergenceSignal {
  id: string;
  indicator: "RSI" | "MACD" | "OBV" | "Stoch";
  kind: "regular" | "hidden";
  direction: "bullish" | "bearish";
  confidence: number;
  p1: { price: number; oscValue: number; timestamp: number; barIndex: number };
  p2: { price: number; oscValue: number; timestamp: number; barIndex: number };
  summaryEn: string;
  summaryAr: string;
}

export interface AIVolumeProfileBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  volume: number;
  isValueArea: boolean;
  isPoc: boolean;
}

export interface AIVolumeProfileAnalysis {
  poc: number;
  npocs: number[];
  vah: number;
  val: number;
  hvns: number[];
  lvns: number[];
  vwap: number;
  vwapUpper1: number;
  vwapLower1: number;
  vwapUpper2: number;
  vwapLower2: number;
  bins: AIVolumeProfileBin[];
  timeStart: number;
  timeEnd: number;
  pricePosition: "above_vah" | "inside_va" | "below_val";
  direction: "bullish" | "bearish" | "neutral";
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AIRegimeAnalysis {
  regime: "trending_up" | "trending_down" | "ranging" | "volatility_squeeze";
  labelEn: string;
  labelAr: string;
  adx14: number;
  plusDi: number;
  minusDi: number;
  atrPercentile: number;
  bbWidthPct: number;
  squeezeOn: boolean;
  recommendedSchool: AISchool;
  recommendedReasonEn: string;
  recommendedReasonAr: string;
  confidence: number;
}

export interface AIGannFibTimeZone {
  ratio: number;
  label: string;
  barIndex: number;
  timestamp: number;
  isProjected: boolean;
}

export interface AIGannSquareLevel {
  angle: number;
  label: string;
  price: number;
  kind: "support" | "resistance";
}

export interface AIGannCyclesAnalysis {
  dominantCycleBars: number;
  cycleStrength: number;
  nextCycleTurnTime: number;
  fibTimeZones: AIGannFibTimeZone[];
  squareOf9Levels: AIGannSquareLevel[];
  anchorTime: number;
  anchorPrice: number;
  direction: "bullish" | "bearish" | "neutral";
  confidence: number;
  summaryEn: string;
  summaryAr: string;
}

export interface AIConsensusSchoolVote {
  school: AISchool;
  labelEn: string;
  labelAr: string;
  bias: "bullish" | "bearish" | "neutral";
  confidence: number;
  signalEn: string;
  signalAr: string;
}

export interface AIConsensusConflict {
  id: string;
  bullishSchool: AISchool;
  bearishSchool: AISchool;
  titleEn: string;
  titleAr: string;
  severity: "high" | "medium";
}

export interface AIConsensusReport {
  symbol: string;
  timeframe: string;
  overallBias: "bullish" | "bearish" | "neutral";
  agreementPct: number;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  bullishWeightPct: number;
  bearishWeightPct: number;
  neutralWeightPct: number;
  votes: AIConsensusSchoolVote[];
  conflicts: AIConsensusConflict[];
  elapsedMs: number;
}

export type AISetupReviewGrade = "A" | "B" | "C" | "D" | "F";

export interface AISetupCandidate {
  id: string;
  source: "drawing-long-short" | "drawing-zone" | "drawing-line" | "paper-order" | "ai-setup";
  label: string;
  direction: "long" | "short";
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2?: number;
}

export interface AISetupReviewCheck {
  id: string;
  category: "htf_trend" | "rr_sl_safety" | "entry_confluence" | "obstacles" | "calendar_risk";
  status: "pass" | "warn" | "fail" | "skipped";
  score: number;
  maxScore: number;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
}

export interface AISetupReviewResult {
  candidate: AISetupCandidate;
  grade: AISetupReviewGrade;
  score: number;
  riskReward: number;
  atr14: number;
  slAtrMultiple: number;
  checks: AISetupReviewCheck[];
  checklistEn: string[];
  checklistAr: string[];
  summaryEn: string;
  summaryAr: string;
}

export type AIOutcomeStatus = "Hit TP2" | "Hit TP1" | "Invalidated" | "Pending";

export interface AIHistoryOutcome {
  id: string;
  symbol: string;
  timeframe: string;
  school: string;
  bias: "bullish" | "bearish" | "neutral";
  status: AIOutcomeStatus;
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  plannedRR: number | null;
  realizedRR: number | null;
  barsEvaluated: number;
  createdAt: string;
}

export interface AISchoolAccuracyStat {
  school: string;
  timeframe?: string;
  total: number;
  resolved: number;
  hitTp1: number;
  hitTp2: number;
  invalidated: number;
  pending: number;
  hitRatePct: number;
  avgRR: number;
}

export interface AIOutcomeSummary {
  outcomes: AIHistoryOutcome[];
  bySchool: AISchoolAccuracyStat[];
  bySchoolTimeframe: AISchoolAccuracyStat[];
  overallHitRatePct: number;
  overallAvgRR: number;
  resolvedCount: number;
}

export interface AIAnalysisRangeMeta {
  mode: "bars" | "visible" | "custom";
  startTime?: number;
  endTime?: number;
  barCount: number;
}

export interface AIAnalysisPayload {
  id: string;
  symbol: string;
  timeframe: string;
  school: AISchool;
  bias: "bullish" | "bearish" | "neutral";
  confidence: number;
  summaryAr: string;
  summaryEn: string;
  zones: AIZone[];
  primaryWave: AIElliottCount | null;
  alternateWave: AIElliottCount | null;
  primaryHarmonic?: AIHarmonicPattern | null;
  alternateHarmonic?: AIHarmonicPattern | null;
  harmonicPatterns?: AIHarmonicPattern[];
  wyckoff?: AIWyckoffAnalysis | null;
  priceAction?: AIPriceActionAnalysis | null;
  liquidity?: AILiquidityAnalysis | null;
  divergences?: AIDivergenceSignal[];
  volumeProfile?: AIVolumeProfileAnalysis | null;
  regime?: AIRegimeAnalysis | null;
  gannCycles?: AIGannCyclesAnalysis | null;
  mtfSignals?: MtfTimeframeSignal[];
  consensus?: AIConsensusReport | null;
  analysisRange?: AIAnalysisRangeMeta;
  structureBreaks: AIStructureBreak[];
  fibLevels: AIFibLevel[];
  tradeSetup: AITradeSetup | null;
  invalidationPrice: number | null;
  bullScenario?: AIScenarioCase | null;
  bearScenario?: AIScenarioCase | null;
  keyLevels?: number[];
  riskScore?: number;
  chartPatterns?: AIChartPattern[];
  candleConfirmations?: AICandleConfirmation[];
  source: "local" | "cloud";
  createdAt: string;
}
