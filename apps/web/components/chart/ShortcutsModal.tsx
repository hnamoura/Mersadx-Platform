"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { X, Keyboard } from "lucide-react";

const SHORTCUT_ITEMS: Array<{ keys: string; ar: string; en: string }> = [
  { keys: "/", ar: "فتح نافذة المؤشرات", en: "Open Indicators Modal" },
  { keys: "Ctrl + K", ar: "البحث السريع ولوحة الأوامر (>)", en: "Symbol Search & Command Palette (>)" },
  { keys: "Alt (Hold)", ar: "عجلة أدوات الرسم السريعة", en: "Radial Tool Wheel" },
  { keys: "Alt + T", ar: "أداة خط الاتجاه", en: "Trendline Tool" },
  { keys: "Alt + H", ar: "أداة الخط الأفقي", en: "Horizontal Line Tool" },
  { keys: "Alt + J", ar: "أداة الشعاع الأفقي", en: "Horizontal Ray Tool" },
  { keys: "Alt + V", ar: "أداة الخط العمودي", en: "Vertical Line Tool" },
  { keys: "Alt + F", ar: "تصحيح فيبوناتشي", en: "Fibonacci Retracement" },
  { keys: "Alt + Shift + R", ar: "أداة المستطيل", en: "Rectangle Tool" },
  { keys: "Alt + A", ar: "إضافة تنبيه سعر", en: "Open Price Alerts" },
  { keys: "Alt + L / Alt + P", ar: "تبديل المقياس اللوغاريتمي / النسبة %", en: "Toggle Log / Percent Scale" },
  { keys: "Alt + I", ar: "عكس محور السعر عمودياً", en: "Invert Price Scale" },
  { keys: "Alt + W", ar: "إضافة الرمز لقائمة المراقبة", en: "Add Symbol to Watchlist" },
  { keys: "Alt + S", ar: "حفظ صورة الرسم البياني", en: "Export Chart Snapshot" },
  { keys: "Alt + G", ar: "الانتقال إلى تاريخ محدد", en: "Go to Date" },
  { keys: "Just Type", ar: "كتابة رمز للبحث أو رقم للإطار الزمني", en: "Type Symbol or Timeframe" },
  { keys: "Ctrl + Alt + H", ar: "إخفاء / إظهار الرسومات", en: "Hide / Show All Drawings" },
  { keys: "Ctrl + Z / Y", ar: "تراجع / إعادة الرسم", en: "Undo / Redo Drawing" },
  { keys: "Delete", ar: "حذف الرسم المحدد", en: "Delete Selected Drawing" },
  { keys: "Ctrl + Enter", ar: "تشغيل السكربت في المحرر", en: "Run Script in Editor" },
  { keys: "↑ / ↓", ar: "التنقل في قائمة المراقبة", en: "Navigate Watchlist" },
  { keys: "?", ar: "عرض قائمة الاختصارات", en: "Show Keyboard Shortcuts" },
  { keys: "Esc", ar: "إلغاء الأداة وإغلاق النوافذ", en: "Cancel Tool & Close Modals" },
];

export const ShortcutsModal: React.FC = () => {
  const { shortcutsModalOpen, setShortcutsModalOpen } = useChartStore();
  const { tx } = useLocale();

  if (!shortcutsModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        className="absolute inset-0 glass-backdrop"
        onClick={() => setShortcutsModalOpen(false)}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl glass-floating text-text overflow-hidden">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Keyboard className="w-4 h-4 text-accent" />
            <span>{tx("اختصارات لوحة المفاتيح", "Keyboard Shortcuts")}</span>
          </div>
          <button
            onClick={() => setShortcutsModalOpen(false)}
            className="w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="p-4 divide-y divide-border/60 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.keys} className="py-2 flex items-center justify-between text-xs gap-4">
              <span className="text-text">{tx(item.ar, item.en)}</span>
              <kbd className="px-2 py-0.5 rounded border border-border bg-surface-2 font-mono text-xs text-accent shrink-0">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
