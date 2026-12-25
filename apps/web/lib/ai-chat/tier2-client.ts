"use client";

import { getApiBaseUrl, getAuthFetchHeaders } from "@/lib/api";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { isChartPathname, resolveCurrentRoute } from "@/lib/ai-chat/action-bus";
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
  ChatAction,
  ChatCitation,
  ChatHistoryTurn,
  ConfirmationPayload,
  ScriptPayload,
} from "@/lib/ai-chat/types";

/**
 * Normalize backend AIChatResponse accepting both snake_case (canonical FastAPI)
 * and camelCase variants so no field is ever dropped at runtime.
 */
export function normalizeAIChatResponse(raw: unknown): AIChatResponse {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  const rawActions = Array.isArray(data.actions) ? data.actions : [];
  const actions: ChatAction[] = rawActions
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === "object" && typeof (a as Record<string, unknown>).type === "string")
    .map((a) => ({
      type: a.type as ChatAction["type"],
      target_anchor: (a.target_anchor ?? a.targetAnchor ?? null) as string | null,
      label_ar: typeof (a.label_ar ?? a.labelAr) === "string" ? String(a.label_ar ?? a.labelAr) : undefined,
      label_en: typeof (a.label_en ?? a.labelEn) === "string" ? String(a.label_en ?? a.labelEn) : undefined,
      params: a.params && typeof a.params === "object" ? (a.params as Record<string, unknown>) : {},
    }));

  const rawCitations = Array.isArray(data.citations) ? data.citations : [];
  const citations: ChatCitation[] = rawCitations
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object" && typeof (c as Record<string, unknown>).title === "string")
    .map((c) => ({
      title: String(c.title),
      source: String(c.source ?? "MersadX"),
      published_at: String(c.published_at ?? c.publishedAt ?? ""),
      url: typeof c.url === "string" ? c.url : null,
      kind: c.kind === "macro" ? "macro" : "news",
    }));

  const sp = (data.script_payload ?? data.scriptPayload) as Record<string, unknown> | null | undefined;
  const script_payload: ScriptPayload | null =
    sp && typeof sp === "object" && typeof sp.code === "string" && sp.code.trim()
      ? {
          title: typeof sp.title === "string" && sp.title.trim() ? sp.title : "AI Script",
          language: sp.language === "js_wasm" ? "js_wasm" : "mersadscript",
          code: sp.code,
          overlay: sp.overlay !== false,
          auto_run: (sp.auto_run ?? sp.autoRun) !== false,
          auto_add_to_chart: (sp.auto_add_to_chart ?? sp.autoAddToChart) !== false,
        }
      : null;

  const cr = (data.confirmation_required ?? data.confirmationRequired) as Record<string, unknown> | null | undefined;
  const crAction = cr && cr.action && typeof cr.action === "object" ? (cr.action as Record<string, unknown>) : null;
  const confirmation_required: ConfirmationPayload | null =
    cr && typeof cr === "object" && crAction && typeof crAction.type === "string"
      ? {
          kind:
            cr.kind === "destructive"
              ? "destructive"
              : cr.kind === "place_paper_order"
                ? "place_paper_order"
                : "create_alert",
          title_ar: String(cr.title_ar ?? cr.titleAr ?? "تأكيد الإجراء"),
          title_en: String(cr.title_en ?? cr.titleEn ?? "Confirm Action"),
          summary_ar: String(cr.summary_ar ?? cr.summaryAr ?? ""),
          summary_en: String(cr.summary_en ?? cr.summaryEn ?? ""),
          action: {
            type: crAction.type as ChatAction["type"],
            target_anchor: (crAction.target_anchor ?? crAction.targetAnchor ?? null) as string | null,
            label_ar: typeof (crAction.label_ar ?? crAction.labelAr) === "string" ? String(crAction.label_ar ?? crAction.labelAr) : undefined,
            label_en: typeof (crAction.label_en ?? crAction.labelEn) === "string" ? String(crAction.label_en ?? crAction.labelEn) : undefined,
            params: crAction.params && typeof crAction.params === "object" ? (crAction.params as Record<string, unknown>) : {},
          },
        }
      : null;

  const rawQuota = data.quota_remaining ?? data.quotaRemaining;
  const quota_remaining =
    typeof rawQuota === "number" && Number.isFinite(rawQuota) ? Math.max(0, Math.floor(rawQuota)) : 0;

  return {
    reply: typeof data.reply === "string" ? data.reply : "",
    disclaimer: typeof data.disclaimer === "string" ? data.disclaimer : null,
    actions,
    citations,
    script_payload,
    confirmation_required,
    quota_remaining,
    provider: typeof data.provider === "string" ? data.provider : null,
  };
}

