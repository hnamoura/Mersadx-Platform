import type {
  JournalMetadata,
  JournalPersistenceEnvelopeV1,
  JournalTradeEntry,
} from "@/lib/trade-journal";

export interface SyncableItem {
  id: string;
  updatedAt?: number;
  deletedAt?: number;
}

export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Conflict-safe Last-Write-Wins merge by `id` with tombstone support.
 * - Items without `updatedAt` default to `0` (legacy items never overwrite timestamped edits).
 * - Tie-breaker on equal `updatedAt`: local item wins (protects active device edits).
 * - If `deletedAt >= active.updatedAt`, item is suppressed so deletions never resurrect.
 * - Tombstones older than TOMBSTONE_TTL_MS are pruned automatically.
 */
export function mergeTemplatesById<T extends SyncableItem>(
  local: readonly T[],
  remote: readonly T[],
  options?: { maxItems?: number; nowMs?: number }
): { active: T[]; withTombstones: T[]; localHasNewer: boolean } {
  const nowMs = options?.nowMs ?? Date.now();
  const maxItems = options?.maxItems ?? 50;
  const cutoff = nowMs - TOMBSTONE_TTL_MS;

  type Candidate = { item: T; ts: number; deletedTs: number; isLocal: boolean };
  const map = new Map<string, Candidate>();

  const consider = (raw: T | null | undefined, isLocal: boolean) => {
    if (!raw || typeof raw.id !== "string" || !raw.id) return;
    const deletedTs =
      typeof raw.deletedAt === "number" && Number.isFinite(raw.deletedAt) ? raw.deletedAt : 0;
    const updatedTs =
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
    const ts = Math.max(updatedTs, deletedTs);

    const existing = map.get(raw.id);
    if (!existing) {
      map.set(raw.id, { item: raw, ts, deletedTs, isLocal });
      return;
    }

    // Track latest tombstone regardless of active winner
    const bestDeletedTs = Math.max(existing.deletedTs, deletedTs);

    if (deletedTs > 0 && deletedTs >= Math.max(existing.ts, updatedTs)) {
      map.set(raw.id, {
        item: { ...raw, updatedAt: deletedTs, deletedAt: deletedTs },
        ts: deletedTs,
        deletedTs: bestDeletedTs,
        isLocal,
      });
      return;
    }

    if (updatedTs > existing.ts || (updatedTs === existing.ts && isLocal && !existing.isLocal)) {
      if (bestDeletedTs >= updatedTs && bestDeletedTs > 0) {
        // Deletion still dominates older edit
        map.set(raw.id, {
          item: existing.deletedTs === bestDeletedTs ? existing.item : { ...raw, updatedAt: bestDeletedTs, deletedAt: bestDeletedTs },
          ts: bestDeletedTs,
          deletedTs: bestDeletedTs,
          isLocal: existing.deletedTs === bestDeletedTs ? existing.isLocal : isLocal,
        });
      } else {
        map.set(raw.id, { item: raw, ts: updatedTs, deletedTs: 0, isLocal });
      }
    } else if (bestDeletedTs > existing.deletedTs) {
      map.set(raw.id, {
        item: existing.ts > bestDeletedTs ? existing.item : { ...raw, updatedAt: bestDeletedTs, deletedAt: bestDeletedTs },
        ts: Math.max(existing.ts, bestDeletedTs),
        deletedTs: bestDeletedTs,
        isLocal: existing.ts > bestDeletedTs ? existing.isLocal : isLocal,
      });
    }
  };

  for (const item of remote) consider(item, false);
  for (const item of local) consider(item, true);

  const remoteById = new Map<string, number>();
  for (const item of remote) {
    if (!item || typeof item.id !== "string") continue;
    const rTs = Math.max(
      typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      typeof item.deletedAt === "number" && Number.isFinite(item.deletedAt) ? item.deletedAt : 0
    );
    remoteById.set(item.id, Math.max(remoteById.get(item.id) ?? 0, rTs));
  }

  let localHasNewer = false;
  const activeCandidates: Candidate[] = [];
  const tombstoneCandidates: Candidate[] = [];

  for (const cand of map.values()) {
    if (cand.isLocal) {
      const remoteTs = remoteById.get(cand.item.id);
      if (remoteTs === undefined || cand.ts > remoteTs) {
        localHasNewer = true;
      }
    }

    if (cand.deletedTs > 0 && cand.deletedTs >= cand.ts) {
      if (cand.deletedTs >= cutoff) {
        tombstoneCandidates.push(cand);
      }
    } else if (cand.item.deletedAt && cand.item.deletedAt >= (cand.item.updatedAt ?? 0)) {
      if (cand.item.deletedAt >= cutoff) {
        tombstoneCandidates.push(cand);
      }
    } else {
      activeCandidates.push(cand);
    }
  }

  // Sort active items newest-first by updatedAt
  activeCandidates.sort((a, b) => b.ts - a.ts);
  const active = activeCandidates.slice(0, maxItems).map((c) => c.item);
  const tombstones = tombstoneCandidates.map((c) => c.item);

  return {
    active,
    withTombstones: [...active, ...tombstones],
    localHasNewer,
  };
}

