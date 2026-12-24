"use client";

import * as React from "react";
import {
  getTier2Transport,
  registerActionExecutor,
  registerChatSlot,
  registerTier2Transport,
} from "@/lib/ai-chat/action-bus";
import {
  buildCompactJournalSummary,
  buildEmptyJournalReply,
  isJournalCoachingIntent,
} from "@/lib/ai-chat/journal-coach";
import { registerScreenerBridge } from "@/lib/ai-chat/screener-bridge";
import { isChartPathname, resolveCurrentRoute } from "@/lib/ai-chat/action-bus";
import { resolveCurrentChartSnapshot } from "@/lib/ai-chat/chart-snapshot";
import { injectScriptPayload } from "@/lib/ai-chat/script-injector";
import {
  callAIChatEndpoint,
  scriptRepairTransport,
  shouldAttachChartSnapshot,
} from "@/lib/ai-chat/tier2-client";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { ConfirmationCard } from "@/components/ai-chat/ConfirmationCard";
import { VoiceInputButton } from "@/components/ai-chat/VoiceInputButton";
import {
  WalkthroughTour,
  resolveTourId,
  useWalkthroughStore,
} from "@/components/ai-chat/WalkthroughTour";
import type {
  AIChatRequest,
  Tier2TransportFn,
} from "@/lib/ai-chat/types";

/**
 * Wrap the base Tier-2 transport so journal/edge coaching prompts attach a
 * compact (<= 220 token) local summary — or reply locally with zero network
 * cost when no closed trades exist yet.
 */
export function createJournalAwareTier2Transport(
  baseTransport: Tier2TransportFn
): Tier2TransportFn {
  return async (prompt, context, history) => {
    if (!isJournalCoachingIntent(prompt)) {
      return baseTransport(prompt, context, history);
    }

    const journalSummary = buildCompactJournalSummary();
    if (journalSummary.tradeCount === 0) {
      const existingQuota = useAIChatStore.getState().quotaRemaining;
      return {
        reply: buildEmptyJournalReply(context.locale),
        disclaimer: null,
        actions: [],
        citations: [],
        script_payload: null,
        confirmation_required: null,
        quota_remaining: existingQuota ?? 0,
        provider: "local-journal-coach",
      };
    }

    const market = useMarketStore.getState();
    const chartSnapshot = shouldAttachChartSnapshot(prompt, context.currentRoute)
      ? resolveCurrentChartSnapshot()
      : null;

    const req: AIChatRequest = {
      message: prompt.slice(0, 1200),
      locale: context.locale,
      route: context.currentRoute.slice(0, 64),
      symbol: market.symbol || null,
      timeframe: market.timeframe || null,
      history: history.slice(-6).map((h) => ({
        role: h.role,
        content: h.content.slice(0, 400),
      })),
      chart_snapshot: chartSnapshot,
      journal_summary: journalSummary as unknown as Record<string, unknown>,
      mode: "chat",
      repair_attempt: 0,
    };

    const res = await callAIChatEndpoint(req, context.locale);
    useAIChatStore.getState().setQuotaRemaining(res.quota_remaining);

    const hasExplicitScriptAction = res.actions?.some(
      (a) => a.type === "open_script_editor" && typeof a.params?.code === "string"
    );
    if (res.script_payload && !hasExplicitScriptAction) {
      void injectScriptPayload(res.script_payload, {
        locale: context.locale,
        repairFn: scriptRepairTransport,
      });
      const hasChartNav = res.actions?.some(
        (a) => a.type === "navigate" && isChartPathname(String(a.params?.path ?? ""))
      );
      if (!isChartPathname(resolveCurrentRoute(context.currentRoute)) && !hasChartNav) {
        context.navigate("/chart");
      }
    }

    return res;
  };
}

/**
 * Register all Slice F3 extensions cleanly through F1's plugin registry:
 * - Screener filter bridge (`apply_screener_filter`)
 * - Guided walkthrough tours (`start_tour` + `walkthrough_tour` slot)
 * - Confirm-before-commit cards (`confirmation_card` slot + draft ack executors)
 * - Free browser voice input (`voice_input` slot)
 * - Journal edge coach decorator over Tier-2 transport
 */
export function registerF3Extensions(): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(registerScreenerBridge());

  cleanups.push(
    registerActionExecutor("start_tour", (action) => {
      const tourId = resolveTourId(
        action.params?.tour ?? action.params?.id ?? action.params?.name
      );
      useWalkthroughStore.getState().startTour(tourId);
      return {
        ok: true,
        messageAr: "تم بدء الجولة التفاعلية.",
        messageEn: "Started the interactive walkthrough tour.",
      };
    })
  );

  // Concrete commits for alerts and paper orders happen inside ConfirmationCard on explicit user click.
  cleanups.push(
    registerActionExecutor("draft_alert", () => ({ ok: true }))
  );
  cleanups.push(
    registerActionExecutor("draft_paper_order", () => ({ ok: true }))
  );

  cleanups.push(
    registerChatSlot("confirmation_card", (props) =>
      React.createElement(ConfirmationCard, props)
    )
  );
  cleanups.push(
    registerChatSlot("voice_input", (props) =>
      React.createElement(VoiceInputButton, props)
    )
  );
  cleanups.push(
    registerChatSlot("walkthrough_tour", (props) =>
      React.createElement(WalkthroughTour, props)
    )
  );

  const baseTransport = getTier2Transport();
  if (baseTransport) {
    const wrapped = createJournalAwareTier2Transport(baseTransport);
    registerTier2Transport(wrapped);
    cleanups.push(() => {
      if (getTier2Transport() === wrapped) {
        registerTier2Transport(baseTransport);
      }
    });
  }

  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}
