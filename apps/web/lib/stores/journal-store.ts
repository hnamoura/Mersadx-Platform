"use client";

import { create } from "zustand";
import type {
  JournalMetadata,
  JournalPersistenceEnvelopeV1,
  JournalTradeEntry,
} from "@/lib/trade-journal";
import { mergeJournalEnvelopes } from "@/lib/cloud-sync-merge";

export const JOURNAL_STORAGE_KEY = "mersadx:journal:v1";

export type ManualTradeInput = Omit<JournalTradeEntry, "id" | "source" | "paperOrderId">;

type JournalMutationListener = (envelope: JournalPersistenceEnvelopeV1) => void;
const mutationListeners = new Set<JournalMutationListener>();

export function subscribeJournalMutations(listener: JournalMutationListener): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

function notifyMutationListeners(envelope: JournalPersistenceEnvelopeV1) {
  for (const listener of mutationListeners) {
    try {
      listener(envelope);
    } catch {
      // keep store resilient if a subscriber throws
    }
  }
}

export interface JournalStoreState {
  hydrated: boolean;
  manualEntries: JournalTradeEntry[];
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>;
  deletedManualIds: Record<string, number>;
  updatedAt: number;
  syncVersion: number;

  hydrateFromStorage: () => void;
  addManualEntry: (input: ManualTradeInput) => JournalTradeEntry;
  updateManualEntry: (id: string, patch: Partial<ManualTradeInput>) => void;
  deleteManualEntry: (id: string) => void;
  setOrderOverride: (paperOrderId: string, patch: Partial<JournalMetadata>) => void;
  clearOrderOverride: (paperOrderId: string) => void;
  exportEnvelope: () => JournalPersistenceEnvelopeV1;
  mergeRemoteEnvelope: (
    remote: Partial<JournalPersistenceEnvelopeV1> | null | undefined
  ) => JournalPersistenceEnvelopeV1;
  resetJournal: () => void;
}

function createInitialState() {
  return {
    hydrated: false,
    manualEntries: [] as JournalTradeEntry[],
    overridesByOrderId: {} as Record<string, Partial<JournalMetadata> & { updatedAt: number }>,
    deletedManualIds: {} as Record<string, number>,
    updatedAt: 0,
    syncVersion: 0,
  };
}

function persistEnvelope(envelope: JournalPersistenceEnvelopeV1) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // ignore storage quota errors
  }
}

function parseEnvelope(raw: string | null): JournalPersistenceEnvelopeV1 | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<JournalPersistenceEnvelopeV1>;
    if (!parsed || parsed.version !== 1) return null;
    const manualEntries = Array.isArray(parsed.manualEntries)
      ? parsed.manualEntries.filter(
          (e): e is JournalTradeEntry =>
            Boolean(e) &&
            typeof e.id === "string" &&
            typeof e.symbol === "string" &&
            typeof e.realizedPnl === "number" &&
            Number.isFinite(e.realizedPnl)
        )
      : [];
    const overridesByOrderId =
      parsed.overridesByOrderId && typeof parsed.overridesByOrderId === "object"
        ? (parsed.overridesByOrderId as Record<
            string,
            Partial<JournalMetadata> & { updatedAt: number }
          >)
        : {};
    const deletedManualIds =
      parsed.deletedManualIds && typeof parsed.deletedManualIds === "object"
        ? (parsed.deletedManualIds as Record<string, number>)
        : {};
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      manualEntries,
      overridesByOrderId,
      deletedManualIds,
    };
  } catch {
    return null;
  }
}

/**
 * Focused Zustand slice for manual trade journal entries and per-order metadata overrides.
 * Designed for SSR-safe hydration (always starts empty on server; call hydrateFromStorage() inside useEffect),
 * versioned localStorage persistence, and conflict-safe LWW Supabase sync (Phase B2 / G-22).
 */
