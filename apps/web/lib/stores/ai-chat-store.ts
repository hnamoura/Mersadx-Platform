"use client";

import { create } from "zustand";
import type {
  ActiveScriptContext,
  ChatMessage,
  ConfirmationStatus,
  ExecutionMode,
  GhostCursorState,
  QuantContextPayload,
} from "@/lib/ai-chat/types";
import type { Drawing } from "@/lib/stores/drawing-store";
import type {
  AIAnalysisPayload,
  AILayerVisibility,
  AISchool,
  AIZone,
} from "@/lib/ai/types";

export interface ClearedDrawingsSnapshot {
  symbol: string;
  drawings: Drawing[];
  timestamp: number;
  aiOverlayWasVisible?: boolean;
  previousAIAnalysis?: AIAnalysisPayload | null;
  previousAIZones?: AIZone[];
  previousAIBias?: string;
  previousAISummaryAr?: string;
  previousAISummaryEn?: string;
  previousAILayerVisibility?: AILayerVisibility;
  previousAIShowAlternateWave?: boolean;
  previousAIShowAlternateHarmonic?: boolean;
}

const MAX_CLEARED_UNDO_LEVELS = 5;

export interface PendingScriptInjection {
  title: string;
  language: "mersadscript" | "js_wasm";
  code: string;
  overlay: boolean;
  autoRun: boolean;
  autoAddToChart: boolean;
}

export interface PendingScreenerFilter {
  preset?: "overview" | "derivatives" | "quant" | "flow";
  filter?: string;
  sort?: string;
  order?: "asc" | "desc";
  minVol?: string;
  sector?: string;
  mode?: "ta" | "script";
}

export interface PendingChartAnalysis {
  symbol?: string;
  timeframe?: string;
  schools?: AISchool[] | "all";
  lookback?: 30 | 60 | 120 | 200;
  prompt: string;
  drawLevels: boolean;
  locale: "ar" | "en";
  quantContext?: QuantContextPayload | null;
}

export const AI_CHAT_STORAGE_KEY = "mersadx:ai-chat:v1";
const MAX_PERSISTED_MESSAGES = 60;

interface PersistedAIChatState {
  executionMode: ExecutionMode;
  messages: ChatMessage[];
}

export const INITIAL_GHOST_CURSOR: GhostCursorState = {
  visible: false,
  x: -100,
  y: -100,
  label: "",
  clicking: false,
  targetAnchor: null,
  instant: false,
};

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function writePersistedState(state: PersistedAIChatState): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed: PersistedAIChatState = {
      executionMode: state.executionMode === "instant" ? "instant" : "guided",
      messages: state.messages.slice(-MAX_PERSISTED_MESSAGES),
    };
    window.localStorage.setItem(AI_CHAT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function readPersistedState(): PersistedAIChatState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AI_CHAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAIChatState>;
    if (!parsed || typeof parsed !== "object") return null;
    const executionMode: ExecutionMode =
      parsed.executionMode === "instant" ? "instant" : "guided";
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (m): m is ChatMessage =>
              Boolean(m) &&
              typeof m === "object" &&
              typeof (m as ChatMessage).id === "string" &&
              ((m as ChatMessage).role === "user" ||
                (m as ChatMessage).role === "assistant") &&
              typeof (m as ChatMessage).content === "string"
          )
          .slice(-MAX_PERSISTED_MESSAGES)
      : [];
    return { executionMode, messages };
  } catch {
    return null;
  }
}

export interface AIChatStoreState {
  open: boolean;
  executionMode: ExecutionMode;
  messages: ChatMessage[];
  isBusy: boolean;
  hydrated: boolean;
  quotaRemaining: number | null;
  pendingPrompt: string | null;
  pendingScriptInjection: PendingScriptInjection | null;
  pendingScreenerFilter: PendingScreenerFilter | null;
  pendingRightRailTab: string | null;
  pendingChartAnalysis: PendingChartAnalysis | null;
  ghostCursor: GhostCursorState;
  lastClearedDrawings: ClearedDrawingsSnapshot[];
  activeScript: ActiveScriptContext | null;

  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  openWithPrompt: (prompt: string) => void;
  consumePendingPrompt: () => string | null;

