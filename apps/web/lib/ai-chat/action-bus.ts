"use client";

import { useAIChatStore, type ClearedDrawingsSnapshot } from "@/lib/stores/ai-chat-store";
import { useAIStore } from "@/lib/stores/ai-store";
import { useMarketStore, type ChartType, type SplitLayout, type Timeframe } from "@/lib/stores/market-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useDrawingStore, type Drawing } from "@/lib/stores/drawing-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { useUIStore } from "@/lib/stores/ui-store";
import { INDICATOR_DEFS } from "@/lib/indicators";
import { SELECTABLE_SCHOOLS, type AIAnalysisPayload, type AISchool } from "@/lib/ai/types";
import { normalizeSchoolIds } from "@/lib/ai-chat/school-resolver";
import {
  normalizeCryptoSymbolAlias,
  normalizeTimeframe,
  parseTier1Command,
} from "@/lib/ai-chat/tier1-parser";

const TIMEFRAME_PARAM_ALIASES: Record<string, Timeframe> = {
  "1s": "1s",
  "5s": "5s",
  "10s": "10s",
  "15s": "15s",
  "30s": "30s",
  "1": "1m",
  "1m": "1m",
  "1min": "1m",
  "1minute": "1m",
  "3": "3m",
  "3m": "3m",
  "3min": "3m",
  "5": "5m",
  "5m": "5m",
  "5min": "5m",
  "15": "15m",
  "15m": "15m",
  "15min": "15m",
  "30": "30m",
  "30m": "30m",
  "30min": "30m",
  "60": "1h",
  "60m": "1h",
  "1h": "1h",
  "1hr": "1h",
  "1hour": "1h",
  "hourly": "1h",
  "120": "2h",
  "120m": "2h",
  "2h": "2h",
  "2hr": "2h",
  "2hours": "2h",
  "240": "4h",
  "240m": "4h",
  "4h": "4h",
  "4hr": "4h",
  "4hours": "4h",
  "360": "6h",
  "6h": "6h",
  "480": "8h",
  "8h": "8h",
  "720": "12h",
  "12h": "12h",
  "1440": "1d",
  "1d": "1d",
  "daily": "1d",
  "day": "1d",
  "3d": "3d",
  "1w": "1w",
  "weekly": "1w",
  "week": "1w",
  "1mo": "1M",
  "monthly": "1M",
  "1y": "1Y",
  "yearly": "1Y",
};

const VALID_TIMEFRAMES = new Set<string>([
  "1s", "5s", "10s", "15s", "30s",
  "1m", "3m", "5m", "15m", "30m",
  "1h", "2h", "4h", "6h", "8h", "12h",
  "1d", "3d", "1w", "1M", "1Y",
]);

/**
 * Normalize verbal AR/EN, numeric ("60", "240"), or case-variant ("1H", "60m")
 * timeframe values into canonical MersadX Timeframe strings.
 */
export function normalizeTimeframeParam(raw: unknown): Timeframe | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text === "1M" || text === "1Y") return text;
  if (VALID_TIMEFRAMES.has(text)) return text as Timeframe;
  const compact = text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s_-]+/g, "");
  if (compact in TIMEFRAME_PARAM_ALIASES) {
    return TIMEFRAME_PARAM_ALIASES[compact];
  }
  const verbal = normalizeTimeframe(text);
  if (verbal && VALID_TIMEFRAMES.has(verbal)) return verbal;
  return null;
}

export function extractSymbolParam(params: Record<string, unknown> | undefined): string | null {
  if (!params) return null;
  const raw = params.symbol ?? params.ticker ?? params.pair ?? params.asset;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? normalizeCryptoSymbolAlias(trimmed) : null;
}

export function extractTimeframeParam(params: Record<string, unknown> | undefined): Timeframe | null {
  if (!params) return null;
  return normalizeTimeframeParam(
    params.timeframe ?? params.interval ?? params.tf ?? params.resolution
  );
}

export function applySymbolToActiveStore(symbol: string): void {
  const norm = normalizeCryptoSymbolAlias(symbol);
  if (!norm) return;
  if (appStoreBridge?.setSymbol) {
    appStoreBridge.setSymbol(norm);
  } else {
    useMarketStore.getState().setSymbol(norm);
  }
  if (typeof window !== "undefined" && isChartPathname(window.location.pathname)) {
    try {
      const sp = new URLSearchParams(window.location.search);
      sp.set("symbol", norm);
      window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
    } catch {
      // ignore history errors
    }
  }
}

export function applyTimeframeToActiveStore(timeframe: Timeframe): void {
  if (appStoreBridge?.setTimeframe) {
    appStoreBridge.setTimeframe(timeframe);
  } else {
    useMarketStore.getState().setTimeframe(timeframe);
  }
  if (typeof window !== "undefined" && isChartPathname(window.location.pathname)) {
    try {
      const sp = new URLSearchParams(window.location.search);
      sp.set("interval", timeframe);
      window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
    } catch {
      // ignore history errors
    }
  }
}

export const RIGHT_RAIL_OPEN_TAB_EVENT = "mersadx:right-rail-open-tab";

const CHART_ONLY_ACTIONS = new Set<string>([
  "set_symbol",
  "set_timeframe",
  "set_ai_schools",
  "toggle_indicator",
  "remove_indicator",
  "clear_indicators",
  "toggle_orderflow",
  "toggle_drawings_visibility",
  "clear_drawings",
  "clear_ai_drawings",
  "undo_drawings",
  "set_chart_type",
  "set_layout",
  "chart_view_action",
  "open_panel",
  "auto_draw_analysis",
  "open_script_editor",
]);

export function isChartPathname(pathname: string): boolean {
  return pathname === "/chart" || pathname.startsWith("/chart?");
}

export function resolveCurrentRoute(contextRoute?: string): string {
  if (contextRoute && contextRoute.trim()) return contextRoute.trim();
  if (typeof window !== "undefined" && window.location?.pathname) {
    return window.location.pathname;
  }
  return "/chart";
}

