"use client";

import * as React from "react";
import Link from "next/link";
import {
  Plus,
  Download,
  BookOpen,
  Pencil,
  Trash2,
  X,
  Star,
  LineChart,
} from "lucide-react";
import { formatAssetPrice } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { useJournalStore } from "@/lib/stores/journal-store";
import {
  EMOTION_TAG_OPTIONS,
  MISTAKE_TAG_OPTIONS,
  SETUP_TAG_OPTIONS,
  buildDeterministicHabitCoach,
  computeJournalAnalytics,
  formatJournalCsv,
  getTagLabel,
  projectJournalEntries,
  toLocalDateKey,
  type JournalMetadata,
  type JournalTradeEntry,
} from "@/lib/trade-journal";
import { MonthlyPnlHeatmap } from "@/components/journal/MonthlyPnlHeatmap";
import { JournalAnalyticsCards } from "@/components/journal/JournalAnalyticsCards";
import { HabitCoachPanel } from "@/components/journal/HabitCoachPanel";
import { JournalTradeFormModal } from "@/components/journal/JournalTradeFormModal";
import { AssetIcon } from "@/components/ui/AssetIcon";

export interface JournalFullViewProps {
  /** Optional initial calendar year/month for deterministic testing. */
  initialYear?: number;
  initialMonth?: number;
}

