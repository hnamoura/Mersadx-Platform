"use client";

import { getApiBaseUrl, getAuthFetchHeaders } from "@/lib/api";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { resolveCurrentChartSnapshot } from "@/lib/ai-chat/chart-snapshot";
import {
  injectScriptPayload,
  registerScriptRepairTransport,
  type ScriptRepairTransportFn,
} from "@/lib/ai-chat/script-injector";
import type {
  ActionExecutionContext,
  AIChatRequest,
  AIChatResponse,
  ChatHistoryTurn,
} from "@/lib/ai-chat/types";

const CHART_SNAPSHOT_INTENT_RE =
  /\b(chart|analyz\w*|analysis|level|levels|support|resistance|draw|scenario|setup|bias|trend|bullish|bearish|target|invalidation|order\s*block|fvg|liquidity|elliott|harmonic|smc|ict)\b|(الشارت|شارت|حلل|تحليل|مستوى|مستويات|دعم|مقاومة|ارسم|رسم|سيناريو|اتجاه|صعود|هبوط|صاعد|هابط|هدف|ابطال|إبطال|سيولة|إليوت|هارمونيك)/i;

export interface BYOKConfig {
  provider: "groq" | "gemini" | "openrouter";
  apiKey: string;
}

type BYOKGetterFn = () => BYOKConfig | null;
let runtimeByokGetter: BYOKGetterFn | null = null;

/**
 * Optional in-memory BYOK getter (never persisted or logged).
 */
export function registerBYOKGetter(fn: BYOKGetterFn | null): void {
  runtimeByokGetter = fn;
}

function buildByokHeaders(): Record<string, string> {
  if (!runtimeByokGetter) return {};
  try {
    const cfg = runtimeByokGetter();
    if (!cfg || !cfg.provider || !cfg.apiKey?.trim()) return {};
    return {
      "X-MersadX-BYOK-Provider": cfg.provider,
      "X-MersadX-BYOK-Key": cfg.apiKey.trim(),
    };
  } catch {
    return {};
  }
}

export function shouldAttachChartSnapshot(
  prompt: string,
  route: string
): boolean {
  const onChart = route === "/chart" || route.startsWith("/chart?");
  if (!onChart) return false;
  return CHART_SNAPSHOT_INTENT_RE.test(prompt || "");
}

export async function callAIChatEndpoint(
  payload: AIChatRequest,
  locale: "ar" | "en" = payload.locale
): Promise<AIChatResponse> {
  const url = `${getApiBaseUrl()}/api/v1/ai/chat`;
  const headers = await getAuthFetchHeaders({
    "Content-Type": "application/json",
    ...buildByokHeaders(),
  });

  const resp = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    let detail = "";
    try {
      const body = (await resp.json()) as { detail?: string };
      detail = typeof body?.detail === "string" ? body.detail : "";
    } catch {
      // ignore non-JSON error body
    }

    if (resp.status === 401) {
      throw new Error(
        locale === "ar"
          ? "يرجى تسجيل الدخول لاستخدام التحليل الذكي."
          : "Please sign in to use AI reasoning."
      );
    }
    if (resp.status === 429) {
      throw new Error(
        locale === "ar"
          ? "تم تجاوز الحد اليومي أو سرعة الطلبات. حاول لاحقاً أو استخدم الأوامر المحلية المجانية."
          : "Daily AI quota or rate limit reached. Try again later or use unlimited local commands."
      );
    }
    throw new Error(
      detail ||
        (locale === "ar"
          ? `تعذر الاتصال بخدمة الذكاء (${resp.status}).`
          : `AI service request failed (${resp.status}).`)
    );
  }

  return (await resp.json()) as AIChatResponse;
}

export const scriptRepairTransport: ScriptRepairTransportFn = async ({
  code,
  errorMessage,
  language,
  attempt,
  locale,
  symbol,
  timeframe,
}) => {
  const safeAttempt: 1 | 2 = attempt === 2 ? 2 : 1;
  const req: AIChatRequest = {
    message:
      `Fix this broken ${language} script so it compiles cleanly.\n` +
      `Errors:\n${errorMessage.slice(0, 400)}\n\n` +
      `Code:\n${code.slice(0, 700)}`,
    locale,
    route: "/chart",
    symbol: symbol ?? null,
    timeframe: timeframe ?? null,
    history: [],
    mode: "script_repair",
    repair_attempt: safeAttempt,
  };
  const res = await callAIChatEndpoint(req, locale);
  useAIChatStore.getState().setQuotaRemaining(res.quota_remaining);
  return res.script_payload?.code ?? null;
};

/**
 * Tier-2 cloud transport registered with F1's action bus.
 * Attaches route, symbol, timeframe, last 6 turns, and CompactChartSnapshot
 * (never raw OHLCV candle arrays) when on `/chart` and prompt is chart-related.
 */
export async function tier2Transport(
  prompt: string,
  context: ActionExecutionContext,
  history: ChatHistoryTurn[]
): Promise<AIChatResponse> {
  const market = useMarketStore.getState();
  const chartSnapshot = shouldAttachChartSnapshot(prompt, context.currentRoute)
    ? resolveCurrentChartSnapshot()
    : null;

  const request: AIChatRequest = {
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
    mode: "chat",
    repair_attempt: 0,
  };

  const res = await callAIChatEndpoint(request, context.locale);
  useAIChatStore.getState().setQuotaRemaining(res.quota_remaining);

  // Inject returned script_payload via validator + auto-repair + silent self-heal
  const hasExplicitScriptAction = res.actions?.some(
    (a) => a.type === "open_script_editor" && typeof a.params?.code === "string"
  );
  if (res.script_payload && !hasExplicitScriptAction) {
    void injectScriptPayload(res.script_payload, {
      locale: context.locale,
      repairFn: scriptRepairTransport,
    });
  }

  return res;
}

export function initScriptRepairBridge(): void {
  registerScriptRepairTransport(scriptRepairTransport);
}
