"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import type { Alert, AlertCondition } from "@/lib/store";
import type { AlertPaperRelayConfig } from "@/lib/store-types";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchMarketQuoteSingle } from "@/lib/market-data";
import { isDelayedSymbol } from "@mersadx/shared";
import {
  DEFAULT_PAPER_RELAY_COOLDOWN_SEC,
  DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE,
  MAX_WEBHOOK_PAYLOAD_BYTES,
  WEBHOOK_TEMPLATE_TOKENS,
  renderWebhookPayloadTemplate,
} from "@/lib/trade-relay";
import { X, Trash2, ToggleLeft, ToggleRight, Edit3, Circle, Bell, Webhook, History, Sparkles, Plus, ChevronDown, ChevronUp, Zap } from "lucide-react";

const CONDITION_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر أعلى من", en: "Price above" },
  priceBelow: { ar: "السعر أقل من", en: "Price below" },
  cross: { ar: "اختراق السعر", en: "Crossing" },
  changeAbove: { ar: "التغيير أعلى من", en: "Change above" },
  changeBelow: { ar: "التغيير أقل من", en: "Change below" },
  channelEnter: { ar: "دخول القناة/النطاق", en: "Enter channel / box" },
  channelExit: { ar: "خروج القناة/النطاق", en: "Exit channel / box" },
  drawingTouch: { ar: "ملامسة خط رسم", en: "Drawing line touch" },
  indicatorCross: { ar: "تقاطع مؤشر", en: "Indicator cross" },
  scriptAlert: { ar: "تنبيه سكربت", en: "Script alert" },
};