/**
 * Helper to inject tombstone stubs for active template lists stored alongside
 * a separate `Record<string, number>` tombstone map (used by Zustand stores).
 */
export function attachTombstones<T extends SyncableItem>(
  active: readonly T[],
  tombstones: Record<string, number>,
  makeStub: (id: string, deletedAt: number) => T
): T[] {
  const out: T[] = [...active];
  const activeIds = new Set(active.map((a) => a.id));
  for (const [id, ts] of Object.entries(tombstones)) {
    if (!id || typeof ts !== "number" || !Number.isFinite(ts)) continue;
    // Always include tombstone even if active exists locally, so merge can compare timestamps
    if (!activeIds.has(id)) {
      out.push(makeStub(id, ts));
    } else {
      const activeItem = active.find((a) => a.id === id);
      if (activeItem && ts >= (activeItem.updatedAt ?? 0)) {
        out.push(makeStub(id, ts));
      }
    }
  }
  return out;
}

/**
 * Extract active tombstone map (`id -> deletedAt`) from merged `withTombstones` output.
 */
export function extractTombstones<T extends SyncableItem>(
  withTombstones: readonly T[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of withTombstones) {
    if (typeof item.deletedAt === "number" && Number.isFinite(item.deletedAt) && item.deletedAt > 0) {
      out[item.id] = item.deletedAt;
    }
  }
  return out;
}

/**
 * Conflict-safe Last-Write-Wins merge for `mersadx:journal:v1`.
 * - `manualEntries`: union by `id`, LWW via `updatedAt ?? closedAt`, respecting `deletedManualIds`.
 * - `overridesByOrderId`: union by `paperOrderId`, LWW via `override.updatedAt`.
 * - `deletedManualIds`: union taking max timestamp, pruned to TOMBSTONE_TTL_MS.
 * - `updatedAt`: `Math.max(local.updatedAt, remote.updatedAt)`.
 */
