import { test, expect, type Page } from "@playwright/test";

test.use({ baseURL: "http://localhost:3000" });

const BASE_TIME = 1_700_000_000_000;
const HOUR_MS = 3_600_000;

function buildKlinesFixture(count = 120, startPrice = 67_500) {
  const rows: (number | string)[][] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const openTime = BASE_TIME + i * HOUR_MS;
    const delta = Math.sin(i * 0.35) * 280 + (i % 3 === 0 ? 110 : -70);
    const open = price;
    const close = Math.max(100, open + delta);
    const high = Math.max(open, close) + 180;
    const low = Math.min(open, close) - 160;
    const volume = (120 + (i % 15) * 25).toFixed(4);
    rows.push([
      openTime,
      open.toFixed(2),
      high.toFixed(2),
      low.toFixed(2),
      close.toFixed(2),
      volume,
      openTime + HOUR_MS - 1,
      (Number(volume) * close).toFixed(2),
      450 + i * 5,
      (Number(volume) * 0.55).toFixed(4),
      (Number(volume) * 0.55 * close).toFixed(2),
      "0",
    ]);
    price = close;
  }
  return rows;
}

const TICKER_FIXTURES = [
  {
    symbol: "BTCUSDT",
    lastPrice: "68420.50",
    priceChange: "1240.20",
    priceChangePercent: "1.85",
    highPrice: "69100.00",
    lowPrice: "66950.00",
    volume: "28450.12",
    quoteVolume: "1945000000.00",
    openPrice: "67180.30",
    prevClosePrice: "67180.30",
    count: 1523400,
  },
  {
    symbol: "ETHUSDT",
    lastPrice: "3520.80",
    priceChange: "82.40",
    priceChangePercent: "2.40",
    highPrice: "3580.00",
    lowPrice: "3410.00",
    volume: "345100.50",
    quoteVolume: "1215000000.00",
    openPrice: "3438.40",
    prevClosePrice: "3438.40",
    count: 984200,
  },
  {
    symbol: "SOLUSDT",
    lastPrice: "178.45",
    priceChange: "-2.35",
    priceChangePercent: "-1.30",
    highPrice: "184.20",
    lowPrice: "175.10",
    volume: "4210000.00",
    quoteVolume: "751000000.00",
    openPrice: "180.80",
    prevClosePrice: "180.80",
    count: 645000,
  },
  {
    symbol: "BNBUSDT",
    lastPrice: "612.30",
    priceChange: "8.10",
    priceChangePercent: "1.34",
    highPrice: "618.00",
    lowPrice: "601.50",
    volume: "390500.00",
    quoteVolume: "239000000.00",
    openPrice: "604.20",
    prevClosePrice: "604.20",
    count: 312000,
  },
  {
    symbol: "XRPUSDT",
    lastPrice: "0.6245",
    priceChange: "0.0145",
    priceChangePercent: "2.38",
    highPrice: "0.6310",
    lowPrice: "0.6050",
    volume: "285000000.00",
    quoteVolume: "178000000.00",
    openPrice: "0.6100",
    prevClosePrice: "0.6100",
    count: 420000,
  },
];

const COINGECKO_MARKETS_FIXTURE = [
  {
    id: "bitcoin",
    symbol: "btc",
    name: "Bitcoin",
    image: "",
    current_price: 68420.5,
    market_cap: 1_340_000_000_000,
    total_volume: 29_500_000_000,
    price_change_percentage_24h: 1.85,
  },
  {
    id: "ethereum",
    symbol: "eth",
    name: "Ethereum",
    image: "",
    current_price: 3520.8,
    market_cap: 423_000_000_000,
    total_volume: 14_200_000_000,
    price_change_percentage_24h: 2.4,
  },
  {
    id: "solana",
    symbol: "sol",
    name: "Solana",
    image: "",
    current_price: 178.45,
    market_cap: 82_000_000_000,
    total_volume: 3_400_000_000,
    price_change_percentage_24h: -1.3,
  },
];

const KLINES_FIXTURE = buildKlinesFixture();

