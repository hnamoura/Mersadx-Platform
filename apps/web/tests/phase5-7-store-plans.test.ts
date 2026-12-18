import { describe, expect, it } from "vitest";
import { CURATED_STORE_ITEMS } from "@/lib/store-catalog";
import {
  CURATED_STORE_BUNDLES,
  EDIT_WINDOW_MS,
  buildReferralInviteUrl,
  captureChartCanvasThumbnail,
  computeBundleSavings,
  getEditWindowStatus,
  resolveBundleItems,
  summarizeReferralStats,
} from "@/lib/store-bundles";

describe("store-bundles helpers", () => {
  it("resolves curated product bundles cleanly against store catalog", () => {
    expect(CURATED_STORE_BUNDLES.length).toBeGreaterThanOrEqual(2);
    for (const bundle of CURATED_STORE_BUNDLES) {
      const items = resolveBundleItems(bundle, CURATED_STORE_ITEMS);
      expect(items.length).toBe(bundle.scriptSlugs.length);
      expect(bundle.bundlePriceUsd).toBe(0);
      expect(bundle.discountPercent).toBeGreaterThan(0);
      expect(bundle.discountPercent).toBeLessThanOrEqual(100);
      const text = `${bundle.titleEn} ${bundle.descEn} ${bundle.titleAr} ${bundle.descAr}`.toLowerCase();
      expect(text).not.toContain("tradingview");
      expect(text).not.toContain("pine script");
      expect(text).not.toContain("chartavia");
    }
  });

  it("computes bundle savings and clamps discount safely", () => {
    expect(computeBundleSavings(100, 70)).toEqual({ savedAmount: 30, discountPercent: 30 });
    expect(computeBundleSavings(49, 0)).toEqual({ savedAmount: 49, discountPercent: 100 });
    expect(computeBundleSavings(50, 80)).toEqual({ savedAmount: 0, discountPercent: 0 });
    expect(computeBundleSavings(0, 10)).toEqual({ savedAmount: 0, discountPercent: 0 });
  });

  it("evaluates the 1-hour post-publish edit window accurately", () => {
    const published = "2026-12-19T00:00:00.000Z";
    const baseMs = Date.parse(published);

    const openMid = getEditWindowStatus(published, baseMs + 15 * 60 * 1000, EDIT_WINDOW_MS);
    expect(openMid.isOpen).toBe(true);
    expect(openMid.remainingLabel).toBe("45:00");
    expect(openMid.progressPct).toBe(75);

    const closed = getEditWindowStatus(published, baseMs + 61 * 60 * 1000, EDIT_WINDOW_MS);
    expect(closed.isOpen).toBe(false);
    expect(closed.remainingMs).toBe(0);
    expect(closed.remainingLabel).toBe("00:00");
    expect(closed.progressPct).toBe(0);

    const invalid = getEditWindowStatus("not-a-date", baseMs);
    expect(invalid.isOpen).toBe(false);
    expect(invalid.remainingLabel).toBe("00:00");
  });

  it("builds referral invite URLs compatible with AuthModal ?invite= param", () => {
    expect(buildReferralInviteUrl("mersad-42", "https://mersadx.app/")).toBe(
      "https://mersadx.app/?invite=MERSAD-42"
    );
    expect(buildReferralInviteUrl("  abc_123 ", "https://mersadx.app")).toBe(
      "https://mersadx.app/?invite=ABC_123"
    );
    expect(buildReferralInviteUrl("   ", "https://mersadx.app")).toBe("");
  });

  it("summarizes referral invite stats accurately", () => {
    expect(
      summarizeReferralStats([
        { code: "A", max_uses: 5, used_count: 5 },
        { code: "B", max_uses: 5, used_count: 2 },
        { code: "C", max_uses: 10, used_count: 0 },
      ])
    ).toEqual({
      totalCodes: 3,
      totalUses: 7,
      totalCapacity: 20,
      activeCodes: 2,
    });
  });

  it("returns null cleanly from captureChartCanvasThumbnail when no canvas is mounted", () => {
    expect(captureChartCanvasThumbnail(null)).toBeNull();
  });
});