export const AlertsModal: React.FC = () => {
  const {
    symbol: activeSymbol,
    alerts,
    alertLogs,
    drawings,
    activeIndicators,
    customScripts,
    addAlert,
    removeAlert,
    toggleAlert,
    updateAlert,
    clearAlertLogs,
    alertsModalOpen,
    setAlertsModalOpen,
    prefillSymbol,
    setPrefillSymbol,
    prefillAlertPrice,
    setPrefillAlertPrice,
    prefillDrawingId,
    setPrefillDrawingId,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();

  const [viewTab, setViewTab] = React.useState<"alerts" | "logs">("alerts");
  const [symbol, setSymbol] = React.useState(activeSymbol);
  const [condition, setCondition] = React.useState<AlertCondition>("priceAbove");
  const [value, setValue] = React.useState("");
  const [repeat, setRepeat] = React.useState(false);
  const [webhookUrl, setWebhookUrl] = React.useState("");
  const [selectedDrawingId, setSelectedDrawingId] = React.useState("");
  const [selectedScriptId, setSelectedScriptId] = React.useState("");
  const [selectedIndicatorName, setSelectedIndicatorName] = React.useState("");
  const [indicatorPeriod, setIndicatorPeriod] = React.useState("");
  const [indicatorDirection, setIndicatorDirection] = React.useState<"both" | "up" | "down">("both");
  const [delayedLivePrice, setDelayedLivePrice] = React.useState<number | null>(null);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [notifPerm, setNotifPerm] = React.useState<NotificationPermission | "unsupported">("unsupported");
  const [watchlistWide, setWatchlistWide] = React.useState(false);
  const [customMessage, setCustomMessage] = React.useState("");
  const [expiresAtInput, setExpiresAtInput] = React.useState("");
  const [compoundMode, setCompoundMode] = React.useState<"all" | "any">("all");
  const [extraRules, setExtraRules] = React.useState<Array<{ condition: AlertCondition; value: string }>>([]);
  const [nlInput, setNlInput] = React.useState("");

  // Trade Relay state (Auto Paper Order + Webhook JSON Template)
  const [tradeRelayOpen, setTradeRelayOpen] = React.useState(false);
  const [relayEnabled, setRelayEnabled] = React.useState(false);
  const [relaySide, setRelaySide] = React.useState<"buy" | "sell">("buy");
  const [relaySizingMode, setRelaySizingMode] = React.useState<"fixed_qty" | "risk_pct">("risk_pct");
  const [relayQty, setRelayQty] = React.useState("1");
  const [relayRiskPct, setRelayRiskPct] = React.useState("1");
  const [relaySlPct, setRelaySlPct] = React.useState("");
  const [relayTpPct, setRelayTpPct] = React.useState("");
  const [relayCooldownSec, setRelayCooldownSec] = React.useState(String(DEFAULT_PAPER_RELAY_COOLDOWN_SEC));
  const [webhookTemplate, setWebhookTemplate] = React.useState("");
  const webhookTplRef = React.useRef<HTMLTextAreaElement | null>(null);

  const resetTradeRelayFields = () => {
    setTradeRelayOpen(false);
    setRelayEnabled(false);
    setRelaySide("buy");
    setRelaySizingMode("risk_pct");
    setRelayQty("1");
    setRelayRiskPct("1");
    setRelaySlPct("");
    setRelayTpPct("");
    setRelayCooldownSec(String(DEFAULT_PAPER_RELAY_COOLDOWN_SEC));
    setWebhookTemplate("");
  };

  const insertWebhookToken = (token: string) => {
    const el = webhookTplRef.current;
    if (!el || typeof el.selectionStart !== "number" || typeof el.selectionEnd !== "number") {
      setWebhookTemplate((prev) => (prev ? `${prev}${token}` : DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE));
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setWebhookTemplate((prev) => {
      const base = prev;
      return `${base.slice(0, start)}${token}${base.slice(end)}`;
    });
    window.requestAnimationFrame(() => {
      el.focus();
      const nextPos = start + token.length;
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const applyNaturalLanguageHelper = () => {
    const raw = nlInput.trim();
    if (!raw) return;
    const symMatch = raw.match(/\b([A-Za-z]{2,10}(?:USDT|=X|=F|\.CA)?)\b/);
    if (symMatch?.[1]) {
      const cand = symMatch[1].toUpperCase();
      if (!["ABOVE", "BELOW", "WHEN", "ALERT", "PRICE", "RSI"].includes(cand)) {
        setSymbol(cand.endsWith("USDT") || cand.includes("=") ? cand : `${cand}USDT`);
      }
    }
    const nums = Array.from(raw.matchAll(/(\d+(?:\.\d+)?)\s*(k)?/gi)).map((m) =>
      Number(m[1]) * (m[2] ? 1000 : 1)
    );
    const isBelow = /below|under|drop|dip|أقل|تحت|هبوط/i.test(raw);
    const isCross = /cross|اختراق|تقاطع/i.test(raw);
    setCondition(isCross ? "cross" : isBelow ? "priceBelow" : "priceAbove");
    if (nums[0] && Number.isFinite(nums[0])) {
      setValue(String(nums[0]));
    }
    if (/rsi/i.test(raw) && nums[1]) {
      setExtraRules([{ condition: "indicatorCross", value: String(nums[1]) }]);
      setSelectedIndicatorName("RSI");
    }
    if (/watchlist|كل القائمة|المراقبة/i.test(raw)) {
      setWatchlistWide(true);
    }
  };

  React.useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
  }, [alertsModalOpen]);

  React.useEffect(() => {
    const clean = symbol.trim().toUpperCase();
    if (!alertsModalOpen || !clean || !isDelayedSymbol(clean)) {
      setDelayedLivePrice(null);
      return;
    }
    let active = true;
    void fetchMarketQuoteSingle(clean).then((q) => {
      if (active) setDelayedLivePrice(q?.price ?? null);
    });
    return () => {
      active = false;
    };
  }, [alertsModalOpen, symbol]);

  const livePrice = React.useMemo(() => {
    const clean = symbol.trim().toUpperCase();
    return tickers.find((t) => t.symbol === clean)?.lastPrice ?? delayedLivePrice;
  }, [tickers, symbol, delayedLivePrice]);

  const webhookPreview = React.useMemo(() => {
    const trimmed = webhookTemplate.trim();
    if (!trimmed) return null;
    const samplePrice = livePrice ?? (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 95000);
    return renderWebhookPayloadTemplate(trimmed, {
      ticker: symbol.trim().toUpperCase() || "BTCUSDT",
      close: samplePrice,
      interval: "1h",
      side: relayEnabled ? relaySide : condition === "priceBelow" || condition === "changeBelow" ? "sell" : "buy",
      time: "2026-12-23T12:00:00.000Z",
      alert_name: customMessage.trim() || `${symbol.trim().toUpperCase() || "BTCUSDT"} ${condition}`,
    });
  }, [webhookTemplate, livePrice, value, symbol, relayEnabled, relaySide, condition, customMessage]);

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
    if (prefillAlertPrice !== null && Number.isFinite(prefillAlertPrice)) {
      setValue(String(prefillAlertPrice));
      if (!prefillDrawingId) {
        setCondition(livePrice && prefillAlertPrice < livePrice ? "priceBelow" : "priceAbove");
      }
      setPrefillAlertPrice(null);
      setAlertsModalOpen(true);
    }
  }, [prefillAlertPrice, prefillDrawingId, livePrice, setPrefillAlertPrice, setAlertsModalOpen]);

  React.useEffect(() => {
    if (prefillDrawingId) {
      setSelectedDrawingId(prefillDrawingId);
      setCondition("drawingTouch");
      const found = drawings.find((d) => d.id === prefillDrawingId);
      const pt =
        found && Array.isArray(found.points) && typeof found.points[0] === "object"
          ? found.points[0]
          : null;
      if (pt && Number.isFinite(pt.value)) {
        setValue(String(pt.value));
      }
      setPrefillDrawingId(null);
      setAlertsModalOpen(true);
    }
  }, [prefillDrawingId, drawings, setPrefillDrawingId, setAlertsModalOpen]);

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
    const fallbackNum = condition === "scriptAlert" ? livePrice ?? 0 : Number.NaN;
    const num = value === "" ? fallbackNum : Number(value);
    if (!symbol.trim() || !Number.isFinite(num)) return;
    const compoundList = extraRules
      .map((r) => ({ condition: r.condition, value: Number(r.value) }))
      .filter((r) => Number.isFinite(r.value));
    const parsedQty = Number(relayQty);
    const parsedRiskPct = Number(relayRiskPct);
    const parsedSlPct = relaySlPct.trim() ? Number(relaySlPct) : undefined;
    const parsedTpPct = relayTpPct.trim() ? Number(relayTpPct) : undefined;
    const parsedCooldown = Number(relayCooldownSec);
    const paperRelay: AlertPaperRelayConfig | undefined = relayEnabled
      ? {
          enabled: true,
          side: relaySide,
          sizingMode: relaySizingMode,
          ...(relaySizingMode === "fixed_qty" && Number.isFinite(parsedQty) && parsedQty > 0
            ? { qty: parsedQty }
            : {}),
          ...(relaySizingMode === "risk_pct" && Number.isFinite(parsedRiskPct) && parsedRiskPct > 0
            ? { riskPct: Math.min(25, parsedRiskPct) }
            : {}),
          ...(parsedSlPct !== undefined && Number.isFinite(parsedSlPct) && parsedSlPct > 0 && parsedSlPct < 100
            ? { slPct: parsedSlPct }
            : {}),
          ...(parsedTpPct !== undefined && Number.isFinite(parsedTpPct) && parsedTpPct > 0 && parsedTpPct < 1000
            ? { tpPct: parsedTpPct }
            : {}),
          cooldownSec:
            Number.isFinite(parsedCooldown) && parsedCooldown >= 0
              ? Math.round(parsedCooldown)
              : DEFAULT_PAPER_RELAY_COOLDOWN_SEC,
        }
      : undefined;
    const alert: Omit<Alert, "id" | "createdAt" | "triggered"> = {
      symbol: symbol.trim().toUpperCase(),
      condition,
      value: num,
      repeat,
      webhookUrl: webhookUrl.trim() || undefined,
      webhookPayloadTemplate: webhookTemplate.trim() || undefined,
      paperRelay,
      drawingId:
        (condition === "drawingTouch" || condition === "channelEnter" || condition === "channelExit") && selectedDrawingId
          ? selectedDrawingId
          : undefined,
      scriptId: condition === "scriptAlert" && selectedScriptId ? selectedScriptId : undefined,
      indicatorConfig:
        condition === "indicatorCross" && selectedIndicatorName
          ? {
              indicatorName: selectedIndicatorName,
              direction: indicatorDirection,
              period:
                indicatorPeriod.trim() && Number.isFinite(Number(indicatorPeriod))
                  ? Math.max(2, Math.min(250, Math.round(Number(indicatorPeriod))))
                  : selectedIndicatorName === "RSI"
                    ? 14
                    : 20,
            }
          : undefined,
      rulesJson:
        compoundList.length > 0
          ? {
              mode: compoundMode,
              rules: [{ condition, value: num }, ...compoundList].slice(0, 4),
            }
          : undefined,
      watchlistWide,
      customMessage: customMessage.trim() || undefined,
      expiresAt: expiresAtInput ? new Date(expiresAtInput).getTime() : undefined,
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
    setWebhookUrl("");
    setWatchlistWide(false);
    setCustomMessage("");
    setExpiresAtInput("");
    setSelectedIndicatorName("");
    setIndicatorPeriod("");
    setIndicatorDirection("both");
    setExtraRules([]);
    setNlInput("");
    resetTradeRelayFields();
  };

  const handleEdit = (a: Alert) => {
    setSymbol(a.symbol);
    setCondition(a.condition);
    setValue(String(a.value));
    setRepeat(Boolean(a.repeat));
    setWebhookUrl(a.webhookUrl ?? "");
    setWebhookTemplate(a.webhookPayloadTemplate ?? "");
    if (a.paperRelay) {
      setRelayEnabled(Boolean(a.paperRelay.enabled));
      setRelaySide(a.paperRelay.side === "sell" ? "sell" : "buy");
      setRelaySizingMode(a.paperRelay.sizingMode === "fixed_qty" ? "fixed_qty" : "risk_pct");
      setRelayQty(a.paperRelay.qty !== undefined ? String(a.paperRelay.qty) : "1");
      setRelayRiskPct(a.paperRelay.riskPct !== undefined ? String(a.paperRelay.riskPct) : "1");
      setRelaySlPct(a.paperRelay.slPct !== undefined ? String(a.paperRelay.slPct) : "");
      setRelayTpPct(a.paperRelay.tpPct !== undefined ? String(a.paperRelay.tpPct) : "");
      setRelayCooldownSec(
        a.paperRelay.cooldownSec !== undefined
          ? String(a.paperRelay.cooldownSec)
          : String(DEFAULT_PAPER_RELAY_COOLDOWN_SEC)
      );
    } else {
      setRelayEnabled(false);
      setRelaySide("buy");
      setRelaySizingMode("risk_pct");
      setRelayQty("1");
      setRelayRiskPct("1");
      setRelaySlPct("");
      setRelayTpPct("");
      setRelayCooldownSec(String(DEFAULT_PAPER_RELAY_COOLDOWN_SEC));
    }
    setTradeRelayOpen(Boolean(a.paperRelay?.enabled || a.webhookPayloadTemplate));
    setSelectedDrawingId(a.drawingId ?? "");
    setSelectedScriptId(a.scriptId ?? "");
    setSelectedIndicatorName(a.indicatorConfig?.indicatorName ?? "");
    setIndicatorPeriod(a.indicatorConfig?.period ? String(a.indicatorConfig.period) : "");
    setIndicatorDirection(
      a.indicatorConfig?.direction === "up" || a.indicatorConfig?.direction === "down"
        ? a.indicatorConfig.direction
        : "both"
    );
    setWatchlistWide(Boolean(a.watchlistWide));
    setCustomMessage(a.customMessage ?? "");
    setExpiresAtInput(
      a.expiresAt && Number.isFinite(a.expiresAt)
        ? new Date(a.expiresAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        : ""
    );
    if (a.rulesJson?.rules && a.rulesJson.rules.length > 1) {
      setCompoundMode(a.rulesJson.mode);
      setExtraRules(
        a.rulesJson.rules.slice(1, 4).map((r) => ({
          condition: r.condition,
          value: String(r.value),
        }))
      );
    } else {
      setExtraRules([]);
    }
    setEditingId(a.id);
    setViewTab("alerts");
    setAlertsModalOpen(true);
  };

  if (!alertsModalOpen) return null;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center p-4" aria-label="Alerts Modal">
      <div
        className="absolute inset-0 glass-backdrop"
        onClick={() => setAlertsModalOpen(false)}
      />

      <div className="relative z-10 flex flex-col max-h-[85vh] w-full max-w-2xl glass-floating rounded-2xl overflow-hidden">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="font-bold text-text">{tx("تنبيهات السعر", "Price Alerts")}</span>
            <div className="flex rounded-lg border border-border bg-surface-2 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewTab("alerts")}
                className={`px-2 py-0.5 rounded ${viewTab === "alerts" ? "bg-accent text-white" : "text-muted hover:text-text"}`}
              >
                {tx("التنبيهات", "Alerts")} ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setViewTab("logs")}
                className={`px-2 py-0.5 rounded inline-flex items-center gap-1 ${viewTab === "logs" ? "bg-accent text-white" : "text-muted hover:text-text"}`}
              >
                <History className="w-3 h-3" />
                {tx("السجل", "Logs")} ({alertLogs.length})
              </button>
            </div>
          </div>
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
          {viewTab === "logs" ? (
            alertLogs.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted">
                {tx("لم يُسجّل تفعيل أي تنبيه بعد.", "No triggered alert history recorded yet.")}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={clearAlertLogs}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-down"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{tx("مسح السجل بالكامل", "Clear All Logs")}</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {alertLogs.map((l) => (
                    <div key={l.id} className="px-3 py-2 rounded border border-border bg-surface-2 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-mono font-semibold text-text">
                          {l.symbol} {l.triggerPrice ? `@ ${l.triggerPrice}` : ""}
                        </div>
                        <div className="text-muted text-xs">{l.message}</div>
                      </div>
                      <div className="text-end font-mono text-xs text-muted space-y-1">
                        <div>{new Date(l.triggeredAt).toLocaleString()}</div>
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {l.deliveryChannel && (
                            <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text/80 uppercase">
                              {l.deliveryChannel}
                            </span>
                          )}
                          {l.deliveryStatus && (
                            <span
                              className={`px-1.5 py-0.5 rounded ${
                                l.deliveryStatus === "delivered"
                                  ? "bg-up/15 text-up"
                                  : l.deliveryStatus === "failed"
                                    ? "bg-down/15 text-down"
                                    : "bg-surface border border-border text-muted"
                              }`}
                            >
                              {l.deliveryStatus}
                              {typeof l.retryCount === "number" && l.retryCount > 0 ? ` (#${l.retryCount})` : ""}
                            </span>
                          )}
                          {l.webhookStatus !== null && (
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded ${
                                l.webhookStatus >= 200 && l.webhookStatus < 300
                                  ? "bg-up/15 text-up"
                                  : "bg-down/15 text-down"
                              }`}
                            >
                              HTTP {l.webhookStatus}
                            </span>
                          )}
                        </div>
                        {l.deliveryError && (
                          <div className="text-down truncate max-w-[220px]" title={l.deliveryError}>
                            {l.deliveryError}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          ) : (
            <>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-2/80 px-2.5 py-1.5 text-xs">
            <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
            <input
              type="text"
              value={nlInput}
              onChange={(e) => setNlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyNaturalLanguageHelper();
                }
              }}
              placeholder={tx("مساعد سريع: مثلا \"BTCUSDT فوق 95k و RSI 70\"", "Quick helper: e.g. \"BTC above 95k and RSI 70\"")}
              className="flex-1 min-w-0 bg-transparent text-text outline-none placeholder:text-muted"
            />
            <button
              type="button"
              onClick={applyNaturalLanguageHelper}
              className="px-2 py-0.5 rounded bg-accent/15 text-accent text-xs font-medium hover:bg-accent/25"
            >
              {tx("تعبئة", "Parse")}
            </button>
          </div>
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
                      className={`text-xs font-mono ${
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative">
                <Webhook className="w-3.5 h-3.5 text-muted absolute start-2.5 top-2.5" />
                <input
                  type="url"
                  dir="ltr"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://example.com/webhook (optional HTTPS)"
                  className="w-full py-1.5 ps-8 pe-2 rounded border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent font-mono"
                />
              </div>
              <input
                type="text"
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder={tx("رسالة مخصصة: {{ticker}} عند {{close}}", "Template: {{ticker}} @ {{close}} ({{action}})")}
                className="w-full py-1.5 px-2.5 rounded border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent font-mono"
              />
              <input
                type="datetime-local"
                value={expiresAtInput}
                onChange={(e) => setExpiresAtInput(e.target.value)}
                aria-label={tx("تاريخ الانتهاء (اختياري)", "Expiration time (optional)")}
                title={tx("ينتهي التنبيه تلقائياً بعد هذا الوقت", "Auto-pause alert after this time")}
                className="w-full py-1.5 px-2.5 rounded border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent font-mono"
              />
            </div>

            {extraRules.length > 0 && (
              <div className="rounded-lg border border-border bg-surface-2/60 p-2 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-muted">{tx("شروط مركّبة (حتى 4)", "Compound Conditions (up to 4)")}</span>
                  <select
                    value={compoundMode}
                    onChange={(e) => setCompoundMode(e.target.value as "all" | "any")}
                    className="rounded border border-border bg-surface px-1.5 py-0.5 text-xs font-mono"
                  >
                    <option value="all">{tx("الكل (AND)", "Match ALL (AND)")}</option>
                    <option value="any">{tx("أي شرط (OR)", "Match ANY (OR)")}</option>
                  </select>
                </div>
                {extraRules.map((rule, rIdx) => (
                  <div key={rIdx} className="flex items-center gap-2">
                    <select
                      value={rule.condition}
                      onChange={(e) => {
                        const c = e.target.value as AlertCondition;
                        setExtraRules((prev) => prev.map((x, j) => (j === rIdx ? { ...x, condition: c } : x)));
                      }}
                      className="flex-1 rounded border border-border bg-surface px-2 py-1 text-xs"
                    >
                      {Object.entries(CONDITION_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl[locale]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      value={rule.value}
                      onChange={(e) => {
                        const v = e.target.value;
                        setExtraRules((prev) => prev.map((x, j) => (j === rIdx ? { ...x, value: v } : x)));
                      }}
                      placeholder="Value"
                      className="w-24 rounded border border-border bg-surface px-2 py-1 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setExtraRules((prev) => prev.filter((_, j) => j !== rIdx))}
                      className="text-muted hover:text-down px-1"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={watchlistWide}
                  onChange={(e) => setWatchlistWide(e.target.checked)}
                />
                <span>{tx("تطبيق على كل قائمة المراقبة", "Apply Watchlist-wide")}</span>
              </label>
              {extraRules.length < 3 && (
                <button
                  type="button"
                  onClick={() => setExtraRules((prev) => [...prev, { condition: "priceAbove", value: "" }])}
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  <span>{tx("إضافة شرط مركّب", "Add compound rule")}</span>
                </button>
              )}
            </div>

            {/* Collapsible Trade Relay (Auto Paper Order + Webhook JSON Template Builder) */}
            <div className="rounded-xl border border-border bg-surface-2/50 overflow-hidden">
              <button
                type="button"
                data-testid="trade-relay-toggle"
                onClick={() => setTradeRelayOpen((prev) => !prev)}
                className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Zap className={`w-3.5 h-3.5 ${relayEnabled || webhookTemplate.trim() ? "text-accent" : "text-muted"}`} />
                  <span>{tx("الترحيل التلقائي (أمر ورقي وويب هوك JSON)", "Trade Relay (Auto Paper Order & Webhook JSON)")}</span>
                  {relayEnabled && (
                    <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-mono uppercase">
                      {relaySide}
                    </span>
                  )}
                  {webhookTemplate.trim() && (
                    <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-muted text-[10px] font-mono">
                      JSON
                    </span>
                  )}
                </span>
                {tradeRelayOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-muted" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-muted" />
                )}
              </button>

              {tradeRelayOpen && (
                <div data-testid="trade-relay-panel" className="p-3 pt-2 border-t border-border/70 space-y-3 text-xs">
                  {/* Auto Paper Order section */}
                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-text">
                      <input
                        type="checkbox"
                        checked={relayEnabled}
                        onChange={(e) => setRelayEnabled(e.target.checked)}
                        data-testid="relay-enabled-checkbox"
                      />
                      <span>{tx("تنفيذ أمر تداول ورقي تلقائياً عند التفعيل", "Auto-execute Paper Order on trigger")}</span>
                    </label>

                    {relayEnabled && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                        <label className="space-y-1">
                          <span className="text-muted block">{tx("الاتجاه", "Side")}</span>
                          <select
                            value={relaySide}
                            onChange={(e) => setRelaySide(e.target.value as "buy" | "sell")}
                            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
                          >
                            <option value="buy">{tx("شراء (Buy)", "Buy")}</option>
                            <option value="sell">{tx("بيع (Sell)", "Sell")}</option>
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="text-muted block">{tx("طريقة الحجم", "Sizing Mode")}</span>
                          <select
                            value={relaySizingMode}
                            onChange={(e) => setRelaySizingMode(e.target.value as "fixed_qty" | "risk_pct")}
                            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none focus:border-accent"
                          >
                            <option value="risk_pct">{tx("نسبة مخاطرة %", "Risk %")}</option>
                            <option value="fixed_qty">{tx("كمية ثابتة", "Fixed Qty")}</option>
                          </select>
                        </label>

                        {relaySizingMode === "fixed_qty" ? (
                          <label className="space-y-1">
                            <span className="text-muted block">{tx("الكمية", "Qty")}</span>
                            <input
                              dir="ltr"
                              type="number"
                              min="0"
                              step="any"
                              value={relayQty}
                              onChange={(e) => setRelayQty(e.target.value)}
                              className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono tabular-nums text-text outline-none focus:border-accent"
                            />
                          </label>
                        ) : (
                          <label className="space-y-1">
                            <span className="text-muted block">{tx("المخاطرة (%)", "Risk %")}</span>
                            <input
                              dir="ltr"
                              type="number"
                              min="0.05"
                              max="25"
                              step="0.1"
                              value={relayRiskPct}
                              onChange={(e) => setRelayRiskPct(e.target.value)}
                              className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono tabular-nums text-text outline-none focus:border-accent"
                            />
                          </label>
                        )}

                        <label className="space-y-1">
                          <span className="text-muted block">{tx("وقف الخسارة % (اختياري)", "SL % (optional)")}</span>
                          <input
                            dir="ltr"
                            type="number"
                            min="0.01"
                            max="99"
                            step="0.1"
                            placeholder="e.g. 1.5"
                            value={relaySlPct}
                            onChange={(e) => setRelaySlPct(e.target.value)}
                            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono tabular-nums text-text outline-none focus:border-accent"
                          />
                        </label>

                        <label className="space-y-1">
                          <span className="text-muted block">{tx("جني الأرباح % (اختياري)", "TP % (optional)")}</span>
                          <input
                            dir="ltr"
                            type="number"
                            min="0.01"
                            max="500"
                            step="0.1"
                            placeholder="e.g. 3.0"
                            value={relayTpPct}
                            onChange={(e) => setRelayTpPct(e.target.value)}
                            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono tabular-nums text-text outline-none focus:border-accent"
                          />
                        </label>

                        <label className="space-y-1">
                          <span className="text-muted block">{tx("التهدئة (ثانية)", "Cooldown (s)")}</span>
                          <input
                            dir="ltr"
                            type="number"
                            min="0"
                            step="1"
                            value={relayCooldownSec}
                            onChange={(e) => setRelayCooldownSec(e.target.value)}
                            className="w-full rounded border border-border bg-surface px-2 py-1 text-xs font-mono tabular-nums text-text outline-none focus:border-accent"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Webhook JSON Payload Template Editor */}
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-text">
                        {tx("قالب حمولة Webhook (JSON)", "Webhook JSON Payload Template")}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setWebhookTemplate(DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE)}
                          className="text-[11px] text-accent hover:underline"
                        >
                          {tx("إدراج قالب جاهز", "Load example")}
                        </button>
                        {webhookTemplate && (
                          <button
                            type="button"
                            onClick={() => setWebhookTemplate("")}
                            className="text-[11px] text-muted hover:text-down"
                          >
                            {tx("مسح", "Clear")}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {WEBHOOK_TEMPLATE_TOKENS.map((tok) => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => insertWebhookToken(tok)}
                          dir="ltr"
                          className="px-1.5 py-0.5 rounded border border-border bg-surface text-[11px] font-mono text-accent hover:border-accent hover:bg-accent/10 transition-colors"
                        >
                          {tok}
                        </button>
                      ))}
                    </div>

                    <textarea
                      ref={webhookTplRef}
                      dir="ltr"
                      rows={4}
                      value={webhookTemplate}
                      onChange={(e) => setWebhookTemplate(e.target.value)}
                      data-testid="webhook-template-input"
                      placeholder='{"ticker":"{{ticker}}","side":"{{side}}","price":{{close}},"alert":"{{alert_name}}"}'
                      className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-mono text-text outline-none focus:border-accent resize-y"
                    />

                    {webhookPreview && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            data-testid="webhook-preview-status"
                            className={`px-1.5 py-0.5 rounded font-medium ${
                              webhookPreview.ok
                                ? "bg-up/15 text-up"
                                : "bg-down/15 text-down"
                            }`}
                          >
                            {webhookPreview.ok
                              ? tx("JSON صالح", "Valid JSON")
                              : tx(`خطأ صياغة: ${webhookPreview.error}`, `Syntax error: ${webhookPreview.error}`)}
                          </span>
                          {typeof webhookPreview.byteLength === "number" && (
                            <span
                              dir="ltr"
                              className={`font-mono tabular-nums ${
                                webhookPreview.byteLength > MAX_WEBHOOK_PAYLOAD_BYTES
                                  ? "text-down"
                                  : "text-muted"
                              }`}
                            >
                              {webhookPreview.byteLength} / {MAX_WEBHOOK_PAYLOAD_BYTES} B
                            </span>
                          )}
                        </div>
                        {webhookPreview.ok && (
                          <pre
                            dir="ltr"
                            data-testid="webhook-json-preview"
                            className="rounded-lg border border-border/60 bg-surface p-2 text-[10px] font-mono text-muted overflow-x-auto max-h-28 text-start"
                          >
                            {webhookPreview.raw}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
              {(condition === "drawingTouch" || condition === "channelEnter" || condition === "channelExit") && (
                <select
                  value={selectedDrawingId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedDrawingId(id);
                    const found = drawings.find((d) => d.id === id);
                    const pt = found && Array.isArray(found.points) && typeof found.points[0] === "object" ? found.points[0] : null;
                    if (pt && Number.isFinite(pt.value)) setValue(String(pt.value));
                  }}
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-xs text-text outline-none"
                >
                  <option value="">{tx("اختر رسماً أو قناة على الشارت…", "Pick drawing / channel…")}</option>
                  {drawings.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label || d.tool}
                    </option>
                  ))}
                </select>
              )}
              {condition === "indicatorCross" && (
                <div className="flex flex-wrap gap-2">
                  <select
                    value={selectedIndicatorName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedIndicatorName(val);
                      if (!indicatorPeriod && val) {
                        setIndicatorPeriod(val === "RSI" ? "14" : "20");
                      }
                    }}
                    className="flex-1 min-w-[140px] py-1.5 px-2 rounded border border-border bg-surface-2 text-xs text-text outline-none"
                  >
                    <option value="">{tx("اختر مؤشراً (أو تقاطع السعر)…", "Pick active indicator…")}</option>
                    {activeIndicators.map((ind) => (
                      <option key={ind.id} value={ind.defId.toUpperCase()}>
                        {ind.defId.toUpperCase()} ({ind.panel})
                      </option>
                    ))}
                    <option value="RSI">RSI</option>
                    <option value="MACD">MACD</option>
                    <option value="EMA">EMA</option>
                    <option value="SMA">SMA</option>
                  </select>
                  <input
                    type="number"
                    min={2}
                    max={250}
                    value={indicatorPeriod}
                    onChange={(e) => setIndicatorPeriod(e.target.value)}
                    placeholder={tx("الفترة (14)", "Period (14)")}
                    className="w-24 py-1.5 px-2 rounded border border-border bg-surface-2 text-xs text-text outline-none"
                  />
                  <select
                    value={indicatorDirection}
                    onChange={(e) => setIndicatorDirection(e.target.value as "both" | "up" | "down")}
                    className="w-28 py-1.5 px-2 rounded border border-border bg-surface-2 text-xs text-text outline-none"
                  >
                    <option value="both">{tx("كلا الاتجاهين", "Both")}</option>
                    <option value="up">{tx("تقاطع صعوداً", "Cross Up")}</option>
                    <option value="down">{tx("تقاطع هبوطاً", "Cross Down")}</option>
                  </select>
                </div>
              )}
              {condition === "scriptAlert" && (
                <select
                  value={selectedScriptId}
                  onChange={(e) => setSelectedScriptId(e.target.value)}
                  className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-xs text-text outline-none"
                >
                  <option value="">{tx("اختر سكربت مخصص…", "Pick custom script…")}</option>
                  {customScripts.map((s) => (
                    <option key={s.id} value={s.scriptId || s.id}>
                      {s.title}{s.scriptId ? "" : tx(" (محلي)", " (local)")}
                    </option>
                  ))}
                </select>
              )}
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
                      className="px-2 py-0.5 rounded border border-border bg-surface-2 text-xs font-mono text-muted hover:text-text hover:border-accent"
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
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-accent/50 bg-accent/10 text-xs text-accent hover:bg-accent/20"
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
                          <span className="text-xs text-accent bg-accent/10 px-1.5 py-0.5 rounded">
                            {tx("تم التفعيل", "Triggered")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-muted">
                        <span>{CONDITION_LABELS[a.condition][locale]}</span>
                        <span className="font-mono">{a.value}</span>
                        {a.timeframe && <span className="font-mono">({a.timeframe})</span>}
                        {a.repeat && (
                          <span className="text-xs px-1 rounded bg-surface-2 border border-border text-accent">
                            {tx("متكرر", "Repeat")}
                          </span>
                        )}
                        {a.paperRelay?.enabled && (
                          <span className="text-xs px-1 rounded bg-accent/15 text-accent font-mono uppercase">
                            {tx("ورقي", "Paper")} {a.paperRelay.side}
                          </span>
                        )}
                        {a.webhookPayloadTemplate && (
                          <span className="text-xs px-1 rounded bg-surface-2 border border-border text-muted font-mono">
                            JSON
                          </span>
                        )}
                        <span>·</span>
                        <span>{isActive ? tx("فعال", "Active") : tx("معطل", "Paused")}</span>
                        {a.expiresAt && (
                          <span className="font-mono text-muted">
                            · {tx("ينتهي:", "Exp:")} {new Date(a.expiresAt).toLocaleDateString()}
                          </span>
                        )}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
};
