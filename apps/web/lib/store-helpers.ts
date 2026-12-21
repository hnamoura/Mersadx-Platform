import type { CustomChartScript } from "@/lib/stores/custom-scripts-store";
import type { PaperAccount, PaperOrder } from "@/lib/paper-trading";
import { getSupabaseClient } from "@/lib/supabase";
import type { AlertCondition } from "@/lib/store-types";

export function hydrateCustomScript(scr: any): CustomChartScript {
  const kind =
    scr?.scriptKind === "indicator" ||
      scr?.scriptKind === "strategy" ||
      scr?.scriptKind === "expert" ||
      scr?.scriptKind === "tool"
      ? scr.scriptKind
      : undefined;
  return {
    id: String(scr?.id || `scr-${Date.now()}`),
    title: String(scr?.title || "Script"),
    overlay: scr?.overlay !== false,
    visible: scr?.visible !== false,
    source: typeof scr?.source === "string" ? scr.source : undefined,
    language: scr?.language === "js_wasm" ? "js_wasm" : "mersadscript",
    scriptId: typeof scr?.scriptId === "string" ? scr.scriptId : undefined,
    scriptKind: kind,
    isPrivateRuntime: typeof scr?.isPrivateRuntime === "boolean" ? scr.isPrivateRuntime : undefined,
    otherNeeds: Array.isArray(scr?.otherNeeds)
      ? scr.otherNeeds.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
      : undefined,
    deepBacktest: typeof scr?.deepBacktest === "boolean" ? scr.deepBacktest : undefined,
    barMagnifier: typeof scr?.barMagnifier === "boolean" ? scr.barMagnifier : undefined,
    autoForwardPaper: typeof scr?.autoForwardPaper === "boolean" ? scr.autoForwardPaper : undefined,
    inputs: scr?.inputs ?? {},
    inputDefs: Array.isArray(scr?.inputDefs) ? scr.inputDefs : [],
    timestamps: [],
    result: { series: [], markers: [], alerts: [] },
    lastError: null,
    lastLogs: [],
  };
}

export function computePaperRMultiple(
  order: Pick<PaperOrder, "entryPrice" | "sl" | "initialSl" | "trailingDistance" | "side">,
  exitPrice: number
): number | undefined {
  const slRef = order.initialSl ?? order.sl;
  const slDist = slRef ? Math.abs(order.entryPrice - slRef) : (order.trailingDistance ?? 0);
  if (!(slDist > 0)) return undefined;
  const rMult = (order.side === "buy" ? exitPrice - order.entryPrice : order.entryPrice - exitPrice) / slDist;
  return Number(rMult.toFixed(2));
}

export function syncPaperAccountToSupabase(
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string | undefined,
  account: PaperAccount
) {
  if (!supabase || !userId) return;
  const fullPayload = {
    user_id: userId,
    balance: account.balance,
    initial_balance: account.initialBalance,
    spread_bps: account.spreadBps ?? 0,
    slippage_bps: account.slippageBps ?? 0,
    commission_pct: account.commissionPct ?? 0,
    leverage: account.leverage ?? 1,
    updated_at: new Date().toISOString(),
  };
  void Promise.resolve(
    supabase.from("paper_accounts").upsert(fullPayload, { onConflict: "user_id" })
  )
    .then((res: any) => {
      if (res?.error) {
        return supabase.from("paper_accounts").upsert(
          {
            user_id: userId,
            balance: account.balance,
            initial_balance: account.initialBalance,
            updated_at: fullPayload.updated_at,
          },
          { onConflict: "user_id" }
        );
      }
    })
    .catch(() => { });
}

export function insertPaperOrderToSupabase(
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string | undefined,
  order: PaperOrder
) {
  if (!supabase || !userId) return;
  const baseRow = {
    id: order.id,
    user_id: userId,
    symbol: order.symbol,
    side: order.side,
    order_type: order.orderType,
    qty: order.qty,
    entry_price: order.entryPrice,
    limit_price: order.limitPrice ?? null,
    sl: order.sl ?? null,
    tp: order.tp ?? null,
    trailing_stop: Boolean(order.trailingStop),
    trailing_distance: order.trailingDistance ?? null,
    note: order.note ?? null,
    status: order.status,
  };
  const extRow = {
    ...baseRow,
    leverage: order.leverage ?? 1,
    commission_paid: order.commissionPaid ?? 0,
    spread_bps: order.spreadBps ?? 0,
    slippage_bps: order.slippageBps ?? 0,
    liquidation_price: order.liquidationPrice ?? null,
    setup_tag: order.setupTag ?? null,
    mistake_tag: order.mistakeTag ?? null,
  };
  void Promise.resolve(supabase.from("paper_orders").insert(extRow))
    .then((res: any) => {
      if (res?.error) {
        return supabase.from("paper_orders").insert(baseRow);
      }
    })
    .catch(() => { });
}

