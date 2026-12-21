import { DEFAULT_SYMBOL, DEFAULT_TIMEFRAME } from "@/lib/stores/market-store";
import { partitionDrawingsForStorage } from "@/lib/drawing-persistence";
import type { Drawing, DrawingTool } from "@/lib/stores/drawing-store";

export const LEGACY_AI_PROMOTED_LABEL_PREFIXES = [
  "EQH ",
  "EQL ",
  "EQ 50%",
  "INV ",
  "TP1 ",
  "TP2 ",
] as const;

export const LEGACY_AI_PROMOTED_ID_PREFIXES = [
  "draw-ai-",
  "draw-ew-",
  "draw-harm-",
  "draw-setup-",
  "draw-fib-",
  "draw-pat-",
  "draw-wy-",
  "draw-liq-",
  "draw-div-",
  "draw-vp-",
  "draw-gann-",
  "draw-brk-",
] as const;

/**
 * Strips duplicate trailing parenthesized price suffixes such as:
 * - "EQH 46,339.38 (46,339.38)" -> "EQH 46,339.38"
 * - "POC 1.2345 (1.2345)"       -> "POC 1.2345"
 * - "TP1 65000.00 (65,000.00)"  -> "TP1 65000.00"
 */
export function stripDuplicatePriceSuffix(label: string): string {
  const trimmed = (label ?? "").trim();
  if (!trimmed) return "";

  const match = trimmed.match(/^(.*?)\s*\(([+-]?[\d,.\s]+)\)\s*$/);
  if (!match) return trimmed;

  const base = match[1].trim();
  const parenNum = match[2].replace(/[\s,]/g, "");
  if (!base || !parenNum || !Number.isFinite(Number(parenNum))) return trimmed;

  const parenVal = Number(parenNum);
  const baseNums = base.match(/[+-]?[\d,]+(?:\.\d+)?/g) ?? [];
  for (const token of baseNums) {
    const cleanToken = token.replace(/[\s,]/g, "");
    const val = Number(cleanToken);
    if (!Number.isFinite(val)) continue;
    if (cleanToken === parenNum || Math.abs(val - parenVal) <= Math.max(1e-8, Math.abs(parenVal) * 0.0001)) {
      return base;
    }
  }
  return trimmed;
}

/**
 * Returns true if the cleaned label already contains the formatted numeric price.
 */
export function labelAlreadyContainsPrice(label: string, formattedPrice: string): boolean {
  const cleanLabel = stripDuplicatePriceSuffix(label);
  const targetClean = formattedPrice.replace(/[\s,]/g, "");
  if (!cleanLabel || !targetClean) return false;
  if (cleanLabel.includes(formattedPrice.trim())) return true;
  const targetVal = Number(targetClean);
  if (!Number.isFinite(targetVal)) return false;
  const tokens = cleanLabel.match(/[+-]?[\d,]+(?:\.\d+)?/g) ?? [];
  for (const tok of tokens) {
    const norm = tok.replace(/[\s,]/g, "");
    if (norm === targetClean) return true;
    const val = Number(norm);
    if (Number.isFinite(val) && Math.abs(val - targetVal) <= Math.max(1e-8, Math.abs(targetVal) * 0.0001)) {
      return true;
    }
  }
  return false;
}

/**
 * Detects whether a drawing was created via AI Promote / Save as Drawings,
 * including legacy untagged drawings persisted in older localStorage versions.
 */
export function isAiPromotedDrawing(d: Drawing): boolean {
  if (d.source === "ai-promoted") return true;
  if (d.source === "user") return false;
  if (typeof d.id === "string" && LEGACY_AI_PROMOTED_ID_PREFIXES.some((p) => d.id.startsWith(p))) {
    return true;
  }
  const cleanLabel = (d.label ?? "").trim();
  if (cleanLabel && LEGACY_AI_PROMOTED_LABEL_PREFIXES.some((p) => cleanLabel.startsWith(p))) {
    return true;
  }
  return false;
}

function extractFirstPrice(points: Drawing["points"]): number | null {
  if (!Array.isArray(points) || points.length === 0) return null;
  const first = points[0];
  if (typeof first === "number") return Number.isFinite(first) ? first : null;
  if (first && typeof first === "object" && typeof first.value === "number" && Number.isFinite(first.value)) {
    return first.value;
  }
  return null;
}

export function normalizeDrawingLabelKey(label?: string): string {
  return stripDuplicatePriceSuffix(label ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns true if an equivalent drawing (same active symbol, tool, normalized label, and primary price)
 * already exists.
 */
export function isDrawingDuplicate(
  existing: Drawing[],
  candidate: { tool: DrawingTool; label?: string; points: Drawing["points"]; symbol?: string },
  activeSymbol: string
): boolean {
  const candSym = (candidate.symbol ?? activeSymbol).trim();
  const candLabel = normalizeDrawingLabelKey(candidate.label);
  const candPrice = extractFirstPrice(candidate.points);

  for (const d of existing) {
    const dSym = (d.symbol ?? activeSymbol).trim();
    if (dSym !== candSym) continue;
    if (d.tool !== candidate.tool) continue;
    const dLabel = normalizeDrawingLabelKey(d.label);
    if (dLabel !== candLabel) continue;

    const dPrice = extractFirstPrice(d.points);
    if (candPrice === null && dPrice === null) return true;
    if (candPrice !== null && dPrice !== null) {
      const tol = Math.max(1e-8, Math.abs(candPrice) * 0.0001);
      if (Math.abs(dPrice - candPrice) <= tol) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Formats a concise price/anchor preview string for a drawing row in the Object Tree.
 */
export function getDrawingPricePreview(d: Drawing): string {
  if (!Array.isArray(d.points) || d.points.length === 0) return "—";
  const fmtNum = (n: number) => {
    if (!Number.isFinite(n)) return "—";
    if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (Math.abs(n) >= 1) return n.toFixed(2);
    return n.toPrecision(4);
  };
  const vals = d.points
    .map((p) => (typeof p === "number" ? p : p?.value))
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (vals.length === 0) return "—";
  if (vals.length === 1) return fmtNum(vals[0]);
  return `${fmtNum(vals[0])} → ${fmtNum(vals[vals.length - 1])}`;
}

/**
 * Immediately flushes drawings to localStorage for the active symbol & timeframe
 * so single/bulk deletions and undo restores never revert on page reload.
 */
export function persistDrawingsToLocalStorage(
  drawings: Drawing[],
  symbol: string,
  timeframe: string
): void {
  if (typeof window === "undefined") return;
  try {
    const scopedKey = `mersadx:drawings:${symbol}:${timeframe}`;
    const sharedKey = `mersadx:drawings:${symbol}:all`;
    const { shared, localOnly } = partitionDrawingsForStorage(drawings);
    localStorage.setItem(scopedKey, JSON.stringify(localOnly));
    if (shared.length > 0) {
      localStorage.setItem(sharedKey, JSON.stringify(shared));
    } else {
      localStorage.removeItem(sharedKey);
    }
    if (symbol === DEFAULT_SYMBOL && timeframe === DEFAULT_TIMEFRAME) {
      localStorage.setItem("mersadx:drawings", JSON.stringify(drawings));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function isDrawingOnSymbol(d: Drawing, activeSymbol: string): boolean {
  return (d.symbol ?? activeSymbol) === activeSymbol;
}
