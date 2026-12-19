import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  VALID_DRAWING_TIMEFRAMES,
  getPendingDrawingsKey,
  hydrateDrawingRow,
  isSharedVisibilityTf,
  mergeCloudAndLocalDrawings,
  partitionDrawingsForStorage,
  persistPendingDrawingIds,
  readLocalDrawingsForScope,
  readPendingDrawingIds,
  resolveDrawingScopeForLoad,
  serializeDrawingStyles,
} from "@/lib/drawing-persistence";
import type { Drawing } from "@/lib/stores/drawing-store";
import { normalizeDrawingPoints } from "@/components/chart/chart-adapter-utils";

function createMemoryStorage() {
  const map: Record<string, string> = {};
  return {
    map,
    api: {
      getItem: vi.fn((k: string) => map[k] ?? null),
      setItem: vi.fn((k: string, v: string) => {
        map[k] = v;
      }),
      removeItem: vi.fn((k: string) => {
        delete map[k];
      }),
      clear: vi.fn(() => {
        for (const k of Object.keys(map)) delete map[k];
      }),
    },
  };
}

const baseDrawing: Drawing = {
  id: "d-1",
  tool: "trendline",
  symbol: "BTCUSDT",
  timeframe: "1h",
  points: [{ timestamp: 1_700_000_000_000, value: 50000 }],
  color: "#7c3aed",
  visible: true,
};

