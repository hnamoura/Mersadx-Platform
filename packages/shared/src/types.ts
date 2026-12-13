export interface MarketHeatmapItem {
  id: string;
  symbol: string;
  name: string;
  price: number;
  marketCap: number;
  volume24h: number;
  changePct: number;
  change1h?: number;
  change4h?: number;
  change24h?: number;
  change7d?: number;
  sector: string;
}

export interface DerivativesRow {
  symbol: string;
  markPrice: number;
  fundingRate: number;
  annualizedFundingPct: number;
  nextFundingTime: number;
  openInterestUsd: number;
  longShortRatio?: number | null;
  volume24hUsd?: number;
}

export interface FearGreedPoint {
  value: number;
  classification: string;
  classificationAr: string;
  timestamp: number;
}

export interface CorrelationMatrixPayload {
  symbols: string[];
  days: number;
  matrix: number[][];
}
