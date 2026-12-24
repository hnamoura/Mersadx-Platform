"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { initAIChatPlugins } from "@/lib/ai-chat/plugins";
import { registerAppStoreBridge } from "@/lib/ai-chat/action-bus";
import { useChartStore } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";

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
  } = useChartStore();

  // Ensure plugins/slots register eagerly on client before child dynamic chunks read them
  if (typeof window !== "undefined") {
    initAIChatPlugins();
  }

  React.useEffect(() => {
    initAIChatPlugins();
    useAIChatStore.getState().hydrate();
  }, []);

  // Bridge exact ChartProvider wrappers used by TopBar (single-pane + multi-pane safe)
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
  ]);

  return (
    <>
      <MersadAIChat />
      <AgentGhostCursor />
    </>
  );
};
