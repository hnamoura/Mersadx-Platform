"use client";

import * as React from "react";
import { create } from "zustand";
import { ChevronLeft, ChevronRight, Compass, X } from "lucide-react";
import { animateGhostCursorToAnchor } from "@/lib/ai-chat/action-bus";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";

export type TourId = "orderflow" | "scripting" | "ai_autodraw" | "journal_edge";

export interface WalkthroughStep {
  anchor: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
}

export interface WalkthroughDefinition {
  id: TourId;
  nameAr: string;
  nameEn: string;
  steps: WalkthroughStep[];
}

export const WALKTHROUGH_TOURS: Record<TourId, WalkthroughDefinition> = {
  orderflow: {
    id: "orderflow",
    nameAr: "تدفق الأوامر والسيولة",
    nameEn: "Orderflow & Liquidity",
    steps: [
      {
        anchor: "topbar-indicators-btn",
        titleAr: "إضافة مؤشرات تدفق الأوامر",
        titleEn: "Add Orderflow Indicators",
        bodyAr: "افتح نافذة المؤشرات لتفعيل Footprint أو Volume Bubbles فوق الشموع مباشرة.",
        bodyEn: "Open the Indicators modal to enable Footprint or Volume Bubbles directly on the chart.",
      },
      {
        anchor: "topbar-symbol-btn",
        titleAr: "تبديل الأزواج النشطة",
        titleEn: "Switch Active Symbol",
        bodyAr: "تدعم مؤشرات السيولة العميقة أزواج الكريبتو اللحظية. بدّل الرمز من هنا أو باختصار Ctrl+K.",
        bodyEn: "Live orderflow tools shine on crypto pairs. Switch symbols here or with Ctrl+K.",
      },
      {
        anchor: "right-rail-tab-watchlist",
        titleAr: "مراقبة السيولة من الشريط الجانبي",
        titleEn: "Monitor Markets in Right Rail",
        bodyAr: "استعرض قائمة المراقبة والأخبار والتنبيهات من الشريط الجانبي دون مغادرة الشارت.",
        bodyEn: "Monitor watchlist, news, and alerts from the right rail without leaving the chart.",
      },
    ],
  },
  scripting: {
    id: "scripting",
    nameAr: "محرر السكربت والإصلاح التلقائي",
    nameEn: "Script Editor & Auto-Repair",
    steps: [
      {
        anchor: "topbar-script-editor-btn",
        titleAr: "فتح محرر السكربت",
        titleEn: "Open Script Editor",
        bodyAr: "انقر هنا لفتح محرر MersadScript وPro JS (WASM) لبناء مؤشراتك واستراتيجياتك.",
        bodyEn: "Click here to open the MersadScript & Pro JS (WASM) editor for custom indicators.",
      },
      {
        anchor: "script-lang-mersadscript",
        titleAr: "اختيار لغة السكربت",
        titleEn: "Choose Script Language",
        bodyAr: "ابدأ بـ MersadScript السريعة أو حوّل إلى Pro JS (WASM) للمنطق البرمجي المتقدم.",
        bodyEn: "Start with concise MersadScript or switch to Pro JS (WASM) for advanced logic.",
      },
      {
        anchor: "script-auto-repair-btn",
        titleAr: "الإصلاح التلقائي للأخطاء",
        titleEn: "One-Click Auto-Repair",
        bodyAr: "عند ظهور أي خطأ صياغة، استخدم زر الإصلاح التلقائي لتصحيحه فوراً مع إمكانية التراجع.",
        bodyEn: "When syntax errors appear, use Auto-Repair to fix them instantly with undo support.",
      },
      {
        anchor: "script-run-btn",
        titleAr: "التشغيل والإضافة للشارت",
        titleEn: "Run & Attach to Chart",
        bodyAr: "شغّل السكربت لمعاينة النتائج ثم أضفه مباشرة إلى الشارت النشط.",
        bodyEn: "Run the script to verify output, then attach it directly to your active chart.",
      },
    ],
  },
  ai_autodraw: {
    id: "ai_autodraw",
    nameAr: "الذكاء بـ 15 مدرسة والرسم التلقائي",
    nameEn: "15-School AI & Auto-Draw",
    steps: [
      {
        anchor: "topbar-ai-btn",
        titleAr: "فتح محلل مرصاد الذكي",
        titleEn: "Open AI Inspector",
        bodyAr: "يحلل المحرك المحلي 15 مدرسة فنية مع توافق جماعي وسيناريوهين تعليميين.",
        bodyEn: "The local engine analyzes 15 technical schools with consensus voting and 2 educational scenarios.",
      },
      {
        anchor: "ai-auto-draw-btn",
        titleAr: "الرسم التلقائي للمستويات",
        titleEn: "Auto-Draw Key Levels",
        bodyAr: "اضغط هنا لإسقاط مناطق الدعم والمقاومة والسيولة كرسومات قابلة للتعديل على الشارت.",
        bodyEn: "Click here to plot support, resistance, and liquidity zones as editable chart drawings.",
      },
      {
        anchor: "drawing-rail-visibility-btn",
        titleAr: "إظهار أو إخفاء الرسومات",
        titleEn: "Toggle Drawing Visibility",
        bodyAr: "تحكم في عرض الرسومات التلقائية واليدوية بضغطة واحدة لصفاء الرؤية.",
        bodyEn: "Hide or reveal AI and manual drawings in one click to keep your chart clean.",
      },
    ],
  },
  journal_edge: {
    id: "journal_edge",
    nameAr: "إحصاءات الميزة ومحاكاة What-If",
    nameEn: "Edge Stats & What-If",
    steps: [
      {
        anchor: "topbar-alerts-btn",
        titleAr: "التنبيهات قبل التنفيذ",
        titleEn: "Price Alerts Before Entry",
        bodyAr: "أنشئ تنبيهات سعرية دقيقة للتخطيط المسبق؛ المساعد يطلب تأكيدك دائماً قبل الحفظ.",
        bodyEn: "Plan entries with price alerts; the copilot always asks for confirmation before saving.",
      },
      {
        anchor: "right-rail-tab-ai",
        titleAr: "ربط التحليل بسجل التداول",
        titleEn: "Connect Analysis to Journal",
        bodyAr: "تابع توافق المدارس مع أداء صفقاتك المسجلة في صفحة /journal.",
        bodyEn: "Pair multi-school analysis with your logged performance on /journal.",
      },
      {
        anchor: "ai-chat-fab",
        titleAr: "مدرب العادات الفوري",
        titleEn: "Instant Habit Coach",
        bodyAr: "اسأل المساعد في أي وقت: «راجع أدائي» لتحصل على ملخص مضغوط بدون إرسال صفقاتك الخام.",
        bodyEn: "Ask the copilot anytime: \"review my journal edge\" for a compact summary without leaking raw trades.",
      },
    ],
  },
};