export const useJournalStore = create<JournalStoreState>((set, get) => ({
  ...createInitialState(),

  hydrateFromStorage: () => {
    if (typeof window === "undefined") return;
    const env = parseEnvelope(window.localStorage.getItem(JOURNAL_STORAGE_KEY));
    if (env) {
      set({
        hydrated: true,
        manualEntries: env.manualEntries,
        overridesByOrderId: env.overridesByOrderId,
        deletedManualIds: env.deletedManualIds ?? {},
        updatedAt: env.updatedAt,
      });
    } else {
      set({ hydrated: true });
    }
  },

  addManualEntry: (input) => {
    const now = Date.now();
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `manual:${crypto.randomUUID()}`
        : `manual:${now}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: JournalTradeEntry = {
      ...input,
      id,
      source: "manual",
      symbol: input.symbol.trim().toUpperCase(),
      setupTags: Array.isArray(input.setupTags) ? [...input.setupTags] : [],
      emotionTags: Array.isArray(input.emotionTags) ? [...input.emotionTags] : [],
      mistakeTags: Array.isArray(input.mistakeTags) ? [...input.mistakeTags] : [],
      notes: input.notes ?? "",
      updatedAt: now,
    };
    const nextManual = [entry, ...get().manualEntries];
    const nextDeleted = { ...get().deletedManualIds };
    delete nextDeleted[id];
    const env: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now,
      manualEntries: nextManual,
      overridesByOrderId: get().overridesByOrderId,
      deletedManualIds: nextDeleted,
    };
    set((s) => ({
      manualEntries: nextManual,
      deletedManualIds: nextDeleted,
      updatedAt: now,
      syncVersion: s.syncVersion + 1,
    }));
    persistEnvelope(env);
    notifyMutationListeners(env);
    return entry;
  },

  updateManualEntry: (id, patch) => {
    const now = Date.now();
    const nextManual = get().manualEntries.map((e) =>
      e.id === id
        ? {
            ...e,
            ...patch,
            id: e.id,
            source: "manual" as const,
            symbol: (patch.symbol ?? e.symbol).trim().toUpperCase(),
            updatedAt: now,
          }
        : e
    );
    const env: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now,
      manualEntries: nextManual,
      overridesByOrderId: get().overridesByOrderId,
      deletedManualIds: get().deletedManualIds,
    };
    set((s) => ({
      manualEntries: nextManual,
      updatedAt: now,
      syncVersion: s.syncVersion + 1,
    }));
    persistEnvelope(env);
    notifyMutationListeners(env);
  },

  deleteManualEntry: (id) => {
    const now = Date.now();
    const nextManual = get().manualEntries.filter((e) => e.id !== id);
    const nextDeleted = { ...get().deletedManualIds, [id]: now };
    const env: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now,
      manualEntries: nextManual,
      overridesByOrderId: get().overridesByOrderId,
      deletedManualIds: nextDeleted,
    };
    set((s) => ({
      manualEntries: nextManual,
      deletedManualIds: nextDeleted,
      updatedAt: now,
      syncVersion: s.syncVersion + 1,
    }));
    persistEnvelope(env);
    notifyMutationListeners(env);
  },

  setOrderOverride: (paperOrderId, patch) => {
    if (!paperOrderId) return;
    const now = Date.now();
    const prev = get().overridesByOrderId[paperOrderId] ?? {};
    const nextOverrides = {
      ...get().overridesByOrderId,
      [paperOrderId]: {
        ...prev,
        ...patch,
        updatedAt: now,
      },
    };
    const env: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now,
      manualEntries: get().manualEntries,
      overridesByOrderId: nextOverrides,
      deletedManualIds: get().deletedManualIds,
    };
    set((s) => ({
      overridesByOrderId: nextOverrides,
      updatedAt: now,
      syncVersion: s.syncVersion + 1,
    }));
    persistEnvelope(env);
    notifyMutationListeners(env);
  },

  clearOrderOverride: (paperOrderId) => {
    const now = Date.now();
    const nextOverrides = { ...get().overridesByOrderId };
    delete nextOverrides[paperOrderId];
    const env: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now,
      manualEntries: get().manualEntries,
      overridesByOrderId: nextOverrides,
      deletedManualIds: get().deletedManualIds,
    };
    set((s) => ({
      overridesByOrderId: nextOverrides,
      updatedAt: now,
      syncVersion: s.syncVersion + 1,
    }));
    persistEnvelope(env);
    notifyMutationListeners(env);
  },

  exportEnvelope: () => ({
    version: 1,
    updatedAt: get().updatedAt,
    manualEntries: get().manualEntries,
    overridesByOrderId: get().overridesByOrderId,
    deletedManualIds: get().deletedManualIds,
  }),

  mergeRemoteEnvelope: (remote) => {
    const local = get().exportEnvelope();
    const merged = mergeJournalEnvelopes(local, remote);
    set({
      manualEntries: merged.manualEntries,
      overridesByOrderId: merged.overridesByOrderId,
      deletedManualIds: merged.deletedManualIds ?? {},
      updatedAt: merged.updatedAt,
    });
    persistEnvelope(merged);
    return merged;
  },

  resetJournal: () => {
    set(createInitialState());
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(JOURNAL_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  },
}));