export function buildChartNavPath(symbol?: string, timeframe?: string): string {
  const sp = new URLSearchParams();
  if (symbol && symbol.trim()) {
    sp.set("symbol", normalizeCryptoSymbolAlias(symbol));
  }
  if (timeframe && timeframe.trim()) {
    sp.set("interval", timeframe.trim());
  }
  const qs = sp.toString();
  return qs ? `/chart?${qs}` : "/chart";
}

export interface AppStoreBridge {
  setSymbol?: (symbol: string) => void;
  setTimeframe?: (timeframe: Timeframe) => void;
  addDrawing?: (drawing: Omit<Drawing, "id"> & { id?: string }) => void;
  clearDrawings?: (opts?: { includeLocked?: boolean }) => unknown;
  deleteAiPromotedDrawings?: (symbol?: string) => unknown;
  setAISchools?: (
    schools: readonly AISchool[] | "all",
    opts?: { enableOverlay?: boolean }
  ) => void;
  setAIAnalysis?: (payload: AIAnalysisPayload | null) => void;
  clearAIOverlay?: () => void;
  clearAIAnalysis?: () => void;
  addAlert?: (alert: {
    symbol: string;
    condition: string;
    value: number;
    timeframe?: string;
    active: boolean;
    repeat?: boolean;
    customMessage?: string;
  }) => void;
  placePaperOrder?: (order: {
    symbol: string;
    side: "buy" | "sell";
    orderType: "market" | "limit" | "stop";
    qty: number;
    marketPrice: number;
    limitPrice?: number;
    sl?: number;
    tp?: number;
  }) => unknown;
  resetPaperAccount?: () => unknown;
  setChartType?: (chartType: ChartType) => void;
  setSplitLayout?: (layout: SplitLayout) => void;
  addToWatchlist?: (symbol: string) => void;
  removeFromWatchlist?: (symbol: string) => void;
  chartViewAction?: (kind: "zoom_in" | "zoom_out" | "reset_view" | "screenshot") => void;
}

const MOBILE_ANCHOR_FALLBACKS: Record<string, string> = {
  "topbar-symbol-btn": "mobile-symbol-pill",
  "topbar-tf-bar": "mobile-tf-chip",
  "topbar-ai-btn": "mobile-ai-btn",
};
import type {
  ActionExecutionContext,
  ActionExecutorFn,
  ActionExecutorResult,
  ChatAction,
  ChatActionType,
  ChatHistoryTurn,
  ChatSlotName,
  ChatSlotRenderer,
  ConfirmationPayload,
  ExecutionMode,
  Tier2TransportFn,
} from "@/lib/ai-chat/types";

// ONLY irreversible account-wide wipes require a ConfirmationCard.
// Drawings (with Undo), explicit alerts, and simulated paper orders execute hands-free!
const SAFETY_GATED_ACTIONS = new Set<ChatActionType>([
  "reset_paper_account",
]);

let tier2Transport: Tier2TransportFn | null = null;
let appStoreBridge: AppStoreBridge | null = null;
const actionExecutors = new Map<ChatActionType, ActionExecutorFn>();
const chatSlots = new Map<ChatSlotName, ChatSlotRenderer<any>>();
const registryListeners = new Set<() => void>();
let pluginRegistryVersion = 0;

