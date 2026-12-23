import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  injectScriptPayload,
  MAX_SILENT_REPAIR_ATTEMPTS,
  SCRIPT_INJECT_EVENT,
  validateMersadScript,
  type ScriptInjectEventDetail,
} from "@/lib/ai-chat/script-injector";
import { useUIStore } from "@/lib/stores/ui-store";

describe("script-injector (Phase F2)", () => {
  beforeEach(() => {
    useUIStore.getState().setScriptEditorOpen(false);
  });

  it("injects valid MersadScript with 0 repair retries and opens ScriptEditor", async () => {
    const validCode = [
      'indicator "Clean RSI" pane',
      "let r = rsi(close, 14)",
      'draw r name "RSI" color sky width 2',
    ].join("\n");

    const repairFn = vi.fn();
    let capturedDetail: ScriptInjectEventDetail | null = null;
    const listener = (e: Event) => {
      capturedDetail = (e as CustomEvent<ScriptInjectEventDetail>).detail;
    };
    window.addEventListener(SCRIPT_INJECT_EVENT, listener);

    try {
      const res = await injectScriptPayload(
        {
          title: "Clean RSI",
          language: "mersadscript",
          code: validCode,
          overlay: false,
          auto_run: true,
          auto_add_to_chart: true,
        },
        { repairFn }
      );

      expect(res.ok).toBe(true);
      expect(res.repairAttempts).toBe(0);
      expect(res.repairsApplied).toBe(0);
      expect(repairFn).not.toHaveBeenCalled();
      expect(useUIStore.getState().scriptEditorOpen).toBe(true);
      expect(capturedDetail).not.toBeNull();
      expect(capturedDetail!.language).toBe("mersadscript");
      expect(capturedDetail!.autoRun).toBe(true);
      expect(capturedDetail!.autoAddToChart).toBe(true);
    } finally {
      window.removeEventListener(SCRIPT_INJECT_EVENT, listener);
    }
  });

  it("fixes deterministic MersadScript errors locally without spending LLM retries", async () => {
    const fixableCode = [
      'indicator "Auto Repair Fix" pane',
      "let r = rsi(close, 14)",
      "let r = rsi(close, 21)",
      'draw r name "RSI" as hist color sky',
    ].join("\n");

    expect(validateMersadScript(fixableCode).ok).toBe(false);

    const repairFn = vi.fn();
    const res = await injectScriptPayload(
      {
        title: "Auto Repair Fix",
        language: "mersadscript",
        code: fixableCode,
        overlay: false,
        auto_run: true,
        auto_add_to_chart: false,
      },
      { repairFn }
    );

    expect(res.ok).toBe(true);
    expect(res.repairsApplied).toBeGreaterThan(0);
    expect(res.repairAttempts).toBe(0);
    expect(res.code).toContain("r := rsi(close, 21)");
    expect(res.code).toContain("as columns");
    expect(repairFn).not.toHaveBeenCalled();
  });

  it("recovers via silent script_repair when local auto-repair is not enough", async () => {
    const brokenCode = [
      'indicator "Broken Call" pane',
      "let r = nonexistent_fn_xyz(close, 14)",
      'draw r name "R" color sky',
    ].join("\n");

    expect(validateMersadScript(brokenCode).ok).toBe(false);

    const fixedCode = [
      'indicator "Fixed Call" pane',
      "let r = rsi(close, 14)",
      'draw r name "R" color sky',
    ].join("\n");

    const repairFn = vi.fn().mockResolvedValueOnce(fixedCode);

    const res = await injectScriptPayload(
      {
        title: "Broken Call",
        language: "mersadscript",
        code: brokenCode,
        overlay: false,
        auto_run: true,
        auto_add_to_chart: true,
      },
      { repairFn }
    );

    expect(res.ok).toBe(true);
    expect(res.repairAttempts).toBe(1);
    expect(repairFn).toHaveBeenCalledTimes(1);
    expect(repairFn.mock.calls[0][0].attempt).toBe(1);
  });

  it("hard-caps silent self-heal retries at 2 even when script remains broken", async () => {
    const stillBroken = [
      'indicator "Still Broken" pane',
      "let r = unknown_magic_fn(close)",
      'draw r name "R" color sky',
    ].join("\n");

    const repairFn = vi.fn().mockResolvedValue(stillBroken);

    const res = await injectScriptPayload(
      {
        title: "Still Broken",
        language: "mersadscript",
        code: stillBroken,
        overlay: false,
        auto_run: true,
        auto_add_to_chart: false,
      },
      { repairFn }
    );

    expect(res.ok).toBe(false);
    expect(res.repairAttempts).toBe(MAX_SILENT_REPAIR_ATTEMPTS);
    expect(MAX_SILENT_REPAIR_ATTEMPTS).toBe(2);
    expect(repairFn).toHaveBeenCalledTimes(2);
    expect(repairFn.mock.calls[0][0].attempt).toBe(1);
    expect(repairFn.mock.calls[1][0].attempt).toBe(2);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it("skips MersadScript parser and auto-repair for Pro JS (js_wasm)", async () => {
    const jsCode = "const out = candles.map(c => c.close); return { series: [{ name: 'C', values: out }], markers: [], alerts: [] };";
    const repairFn = vi.fn();
    let capturedDetail: ScriptInjectEventDetail | null = null;
    const listener = (e: Event) => {
      capturedDetail = (e as CustomEvent<ScriptInjectEventDetail>).detail;
    };
    window.addEventListener(SCRIPT_INJECT_EVENT, listener);

    try {
      const res = await injectScriptPayload(
        {
          title: "JS Close",
          language: "js_wasm",
          code: jsCode,
          overlay: true,
          auto_run: true,
          auto_add_to_chart: true,
        },
        { repairFn }
      );

      expect(res.ok).toBe(true);
      expect(res.language).toBe("js_wasm");
      expect(res.code).toBe(jsCode);
      expect(repairFn).not.toHaveBeenCalled();
      expect(capturedDetail!.language).toBe("js_wasm");
    } finally {
      window.removeEventListener(SCRIPT_INJECT_EVENT, listener);
    }
  });
});
