import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen, act, waitFor } from "@testing-library/react";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";

const mockFetchUnifiedKlineChartPoints = vi.fn(async () => [
  { time: 1_733_000_000_000, open: 100, high: 105, low: 98, close: 104, volume: 500 },
  { time: 1_733_003_600_000, open: 104, high: 108, low: 102, close: 107, volume: 650 },
]);

vi.mock("@/lib/market-data", () => ({
  fetchUnifiedKlineChartPoints: () => mockFetchUnifiedKlineChartPoints(),
  fetchUnifiedKlines: vi.fn(async () => ({ klines: [], source: "Mock", delayed: false })),
  fetchIntroPreview: vi.fn(async () => null),
  fetchCryptoIndicesQuotes: vi.fn(async () => []),
  fetchMarketQuotes: vi.fn(async () => []),
}));

const mockGetSession = vi.fn(async () => ({
  data: { session: { access_token: "test-token-123" } },
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: mockGetSession,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
    rpc: async () => ({ data: [], error: null }),
  }),
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

import { ChartProvider, useChartStore } from "@/lib/store";
import { useMarketStore } from "@/lib/stores/market-store";
import { useCustomScriptsStore } from "@/lib/stores/custom-scripts-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { FoldChip } from "@/components/chart/nav";
import { IndicatorsModal } from "@/components/indicators/IndicatorsModal";
import { createIndicatorTooltipFeatures } from "@/lib/chart-indicators";

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider defaultLocale="en">
      <ToastProvider>
        <ChartProvider>{children}</ChartProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

describe("Phase 1 — Active Scripts & Chart-Side Controls", () => {
  beforeEach(() => {
    localStorage.clear();
    useMarketStore.getState().resetMarket();
    useCustomScriptsStore.getState().resetCustomScripts();
    useIndicatorStore.getState().resetIndicators();
    useDrawingStore.getState().resetDrawings();
    vi.clearAllMocks();
  });

  it("supports store actions: selectedCustomScriptId, updateCustomScriptSource (in-place), reorderCustomScripts, and openCustomScriptEditor", () => {
    function StoreProbe() {
      const s = useChartStore();
      return (
        <div>
          <span data-testid="titles">{s.customScripts.map((c) => `${c.id}:${c.title}:${c.visible}`).join("|")}</span>
          <span data-testid="selected-scr">{s.selectedCustomScriptId ?? "none"}</span>
          <span data-testid="editing-chart-id">{s.editingChartScriptId ?? "none"}</span>
          <span data-testid="editor-open">{String(s.scriptEditorOpen)}</span>
          <span data-testid="script-to-edit">{s.scriptToEdit?.title ?? "none"}</span>
          <button
            data-testid="add-two"
            onClick={() => {
              s.addCustomScriptToChart({
                title: "Alpha Script",
                overlay: true,
                source: 'indicator "Alpha"\nplot close',
                language: "mersadscript",
                result: { series: [], markers: [], alerts: [] },
              });
              s.addCustomScriptToChart({
                title: "Private Store",
                overlay: false,
                isPrivateRuntime: true,
                scriptId: "priv-1",
                source: "",
                language: "mersadscript",
                result: { series: [], markers: [], alerts: [] },
              });
            }}
          />
          <button
            data-testid="update-first"
            onClick={() => {
              const first = s.customScripts[0];
              if (first) s.updateCustomScriptSource(first.id, { title: "Alpha v2", overlay: false });
            }}
          />
          <button data-testid="reorder" onClick={() => s.reorderCustomScripts(0, 1)} />
          <button
            data-testid="select-first"
            onClick={() => s.setSelectedCustomScriptId(s.customScripts[0]?.id ?? null)}
          />
          <button
            data-testid="edit-first"
            onClick={() => {
              const first = s.customScripts.find((c) => !c.isPrivateRuntime);
              if (first) s.openCustomScriptEditor(first.id);
            }}
          />
          <button
            data-testid="edit-private"
            onClick={() => {
              const priv = s.customScripts.find((c) => c.isPrivateRuntime);
              if (priv) s.openCustomScriptEditor(priv.id);
            }}
          />
        </div>
      );
    }

    const { getByTestId } = render(
      <Wrapper>
        <StoreProbe />
      </Wrapper>
    );

    fireEvent.click(getByTestId("add-two"));
    const initial = getByTestId("titles").textContent ?? "";
    expect(initial).toContain("Alpha Script:true");
    expect(initial).toContain("Private Store:true");
    const firstId = initial.split("|")[0].split(":")[0];

    fireEvent.click(getByTestId("update-first"));
    expect(getByTestId("titles").textContent).toContain(`${firstId}:Alpha v2:true`);

    fireEvent.click(getByTestId("reorder"));
    const reordered = (getByTestId("titles").textContent ?? "").split("|");
    expect(reordered[0]).toContain("Private Store");
    expect(reordered[1]).toContain("Alpha v2");

    fireEvent.click(getByTestId("select-first"));
    expect(getByTestId("selected-scr").textContent).not.toBe("none");

    // Private store script refuses editor open
    fireEvent.click(getByTestId("edit-private"));
    expect(getByTestId("editor-open").textContent).toBe("false");

    // Non-private script opens ScriptEditor with editingChartScriptId
    fireEvent.click(getByTestId("edit-first"));
    expect(getByTestId("editor-open").textContent).toBe("true");
    expect(getByTestId("editing-chart-id").textContent).toBe(firstId);
    expect(getByTestId("script-to-edit").textContent).toBe("Alpha v2");
  });

  it("renders FoldChip active script controls, debounced inline ScriptInputsForm popover, Reset defaults, Pick points, and hides Edit for private scripts", async () => {
    function ChipHost() {
      const s = useChartStore();
      return (
        <div>
          <span data-testid="chip-state">
            {s.customScripts.map((c) => `${c.title}:${c.visible}:${c.overlay}:${c.inputs?.len ?? ""}`).join("|")}
          </span>
          <span data-testid="active-tool">{s.activeScriptToolId ?? "none"}</span>
          <span data-testid="editor-open">{String(s.scriptEditorOpen)}</span>
          <button
            data-testid="seed-scripts"
            onClick={() => {
              s.addCustomScriptToChart({
                title: "My Tool",
                overlay: true,
                scriptKind: "tool",
                source: 'tool "My Tool" overlay\ninput len = 14\ninput a = point "Anchor"',
                language: "mersadscript",
                inputs: { len: 21, a: 0 },
                inputDefs: [
                  { key: "len", label: "Length", default: 14, kind: "number" },
                  { key: "a", label: "Anchor", default: 0, kind: "point" },
                ],
                result: { series: [], markers: [], alerts: [] },
              });
              s.addCustomScriptToChart({
                title: "Locked Store",
                overlay: false,
                isPrivateRuntime: true,
                scriptId: "store-99",
                source: "",
                language: "mersadscript",
                result: { series: [], markers: [], alerts: [] },
              });
            }}
          />
          <FoldChip inline />
        </div>
      );
    }

    render(
      <Wrapper>
        <ChipHost />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("seed-scripts"));
    // Both scripts appear inline; edit button exists only for non-private script (1 edit button total)
    expect(screen.getAllByText("My Tool").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Locked Store").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Edit script source")).toHaveLength(1);

    // Open inline ScriptInputsForm popover via settings gear on "My Tool"
    const gearBtns = screen.getAllByLabelText("Script settings");
    fireEvent.click(gearBtns[0]);
    expect(screen.getByText("Length")).toBeTruthy();
    expect(screen.getByText("Reset defaults")).toBeTruthy();
    expect(screen.getByText("Pick points")).toBeTruthy();

    // Update numeric input and wait for debounced store sync
    const lenInput = screen.getByDisplayValue("21");
    fireEvent.change(lenInput, { target: { value: "50" } });
    await waitFor(
      () => {
        expect(screen.getByTestId("chip-state").textContent).toContain("My Tool:true:true:50");
      },
      { timeout: 1000 }
    );

    // Reset defaults restores 14
    fireEvent.click(screen.getByText("Reset defaults"));
    expect(screen.getByTestId("chip-state").textContent).toContain("My Tool:true:true:14");

    // Pick points activates script tool picking and closes popover
    fireEvent.click(screen.getByText("Pick points"));
    expect(screen.getByTestId("active-tool").textContent).not.toBe("none");

    // Overlay toggle on non-tool script ("Locked Store") flips overlay false -> true
    const paneToggles = screen.getAllByLabelText("Toggle script pane");
    expect(paneToggles).toHaveLength(1); // "My Tool" is scriptKind="tool", so only Locked Store has pane toggle
    fireEvent.click(paneToggles[0]);
    expect(screen.getByTestId("chip-state").textContent).toContain("Locked Store:true:true");

    // Edit source opens ScriptEditor
    fireEvent.click(screen.getByLabelText("Edit script source"));
    expect(screen.getByTestId("editor-open").textContent).toBe("true");
  });

  it("syncs IndicatorsModal with selectedCustomScriptId, searches custom scripts from All, and supports private Re-run & Apply", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      json: async () => ({
        series: [{ name: "Priv", values: [1, 2], color: "#22c55e" }],
        markers: [],
        alerts: [],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    function ModalHost() {
      const s = useChartStore();
      return (
        <div>
          <span data-testid="series-count">
            {s.customScripts[0]?.result.series.length ?? 0}
          </span>
          <button
            data-testid="setup"
            onClick={() => {
              const id = s.addCustomScriptToChart({
                title: "VIP Alpha Signal",
                overlay: false,
                isPrivateRuntime: true,
                scriptId: "priv-script-7",
                source: "",
                language: "mersadscript",
                inputs: { fast: 9 },
                inputDefs: [{ key: "fast", label: "Fast", default: 9, kind: "number" }],
                result: { series: [], markers: [], alerts: [] },
              });
              s.setSelectedCustomScriptId(id);
              s.setIndicatorsModalOpen(true);
            }}
          />
          <IndicatorsModal />
        </div>
      );
    }

    render(
      <Wrapper>
        <ModalHost />
      </Wrapper>
    );

    fireEvent.click(screen.getByTestId("setup"));
    // Synced directly to selectedCustomScriptId detail pane
    expect(screen.getByText("Re-run & Apply")).toBeTruthy();

    // Private script Re-run & Apply posts to /api/v1/scripts/execute-private and updates result
    await act(async () => {
      fireEvent.click(screen.getByText("Re-run & Apply"));
    });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/api/v1/scripts/execute-private");
      expect(screen.getByTestId("series-count").textContent).toBe("1");
    });

    // Searchable from "All" view
    fireEvent.click(screen.getByTitle("Back"));
    const searchBox = screen.getByPlaceholderText(/Search indicator/i);
    fireEvent.change(searchBox, { target: { value: "VIP Alpha" } });
    expect(screen.getByText("Scripts on Chart")).toBeTruthy();
    expect(screen.getAllByText("VIP Alpha Signal").length).toBeGreaterThan(0);

    vi.unstubAllGlobals();
  });

  it("builds tooltip header features correctly and wires Object Tree & secondary split panes", () => {
    const publicFeatures = createIndicatorTooltipFeatures({
      canEdit: true,
      textColor: "#94a3b8",
      accentColor: "#7c3aed",
      bgSurface2: "#161922",
    });
    expect(publicFeatures.map((f) => f.id)).toEqual(["settings", "edit", "toggle", "remove"]);

    const privateFeatures = createIndicatorTooltipFeatures({
      canEdit: false,
      textColor: "#94a3b8",
      accentColor: "#7c3aed",
      bgSurface2: "#161922",
    });
    expect(privateFeatures.map((f) => f.id)).toEqual(["settings", "toggle", "remove"]);

    const adapterSrc = fs.readFileSync(path.resolve("components/chart/KLineChartAdapter.tsx"), "utf8");
    expect(adapterSrc).toContain('subscribeAction?.("onIndicatorTooltipFeatureClick"');
    expect(adapterSrc).toContain("paneScriptResults");
    expect(adapterSrc).not.toContain("if (!isPrimary || allKlinesRef.current.length === 0 || customScripts.length === 0)");

    const shellSrc = fs.readFileSync(path.resolve("components/layout/RightRail.tsx"), "utf8");
    const objectsTabSrc = fs.readFileSync(
      path.resolve("components/layout/ObjectsRailTab.tsx"),
      "utf8"
    );
    expect(shellSrc).toContain("<ObjectsRailTab />");
    expect(objectsTabSrc).toContain("openCustomScriptEditor(cs.id)");
    expect(objectsTabSrc).toContain("setSelectedCustomScriptId(cs.id)");
  });
});
