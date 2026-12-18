"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Pencil,
  Settings,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";

export const ObjectsRailTab: React.FC = () => {
  const { tx } = useLocale();
  const {
    activeIndicators,
    toggleIndicator,
    removeIndicator,
    reorderIndicator,
    customScripts,
    toggleCustomScript,
    removeCustomScriptFromChart,
    reorderCustomScripts,
    setSelectedCustomScriptId,
    openCustomScriptEditor,
    setSelectedIndicator,
    setIndicatorsModalOpen,
    compareSymbols,
    removeCompareSymbol,
    drawings,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawingIds,
    toggleSelectDrawing,
    drawingGroups,
    groupSelectedDrawings,
    toggleDrawingGroupVisibility,
    toggleDrawingGroupLock,
    renameDrawingGroup,
    ungroupDrawingGroup,
    deleteDrawingGroup,
    reorderDrawing,
    toggleDrawing,
    updateDrawing,
    removeDrawing,
    chartActionsRef,
  } = useChartStore();

  const [groupInputName, setGroupInputName] = React.useState("");
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = React.useState("");

  return (
    <div className="flex-1 overflow-y-auto space-y-1.5">
      {selectedDrawingIds.length >= 2 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            groupSelectedDrawings(groupInputName || tx("مجموعة", "Group"));
            setGroupInputName("");
          }}
          className="flex items-center gap-1 p-1.5 rounded border border-accent/50 bg-accent/10"
        >
          <input
            type="text"
            value={groupInputName}
            onChange={(e) => setGroupInputName(e.target.value)}
            placeholder={tx("اسم المجموعة…", "Group name…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-semibold"
          >
            {tx("تجميع", "Group")} ({selectedDrawingIds.length})
          </button>
        </form>
      )}
      {drawings.length === 0 &&
      activeIndicators.length === 0 &&
      customScripts.length === 0 &&
      compareSymbols.length === 0 ? (
        <div className="py-8 text-center text-xs text-muted px-2">
          {tx("لا توجد عناصر أو رسومات على هذا الشارت", "No drawings or indicators on this chart")}
        </div>
      ) : (
        <>
          {activeIndicators.length > 0 && (
            <div className="space-y-1 pb-1.5 border-b border-border/50">
              <div className="text-xs font-semibold text-muted px-1">
                {tx("المؤشرات", "Indicators")} ({activeIndicators.length})
              </div>
              {activeIndicators.map((ind, idx) => (
                <div
                  key={ind.id}
                  className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: ind.color || "#38bdf8" }}
                    />
                    <span className="truncate font-mono text-text">{ind.defId}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => reorderIndicator(idx, idx - 1)}
                      className="p-1 text-muted hover:text-text disabled:opacity-30"
                      title={tx("تحريك للأعلى", "Move up")}
                    >
                      <ChevronUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === activeIndicators.length - 1}
                      onClick={() => reorderIndicator(idx, idx + 1)}
                      className="p-1 text-muted hover:text-text disabled:opacity-30"
                      title={tx("تحريك للأسفل", "Move down")}
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleIndicator(ind.id)}
                      className="p-1 text-muted hover:text-text"
                      aria-label={ind.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                    >
                      {ind.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeIndicator(ind.id)}
                      className="p-1 text-muted hover:text-down"
                      aria-label={tx("حذف", "Delete")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {customScripts.length > 0 && (
            <div className="space-y-1 pb-1.5 border-b border-border/50">
              <div className="text-xs font-semibold text-muted px-1">
                {tx("سكربتات مرصاد", "MersadScript")} ({customScripts.length})
              </div>
              {customScripts.map((cs, idx) => {
                const canEditSource = !cs.isPrivateRuntime && Boolean(cs.source?.trim());
                return (
                  <div
                    key={cs.id}
                    className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIndicator(null);
                        setSelectedCustomScriptId(cs.id);
                        setIndicatorsModalOpen(true);
                      }}
                      className="truncate font-mono text-accent hover:underline text-start flex-1 min-w-0"
                      title={tx("إعدادات السكربت", "Script settings")}
                    >
                      {cs.title}
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => reorderCustomScripts(idx, idx - 1)}
                        className="p-1 text-muted hover:text-text disabled:opacity-30"
                        title={tx("تحريك للأعلى", "Move up")}
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === customScripts.length - 1}
                        onClick={() => reorderCustomScripts(idx, idx + 1)}
                        className="p-1 text-muted hover:text-text disabled:opacity-30"
                        title={tx("تحريك للأسفل", "Move down")}
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIndicator(null);
                          setSelectedCustomScriptId(cs.id);
                          setIndicatorsModalOpen(true);
                        }}
                        className="p-1 text-muted hover:text-accent"
                        title={tx("إعدادات السكربت", "Script settings")}
                        aria-label={tx("إعدادات السكربت", "Script settings")}
                      >
                        <Settings className="w-3 h-3" />
                      </button>
                      {canEditSource && (
                        <button
                          type="button"
                          onClick={() => openCustomScriptEditor(cs.id)}
                          className="p-1 text-muted hover:text-accent"
                          title={tx("تعديل الكود", "Edit source")}
                          aria-label={tx("تعديل الكود", "Edit source")}
                        >
                          <Code2 className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleCustomScript(cs.id)}
                        className="p-1 text-muted hover:text-text"
                        aria-label={cs.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                      >
                        {cs.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCustomScriptFromChart(cs.id)}
                        className="p-1 text-muted hover:text-down"
                        aria-label={tx("حذف", "Delete")}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {compareSymbols.length > 0 && (
            <div className="space-y-1 pb-1.5 border-b border-border/50">
              <div className="text-xs font-semibold text-muted px-1">
                {tx("رموز المقارنة", "Compare Symbols")} ({compareSymbols.length})
              </div>
              {compareSymbols.map((sym) => (
                <div
                  key={sym}
                  className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                >
                  <span className="truncate font-mono text-text">{sym}</span>
                  <button
                    type="button"
                    onClick={() => removeCompareSymbol(sym)}
                    className="p-1 text-muted hover:text-down"
                    aria-label={tx("حذف", "Delete")}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {drawings.length > 0 && (
            <div className="text-xs font-semibold text-muted px-1">
              {tx("الرسومات", "Drawings")} ({drawings.length})
            </div>
          )}

          {drawingGroups.map((grp) => {
            const grpMembers = drawings.filter((d) => d.groupId === grp.id);
            if (grpMembers.length === 0) return null;
            return (
              <div key={grp.id} className="rounded border border-border/60 bg-surface-2/60 p-1.5 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold text-text gap-1">
                  {editingGroupId === grp.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        renameDrawingGroup(grp.id, editingGroupName);
                        setEditingGroupId(null);
                      }}
                      className="flex-1 flex items-center gap-1 min-w-0"
                    >
                      <input
                        type="text"
                        value={editingGroupName}
                        onChange={(e) => setEditingGroupName(e.target.value)}
                        onBlur={() => {
                          renameDrawingGroup(grp.id, editingGroupName);
                          setEditingGroupId(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 rounded border border-accent bg-surface px-1.5 py-0.5 text-xs text-text outline-none"
                      />
                    </form>
                  ) : (
                    <span className="truncate">
                      {grp.name} ({grpMembers.length})
                    </span>
                  )}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroupId(grp.id);
                        setEditingGroupName(grp.name);
                      }}
                      className="p-0.5 text-muted hover:text-text"
                      title={tx("إعادة تسمية المجموعة", "Rename group")}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleDrawingGroupLock(grp.id)}
                      className="p-0.5 text-muted hover:text-text"
                      title={grp.locked ? tx("فتح قفل المجموعة", "Unlock group") : tx("قفل المجموعة", "Lock group")}
                    >
                      {grp.locked ? <Lock className="w-3 h-3 text-accent" /> : <Unlock className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleDrawingGroupVisibility(grp.id)}
                      className="p-0.5 text-muted hover:text-text"
                      title={grp.visible ? tx("إخفاء المجموعة", "Hide group") : tx("إظهار المجموعة", "Show group")}
                    >
                      {grp.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => ungroupDrawingGroup(grp.id)}
                      className="p-0.5 text-muted hover:text-accent"
                      title={tx("فك التجميع", "Ungroup")}
                    >
                      <Layers className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDrawingGroup(grp.id)}
                      className="p-0.5 text-muted hover:text-down"
                      title={tx("حذف المجموعة", "Delete group")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {grpMembers.map((d) => {
                  const isSelected = selectedDrawingId === d.id;
                  const isChecked = selectedDrawingIds.includes(d.id);
                  return (
                    <div
                      key={d.id}
                      onClick={() => {
                        setSelectedDrawingId(d.id);
                        const firstPt = d.points?.[0];
                        if (firstPt && typeof firstPt === "object" && Number.isFinite(firstPt.timestamp)) {
                          chartActionsRef.current?.scrollToTimestamp?.(firstPt.timestamp);
                        }
                      }}
                      className={`flex items-center justify-between ps-2 p-1.5 rounded border text-xs cursor-pointer ${
                        isSelected ? "border-accent bg-accent/10" : "border-border/40 bg-surface hover:border-border"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectDrawing(d.id)}
                          className="accent-accent w-3 h-3 shrink-0"
                        />
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color || "#7c3aed" }} />
                        <span className="truncate font-mono text-text">{d.label || d.tool}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderDrawing(d.id, "up");
                          }}
                          className="p-1 text-muted hover:text-text"
                          title={tx("للأعلى", "Move up")}
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderDrawing(d.id, "down");
                          }}
                          className="p-1 text-muted hover:text-text"
                          title={tx("للأسفل", "Move down")}
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDrawing(d.id);
                          }}
                          className="p-1 text-muted hover:text-text"
                          aria-label={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                        >
                          {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeDrawing(d.id);
                          }}
                          className="p-1 text-muted hover:text-down"
                          aria-label={tx("حذف", "Delete")}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          {drawings
            .filter((d) => !d.groupId || !drawingGroups.some((g) => g.id === d.groupId))
            .map((d) => {
              const isSelected = selectedDrawingId === d.id;
              const isChecked = selectedDrawingIds.includes(d.id);
              return (
                <div
                  key={d.id}
                  onClick={() => {
                    setSelectedDrawingId(d.id);
                    const firstPt = d.points?.[0];
                    if (firstPt && typeof firstPt === "object" && Number.isFinite(firstPt.timestamp)) {
                      chartActionsRef.current?.scrollToTimestamp?.(firstPt.timestamp);
                    }
                  }}
                  className={`flex items-center justify-between p-2 rounded border text-xs cursor-pointer ${
                    isSelected
                      ? "border-accent bg-accent/10"
                      : "border-border/50 bg-surface-2 hover:border-border"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectDrawing(d.id)}
                      className="accent-accent w-3 h-3 shrink-0"
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: d.color || "#7c3aed" }}
                    />
                    <span className="truncate font-mono text-text">
                      {d.label || d.tool}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        reorderDrawing(d.id, "up");
                      }}
                      className="p-1 text-muted hover:text-text"
                      title={tx("للأعلى", "Move up")}
                    >
                      <ChevronUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        reorderDrawing(d.id, "down");
                      }}
                      className="p-1 text-muted hover:text-text"
                      title={tx("للأسفل", "Move down")}
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateDrawing(d.id, { locked: !d.locked });
                      }}
                      className="p-1 text-muted hover:text-text"
                      aria-label={d.locked ? tx("فتح القفل", "Unlock") : tx("قفل", "Lock")}
                    >
                      {d.locked ? <Lock className="w-3 h-3 text-accent" /> : <Unlock className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleDrawing(d.id);
                      }}
                      className="p-1 text-muted hover:text-text"
                      aria-label={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                    >
                      {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeDrawing(d.id);
                      }}
                      className="p-1 text-muted hover:text-down"
                      aria-label={tx("حذف", "Delete")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
        </>
      )}
    </div>
  );
};