export function conditionToDb(
  c: AlertCondition,
  repeat = false
): { condition_type: string; message: string; repeat: boolean } {
  switch (c) {
    case "priceAbove":
      return { condition_type: "price_above", message: "priceAbove", repeat };
    case "priceBelow":
      return { condition_type: "price_below", message: "priceBelow", repeat };
    case "cross":
      return { condition_type: "cross_up", message: "cross", repeat };
    case "changeAbove":
      return { condition_type: "change_above", message: "changeAbove", repeat };
    case "changeBelow":
      return { condition_type: "change_below", message: "changeBelow", repeat };
    case "channelEnter":
      return { condition_type: "channel_enter", message: "channelEnter", repeat };
    case "channelExit":
      return { condition_type: "channel_exit", message: "channelExit", repeat };
    case "drawingTouch":
      return { condition_type: "drawing_touch", message: "drawingTouch", repeat };
    case "indicatorCross":
      return { condition_type: "indicator_cross", message: "indicatorCross", repeat };
    case "scriptAlert":
      return { condition_type: "script_alert", message: "scriptAlert", repeat };
  }
}

export function conditionFromDb(conditionType: string, message?: string | null): AlertCondition {
  const base = (message ?? "").split(":")[0];
  if (base === "cross") return "cross";
  if (conditionType === "drawing_touch" || base === "drawingTouch") return "drawingTouch";
  if (conditionType === "channel_enter" || base === "channelEnter") return "channelEnter";
  if (conditionType === "channel_exit" || base === "channelExit") return "channelExit";
  if (conditionType === "indicator_cross" || base === "indicatorCross") return "indicatorCross";
  if (conditionType === "script_alert" || base === "scriptAlert") return "scriptAlert";
  if (conditionType === "change_above" || base === "changeAbove") return "changeAbove";
  if (conditionType === "change_below" || base === "changeBelow") return "changeBelow";
  if (conditionType === "cross_up" || conditionType === "cross_down") return "cross";
  if (conditionType === "price_below" || base === "priceBelow") return "priceBelow";
  return "priceAbove";
}

export function computeWilderRsiLastTwo(closes: number[], period = 14): [number, number] | null {
  const n = Math.max(2, Math.min(100, Math.round(period)));
  if (closes.length <= n + 1) return null;
  let ag = 0;
  let al = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    ag += (d > 0 ? d : 0) / n;
    al += (d < 0 ? -d : 0) / n;
  }
  let prevRsi = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  let curRsi = prevRsi;
  for (let i = n + 1; i < closes.length; i++) {
    prevRsi = curRsi;
    const d = closes[i] - closes[i - 1];
    ag = (ag * (n - 1) + (d > 0 ? d : 0)) / n;
    al = (al * (n - 1) + (d < 0 ? -d : 0)) / n;
    curRsi = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return [prevRsi, curRsi];
}

export function computeMaLastTwo(closes: number[], kind: "SMA" | "EMA", period = 20): [number, number] | null {
  const n = Math.max(2, Math.min(250, Math.round(period)));
  if (closes.length < n + 1) return null;
  if (kind === "SMA") {
    const curSlice = closes.slice(-n);
    const prevSlice = closes.slice(-n - 1, -1);
    return [
      prevSlice.reduce((s, v) => s + v, 0) / n,
      curSlice.reduce((s, v) => s + v, 0) / n,
    ];
  }
  const k = 2 / (n + 1);
  let ema = closes[0];
  let prev = ema;
  for (let i = 1; i < closes.length; i++) {
    prev = ema;
    ema = closes[i] * k + ema * (1 - k);
  }
  return [prev, ema];
}