interface WalkthroughStoreState {
  activeTourId: TourId | null;
  stepIndex: number;
  startTour: (id: TourId) => void;
  nextStep: () => void;
  prevStep: () => void;
  stopTour: () => void;
}

export const useWalkthroughStore = create<WalkthroughStoreState>((set, get) => ({
  activeTourId: null,
  stepIndex: 0,
  startTour: (id) => {
    if (!WALKTHROUGH_TOURS[id]) return;
    set({ activeTourId: id, stepIndex: 0 });
  },
  nextStep: () => {
    const { activeTourId, stepIndex } = get();
    if (!activeTourId) return;
    const total = WALKTHROUGH_TOURS[activeTourId].steps.length;
    if (stepIndex + 1 >= total) {
      set({ activeTourId: null, stepIndex: 0 });
      useAIChatStore.getState().resetGhostCursor();
      return;
    }
    set({ stepIndex: stepIndex + 1 });
  },
  prevStep: () => {
    const { stepIndex } = get();
    if (stepIndex <= 0) return;
    set({ stepIndex: stepIndex - 1 });
  },
  stopTour: () => {
    set({ activeTourId: null, stepIndex: 0 });
    useAIChatStore.getState().resetGhostCursor();
  },
}));

export function resolveTourId(raw: unknown): TourId {
  const key = String(raw ?? "").trim().toLowerCase();
  if (key.includes("script") || key.includes("code") || key.includes("pine")) {
    return "scripting";
  }
  if (key.includes("draw") || key.includes("school") || key.includes("ai")) {
    return "ai_autodraw";
  }
  if (key.includes("journal") || key.includes("edge") || key.includes("what")) {
    return "journal_edge";
  }
  return "orderflow";
}

