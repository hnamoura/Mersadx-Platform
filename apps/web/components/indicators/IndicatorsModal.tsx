"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import type { IndicatorSource, IndicatorView } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { INDICATOR_DEFS, CATEGORY_LABELS, CATEGORY_ORDER } from "@/lib/indicators";
import { Search, Eye, EyeOff, X, Star, Plus, ChevronLeft, Layout, List, Activity, BarChart3, PieChart } from "lucide-react";

const ICON_BY_CATEGORY: Record<string, React.ElementType> = {
  trend: Activity,
  momentum: BarChart3,
  volatility: PieChart,
  volume: List,
  profile: Activity,
  patterns: Layout,
};

const SOURCE_OPTIONS: [IndicatorSource, string][] = [
  ["built-in", "المدمجة"],
  ["my-scripts", "سكريبتاتي"],
  ["store", "المتجر"],
];

const VIEW_OPTIONS: IndicatorView[] = ["all", "on-chart", "favorites"];

export const IndicatorsModal: React.FC = () => {
  const {
    activeIndicators,
    indicatorView,
    setIndicatorView,
    indicatorSource,
    setIndicatorSource,
    indicatorCategory,
    setIndicatorCategory,
    selectedIndicator,
    setSelectedIndicator,
    addIndicator,
    removeIndicator,
    toggleIndicator,
    updateIndicatorParams,
    setIndicatorPanel,
    setIndicatorColor,
    indicatorsModalOpen,
    setIndicatorsModalOpen,
  } = useChartStore();
  const { dir } = useLocale();

  const [search, setSearch] = React.useState("");

  const activeCount = activeIndicators.length;

  const filteredDefs = React.useMemo(() => {
    return INDICATOR_DEFS.filter((d) => {
      if (indicatorCategory && d.category !== indicatorCategory) return false;
      const q = search.toLowerCase();
      if (q && !d.name.toLowerCase().includes(q) && !d.abbr.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [indicatorCategory, search]);

  const isActive = (defId: string) => activeIndicators.some((i) => i.defId === defId);
  const activeInstance = (defId: string) => activeIndicators.find((i) => i.defId === defId);

  if (!indicatorsModalOpen) return null;

  const sidebarDir = dir === "rtl" ? "border-s" : "border-e";
  const detailDir = dir === "rtl" ? "border-s" : "border-e";

  return (
    <div className="fixed inset-0 z-50 flex flex-col" aria-label="Indicators Modal">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIndicatorsModalOpen(false)} />

      <header className="relative z-10 h-14 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className={`absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted ${dir === "rtl" ? "right-2 left-auto" : "left-2"}`} />
            <input
              className={`w-full pl-9 pr-3 py-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent ${dir === "rtl" ? "pl-3 pr-9 text-right" : "pl-9 pr-3 text-left"}`}
              placeholder={`بحث عن مؤشر (/, RSI, EMA…) / Search indicator`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
          <div className="flex items-center gap-1 px-3 py-1 rounded border border-border bg-surface-2 text-xs text-muted ml-2">
            <span>عكس</span>
            <button className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" onClick={() => setIndicatorView("all")} title="الكل / All">الكل</button>
            <button className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" onClick={() => setIndicatorView("on-chart")} title="على الشارت / On Chart">على</button>
            <button className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" onClick={() => setIndicatorView("favorites")} title="المفضلة / Favorites">م</button>
          </div>
        </div>

        <div className="flex items-center gap-1 max-w-xs shrink-0">
          {activeIndicators.slice(0, 5).map((inst) => {
            const def = INDICATOR_DEFS.find((d) => d.id === inst.defId);
            return (
              <div key={inst.id} className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2 py-1 text-xs">
                <button className="w-3 h-3 rounded-full border border-border bg-surface flex items-center justify-center text-muted hover:text-text" onClick={() => toggleIndicator(inst.id)} title="إظهار/إخفاء / Toggle visibility">
                  {inst.visible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
                </button>
                <span className="truncate">{def?.abbr || inst.defId}</span>
                <button className="w-5 h-5 rounded border border-transparent bg-transparent text-muted hover:bg-surface hover:text-down" onClick={() => removeIndicator(inst.id)} title="إزالة / Remove">×</button>
              </div>
            );
          })}
          {activeCount > 5 && (
            <span className="px-2 py-1 rounded bg-surface-2 text-xs text-muted">+{activeCount - 5}</span>
          )}
          <button className="ml-2 w-8 h-8 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" onClick={() => setIndicatorsModalOpen(false)} title="إغلاق / Close">
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className={`w-64 ${sidebarDir} border-border shrink-0 flex flex-col`} aria-label="Indicators filters">
          <div className="p-3 border-b border-border bg-surface-2">
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider">المصادر / Sources</h3>
            <div className="flex items-center gap-1 mt-2">
              {SOURCE_OPTIONS.map(([id, label]) => (
                <button key={id} className={`flex-1 py-1.5 rounded text-xs transition-colors border border-transparent ${indicatorSource === id ? "bg-accent/10 text-accent border-accent" : "bg-surface-2 text-muted hover:text-text"}`} onClick={() => setIndicatorSource(id)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="p-3 border-b border-border bg-surface-2">
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider">العرض / View</h3>
            <div className="flex gap-1 mt-2">
              {VIEW_OPTIONS.map((v) => (
                <button key={v} className={`flex-1 py-1.5 rounded text-xs transition-colors border border-transparent ${indicatorView === v ? "bg-accent/10 text-accent border-accent" : "bg-surface-2 text-muted hover:text-text"}`} onClick={() => setIndicatorView(v)}>
                  {v === "all" ? "الكل / All" : v === "on-chart" ? "على الشارت / On Chart" : "المفضلة / Fav"}
                </button>
              ))}
            </div>
          </div>
          <div className="p-3 overflow-y-auto flex-1">
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">التصنيفات / Categories</h3>
            <div className="space-y-1">
              {CATEGORY_ORDER.map((cat) => {
                const label = CATEGORY_LABELS[cat];
                const count = INDICATOR_DEFS.filter((d) => d.category === cat).length;
                const isSelected = indicatorCategory === cat;
                const Icon = ICON_BY_CATEGORY[cat];
                return (
                  <button key={cat} className={`w-full flex items-center justify-between px-3 py-2 rounded border border-transparent text-left ${isSelected ? "bg-accent/10 text-accent border-accent" : "bg-surface-2 text-muted hover:text-text"}`} onClick={() => setIndicatorCategory(isSelected ? null : cat)}>
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-6 rounded ${isSelected ? "bg-accent" : "bg-border"} flex items-center justify-center text-[10px]`}>
                        <Icon className="w-3 h-3" />
                      </div>
                      <span className={`text-sm font-medium ${isSelected ? "text-text" : "text-muted"}`}>{label.ar}</span>
                      <span className="text-xs text-muted">{label.en}</span>
                    </div>
                    <span className={`text-xs ${isSelected ? "text-accent" : "text-muted"}`}>{count}</span>
                  </button>
                );
              })}
              {filteredDefs.length === 0 && search && (
                <div className="py-4 text-center text-xs text-muted">لا توجد نتائج / No results</div>
              )}
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col border-e border-border bg-surface">
          <div className="p-3 border-b border-border bg-surface-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-muted">{filteredDefs.length} مؤشر / indicators</span>
            <button className="w-6 h-6 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text" title="المفضلة / Favorites">
              <Star className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredDefs.map((def) => {
              const active = isActive(def.id);
              return (
                <div key={def.id} className="flex items-center justify-between px-2 py-2 rounded border border-transparent hover:border-border hover:bg-surface-2 cursor-pointer group" onClick={() => setSelectedIndicator(def)}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`font-medium text-text truncate ${def.native ? "text-accent" : ""}`}>{def.name}</span>
                      {def.native && <span className="text-[10px] text-muted border border-border border-xs rounded px-1">مدمج</span>}
                      <span className="text-xs text-muted">{def.abbr}</span>
                    </div>
                    <p className="text-xs text-muted line-clamp-1 truncate">{def.description}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {active ? (
                      <button className="w-7 h-7 rounded border border-accent bg-accent/10 text-accent flex items-center justify-center" onClick={(e) => { e.stopPropagation(); setSelectedIndicator(def); }} title="تعديل / Edit">
                        <Plus className="w-3 h-3" />
                      </button>
                    ) : (
                      <button className="w-7 h-7 rounded border border-border bg-surface text-muted hover:bg-accent hover:text-white flex items-center justify-center" onClick={(e) => { e.stopPropagation(); addIndicator(def.id); setSelectedIndicator(def); }} title="إضافة / Add">
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`w-80 ${detailDir} border-border shrink-0 flex flex-col bg-surface-2`} aria-label="Indicator details">
          {selectedIndicator ? (
            <>
              <div className="p-3 border-b border-border bg-surface">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <span className="text-xs font-semibold text-text">{selectedIndicator.name}</span>
                    <span className="ml-1 text-xs text-muted">{selectedIndicator.abbr}</span>
                  </div>
                  <button className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center" onClick={() => setSelectedIndicator(null)} title="رجوع / Back">
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-xs text-muted mb-3">{selectedIndicator.description}</p>
                {selectedIndicator.formula && (
                  <div className="text-xs text-muted bg-border/50 rounded p-2 mb-3 font-mono">{selectedIndicator.formula}</div>
                )}
              </div>
              <div className="p-3 overflow-y-auto flex-1">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">المعلمات / Parameters</h4>
                <div className="space-y-3">
                  {selectedIndicator.params.map((p) => {
                    const inst = selectedIndicator ? activeInstance(selectedIndicator.id) : undefined;
                    const val = inst ? inst.params[p.key] : p.default;
                    return (
                      <div key={p.key}>
                        <label className="flex items-center justify-between text-xs text-text mb-1">
                          <span>{p.label}</span>
                          <span className="text-muted">{typeof val === "number" ? val : ""}</span>
                        </label>
                        {p.type === "number" ? (
                          <input
                            type="number"
                            className="w-full py-1.5 px-2 rounded border border-border bg-surface text-sm text-text outline-none focus:border-accent"
                            min={p.min} max={p.max} step={p.step}
                            defaultValue={typeof val === "number" ? val : undefined}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (!isNaN(n)) {
                                const instance = activeInstance(selectedIndicator!.id);
                                if (instance) updateIndicatorParams(instance.id, { [p.key]: n });
                              }
                            }}
                          />
                        ) : p.type === "select" ? (
                          <select
                            className="w-full py-1.5 px-2 rounded border border-border bg-surface text-sm text-text outline-none focus:border-accent"
                            defaultValue={String(val)}
                            onChange={(e) => {
                              const instance = activeInstance(selectedIndicator!.id);
                              if (instance) updateIndicatorParams(instance.id, { [p.key]: e.target.value });
                            }}
                          >
                            {p.options!.map((o) => (
                              <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
                            ))}
                          </select>
                        ) : p.type === "boolean" ? (
                          <button className={`w-full py-1.5 px-2 rounded border border-border bg-surface text-sm text-left text-text outline-none focus:border-accent flex items-center justify-between`} onClick={() => {
                            const instance = activeInstance(selectedIndicator!.id);
                            if (instance) updateIndicatorParams(instance.id, { [p.key]: !(val === true || val === "true") });
                          }}>
                            {String(val) === "true" ? "مفعل / On" : "معطل / Off"}
                            <span className="text-xs text-muted">{Boolean(val) ? "✓" : "✗"}</span>
                          </button>
                        ) : p.type === "color" ? (
                          <input
                            type="color"
                            className="w-10 h-8 rounded border-none bg-transparent cursor-pointer"
                            defaultValue={String(val)}
                            onChange={(e) => {
                              const instance = activeInstance(selectedIndicator!.id);
                              if (instance) { updateIndicatorParams(instance.id, { [p.key]: e.target.value }); setIndicatorColor(instance.id, e.target.value); }
                            }}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="mt-4 pt-3 border-t border-border">
                    <label className="flex items-center gap-2 text-xs text-text cursor-pointer mb-2" onClick={(e) => {
                      e.stopPropagation();
                      const def = selectedIndicator;
                      const inst = activeInstance(def!.id);
                      const panel = inst?.panel === "price" ? "separate" : "price";
                      if (inst) setIndicatorPanel(inst.id, panel);
                    }}>
                      <input type="checkbox" className="rounded border-border text-accent" defaultChecked={activeInstance(selectedIndicator.id)?.panel === "price"} />
                      <span>لوحة السعر / Price panel</span>
                    </label>
                  </div>
                  <button className="w-full py-2 rounded bg-accent text-white text-sm font-medium mt-4" onClick={() => {
                    if (!isActive(selectedIndicator.id)) {
                      addIndicator(selectedIndicator.id);
                    }
                    setIndicatorsModalOpen(false);
                  }}>إضافة إلى الشارت / Add to Chart</button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-muted text-sm">
              <div className="w-10 h-10 rounded bg-border flex items-center justify-center mb-2">
                <List className="w-5 h-5" />
              </div>
              <span>اختر مؤشراً لعرض إعداداته / Select an indicator</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