async function mockExternalMarketRoutes(page: Page) {
  await page.route(
    /^https:\/\/(data-api\.binance\.vision|api\d?\.binance\.com|fapi\.binance\.com)\/.*/,
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.includes("/klines")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(KLINES_FIXTURE),
        });
      }
      if (url.pathname.includes("/ticker/24hr")) {
        const sym = url.searchParams.get("symbol");
        if (sym) {
          const hit = TICKER_FIXTURES.find((t) => t.symbol === sym) ?? TICKER_FIXTURES[0];
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ...hit, symbol: sym }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(TICKER_FIXTURES),
        });
      }
      if (url.pathname.includes("/ticker/price")) {
        const sym = url.searchParams.get("symbol");
        if (sym) {
          const hit = TICKER_FIXTURES.find((t) => t.symbol === sym) ?? TICKER_FIXTURES[0];
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ symbol: sym, price: hit.lastPrice }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(TICKER_FIXTURES.map((t) => ({ symbol: t.symbol, price: t.lastPrice }))),
        });
      }
      if (url.pathname.includes("/depth")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            lastUpdateId: 1000,
            bids: [["68419.00", "1.25"], ["68418.00", "2.50"]],
            asks: [["68421.00", "1.10"], ["68422.00", "3.00"]],
          }),
        });
      }
      if (url.pathname.includes("/aggTrades")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        });
      }
      if (url.pathname.includes("/exchangeInfo")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            symbols: TICKER_FIXTURES.map((t) => ({
              symbol: t.symbol,
              status: "TRADING",
              baseAsset: t.symbol.replace(/USDT$/, ""),
              quoteAsset: "USDT",
            })),
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    }
  );

  await page.route(/^https:\/\/api\.coingecko\.com\/.*/, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/coins/markets")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(COINGECKO_MARKETS_FIXTURE),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: { total_market_cap: { usd: 2_450_000_000_000 } } }),
    });
  });

  await page.route(
    /^https:\/\/(api\.bybit\.com|www\.okx\.com|api\.mexc\.com|api\.gateio\.ws|query1\.finance\.yahoo\.com)\/.*/,
    async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      })
  );
}

test.beforeEach(async ({ page }) => {
  await mockExternalMarketRoutes(page);
});