  setPendingScriptInjection: (payload: PendingScriptInjection | null) => void;
  consumePendingScriptInjection: () => PendingScriptInjection | null;

  setPendingScreenerFilter: (filter: PendingScreenerFilter | null) => void;
  consumePendingScreenerFilter: () => PendingScreenerFilter | null;

  setPendingRightRailTab: (tab: string | null) => void;
  consumePendingRightRailTab: () => string | null;

  setPendingChartAnalysis: (analysis: PendingChartAnalysis | null) => void;
  consumePendingChartAnalysis: () => PendingChartAnalysis | null;

  setExecutionMode: (mode: ExecutionMode) => void;
  toggleExecutionMode: () => void;

  addMessage: (
    msg: Omit<ChatMessage, "id" | "createdAt"> & { id?: string; createdAt?: number }
  ) => ChatMessage;
  updateMessage: (id: string, patch: Partial<ChatMessage>) => void;
  resolveConfirmation: (messageId: string, status: Exclude<ConfirmationStatus, "pending">) => void;
  clearMessages: () => void;

  setBusy: (busy: boolean) => void;
  setQuotaRemaining: (remaining: number | null) => void;

  setGhostCursor: (patch: Partial<GhostCursorState>) => void;
  resetGhostCursor: () => void;

  pushClearedDrawingsSnapshot: (snapshot: ClearedDrawingsSnapshot) => void;
  popClearedDrawingsSnapshot: () => ClearedDrawingsSnapshot | null;
  setActiveScript: (script: ActiveScriptContext | null) => void;

  hydrate: () => void;
  resetStore: () => void;
}

