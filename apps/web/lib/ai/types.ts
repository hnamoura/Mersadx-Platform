export type AISchool =
  | "elliott"
  | "harmonic"
  | "smc"
  | "ict"
  | "fibonacci"
  | "sr"
  | "confluence"
  | "general";

export type AIZoneType = "OB" | "FVG" | "OTE" | "SR" | "SUPPLY" | "DEMAND" | "LIQ";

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
}

export function getDefaultLayersForSchool(school: AISchool): AILayerVisibility {
  switch (school) {
    case "elliott":
      return { waves: true, harmonics: false, zones: false, fib: false, structure: false, setup: false, invalidation: true };
    case "harmonic":
      return { waves: false, harmonics: true, zones: false, fib: false, structure: false, setup: false, invalidation: true };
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
      return { waves: true, harmonics: true, zones: true, fib: false, structure: true, setup: false, invalidation: true };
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

export interface AIChartPattern {
  id: string;
  name:
    | "Double Top"
    | "Double Bottom"
    | "Rising Wedge"
    | "Falling Wedge"
    | "Symmetrical Triangle"
    | "Ascending Triangle"
    | "Descending Triangle";
  nameAr: string;
  bias: "bullish" | "bearish" | "neutral";
  confidence: number;
  targetPrice: number | null;
  necklinePrice: number | null;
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
  rsi14: number;
  lastBos: "bullish" | "bearish" | "none";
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