export const JournalFullView: React.FC<JournalFullViewProps> = ({
  initialYear,
  initialMonth,
}) => {
  const { locale, tx, dir } = useLocale();
  const { paperOrders, updatePaperOrder } = useChartStore();
  const hydrated = useJournalStore((s) => s.hydrated);
  const manualEntries = useJournalStore((s) => s.manualEntries);
  const overridesByOrderId = useJournalStore((s) => s.overridesByOrderId);
  const hydrateFromStorage = useJournalStore((s) => s.hydrateFromStorage);
  const addManualEntry = useJournalStore((s) => s.addManualEntry);
  const updateManualEntry = useJournalStore((s) => s.updateManualEntry);
  const deleteManualEntry = useJournalStore((s) => s.deleteManualEntry);
  const setOrderOverride = useJournalStore((s) => s.setOrderOverride);

  // SSR-safe localStorage hydration
  React.useEffect(() => {
    if (!hydrated) hydrateFromStorage();
  }, [hydrated, hydrateFromStorage]);

  const [symbolFilter, setSymbolFilter] = React.useState("all");
  const [outcomeFilter, setOutcomeFilter] = React.useState<"all" | "wins" | "losses">("all");
  const [setupFilter, setSetupFilter] = React.useState("all");
  const [emotionFilter, setEmotionFilter] = React.useState("all");
  const [mistakeFilter, setMistakeFilter] = React.useState("all");
  const [selectedDateKey, setSelectedDateKey] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingEntry, setEditingEntry] = React.useState<JournalTradeEntry | null>(null);

  const allEntries = React.useMemo(
    () => projectJournalEntries(paperOrders, manualEntries, overridesByOrderId),
    [paperOrders, manualEntries, overridesByOrderId]
  );

  const availableSymbols = React.useMemo(
    () => Array.from(new Set(allEntries.map((e) => e.symbol))).sort(),
    [allEntries]
  );

  const filteredEntries = React.useMemo(() => {
    return allEntries.filter((e) => {
      if (symbolFilter !== "all" && e.symbol !== symbolFilter) return false;
      if (outcomeFilter === "wins" && e.realizedPnl <= 0) return false;
      if (outcomeFilter === "losses" && e.realizedPnl >= 0) return false;
      if (setupFilter !== "all" && !e.setupTags.includes(setupFilter)) return false;
      if (emotionFilter !== "all" && !e.emotionTags.includes(emotionFilter)) return false;
      if (mistakeFilter !== "all" && !e.mistakeTags.includes(mistakeFilter)) return false;
      if (selectedDateKey && toLocalDateKey(e.closedAt) !== selectedDateKey) return false;
      return true;
    });
  }, [
    allEntries,
    symbolFilter,
    outcomeFilter,
    setupFilter,
    emotionFilter,
    mistakeFilter,
    selectedDateKey,
  ]);

  const analytics = React.useMemo(() => computeJournalAnalytics(filteredEntries), [filteredEntries]);
  const coachInsights = React.useMemo(
    () => buildDeterministicHabitCoach(filteredEntries),
    [filteredEntries]
  );

  const hasActiveFilters =
    symbolFilter !== "all" ||
    outcomeFilter !== "all" ||
    setupFilter !== "all" ||
    emotionFilter !== "all" ||
    mistakeFilter !== "all" ||
    selectedDateKey !== null;

  const clearFilters = () => {
    setSymbolFilter("all");
    setOutcomeFilter("all");
    setSetupFilter("all");
    setEmotionFilter("all");
    setMistakeFilter("all");
    setSelectedDateKey(null);
  };

  const handleExportCsv = () => {
    if (filteredEntries.length === 0) return;
    const csv = formatJournalCsv(filteredEntries);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mersadx-trade-journal.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdatePaperMeta = (paperOrderId: string, patch: Partial<JournalMetadata>) => {
    setOrderOverride(paperOrderId, patch);
    updatePaperOrder(paperOrderId, {
      setupTag: patch.setupTags?.[0] || undefined,
      mistakeTag: patch.mistakeTags?.[0] || undefined,
      note: patch.notes?.trim() || undefined,
    });
  };

  const openCreateModal = () => {
    setEditingEntry(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: JournalTradeEntry) => {
    setEditingEntry(entry);
    setModalOpen(true);
  };

  return (
    <main dir={dir} className="max-w-7xl mx-auto px-4 py-6 pb-24 lg:pb-12 space-y-5">
      {/* Page Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-accent" />
            <h1 className="text-xl sm:text-2xl font-bold text-text">
              {tx("سجل الصفقات والتحليل السلوكي", "Trade Journal & Analytics")}
            </h1>
          </div>
          <p className="text-xs text-muted">
            {tx(
              "توثيق تلقائي لصفقات الحساب التجريبي وإدخال يدوي مع تقويم الأرباح ومدرب العادات الحتمي.",
              "Auto-captured paper trades & manual logs with Monthly P&L Heatmap and deterministic Habit Coach."
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/chart"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-chip text-xs font-medium text-text hover:border-accent"
          >
            <LineChart className="w-3.5 h-3.5 text-accent" />
            <span>{tx("العودة للشارت", "Open Chart")}</span>
          </Link>
          {filteredEntries.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-chip text-xs font-medium text-text hover:border-accent"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx("تصدير CSV", "Export CSV")}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="journal-log-manual-btn"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            <span>{tx("تسجيل صفقة يدوية", "Log Manual Trade")}</span>
          </button>
        </div>
      </div>

      {/* Empty State — Strictly Zero Mock Trades */}
      {allEntries.length === 0 ? (
        <section
          data-testid="journal-empty-state"
          className="rounded-2xl glass-panel p-10 text-center space-y-4"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl glass-surface flex items-center justify-center">
            <BookOpen className="w-6 h-6 text-accent" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base font-bold text-text">
              {tx("سجل الصفقات فارغ حالياً", "Your Trade Journal is Empty")}
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "أغلق صفقة من الحساب التجريبي على الشارت ليتم توثيقها تلقائياً هنا، أو سجّل صفقتك يدوياً. لا نعرض أي صفقات أو نصائح وهمية.",
                "Close a trade in Paper Trading to auto-capture it here, or log a trade manually. Zero mock trades or placeholder insights are ever seeded."
              )}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>{tx("تسجيل صفقة يدوية", "Log Manual Trade")}</span>
            </button>
            <Link
              href="/chart"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl glass-chip text-xs font-medium text-text hover:border-accent"
            >
              <LineChart className="w-4 h-4 text-accent" />
              <span>{tx("الانتقال للشارت", "Go to Chart")}</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* Filter Bar */}
          <section className="rounded-2xl glass-panel p-3 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {(["all", "wins", "losses"] as const).map((out) => (
                <button
                  key={out}
                  type="button"
                  onClick={() => setOutcomeFilter(out)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    outcomeFilter === out
                      ? "glass-chip-active"
                      : "glass-chip text-muted hover:text-text"
                  }`}
                >
                  {out === "all"
                    ? tx("الكل", "All")
                    : out === "wins"
                    ? tx("رابحة", "Wins")
                    : tx("خاسرة", "Losses")}
                </button>
              ))}
            </div>

            <select
              value={symbolFilter}
              onChange={(e) => setSymbolFilter(e.target.value)}
              aria-label={tx("فلتر الرمز", "Symbol Filter")}
              className="rounded-lg glass-input px-2.5 py-1 text-xs font-mono text-text outline-none"
            >
              <option value="all">{tx("كل الرموز", "All Symbols")}</option>
              {availableSymbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>

            <select
              value={setupFilter}
              onChange={(e) => setSetupFilter(e.target.value)}
              aria-label={tx("فلتر الإعداد", "Setup Filter")}
              className="rounded-lg glass-input px-2.5 py-1 text-xs text-text outline-none"
            >
              <option value="all">{tx("كل الإعدادات", "All Setups")}</option>
              {SETUP_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {locale === "ar" ? opt.labelAr : opt.labelEn}
                </option>
              ))}
            </select>

            <select
              value={emotionFilter}
              onChange={(e) => setEmotionFilter(e.target.value)}
              aria-label={tx("فلتر المشاعر", "Emotion Filter")}
              className="rounded-lg glass-input px-2.5 py-1 text-xs text-text outline-none"
            >
              <option value="all">{tx("كل المشاعر", "All Emotions")}</option>
              {EMOTION_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {locale === "ar" ? opt.labelAr : opt.labelEn}
                </option>
              ))}
            </select>

            <select
              value={mistakeFilter}
              onChange={(e) => setMistakeFilter(e.target.value)}
              aria-label={tx("فلتر الأخطاء", "Mistake Filter")}
              className="rounded-lg glass-input px-2.5 py-1 text-xs text-text outline-none"
            >
              <option value="all">{tx("كل الأخطاء", "All Mistakes")}</option>
              {MISTAKE_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {locale === "ar" ? opt.labelAr : opt.labelEn}
                </option>
              ))}
            </select>

            {selectedDateKey && (
              <button
                type="button"
                onClick={() => setSelectedDateKey(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full glass-chip-active text-xs font-mono tabular-nums"
                dir="ltr"
              >
                <span>{selectedDateKey}</span>
                <X className="w-3 h-3" />
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ms-auto text-xs text-accent hover:underline"
              >
                {tx("مسح الفلاتر", "Clear Filters")}
              </button>
            )}
          </section>

          {/* KPI Strip, Grouped Tag Performance & Edge/What-If Analytics */}
          <JournalAnalyticsCards analytics={analytics} entries={filteredEntries} />

          {/* Heatmap + Deterministic Habit Coach */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
              <MonthlyPnlHeatmap
                entries={allEntries}
                selectedDateKey={selectedDateKey}
                onSelectDateKey={setSelectedDateKey}
                initialYear={initialYear}
                initialMonth={initialMonth}
              />
            </div>
            <div className="lg:col-span-5 flex">
              <div className="w-full">
                <HabitCoachPanel insights={coachInsights} totalTrades={filteredEntries.length} />
              </div>
            </div>
          </div>

          {/* Interactive Trade Log Table */}
          <section className="rounded-2xl glass-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {tx("سجل الصفقات التفصيلي", "Trade Log")}
              </h2>
              <span dir="ltr" className="text-xs font-mono tabular-nums text-muted">
                {filteredEntries.length} / {allEntries.length}
              </span>
            </div>

            {filteredEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                {tx("لا توجد صفقات تطابق الفلاتر الحالية.", "No trades match the current filters.")}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs" data-testid="journal-trades-table">
                  <thead className="border-b border-border/60 text-muted">
                    <tr>
                      <th className="py-2 text-start font-medium">{tx("التاريخ", "Date")}</th>
                      <th className="py-2 text-start font-medium">{tx("الرمز", "Symbol")}</th>
                      <th className="py-2 text-start font-medium">{tx("المصدر", "Source")}</th>
                      <th className="py-2 text-end font-medium">{tx("الدخول / الخروج", "Entry / Exit")}</th>
                      <th className="py-2 text-end font-medium">{tx("الربح/الخسارة", "PnL")}</th>
                      <th className="py-2 text-end font-medium">R</th>
                      <th className="py-2 text-start ps-3 font-medium">{tx("الوسوم", "Tags")}</th>
                      <th className="py-2 text-start ps-2 font-medium">{tx("التقييم / الملاحظة", "Rating / Notes")}</th>
                      <th className="py-2 text-end font-medium">{tx("إجراء", "Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {filteredEntries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-white/[0.03]">
                        <td dir="ltr" className="py-2 text-start font-mono tabular-nums text-muted whitespace-nowrap">
                          {toLocalDateKey(entry.closedAt)}
                        </td>
                        <td className="py-2 text-start font-semibold whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <AssetIcon symbol={entry.symbol} size={18} />
                            <span className="text-text">{entry.symbol}</span>
                            <span className={entry.side === "buy" ? "text-up" : "text-down"}>
                              {entry.side === "buy" ? "L" : "S"}
                            </span>
                          </span>
                        </td>
                        <td className="py-2 text-start whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded glass-chip text-[10px] font-medium text-muted">
                            {entry.source === "paper"
                              ? tx("تجريبي", "Paper")
                              : tx("يدوي", "Manual")}
                          </span>
                        </td>
                        <td dir="ltr" className="py-2 text-end font-mono tabular-nums text-muted whitespace-nowrap">
                          {formatAssetPrice(entry.entryPrice, entry.symbol)} →{" "}
                          {formatAssetPrice(entry.exitPrice, entry.symbol)}
                        </td>
                        <td
                          dir="ltr"
                          className={`py-2 text-end font-mono tabular-nums font-semibold whitespace-nowrap ${
                            entry.realizedPnl >= 0 ? "text-up" : "text-down"
                          }`}
                        >
                          {entry.realizedPnl >= 0 ? "+" : "-"}$
                          {Math.abs(entry.realizedPnl).toFixed(2)}
                        </td>
                        <td dir="ltr" className="py-2 text-end font-mono tabular-nums text-accent whitespace-nowrap">
                          {entry.rMultiple !== undefined
                            ? `${entry.rMultiple >= 0 ? "+" : ""}${entry.rMultiple.toFixed(2)}R`
                            : "--"}
                        </td>
                        <td className="py-2 ps-3">
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {entry.setupTags.map((t) => (
                              <span
                                key={`s-${t}`}
                                className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium"
                              >
                                {getTagLabel(t, SETUP_TAG_OPTIONS, locale)}
                              </span>
                            ))}
                            {entry.emotionTags.map((t) => (
                              <span
                                key={`e-${t}`}
                                className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-medium"
                              >
                                {getTagLabel(t, EMOTION_TAG_OPTIONS, locale)}
                              </span>
                            ))}
                            {entry.mistakeTags.map((t) => (
                              <span
                                key={`m-${t}`}
                                className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-medium"
                              >
                                {getTagLabel(t, MISTAKE_TAG_OPTIONS, locale)}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2 ps-2 max-w-[200px]">
                          <div className="space-y-0.5">
                            {entry.rating && (
                              <div className="flex items-center gap-0.5">
                                {Array.from({ length: entry.rating }).map((_, idx) => (
                                  <Star
                                    key={idx}
                                    className="w-3 h-3 text-amber-400 fill-amber-400"
                                  />
                                ))}
                              </div>
                            )}
                            {entry.notes && (
                              <div className="text-[11px] text-muted truncate" title={entry.notes}>
                                {entry.notes}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-2 text-end whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(entry)}
                              aria-label={tx("تعديل بيانات الصفقة", "Edit trade")}
                              className="p-1.5 rounded-lg glass-chip text-muted hover:text-text"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {entry.source === "manual" && (
                              <button
                                type="button"
                                onClick={() => deleteManualEntry(entry.id)}
                                aria-label={tx("حذف الصفقة اليدوية", "Delete manual trade")}
                                className="p-1.5 rounded-lg glass-chip text-muted hover:text-down"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <JournalTradeFormModal
        open={modalOpen}
        editingEntry={editingEntry}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
        onCreateManual={addManualEntry}
        onUpdateManual={updateManualEntry}
        onUpdatePaperMeta={handleUpdatePaperMeta}
      />
    </main>
  );
};
