import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate, type Candle } from "@/lib/scripting/mersadscript/evaluator";
import {
  WIZARD_TEMPLATES,
  generateWizardScript,
  getDefaultWizardConfig,
} from "@/lib/scripting/wizard-templates";
import {
  SCRIPT_SCREENER_PRESETS,
  compileMersadScriptForScreener,
  runMersadScriptOnCandles,
} from "@/lib/scripting/screener-runner";
import { NewScriptWizard } from "@/components/scripting/NewScriptWizard";
import { LocaleProvider } from "@/lib/locale";

function makeCandles(closes: number[], volumes?: number[]): Candle[] {
  const start = 1700000000000;
  return closes.map((c, i) => ({
    time: start + i * 3600_000,
    open: i === 0 ? c : closes[i - 1],
    high: c * 1.01,
    low: c * 0.99,
    close: c,
    volume: volumes ? volumes[i] : 1000 + (i % 5) * 100,
  }));
}

describe("Phase 5.7 — New Script Wizard Templates", () => {
  const sampleCandles = makeCandles(
    Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 4) * 8 + i * 0.25)
  );

  it("generates parseable & evaluable MersadScript for every wizard template", () => {
    for (const tpl of WIZARD_TEMPLATES) {
      const base = getDefaultWizardConfig("mersadscript");
      const cfg = {
        ...base,
        templateId: tpl.id,
        title: `Test ${tpl.titleEn}`,
        overlay: tpl.defaultOverlay,
        paramA: tpl.defaultParamA,
        paramB: tpl.defaultParamB,
        paramC: tpl.defaultParamC,
        includeMarkers: true,
        includeAlerts: true,
        includeLevels: true,
        includeScreenerNote: true,
      };
      const code = generateWizardScript(cfg);
      expect(code.length).toBeGreaterThan(20);
      const def = parse(code);
      expect(def.title).toBe(`Test ${tpl.titleEn}`);
      const res = evaluate(def, sampleCandles);
      expect(res.series.length).toBeGreaterThan(0);
    }
  });

  it("supports strategy kind with buy/sell signals and clean JS sandbox templates", () => {
    const stratCode = generateWizardScript({
      ...getDefaultWizardConfig("mersadscript"),
      kind: "strategy",
      templateId: "ema-cross",
      title: "My Strategy",
    });
    expect(stratCode).toContain('strategy "My Strategy"');
    expect(stratCode).toContain("buy");
    expect(stratCode).toContain("sell");
    const def = parse(stratCode);
    expect(def.kind).toBe("strategy");
    evaluate(def, sampleCandles);

    const jsCode = generateWizardScript({
      ...getDefaultWizardConfig("js_wasm"),
      templateId: "rsi-zones",
      title: "JS RSI",
    });
    expect(jsCode).toContain("function calculate(ctx)");
    expect(jsCode).toContain("ctx.ta.rsi");
  });

  it("renders the 3-step wizard and emits payload on completion", () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();
    render(
      <LocaleProvider>
        <NewScriptWizard open onClose={onClose} onCreate={onCreate} initialLanguage="mersadscript" />
      </LocaleProvider>
    );

    const titleInput = screen.getByDisplayValue("EMA Crossover");
    fireEvent.change(titleInput, { target: { value: "Wizard Test Script" } });

    fireEvent.click(screen.getByRole("button", { name: /التالي|Next/i }));
    fireEvent.click(screen.getByRole("button", { name: /Bollinger Breakout|اختراق بولنجر/i }));

    fireEvent.click(screen.getByRole("button", { name: /التالي|Next/i }));
    expect(screen.getByText(/let upper = basis \+ dev/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /إنشاء السكربت|Create Script/i }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0][0];
    expect(payload.title).toBe("Wizard Test Script");
    expect(payload.source).toContain('indicator "Wizard Test Script" overlay');
    expect(payload.source).toContain("let upper = basis + dev");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Phase 5.7 — MersadScript Screener Runner", () => {
  it("compiles and runs every built-in screener preset without errors", () => {
    const candles = makeCandles(
      Array.from({ length: 60 }, (_, i) => 50 + Math.cos(i / 5) * 6 + i * 0.1)
    );
    for (const preset of SCRIPT_SCREENER_PRESETS) {
      const compiled = compileMersadScriptForScreener(preset.source);
      expect(compiled.ok, `Preset ${preset.id} failed to compile`).toBe(true);
      const match = runMersadScriptOnCandles(preset.source, candles, {
        symbol: "BTCUSDT",
        matchMode: preset.matchMode,
        lookbackBars: preset.lookbackBars,
      });
      expect(match.error).toBeUndefined();
      expect(match.symbol).toBe("BTCUSDT");
    }
  });

  it("matches alertHistory within lookbackBars and skips stale alerts", () => {
    const closes = [
      ...Array.from({ length: 25 }, () => 100),
      100,
      100,
      100,
    ];
    const volumes = [
      ...Array.from({ length: 25 }, () => 1000),
      5000, // spike at bar 25 (2 bars ago)
      1000, // bar 26
      1000, // bar 27 (latest)
    ];
    const candles = makeCandles(closes, volumes);
    const spikePreset = SCRIPT_SCREENER_PRESETS.find((p) => p.id === "volume-spike")!;

    const recent = runMersadScriptOnCandles(spikePreset.source, candles, {
      symbol: "ETHUSDT",
      matchMode: "any_alert",
      lookbackBars: 3,
    });
    expect(recent.matched).toBe(true);
    expect(recent.barsAgo).toBe(2);

    const strict = runMersadScriptOnCandles(spikePreset.source, candles, {
      symbol: "ETHUSDT",
      matchMode: "any_alert",
      lookbackBars: 1,
    });
    expect(strict.matched).toBe(false);
  });

  it("supports series_gt / series_lt thresholds and bull_marker matching", () => {
    const uptrend = makeCandles(Array.from({ length: 50 }, (_, i) => 100 + i * 2));
    const rsiScript = `indicator "RSI Test"
let r = rsi(close, 14)
draw r name "RSI" color sky width 2`;

    const gt = runMersadScriptOnCandles(rsiScript, uptrend, {
      symbol: "SOLUSDT",
      matchMode: "series_gt",
      lookbackBars: 1,
      threshold: 70,
    });
    expect(gt.matched).toBe(true);
    expect(gt.primarySeriesName).toBe("RSI");
    expect((gt.primarySeriesValue ?? 0) > 70).toBe(true);

    const lt = runMersadScriptOnCandles(rsiScript, uptrend, {
      symbol: "SOLUSDT",
      matchMode: "series_lt",
      lookbackBars: 1,
      threshold: 30,
    });
    expect(lt.matched).toBe(false);

    const markerScript = `indicator "Marker Test" overlay
if close > close[1] then
  mark below "▲" color green
end`;
    const bull = runMersadScriptOnCandles(markerScript, uptrend, {
      symbol: "AVAXUSDT",
      matchMode: "bull_marker",
      lookbackBars: 2,
    });
    expect(bull.matched).toBe(true);
    expect(bull.direction).toBe("bull");
  });

  it("returns clean error payloads on invalid syntax or insufficient candles", () => {
    const bad = runMersadScriptOnCandles("if (( broken", makeCandles([1, 2, 3, 4]), {
      symbol: "BADUSDT",
      matchMode: "any_alert",
      lookbackBars: 2,
    });
    expect(bad.matched).toBe(false);
    expect(typeof bad.error).toBe("string");

    const tiny = runMersadScriptOnCandles(SCRIPT_SCREENER_PRESETS[0].source, makeCandles([100]), {
      symbol: "TINYUSDT",
      matchMode: "any_alert",
      lookbackBars: 2,
    });
    expect(tiny.matched).toBe(false);
    expect(tiny.error).toBeUndefined();
  });
});
