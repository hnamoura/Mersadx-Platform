import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  TOMBSTONE_TTL_MS,
  attachTombstones,
  extractTombstones,
  isSchemaMissingError,
  mergeJournalEnvelopes,
  mergeTemplatesById,
  type SyncableItem,
} from "@/lib/cloud-sync-merge";
import {
  JOURNAL_STORAGE_KEY,
  subscribeJournalMutations,
  useJournalStore,
} from "@/lib/stores/journal-store";
import type { JournalPersistenceEnvelopeV1 } from "@/lib/trade-journal";
import {
  resetJournalColumnSupportFlag,
  saveUserPreferences,
} from "@/lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

interface TestTpl extends SyncableItem {
  name: string;
}

describe("Phase B2 — G-22 Conflict-Safe Supabase Sync & Pre-Migration Resilience", () => {
  beforeEach(() => {
    localStorage.clear();
    useJournalStore.getState().resetJournal();
    resetJournalColumnSupportFlag();
  });

  it("1. mergeTemplatesById unions disjoint items, applies LWW updatedAt, favors local on tie, and respects tombstones", () => {
    const now = 1_760_000_000_000;
    const local: TestTpl[] = [
      { id: "local-only", name: "Local Unsynced", updatedAt: now - 5000 },
      { id: "conflict-local-wins", name: "Local Newer", updatedAt: now - 1000 },
      { id: "conflict-remote-wins", name: "Local Older", updatedAt: now - 9000 },
      { id: "tie-item", name: "Local Tie Winner", updatedAt: now - 2000 },
      { id: "deleted-locally", name: "Tombstone", updatedAt: now - 500, deletedAt: now - 500 },
      { id: "expired-tombstone", name: "Old Tomb", updatedAt: now - TOMBSTONE_TTL_MS - 1000, deletedAt: now - TOMBSTONE_TTL_MS - 1000 },
    ];
    const remote: TestTpl[] = [
      { id: "remote-only", name: "Remote Added", updatedAt: now - 3000 },
      { id: "conflict-local-wins", name: "Remote Older", updatedAt: now - 4000 },
      { id: "conflict-remote-wins", name: "Remote Newer", updatedAt: now - 1000 },
      { id: "tie-item", name: "Remote Tie Loser", updatedAt: now - 2000 },
      // Older remote active version MUST NOT resurrect locally deleted item
      { id: "deleted-locally", name: "Stale Resurrection", updatedAt: now - 8000 },
    ];

    const merged = mergeTemplatesById(local, remote, { maxItems: 20, nowMs: now });
    const byId = new Map(merged.active.map((t) => [t.id, t]));

    expect(merged.localHasNewer).toBe(true);
    expect(byId.get("local-only")?.name).toBe("Local Unsynced");
    expect(byId.get("remote-only")?.name).toBe("Remote Added");
    expect(byId.get("conflict-local-wins")?.name).toBe("Local Newer");
    expect(byId.get("conflict-remote-wins")?.name).toBe("Remote Newer");
    expect(byId.get("tie-item")?.name).toBe("Local Tie Winner");
    expect(byId.has("deleted-locally")).toBe(false);
    expect(byId.has("expired-tombstone")).toBe(false);

    // Recent tombstone is retained in withTombstones, expired tombstone is pruned
    const tombIds = merged.withTombstones.filter((t) => t.deletedAt).map((t) => t.id);
    expect(tombIds).toContain("deleted-locally");
    expect(tombIds).not.toContain("expired-tombstone");
  });

  it("2. attachTombstones and extractTombstones roundtrip cleanly without polluting active list", () => {
    const now = 1_760_000_000_000;
    const active: TestTpl[] = [{ id: "a", name: "Active", updatedAt: now }];
    const withTombs = attachTombstones(active, { dead: now - 500 }, (id, deletedAt) => ({
      id,
      name: "",
      updatedAt: deletedAt,
      deletedAt,
    }));
    expect(withTombs).toHaveLength(2);
    expect(extractTombstones(withTombs)).toEqual({ dead: now - 500 });
  });

  it("3. mergeJournalEnvelopes merges manualEntries + overridesByOrderId with LWW and deletedManualIds tombstones", () => {
    const now = 1_760_000_000_000;
    const baseEntry = {
      source: "manual" as const,
      symbol: "BTCUSDT",
      side: "buy" as const,
      qty: 1,
      entryPrice: 100,
      exitPrice: 110,
      realizedPnl: 100,
      openedAt: now - 10_000,
      closedAt: now - 5_000,
      setupTags: ["Breakout"],
      emotionTags: [],
      mistakeTags: [],
      notes: "",
    };

    const local: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now - 1000,
      manualEntries: [
        { ...baseEntry, id: "m-local", notes: "local note", updatedAt: now - 1000 },
        { ...baseEntry, id: "m-conflict", notes: "local old", updatedAt: now - 8000 },
      ],
      overridesByOrderId: {
        "ord-1": { notes: "local override wins", updatedAt: now - 500 },
        "ord-2": { notes: "local override old", updatedAt: now - 9000 },
      },
      deletedManualIds: {
        "m-deleted": now - 200,
      },
    };

    const remote: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: now - 400,
      manualEntries: [
        { ...baseEntry, id: "m-remote", symbol: "ETHUSDT", updatedAt: now - 400 },
        { ...baseEntry, id: "m-conflict", notes: "remote newer", updatedAt: now - 600 },
        // Must NOT resurrect!
        { ...baseEntry, id: "m-deleted", notes: "stale remote", updatedAt: now - 7000 },
      ],
      overridesByOrderId: {
        "ord-1": { notes: "remote override older", updatedAt: now - 5000 },
        "ord-2": { notes: "remote override newer", updatedAt: now - 300 },
        "ord-3": { notes: "remote only", updatedAt: now - 200 },
      },
      deletedManualIds: {},
    };

    const merged = mergeJournalEnvelopes(local, remote, now);
    expect(merged.updatedAt).toBe(now - 400);

    const byId = new Map(merged.manualEntries.map((e) => [e.id, e]));
    expect(byId.size).toBe(3);
    expect(byId.get("m-local")?.notes).toBe("local note");
    expect(byId.get("m-remote")?.symbol).toBe("ETHUSDT");
    expect(byId.get("m-conflict")?.notes).toBe("remote newer");
    expect(byId.has("m-deleted")).toBe(false);
    expect(merged.deletedManualIds?.["m-deleted"]).toBe(now - 200);

    expect(merged.overridesByOrderId["ord-1"]?.notes).toBe("local override wins");
    expect(merged.overridesByOrderId["ord-2"]?.notes).toBe("remote override newer");
    expect(merged.overridesByOrderId["ord-3"]?.notes).toBe("remote only");
  });

  it("4. useJournalStore.mergeRemoteEnvelope updates state & persists mersadx:journal:v1 without triggering mutation loop", () => {
    const mutationSpy = vi.fn();
    const unsub = subscribeJournalMutations(mutationSpy);

    const localEntry = useJournalStore.getState().addManualEntry({
      symbol: "AAPL",
      side: "buy",
      qty: 10,
      entryPrice: 200,
      exitPrice: 210,
      realizedPnl: 100,
      openedAt: Date.now() - 60_000,
      closedAt: Date.now() - 10_000,
      setupTags: ["Pullback"],
      emotionTags: ["Calm"],
      mistakeTags: [],
      notes: "local",
    });
    expect(mutationSpy).toHaveBeenCalledTimes(1);

    const remoteEnv: JournalPersistenceEnvelopeV1 = {
      version: 1,
      updatedAt: Date.now(),
      manualEntries: [
        {
          id: "manual:remote-1",
          source: "manual",
          symbol: "NVDA",
          side: "sell",
          qty: 2,
          entryPrice: 130,
          exitPrice: 120,
          realizedPnl: 20,
          openedAt: Date.now() - 120_000,
          closedAt: Date.now() - 20_000,
          setupTags: ["Reversal"],
          emotionTags: [],
          mistakeTags: [],
          notes: "from remote",
          updatedAt: Date.now(),
        },
      ],
      overridesByOrderId: {},
      deletedManualIds: {},
    };

    useJournalStore.getState().mergeRemoteEnvelope(remoteEnv);
    // Remote merge MUST NOT trigger outbound mutation listener (avoids infinite sync ping-pong)
    expect(mutationSpy).toHaveBeenCalledTimes(1);

    const ids = useJournalStore.getState().manualEntries.map((e) => e.id);
    expect(ids).toContain(localEntry.id);
    expect(ids).toContain("manual:remote-1");

    const storedRaw = localStorage.getItem(JOURNAL_STORAGE_KEY);
    expect(storedRaw).toBeTruthy();
    const stored = JSON.parse(storedRaw!) as JournalPersistenceEnvelopeV1;
    expect(stored.manualEntries).toHaveLength(2);

    unsub();
  });

  it("5. saveUserPreferences handles PostgreSQL 42703 pre-migration error by retrying without journal_data_json", async () => {
    const upsertCalls: Array<Record<string, any>> = [];
    const mockSupabase = {
      from: () => ({
        upsert: async (row: Record<string, any>) => {
          upsertCalls.push(row);
          if ("journal_data_json" in row) {
            return { error: { code: "42703", message: 'column "journal_data_json" does not exist' } };
          }
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;

    const ok1 = await saveUserPreferences(mockSupabase, "user-1", {
      indicator_templates_json: [{ id: "t1", name: "EMA", items: [] }],
      journal_data_json: { version: 1, updatedAt: 1, manualEntries: [], overridesByOrderId: {} },
    });

    expect(ok1).toBe(true);
    expect(upsertCalls).toHaveLength(2);
    expect("journal_data_json" in upsertCalls[0]).toBe(true);
    expect("journal_data_json" in upsertCalls[1]).toBe(false);
    expect(upsertCalls[1].indicator_templates_json).toEqual([{ id: "t1", name: "EMA", items: [] }]);

    // Subsequent call remembers session fallback flag and omits journal_data_json immediately
    const ok2 = await saveUserPreferences(mockSupabase, "user-1", {
      drawing_templates_json: [],
      journal_data_json: { version: 1, updatedAt: 2, manualEntries: [], overridesByOrderId: {} },
    });
    expect(ok2).toBe(true);
    expect(upsertCalls).toHaveLength(3);
    expect("journal_data_json" in upsertCalls[2]).toBe(false);
  });

  it("6. isSchemaMissingError identifies 42703, 42P01, and PGRST204 accurately", () => {
    expect(isSchemaMissingError({ code: "42703" })).toBe(true);
    expect(isSchemaMissingError({ code: "42P01" })).toBe(true);
    expect(isSchemaMissingError({ code: "PGRST204" })).toBe(true);
    expect(isSchemaMissingError({ message: "column journal_data_json does not exist" })).toBe(true);
    expect(isSchemaMissingError({ code: "23505", message: "duplicate key" })).toBe(false);
    expect(isSchemaMissingError(null)).toBe(false);
  });

  it("7. unauthenticated / offline mode persists manual entries and deletions cleanly in localStorage", () => {
    const added = useJournalStore.getState().addManualEntry({
      symbol: "MSFT",
      side: "buy",
      qty: 5,
      entryPrice: 400,
      exitPrice: 410,
      realizedPnl: 50,
      openedAt: 1000,
      closedAt: 2000,
      setupTags: ["Trend"],
      emotionTags: [],
      mistakeTags: [],
      notes: "offline trade",
    });
    expect(useJournalStore.getState().manualEntries).toHaveLength(1);

    useJournalStore.getState().deleteManualEntry(added.id);
    expect(useJournalStore.getState().manualEntries).toHaveLength(0);
    expect(useJournalStore.getState().deletedManualIds[added.id]).toBeGreaterThan(0);

    // Re-hydrating from localStorage restores tombstone
    useJournalStore.setState({ manualEntries: [], deletedManualIds: {}, hydrated: false });
    useJournalStore.getState().hydrateFromStorage();
    expect(useJournalStore.getState().deletedManualIds[added.id]).toBeGreaterThan(0);
  });
});
