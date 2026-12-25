"use client";

import * as React from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ShieldAlert,
  TrendingUp,
  X,
  XCircle,
} from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import type { ChatSlotProps } from "@/lib/ai-chat/types";

export const ConfirmationCard: React.FC<ChatSlotProps["confirmation_card"]> = ({
  messageId,
  payload,
  status,
  locale,
  onConfirm,
  onCancel,
}) => {
  const {
    setPrefillSymbol,
    setPrefillAlertPrice,
    setAlertsModalOpen,
    placePaperOrder,
    clearDrawings,
    resetPaperAccount,
  } = useChartStore();

  const submittingRef = React.useRef(false);
  const [localStatus, setLocalStatus] = React.useState(status);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    setLocalStatus(status);
  }, [status]);

  const tx = (ar: string, en: string) => (locale === "ar" ? ar : en);
  const dir = locale === "ar" ? "rtl" : "ltr";

  const effectiveStatus = localStatus !== "pending" ? localStatus : status;
  const isDestructive = payload.kind === "destructive";
  const isAlert = payload.kind === "create_alert";
  const isOrder = payload.kind === "place_paper_order";

  const params = payload.action.params ?? {};

  const handleConfirm = () => {
    if (effectiveStatus !== "pending" || submittingRef.current) return;
    submittingRef.current = true;
    setErrorMsg(null);

    try {
      const activeSymbol = useMarketStore.getState().symbol || "BTCUSDT";

      if (isAlert) {
        const sym =
          typeof params.symbol === "string" && params.symbol.trim()
            ? params.symbol.trim().toUpperCase()
            : activeSymbol;
        const rawPrice = Number(params.price ?? params.targetPrice);
        setPrefillSymbol(sym);
        if (Number.isFinite(rawPrice) && rawPrice > 0) {
          setPrefillAlertPrice(rawPrice);
        }
        setAlertsModalOpen(true);
      } else if (isOrder) {
        const sym =
          typeof params.symbol === "string" && params.symbol.trim()
            ? params.symbol.trim().toUpperCase()
            : activeSymbol;
        const side: "buy" | "sell" =
          String(params.side ?? "buy").toLowerCase() === "sell" ? "sell" : "buy";
        const orderTypeRaw = String(params.orderType ?? params.order_type ?? "market").toLowerCase();
        const orderType: "market" | "limit" | "stop" =
          orderTypeRaw === "limit"
            ? "limit"
            : orderTypeRaw === "stop"
              ? "stop"
              : "market";
        const qty = Number(params.qty ?? params.size ?? params.amount ?? 1);
        const marketPrice = Number(
          params.marketPrice ?? params.price ?? params.entryPrice ?? params.limitPrice ?? 0
        );
        const limitPrice = Number(params.limitPrice ?? params.limit_price ?? 0);
        const sl = Number(params.sl ?? params.stopLoss ?? 0);
        const tp = Number(params.tp ?? params.takeProfit ?? 0);

        if (!Number.isFinite(qty) || qty <= 0) {
          setErrorMsg(
            tx("حجم الأمر غير صالح.", "Invalid order quantity.")
          );
          submittingRef.current = false;
          return;
        }
        if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
          setErrorMsg(
            tx("السعر غير صالح لتنفيذ الأمر الورقي.", "A valid price is required to place the paper order.")
          );
          submittingRef.current = false;
          return;
        }

        const order = placePaperOrder({
          symbol: sym,
          side,
          orderType,
          qty,
          marketPrice,
          limitPrice: Number.isFinite(limitPrice) && limitPrice > 0 ? limitPrice : undefined,
          sl: Number.isFinite(sl) && sl > 0 ? sl : undefined,
          tp: Number.isFinite(tp) && tp > 0 ? tp : undefined,
        });

        if (!order) {
          setErrorMsg(
            tx(
              "تعذر تنفيذ الأمر الورقي (تحقق من الهامش المتاح أو المعطيات).",
              "Could not place paper order (check available margin or parameters)."
            )
          );
          submittingRef.current = false;
          return;
        }

        usePaperStore.getState().setPaperTerminalOpen(true);
      } else if (isDestructive) {
        if (payload.action.type === "reset_paper_account") {
          if (typeof resetPaperAccount === "function") {
            resetPaperAccount();
          } else {
            usePaperStore.getState().resetPaperAccount();
          }
        } else if (typeof clearDrawings === "function") {
          clearDrawings();
        } else {
          useDrawingStore.getState().clearDrawings(activeSymbol);
        }
      }

      setLocalStatus("confirmed");
      useAIChatStore.getState().resolveConfirmation(messageId, "confirmed");
      onConfirm();
    } catch {
      setErrorMsg(
        tx("حدث خطأ أثناء تنفيذ الإجراء.", "Failed to execute the confirmed action.")
      );
      submittingRef.current = false;
    }
  };

  const handleCancel = () => {
    if (effectiveStatus !== "pending" || submittingRef.current) return;
    submittingRef.current = true;
    setLocalStatus("cancelled");
    useAIChatStore.getState().resolveConfirmation(messageId, "cancelled");
    onCancel();
  };

  const borderClass = isDestructive
    ? "border-down/60"
    : isOrder
      ? "border-accent/60"
      : "border-amber-500/60";

  const icon = isDestructive ? (
    <AlertTriangle className="w-4 h-4 text-down shrink-0" />
  ) : isAlert ? (
    <Bell className="w-4 h-4 text-amber-400 shrink-0" />
  ) : isOrder ? (
    <TrendingUp className="w-4 h-4 text-accent shrink-0" />
  ) : (
    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
  );

  return (
    <div
      dir={dir}
      role="region"
      aria-label={tx(payload.title_ar, payload.title_en)}
      data-testid="ai-chat-confirm-card"
      data-kind={payload.kind}
      data-status={effectiveStatus}
      className={`rounded-xl bg-surface-2 border ${borderClass} p-3 text-xs space-y-2 shadow-sm`}
    >
      <div className="flex items-start gap-2">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text leading-snug">
            {tx(payload.title_ar, payload.title_en)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted leading-relaxed break-words">
            {tx(payload.summary_ar, payload.summary_en)}
          </p>
        </div>
      </div>

      {/* Compact parameter pills */}
      {(isAlert || isOrder) && (
        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
          {typeof params.symbol === "string" && params.symbol.trim() && (
            <span className="rounded-md bg-surface border border-border px-1.5 py-0.5 text-text">
              {params.symbol.trim().toUpperCase()}
            </span>
          )}
          {isOrder && typeof params.side === "string" && (
            <span
              className={`rounded-md border px-1.5 py-0.5 uppercase font-semibold ${
                params.side.toLowerCase() === "sell"
                  ? "bg-down/15 border-down/40 text-down"
                  : "bg-up/15 border-up/40 text-up"
              }`}
            >
              {params.side}
            </span>
          )}
          {params.price !== undefined && params.price !== null && (
            <span className="rounded-md bg-surface border border-border px-1.5 py-0.5 text-text">
              @ {String(params.price)}
            </span>
          )}
          {isOrder && (params.qty !== undefined || params.size !== undefined) && (
            <span className="rounded-md bg-surface border border-border px-1.5 py-0.5 text-text">
              {tx("الكمية:", "Qty:")} {String(params.qty ?? params.size)}
            </span>
          )}
          {isOrder && params.sl !== undefined && params.sl !== null && (
            <span className="rounded-md bg-surface border border-border px-1.5 py-0.5 text-down">
              SL {String(params.sl)}
            </span>
          )}
          {isOrder && params.tp !== undefined && params.tp !== null && (
            <span className="rounded-md bg-surface border border-border px-1.5 py-0.5 text-up">
              TP {String(params.tp)}
            </span>
          )}
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] text-down bg-down/10 border border-down/30 rounded-lg px-2 py-1">
          {errorMsg}
        </p>
      )}

      {effectiveStatus === "pending" ? (
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            data-testid="ai-chat-confirm-btn"
            onClick={handleConfirm}
            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg py-1.5 px-2.5 text-[11px] font-semibold text-white transition-colors ${
              isDestructive
                ? "bg-down hover:opacity-90"
                : "bg-accent hover:bg-accent-hover"
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{tx("تأكيد", "Confirm")}</span>
          </button>
          <button
            type="button"
            data-testid="ai-chat-cancel-btn"
            onClick={handleCancel}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-surface hover:bg-surface-3 border border-border text-text py-1.5 px-2.5 text-[11px] font-medium transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>{tx("إلغاء", "Cancel")}</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="ai-chat-confirm-status"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            effectiveStatus === "confirmed"
              ? "bg-up/15 border-up/40 text-up"
              : "bg-surface border-border text-muted"
          }`}
        >
          {effectiveStatus === "confirmed" ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{tx("تم التأكيد والتنفيذ", "Confirmed & executed")}</span>
            </>
          ) : (
            <>
              <XCircle className="w-3.5 h-3.5" />
              <span>{tx("تم الإلغاء", "Cancelled")}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