test("chart page loads with all Phase 2 shell components", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[console] ${msg.text()}`);
  });

  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[aria-label="Drawing tools"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[aria-label="Watchlist"]')).toBeVisible({ timeout: 15_000 });

  expect(errors).toEqual([]);
});

test("chart loads mocked Binance candles deterministically", async ({ page }) => {
  const klinesReqPromise = page.waitForResponse(
    (res) => res.url().includes("/klines") && res.status() === 200
  );

  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  const klinesRes = await klinesReqPromise;
  expect(klinesRes.ok()).toBe(true);

  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#mersadx-chart")).toBeVisible({ timeout: 15_000 });
});

test("RTL/LTR toggle flips dir attribute", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  const enButton = page
    .locator('button[title="English"], button[aria-label="Switch to English"]')
    .first();
  await expect(enButton).toBeVisible({ timeout: 15_000 });
  await enButton.click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("indicators modal opens from top bar", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const indicatorsBtn = page
    .locator('button[title*="المؤشرات"], button[title*="Indicators"]')
    .first();
  await expect(indicatorsBtn).toBeVisible({ timeout: 15_000 });
  await indicatorsBtn.click();
  await expect(page.locator('[aria-label="Indicators Modal"]')).toBeVisible({ timeout: 10_000 });
});

test("indicators modal opens with / shortcut", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press("/");
  await expect(page.locator('[aria-label="Indicators Modal"]')).toBeVisible({ timeout: 10_000 });
});

test("drawing rail has tool buttons", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const rail = page.locator('[aria-label="Drawing tools"]');
  await expect(rail).toBeVisible({ timeout: 15_000 });

  const count = await rail.locator("button").count();
  expect(count).toBeGreaterThan(5);
});

test("watchlist has multiple symbols", async ({ page }) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const watchlist = page.locator('[aria-label="Watchlist"]');
  await expect(watchlist).toBeVisible({ timeout: 15_000 });
  await expect(watchlist.locator('[role="gridcell"]').first()).toBeVisible({ timeout: 15_000 });
});

test("screener page loads and persists URL filters", async ({ page }) => {
  await page.goto("/screener", { waitUntil: "domcontentloaded" });
  await expect(page.locator("h1, h2, [role='main'], main").first()).toBeVisible({
    timeout: 15_000,
  });

  await page.goto("/screener?minVol=10000000&sort=change_desc", {
    waitUntil: "domcontentloaded",
  });
  await expect(page).toHaveURL(/.*minVol=10000000.*/);
  await expect(page.locator("h1, h2, [role='main'], main").first()).toBeVisible({
    timeout: 15_000,
  });
});

test("heatmap page renders live tiles", async ({ page }) => {
  await page.goto("/heatmap", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main canvas").first()).toBeVisible({ timeout: 15_000 });
});

test("Script Editor runs MersadScript indicator", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const scriptBtn = page
    .locator('button:has-text("سكريبت"), button[title*="Script Editor"], button[title*="محرر السكربت"]')
    .first();
  await expect(scriptBtn).toBeVisible({ timeout: 15_000 });
  await scriptBtn.click();

  const editor = page.locator('[aria-label="Script Editor"]');
  await expect(editor).toBeVisible({ timeout: 10_000 });

  const runBtn = page
    .locator('button[aria-label="Run script"], button[title*="تشغيل"], button[title*="Run"]')
    .first();
  await expect(runBtn).toBeVisible({ timeout: 10_000 });
  await runBtn.click();

  await expect(editor).toBeVisible();
  expect(errors).toEqual([]);
});

test("Script Editor runs Pro JS (WASM) indicator", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const scriptBtn = page
    .locator('button:has-text("سكريبت"), button[title*="Script Editor"], button[title*="محرر السكربت"]')
    .first();
  await expect(scriptBtn).toBeVisible({ timeout: 15_000 });
  await scriptBtn.click();

  const editor = page.locator('[aria-label="Script Editor"]');
  await expect(editor).toBeVisible({ timeout: 10_000 });

  const proJsBtn = editor.locator('button:has-text("Pro JS"), button:has-text("WASM")').first();
  await expect(proJsBtn).toBeVisible({ timeout: 10_000 });
  await proJsBtn.click();

  const runBtn = page
    .locator('button[aria-label="Run script"], button[title*="تشغيل"], button[title*="Run"]')
    .first();
  await expect(runBtn).toBeVisible({ timeout: 10_000 });
  await runBtn.click();

  await expect(editor).toBeVisible();
  expect(errors).toEqual([]);
});

test("changelog loads cleanly, guest /ai works, and /chart/script loads cleanly", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/changelog", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main")).toBeVisible({ timeout: 10_000 });

  await page.goto("/ai", { waitUntil: "domcontentloaded" });
  await expect(page.locator("input, button").first()).toBeVisible({ timeout: 10_000 });

  await page.goto("/chart/script", { waitUntil: "domcontentloaded" });
  await expect(page.locator('button[aria-label="Run script"]')).toBeVisible({ timeout: 15_000 });

  expect(errors).toEqual([]);
});

test("watchlist renders live numeric prices without placeholders and light/dark themes switch cleanly", async ({
  page,
}) => {
  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  const watchlist = page.locator('[aria-label="Watchlist"]');
  await expect(watchlist).toBeVisible({ timeout: 15_000 });
  await expect(watchlist).toContainText(/\d+\.\d{2}/, { timeout: 20_000 });

  const html = page.locator("html");
  const beforeClass = (await html.getAttribute("class")) ?? "";
  const themeBtn = page.locator('button[aria-label*="theme" i]').first();
  await expect(themeBtn).toBeVisible({ timeout: 10_000 });
  await themeBtn.click();
  await expect(html).not.toHaveAttribute("class", beforeClass);
});