export function mergeJournalEnvelopes(
  local: JournalPersistenceEnvelopeV1,
  remote: Partial<JournalPersistenceEnvelopeV1> | null | undefined,
  nowMs: number = Date.now()
): JournalPersistenceEnvelopeV1 {
  const cutoff = nowMs - TOMBSTONE_TTL_MS;
  const remoteValid = remote && remote.version === 1 ? remote : null;

  // 1. Merge deletedManualIds tombstones
  const mergedDeleted: Record<string, number> = {};
  const addTombstone = (id: string, ts: number) => {
    if (!id || typeof ts !== "number" || !Number.isFinite(ts) || ts < cutoff) return;
    mergedDeleted[id] = Math.max(mergedDeleted[id] ?? 0, ts);
  };
  for (const [id, ts] of Object.entries(local.deletedManualIds ?? {})) addTombstone(id, ts);
  for (const [id, ts] of Object.entries(remoteValid?.deletedManualIds ?? {})) addTombstone(id, ts);

  // 2. Merge manualEntries with LWW via updatedAt ?? closedAt
  type EntryCand = { entry: JournalTradeEntry; ts: number; isLocal: boolean };
  const entryMap = new Map<string, EntryCand>();

  const considerEntry = (e: JournalTradeEntry | null | undefined, isLocal: boolean) => {
    if (!e || typeof e.id !== "string" || !e.id) return;
    if (typeof e.realizedPnl !== "number" || !Number.isFinite(e.realizedPnl)) return;
    const ts =
      typeof e.updatedAt === "number" && Number.isFinite(e.updatedAt)
        ? e.updatedAt
        : typeof e.closedAt === "number" && Number.isFinite(e.closedAt)
          ? e.closedAt
          : 0;
    const prev = entryMap.get(e.id);
    if (!prev) {
      entryMap.set(e.id, { entry: e, ts, isLocal });
      return;
    }
    if (ts > prev.ts || (ts === prev.ts && isLocal && !prev.isLocal)) {
      entryMap.set(e.id, { entry: e, ts, isLocal });
    }
  };

  if (Array.isArray(remoteValid?.manualEntries)) {
    for (const e of remoteValid.manualEntries) considerEntry(e, false);
  }
  for (const e of local.manualEntries) considerEntry(e, true);

  const manualEntries: JournalTradeEntry[] = [];
  for (const { entry, ts } of entryMap.values()) {
    const deletedAt = mergedDeleted[entry.id] ?? 0;
    if (deletedAt > 0 && deletedAt >= ts) {
      // Tombstone suppresses resurrection
      continue;
    }
    manualEntries.push(entry);
  }
  manualEntries.sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));

  // 3. Merge overridesByOrderId with LWW via updatedAt
  const overridesByOrderId: Record<string, Partial<JournalMetadata> & { updatedAt: number }> = {};
  const considerOverride = (
    orderId: string,
    ov: (Partial<JournalMetadata> & { updatedAt: number }) | null | undefined,
    isLocal: boolean
  ) => {
    if (!orderId || !ov || typeof ov !== "object") return;
    const ts = typeof ov.updatedAt === "number" && Number.isFinite(ov.updatedAt) ? ov.updatedAt : 0;
    const prev = overridesByOrderId[orderId];
    if (!prev) {
      overridesByOrderId[orderId] = ov;
      return;
    }
    const prevTs = typeof prev.updatedAt === "number" && Number.isFinite(prev.updatedAt) ? prev.updatedAt : 0;
    if (ts > prevTs || (ts === prevTs && isLocal)) {
      overridesByOrderId[orderId] = ov;
    }
  };

  if (remoteValid?.overridesByOrderId && typeof remoteValid.overridesByOrderId === "object") {
    for (const [orderId, ov] of Object.entries(remoteValid.overridesByOrderId)) {
      considerOverride(orderId, ov, false);
    }
  }
  for (const [orderId, ov] of Object.entries(local.overridesByOrderId ?? {})) {
    considerOverride(orderId, ov, true);
  }

  const remoteUpdatedAt =
    typeof remoteValid?.updatedAt === "number" && Number.isFinite(remoteValid.updatedAt)
      ? remoteValid.updatedAt
      : 0;
  const localUpdatedAt =
    typeof local.updatedAt === "number" && Number.isFinite(local.updatedAt) ? local.updatedAt : 0;

  return {
    version: 1,
    updatedAt: Math.max(localUpdatedAt, remoteUpdatedAt),
    manualEntries,
    overridesByOrderId,
    deletedManualIds: mergedDeleted,
  };
}

/**
 * Detects PostgreSQL missing-column (42703), missing-table (42P01), or PostgREST
 * schema-cache miss (PGRST204) errors so pre-migration databases degrade silently
 * without throwing or spamming console errors.
 */
export function isSchemaMissingError(
  error: { code?: string; message?: string; details?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = typeof error.code === "string" ? error.code.toUpperCase() : "";
  if (code === "42703" || code === "42P01" || code === "PGRST204") return true;
  const msg = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the") ||
    msg.includes("journal_data_json")
  );
}
