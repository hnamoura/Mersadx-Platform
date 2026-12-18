import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import * as React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const getSupabaseClientMock = vi.fn();
vi.mock("@/lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => getSupabaseClientMock(),
  };
});

import { ChartProvider, useChartStore } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { Footer } from "@/components/layout/shell";
import { useMarketStore } from "@/lib/stores/market-store";
import { useDrawingStore, type Drawing } from "@/lib/stores/drawing-store";
import { isDrawingVisibleForTimeframe } from "@/lib/quant-indicators";

function createMemoryStorage() {
  let map: Record<string, string> = {};
  const setItem = vi.fn((key: string, value: string) => {
    map[key] = value;
  });
  const getItem = vi.fn((key: string): string | null => map[key] ?? null);
  const removeItem = vi.fn((key: string) => {
    delete map[key];
  });
  const clear = vi.fn(() => {
    map = {};
  });
  return {
    get map() {
      return map;
    },
    api: { getItem, setItem, removeItem, clear },
  };
}

function makeDrawing(overrides: Partial<Drawing> & Pick<Drawing, "id" | "tool">): Drawing {
  return {
    points: [{ timestamp: 1_700_000_000_000, value: 50000 }],
    color: "#7c3aed",
    visible: true,
    ...overrides,
  };
}

function PersistenceConsumer() {
  const store = useChartStore();
  return (
    <div>
      <span data-testid="symbol">{store.symbol}</span>
      <span data-testid="timeframe">{store.timeframe}</span>
      <span data-testid="sync-status">{store.syncStatus}</span>
      <span data-testid="drawing-ids">
        {store.drawings.map((d) => d.id).join(",")}
      </span>
      <button data-testid="sym-btc" onClick={() => store.setSymbol("BTCUSDT")} />
      <button data-testid="sym-eth" onClick={() => store.setSymbol("ETHUSDT")} />
      <button data-testid="tf-15m" onClick={() => store.setTimeframe("15m")} />
      <button data-testid="tf-1h" onClick={() => store.setTimeframe("1h")} />
      <button data-testid="tf-4h" onClick={() => store.setTimeframe("4h")} />
      <button
        data-testid="add-local-unsynced"
        onClick={() =>
          store.addDrawing(
            makeDrawing({
              id: "unsynced-1",
              tool: "trendline",
              symbol: store.symbol,
              timeframe: store.timeframe,
              visibilityTf: "all",
              updatedAt: 2_000_000_000_000,
            })
          )
        }
      />
    </div>
  );
}

