"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import type { Alert, AlertCondition } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { X, Trash2, ToggleLeft, ToggleRight, Edit3, Circle, Bell } from "lucide-react";

const CONDITION_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر أعلى من", en: "Price above" },
  priceBelow: { ar: "السعر أقل من", en: "Price below" },
  cross: { ar: "اختراق السعر", en: "Crossing" },
  changeAbove: { ar: "التغيير أعلى من", en: "Change above" },
  changeBelow: { ar: "التغيير أقل من", en: "Change below" },
};

export const AlertsModal: React.FC = () => {
  const {
    symbol: activeSymbol,
    alerts,
    addAlert,
    removeAlert,
    toggleAlert,
    updateAlert,
    alertsModalOpen,
    setAlertsModalOpen,
    prefillSymbol,
    setPrefillSymbol,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();

  const [symbol, setSymbol] = React.useState(activeSymbol);
  const [condition, setCondition] = React.useState<AlertCondition>("priceAbove");
  const [value, setValue] = React.useState("");
  const [repeat, setRepeat] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [notifPerm, setNotifPerm] = React.useState<NotificationPermission | "unsupported">("unsupported");

  React.useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
  }, [alertsModalOpen]);

  const livePrice = React.useMemo(() => {
    const clean = symbol.trim().toUpperCase();
    return tickers.find((t) => t.symbol === clean)?.lastPrice ?? null;
  }, [tickers, symbol]);

  const numericVal = Number(value);
  const pctAway =
    livePrice && Number.isFinite(numericVal) && value !== "" &&
    (condition === "priceAbove" || condition === "priceBelow" || condition === "cross")
      ? ((numericVal - livePrice) / livePrice) * 100
      : null;

  React.useEffect(() => {
    if (prefillSymbol) {
      setSymbol(prefillSymbol);
      setPrefillSymbol(null);
      setAlertsModalOpen(true);
    }
  }, [prefillSymbol, setPrefillSymbol, setAlertsModalOpen]);

  React.useEffect(() => {
    if (alertsModalOpen && !editingId && !prefillSymbol) {
      setSymbol(activeSymbol);
    }
    if (!alertsModalOpen && editingId) {
      setEditingId(null);
      setValue("");
      setCondition("priceAbove");
      setRepeat(false);
    }
  }, [alertsModalOpen, editingId, prefillSymbol, activeSymbol]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(value);
    if (!symbol.trim() || !Number.isFinite(num) || value === "") return;
    const alert: Omit<Alert, "id" | "createdAt" | "triggered"> = {
      symbol: symbol.trim().toUpperCase(),
      condition,
      value: num,
      repeat,
      active: true,
    };
    if (editingId) {
      updateAlert(editingId, alert);
      setEditingId(null);
    } else {
      addAlert(alert);
    }
    setSymbol(activeSymbol);
    setValue("");
    setCondition("priceAbove");
    setRepeat(false);
  };

  const handleEdit = (a: Alert) => {
    setSymbol(a.symbol);
    setCondition(a.condition);
    setValue(String(a.value));
    setRepeat(Boolean(a.repeat));
    setEditingId(a.id);
    setAlertsModalOpen(true);
  };

  if (!alertsModalOpen) return null;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center p-4" aria-label="Alerts Modal">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={() => setAlertsModalOpen(false)}
      />

      <div className="relative z-10 flex flex-col max-h-[85vh] w-full max-w-2xl bg-surface border border-border rounded-xl shadow-2xl overflow-hidden">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
          <span className="font-bold text-text">{tx("تنبيهات السعر", "Price Alerts")}</span>
          <button
            className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            onClick={() => setAlertsModalOpen(false)}
            title={tx("إغلاق", "Close")}
            aria-label="Close alerts"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="text-xs text-muted block mb-1">{tx("الرمز", "Symbol")}</label>
                <input
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  placeholder="BTCUSDT"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs text-muted block mb-1">{tx("الشرط", "Condition")}</label>
                <select
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as AlertCondition)}
                >
                  {Object.entries(CONDITION_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label[locale]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-muted">{tx("القيمة", "Value")}</label>
                  {pctAway !== null && (
                    <span
                      className={`text-[10px] font-mono ${
                        pctAway >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {pctAway >= 0 ? "+" : ""}
                      {pctAway.toFixed(2)}%
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  placeholder={livePrice ? String(livePrice) : "95000"}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <button
                  className="w-full py-1.5 px-3 rounded bg-accent text-white text-sm font-medium hover:bg-accent-hover transition-colors"
                  type="submit"
                >
                  {editingId ? tx("حفظ", "Save") : tx("إضافة", "Add")}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={repeat}
                  onChange={(e) => setRepeat(e.target.checked)}
                />
                <span>{tx("تكرار التنبيه عند تحقق الشرط مجدداً", "Repeat alert every time condition crosses")}</span>
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {livePrice &&
                  [-2, -1, 1, 2].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        const target = Number((livePrice * (1 + pct / 100)).toPrecision(6));
                        setValue(String(target));
                        setCondition(pct > 0 ? "priceAbove" : "priceBelow");
                      }}
                      className="px-2 py-0.5 rounded border border-border bg-surface-2 text-[11px] font-mono text-muted hover:text-text hover:border-accent"
                    >
                      {pct > 0 ? `+${pct}%` : `${pct}%`}
                    </button>
                  ))}
                {notifPerm === "default" && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await Notification.requestPermission();
                      setNotifPerm(res);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-accent/50 bg-accent/10 text-[11px] text-accent hover:bg-accent/20"
                  >
                    <Bell className="w-3 h-3" />
                    <span>{tx("تفعيل إشعارات المتصفح", "Enable Push")}</span>
                  </button>
                )}
              </div>
            </div>
          </form>

          {alerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted">
              <Circle className="w-8 h-8 text-border mb-2" />
              <span>{tx("لا توجد تنبيهات", "No alerts yet")}</span>
            </div>
          ) : (
            <div className="space-y-1">
              {alerts.map((a) => {
                const isTriggered = a.triggered;
                const isActive = a.active;
                return (
                  <div
                    key={a.id}
                    className={`flex items-center justify-between px-3 py-2 rounded border ${
                      isTriggered
                        ? "bg-accent/10 border-accent/50"
                        : "border-transparent hover:bg-surface-2 hover:border-border"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`font-medium font-mono truncate ${
                            isTriggered ? "text-accent" : "text-text"
                          }`}
                        >
                          {a.symbol}
                        </span>
                        {isTriggered && (
                          <span className="text-[10px] text-accent bg-accent/10 px-1.5 py-0.5 rounded">
                            {tx("تم التفعيل", "Triggered")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-muted">
                        <span>{CONDITION_LABELS[a.condition][locale]}</span>
                        <span className="font-mono">{a.value}</span>
                        {a.timeframe && <span className="font-mono">({a.timeframe})</span>}
                        {a.repeat && (
                          <span className="text-[10px] px-1 rounded bg-surface-2 border border-border text-accent">
                            {tx("متكرر", "Repeat")}
                          </span>
                        )}
                        <span>·</span>
                        <span>{isActive ? tx("فعال", "Active") : tx("معطل", "Paused")}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                        onClick={() => toggleAlert(a.id)}
                        title={isActive ? tx("إيقاف", "Pause") : tx("تفعيل", "Resume")}
                        aria-label={isActive ? "Disable alert" : "Enable alert"}
                      >
                        {isActive ? (
                          <ToggleRight className="w-3.5 h-3.5 text-up" />
                        ) : (
                          <ToggleLeft className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                        onClick={() => handleEdit(a)}
                        title={tx("تعديل", "Edit")}
                        aria-label="Edit alert"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        className="w-7 h-7 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-down"
                        onClick={() => removeAlert(a.id)}
                        title={tx("حذف", "Delete")}
                        aria-label="Delete alert"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