export const useAIChatStore = create<AIChatStoreState>((set, get) => ({
  open: false,
  executionMode: "guided",
  messages: [],
  isBusy: false,
  hydrated: false,
  quotaRemaining: null,
  pendingPrompt: null,
  pendingScriptInjection: null,
  pendingScreenerFilter: null,
  pendingRightRailTab: null,
  pendingChartAnalysis: null,
  ghostCursor: { ...INITIAL_GHOST_CURSOR },
  lastClearedDrawings: [],
  activeScript: null,

  setOpen: (open) => set({ open }),
  toggleOpen: () => set((s) => ({ open: !s.open })),
  openWithPrompt: (prompt) => set({ open: true, pendingPrompt: prompt.trim() || null }),
  consumePendingPrompt: () => {
    const p = get().pendingPrompt;
    if (p !== null) set({ pendingPrompt: null });
    return p;
  },

  setPendingScriptInjection: (pendingScriptInjection) => set({ pendingScriptInjection }),
  consumePendingScriptInjection: () => {
    const next = get().pendingScriptInjection;
    if (next !== null) set({ pendingScriptInjection: null });
    return next;
  },

  setPendingScreenerFilter: (pendingScreenerFilter) => set({ pendingScreenerFilter }),
  consumePendingScreenerFilter: () => {
    const next = get().pendingScreenerFilter;
    if (next !== null) set({ pendingScreenerFilter: null });
    return next;
  },

  setPendingRightRailTab: (pendingRightRailTab) => set({ pendingRightRailTab }),
  consumePendingRightRailTab: () => {
    const next = get().pendingRightRailTab;
    if (next !== null) set({ pendingRightRailTab: null });
    return next;
  },

  setPendingChartAnalysis: (pendingChartAnalysis) => set({ pendingChartAnalysis }),
  consumePendingChartAnalysis: () => {
    const next = get().pendingChartAnalysis;
    if (next !== null) set({ pendingChartAnalysis: null });
    return next;
  },

  setExecutionMode: (mode) => {
    set({ executionMode: mode });
    writePersistedState({ executionMode: mode, messages: get().messages });
  },
  toggleExecutionMode: () => {
    const next: ExecutionMode = get().executionMode === "guided" ? "instant" : "guided";
    get().setExecutionMode(next);
  },

  addMessage: (msg) => {
    const full: ChatMessage = {
      id: msg.id ?? createMessageId(),
      createdAt: msg.createdAt ?? Date.now(),
      ...msg,
    };
    const nextMessages = [...get().messages, full].slice(-MAX_PERSISTED_MESSAGES);
    set({ messages: nextMessages });
    writePersistedState({ executionMode: get().executionMode, messages: nextMessages });
    return full;
  },
  updateMessage: (id, patch) => {
    const nextMessages = get().messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
    set({ messages: nextMessages });
    writePersistedState({ executionMode: get().executionMode, messages: nextMessages });
  },
  resolveConfirmation: (messageId, status) => {
    get().updateMessage(messageId, { confirmationStatus: status });
  },
  clearMessages: () => {
    set({ messages: [] });
    writePersistedState({ executionMode: get().executionMode, messages: [] });
  },

  setBusy: (isBusy) => set({ isBusy }),
  setQuotaRemaining: (quotaRemaining) => set({ quotaRemaining }),

  setGhostCursor: (patch) =>
    set((s) => ({ ghostCursor: { ...s.ghostCursor, ...patch } })),
  resetGhostCursor: () => set({ ghostCursor: { ...INITIAL_GHOST_CURSOR } }),

  pushClearedDrawingsSnapshot: (snapshot) =>
    set((s) => ({
      lastClearedDrawings: [
        ...s.lastClearedDrawings.slice(-(MAX_CLEARED_UNDO_LEVELS - 1)),
        {
          symbol: snapshot.symbol,
          drawings: snapshot.drawings.map((d) => ({ ...d })),
          timestamp: snapshot.timestamp,
          aiOverlayWasVisible: snapshot.aiOverlayWasVisible,
          previousAIAnalysis: snapshot.previousAIAnalysis ?? null,
          previousAIZones: snapshot.previousAIZones
            ? snapshot.previousAIZones.map((z) => ({ ...z }))
            : undefined,
          previousAIBias: snapshot.previousAIBias,
          previousAISummaryAr: snapshot.previousAISummaryAr,
          previousAISummaryEn: snapshot.previousAISummaryEn,
          previousAILayerVisibility: snapshot.previousAILayerVisibility
            ? { ...snapshot.previousAILayerVisibility }
            : undefined,
          previousAIShowAlternateWave: snapshot.previousAIShowAlternateWave,
          previousAIShowAlternateHarmonic: snapshot.previousAIShowAlternateHarmonic,
        },
      ],
    })),
  popClearedDrawingsSnapshot: () => {
    const stack = get().lastClearedDrawings;
    if (stack.length === 0) return null;
    const latest = stack[stack.length - 1];
    set({ lastClearedDrawings: stack.slice(0, -1) });
    return latest;
  },
  setActiveScript: (activeScript) => set({ activeScript }),

  hydrate: () => {
    if (get().hydrated) return;
    const saved = readPersistedState();
    if (saved) {
      set({
        executionMode: saved.executionMode,
        messages: saved.messages,
        hydrated: true,
      });
    } else {
      set({ hydrated: true });
    }
  },

  resetStore: () =>
    set({
      open: false,
      executionMode: "guided",
      messages: [],
      isBusy: false,
      hydrated: false,
      quotaRemaining: null,
      pendingPrompt: null,
      pendingScriptInjection: null,
      pendingScreenerFilter: null,
      pendingRightRailTab: null,
      pendingChartAnalysis: null,
      ghostCursor: { ...INITIAL_GHOST_CURSOR },
      lastClearedDrawings: [],
      activeScript: null,
    }),
}));
