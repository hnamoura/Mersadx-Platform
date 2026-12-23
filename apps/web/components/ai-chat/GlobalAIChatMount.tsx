"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { initAIChatPlugins } from "@/lib/ai-chat/plugins";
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
  React.useEffect(() => {
    initAIChatPlugins();
    useAIChatStore.getState().hydrate();
  }, []);

  return (
    <>
      <MersadAIChat />
      <AgentGhostCursor />
    </>
  );
};
