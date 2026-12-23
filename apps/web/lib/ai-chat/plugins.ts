"use client";

import * as React from "react";
import {
  registerChatSlot,
  registerTier2Transport,
} from "@/lib/ai-chat/action-bus";
import { registerChartExecutors } from "@/lib/ai-chat/chart-snapshot";
import { registerScriptExecutor } from "@/lib/ai-chat/script-injector";
import {
  initScriptRepairBridge,
  tier2Transport,
} from "@/lib/ai-chat/tier2-client";
import { NewsCitationCard } from "@/components/ai-chat/NewsCitationCard";
import { registerF3Extensions } from "@/lib/ai-chat/f3-extensions";

let initialized = false;

/**
 * Bootstrap hook for Phase F AI Chat plugins.
 * Invoked once on client mount in GlobalAIChatMount.tsx so Slices F2 and F3
 * can register transports, action executors, and UI slots cleanly without
 * modifying F1 shell components.
 */
export function initAIChatPlugins(): void {
  if (initialized) return;
  initialized = true;

  // Slice F2: Tier-2 transport, chart auto-draw executor, script injector + repair bridge, news citations slot
  initScriptRepairBridge();
  registerTier2Transport(tier2Transport);
  registerChartExecutors();
  registerScriptExecutor();
  registerChatSlot("news_citation", (props) =>
    React.createElement(NewsCitationCard, props)
  );

  // Slice F3: Screener bridge, journal coach decorator, confirmation cards, guided tours, voice input
  registerF3Extensions();
}
