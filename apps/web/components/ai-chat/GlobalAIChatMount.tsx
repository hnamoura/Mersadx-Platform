"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { initAIChatPlugins } from "@/lib/ai-chat/plugins";
import { registerAppStoreBridge } from "@/lib/ai-chat/action-bus";
import { useChartStore } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { SELECTABLE_SCHOOLS } from "@/lib/ai/types";

const MersadAIChat = dynamic(
  () => import("@/components/ai-chat/MersadAIChat").then((m) => m.MersadAIChat),
  { ssr: false }
);

const AgentGhostCursor = dynamic(
  () =>
    import("@/components/ai-chat/AgentGhostCursor").then((m) => m.AgentGhostCursor),
  { ssr: false }
);

/**
 * Persistent global mount for MersadX AI Chat & Ghost Cursor.
 * Dynamically imported with `ssr: false` and hydrates `mersadx:ai-chat:v1`
 * only inside `useEffect` to guarantee zero SSR hydration drift.
 */
export const GlobalAIChatMount: React.FC = () => {
  const {
    setSymbol,
    setTimeframe,
    setPaneSymbols,
    setPaneTimeframes,
    activePaneIndex,
    linkPaneTimeframe,
    syncSplitSymbol,
    addDrawing,
    clearDrawings,
    deleteAiPromotedDrawings,
    setSelectedSchools,
    selectAllSchools,
    setAIBannerVisible,
    setAIAnalysisPayload,
    addAlert,
    placePaperOrder,
    resetPaperAccount,
    setChartType,
    setSplitLayout,
    addToWatchlist,
    removeFromWatchlist,
    chartActionsRef,
  } = useChartStore();

  // Ensure plugins/slots register eagerly on client before child dynamic chunks read them
  if (typeof window !== "undefined") {
    initAIChatPlugins();
  }

  React.useEffect(() => {
    initAIChatPlugins();
    useAIChatStore.getState().hydrate();
  }, []);

  // Bridge exact ChartProvider wrappers used by TopBar (single-pane + multi-pane + AI schools safe)
  React.useEffect(() => {
    registerAppStoreBridge({
      setSymbol: (symbol) => {
        setSymbol(symbol);
        if (!syncSplitSymbol && activePaneIndex > 0) {
          setPaneSymbols((prev) => prev.map((s, idx) => (idx === activePaneIndex ? symbol : s)));
        }
      },
      setTimeframe: (timeframe) => {
        setTimeframe(timeframe);
        if (!linkPaneTimeframe && activePaneIndex > 0) {
          setPaneTimeframes((prev) =>
            prev.map((tf, idx) => (idx === activePaneIndex ? timeframe : tf))
          );
        }
      },
      addDrawing: (drawing) => addDrawing(drawing as Parameters<typeof addDrawing>[0]),
      clearDrawings: (opts) => clearDrawings(opts),
      deleteAiPromotedDrawings: (sym) => deleteAiPromotedDrawings(sym),
      setAISchools: (schools, opts) => {
        if (schools === "all" || schools.length >= SELECTABLE_SCHOOLS.length) {
          selectAllSchools();
        } else {
          setSelectedSchools(schools);
        }
        if (opts?.enableOverlay !== undefined) {
          setAIBannerVisible(opts.enableOverlay);
        }
      },
      setAIAnalysis: (payload) => setAIAnalysisPayload(payload),
      clearAIOverlay: () => setAIAnalysisPayload(null),
      clearAIAnalysis: () => setAIAnalysisPayload(null),
      addAlert: (alert) => addAlert(alert as Parameters<typeof addAlert>[0]),
      placePaperOrder: (order) =>
        placePaperOrder(order as Parameters<typeof placePaperOrder>[0]),
      resetPaperAccount: () => resetPaperAccount(),
      setChartType: (chartType) =>
        setChartType(chartType as Parameters<typeof setChartType>[0]),
      setSplitLayout: (layout) =>
        setSplitLayout(layout as Parameters<typeof setSplitLayout>[0]),
      addToWatchlist: (sym) => addToWatchlist(sym),
      removeFromWatchlist: (sym) => removeFromWatchlist(sym),
      chartViewAction: (kind) => {
        const actions = chartActionsRef.current;
        if (!actions) return;
        if (kind === "zoom_in") actions.zoomIn?.();
        else if (kind === "zoom_out") actions.zoomOut?.();
        else if (kind === "reset_view") actions.resetView?.();
        else if (kind === "screenshot") actions.exportImage?.();
      },
    });
    return () => {
      registerAppStoreBridge(null);
    };
  }, [
    setSymbol,
    setTimeframe,
    setPaneSymbols,
    setPaneTimeframes,
    activePaneIndex,
    linkPaneTimeframe,
    syncSplitSymbol,
    addDrawing,
    clearDrawings,
    deleteAiPromotedDrawings,
    setSelectedSchools,
    selectAllSchools,
    setAIBannerVisible,
    setAIAnalysisPayload,
    addAlert,
    placePaperOrder,
    resetPaperAccount,
    setChartType,
    setSplitLayout,
    addToWatchlist,
    removeFromWatchlist,
    chartActionsRef,
  ]);

  return (
    <>
      <MersadAIChat />
      <AgentGhostCursor />
    </>
  );
};