const CHART_SNAPSHOT_INTENT_RE =
  /\b(chart|analyz\w*|analysis|level|levels|support|resistance|draw|scenario|setup|bias|trend|bullish|bearish|target|invalidation|order\s*block|fvg|liquidity|elliott|harmonic|wyckoff|smc|ict|fibonacci|fib|volume\s*profile|vp|divergence|gann|cycles|regime|mtf|price\s*action|classical\s*patterns?)\b|(الشارت|شارت|حلل|تحليل|مستوى|مستويات|دعم|مقاوم[ةه]|ارسم|رسم|باستخدام\s+مدرس[ةه]|سيناريو|اتجاه|صعود|هبوط|صاعد|هابط|هدف|ابطال|إبطال|سيول[ةه]|ليكويديتي|إليوت|اليوت|إيليوت|ايليوت|هارمونيك|الهارمونك|جارتلي|باترفلاي|وايكوف|وايكف|ويكوف|فيبوناتشي|فيبو|دايفرجنس|دايفرجنت|بروفايل|في\s+بي|جان|سمارت\s*(?:موني|مني)|اس\s+ام\s+سي|إس\s+إم\s+سي|الاس\s+ام\s+سي|اوردر\s+بلوك|أوردر\s+بلوك|اي\s+سي\s+تي|آي\s+سي\s+تي|الاي\s+سي\s+تي|ام\s+تي\s+اف|إم\s+تي\s+إف|اس\s+ار|إس\s+آر|ريجيم|كلاسيكي|النماذج|برايس\s*(?:اكشن|أكشن))/i;

const SCRIPT_EDIT_INTENT_RE =
  /\b(modify|update|edit|change|fix|adjust|replace|tweak|add\s+to|remove\s+from)\b.*\b(script|code|indicator|strategy|ema|sma|rsi|macd)\b|(عدل|عدّل|غير|غيّر|حدث|حدّث|اصلح|أصلح|صلح|صلّح|اضف\s+على|بدل)\s+.*(السكربت|سكربت|الكود|كود|المؤشر|استراتيجيه|استراتيجية)/i;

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

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      locale === "ar"
        ? "تعذر الوصول إلى خادم مرصاد AI. تحقق من الاتصال أو إعدادات CORS."
        : "Could not reach the MersadX AI server. Check your connection or backend availability."
    );
  }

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
    if (resp.status === 503) {
      throw new Error(
        locale === "ar"
          ? "خدمة الذكاء غير متاحة حالياً أو قيد الصيانة. يمكنك الاستمرار باستخدام الأوامر المحلية (0 توكن)."
          : "AI service is currently unavailable or not configured. You can keep using instant local commands (0 tokens)."
      );
    }
    throw new Error(
      detail ||
        (locale === "ar"
          ? `تعذر الاتصال بخدمة الذكاء (${resp.status}).`
          : `AI service request failed (${resp.status}).`)
    );
  }

  return normalizeAIChatResponse(await resp.json());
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
    ? resolveCurrentChartSnapshot(prompt)
    : null;

  const activeScriptState = useAIChatStore.getState().activeScript;
  const shouldAttachScript =
    Boolean(activeScriptState?.code?.trim()) && SCRIPT_EDIT_INTENT_RE.test(prompt || "");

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
    ...(shouldAttachScript && activeScriptState
      ? {
          active_script: {
            title: activeScriptState.title?.slice(0, 120),
            language: activeScriptState.language,
            code: activeScriptState.code.slice(0, 2500),
          },
        }
      : {}),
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
    const hasChartNav = res.actions?.some(
      (a) => a.type === "navigate" && isChartPathname(String(a.params?.path ?? ""))
    );
    if (!isChartPathname(resolveCurrentRoute(context.currentRoute)) && !hasChartNav) {
      context.navigate("/chart");
    }
  }

  return res;
}

export function initScriptRepairBridge(): void {
  registerScriptRepairTransport(scriptRepairTransport);
}

export class TranscriptionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscriptionUnavailableError";
  }
}

export async function transcribeAudioEndpoint(
  audioBlob: Blob,
  locale: "ar" | "en",
  filename = "recording.webm",
  options?: { stripSendCommand?: boolean }
): Promise<{ text: string; provider: string; rejected_garble?: boolean }> {
  const url = `${getApiBaseUrl()}/api/v1/ai/transcribe`;
  const headers = await getAuthFetchHeaders();
  const form = new FormData();
  form.append("file", audioBlob, filename);
  form.append("locale", locale);
  if (options?.stripSendCommand) {
    form.append("strip_send_command", "true");
  }

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: form,
    });
  } catch {
    throw new TranscriptionUnavailableError(
      locale === "ar"
        ? "تعذر الوصول إلى خدمة تحويل الصوت."
        : "Could not reach voice transcription service."
    );
  }

  if (resp.status === 503 || resp.status === 404) {
    throw new TranscriptionUnavailableError(
      locale === "ar"
        ? "تحويل الصوت السحابي غير متاح حالياً."
        : "Cloud voice transcription is currently unavailable."
    );
  }

  if (!resp.ok) {
    if (resp.status === 401) {
      throw new Error(
        locale === "ar"
          ? "يرجى تسجيل الدخول لاستخدام الإملاء الصوتي."
          : "Please sign in to use voice transcription."
      );
    }
    if (resp.status === 429) {
      throw new Error(
        locale === "ar"
          ? "تم تجاوز حد طلبات تحويل الصوت مؤقتاً."
          : "Voice transcription rate limit reached. Try again shortly."
      );
    }
    throw new Error(
      locale === "ar"
        ? `فشل تحويل الصوت (${resp.status}).`
        : `Voice transcription failed (${resp.status}).`
    );
  }

  const data = (await resp.json()) as {
    text?: unknown;
    provider?: unknown;
    rejected_garble?: unknown;
  };
  return {
    text: typeof data?.text === "string" ? data.text.trim() : "",
    provider: typeof data?.provider === "string" ? data.provider : "groq-whisper",
    rejected_garble: data?.rejected_garble === true,
  };
}