describe("drawing-persistence pure helpers", () => {
  let storage = createMemoryStorage();

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: storage.api,
      configurable: true,
      writable: true,
    });
  });

  it("includes standard chart timeframes in VALID_DRAWING_TIMEFRAMES", () => {
    expect(VALID_DRAWING_TIMEFRAMES.has("1m")).toBe(true);
    expect(VALID_DRAWING_TIMEFRAMES.has("1h")).toBe(true);
    expect(VALID_DRAWING_TIMEFRAMES.has("4h")).toBe(true);
    expect(VALID_DRAWING_TIMEFRAMES.has("1d")).toBe(true);
    expect(VALID_DRAWING_TIMEFRAMES.has("99z")).toBe(false);
  });

  it("treats undefined visibilityTf identically to 'all' when partitioning", () => {
    expect(isSharedVisibilityTf(undefined)).toBe(true);
    expect(isSharedVisibilityTf("all")).toBe(true);
    expect(isSharedVisibilityTf("above")).toBe(true);
    expect(isSharedVisibilityTf("below")).toBe(true);
    expect(isSharedVisibilityTf("current")).toBe(false);

    const { shared, localOnly } = partitionDrawingsForStorage([
      { ...baseDrawing, id: "unset" },
      { ...baseDrawing, id: "all", visibilityTf: "all" },
      { ...baseDrawing, id: "above", visibilityTf: "above" },
      { ...baseDrawing, id: "below", visibilityTf: "below" },
      { ...baseDrawing, id: "cur", visibilityTf: "current" },
    ]);

    expect(shared.map((d) => d.id)).toEqual(["unset", "all", "above", "below"]);
    expect(localOnly.map((d) => d.id)).toEqual(["cur"]);
  });

  it("round-trips styles and defaults visibilityTf to 'all' with timestamp fallback", () => {
    const serialized = serializeDrawingStyles({
      ...baseDrawing,
      label: "Support",
      lineWidth: 3,
      lineStyle: "dashed",
      updatedAt: 1_750_000_000_000,
    });
    expect(serialized.visibilityTf).toBe("all");
    expect(serialized.updatedAt).toBe(1_750_000_000_000);

    const hydrated = hydrateDrawingRow({
      id: "row-1",
      symbol: "ETHUSDT",
      timeframe: "4h",
      overlay_type: "rectangle",
      points_json: [{ timestamp: 100, value: 3200 }],
      styles_json: { color: "#22c55e", visible: true },
      updated_at: "2026-06-01T12:00:00.000Z",
    });

    expect(hydrated.id).toBe("row-1");
    expect(hydrated.symbol).toBe("ETHUSDT");
    expect(hydrated.timeframe).toBe("4h");
    expect(hydrated.tool).toBe("rectangle");
    expect(hydrated.visibilityTf).toBe("all");
    expect(hydrated.updatedAt).toBe(Date.parse("2026-06-01T12:00:00.000Z"));
  });

  it("reads local drawings with legacy fallback only on DEFAULT_SYMBOL:DEFAULT_TIMEFRAME", () => {
    storage.map["mersadx:drawings"] = JSON.stringify([
      { ...baseDrawing, id: "legacy-1" },
    ]);
    storage.map["mersadx:drawings:BTCUSDT:all"] = JSON.stringify([
      { ...baseDrawing, id: "shared-1", visibilityTf: "all" },
    ]);

    expect(readLocalDrawingsForScope("BTCUSDT", "1h").map((d) => d.id)).toEqual([
      "shared-1",
      "legacy-1",
    ]);
    expect(readLocalDrawingsForScope("ETHUSDT", "1h")).toEqual([]);
  });

  it("persists, reads, handles corrupt data, and clears pending drawing IDs", () => {
    expect(getPendingDrawingsKey("u1")).toBe("mersadx:drawings:pending:u1");
    persistPendingDrawingIds("u1", new Set(["d1", "d2"]));
    expect(Array.from(readPendingDrawingIds("u1"))).toEqual(["d1", "d2"]);

    storage.map["mersadx:drawings:pending:u1"] = "{bad-json";
    expect(readPendingDrawingIds("u1").size).toBe(0);

    persistPendingDrawingIds("u1", new Set());
    expect(storage.api.removeItem).toHaveBeenCalledWith("mersadx:drawings:pending:u1");
  });

  it("resolves load scope accurately for current vs shared drawings", () => {
    expect(
      resolveDrawingScopeForLoad({ ...baseDrawing, timeframe: "1h", visibilityTf: "current" }, "1h")
    ).toBe(true);
    expect(
      resolveDrawingScopeForLoad({ ...baseDrawing, timeframe: "1h", visibilityTf: "current" }, "4h")
    ).toBe(false);
    expect(
      resolveDrawingScopeForLoad({ ...baseDrawing, timeframe: "1h", visibilityTf: "above" }, "15m")
    ).toBe(true);
    expect(
      resolveDrawingScopeForLoad({ ...baseDrawing, timeframe: "1h", visibilityTf: "below" }, "1d")
    ).toBe(true);
    expect(
      resolveDrawingScopeForLoad({ ...baseDrawing, timeframe: "1h" }, "4h")
    ).toBe(true);
  });

  it("merges cloud and local drawings preferring pending and newer updatedAt", () => {
    const cloud: Drawing[] = [
      { ...baseDrawing, id: "same-cloud-newer", updatedAt: 5000, color: "#111111" },
      { ...baseDrawing, id: "same-local-newer", updatedAt: 1000, color: "#222222" },
      { ...baseDrawing, id: "cloud-only", updatedAt: 2000 },
      { ...baseDrawing, id: "cur-other-tf", timeframe: "4h", visibilityTf: "current", updatedAt: 2000 },
    ];
    const local: Drawing[] = [
      { ...baseDrawing, id: "same-cloud-newer", updatedAt: 1000, color: "#999999" },
      { ...baseDrawing, id: "same-local-newer", updatedAt: 9000, color: "#00ff00" },
      { ...baseDrawing, id: "pending-local-only", updatedAt: 3000 },
      { ...baseDrawing, id: "deleted-elsewhere", updatedAt: 3000 },
    ];

    const { merged, toRetry } = mergeCloudAndLocalDrawings(
      cloud,
      local,
      new Set(["pending-local-only"]),
      "1h"
    );

    const byId = new Map(merged.map((d) => [d.id, d]));
    expect(byId.get("same-cloud-newer")?.color).toBe("#111111");
    expect(byId.get("same-local-newer")?.color).toBe("#00ff00");
    expect(byId.has("cloud-only")).toBe(true);
    expect(byId.has("pending-local-only")).toBe(true);
    expect(byId.has("deleted-elsewhere")).toBe(false);
    expect(byId.has("cur-other-tf")).toBe(false);
    expect(toRetry.map((d) => d.id).sort()).toEqual([
      "pending-local-only",
      "same-local-newer",
    ]);
  });

  it("strips stale dataIndex when valid timestamp exists to prevent cross-TF drift", () => {
    const normalized = normalizeDrawingPoints([
      { timestamp: 1797537600000, value: 44600, dataIndex: 471 },
      { timestamp: 0, value: 45100, dataIndex: 487 },
      { timestamp: 1797595200000, value: Number.NaN, dataIndex: 490 },
    ]);
    expect(normalized).toEqual([
      { timestamp: 1797537600000, value: 44600 },
      { timestamp: 0, value: 45100, dataIndex: 487 },
    ]);
  });
});
