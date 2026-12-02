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

test("RTL/LTR toggle flips dir attribute", async ({ page }) => {
  await page.goto("/chart");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  const enButton = page.locator('button[title="English"], button:has-text("EN")').first();
  if ((await enButton.count()) > 0) {
    await enButton.click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  }
});

test("indicators modal opens via top bar", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  // Open indicators modal
  const indicatorsBtn = page.locator('button[title*="المؤشرات"], button[title*="Indicators"]').first();
  if ((await indicatorsBtn.count()) > 0) {
    await indicatorsBtn.click();
    // Modal should appear (look for the modal content)
    await expect(page.locator('[aria-label="Indicators Modal"]')).toBeVisible({ timeout: 10000 });
  }
});

test("drawing rail has tool buttons", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  const rail = page.locator('[aria-label="Drawing tools"]');
  await expect(rail).toBeVisible();

  // Should have multiple tool buttons
  const toolButtons = rail.locator("button");
  await expect(await toolButtons.count()).toBeGreaterThan(5);
});

test("watchlist has multiple symbols", async ({ page }) => {
  await page.goto("/chart");
  await page.waitForTimeout(2000);

  const watchlist = page.locator('[aria-label="Watchlist"]');
  await expect(watchlist).toBeVisible();

  const symbols = watchlist.locator('[role="gridcell"]');
  await expect(await symbols.count()).toBeGreaterThan(0);
});
