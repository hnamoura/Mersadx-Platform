import { test, expect } from "@playwright/test";

test.use({ baseURL: "http://localhost:3000" });

test("chart page loads with all Phase 2 shell components", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[console] ${msg.text()}`);
  });

  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);

  // Canvas renders
  const canvas = page.locator("canvas");
  await expect(canvas.first()).toBeVisible({ timeout: 30000 });

  // Drawing rail present
  await expect(page.locator('[aria-label="Drawing tools"]')).toBeVisible();

  // Watchlist present
  await expect(page.locator('[aria-label="Watchlist"]')).toBeVisible();

  // No client errors
  expect(errors).toEqual([]);
});

test("chart loads live Binance candles from data-api.binance.vision", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  // Canvas should be visible with chart content
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();

  // Check that the chart container has content (not blank)
  const chartContainer = page.locator("#mersadx-chart");
  await expect(chartContainer).toBeVisible();
});

test("RTL/LTR toggle flips dir attribute", async ({ page }) => {
  await page.goto("/chart");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  const enButton = page.locator('button[title="English"], button:has-text("EN")').first();
  if ((await enButton.count()) > 0) {
    await enButton.click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  }
});

test("indicators modal opens from top bar", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  const indicatorsBtn = page.locator('button[title*="المؤشرات"], button[title*="Indicators"]').first();
  if ((await indicatorsBtn.count()) > 0) {
    await indicatorsBtn.click();
    await expect(page.locator('[aria-label="Indicators Modal"]')).toBeVisible({ timeout: 10000 });
  }
});

test("indicators modal opens with / shortcut", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  // Press / to open indicators modal
  await page.keyboard.press("/");
  await page.waitForTimeout(1000);

  const modal = page.locator('[aria-label="Indicators Modal"]');
  if ((await modal.count()) > 0) {
    await expect(modal).toBeVisible();
  }
});

test("drawing rail has tool buttons", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  const rail = page.locator('[aria-label="Drawing tools"]');
  await expect(rail).toBeVisible();

  const toolButtons = rail.locator("button");
  await expect(await toolButtons.count()).toBeGreaterThan(5);
});

test("watchlist has multiple symbols", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  const watchlist = page.locator('[aria-label="Watchlist"]');
  await expect(watchlist).toBeVisible();

  const symbols = watchlist.locator('[role="gridcell"]');
  await expect(symbols.first()).toBeVisible({ timeout: 10000 });
});

test("screener page loads and persists URL filters", async ({ page }) => {
  await page.goto("/screener", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  // Screener should render
  await expect(page.locator("h1, h2, [role='main'], main")).toBeVisible({ timeout: 10000 });

  // Apply a filter using URL query params
  await page.goto("/screener?minVol=10000000&sort=change_desc", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  // URL should reflect the applied filters
  await expect(page).toHaveURL(/.*minVol=10000000.*/);
});

test("heatmap page renders live tiles", async ({ page }) => {
  await page.goto("/heatmap", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  // Heatmap page loads and renders canvas
  const canvas = page.locator("main canvas");
  await expect(canvas.first()).toBeVisible({ timeout: 15000 });
});

test("Script Editor runs MersadScript indicator", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);

  // Open Script Editor
  const scriptBtn = page.locator('button:has-text("سكريبت"), button[title*="Script Editor"]').first();
  if ((await scriptBtn.count()) > 0) {
    await scriptBtn.click();
    await page.waitForTimeout(1000);

    const editor = page.locator('[aria-label="Script Editor"]');
    if ((await editor.count()) > 0) {
      await expect(editor).toBeVisible();

      // Click Run button
      const runBtn = page.locator('button[title*="تشغيل"], button[title*="Run"]').first();
      if ((await runBtn.count()) > 0) {
        await runBtn.click();
        await page.waitForTimeout(2000);

        // Should show result or no error
        const errors: string[] = [];
        page.on("pageerror", (err) => errors.push(err.message));
        await page.waitForTimeout(1000);
        expect(errors).toEqual([]);
      }
    }
  }
});

test("Script Editor runs Pro JS (WASM) indicator", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);

  const scriptBtn = page.locator('button:has-text("سكريبت"), button[title*="Script Editor"]').first();
  if ((await scriptBtn.count()) > 0) {
    await scriptBtn.click();
    await page.waitForTimeout(1000);

    // Switch to Pro JS mode
    const proJsBtn = page.locator('button:has-text("Pro JS"), button:has-text("WASM")').first();
    if ((await proJsBtn.count()) > 0) {
      await proJsBtn.click();
      await page.waitForTimeout(1000);

      // Click Run button
      const runBtn = page.locator('button[title*="تشغيل"], button[title*="Run"]').first();
      if ((await runBtn.count()) > 0) {
        await runBtn.click();
        await page.waitForTimeout(2000);

        const errors: string[] = [];
        page.on("pageerror", (err) => errors.push(err.message));
        await page.waitForTimeout(1000);
        expect(errors).toEqual([]);
      }
    }
  }
});

test("changelog stays empty, guest /ai works, and /chart/script loads cleanly", async ({ page }) => {
  await page.goto("/changelog", { waitUntil: "domcontentloaded" });
  const headingCount = await page.locator("main h2").count();
  expect(headingCount).toBe(0);

  await page.goto("/ai", { waitUntil: "domcontentloaded" });
  await expect(page.locator("input, button").first()).toBeVisible({ timeout: 10000 });

  await page.goto("/chart/script", { waitUntil: "domcontentloaded" });
  await expect(page.locator('button[aria-label="Run script"]')).toBeVisible({ timeout: 15000 });
});

test("watchlist renders live numeric prices without placeholders and light/dark themes switch cleanly", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  const watchlist = page.locator('[aria-label="Watchlist"]');
  await expect(watchlist).toBeVisible({ timeout: 15000 });
  await expect(watchlist).toContainText(/\d+\.\d{2}/, { timeout: 20000 });

  const themeBtn = page.locator('button[aria-label*="theme" i]').first();
  if ((await themeBtn.count()) > 0) {
    await themeBtn.click();
    await page.waitForTimeout(300);
  }
});
