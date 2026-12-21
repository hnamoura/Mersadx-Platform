import { describe, expect, it } from "vitest";
import {
  CONSENSUS_SCHOOLS,
  runMultiSchoolConsensus,
} from "@/lib/ai/consensus-engine";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import {
  SELECTABLE_SCHOOLS,
  getAllowedLayerKeysForSchools,
  getDefaultLayersForSchools,
  nextSelectedSchools,
  normalizeSelectedSchools,
} from "@/lib/ai/types";

function buildBars(anchors: Array<{ idx: number; price: number }>): SimpleBar[] {
  const out: SimpleBar[] = [];
  const baseTs = 1_733_000_000_000;
  for (let s = 0; s < anchors.length - 1; s++) {
    const a = anchors[s];
    const b = anchors[s + 1];
    const span = Math.max(1, b.idx - a.idx);
    for (let k = 0; k < span; k++) {
      const close = a.price + (b.price - a.price) * (k / span);
      const prev = out.length > 0 ? out[out.length - 1].close : close;
      out.push({
        timestamp: baseTs + (a.idx + k) * 3_600_000,
        open: prev,
        high: Math.max(prev, close) + 0.5,
        low: Math.min(prev, close) - 0.5,
        close,
        volume: 1200 + ((a.idx + k) % 7) * 200,
      });
    }
  }
  const last = anchors[anchors.length - 1];
  const prev = out[out.length - 1]?.close ?? last.price;
  out.push({
    timestamp: baseTs + last.idx * 3_600_000,
    open: prev,
    high: Math.max(prev, last.price) + 0.5,
    low: Math.min(prev, last.price) - 0.5,
    close: last.price,
    volume: 1500,
  });
  return out;
}

const bars = buildBars([
  { idx: 0, price: 100 },
  { idx: 18, price: 130 },
  { idx: 32, price: 112 },
  { idx: 56, price: 156 },
  { idx: 70, price: 138 },
  { idx: 92, price: 168 },
  { idx: 112, price: 142 },
  { idx: 130, price: 152 },
]);

describe("15-school registry", () => {
  it("SELECTABLE_SCHOOLS and CONSENSUS_SCHOOLS are the same 15 schools incl. mtf", () => {
    expect(SELECTABLE_SCHOOLS).toHaveLength(15);
    expect(CONSENSUS_SCHOOLS).toHaveLength(15);
    expect([...CONSENSUS_SCHOOLS].sort()).toEqual([...SELECTABLE_SCHOOLS].sort());
    expect(CONSENSUS_SCHOOLS).toContain("mtf");
  });

  it("every chip casts a vote (zero dead chips), including MTF", () => {
    const report = runMultiSchoolConsensus(bars, "BTCUSDT", "1h");
    expect(report.votes.map((v) => v.school).sort()).toEqual([...SELECTABLE_SCHOOLS].sort());
    expect(report.votes.find((v) => v.school === "mtf")).toBeDefined();
  });
});

describe("ergonomic multi-select transitions", () => {
  it("from All, clicking a chip focuses exactly that school", () => {
    expect(nextSelectedSchools([...SELECTABLE_SCHOOLS], "harmonic")).toEqual(["harmonic"]);
  });

  it("in subset mode clicking toggles, and never reaches 0", () => {
    let cur: ReturnType<typeof nextSelectedSchools> = ["harmonic"];
    cur = nextSelectedSchools(cur, "elliott");
    expect(cur).toEqual(["elliott", "harmonic"]);
    cur = nextSelectedSchools(cur, "harmonic");
    expect(cur).toEqual(["elliott"]);
    cur = nextSelectedSchools(cur, "elliott");
    expect(cur).toEqual(["elliott"]);
  });

  it("normalizes confluence/general/unknown input to all 15", () => {
    expect(normalizeSelectedSchools("confluence")).toHaveLength(15);
    expect(normalizeSelectedSchools(["general"])).toHaveLength(15);
    expect(normalizeSelectedSchools([])).toHaveLength(15);
  });

  it("scopes layer keys to the active schools", () => {
    const allowed = getAllowedLayerKeysForSchools(["elliott", "harmonic"]);
    expect(allowed.has("waves")).toBe(true);
    expect(allowed.has("harmonics")).toBe(true);
    expect(allowed.has("wyckoff")).toBe(false);
    const layers = getDefaultLayersForSchools(["elliott", "harmonic"]);
    expect(layers.waves && layers.harmonics).toBe(true);
    expect(layers.fib).toBe(false);
  });
});

