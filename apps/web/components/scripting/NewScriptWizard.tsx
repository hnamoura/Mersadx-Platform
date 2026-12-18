"use client";

import * as React from "react";
import { X, Sparkles, ArrowLeft, ArrowRight, Check, Code2 } from "lucide-react";
import { useLocale } from "@/lib/locale";
import type { ScriptLanguage } from "@/lib/scripting/engine";
import {
  WIZARD_TEMPLATES,
  generateWizardScript,
  getDefaultWizardConfig,
  type WizardConfig,
  type WizardScriptKind,
  type WizardTemplateId,
} from "@/lib/scripting/wizard-templates";

interface NewScriptWizardProps {
  open: boolean;
  initialLanguage?: ScriptLanguage;
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    language: ScriptLanguage;
    kind: WizardScriptKind;
    overlay: boolean;
    source: string;
  }) => void;
}

export function NewScriptWizard({
  open,
  initialLanguage = "mersadscript",
  onClose,
  onCreate,
}: NewScriptWizardProps) {
  const { locale, tx } = useLocale();
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [cfg, setCfg] = React.useState<WizardConfig>(() => getDefaultWizardConfig(initialLanguage));

  React.useEffect(() => {
    if (open) {
      setStep(1);
      setCfg(getDefaultWizardConfig(initialLanguage));
    }
  }, [open, initialLanguage]);

  const activeTemplate = React.useMemo(
    () => WIZARD_TEMPLATES.find((t) => t.id === cfg.templateId) ?? WIZARD_TEMPLATES[0],
    [cfg.templateId]
  );

  const previewSource = React.useMemo(() => generateWizardScript(cfg), [cfg]);

  if (!open) return null;

  const selectTemplate = (id: WizardTemplateId) => {
    const tpl = WIZARD_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setCfg((prev) => ({
      ...prev,
      templateId: id,
      overlay: prev.kind === "tool" ? true : tpl.defaultOverlay,
      title:
        prev.title === "" || WIZARD_TEMPLATES.some((x) => x.titleEn === prev.title || x.titleAr === prev.title)
          ? locale === "ar"
            ? tpl.titleAr
            : tpl.titleEn
          : prev.title,
      paramA: tpl.defaultParamA,
      paramB: tpl.defaultParamB,
      paramC: tpl.defaultParamC,
    }));
  };

  const handleFinish = () => {
    onCreate({
      title: cfg.title.trim() || (locale === "ar" ? activeTemplate.titleAr : activeTemplate.titleEn),
      language: cfg.language,
      kind: cfg.kind,
      overlay: cfg.kind === "tool" ? true : cfg.overlay,
      source: previewSource,
    });
    onClose();
  };

  const steps = [
    { num: 1 as const, ar: "1. الأساسيات", en: "1. Basics" },
    { num: 2 as const, ar: "2. المنطق", en: "2. Logic" },
    { num: 3 as const, ar: "3. الإشارات والمعاينة", en: "3. Signals & Review" },
  ];

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx("معالج إنشاء سكربت جديد في 3 خطوات", "New Script in 3 Steps Wizard")}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-xl border border-border bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent" />
            <div>
              <h2 className="text-sm font-bold text-text">
                {tx("سكربت جديد في 3 خطوات", "New Script in 3 Steps")}
              </h2>
              <p className="text-[11px] text-muted">
                {tx(
                  "اختر النوع، المنطق، والإشارات ليتم توليد كود MersadScript جاهز للتشغيل",
                  "Pick type, logic, and signals to generate ready-to-run MersadScript code"
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx("إغلاق", "Close")}
            className="w-7 h-7 rounded-lg border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-3 gap-1 px-4 py-2.5 border-b border-border bg-surface/60">
          {steps.map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? "bg-accent text-white"
                    : done
                      ? "bg-accent/15 text-accent border border-accent/30"
                      : "bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {done && <Check className="w-3 h-3 shrink-0" />}
                <span className="truncate">{tx(s.ar, s.en)}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-muted mb-1 font-medium">
                  {tx("اسم السكربت", "Script Title")}
                </label>
                <input
                  type="text"
                  value={cfg.title}
                  onChange={(e) => setCfg((p) => ({ ...p, title: e.target.value }))}
                  placeholder={tx("مثال: تقاطع الزخم الذكي", "e.g. Smart Momentum Cross")}
                  className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text outline-none focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-muted mb-1.5 font-medium">
                    {tx("نوع السكربت", "Script Kind")}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "indicator", ar: "مؤشر", en: "Indicator" },
                        { id: "strategy", ar: "استراتيجية", en: "Strategy" },
                        { id: "tool", ar: "أداة", en: "Tool" },
                      ] as const
                    ).map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() =>
                          setCfg((p) => ({
                            ...p,
                            kind: k.id,
                            overlay: k.id === "tool" ? true : p.overlay,
                          }))
                        }
                        className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                          cfg.kind === k.id
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {tx(k.ar, k.en)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-muted mb-1.5 font-medium">
                    {tx("اللغة", "Language")}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "mersadscript", label: "MersadScript" },
                        { id: "js_wasm", label: "JS Sandbox" },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setCfg((p) => ({ ...p, language: l.id }))}
                        className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors ${
                          cfg.language === l.id
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-border bg-surface-2 text-muted hover:text-text"
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-muted mb-1.5 font-medium">
                  {tx("مكان العرض على الشارت", "Chart Placement")}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCfg((p) => ({ ...p, overlay: true }))}
                    className={`p-2.5 rounded-lg border text-start transition-colors ${
                      cfg.overlay || cfg.kind === "tool"
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    <div className="font-semibold">{tx("فوق الشموع (Overlay)", "Price Overlay")}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {tx("مناسب للمتوسطات والقنوات والاختراقات", "Best for EMAs, bands, and breakouts")}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={cfg.kind === "tool"}
                    onClick={() => setCfg((p) => ({ ...p, overlay: false }))}
                    className={`p-2.5 rounded-lg border text-start transition-colors disabled:opacity-40 ${
                      !cfg.overlay && cfg.kind !== "tool"
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    <div className="font-semibold">{tx("لوحة سفلية منفصلة", "Separate Pane")}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {tx("مناسب لـ RSI و MACD والحجم", "Best for RSI, MACD, and Volume")}
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {WIZARD_TEMPLATES.map((tpl) => {
                  const selected = cfg.templateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => selectTemplate(tpl.id)}
                      className={`p-3 rounded-lg border text-start transition-colors ${
                        selected
                          ? "border-accent bg-accent/15"
                          : "border-border bg-surface-2 hover:border-accent/50"
                      }`}
                    >
                      <div className={`font-semibold text-xs ${selected ? "text-accent" : "text-text"}`}>
                        {tx(tpl.titleAr, tpl.titleEn)}
                      </div>
                      <p className="text-[11px] text-muted mt-1 leading-relaxed">
                        {tx(tpl.descAr, tpl.descEn)}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-border bg-surface-2/60 p-3 space-y-2">
                <div className="font-semibold text-text">
                  {tx("إعدادات القالب", "Template Parameters")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block">
                    <span className="text-[11px] text-muted block mb-1">
                      {tx(activeTemplate.paramALabelAr, activeTemplate.paramALabelEn)}
                    </span>
                    <input
                      type="number"
                      value={cfg.paramA}
                      onChange={(e) => setCfg((p) => ({ ...p, paramA: Number(e.target.value) }))}
                      className="w-full rounded border border-border bg-surface px-2 py-1.5 text-xs text-text font-mono outline-none focus:border-accent"
                    />
                  </label>
                  {activeTemplate.paramBLabelEn && (
                    <label className="block">
                      <span className="text-[11px] text-muted block mb-1">
                        {tx(activeTemplate.paramBLabelAr ?? "", activeTemplate.paramBLabelEn)}
                      </span>
                      <input
                        type="number"
                        step={activeTemplate.id === "bb-breakout" || activeTemplate.id === "volume-spike" ? "0.1" : "1"}
                        value={cfg.paramB}
                        onChange={(e) => setCfg((p) => ({ ...p, paramB: Number(e.target.value) }))}
                        className="w-full rounded border border-border bg-surface px-2 py-1.5 text-xs text-text font-mono outline-none focus:border-accent"
                      />
                    </label>
                  )}
                  {activeTemplate.paramCLabelEn && (
                    <label className="block">
                      <span className="text-[11px] text-muted block mb-1">
                        {tx(activeTemplate.paramCLabelAr ?? "", activeTemplate.paramCLabelEn)}
                      </span>
                      <input
                        type="number"
                        value={cfg.paramC}
                        onChange={(e) => setCfg((p) => ({ ...p, paramC: Number(e.target.value) }))}
                        className="w-full rounded border border-border bg-surface px-2 py-1.5 text-xs text-text font-mono outline-none focus:border-accent"
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-start gap-2 p-2.5 rounded-lg border border-border bg-surface-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.includeMarkers}
                    onChange={(e) => setCfg((p) => ({ ...p, includeMarkers: e.target.checked }))}
                    className="mt-0.5 accent-accent"
                  />
                  <div>
                    <div className="font-medium text-text">{tx("أسهم وإشارات على الشارت", "Chart Entry Markers")}</div>
                    <div className="text-[11px] text-muted">{tx("رسم ▲ / ▼ عند تحقق الشرط", "Plot ▲ / ▼ on signal bars")}</div>
                  </div>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg border border-border bg-surface-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.includeAlerts}
                    onChange={(e) => setCfg((p) => ({ ...p, includeAlerts: e.target.checked }))}
                    className="mt-0.5 accent-accent"
                  />
                  <div>
                    <div className="font-medium text-text">{tx("تنبيهات قابلة للمسح (Alerts)", "Alerts & Screener Triggers")}</div>
                    <div className="text-[11px] text-muted">{tx("مطلوبة للتشغيل في فاحص MersadScript والتنبيهات", "Required for Screener & Webhook alerts")}</div>
                  </div>
                </label>

                {activeTemplate.supportsLevels && cfg.language === "mersadscript" && (
                  <label className="flex items-start gap-2 p-2.5 rounded-lg border border-border bg-surface-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfg.includeLevels}
                      onChange={(e) => setCfg((p) => ({ ...p, includeLevels: e.target.checked }))}
                      className="mt-0.5 accent-accent"
                    />
                    <div>
                      <div className="font-medium text-text">{tx("خطوط المستويات المرجعية", "Reference Levels")}</div>
                      <div className="text-[11px] text-muted">{tx("إضافة خطوط متقطعة للمستويات المهمة", "Add dashed threshold lines")}</div>
                    </div>
                  </label>
                )}

                {cfg.language === "mersadscript" && (
                  <label className="flex items-start gap-2 p-2.5 rounded-lg border border-border bg-surface-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cfg.includeScreenerNote}
                      onChange={(e) => setCfg((p) => ({ ...p, includeScreenerNote: e.target.checked }))}
                      className="mt-0.5 accent-accent"
                    />
                    <div>
                      <div className="font-medium text-text">{tx("إضافة تعليق تعريفي", "Header Comment")}</div>
                      <div className="text-[11px] text-muted">{tx("توثيق متوافق مع الفاحص", "Adds Screener-ready header note")}</div>
                    </div>
                  </label>
                )}
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-muted mb-1 font-medium">
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{tx("معاينة الكود المُولَّد", "Generated Code Preview")}</span>
                </div>
                <pre
                  dir="ltr"
                  className="w-full max-h-56 overflow-auto rounded-lg border border-border bg-black/50 p-3 font-mono text-[11px] text-text/90 leading-relaxed"
                >
                  {previewSource}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-surface-2">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-muted hover:text-text"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                <span>{tx("السابق", "Back")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-muted hover:text-text"
              >
                {tx("إلغاء", "Cancel")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
              >
                <span>{tx("التالي", "Next")}</span>
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx("إنشاء السكربت", "Create Script")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