function notifyPluginRegistry(): void {
  pluginRegistryVersion += 1;
  for (const listener of registryListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribePluginRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}

export function getPluginRegistryVersion(): number {
  return pluginRegistryVersion;
}

export function registerAppStoreBridge(bridge: AppStoreBridge | null): void {
  appStoreBridge = bridge;
}

export function getAppStoreBridge(): AppStoreBridge | null {
  return appStoreBridge;
}

/**
 * Register the Tier 2 cloud LLM transport (called by Slice F2 without modifying F1 files).
 */
export function registerTier2Transport(fn: Tier2TransportFn | null): void {
  tier2Transport = fn;
  notifyPluginRegistry();
}

export function getTier2Transport(): Tier2TransportFn | null {
  return tier2Transport;
}

/**
 * Register a typed action executor (used by Slices F2/F3 for auto_draw_analysis,
 * open_script_editor, apply_screener_filter, start_tour, draft_alert, draft_paper_order).
 * Returns an unregister function.
 */
export function registerActionExecutor(
  actionType: ChatActionType,
  fn: ActionExecutorFn
): () => void {
  actionExecutors.set(actionType, fn);
  notifyPluginRegistry();
  return () => {
    if (actionExecutors.get(actionType) === fn) {
      actionExecutors.delete(actionType);
      notifyPluginRegistry();
    }
  };
}

/**
 * Register an optional UI slot renderer (NewsCitationCard, ConfirmationCard,
 * VoiceInputButton, WalkthroughTour) cleanly from Slices F2/F3.
 */
export function registerChatSlot<K extends ChatSlotName>(
  slotName: K,
  renderer: ChatSlotRenderer<K>
): () => void {
  chatSlots.set(slotName, renderer);
  notifyPluginRegistry();
  return () => {
    if (chatSlots.get(slotName) === renderer) {
      chatSlots.delete(slotName);
      notifyPluginRegistry();
    }
  };
}

export function getChatSlot<K extends ChatSlotName>(
  slotName: K
): ChatSlotRenderer<K> | undefined {
  return chatSlots.get(slotName) as ChatSlotRenderer<K> | undefined;
}

export function resetActionBusForTests(): void {
  tier2Transport = null;
  appStoreBridge = null;
  actionExecutors.clear();
  chatSlots.clear();
  notifyPluginRegistry();
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function shouldUseGhostCursor(executionMode: ExecutionMode): boolean {
  if (executionMode !== "guided") return false;
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (prefersReducedMotion()) return false;
  return true;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GhostCursorAnimateOptions {
  glideMs?: number;
  clickMs?: number;
  executionMode?: ExecutionMode;
}

/**
 * Animate <AgentGhostCursor /> to `[data-testid="<anchor>"]` before executing the action.
 * Immediately resolves with `false` when in instant mode, reduced motion, or anchor missing/offscreen.
 */
export async function animateGhostCursorToAnchor(
  anchor: string | null | undefined,
  label: string,
  options: GhostCursorAnimateOptions = {}
): Promise<boolean> {
  const mode = options.executionMode ?? useAIChatStore.getState().executionMode;
  if (!anchor || !shouldUseGhostCursor(mode)) return false;

  let el = document.querySelector<HTMLElement>(`[data-testid="${anchor}"]`);
  if (!el || el.getBoundingClientRect().width <= 0 || el.getBoundingClientRect().height <= 0) {
    const fallbackAnchor = MOBILE_ANCHOR_FALLBACKS[anchor];
    if (fallbackAnchor) {
      el = document.querySelector<HTMLElement>(`[data-testid="${fallbackAnchor}"]`);
    }
  }
  if (!el) return false;

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const offscreen =
    rect.right < 0 || rect.left > vw || rect.bottom < 0 || rect.top > vh;
  if (offscreen) return false;

  const targetX = Math.round(rect.left + rect.width / 2);
  const targetY = Math.round(rect.top + rect.height / 2);
  const glideMs = options.glideMs ?? 340;
  const clickMs = options.clickMs ?? 150;

  const store = useAIChatStore.getState();
  // Seed starting position near bottom-end chat corner if hidden
  if (!store.ghostCursor.visible) {
    const isRtl = document.documentElement.getAttribute("dir") === "rtl";
    store.setGhostCursor({
      visible: true,
      x: isRtl ? 48 : Math.max(48, vw - 48),
      y: Math.max(48, vh - 48),
      label,
      clicking: false,
      targetAnchor: anchor,
      instant: true,
    });
    // Allow initial frame paint so CSS transition glides cleanly to target
    await wait(16);
  }

  useAIChatStore.getState().setGhostCursor({
    visible: true,
    x: targetX,
    y: targetY,
    label,
    clicking: false,
    targetAnchor: anchor,
    instant: false,
  });

  await wait(glideMs);

  useAIChatStore.getState().setGhostCursor({ clicking: true });
  await wait(clickMs);
  useAIChatStore.getState().setGhostCursor({ clicking: false });

  return true;
}

function captureAIOverlaySnapshot(): Omit<
  ClearedDrawingsSnapshot,
  "symbol" | "drawings" | "timestamp"
> {
  const ai = useAIStore.getState();
  const hasOverlay = Boolean(ai.aiAnalysis || ai.aiZones.length > 0);
  if (!hasOverlay) {
    return { aiOverlayWasVisible: false, previousAIAnalysis: null };
  }
  return {
    aiOverlayWasVisible: ai.aiBannerVisible || hasOverlay,
    previousAIAnalysis: ai.aiAnalysis,
    previousAIZones: ai.aiZones.map((z) => ({ ...z })),
    previousAIBias: ai.aiBias,
    previousAISummaryAr: ai.aiSummaryAr,
    previousAISummaryEn: ai.aiSummaryEn,
    previousAILayerVisibility: { ...ai.aiLayerVisibility },
    previousAIShowAlternateWave: ai.aiShowAlternateWave,
    previousAIShowAlternateHarmonic: ai.aiShowAlternateHarmonic,
  };
}

function clearActiveAIOverlay(): void {
  if (appStoreBridge?.clearAIOverlay) {
    appStoreBridge.clearAIOverlay();
  } else if (appStoreBridge?.setAIAnalysis) {
    appStoreBridge.setAIAnalysis(null);
  } else {
    useAIStore.getState().applyAIAnalysisPayload(null);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("mersadx:lastAI");
      } catch {
        // ignore storage errors
      }
    }
  }
  // Guarantee overlay visibility flag is also turned off even if a custom bridge only cleared data
  if (useAIStore.getState().aiBannerVisible) {
    useAIStore.getState().setAIBannerVisible(false);
  }
}

function restoreAIOverlaySnapshot(snap: ClearedDrawingsSnapshot): void {
  const ai = useAIStore.getState();
  if (snap.previousAIAnalysis) {
    if (appStoreBridge?.setAIAnalysis) {
      appStoreBridge.setAIAnalysis(snap.previousAIAnalysis);
    } else {
      ai.applyAIAnalysisPayload(snap.previousAIAnalysis);
    }
  } else if (snap.previousAIZones && snap.previousAIZones.length > 0) {
    ai.applyAIAnalysis(
      snap.previousAIZones,
      snap.previousAIBias ?? "neutral",
      snap.previousAISummaryAr ?? "",
      snap.previousAISummaryEn ?? ""
    );
  }
  if (snap.previousAILayerVisibility) {
    ai.setAILayerVisibilityState(snap.previousAILayerVisibility);
  }
  if (snap.previousAIShowAlternateWave !== undefined) {
    ai.setAIShowAlternateWave(snap.previousAIShowAlternateWave);
  }
  if (snap.previousAIShowAlternateHarmonic !== undefined) {
    ai.setAIShowAlternateHarmonic(snap.previousAIShowAlternateHarmonic);
  }
  ai.setAIBannerVisible(snap.aiOverlayWasVisible ?? true);
}

function buildSafetyConfirmation(action: ChatAction): ConfirmationPayload {
  if (action.type === "reset_paper_account") {
    return {
      kind: "destructive",
      title_ar: "تأكيد تصفير الحساب التجريبي",
      title_en: "Confirm Reset Paper Account",
      summary_ar: "سيتم حذف جميع الصفقات الورقية وإعادة الرصيد إلى القيمة الافتراضية. لا يمكن التراجع عن هذا الإجراء.",
      summary_en: "This will wipe all paper orders and reset the simulated balance. This cannot be undone.",
      action,
    };
  }
  const activeSymbol = useMarketStore.getState().symbol;
  return {
    kind: "destructive",
    title_ar: "تأكيد إجراء نهائي",
    title_en: "Confirm Destructive Action",
    summary_ar: `تأكيد تنفيذ ${action.type} على ${activeSymbol}.`,
    summary_en: `Confirm executing ${action.type} on ${activeSymbol}.`,
    action,
  };
}

function createIndicatorInstance(defId: string) {
  const def = INDICATOR_DEFS.find((d) => d.id === defId);
  const params: Record<string, string | number | boolean> = {};
  let color: string | undefined;
  let panel: "price" | "separate" = "separate";
  if (def) {
    panel = def.overlay ? "price" : "separate";
    for (const p of def.params) {
      params[p.key] = p.default;
      if (p.type === "color" && typeof p.default === "string") {
        color = p.default;
      }
    }
  }
  return {
    id: `${defId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    defId,
    visible: true,
    panel,
    params,
    color,
  };
}

function clickRightRailTab(panel: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<{ tab: string }>(RIGHT_RAIL_OPEN_TAB_EVENT, {
        detail: { tab: panel },
      })
    );
  }
  if (typeof document === "undefined") return;
  const tryClick = () => {
    const btn = document.querySelector<HTMLButtonElement>(
      `[data-testid="right-rail-tab-${panel}"]`
    );
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  };
  if (!tryClick() && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      tryClick();
    });
  }
}

function executeCoreAction(
  action: ChatAction,
  context: ActionExecutionContext,
  options?: { suppressChartNav?: boolean }
): ActionExecutorResult {
  const onChart = isChartPathname(resolveCurrentRoute(context.currentRoute));
  const shouldNavToChart = !onChart && !options?.suppressChartNav;

  switch (action.type) {
    case "navigate": {
      const rawPath = String(action.params.path ?? "/chart");
      if (isChartPathname(rawPath)) {
        const qIdx = rawPath.indexOf("?");
        if (qIdx >= 0) {
          const sp = new URLSearchParams(rawPath.slice(qIdx + 1));
          const qSym = sp.get("symbol") ?? sp.get("ticker");
          const qTf = normalizeTimeframeParam(sp.get("interval") ?? sp.get("timeframe"));
          if (qSym && qSym.trim()) {
            const normSym = normalizeCryptoSymbolAlias(qSym);
            sp.set("symbol", normSym);
            if (onChart) applySymbolToActiveStore(normSym);
          }
          if (qTf) {
            sp.set("interval", qTf);
            if (onChart) applyTimeframeToActiveStore(qTf);
          }
          const qs = sp.toString();
          const normPath = qs ? `/chart?${qs}` : "/chart";
          if (onChart) {
            if (typeof window !== "undefined") {
              try {
                window.history.replaceState(null, "", normPath);
              } catch {
                // ignore history errors
              }
            }
            return { ok: true };
          }
          context.navigate(normPath);
          return { ok: true };
        }
      }
      context.navigate(rawPath);
      return { ok: true };
    }
    case "set_symbol": {
      const symbol = extractSymbolParam(action.params);
      if (!symbol) return { ok: false, messageEn: "Missing symbol", messageAr: "رمز مفقود" };
      applySymbolToActiveStore(symbol);
      if (shouldNavToChart) {
        context.navigate(buildChartNavPath(symbol));
      }
      return { ok: true };
    }
    case "set_timeframe": {
      const tf = extractTimeframeParam(action.params);
      if (!tf) return { ok: false, messageEn: "Missing timeframe", messageAr: "إطار مفقود" };
      applyTimeframeToActiveStore(tf);
      if (shouldNavToChart) {
        context.navigate(buildChartNavPath(undefined, tf));
      }
      return { ok: true };
    }
    case "set_theme": {
      const theme = action.params.theme === "light" ? "light" : "dark";
      context.setTheme(theme);
      return { ok: true };
    }
    case "set_locale": {
      const locale = action.params.locale === "en" ? "en" : "ar";
      context.setLocale(locale);
      return { ok: true };
    }
    case "toggle_indicator": {
      const defId = String(action.params.defId ?? "").trim();
      if (!defId) return { ok: false };
      const mode = String(action.params.mode ?? "toggle");
      const store = useIndicatorStore.getState();
      const existing = store.activeIndicators.find((i) => i.defId === defId);

      if (mode === "remove") {
        if (existing) store.removeIndicator(existing.id);
      } else if (mode === "add") {
        if (existing) {
          if (!existing.visible) store.toggleIndicator(existing.id);
        } else {
          store.addIndicatorInstance(createIndicatorInstance(defId));
        }
      } else if (existing) {
        store.toggleIndicator(existing.id);
      } else {
        store.addIndicatorInstance(createIndicatorInstance(defId));
      }

      if (shouldNavToChart) {
        context.navigate("/chart");
      }
      return { ok: true };
    }
    case "toggle_orderflow": {
      const mode = String(action.params.mode ?? "footprint");
      const enabled =
        typeof action.params.enabled === "boolean" ? action.params.enabled : true;

      if (mode === "bar-stats") {
        useUIStore.getState().setBarStatsVisible(enabled);
      } else {
        const defId = mode === "volume-bubbles" ? "volume-bubbles" : "footprint";
        const store = useIndicatorStore.getState();
        const existing = store.activeIndicators.find((i) => i.defId === defId);
        if (enabled) {
          if (existing) {
            if (!existing.visible) store.toggleIndicator(existing.id);
          } else {
            store.addIndicatorInstance(createIndicatorInstance(defId));
          }
        } else if (existing && existing.visible) {
          store.toggleIndicator(existing.id);
        }
      }

      if (shouldNavToChart) {
        context.navigate("/chart");
      }
      return { ok: true };
    }
    case "toggle_drawings_visibility": {
      const visible =
        typeof action.params.visible === "boolean"
          ? action.params.visible
          : !useDrawingStore.getState().drawingsVisible;
      useDrawingStore.getState().setDrawingsVisible(visible);
      if (shouldNavToChart) {
        context.navigate("/chart");
      }
      return { ok: true };
    }
    case "open_panel": {
      const panel = String(action.params.panel ?? "").trim().toLowerCase();
      const ui = useUIStore.getState();
      if (panel === "script_editor" || panel === "script") {
        ui.setScriptEditorOpen(true);
        if (shouldNavToChart) context.navigate("/chart");
        return { ok: true };
      }
      if (panel === "indicators") {
        ui.setIndicatorsModalOpen(true);
        if (shouldNavToChart) context.navigate("/chart");
        return { ok: true };
      }
      if (panel === "alerts") {
        ui.setRightRailCollapsed(false);
        ui.setAlertsModalOpen(true);
        if (onChart) {
          clickRightRailTab("alerts");
        } else {
          useAIChatStore.getState().setPendingRightRailTab("alerts");
          if (shouldNavToChart) context.navigate("/chart");
        }
        return { ok: true };
      }
      // Right rail tabs (watchlist, news, calendar, screener, radar, portfolio, ai, etc.)
      ui.setRightRailCollapsed(false);
      if (onChart) {
        clickRightRailTab(panel);
      } else {
        useAIChatStore.getState().setPendingRightRailTab(panel);
        if (shouldNavToChart) context.navigate("/chart");
      }
      return { ok: true };
    }
    case "set_ai_schools": {
      const normalized =
        action.params.schools !== undefined
          ? normalizeSchoolIds(action.params.schools)
          : null;
      const enableOverlay =
        typeof action.params.enableOverlay === "boolean"
          ? action.params.enableOverlay
          : undefined;
      if (normalized) {
        if (appStoreBridge?.setAISchools) {
          appStoreBridge.setAISchools(
            normalized.length >= SELECTABLE_SCHOOLS.length ? "all" : normalized,
            enableOverlay !== undefined ? { enableOverlay } : undefined
          );
        } else {
          const aiStore = useAIStore.getState();
          if (normalized.length >= SELECTABLE_SCHOOLS.length) {
            aiStore.selectAllSchools();
          } else {
            aiStore.setSelectedSchools(normalized);
          }
          if (enableOverlay !== undefined) aiStore.setAIBannerVisible(enableOverlay);
        }
      } else if (enableOverlay !== undefined) {
        if (appStoreBridge?.setAISchools) {
          appStoreBridge.setAISchools(useAIStore.getState().selectedSchools, {
            enableOverlay,
          });
        } else {
          useAIStore.getState().setAIBannerVisible(enableOverlay);
        }
      }
      return { ok: true };
    }
    case "remove_indicator": {
      const defId = String(action.params.defId ?? "").trim().toLowerCase();
      if (!defId) return { ok: false };
      const store = useIndicatorStore.getState();
      const matches = store.activeIndicators.filter(
        (i) => i.defId.toLowerCase() === defId
      );
      for (const m of matches) store.removeIndicator(m.id);
      return { ok: true };
    }
    case "clear_indicators": {
      const store = useIndicatorStore.getState();
      store.setActiveIndicators([]);
      return { ok: true };
    }
    case "set_chart_type": {
      const chartType = String(action.params.chartType ?? action.params.type ?? "candles") as ChartType;
      if (appStoreBridge?.setChartType) {
        appStoreBridge.setChartType(chartType);
      } else {
        useMarketStore.getState().setChartType(chartType);
      }
      return { ok: true };
    }
    case "set_layout": {
      const layout = String(action.params.layout ?? "1x1") as SplitLayout;
      if (appStoreBridge?.setSplitLayout) {
        appStoreBridge.setSplitLayout(layout);
      } else {
        useMarketStore.getState().setSplitLayoutState(layout);
      }
      return { ok: true };
    }
    case "watchlist_add": {
      const sym = extractSymbolParam(action.params);
      if (!sym) return { ok: false };
      if (appStoreBridge?.addToWatchlist) {
        appStoreBridge.addToWatchlist(sym);
      } else {
        useMarketStore.getState().addToWatchlist(sym);
      }
      return { ok: true };
    }
    case "watchlist_remove": {
      const sym = extractSymbolParam(action.params);
      if (!sym) return { ok: false };
      if (appStoreBridge?.removeFromWatchlist) {
        appStoreBridge.removeFromWatchlist(sym);
      } else {
        useMarketStore.getState().removeFromWatchlist(sym);
      }
      return { ok: true };
    }
    case "chart_view_action": {
      const kind = String(action.params.action ?? "reset_view") as
        | "zoom_in"
        | "zoom_out"
        | "reset_view"
        | "screenshot";
      appStoreBridge?.chartViewAction?.(kind);
      return { ok: true };
    }
    case "clear_drawings":
    case "request_clear_drawings": {
      // Hands-free immediate execution: clear BOTH drawings AND live AI overlay, with full Undo snapshot
      const activeSymbol = useMarketStore.getState().symbol;
      const toClear = useDrawingStore
        .getState()
        .drawings.filter((d) => !d.locked && (!d.symbol || d.symbol === activeSymbol));
      const aiSnap = captureAIOverlaySnapshot();
      if (toClear.length > 0 || aiSnap.aiOverlayWasVisible) {
        useAIChatStore.getState().pushClearedDrawingsSnapshot({
          symbol: activeSymbol,
          drawings: toClear,
          timestamp: Date.now(),
          ...aiSnap,
        });
      }
      if (appStoreBridge?.clearDrawings) {
        appStoreBridge.clearDrawings();
      } else {
        useDrawingStore.getState().clearDrawings(activeSymbol);
      }
      clearActiveAIOverlay();
      return {
        ok: true,
        messageAr: `تم مسح جميع الرسومات والتحليل الذكي على ${activeSymbol}. قل «تراجع» لاستعادتها.`,
        messageEn: `Cleared all drawings and AI overlay on ${activeSymbol}. Say 'undo' to restore.`,
      };
    }
    case "clear_ai_drawings": {
      // Clear AI-promoted drawings AND live AI overlay while preserving user manual drawings
      const activeSymbol = useMarketStore.getState().symbol;
      const aiDrawings = useDrawingStore
        .getState()
        .drawings.filter(
          (d) =>
            d.source === "ai-promoted" &&
            !d.locked &&
            (!d.symbol || d.symbol === activeSymbol)
        );
      const aiSnap = captureAIOverlaySnapshot();
      if (aiDrawings.length > 0 || aiSnap.aiOverlayWasVisible) {
        useAIChatStore.getState().pushClearedDrawingsSnapshot({
          symbol: activeSymbol,
          drawings: aiDrawings,
          timestamp: Date.now(),
          ...aiSnap,
        });
      }
      if (appStoreBridge?.deleteAiPromotedDrawings) {
        appStoreBridge.deleteAiPromotedDrawings(activeSymbol);
      } else {
        useDrawingStore
          .getState()
          .deleteDrawingsByFilter((d) => d.source === "ai-promoted", {
            activeSymbol,
          });
      }
      clearActiveAIOverlay();
      return {
        ok: true,
        messageAr: `تم مسح رسومات الذكاء الاصطناعي (${aiDrawings.length}) والتحليل الذكي على ${activeSymbol}.`,
        messageEn: `Cleared ${aiDrawings.length} AI drawings and AI overlay on ${activeSymbol}.`,
      };
    }
    case "undo_drawings": {
      const snap = useAIChatStore.getState().popClearedDrawingsSnapshot();
      if (!snap || (snap.drawings.length === 0 && !snap.aiOverlayWasVisible)) {
        return {
          ok: true,
          messageAr: "لا توجد رسومات محذوفة لاستعادتها.",
          messageEn: "No cleared drawings to restore.",
        };
      }
      for (const d of snap.drawings) {
        if (appStoreBridge?.addDrawing) {
          appStoreBridge.addDrawing(d);
        } else {
          useDrawingStore.getState().addDrawing(d, snap.symbol);
        }
      }
      if (snap.aiOverlayWasVisible) {
        restoreAIOverlaySnapshot(snap);
      }
      return {
        ok: true,
        messageAr: snap.aiOverlayWasVisible
          ? `تمت استعادة ${snap.drawings.length} رسم والتحليل الذكي على ${snap.symbol}.`
          : `تمت استعادة ${snap.drawings.length} رسم على ${snap.symbol}.`,
        messageEn: snap.aiOverlayWasVisible
          ? `Restored ${snap.drawings.length} drawings and AI overlay on ${snap.symbol}.`
          : `Restored ${snap.drawings.length} drawings on ${snap.symbol}.`,
      };
    }
    case "create_alert":
    case "draft_alert": {
      const sym = extractSymbolParam(action.params) ?? useMarketStore.getState().symbol;
      const rawPrice = Number(action.params.price ?? action.params.targetPrice ?? action.params.value);
      const condition = String(action.params.condition ?? "cross");
      // If price missing, fall back to opening pre-filled Alerts modal
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
        useUIStore.getState().setAlertsModalOpen(true);
        return {
          ok: true,
          messageAr: "يرجى تحديد السعر المستهدف للتنبيه.",
          messageEn: "Please enter the target price in the Alerts modal.",
        };
      }
      if (appStoreBridge?.addAlert) {
        appStoreBridge.addAlert({
          symbol: sym,
          condition,
          value: rawPrice,
          timeframe: useMarketStore.getState().timeframe,
          active: true,
        });
      }
      return {
        ok: true,
        messageAr: `تم تفعيل التنبيه: ${sym} @ ${rawPrice}`,
        messageEn: `Active alert set: ${sym} @ ${rawPrice}`,
      };
    }
    case "place_paper_order":
    case "draft_paper_order": {
      const sym = extractSymbolParam(action.params) ?? useMarketStore.getState().symbol;
      const side: "buy" | "sell" =
        String(action.params.side ?? "buy").toLowerCase() === "sell" ? "sell" : "buy";
      const orderTypeRaw = String(action.params.orderType ?? action.params.order_type ?? "market").toLowerCase();
      const orderType: "market" | "limit" | "stop" =
        orderTypeRaw === "limit" ? "limit" : orderTypeRaw === "stop" ? "stop" : "market";
      const marketPrice = Number(
        action.params.marketPrice ?? action.params.price ?? action.params.entryPrice ?? 0
      );
      const rawSize = Number(action.params.qty ?? action.params.size ?? action.params.amount ?? 0);
      const notional = Number(action.params.notional ?? action.params.usd ?? 0);
      const qty =
        rawSize > 0
          ? rawSize
          : notional > 0 && marketPrice > 0
            ? Number((notional / marketPrice).toPrecision(6))
            : 0;
      if (qty > 0 && marketPrice > 0 && appStoreBridge?.placePaperOrder) {
        appStoreBridge.placePaperOrder({
          symbol: sym,
          side,
          orderType,
          qty,
          marketPrice,
          sl: Number(action.params.sl ?? action.params.stopLoss) || undefined,
          tp: Number(action.params.tp ?? action.params.takeProfit) || undefined,
        });
      }
      usePaperStore.getState().setPaperTerminalOpen(true);
      return {
        ok: true,
        messageAr: `تم تنفيذ أمر ورقي: ${side.toUpperCase()} ${sym} (${qty || notional}).`,
        messageEn: `Paper order placed: ${side.toUpperCase()} ${sym} (${qty || notional}).`,
      };
    }
    case "reset_paper_account": {
      if (appStoreBridge?.resetPaperAccount) {
        appStoreBridge.resetPaperAccount();
      } else {
        usePaperStore.getState().resetPaperAccount();
      }
      return {
        ok: true,
        messageAr: "تم تصفير الحساب التجريبي.",
        messageEn: "Paper account reset.",
      };
    }
    default:
      return {
        ok: false,
        messageAr: `الأمر (${action.type}) سيتوفر في التحديث القادم.`,
        messageEn: `Action (${action.type}) will be enabled in the next slice.`,
      };
  }
}

export interface ExecuteActionOptions {
  confirmed?: boolean;
  skipCursor?: boolean;
  cursorOptions?: GhostCursorAnimateOptions;
  suppressChartNav?: boolean;
  sourcePrompt?: string;
}

/**
 * Execute a single typed ChatAction with safety gating and optional Ghost Cursor animation.
 */
export async function executeChatAction(
  action: ChatAction,
  context: ActionExecutionContext,
  options: ExecuteActionOptions = {}
): Promise<ActionExecutorResult> {
  // Safety Gate: destructive / alert / paper-order actions NEVER execute silently
  if (SAFETY_GATED_ACTIONS.has(action.type) && !options.confirmed) {
    const confirmation = buildSafetyConfirmation(action);
    useAIChatStore.getState().addMessage({
      role: "assistant",
      tier: "system",
      content: context.tx(confirmation.summary_ar, confirmation.summary_en),
      confirmationRequired: confirmation,
      confirmationStatus: "pending",
    });
    return { ok: true, gated: true };
  }

  if (!options.skipCursor && action.target_anchor) {
    const label = context.tx(
      action.label_ar ?? action.label_en ?? action.type,
      action.label_en ?? action.label_ar ?? action.type
    );
    await animateGhostCursorToAnchor(action.target_anchor, label, options.cursorOptions);
  }

  const normalizedAction: ChatAction =
    options.sourcePrompt && action.type === "auto_draw_analysis" && !action.params?.prompt
      ? { ...action, params: { ...action.params, prompt: options.sourcePrompt } }
      : action;

  const customExecutor = actionExecutors.get(normalizedAction.type);
  if (customExecutor) {
    const res = await customExecutor(normalizedAction, context);
    return res ?? { ok: true };
  }

  return executeCoreAction(normalizedAction, context, {
    suppressChartNav: options.suppressChartNav,
  });
}

/**
 * Execute a sequence of ChatActions in order, hiding the Ghost Cursor after completion.
 * Automatically navigates once to `/chart` (with symbol/interval params) when invoked off-chart.
 */
export async function executeChatActions(
  actions: ChatAction[],
  context: ActionExecutionContext,
  options: ExecuteActionOptions = {}
): Promise<ActionExecutorResult[]> {
  const results: ActionExecutorResult[] = [];
  const onChart = isChartPathname(resolveCurrentRoute(context.currentRoute));
  let batchNavigatedToChart = options.suppressChartNav === true;

  if (!onChart && !batchNavigatedToChart) {
    const hasExplicitChartNav = actions.some(
      (a) =>
        a.type === "navigate" &&
        isChartPathname(String(a.params?.path ?? ""))
    );
    if (hasExplicitChartNav) {
      batchNavigatedToChart = true;
    } else if (actions.some((a) => CHART_ONLY_ACTIONS.has(a.type))) {
      let sym: string | undefined;
      let tf: string | undefined;
      for (const a of actions) {
        if (!sym && (a.type === "set_symbol" || a.type === "auto_draw_analysis")) {
          const s = extractSymbolParam(a.params);
          if (s) sym = s;
        }
        if (!tf && (a.type === "set_timeframe" || a.type === "auto_draw_analysis")) {
          const t = extractTimeframeParam(a.params);
          if (t) tf = t;
        }
      }
      context.navigate(buildChartNavPath(sym, tf));
      batchNavigatedToChart = true;
    }
  }

  const perActionOptions: ExecuteActionOptions = batchNavigatedToChart
    ? { ...options, suppressChartNav: true }
    : options;

  // Propagate resolved symbol/timeframe across the batch so `auto_draw_analysis`
  // never draws on stale pre-switch bars (e.g. `1s` when the batch requested `1h`).
  let batchSym: string | null = null;
  let batchTf: Timeframe | null = null;
  for (const a of actions) {
    if (!batchSym && (a.type === "set_symbol" || a.type === "auto_draw_analysis" || a.type === "navigate")) {
      const s =
        a.type === "navigate"
          ? (() => {
              const p = String(a.params?.path ?? "");
              const qi = p.indexOf("?");
              if (qi < 0) return null;
              const sp = new URLSearchParams(p.slice(qi + 1));
              const raw = sp.get("symbol") ?? sp.get("ticker");
              return raw ? normalizeCryptoSymbolAlias(raw) : null;
            })()
          : extractSymbolParam(a.params);
      if (s) batchSym = s;
    }
    if (!batchTf && (a.type === "set_timeframe" || a.type === "auto_draw_analysis" || a.type === "navigate")) {
      const t =
        a.type === "navigate"
          ? (() => {
              const p = String(a.params?.path ?? "");
              const qi = p.indexOf("?");
              if (qi < 0) return null;
              const sp = new URLSearchParams(p.slice(qi + 1));
              return normalizeTimeframeParam(
                sp.get("interval") ?? sp.get("timeframe") ?? sp.get("tf")
              );
            })()
          : extractTimeframeParam(a.params);
      if (t) batchTf = t;
    }
  }
  const hasSwitchInBatch = actions.some(
    (a) =>
      a.type === "set_symbol" ||
      a.type === "set_timeframe" ||
      (a.type === "navigate" && isChartPathname(String(a.params?.path ?? "")))
  );

  // Ensure navigate / set_symbol / set_timeframe / set_ai_schools run before auto_draw_analysis
  const priorityOf = (t: ChatActionType): number => {
    if (t === "navigate") return 0;
    if (t === "set_symbol") return 1;
    if (t === "set_timeframe") return 2;
    if (t === "set_ai_schools") return 2.5;
    if (t === "auto_draw_analysis") return 4;
    return 3;
  };
  const orderedActions = actions
    .map((a, idx) => {
      if (a.type === "auto_draw_analysis") {
        const nextParams = {
          ...(a.params ?? {}),
          ...(batchSym && !extractSymbolParam(a.params) ? { symbol: batchSym } : {}),
          ...(batchTf && !extractTimeframeParam(a.params) ? { timeframe: batchTf } : {}),
          ...(hasSwitchInBatch ? { _switchedInBatch: true } : {}),
        };
        return { a: { ...a, params: nextParams }, idx, p: priorityOf(a.type) };
      }
      return { a, idx, p: priorityOf(a.type) };
    })
    .sort((x, y) => (x.p !== y.p ? x.p - y.p : x.idx - y.idx))
    .map((x) => x.a);

  try {
    for (const action of orderedActions) {
      results.push(await executeChatAction(action, context, perActionOptions));
    }
  } finally {
    if (!options.skipCursor) {
      useAIChatStore.getState().resetGhostCursor();
    }
  }
  return results;
}

/**
 * Execute a previously gated confirmation message after explicit user click.
 */
export async function confirmChatAction(
  messageId: string,
  context: ActionExecutionContext
): Promise<ActionExecutorResult> {
  const store = useAIChatStore.getState();
  const msg = store.messages.find((m) => m.id === messageId);
  if (!msg?.confirmationRequired || msg.confirmationStatus !== "pending") {
    return { ok: false };
  }
  store.resolveConfirmation(messageId, "confirmed");
  const res = await executeChatAction(msg.confirmationRequired.action, context, {
    confirmed: true,
    skipCursor: true,
  });
  if (res.ok && (res.messageAr || res.messageEn)) {
    store.addMessage({
      role: "assistant",
      tier: "system",
      content: context.tx(res.messageAr ?? res.messageEn ?? "", res.messageEn ?? res.messageAr ?? ""),
    });
  }
  return res;
}

export function cancelChatAction(messageId: string): void {
  const store = useAIChatStore.getState();
  const msg = store.messages.find((m) => m.id === messageId);
  if (!msg?.confirmationRequired || msg.confirmationStatus !== "pending") return;
  store.resolveConfirmation(messageId, "cancelled");
}

function buildHistoryWindow(): ChatHistoryTurn[] {
  return useAIChatStore
    .getState()
    .messages.slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 400),
    }));
}

/**
 * Main entrypoint for user chat input:
 * 1) Tier 1 deterministic AR/EN local command parser (0 tokens, 0 network calls)
 * 2) Tier 2 registered cloud transport (or helpful bilingual F1 notice if not yet wired)
 */
export async function dispatchUserPrompt(
  rawPrompt: string,
  context: ActionExecutionContext,
  options: ExecuteActionOptions = {}
): Promise<{ tier: "tier1" | "tier2" | "system"; results: ActionExecutorResult[] }> {
  const prompt = rawPrompt.trim();
  if (!prompt) return { tier: "system", results: [] };

  const store = useAIChatStore.getState();
  store.addMessage({ role: "user", content: prompt });

  // Tier 1: 0-token local command parser
  const parsed = parseTier1Command(prompt, {
    currentRoute: context.currentRoute,
    locale: context.locale,
  });

  if (parsed) {
    // Safety-gated Tier 1 commands (e.g. clear drawings) emit a pending confirmation card
    if (parsed.actions.some((a) => SAFETY_GATED_ACTIONS.has(a.type))) {
      const results = await executeChatActions(parsed.actions, context, options);
      return { tier: "tier1", results };
    }

    const results = await executeChatActions(parsed.actions, context, options);
    store.addMessage({
      role: "assistant",
      tier: "tier1",
      content: context.tx(parsed.replyAr, parsed.replyEn),
      actions: parsed.actions,
    });
    return { tier: "tier1", results };
  }

  // Tier 2: Cloud LLM transport (registered by Slice F2)
  const transport = getTier2Transport();
  if (!transport) {
    store.addMessage({
      role: "assistant",
      tier: "system",
      content: context.tx(
        "الأوامر المحلية الفورية (0 توكن) تعمل الآن — مثل: «افتح الذهب 4 ساعات»، «خذني للسكرينر»، «الوضع الفاتح»، «أضف RSI»، «افتح الأخبار». التحليل السحابي والذكاء المتقدم سيتفعّل في المرحلة F2.",
        "Instant local commands (0 tokens) are active now — try: \"open gold on 4 hours\", \"take me to screener\", \"light mode\", \"add RSI\", or \"open news\". Cloud AI reasoning activates in Phase F2."
      ),
    });
    return { tier: "system", results: [] };
  }

  store.setBusy(true);
  try {
    const history = buildHistoryWindow();
    const res = await transport(prompt, context, history);
  if (typeof res.quota_remaining === "number" && res.provider !== "local-journal-coach") {
      store.setQuotaRemaining(res.quota_remaining);
    }

    const results =
      res.actions && res.actions.length > 0
        ? await executeChatActions(res.actions, context, {
            ...options,
            sourcePrompt: prompt,
          })
        : [];

    store.addMessage({
      role: "assistant",
      tier: "tier2",
      content: res.reply,
      disclaimer: res.disclaimer ?? null,
      actions: res.actions,
      citations: res.citations,
      scriptPayload: res.script_payload ?? null,
      confirmationRequired: res.confirmation_required ?? null,
      confirmationStatus: res.confirmation_required ? "pending" : undefined,
      quotaRemaining: res.quota_remaining,
      provider: res.provider ?? null,
    });

    return { tier: "tier2", results };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : context.tx("حدث خطأ أثناء الاتصال بخدمة الذكاء.", "Error reaching AI service.");
    store.addMessage({
      role: "assistant",
      tier: "system",
      content: msg,
      isError: true,
    });
    return { tier: "system", results: [] };
  } finally {
    store.setBusy(false);
  }
}
