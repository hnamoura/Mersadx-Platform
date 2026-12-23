"use client";

import * as React from "react";
import { X, Star } from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  EMOTION_TAG_OPTIONS,
  MISTAKE_TAG_OPTIONS,
  SETUP_TAG_OPTIONS,
  type JournalMetadata,
  type JournalTagOption,
  type JournalTradeEntry,
} from "@/lib/trade-journal";
import type { ManualTradeInput } from "@/lib/stores/journal-store";

function toDatetimeLocalValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function MultiTagPicker({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: readonly JournalTagOption[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  const { locale } = useLocale();
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onToggle(opt.value)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                active ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
              }`}
            >
              {locale === "ar" ? opt.labelAr : opt.labelEn}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface JournalTradeFormModalProps {
  open: boolean;
  editingEntry: JournalTradeEntry | null;
  onClose: () => void;
  onCreateManual: (input: ManualTradeInput) => void;
  onUpdateManual: (id: string, patch: Partial<ManualTradeInput>) => void;
  onUpdatePaperMeta: (paperOrderId: string, patch: Partial<JournalMetadata>) => void;
}

export const JournalTradeFormModal: React.FC<JournalTradeFormModalProps> = ({
  open,
  editingEntry,
  onClose,
  onCreateManual,
  onUpdateManual,
  onUpdatePaperMeta,
}) => {
  const { tx } = useLocale();
  const isPaperEdit = editingEntry?.source === "paper";
  const isCreate = !editingEntry;

  const [symbol, setSymbol] = React.useState("BTCUSDT");
  const [side, setSide] = React.useState<"buy" | "sell">("buy");
  const [qty, setQty] = React.useState("1");
  const [entryPrice, setEntryPrice] = React.useState("");
  const [exitPrice, setExitPrice] = React.useState("");
  const [sl, setSl] = React.useState("");
  const [tp, setTp] = React.useState("");
  const [realizedPnl, setRealizedPnl] = React.useState("");
  const [openedAt, setOpenedAt] = React.useState("");
  const [closedAt, setClosedAt] = React.useState("");
  const [setupTags, setSetupTags] = React.useState<string[]>([]);
  const [emotionTags, setEmotionTags] = React.useState<string[]>([]);
  const [mistakeTags, setMistakeTags] = React.useState<string[]>([]);
  const [notes, setNotes] = React.useState("");
  const [rating, setRating] = React.useState<1 | 2 | 3 | 4 | 5 | undefined>(undefined);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingEntry) {
      setSymbol(editingEntry.symbol);
      setSide(editingEntry.side);
      setQty(String(editingEntry.qty));
      setEntryPrice(String(editingEntry.entryPrice));
      setExitPrice(String(editingEntry.exitPrice));
      setSl(editingEntry.sl ? String(editingEntry.sl) : "");
      setTp(editingEntry.tp ? String(editingEntry.tp) : "");
      setRealizedPnl(String(editingEntry.realizedPnl));
      setOpenedAt(toDatetimeLocalValue(editingEntry.openedAt));
      setClosedAt(toDatetimeLocalValue(editingEntry.closedAt));
      setSetupTags([...editingEntry.setupTags]);
      setEmotionTags([...editingEntry.emotionTags]);
      setMistakeTags([...editingEntry.mistakeTags]);
      setNotes(editingEntry.notes ?? "");
      setRating(editingEntry.rating);
    } else {
      const now = Date.now();
      setSymbol("BTCUSDT");
      setSide("buy");
      setQty("1");
      setEntryPrice("");
      setExitPrice("");
      setSl("");
      setTp("");
      setRealizedPnl("");
      setOpenedAt(toDatetimeLocalValue(now - 3600_000));
      setClosedAt(toDatetimeLocalValue(now));
      setSetupTags([]);
      setEmotionTags([]);
      setMistakeTags([]);
      setNotes("");
      setRating(undefined);
    }
  }, [open, editingEntry]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleTag = (list: string[], setter: (next: string[]) => void, value: string) => {
    setter(list.includes(value) ? list.filter((t) => t !== value) : [...list, value]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isPaperEdit && editingEntry?.paperOrderId) {
      onUpdatePaperMeta(editingEntry.paperOrderId, {
        setupTags,
        emotionTags,
        mistakeTags,
        notes: notes.trim(),
        rating,
      });
      onClose();
      return;
    }

    const cleanSymbol = symbol.trim().toUpperCase();
    const numQty = Number(qty);
    const numEntry = Number(entryPrice);
    const numExit = Number(exitPrice);
    const numSl = sl.trim() ? Number(sl) : undefined;
    const numTp = tp.trim() ? Number(tp) : undefined;

    if (!cleanSymbol) {
      setError(tx("أدخل رمز الأداة المالية.", "Enter a valid symbol."));
      return;
    }
    if (!Number.isFinite(numQty) || numQty <= 0) {
      setError(tx("أدخل كمية أكبر من الصفر.", "Quantity must be greater than zero."));
      return;
    }
    if (!Number.isFinite(numEntry) || numEntry <= 0 || !Number.isFinite(numExit) || numExit <= 0) {
      setError(tx("أدخل سعر دخول وخروج صالحين.", "Enter valid entry and exit prices."));
      return;
    }

    const computedPnl =
      (side === "buy" ? numExit - numEntry : numEntry - numExit) * numQty;
    const finalPnl =
      realizedPnl.trim() !== "" && Number.isFinite(Number(realizedPnl))
        ? Number(realizedPnl)
        : Number(computedPnl.toFixed(2));

    let rMultiple: number | undefined;
    if (numSl && Number.isFinite(numSl) && numSl > 0 && Math.abs(numEntry - numSl) > 0) {
      const unitMove = side === "buy" ? numExit - numEntry : numEntry - numExit;
      rMultiple = Number((unitMove / Math.abs(numEntry - numSl)).toFixed(2));
    }

    const openedTs = openedAt ? Date.parse(openedAt) : Date.now() - 3600_000;
    const closedTs = closedAt ? Date.parse(closedAt) : Date.now();

    const payload: ManualTradeInput = {
      symbol: cleanSymbol,
      side,
      qty: numQty,
      entryPrice: numEntry,
      exitPrice: numExit,
      sl: numSl && numSl > 0 ? numSl : undefined,
      tp: numTp && numTp > 0 ? numTp : undefined,
      realizedPnl: finalPnl,
      rMultiple,
      openedAt: Number.isFinite(openedTs) ? openedTs : Date.now() - 3600_000,
      closedAt: Number.isFinite(closedTs) ? closedTs : Date.now(),
      closeReason: "manual",
      setupTags,
      emotionTags,
      mistakeTags,
      notes: notes.trim(),
      rating,
    };

    if (isCreate) {
      onCreateManual(payload);
    } else if (editingEntry) {
      onUpdateManual(editingEntry.id, payload);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={
        isCreate
          ? tx("تسجيل صفقة يدوية", "Log Manual Trade")
          : tx("تعديل بيانات الصفقة", "Edit Trade Metadata")
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl glass-floating p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-text">
            {isCreate
              ? tx("تسجيل صفقة يدوية جديدة", "Log Manual Trade")
              : isPaperEdit
              ? tx(`مراجعة صفقة تجريبية — ${editingEntry?.symbol}`, `Review Paper Trade — ${editingEntry?.symbol}`)
              : tx(`تعديل صفقة يدوية — ${editingEntry?.symbol}`, `Edit Manual Trade — ${editingEntry?.symbol}`)}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx("إغلاق", "Close")}
            className="p-1.5 rounded-lg glass-chip text-muted hover:text-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isPaperEdit && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("الرمز", "Symbol")}</span>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="BTCUSDT"
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono text-text outline-none"
                  />
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] text-muted block">{tx("الاتجاه", "Side")}</span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setSide("buy")}
                      className={`py-1.5 rounded-lg text-xs font-semibold border ${
                        side === "buy"
                          ? "bg-up text-white border-up"
                          : "glass-chip text-muted hover:text-text"
                      }`}
                    >
                      {tx("شراء", "Long")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSide("sell")}
                      className={`py-1.5 rounded-lg text-xs font-semibold border ${
                        side === "sell"
                          ? "bg-down text-white border-down"
                          : "glass-chip text-muted hover:text-text"
                      }`}
                    >
                      {tx("بيع", "Short")}
                    </button>
                  </div>
                </div>

                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("الكمية", "Qty")}</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("سعر الدخول", "Entry")}</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    required
                    value={entryPrice}
                    onChange={(e) => setEntryPrice(e.target.value)}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("سعر الخروج", "Exit")}</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    required
                    value={exitPrice}
                    onChange={(e) => setExitPrice(e.target.value)}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">SL ({tx("اختياري", "opt")})</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={sl}
                    onChange={(e) => setSl(e.target.value)}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">TP ({tx("اختياري", "opt")})</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={tp}
                    onChange={(e) => setTp(e.target.value)}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("الربح/الخسارة $ (تلقائي إذا فارغ)", "Realized PnL $ (auto)")}</span>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={realizedPnl}
                    onChange={(e) => setRealizedPnl(e.target.value)}
                    placeholder={tx("يُحسب تلقائياً", "Auto")}
                    className="w-full rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("وقت الفتح", "Opened At")}</span>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={openedAt}
                    onChange={(e) => setOpenedAt(e.target.value)}
                    className="w-full rounded-lg glass-input px-2 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted">{tx("وقت الإغلاق", "Closed At")}</span>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={closedAt}
                    onChange={(e) => setClosedAt(e.target.value)}
                    className="w-full rounded-lg glass-input px-2 py-1.5 text-xs font-mono tabular-nums text-text outline-none"
                  />
                </label>
              </div>
            </>
          )}

          <MultiTagPicker
            label={tx("وسوم الإعداد (Setup)", "Setup Tags")}
            options={SETUP_TAG_OPTIONS}
            selected={setupTags}
            onToggle={(v) => toggleTag(setupTags, setSetupTags, v)}
          />
          <MultiTagPicker
            label={tx("الحالة النفسية (Emotion)", "Emotion Tags")}
            options={EMOTION_TAG_OPTIONS}
            selected={emotionTags}
            onToggle={(v) => toggleTag(emotionTags, setEmotionTags, v)}
          />
          <MultiTagPicker
            label={tx("الأخطاء (Mistake)", "Mistake Tags")}
            options={MISTAKE_TAG_OPTIONS}
            selected={mistakeTags}
            onToggle={(v) => toggleTag(mistakeTags, setMistakeTags, v)}
          />

          {/* Execution Rating */}
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted block">
              {tx("تقييم جودة التنفيذ", "Execution Rating")}
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = (rating ?? 0) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`${star} / 5`}
                    onClick={() => setRating(rating === star ? undefined : (star as 1 | 2 | 3 | 4 | 5))}
                    className="p-1 rounded hover:bg-white/[0.06]"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        active ? "text-amber-400 fill-amber-400" : "text-muted"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted">{tx("الملاحظات والدروس المستفادة", "Journal Notes & Lessons")}</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tx("اشرح سبب الدخول، الإدارة، وما الذي ستكرره أو تتجنبه...", "Describe entry thesis, management, and key takeaway...")}
              className="w-full rounded-lg glass-input px-3 py-2 text-xs text-text outline-none resize-none"
            />
          </label>

          {error && (
            <div role="alert" className="rounded-lg border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg glass-chip text-xs font-medium text-muted hover:text-text"
            >
              {tx("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              data-testid="journal-modal-submit"
              className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90"
            >
              {isCreate ? tx("حفظ الصفقة", "Save Trade") : tx("حفظ التعديلات", "Save Changes")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
