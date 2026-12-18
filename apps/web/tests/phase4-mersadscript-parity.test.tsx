import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";
import * as fs from "fs";
import * as path from "path";

import { parse } from "@/lib/scripting/mersadscript/parser";
import { check } from "@/lib/scripting/mersadscript/check";
import { ERROR_CODES, formatError } from "@/lib/scripting/mersadscript/errors";
import { evaluate, type Candle } from "@/lib/scripting/mersadscript/evaluator";
import {
  BUILTINS,
  KEYWORDS,
  SERIES_VARS,
  lintMersadScript,
} from "@/lib/scripting/codemirror-mersadscript";
import { extractScriptInfo } from "@/lib/scripting/inputs";
import { extractOtherSymbolRefs } from "@/lib/scripting/other-loader";
import { runQuickJSSandbox } from "@/lib/scripting/quickjs/sandbox";
import { ChartProvider, useChartStore } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { StrategyEquityDock } from "@/components/chart/StrategyEquityDock";
import { ScriptInfoBadges } from "@/components/scripting/ScriptInfoBadges";

const SAMPLE_CANDLES: Candle[] = Array.from({ length: 16 }, (_, i) => ({
  time: 1_700_000_000_000 + i * 3_600_000,
  open: 100 + i,
  high: 103 + i,
  low: 98 + i,
  close: 101 + i,
  volume: 1000 + i * 25,
}));

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((k: string): string | null => store[k] ?? null),
    setItem: vi.fn((k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: vi.fn((k: string) => {
      delete store[k];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", { value: localStorageMock });

describe("Phase 4.1: MersadScript Static Checker & Bilingual Diagnostics", () => {
  it("detects arity mismatches, tuple-unpack counts, and builtin shadowing", () => {
    const aritySrc = `
indicator "Arity Check" overlay
let x = ema(close)
draw x name "X"
`;
    const arityDiags = check(parse(aritySrc));
    expect(arityDiags.some((d) => d.code === "arity")).toBe(true);

    const tupleMissingSrc = `
indicator "Tuple Missing" pane
let m = macd(close, 12, 26, 9)
draw m name "M"
`;
    expect(check(parse(tupleMissingSrc)).some((d) => d.code === "tuple_needed")).toBe(true);

    const tupleCountSrc = `
indicator "Tuple Count" pane
let (a, b) = macd(close, 12, 26, 9)
draw a name "A"
`;
    expect(check(parse(tupleCountSrc)).some((d) => d.code === "tuple_count")).toBe(true);

    const notTupleSrc = `
indicator "Not Tuple" overlay
let (a, b) = ema(close, 14)
draw a name "A"
`;
    expect(check(parse(notTupleSrc)).some((d) => d.code === "not_tuple")).toBe(true);

    const shadowSrc = `
indicator "Shadow" overlay
let close = 42
draw close name "C"
`;
    expect(check(parse(shadowSrc)).some((d) => d.code === "reserved")).toBe(true);
  });

  it("enforces top-level-only draw/level and expert/tool rules", () => {
    const nestedDrawSrc = `
indicator "Nested Draw" overlay
if close > open then
  draw close name "Bad"
  level 100 name "Ref"
end
`;
    const topDiags = check(parse(nestedDrawSrc));
    expect(topDiags.filter((d) => d.code === "top_only").length).toBe(2);

    const indWithOrderSrc = `
indicator "Bad Order" overlay
if close > open then
  buy 50
end
let p = position
draw p name "P"
`;
    const expDiags = check(parse(indWithOrderSrc));
    expect(expDiags.filter((d) => d.code === "expert_only").length).toBe(2);

    const validExpertSrc = `
expert "Valid Expert" overlay
option capital = 10000
let f = ema(close, 3)
let s = ema(close, 6)
if crossup(f, s) then buy 100
if position > 0 then stop low
`;
    expect(check(parse(validExpertSrc))).toEqual([]);

    const badToolSrc = `
tool "Invalid Tool" overlay
draw close name "NoDraw"
`;
    const toolDiags = check(parse(badToolSrc));
    expect(toolDiags.some((d) => d.code === "tool_points")).toBe(true);
    expect(toolDiags.some((d) => d.code === "not_in_tool")).toBe(true);
  });

  it("formats bilingual errors with MersadScript/MersadX branding and zero external brands", () => {
    const diags = lintMersadScript('indicator "Lint"\nlet x = ema(close)', "ar");
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0].code).toBe("arity");
    expect(diags[0].message).toContain("[arity]");

    const enDiags = lintMersadScript('indicator "Lint"\nlet x = ema(close)', "en");
    expect(enDiags[0].message).toContain("takes 2 argument(s), got 1");

    for (const code of ERROR_CODES) {
      const sampleEn = formatError({ code, line: 1, col: 1, en: "ok", ar: "حسنا", severity: "error" }, "en");
      expect(sampleEn).toContain(`[${code}]`);
    }

    const phase4Files = [
      path.resolve(__dirname, "../lib/scripting/mersadscript/errors.ts"),
      path.resolve(__dirname, "../lib/scripting/mersadscript/check.ts"),
      path.resolve(__dirname, "../lib/scripting/mersadscript/worker.ts"),
      path.resolve(__dirname, "../lib/scripting/codemirror-mersadscript.ts"),
      path.resolve(__dirname, "../components/chart/StrategyEquityDock.tsx"),
    ];
    for (const f of phase4Files) {
      const text = fs.readFileSync(f, "utf8");
      expect(text).not.toMatch(/\b(chartavia|chartvia|exaado|viafail)\b/i);
      expect(text).not.toMatch(/(شارتافيا|شارتاڤيا|إكسادو)/);
    }
  });
});

describe("Phase 4.2: CodeMirror MersadScript Parity", () => {
  it("includes yes/no, missing Arabic keywords, newer builtins, and position/hamza series vars", () => {
    expect(KEYWORDS.has("yes")).toBe(true);
    expect(KEYWORDS.has("no")).toBe(true);

    const expectedArabicKeywords = [
      "لوّن", "كـ", "أعمدة", "علامة", "وسم", "فوق", "تحت",
      "نبّه", "نبه", "تنبيه", "إذا", "اذا", "إذن", "اذن", "ثم",
      "وإلا_إذا", "والا_اذا", "وإلا", "والا", "طالما", "نفذ",
      "لكل", "كرر", "من", "إلى", "الى", "اقطع", "توقف", "تخط",
      "تابع", "دالة", "أرجع", "ارجع", "نهاية", "اشتر", "اشتري",
      "شراء", "بع", "بيع", "اخرج", "وقف", "هدف", "و", "أو", "او",
      "ليس", "صحيح", "صح", "نعم", "خطأ", "خطا", "لا", "لاشيء",
    ];
    for (const kw of expectedArabicKeywords) {
      expect(KEYWORDS.has(kw)).toBe(true);
    }

    const expectedBuiltins = [
      "avg", "smooth", "hull", "bands", "either", "prev", "pct",
      "new_line", "new_box", "new_label", "vline", "hline", "new_circle",
      "move", "stretch", "retext", "recolor", "restyle", "erase", "erase_all",
      "new_panel", "cell", "cell_in", "moon_phase", "next_moon", "planet", "retrograde", "htf",
    ];
    for (const fn of expectedBuiltins) {
      expect(BUILTINS.has(fn)).toBe(true);
    }

    const expectedSeries = [
      "position", "entry_price", "bars_in_trade", "equity", "profit",
      "إغلاق", "أعلى", "أدنى", "وقت", "شمعة", "أخيرة", "اخيرة", "last", "hlcc4",
    ];
    for (const sv of expectedSeries) {
      expect(SERIES_VARS.has(sv)).toBe(true);
    }
  });
});

describe("Phase 4.3: info Metadata Extraction & Historical Alert Log", () => {
  it("extracts all info fields and validates https URLs", () => {
    const src = `
indicator "Package Demo" overlay
info version "2.1.0"
info author "MersadX Quant"
info description "Multi-bar trend filter"
info license "MIT"
info homepage "https://mersadx.com/docs"
info id "mersadx.trend-filter"
info credit "Research Desk"
info source "javascript:alert(1)"
draw close name "Close"
`;
    const meta = extractScriptInfo(src);
    expect(meta).toEqual({
      version: "2.1.0",
      author: "MersadX Quant",
      description: "Multi-bar trend filter",
      license: "MIT",
      homepage: "https://mersadx.com/docs",
      id: "mersadx.trend-filter",
      credit: "Research Desk",
    });
  });

  it("collects historical alertHistory across all bars while keeping alerts live-bar-only", () => {
    const seq: Candle[] = [
      { time: 1000, open: 100, high: 102, low: 99, close: 100, volume: 100 },
      { time: 2000, open: 100, high: 108, low: 100, close: 107, volume: 100 }, // crossup 105
      { time: 3000, open: 107, high: 109, low: 106, close: 108, volume: 100 },
      { time: 4000, open: 108, high: 108, low: 101, close: 102, volume: 100 }, // crossdown 105
    ];
    const src = `
indicator "Alert History" overlay
if crossup(close, 105) then
  alert "Cross UP {close}"
end
if crossdown(close, 105) then
  alert "Cross DOWN {close}"
end
`;
    const res = evaluate(parse(src), seq);
    expect(res.alerts).toHaveLength(1);
    expect(res.alerts[0].message).toContain("Cross DOWN");
    expect(res.alertHistory).toHaveLength(2);
    expect(res.alertHistory![0].message).toContain("Cross UP");
    expect(res.alertHistory![1].message).toContain("Cross DOWN");
  });
});

describe("Phase 4.4: Private Script otherNeeds Persistence & QuickJS Drawing Helpers", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it("extracts literal and symbol-input other() references and persists otherNeeds in store", () => {
    const src = `
indicator "Cross Asset" pane
input pair = symbol "US500" "Benchmark"
let a = other("BTCUSDT", "close")
let b = other(pair, "close")
draw a / b name "Ratio"
`;
    const refs = extractOtherSymbolRefs(src, { pair: "GOLD" });
    expect(refs).toEqual(["BTCUSDT", "GOLD"]);

    function StoreHarness() {
      const store = useChartStore();
      return (
        <div>
          <button
            data-testid="add-priv"
            onClick={() =>
              store.addCustomScriptToChart({
                title: "Private Macro",
                overlay: false,
                source: "",
                language: "mersadscript",
                scriptId: "priv-1",
                isPrivateRuntime: true,
                otherNeeds: ["BTCUSDT", "US500"],
                result: { series: [], markers: [], alerts: [] },
              })
            }
          />
          <span data-testid="needs">
            {JSON.stringify(store.customScripts[0]?.otherNeeds ?? [])}
          </span>
        </div>
      );
    }

    const { getByTestId } = render(
      <ChartProvider>
        <StoreHarness />
      </ChartProvider>
    );
    fireEvent.click(getByTestId("add-priv"));
    expect(getByTestId("needs").textContent).toBe('["BTCUSDT","US500"]');
    const saved = JSON.parse(localStorageMock.getItem("mersadx:customScripts") || "[]");
    expect(saved[0].otherNeeds).toEqual(["BTCUSDT", "US500"]);
  });

  it("exposes new_line, new_box, and new_label drawing helpers in QuickJS sandbox", async () => {
    const jsSource = `
      function calculate(ctx) {
        const lastIdx = ctx.candles.length - 1;
        const lastClose = ctx.candles[lastIdx].close;
        const lId = new_line(0, ctx.candles[0].low, lastIdx, lastClose, "blue", 2, "dashed");
        const bId = ctx.new_box(lastIdx - 3, lastClose + 2, lastIdx, lastClose - 2, "gold");
        const lblId = new_label(lastIdx, lastClose, "BOS", null, "above", "mint", "small");
        return {
          series: [{ name: "Close", color: "#3b82f6", width: 1, values: ctx.candles.map(c => c.close) }],
          markers: [],
          alerts: [],
          logs: [String(lId), String(bId), String(lblId)]
        };
      }
    `;
    const res = await runQuickJSSandbox(jsSource, SAMPLE_CANDLES, {});
    expect(res.drawings).toBeDefined();
    expect(res.drawings).toHaveLength(3);
    expect(res.drawings![0]).toMatchObject({
      type: "line",
      x1: 0,
      x2: SAMPLE_CANDLES.length - 1,
      style: "dashed",
      width: 2,
      t1: SAMPLE_CANDLES[0].time,
      t2: SAMPLE_CANDLES[SAMPLE_CANDLES.length - 1].time,
    });
    expect(res.drawings![1]).toMatchObject({
      type: "box",
      x1: SAMPLE_CANDLES.length - 4,
      x2: SAMPLE_CANDLES.length - 1,
    });
    expect(res.drawings![2]).toMatchObject({
      type: "label",
      text: "BOS",
      where: "above",
      size: "small",
    });
  });
});

describe("Phase 4.5: Strategy Trade Markers & Bottom Equity Dock on /chart", () => {
  it("toggles trade markers and bottom-docked equity curve directly on /chart", () => {
    function StrategyHarness() {
      const store = useChartStore();
      return (
        <div>
          <button
            data-testid="add-strat"
            onClick={() =>
              store.addCustomScriptToChart({
                title: "Trend Expert",
                overlay: true,
                scriptKind: "strategy",
                result: {
                  series: [],
                  markers: [],
                  alerts: [],
                  strategy: {
                    trades: [
                      {
                        side: "buy",
                        entryTime: 1_700_000_000_000,
                        entryPrice: 100,
                        exitTime: 1_700_010_800_000,
                        exitPrice: 112,
                        pnl: 1200,
                        pnlPct: 12,
                        barsHeld: 3,
                        reason: "signal",
                      },
                    ],
                    totalTrades: 1,
                    winRate: 100,
                    profitFactor: 99,
                    netProfit: 1200,
                    netProfitPct: 12,
                    maxDrawdownPct: 1.5,
                    equityCurve: [10000, 10400, 10250, 11200],
                    sharpeRatio: 2.1,
                    sortinoRatio: 2.8,
                    calmarRatio: 8,
                    maxConsecutiveWins: 1,
                    maxConsecutiveLosses: 0,
                    avgBarsInTrade: 3,
                    buyHoldReturnPct: 10,
                    monthlyReturns: [],
                    expectancy: 1200,
                    avgWin: 1200,
                    avgLoss: 0,
                    longTrades: 1,
                    longWinRate: 100,
                    shortTrades: 0,
                    shortWinRate: 0,
                    totalFees: 5,
                  },
                },
              })
            }
          />
          <span data-testid="markers-state">{String(store.strategyMarkersVisible)}</span>
          <StrategyEquityDock />
        </div>
      );
    }

    render(
      <LocaleProvider>
        <ChartProvider>
          <StrategyHarness />
        </ChartProvider>
      </LocaleProvider>
    );

    expect(screen.queryByTestId("chart-strategy-bar")).toBeNull();
    fireEvent.click(screen.getByTestId("add-strat"));

    expect(screen.getByTestId("chart-strategy-bar")).toBeTruthy();
    expect(screen.getByTestId("markers-state").textContent).toBe("true");
    expect(screen.queryByTestId("chart-strategy-equity-dock")).toBeNull();

    fireEvent.click(screen.getByTestId("toggle-strategy-markers"));
    expect(screen.getByTestId("markers-state").textContent).toBe("false");

    fireEvent.click(screen.getByTestId("toggle-strategy-equity"));
    const dock = screen.getByTestId("chart-strategy-equity-dock");
    expect(dock).toBeTruthy();
    expect(dock.querySelector("svg")).toBeTruthy();

    const { container } = render(
      <LocaleProvider>
        <ScriptInfoBadges
          info={{
            version: "1.4.0",
            author: "MersadX",
            description: "Desc",
            license: "MIT",
            homepage: "https://mersadx.com/docs",
            id: "mersadx.demo",
          }}
        />
      </LocaleProvider>
    );
    expect(container.textContent).toContain("v1.4.0");
    expect(container.textContent).toContain("MIT");
    expect(container.textContent).toContain("mersadx.demo");
    expect(container.querySelector("a[href='https://mersadx.com/docs']")).toBeTruthy();
  });
});
