import type { DrawingTool } from "@/lib/store";

export interface DrawingToolItem {
  tool: DrawingTool;
  ar: string;
  en: string;
  shortcut?: string;
}

export interface DrawingToolCategory {
  id: string;
  ar: string;
  en: string;
  tools: DrawingToolItem[];
}

export const DRAWING_CATEGORIES: DrawingToolCategory[] = [
  {
    id: "lines",
    ar: "خطوط والاتجاه",
    en: "Trend Lines",
    tools: [
      { tool: "trendline", ar: "خط اتجاه", en: "Trend Line", shortcut: "Alt+T" },
      { tool: "horizontal-line", ar: "خط أفقي", en: "Horizontal Line", shortcut: "Alt+H" },
      { tool: "horizontal-ray", ar: "شعاع أفقي", en: "Horizontal Ray", shortcut: "Alt+J" },
      { tool: "vertical-line", ar: "خط عمودي", en: "Vertical Line", shortcut: "Alt+V" },
      { tool: "vertical-ray", ar: "شعاع عمودي", en: "Vertical Ray" },
      { tool: "cross-line", ar: "خط متقاطع", en: "Cross Line", shortcut: "Alt+C" },
      { tool: "extended-line", ar: "خط ممتد", en: "Extended Line" },
      { tool: "info-line", ar: "خط معلومات", en: "Info Line" },
      { tool: "eraser", ar: "ممحاة الرسومات", en: "Eraser", shortcut: "Alt+E" },
      { tool: "spotlight", ar: "مؤشر التركيز", en: "Spotlight Cursor" },
    ],
  },
  {
    id: "channels",
    ar: "قنوات",
    en: "Channels",
    tools: [
      { tool: "parallel-channel", ar: "قناة متوازية", en: "Parallel Channel" },
      { tool: "price-channel", ar: "قناة سعرية", en: "Price Channel" },
      { tool: "regression-channel", ar: "قناة الانحدار", en: "Regression Channel" },
      { tool: "flat-channel", ar: "قمة/قاع مسطح", en: "Flat Top / Bottom" },
      { tool: "disjoint-channel", ar: "قناة منفصلة", en: "Disjoint Channel" },
    ],
  },
  {
    id: "fib-gann",
    ar: "فيبوناتشي وجان",
    en: "Fib & Gann",
    tools: [
      { tool: "fib-retracement", ar: "تصحيح فيبوناتشي", en: "Fib Retracement", shortcut: "Alt+F" },
      { tool: "fib-extension", ar: "امتداد فيبوناتشي", en: "Trend-Based Fib Ext" },
      { tool: "fib-time", ar: "مناطق فيبو الزمنية", en: "Fib Time Zones" },
      { tool: "pitchfork", ar: "شوكة أندروز", en: "Andrews Pitchfork" },
      { tool: "gann-box", ar: "مربع جان", en: "Gann Box" },
      { tool: "gann-star", ar: "نجمة جان", en: "Gann Star" },
      { tool: "anchored-vwap", ar: "VWAP مرسى", en: "Anchored VWAP" },
      { tool: "fixed-vp", ar: "ملف حجم بنطاق ثابت", en: "Fixed Range VP" },
    ],
  },
  {
    id: "elliott-harmonics",
    ar: "موجات إليوت والهارمونيك",
    en: "Elliott & Patterns",
    tools: [
      { tool: "elliott-wave", ar: "موجة دافعة 1-2-3-4-5", en: "Elliott Impulse 12345" },
      { tool: "elliott-abc", ar: "تصحيح A-B-C", en: "Elliott Correction ABC" },
      { tool: "elliott-wxy", ar: "مركبة W-X-Y-X-Z", en: "Elliott Double/Triple Combo" },
      { tool: "xabcd", ar: "نموذج XABCD", en: "XABCD Harmonic" },
      { tool: "abcd", ar: "نموذج ABCD", en: "ABCD Pattern" },
      { tool: "head-shoulders", ar: "الرأس والكتفين", en: "Head & Shoulders" },
    ],
  },
  {
    id: "shapes",
    ar: "أشكال وفرشاة",
    en: "Shapes & Brush",
    tools: [
      { tool: "rectangle", ar: "مستطيل", en: "Rectangle", shortcut: "Alt+Shift+R" },
      { tool: "circle", ar: "دائرة", en: "Circle" },
      { tool: "ellipse", ar: "شكل بيضاوي", en: "Ellipse" },
      { tool: "triangle", ar: "مثلث", en: "Triangle" },
      { tool: "rotated-rect", ar: "مستطيل مائل", en: "Rotated Rectangle" },
      { tool: "polyline", ar: "مسار متعدد النقاط", en: "Polyline Path" },
      { tool: "arc", ar: "قوس", en: "Arc" },
      { tool: "brush", ar: "فرشاة", en: "Brush" },
      { tool: "highlighter", ar: "قلم تحديد", en: "Highlighter" },
    ],
  },
  {
    id: "forecast",
    ar: "توقع وقياس ونص",
    en: "Forecast & Measure",
    tools: [
      { tool: "long-short", ar: "صفقة شراء / بيع", en: "Long / Short Position" },
      { tool: "price-range", ar: "مسطرة السعر", en: "Price Range", shortcut: "Alt+Shift+M" },
      { tool: "date-range", ar: "نطاق زمني", en: "Date Range" },
      { tool: "date-price-range", ar: "قياس السعر والزمن", en: "Date & Price Range" },
      { tool: "bars-pattern", ar: "نمط الشموع (نسخ)", en: "Bars Pattern" },
      { tool: "ghost-feed", ar: "تغذية شبحية", en: "Ghost Feed" },
      { tool: "text", ar: "نص", en: "Text" },
      { tool: "callout", ar: "وسم تعليق", en: "Callout" },
      { tool: "pin", ar: "دبوس شارت", en: "Chart Pin" },
      { tool: "emoji", ar: "رمز تعبيري", en: "Emoji Badge" },
      { tool: "table-note", ar: "بطاقة جدول", en: "Table Note" },
      { tool: "image-overlay", ar: "ملصق صورة", en: "Image Overlay" },
    ],
  },
];

export const ALL_DRAWING_ITEMS: DrawingToolItem[] = DRAWING_CATEGORIES.flatMap((c) => c.tools);

export function getDrawingToolMeta(tool: DrawingTool): DrawingToolItem {
  return (
    ALL_DRAWING_ITEMS.find((t) => t.tool === tool) ?? {
      tool,
      ar: tool,
      en: tool,
    }
  );
}