describe("Drawing persistence regressions", () => {
  let storage = createMemoryStorage();

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(window, "localStorage", {
      value: storage.api,
      configurable: true,
      writable: true,
    });
    window.history.replaceState({}, "", "/chart");
    getSupabaseClientMock.mockReturnValue(null);
    useDrawingStore.getState().resetDrawings();
    useMarketStore.getState().setSymbol("BTCUSDT");
    useMarketStore.getState().setTimeframe("1h");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("switching symbol A -> B -> A preserves both symbols' drawings without cross-overwriting localStorage", async () => {
    const btcScoped = [makeDrawing({ id: "btc-1h", tool: "trendline", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "current" })];
    const btcAll = [makeDrawing({ id: "btc-all", tool: "horizontal-line", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "all" })];
    const ethScoped = [makeDrawing({ id: "eth-1h", tool: "rectangle", symbol: "ETHUSDT", timeframe: "1h", visibilityTf: "current" })];
    const ethAll = [makeDrawing({ id: "eth-all", tool: "fib-retracement", symbol: "ETHUSDT", timeframe: "1h", visibilityTf: "all" })];

    storage.map["mersadx:drawings:BTCUSDT:1h"] = JSON.stringify(btcScoped);
    storage.map["mersadx:drawings:BTCUSDT:all"] = JSON.stringify(btcAll);
    storage.map["mersadx:drawings:ETHUSDT:1h"] = JSON.stringify(ethScoped);
    storage.map["mersadx:drawings:ETHUSDT:all"] = JSON.stringify(ethAll);

    const { getByTestId } = render(
      <ChartProvider>
        <PersistenceConsumer />
      </ChartProvider>
    );

    await waitFor(() => {
      expect(getByTestId("drawing-ids").textContent).toBe("btc-all,btc-1h");
    });

    storage.api.setItem.mockClear();
    storage.api.removeItem.mockClear();

    fireEvent.click(getByTestId("sym-eth"));
    await waitFor(() => {
      expect(getByTestId("symbol").textContent).toBe("ETHUSDT");
      expect(getByTestId("drawing-ids").textContent).toBe("eth-all,eth-1h");
    });

    // No BTC drawing may ever be written into an ETH key, and ETHUSDT:all must never be removed.
    const ethWrites = storage.api.setItem.mock.calls.filter(
      ([k]) => k === "mersadx:drawings:ETHUSDT:1h" || k === "mersadx:drawings:ETHUSDT:all"
    );
    for (const [, val] of ethWrites) {
      expect(val).not.toContain("btc-1h");
      expect(val).not.toContain("btc-all");
    }
    expect(storage.api.removeItem).not.toHaveBeenCalledWith("mersadx:drawings:ETHUSDT:all");

    fireEvent.click(getByTestId("sym-btc"));
    await waitFor(() => {
      expect(getByTestId("symbol").textContent).toBe("BTCUSDT");
      expect(getByTestId("drawing-ids").textContent).toBe("btc-all,btc-1h");
    });

    expect(JSON.parse(storage.map["mersadx:drawings:BTCUSDT:1h"]).map((d: Drawing) => d.id)).toEqual(["btc-1h"]);
    expect(JSON.parse(storage.map["mersadx:drawings:BTCUSDT:all"]).map((d: Drawing) => d.id)).toEqual(["btc-all"]);
    expect(JSON.parse(storage.map["mersadx:drawings:ETHUSDT:1h"]).map((d: Drawing) => d.id)).toEqual(["eth-1h"]);
    expect(JSON.parse(storage.map["mersadx:drawings:ETHUSDT:all"]).map((d: Drawing) => d.id)).toEqual(["eth-all"]);
  });

  it("switching timeframe preserves drawings scoped as all / above / below / current", async () => {
    const shared = [
      makeDrawing({ id: "d-all", tool: "horizontal-line", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "all" }),
      makeDrawing({ id: "d-above", tool: "trendline", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "above" }),
      makeDrawing({ id: "d-below", tool: "rectangle", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "below" }),
    ];
    const current1h = [
      makeDrawing({ id: "d-cur-1h", tool: "circle", symbol: "BTCUSDT", timeframe: "1h", visibilityTf: "current" }),
    ];

    storage.map["mersadx:drawings:BTCUSDT:all"] = JSON.stringify(shared);
    storage.map["mersadx:drawings:BTCUSDT:1h"] = JSON.stringify(current1h);

    const { getByTestId } = render(
      <ChartProvider>
        <PersistenceConsumer />
      </ChartProvider>
    );

    await waitFor(() => {
      expect(getByTestId("drawing-ids").textContent).toBe("d-all,d-above,d-below,d-cur-1h");
    });

    fireEvent.click(getByTestId("tf-4h"));
    await waitFor(() => {
      expect(getByTestId("timeframe").textContent).toBe("4h");
      expect(getByTestId("drawing-ids").textContent).toBe("d-all,d-above,d-below");
    });
    expect(JSON.parse(storage.map["mersadx:drawings:BTCUSDT:all"]).map((d: Drawing) => d.id)).toEqual([
      "d-all",
      "d-above",
      "d-below",
    ]);
    expect(JSON.parse(storage.map["mersadx:drawings:BTCUSDT:1h"]).map((d: Drawing) => d.id)).toEqual([
      "d-cur-1h",
    ]);
    // Visibility filter still matches scope semantics on 4h
    expect(isDrawingVisibleForTimeframe("all", "1h", "4h")).toBe(true);
    expect(isDrawingVisibleForTimeframe("above", "1h", "4h")).toBe(true);
    expect(isDrawingVisibleForTimeframe("below", "1h", "4h")).toBe(false);
    expect(isDrawingVisibleForTimeframe("current", "1h", "4h")).toBe(false);

    fireEvent.click(getByTestId("tf-15m"));
    await waitFor(() => {
      expect(getByTestId("timeframe").textContent).toBe("15m");
      expect(getByTestId("drawing-ids").textContent).toBe("d-all,d-above,d-below");
    });
    expect(isDrawingVisibleForTimeframe("above", "1h", "15m")).toBe(false);
    expect(isDrawingVisibleForTimeframe("below", "1h", "15m")).toBe(true);

    fireEvent.click(getByTestId("tf-1h"));
    await waitFor(() => {
      expect(getByTestId("timeframe").textContent).toBe("1h");
      expect(getByTestId("drawing-ids").textContent).toBe("d-all,d-above,d-below,d-cur-1h");
    });
  });

  it("reloading on a non-default URL symbol/timeframe restores that scope without reading BTCUSDT:1h", async () => {
    window.history.replaceState({}, "", "/chart?symbol=SOLUSDT&interval=4h");
    storage.map["mersadx:drawings:BTCUSDT:1h"] = JSON.stringify([
      makeDrawing({ id: "btc-noise", tool: "trendline", symbol: "BTCUSDT", timeframe: "1h" }),
    ]);
    storage.map["mersadx:drawings:SOLUSDT:4h"] = JSON.stringify([
      makeDrawing({ id: "sol-4h", tool: "trendline", symbol: "SOLUSDT", timeframe: "4h", visibilityTf: "current" }),
    ]);
    storage.map["mersadx:drawings:SOLUSDT:all"] = JSON.stringify([
      makeDrawing({ id: "sol-all", tool: "horizontal-line", symbol: "SOLUSDT", timeframe: "4h", visibilityTf: "all" }),
    ]);

    const { getByTestId } = render(
      <ChartProvider>
        <PersistenceConsumer />
      </ChartProvider>
    );

    await waitFor(() => {
      expect(getByTestId("symbol").textContent).toBe("SOLUSDT");
      expect(getByTestId("timeframe").textContent).toBe("4h");
      expect(getByTestId("drawing-ids").textContent).toBe("sol-all,sol-4h");
    });

    expect(JSON.parse(storage.map["mersadx:drawings:SOLUSDT:4h"]).map((d: Drawing) => d.id)).toEqual(["sol-4h"]);
    expect(JSON.parse(storage.map["mersadx:drawings:SOLUSDT:all"]).map((d: Drawing) => d.id)).toEqual(["sol-all"]);
  });

  it("reloading from saved session symbol/timeframe restores that scope cleanly", async () => {
    storage.map["mersadx:session"] = JSON.stringify({ symbol: "ETHUSDT", timeframe: "15m" });
    storage.map["mersadx:drawings:ETHUSDT:15m"] = JSON.stringify([
      makeDrawing({ id: "eth-15m", tool: "rectangle", symbol: "ETHUSDT", timeframe: "15m", visibilityTf: "current" }),
    ]);
    storage.map["mersadx:drawings:ETHUSDT:all"] = JSON.stringify([
      makeDrawing({ id: "eth-shared", tool: "trendline", symbol: "ETHUSDT", timeframe: "15m", visibilityTf: "all" }),
    ]);

    const { getByTestId } = render(
      <ChartProvider>
        <PersistenceConsumer />
      </ChartProvider>
    );

    await waitFor(() => {
      expect(getByTestId("symbol").textContent).toBe("ETHUSDT");
      expect(getByTestId("timeframe").textContent).toBe("15m");
      expect(getByTestId("drawing-ids").textContent).toBe("eth-shared,eth-15m");
    });
  });

  it("surfaces Supabase upsert errors and preserves unsynced local drawings across cloud reload", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const upsertMock = vi.fn().mockResolvedValue({ error: { message: "RLS denied" } });
    const cloudRow = {
      id: "cloud-1",
      user_id: "u1",
      symbol: "BTCUSDT",
      timeframe: "1h",
      overlay_type: "horizontal-line",
      points_json: [{ timestamp: 1_700_000_000_000, value: 60000 }],
      styles_json: { color: "#22c55e", visible: true, visibilityTf: "all", updatedAt: 1_000_000_000_000 },
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };

    const createChain = (resolved: { data: any; error: any }) => {
      const c: any = {
        select: vi.fn(() => c),
        eq: vi.fn(() => c),
        order: vi.fn(() => c),
        limit: vi.fn(() => c),
        upsert: upsertMock,
        update: vi.fn(() => c),
        delete: vi.fn(() => c),
        in: vi.fn().mockResolvedValue({ error: null }),
        maybeSingle: vi.fn().mockResolvedValue(resolved),
        single: vi.fn().mockResolvedValue(resolved),
        then: (onFulfilled: any, onRejected: any) =>
          Promise.resolve(resolved).then(onFulfilled, onRejected),
      };
      return c;
    };

    getSupabaseClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "u1", email: "test@mersadx.local" } } },
        }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "drawings") {
          return createChain({ data: [cloudRow], error: null });
        }
        if (table === "profiles") {
          return createChain({
            data: { id: "u1", email: "test@mersadx.local", plan: "free" },
            error: null,
          });
        }
        if (table === "user_preferences") {
          return createChain({ data: null, error: null });
        }
        return createChain({ data: [], error: null });
      }),
    });

    const { getByTestId } = render(
      <ChartProvider>
        <PersistenceConsumer />
      </ChartProvider>
    );

    await waitFor(() => {
      expect(getByTestId("drawing-ids").textContent).toContain("cloud-1");
    });

    fireEvent.click(getByTestId("add-local-unsynced"));

    await waitFor(() => {
      expect(upsertMock).toHaveBeenCalled();
      expect(getByTestId("sync-status").textContent).toBe("error");
      expect(warnSpy).toHaveBeenCalled();
    });

    expect(getByTestId("drawing-ids").textContent).toContain("unsynced-1");
    expect(storage.map["mersadx:drawings:pending:u1"]).toContain("unsynced-1");

    // Re-trigger cloud load by switching TF; unsynced local drawing must survive merge
    fireEvent.click(getByTestId("tf-4h"));
    await waitFor(() => {
      expect(getByTestId("timeframe").textContent).toBe("4h");
      expect(getByTestId("drawing-ids").textContent).toContain("cloud-1");
      expect(getByTestId("drawing-ids").textContent).toContain("unsynced-1");
    });
  });

  it("registers every TOOL_TO_OVERLAY target in chart-drawing-overlays.ts or klinecharts built-ins", () => {
    const adapterSrc = readFileSync(
      resolve(__dirname, "../components/chart/chart-adapter-utils.ts"),
      "utf8"
    );
    const indicatorsSrc = readFileSync(
      resolve(__dirname, "../lib/chart-drawing-overlays.ts"),
      "utf8"
    );

    const mapBlock = adapterSrc.match(/const TOOL_TO_OVERLAY:[^=]*=\s*\{([\s\S]*?)\};/)?.[1] ?? "";
    const overlays = Array.from(mapBlock.matchAll(/:\s*"([^"]+)"/g)).map((m) => m[1]);
    expect(overlays.length).toBeGreaterThan(0);

    const registered = new Set(
      Array.from(indicatorsSrc.matchAll(/kc\.registerOverlay\(\{\s*name:\s*"([^"]+)"/g)).map(
        (m) => m[1]
      )
    );
    const builtins = new Set(["brush", "simpleAnnotation", "simpleTag"]);

    const missing = overlays.filter((name) => !registered.has(name) && !builtins.has(name));
    expect(missing).toEqual([]);
  });

  it("defaults unset visibilityTf to 'all' so guest, cloud, and UI stay aligned across TF switches", async () => {
    function DefaultVisConsumer() {
      const store = useChartStore();
      return (
        <div>
          <span data-testid="tf">{store.timeframe}</span>
          <span data-testid="vis">{store.drawings[0]?.visibilityTf ?? "unset"}</span>
          <span data-testid="ids">{store.drawings.map((d) => d.id).join(",")}</span>
          <button
            data-testid="add-default-vis"
            onClick={() =>
              store.addDrawing({
                id: "default-vis-1",
                tool: "trendline",
                points: [{ timestamp: 1_700_000_000_000, value: 50000 }],
                color: "#7c3aed",
                visible: true,
              })
            }
          />
          <button data-testid="to-4h" onClick={() => store.setTimeframe("4h")} />
        </div>
      );
    }

    const { getByTestId } = render(
      <ChartProvider>
        <DefaultVisConsumer />
      </ChartProvider>
    );

    fireEvent.click(getByTestId("add-default-vis"));
    await waitFor(() => {
      expect(getByTestId("vis").textContent).toBe("all");
      expect(storage.map["mersadx:drawings:BTCUSDT:all"]).toContain("default-vis-1");
    });

    fireEvent.click(getByTestId("to-4h"));
    await waitFor(() => {
      expect(getByTestId("tf").textContent).toBe("4h");
      expect(getByTestId("ids").textContent).toBe("default-vis-1");
    });
  });

  it("smoke-tests multi-click tools (highlighter, callout, image-overlay, brush, polyline) and split-pane scopes across TF switch and reload", async () => {
    const multiToolDrawings: Drawing[] = [
      makeDrawing({
        id: "t-highlighter",
        tool: "highlighter",
        symbol: "BTCUSDT",
        timeframe: "1h",
        points: [
          { timestamp: 1_700_000_000_000, value: 50000 },
          { timestamp: 1_700_000_036_000, value: 51000 },
        ],
      }),
      makeDrawing({
        id: "t-callout",
        tool: "callout",
        symbol: "BTCUSDT",
        timeframe: "1h",
        label: "Breakout",
        points: [
          { timestamp: 1_700_000_000_000, value: 50000 },
          { timestamp: 1_700_000_036_000, value: 51500 },
        ],
      }),
      makeDrawing({
        id: "t-image",
        tool: "image-overlay",
        symbol: "BTCUSDT",
        timeframe: "1h",
        label: "Chart Snapshot",
        points: [
          { timestamp: 1_700_000_000_000, value: 49500 },
          { timestamp: 1_700_000_072_000, value: 52000 },
        ],
      }),
      makeDrawing({
        id: "t-brush",
        tool: "brush",
        symbol: "BTCUSDT",
        timeframe: "1h",
        points: [
          { timestamp: 1_700_000_000_000, value: 49000 },
          { timestamp: 1_700_000_006_000, value: 49200 },
          { timestamp: 1_700_000_012_000, value: 49500 },
        ],
      }),
      makeDrawing({
        id: "t-polyline",
        tool: "polyline",
        symbol: "BTCUSDT",
        timeframe: "1h",
        points: [
          { timestamp: 1_700_000_000_000, value: 50000 },
          { timestamp: 1_700_000_010_000, value: 50400 },
          { timestamp: 1_700_000_020_000, value: 50200 },
          { timestamp: 1_700_000_030_000, value: 50800 },
          { timestamp: 1_700_000_040_000, value: 50600 },
        ],
      }),
    ];

    function MultiToolConsumer() {
      const store = useChartStore();
      return (
        <div>
          <span data-testid="ids">{store.drawings.map((d) => d.id).join(",")}</span>
          <button
            data-testid="seed-multi"
            onClick={() => {
              for (const d of multiToolDrawings) store.addDrawing(d);
            }}
          />
          <button
            data-testid="add-pane-b"
            onClick={() =>
              store.addDrawing(
                makeDrawing({
                  id: "pane-b-eth",
                  tool: "horizontal-line",
                  symbol: "ETHUSDT",
                  timeframe: "4h",
                  visibilityTf: "current",
                })
              )
            }
          />
          <button data-testid="tf-4h" onClick={() => store.setTimeframe("4h")} />
          <button data-testid="sym-eth" onClick={() => store.setSymbol("ETHUSDT")} />
        </div>
      );
    }

    const first = render(
      <ChartProvider>
        <MultiToolConsumer />
      </ChartProvider>
    );

    fireEvent.click(first.getByTestId("seed-multi"));
    await waitFor(() => {
      expect(first.getByTestId("ids").textContent).toBe(
        "t-highlighter,t-callout,t-image,t-brush,t-polyline"
      );
    });

    // Switch TF — all 5 default to "all" and remain persisted in :all
    fireEvent.click(first.getByTestId("tf-4h"));
    await waitFor(() => {
      expect(first.getByTestId("ids").textContent).toBe(
        "t-highlighter,t-callout,t-image,t-brush,t-polyline"
      );
    });
    expect(JSON.parse(storage.map["mersadx:drawings:BTCUSDT:all"])).toHaveLength(5);

    // Split-pane drawing keeps its explicit ETHUSDT:4h symbol/timeframe
    fireEvent.click(first.getByTestId("add-pane-b"));
    await waitFor(() => {
      const saved = JSON.parse(storage.map["mersadx:drawings:BTCUSDT:4h"] ?? "[]");
      expect(saved.find((d: Drawing) => d.id === "pane-b-eth")?.symbol).toBe("ETHUSDT");
      expect(saved.find((d: Drawing) => d.id === "pane-b-eth")?.timeframe).toBe("4h");
    });

    // Full reload on BTCUSDT:4h restores all 5 multi-click drawings
    first.unmount();
    window.history.replaceState({}, "", "/chart?symbol=BTCUSDT&interval=4h");
    useDrawingStore.getState().resetDrawings();
    const second = render(
      <ChartProvider>
        <MultiToolConsumer />
      </ChartProvider>
    );
    await waitFor(() => {
      const ids = second.getByTestId("ids").textContent ?? "";
      for (const d of multiToolDrawings) {
        expect(ids).toContain(d.id);
      }
    });
  });

  it("renders a visible Retry badge in Footer when drawing sync fails and retries on click", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let shouldFail = true;
    const upsertMock = vi.fn().mockImplementation(async () =>
      shouldFail ? { error: { message: "network down" } } : { error: null }
    );

    const createChain = (resolved: { data: any; error: any }, customUpsert?: any) => {
      const c: any = {
        select: vi.fn(() => c),
        eq: vi.fn(() => c),
        order: vi.fn(() => c),
        limit: vi.fn(() => c),
        insert: vi.fn(() => c),
        upsert: customUpsert ?? vi.fn().mockResolvedValue({ error: null }),
        update: vi.fn(() => c),
        delete: vi.fn(() => c),
        in: vi.fn().mockResolvedValue({ error: null }),
        maybeSingle: vi.fn().mockResolvedValue(resolved),
        single: vi.fn().mockResolvedValue(resolved),
        then: (onFulfilled: any, onRejected: any) =>
          Promise.resolve(resolved).then(onFulfilled, onRejected),
      };
      return c;
    };

    getSupabaseClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "u1", email: "test@mersadx.local" } } },
        }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "drawings") {
          return createChain({ data: [], error: null }, upsertMock);
        }
        if (table === "profiles") {
          return createChain({
            data: { id: "u1", email: "test@mersadx.local", plan: "free" },
            error: null,
          });
        }
        if (table === "user_preferences") {
          return createChain({ data: null, error: null });
        }
        return createChain({ data: [], error: null });
      }),
    });

    const { getByTestId, queryByTestId } = render(
      <LocaleProvider defaultLocale="en">
        <ChartProvider>
          <PersistenceConsumer />
          <Footer />
        </ChartProvider>
      </LocaleProvider>
    );

    await waitFor(() => {
      expect(queryByTestId("sync-error-retry-badge")).toBeNull();
    });

    fireEvent.click(getByTestId("add-local-unsynced"));

    await waitFor(() => {
      expect(getByTestId("sync-status").textContent).toBe("error");
      expect(getByTestId("sync-error-retry-badge")).toBeTruthy();
    });

    // Now simulate network recovery and click Retry in the StatusBar badge
    shouldFail = false;
    fireEvent.click(getByTestId("sync-error-retry-badge"));

    await waitFor(() => {
      expect(getByTestId("sync-status").textContent).toBe("saved");
      expect(queryByTestId("sync-error-retry-badge")).toBeNull();
    });
    expect(storage.map["mersadx:drawings:pending:u1"]).toBeUndefined();
  });
});
