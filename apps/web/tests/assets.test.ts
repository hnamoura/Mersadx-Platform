import { describe, it, expect } from "vitest";
import {
  ASSET_CLASSES,
  detectAssetClass,
  isDelayedSymbol,
  isCryptoSymbol,
  getCuratedAssets,
  CURATED_ASSETS,
} from "@mersadx/shared";

describe("asset directory", () => {
  it("exposes six asset classes with a single delayed flag split", () => {
    expect(ASSET_CLASSES).toHaveLength(6);
    expect(ASSET_CLASSES.find((c) => c.value === "crypto")?.delayed).toBe(false);
    expect(ASSET_CLASSES.filter((c) => c.delayed)).toHaveLength(5);
  });

  it("detects asset class from curated symbols", () => {
    expect(detectAssetClass("BTCUSDT")).toBe("crypto");
    expect(detectAssetClass("EURUSD=X")).toBe("forex");
    expect(detectAssetClass("AAPL")).toBe("us");
    expect(detectAssetClass("GC=F")).toBe("metals");
    expect(detectAssetClass("^GSPC")).toBe("indices");
    expect(detectAssetClass("COMI.CA")).toBe("egx");
  });

  it("falls back to suffix heuristics for unknown symbols", () => {
    expect(detectAssetClass("DOGEUSDT")).toBe("crypto");
    expect(detectAssetClass("USDCHF=X")).toBe("forex");
    expect(detectAssetClass("SI=F")).toBe("metals");
    expect(detectAssetClass("^VIX")).toBe("indices");
    expect(detectAssetClass("XYZ.CA")).toBe("egx");
  });

  it("marks only non-crypto symbols as delayed", () => {
    expect(isDelayedSymbol("BTCUSDT")).toBe(false);
    expect(isCryptoSymbol("ETHUSDT")).toBe(true);
    expect(isDelayedSymbol("NVDA")).toBe(true);
    expect(isDelayedSymbol("TMGH.CA")).toBe(true);
  });

  it("provides curated lists for every class", () => {
    for (const def of ASSET_CLASSES) {
      expect(getCuratedAssets(def.value).length).toBeGreaterThan(0);
      expect(CURATED_ASSETS[def.value]).toBe(getCuratedAssets(def.value));
    }
  });
});