export const WalkthroughTour: React.FC<{ locale: "ar" | "en" }> = ({ locale }) => {
  const activeTourId = useWalkthroughStore((s) => s.activeTourId);
  const stepIndex = useWalkthroughStore((s) => s.stepIndex);
  const nextStep = useWalkthroughStore((s) => s.nextStep);
  const prevStep = useWalkthroughStore((s) => s.prevStep);
  const stopTour = useWalkthroughStore((s) => s.stopTour);

  const tx = React.useCallback((ar: string, en: string) => (locale === "ar" ? ar : en), [locale]);
  const dir = locale === "ar" ? "rtl" : "ltr";

  const tour = activeTourId ? WALKTHROUGH_TOURS[activeTourId] : null;
  const step = tour ? tour.steps[stepIndex] : null;

  // Glide AgentGhostCursor to the active step's data-testid anchor
  React.useEffect(() => {
    if (!step) return;
    const label = tx(step.titleAr, step.titleEn);
    let cancelled = false;
    void animateGhostCursorToAnchor(step.anchor, label, {
      executionMode: "guided",
      glideMs: 360,
      clickMs: 120,
    }).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [step, tx]);

  // Escape exits the tour cleanly
  React.useEffect(() => {
    if (!activeTourId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        stopTour();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTourId, stopTour]);

  if (!tour || !step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= tour.steps.length - 1;
  const PrevIcon = locale === "ar" ? ChevronRight : ChevronLeft;
  const NextIcon = locale === "ar" ? ChevronLeft : ChevronRight;

  return (
    <aside
      dir={dir}
      role="region"
      aria-live="polite"
      aria-label={tx(tour.nameAr, tour.nameEn)}
      data-testid="ai-walkthrough-tour"
      className="fixed start-4 bottom-20 z-[125] w-[min(92vw,340px)] rounded-2xl bg-surface border border-accent shadow-2xl p-3.5 text-xs space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/40 text-accent flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-mono text-muted">
              {tx(tour.nameAr, tour.nameEn)} · {stepIndex + 1}/{tour.steps.length}
            </p>
            <h3 className="font-semibold text-text leading-snug truncate">
              {tx(step.titleAr, step.titleEn)}
            </h3>
          </div>
        </div>
        <button
          type="button"
          data-testid="tour-skip-btn"
          onClick={stopTour}
          aria-label={tx("إنهاء الجولة", "Skip tour")}
          className="w-6 h-6 rounded-lg bg-surface-2 border border-border text-muted hover:text-text flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-[11px] text-muted leading-relaxed">
        {tx(step.bodyAr, step.bodyEn)}
      </p>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          data-testid="tour-back-btn"
          onClick={prevStep}
          disabled={isFirst}
          className="inline-flex items-center gap-1 rounded-lg bg-surface-2 hover:bg-surface-3 border border-border px-2.5 py-1.5 text-[11px] text-text disabled:opacity-40 transition-colors"
        >
          <PrevIcon className="w-3.5 h-3.5" />
          <span>{tx("السابق", "Back")}</span>
        </button>

        <button
          type="button"
          onClick={stopTour}
          className="text-[11px] text-muted hover:text-text px-2 py-1 transition-colors"
        >
          {tx("إنهاء", "Skip")}
        </button>

        <button
          type="button"
          data-testid="tour-next-btn"
          onClick={nextStep}
          className="inline-flex items-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-white px-3 py-1.5 text-[11px] font-semibold transition-colors"
        >
          <span>{isLast ? tx("إنهاء", "Done") : tx("التالي", "Next")}</span>
          {!isLast && <NextIcon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </aside>
  );
};
