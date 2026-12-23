"use client";

import * as React from "react";
import { Pencil, Plus, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { AssetIcon } from "@/components/ui/AssetIcon";
import type { Alert, AlertCondition } from "@/lib/store";

const CONDITION_SHORT_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر >", en: "Price >" },
  priceBelow: { ar: "السعر <", en: "Price <" },
  cross: { ar: "اختراق", en: "Cross" },
  changeAbove: { ar: "التغيير >", en: "Change >" },
  changeBelow: { ar: "التغيير <", en: "Change <" },
  channelEnter: { ar: "دخول القناة", en: "Enter Channel" },
  channelExit: { ar: "خروج القناة", en: "Exit Channel" },
  drawingTouch: { ar: "ملامسة خط", en: "Drawing Touch" },
  indicatorCross: { ar: "تقاطع مؤشر", en: "Indicator Cross" },
  scriptAlert: { ar: "تنبيه سكربت", en: "Script Alert" },
};

interface AlertsRailTabProps {
  alerts: Alert[];
  setSymbol: (sym: string) => void;
  setAlertsModalOpen: (open: boolean) => void;
  setPrefillAlertPrice: (price: number | null) => void;
  toggleAlert: (id: string) => void;
  removeAlert: (id: string) => void;
  onCloseMobile?: () => void;
}

export const AlertsRailTab: React.FC<AlertsRailTabProps> = ({
  alerts,
  setSymbol,
  setAlertsModalOpen,
  setPrefillAlertPrice,
  toggleAlert,
  removeAlert,
  onCloseMobile,
}) => {
  const { locale, tx } = useLocale();
  const [alertsFilter, setAlertsFilter] = React.useState<
    "all" | "active" | "triggered" | "paused"
  >("all");

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-xs font-semibold text-muted">{tx("التنبيهات", "Alerts")}</span>
        <div className="flex items-center gap-1">
          {alerts.some((a) => a.triggered) && (
            <button
              type="button"
              onClick={() => {
                for (const a of alerts) {
                  if (a.triggered) removeAlert(a.id);
                }
              }}
              className="px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-down"
              title={tx("مسح المفعّلة", "Clear triggered")}
            >
              {tx("مسح", "Clear")}
            </button>
          )}
          <button
            onClick={() => setAlertsModalOpen(true)}
            className="w-7 h-7 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
            title={tx("تنبيه جديد", "New Alert")}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {alerts.length > 0 && (
        <div className="flex items-center gap-1 mb-2 px-1">
          {(
            [
              { id: "all", ar: "الكل", en: "All" },
              { id: "active", ar: "نشط", en: "Active" },
              { id: "triggered", ar: "مفعّل", en: "Triggered" },
              { id: "paused", ar: "متوقف", en: "Paused" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setAlertsFilter(f.id)}
              className={`flex-1 py-1 rounded border text-xs transition-colors ${
                alertsFilter === f.id
                  ? "border-accent bg-accent/15 text-accent font-semibold"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
            >
              {tx(f.ar, f.en)}
            </button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto space-y-1">
        {(() => {
          const filteredAlerts = alerts.filter((a) => {
            if (alertsFilter === "active") return a.active && !a.triggered;
            if (alertsFilter === "triggered") return Boolean(a.triggered);
            if (alertsFilter === "paused") return !a.active && !a.triggered;
            return true;
          });
          if (filteredAlerts.length === 0) {
            return (
              <div className="py-8 text-center text-xs text-muted space-y-2">
                <div>
                  {alerts.length === 0
                    ? tx("لا توجد تنبيهات", "No alerts")
                    : tx("لا توجد تنبيهات مطابقة لهذا الفلتر", "No alerts match this filter")}
                </div>
                {alerts.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setAlertsModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tx("إنشاء تنبيه", "Create Alert")}</span>
                  </button>
                )}
              </div>
            );
          }
          return filteredAlerts.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between p-2 rounded-lg glass-surface text-xs gap-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  setSymbol(a.symbol);
                  onCloseMobile?.();
                }}
                className="flex items-center gap-2 min-w-0 text-start hover:text-accent transition-colors"
                title={tx("انتقال للرمز", "Jump to symbol")}
              >
                <AssetIcon symbol={a.symbol} size={18} />
                <span className="min-w-0">
                  <span className="block font-mono text-text font-semibold truncate">{a.symbol}</span>
                  <span className="block text-xs text-muted">
                    {CONDITION_SHORT_LABELS[a.condition][locale]} <span dir="ltr">{a.value}</span>
                  </span>
                  {a.expiresAt && (
                    <span dir="ltr" className="block text-xs text-muted font-mono">
                      ⏳ {new Date(a.expiresAt).toLocaleDateString()}
                    </span>
                  )}
                </span>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSymbol(a.symbol);
                    setPrefillAlertPrice(a.value);
                    setAlertsModalOpen(true);
                  }}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-accent"
                  title={tx("تعديل السعر / نسخ", "Edit / Duplicate")}
                  aria-label={tx("تعديل", "Edit")}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => toggleAlert(a.id)}
                  className={`min-h-7 px-2 py-0.5 rounded text-xs ${
                    a.triggered
                      ? "bg-accent/20 text-accent"
                      : a.active
                        ? "bg-up/15 text-up"
                        : "bg-surface text-muted"
                  }`}
                >
                  {a.triggered ? tx("مفعّل", "Triggered") : a.active ? tx("نشط", "On") : tx("متوقف", "Off")}
                </button>
                <button
                  onClick={() => removeAlert(a.id)}
                  className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                  aria-label={tx("حذف", "Delete")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ));
        })()}
      </div>
    </div>
  );
};