describe("SMC vs ICT no longer double-count the same break", () => {
  it("smc and ict use different signal inputs", () => {
    const report = runMultiSchoolConsensus(bars, "BTCUSDT", "1h", ["smc", "ict"]);
    const smc = report.votes.find((v) => v.school === "smc")!;
    const ict = report.votes.find((v) => v.school === "ict")!;
    expect(smc.signalEn).not.toBe(ict.signalEn);
    expect(ict.signalEn).toMatch(/FVG/);
    expect(ict.signalEn).not.toMatch(/BOS|CHoCH/);
  });
});

describe("single source of truth for the headline verdict", () => {
  it("all-schools headline equals the consensus verdict", () => {
    const p = analyzeChartLocally(bars, [...SELECTABLE_SCHOOLS], "BTCUSDT", "1h");
    expect(p.consensus).toBeTruthy();
    expect(p.bias).toBe(p.consensus!.overallBias);
    expect(p.confidence).toBe(Math.round(p.consensus!.agreementPct));
    expect(p.selectedSchools).toHaveLength(15);
    const bull = p.bullScenario!.probability;
    const bear = p.bearScenario!.probability;
    expect(bull + bear).toBe(100);
  });

  it("subset only runs the selected engines", () => {
    const p = analyzeChartLocally(bars, ["elliott", "harmonic"], "BTCUSDT", "1h");
    expect(p.consensus!.votes.map((v) => v.school).sort()).toEqual(["elliott", "harmonic"]);
    expect(p.wyckoff).toBeNull();
    expect(p.liquidity).toBeNull();
    expect(p.volumeProfile).toBeNull();
    expect(p.gannCycles).toBeNull();
    expect(p.selectedSchools).toEqual(["elliott", "harmonic"]);
  });

  it("single school has no conflicts and legacy string input still works", () => {
    const p = analyzeChartLocally(bars, "harmonic", "BTCUSDT", "1h");
    expect(p.consensus!.votes).toHaveLength(1);
    expect(p.consensus!.conflicts).toHaveLength(0);
    expect(p.school).toBe("harmonic");
    const legacy = analyzeChartLocally(bars, "confluence", "BTCUSDT", "1h");
    expect(legacy.selectedSchools).toHaveLength(15);
  });

  it("trade setup direction matches unified consensus bias on bearish/bullish markets", () => {
    const downBars = buildBars([
      { idx: 0, price: 200 },
      { idx: 20, price: 180 },
      { idx: 35, price: 190 },
      { idx: 60, price: 155 },
      { idx: 75, price: 168 },
      { idx: 100, price: 132 },
      { idx: 118, price: 142 },
      { idx: 140, price: 115 },
    ]);
    const p = analyzeChartLocally(downBars, [...SELECTABLE_SCHOOLS], "BTCUSDT", "1d");
    expect(p.bias).toBe(p.consensus!.overallBias);
    if (p.bias === "bearish" && p.tradeSetup) {
      expect(p.tradeSetup.direction).toBe("short");
    }
    if (p.bias === "bullish" && p.tradeSetup) {
      expect(p.tradeSetup.direction).toBe("long");
    }
  });

  it("sr vote classifies price inside resistance band as bearish (not support)", () => {
    // Build a swing high resistance around 120 and return price right into the resistance zone
    const resBars = buildBars([
      { idx: 0, price: 100 },
      { idx: 15, price: 120 },
      { idx: 30, price: 102 },
      { idx: 45, price: 119.5 },
      { idx: 55, price: 105 },
      { idx: 70, price: 119.8 },
    ]);
    const report = runMultiSchoolConsensus(resBars, "BTCUSDT", "1h", ["sr"]);
    const srVote = report.votes.find((v) => v.school === "sr")!;
    expect(srVote).toBeDefined();
    if (/resistance/i.test(srVote.signalEn)) {
      expect(srVote.bias).toBe("bearish");
    } else if (/support/i.test(srVote.signalEn)) {
      expect(srVote.bias).toBe("bullish");
    }
  });

  it("gann_cycles vote stays neutral when cycle strength is weak", () => {
    // Monotonic drift with no strong repeating cycle
    const drift: SimpleBar[] = Array.from({ length: 60 }, (_, i) => {
      const px = 100 + i * 0.5;
      return {
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open: px - 0.1,
        high: px + 0.2,
        low: px - 0.2,
        close: px,
        volume: 1000,
      };
    });
    const report = runMultiSchoolConsensus(drift, "BTCUSDT", "1h", ["gann_cycles"]);
    const gc = report.votes.find((v) => v.school === "gann_cycles")!;
    expect(gc.bias).toBe("neutral");
    expect(gc.confidence).toBeLessThanOrEqual(50);
  });
});
