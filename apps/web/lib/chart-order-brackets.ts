import type { PaperOrder, PaperOrderSide } from "@/lib/paper-trading";

export type BracketKind = "tp" | "sl";

export interface BracketValidationResult {
  valid: boolean;
  reasonCode?: "NON_POSITIVE" | "TP_WRONG_SIDE" | "SL_WRONG_SIDE";
  reasonAr?: string;
  reasonEn?: string;
}

export interface BracketDragPreview {
  valid: boolean;
  reasonAr?: string;
  reasonEn?: string;
  projectedPnlDollars: number;
  projectedPnlPct: number;
  projectedR: number | null;
}

export interface BreakEvenEligibility {
  enabled: boolean;
  reasonAr?: string;
  reasonEn?: string;
}

/**
 * Enforce strict order-side geometry for Take Profit / Stop Loss brackets:
 * - Long ("buy"):  TP > Entry > SL > 0
 * - Short ("sell"): SL > Entry > TP > 0
 */
export function validateBracketPrice(
  side: PaperOrderSide,
  kind: BracketKind,
  entryPrice: number,
  candidatePrice: number
): BracketValidationResult {
  if (
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(candidatePrice) ||
    candidatePrice <= 0
  ) {
    return {
      valid: false,
      reasonCode: "NON_POSITIVE",
      reasonAr: "يجب أن يكون السعر أكبر من الصفر",
      reasonEn: "Price must be greater than zero",
    };
  }

  if (side === "buy") {
    if (kind === "tp" && candidatePrice <= entryPrice) {
      return {
        valid: false,
        reasonCode: "TP_WRONG_SIDE",
        reasonAr: "هدف الربح (TP) لصفقة الشراء يجب أن يكون أعلى من الدخول",
        reasonEn: "Long Take Profit must be above entry price",
      };
    }
    if (kind === "sl" && candidatePrice >= entryPrice) {
      return {
        valid: false,
        reasonCode: "SL_WRONG_SIDE",
        reasonAr: "وقف الخسارة (SL) لصفقة الشراء يجب أن يكون أسفل من الدخول",
        reasonEn: "Long Stop Loss must be below entry price",
      };
    }
  } else {
    if (kind === "tp" && candidatePrice >= entryPrice) {
      return {
        valid: false,
        reasonCode: "TP_WRONG_SIDE",
        reasonAr: "هدف الربح (TP) لصفقة البيع يجب أن يكون أسفل من الدخول",
        reasonEn: "Short Take Profit must be below entry price",
      };
    }
    if (kind === "sl" && candidatePrice <= entryPrice) {
      return {
        valid: false,
        reasonCode: "SL_WRONG_SIDE",
        reasonAr: "وقف الخسارة (SL) لصفقة البيع يجب أن يكون أعلى من الدخول",
        reasonEn: "Short Stop Loss must be above entry price",
      };
    }
  }

  return { valid: true };
}

/**
 * Compute live projected PnL ($), return (%), and R-multiple while dragging a TP/SL handle.
 */
export function computeBracketDragPreview(params: {
  side: PaperOrderSide;
  kind: BracketKind;
  entryPrice: number;
  targetPrice: number;
  qty: number;
  existingSl?: number;
}): BracketDragPreview {
  const { side, kind, entryPrice, targetPrice, qty, existingSl } = params;
  const validation = validateBracketPrice(side, kind, entryPrice, targetPrice);
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
  const safeEntry = Number.isFinite(entryPrice) && entryPrice > 0 ? entryPrice : 0;
  const safeTarget = Number.isFinite(targetPrice) ? targetPrice : 0;

  const signedDelta = side === "buy" ? safeTarget - safeEntry : safeEntry - safeTarget;
  const projectedPnlDollars = safeEntry > 0 ? signedDelta * safeQty : 0;
  const projectedPnlPct = safeEntry > 0 ? (signedDelta / safeEntry) * 100 : 0;

  let projectedR: number | null = null;
  if (kind === "sl") {
    projectedR = validation.valid ? -1.0 : null;
  } else if (
    validation.valid &&
    typeof existingSl === "number" &&
    Number.isFinite(existingSl) &&
    existingSl > 0 &&
    validateBracketPrice(side, "sl", safeEntry, existingSl).valid
  ) {
    const slDist = Math.abs(safeEntry - existingSl);
    if (slDist > 0) {
      projectedR = signedDelta / slDist;
    }
  }

  return {
    valid: validation.valid,
    reasonAr: validation.reasonAr,
    reasonEn: validation.reasonEn,
    projectedPnlDollars,
    projectedPnlPct,
    projectedR,
  };
}

/**
 * Determine whether the inline [BE] (Move SL to Break-Even) pill is eligible.
 */
export function canMoveToBreakEven(
  order: Pick<PaperOrder, "status" | "side" | "entryPrice" | "sl">,
  livePrice: number | null | undefined
): BreakEvenEligibility {
  if (order.status !== "open") {
    return {
      enabled: false,
      reasonAr: "متاح فقط للصفقات المفتوحة",
      reasonEn: "Only available for open positions",
    };
  }

  if (typeof livePrice !== "number" || !Number.isFinite(livePrice) || livePrice <= 0) {
    return {
      enabled: false,
      reasonAr: "بانتظار السعر المباشر",
      reasonEn: "Waiting for live market price",
    };
  }

  const eps = Math.max(1e-9, order.entryPrice * 1e-6);

  if (order.side === "buy") {
    if (typeof order.sl === "number" && Number.isFinite(order.sl) && order.sl >= order.entryPrice - eps) {
      return {
        enabled: false,
        reasonAr: "الوقف عند نقطة الدخول أو أعلى بالفعل",
        reasonEn: "Stop Loss is already at or above break-even",
      };
    }
    if (livePrice <= order.entryPrice) {
      return {
        enabled: false,
        reasonAr: "الصفقة ليست في ربح بعد",
        reasonEn: "Position is not in profit yet",
      };
    }
  } else {
    if (typeof order.sl === "number" && Number.isFinite(order.sl) && order.sl <= order.entryPrice + eps) {
      return {
        enabled: false,
        reasonAr: "الوقف عند نقطة الدخول أو أدنى بالفعل",
        reasonEn: "Stop Loss is already at or below break-even",
      };
    }
    if (livePrice >= order.entryPrice) {
      return {
        enabled: false,
        reasonAr: "الصفقة ليست في ربح بعد",
        reasonEn: "Position is not in profit yet",
      };
    }
  }

  return { enabled: true };
}
