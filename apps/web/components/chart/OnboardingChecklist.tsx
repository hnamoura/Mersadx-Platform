"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Check, ChevronDown, ChevronUp, Sparkles, X } from "lucide-react";

interface OnboardingChecklistProps {
  onAIAnalysis?: () => void;
}

export const OnboardingChecklist: React.FC<OnboardingChecklistProps> = ({ onAIAnalysis }) => {
  const {
    symbol,
    activeIndicators,
    customScripts,
    drawings,
    replayMode,
    setReplayMode,
    alerts,
    aiAnalysis,
    setSymbolSearchOpen,
    setIndicatorsModalOpen,
    setSelectedTool,
    setAlertsModalOpen,
    onboardingDismissed,
    setOnboardingDismissed,
    onboardingStepsDone,
    markOnboardingStep,
    lockTerminalRails,
  } = useChartStore();
  const { dir, tx } = useLocale();
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    if (symbol !== "BTCUSDT") markOnboardingStep("change-symbol");
  }, [symbol, markOnboardingStep]);

  React.useEffect(() => {
    if (activeIndicators.length > 0 || customScripts.length > 0) markOnboardingStep("add-indicator");
  }, [activeIndicators.length, customScripts.length, markOnboardingStep]);

  React.useEffect(() => {
    if (drawings.length > 0) markOnboardingStep("draw-line");
  }, [drawings.length, markOnboardingStep]);

  React.useEffect(() => {
    if (replayMode) markOnboardingStep("try-replay");
  }, [replayMode, markOnboardingStep]);

  React.useEffect(() => {
    if (alerts.length > 0) markOnboardingStep("set-alert");
  }, [alerts.length, markOnboardingStep]);

  React.useEffect(() => {
    if (aiAnalysis) markOnboardingStep("explore-ai");
  }, [aiAnalysis, markOnboardingStep]);

  if (onboardingDismissed) return null;

  const steps = [
    {
      id: "change-symbol",
      ar: "تغيير الرمز (Ctrl+K)",
      en: "Change symbol",
      done: onboardingStepsDone.includes("change-symbol") || symbol !== "BTCUSDT",
      action: () => {
        markOnboardingStep("change-symbol");
        setSymbolSearchOpen(true);
      },
    },
    {
      id: "add-indicator",
      ar: "إضافة مؤشر فني (/)",
      en: "Add an indicator",
      done: onboardingStepsDone.includes("add-indicator") || activeIndicators.length > 0 || customScripts.length > 0,
      action: () => {
        markOnboardingStep("add-indicator");
        setIndicatorsModalOpen(true);
      },
    },
    {
      id: "draw-line",
      ar: "رسم خط اتجاه (Alt+T)",
      en: "Draw a trendline",
      done: onboardingStepsDone.includes("draw-line") || drawings.length > 0,
      action: () => {
        markOnboardingStep("draw-line");
        setSelectedTool("trendline");
      },
    },
    {
      id: "try-replay",
      ar: "تجربة إعادة الشموع",
      en: "Try Bar Replay",
      done: onboardingStepsDone.includes("try-replay") || replayMode,
      action: () => {
        markOnboardingStep("try-replay");
        setReplayMode(true);
      },
    },
    {
      id: "set-alert",
      ar: "إنشاء تنبيه سعر (Alt+A)",
      en: "Set a price alert",
      done: onboardingStepsDone.includes("set-alert") || alerts.length > 0,
      action: () => {
        markOnboardingStep("set-alert");
        setAlertsModalOpen(true);
      },
    },
    {
      id: "explore-ai",
      ar: "استكشاف تحليل الذكاء الاصطناعي",
      en: "Explore Chart AI",
      done: onboardingStepsDone.includes("explore-ai") || Boolean(aiAnalysis),
      action: () => {
        markOnboardingStep("explore-ai");
        onAIAnalysis?.();
      },
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);

  const anchorClass = lockTerminalRails || dir === "ltr" ? "left-14" : "right-14";

  return (
    <div
      dir={dir}
      data-testid="onboarding-checklist"
      className={`fixed bottom-12 ${anchorClass} z-30 w-64 rounded-xl glass-floating text-xs overflow-hidden hidden md:block`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-surface-2/70 border-b border-border/70">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="font-semibold text-text truncate">
            {tx("دليل البداية السريع", "Quick Start Guide")}
          </span>
          <span className="font-mono text-[11px] text-accent shrink-0">
            {completedCount}/{steps.length}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="w-6 h-6 rounded flex items-center justify-center text-muted hover:text-text"
            aria-label={collapsed ? tx("توسيع الدليل", "Expand checklist") : tx("طي الدليل", "Collapse checklist")}
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setOnboardingDismissed(true)}
            className="w-6 h-6 rounded flex items-center justify-center text-muted hover:text-down"
            aria-label={tx("إخفاء دليل البداية", "Dismiss onboarding checklist")}
            title={tx("إخفاء للأبد", "Dismiss")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="h-1 w-full bg-surface-2">
        <div
          className="h-full bg-accent transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {!collapsed && (
        <div className="p-2 space-y-1">
          {steps.map((step, idx) => (
            <button
              key={step.id}
              type="button"
              onClick={step.action}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-start transition-colors ${
                step.done
                  ? "bg-up/10 text-text"
                  : "hover:bg-surface-2 text-muted hover:text-text"
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-mono shrink-0 ${
                  step.done
                    ? "border-up bg-up text-white"
                    : "border-border bg-surface text-muted"
                }`}
              >
                {step.done ? <Check className="w-2.5 h-2.5" /> : idx + 1}
              </span>
              <span className={`truncate ${step.done ? "line-through opacity-75" : "font-medium"}`}>
                {tx(step.ar, step.en)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
