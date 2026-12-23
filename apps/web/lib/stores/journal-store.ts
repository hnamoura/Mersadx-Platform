"use client";

import { create } from "zustand";
import type {
  JournalMetadata,
  JournalPersistenceEnvelopeV1,
  JournalTradeEntry,
} from "@/lib/trade-journal";

export const JOURNAL_STORAGE_KEY = "mersadx:journal:v1";

export type ManualTradeInput = Omit<JournalTradeEntry, "id" | "source" | "paperOrderId">;

export interface JournalStoreState {
  hydrated: boolean;
  manualEntries: JournalTradeEntry[];
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>;

  hydrateFromStorage: () => void;
  addManualEntry: (input: ManualTradeInput) => JournalTradeEntry;
  updateManualEntry: (id: string, patch: Partial<ManualTradeInput>) => void;
  deleteManualEntry: (id: string) => void;
  setOrderOverride: (paperOrderId: string, patch: Partial<JournalMetadata>) => void;
  clearOrderOverride: (paperOrderId: string) => void;
  resetJournal: () => void;
}

function createInitialState() {
  return {
    hydrated: false,
    manualEntries: [] as JournalTradeEntry[],
    overridesByOrderId: {} as Record<string, Partial<JournalMetadata> & { updatedAt: number }>,
  };
}

function persistEnvelope(
  manualEntries: JournalTradeEntry[],
  overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }>
) {
  if (typeof window === "undefined") return;
  try {
    const envelope: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: Date.now(),
      manualEntries,
      overridesByOrderId,
    };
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
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      manualEntries,
      overridesByOrderId,
    };
  } catch {
    return null;
  }
}

/**
 * Focused Zustand slice for manual trade journal entries and per-order metadata overrides.
 * Designed for SSR-safe hydration (always starts empty on server; call hydrateFromStorage() inside useEffect)
 * and versioned localStorage persistence ready for Phase B2 (G-22) Supabase sync.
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
    };
    const nextManual = [entry, ...get().manualEntries];
    set({ manualEntries: nextManual });
    persistEnvelope(nextManual, get().overridesByOrderId);
    return entry;
  },

  updateManualEntry: (id, patch) => {
    const nextManual = get().manualEntries.map((e) =>
      e.id === id
        ? {
            ...e,
            ...patch,
            id: e.id,
            source: "manual" as const,
            symbol: (patch.symbol ?? e.symbol).trim().toUpperCase(),
          }
        : e
    );
    set({ manualEntries: nextManual });
    persistEnvelope(nextManual, get().overridesByOrderId);
  },

  deleteManualEntry: (id) => {
    const nextManual = get().manualEntries.filter((e) => e.id !== id);
    set({ manualEntries: nextManual });
    persistEnvelope(nextManual, get().overridesByOrderId);
  },

  setOrderOverride: (paperOrderId, patch) => {
    if (!paperOrderId) return;
    const prev = get().overridesByOrderId[paperOrderId] ?? {};
    const nextOverrides = {
      ...get().overridesByOrderId,
      [paperOrderId]: {
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      },
    };
    set({ overridesByOrderId: nextOverrides });
    persistEnvelope(get().manualEntries, nextOverrides);
  },

  clearOrderOverride: (paperOrderId) => {
    const nextOverrides = { ...get().overridesByOrderId };
    delete nextOverrides[paperOrderId];
    set({ overridesByOrderId: nextOverrides });
    persistEnvelope(get().manualEntries, nextOverrides);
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
