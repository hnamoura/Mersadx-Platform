"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import type { Alert, AlertCondition } from "@/lib/store";
import { X, Bell, Trash2, ToggleLeft, ToggleRight, Play, Circle } from "lucide-react";

const CONDITION_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر أعلى من", en: "Price above" },
  priceBelow: { ar: "السعر أقل من", en: "Price below" },
  changeAbove: { ar: "التغيير أعلى من", en: "Change above" },
  changeBelow: { ar: "التغيير أقل من", en: "Change below" },
};

export const AlertsModal: React.FC = () => {
  const {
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

  const [open, setOpen] = React.useState(false);
  const [symbol, setSymbol] = React.useState("");
  const [condition, setCondition] = React.useState<AlertCondition>("priceAbove");
  const [value, setValue] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setOpen(alertsModalOpen);
  }, [alertsModalOpen]);

  React.useEffect(() => {
    if (prefillSymbol) {
      setSymbol(prefillSymbol);
      setPrefillSymbol(null);
      setOpen(true);
    }
  }, [prefillSymbol, setPrefillSymbol]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(value);
    if (!symbol || !num || isNaN(num)) return;
    const alert: Omit<Alert, "id" | "createdAt" | "triggered"> = {
      symbol: symbol.toUpperCase(),
      condition,
      value: num,
      active: true,
    };
    if (editingId) {
      updateAlert(editingId, alert);
      setEditingId(null);
    } else {
      addAlert(alert);
    }
    setSymbol("");
    setValue("");
    setCondition("priceAbove");
    setOpen(false);
    setAlertsModalOpen(false);
    setPrefillSymbol(null);
  };

  const handleEdit = (a: Alert) => {
    setSymbol(a.symbol);
    setCondition(a.condition);
    setValue(String(a.value));
    setEditingId(a.id);
    setOpen(true);
    setAlertsModalOpen(true);
  };

  return (
    <>
      <button
        className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
        onClick={() => setOpen(true)}
        title="تنبيهات / Alerts"
        aria-label="Open alerts"
      >
        <Bell className="w-4 h-4" />
      </button>

      {!open ? null : (
        <div className="fixed inset-0 z-50 flex flex-col" aria-label="Alerts Modal">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { setOpen(false); setAlertsModalOpen(false); }} />

          <div className="relative z-10 flex flex-col h-[90vh] w-full max-w-2xl mx-auto bg-surface border border-border rounded-xl shadow-2xl m-4">
            <header className="h-12 border-b border-border bg-surface/95 backdrop-blur flex items-center justify-between px-4 shrink-0 sticky top-0 z-10">
              <span className="font-bold text-text">تنبيهات / Alerts</span>
              <button
                className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                onClick={() => { setOpen(false); setAlertsModalOpen(false); }}
                title="إغلاق / Close"
                aria-label="Close alerts"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-xs text-muted block mb-1">الرمز / Symbol</label>
                    <input
                      className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                      placeholder="BTCUSDT"
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted block mb-1">الشرط / Condition</label>
                    <select
                      className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                      value={condition}
                      onChange={(e) => setCondition(e.target.value as AlertCondition)}
                    >
                      {Object.entries(CONDITION_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label.ar} / {label.en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted block mb-1">القيمة / Value</label>
                    <input
                      type="number"
                      className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                      placeholder="0"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      className="w-full py-1.5 px-3 rounded bg-accent text-white text-sm font-medium"
                      type="submit"
                    >
                      {editingId ? "تعديل / Edit" : "إضافة / Add"}
                    </button>
                  </div>
                </div>
              </form>

              {alerts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-muted">
                  <Circle className="w-8 h-8 text-border mb-2" />
                  <span>لا توجد تنبيهات / No alerts</span>
                </div>
              ) : (
                <div className="space-y-1">
                  {alerts.map((a) => {
                    const isTriggered = a.triggered;
                    const isActive = a.active;
                    return (
                      <div
                        key={a.id}
                        className={`flex items-center justify-between px-3 py-2 rounded border border-transparent ${isTriggered ? "bg-border/50 border-accent/50" : "hover:bg-surface-2 hover:border-border"}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className={`font-medium text-text truncate ${isTriggered ? "text-accent" : ""}`}>
                              {a.symbol}
                            </span>
                            {isTriggered && (
                              <span className="text-[10px] text-accent bg-accent/10 px-1.5 py-0.5 rounded">
                                تم التفعيل / Triggered
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-xs text-muted">
                            <span>{CONDITION_LABELS[a.condition].ar}</span>
                            <span className="font-mono">{a.value}</span>
                            <span>·</span>
                            <span>{isActive ? "فعال / Active" : "معطل / Inactive"}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                            onClick={() => toggleAlert(a.id)}
                            title={isActive ? "إيقاف / Disable" : "تفعيل / Enable"}
                            aria-label={isActive ? "Disable alert" : "Enable alert"}
                          >
                            {isActive ? <ToggleRight className="w-3 h-3" /> : <ToggleLeft className="w-3 h-3" />}
                          </button>
                          <button
                            className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                            onClick={() => handleEdit(a)}
                            title="تعديل / Edit"
                            aria-label="Edit alert"
                          >
                            <Play className="w-3 h-3" />
                          </button>
                          <button
                            className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-down"
                            onClick={() => removeAlert(a.id)}
                            title="حذف / Delete"
                            aria-label="Delete alert"
                          >
                            <Trash2 className="w-3 h-3" />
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
      )}
    </>
  );
};
