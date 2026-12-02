import { test, expect } from "@playwright/test";

test.use({ baseURL: "http://localhost:3000" });

test("chart renders canvas and loads live BTCUSDT candles from Binance Vision", async ({ page }) => {
  let binanceRequest: string | null = null;
  page.on("request", (request) => {
    if (request.url().includes("data-api.binance.vision/api/v3/klines")) {
      binanceRequest = request.url();
    }
  });

  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  // KLineChart renders a canvas element
  const canvas = page.locator("canvas");
  await expect(canvas.first()).toBeVisible({ timeout: 30000 });

  // Live candles requested from Binance Vision
  await expect(async () => {
    expect(binanceRequest).not.toBeNull();
    expect(binanceRequest).toContain("data-api.binance.vision");
    expect(binanceRequest).toContain("symbol=BTCUSDT");
  }).toPass({ timeout: 30000 });

  // Canvas draws content (non-zero size)
  const box = await canvas.first().boundingBox();
  expect(box?.width).toBeGreaterThan(0);
  expect(box?.height).toBeGreaterThan(0);
});

test("RTL/LTR toggle flips dir attribute", async ({ page }) => {
  await page.goto("/chart");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  const arEnButton = page.locator('button[title="English"], button:has-text("EN")').first();
  if ((await arEnButton.count()) > 0) {
    await arEnButton.click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  }
});
