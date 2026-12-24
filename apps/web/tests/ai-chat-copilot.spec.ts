import { test, expect, type Page } from "@playwright/test";

test.use({ baseURL: "http://localhost:3000" });

const BASE_TIME = 1_700_000_000_000;
const HOUR_MS = 3_600_000;

function buildKlinesFixture(count = 80, startPrice = 67_500) {
  const rows: (number | string)[][] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const openTime = BASE_TIME + i * HOUR_MS;
    const delta = Math.sin(i * 0.35) * 240 + (i % 2 === 0 ? 80 : -60);
    const open = price;
    const close = Math.max(100, open + delta);
    const high = Math.max(open, close) + 150;
    const low = Math.min(open, close) - 140;
    const volume = (100 + (i % 10) * 15).toFixed(4);
    rows.push([
      openTime,
      open.toFixed(2),
      high.toFixed(2),
      low.toFixed(2),
      close.toFixed(2),
      volume,
      openTime + HOUR_MS - 1,
      (Number(volume) * close).toFixed(2),
      350 + i * 3,
      (Number(volume) * 0.52).toFixed(4),
      (Number(volume) * 0.52 * close).toFixed(2),
      "0",
    ]);
    price = close;
  }
  return rows;
}

const KLINES_FIXTURE = buildKlinesFixture();
const TICKERS_FIXTURE = [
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
];

async function mockExternalAndAIRoutes(page: Page) {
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
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(TICKERS_FIXTURE),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    }
  );

  await page.route(
    /^https:\/\/(api\.coingecko\.com|api\.bybit\.com|www\.okx\.com|api\.mexc\.com|api\.gateio\.ws|query1\.finance\.yahoo\.com)\/.*/,
    async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      })
  );

  await page.route("**/api/v1/ai/chat", async (route) => {
    const body = route.request().postDataJSON() as { message?: string };
    const msg = String(body?.message ?? "").toLowerCase();

    if (msg.includes("order")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "Prepared a simulated paper order draft for your confirmation.",
          actions: [],
          citations: [],
          confirmation_required: {
            kind: "place_paper_order",
            title_ar: "تأكيد أمر تداول ورقي",
            title_en: "Confirm Paper Order",
            summary_ar: "BUY BTCUSDT @ 68500",
            summary_en: "BUY BTCUSDT @ 68500",
            action: {
              type: "draft_paper_order",
              params: {
                symbol: "BTCUSDT",
                side: "buy",
                orderType: "market",
                qty: 0.05,
                price: 68500,
              },
            },
          },
          quota_remaining: 9,
          provider: "mock-llm",
        }),
      });
    }

    if (msg.includes("alert")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "Prepared a price alert draft. Please confirm to open it.",
          actions: [],
          citations: [],
          confirmation_required: {
            kind: "create_alert",
            title_ar: "تأكيد إنشاء تنبيه سعري",
            title_en: "Confirm Price Alert",
            summary_ar: "BTCUSDT @ 70000",
            summary_en: "BTCUSDT @ 70000",
            action: {
              type: "draft_alert",
              params: { symbol: "BTCUSDT", price: 70000, condition: "above" },
            },
          },
          quota_remaining: 8,
          provider: "mock-llm",
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        reply: "Educational summary only.",
        disclaimer: "Educational analysis only — not financial advice.",
        actions: [],
        citations: [],
        quota_remaining: 10,
        provider: "mock-llm",
      }),
    });
  });
}

test("AI chat persists across /chart → /screener → /journal with RTL & zero backdrop-filter", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await mockExternalAndAIRoutes(page);
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  const fab = page.getByTestId("ai-chat-fab");
  await expect(fab).toBeVisible({ timeout: 20_000 });

  // Verify FAB has zero backdrop-filter over the chart canvas
  const fabBlur = await fab.evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return {
      backdrop: cs.backdropFilter,
      webkit: (cs as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter ?? "",
    };
  });
  expect(fabBlur.backdrop).toBe("none");
  expect(fabBlur.webkit === "" || fabBlur.webkit === "none").toBe(true);

  await fab.click();
  const panel = page.getByTestId("ai-chat-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute("dir", "rtl");

  // Verify panel has strictly zero backdrop-filter
  const panelBlur = await panel.evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return cs.backdropFilter;
  });
  expect(panelBlur).toBe("none");

  // Send a local Tier-1 command navigating to /screener
  const input = page.getByTestId("ai-chat-input");
  await input.fill("خذني للسكرينر");
  await page.getByTestId("ai-chat-send-btn").click();
  await expect(page).toHaveURL(/\/screener/, { timeout: 15_000 });
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("ai-chat-msg-user").first()).toContainText("خذني للسكرينر");

  // Navigate to /journal and verify chat history persists
  await page.goto("/journal", { waitUntil: "domcontentloaded" });
  const fabOnJournal = page.getByTestId("ai-chat-fab");
  await expect(fabOnJournal).toBeVisible({ timeout: 15_000 });
  await fabOnJournal.click();
  await expect(page.getByTestId("ai-chat-panel")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-chat-msg-user").first()).toContainText("خذني للسكرينر");

  expect(errors).toEqual([]);
});

test("confirm-before-commit cards require explicit confirmation for alert and paper order", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await mockExternalAndAIRoutes(page);
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  await page.getByTestId("ai-chat-fab").click();
  const input = page.getByTestId("ai-chat-input");

  // Paper order draft card
  await input.fill("draft a buy paper order for BTCUSDT");
  await page.getByTestId("ai-chat-send-btn").click();

  const orderCard = page.getByTestId("ai-chat-confirm-card").last();
  await expect(orderCard).toBeVisible({ timeout: 15_000 });
  await expect(orderCard).toHaveAttribute("data-kind", "place_paper_order");
  await expect(orderCard).toHaveAttribute("data-status", "pending");

  // Verify zero backdrop-filter on confirmation card
  const cardBlur = await orderCard.evaluate((el) => window.getComputedStyle(el).backdropFilter);
  expect(cardBlur).toBe("none");

  await orderCard.getByTestId("ai-chat-confirm-btn").click();
  await expect(orderCard).toHaveAttribute("data-status", "confirmed");
  await expect(orderCard.getByTestId("ai-chat-confirm-status")).toBeVisible();

  // Alert draft card -> Cancel leaves it cancelled
  await input.fill("create an alert for BTCUSDT");
  await page.getByTestId("ai-chat-send-btn").click();

  const alertCard = page.getByTestId("ai-chat-confirm-card").last();
  await expect(alertCard).toBeVisible({ timeout: 15_000 });
  await expect(alertCard).toHaveAttribute("data-kind", "create_alert");
  await alertCard.getByTestId("ai-chat-cancel-btn").click();
  await expect(alertCard).toHaveAttribute("data-status", "cancelled");

  expect(errors).toEqual([]);
});

test("mocked SpeechRecognition captures continuously across pauses & onend without premature auto-submit", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.addInitScript(() => {
    const state = { instances: [] as Array<Record<string, any>> };
    (window as unknown as { __fakeSR: typeof state }).__fakeSR = state;

    class FakeSpeechRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      stopped = false;
      aborted = false;
      start() {
        state.instances.push(this);
      }
      stop() {
        this.stopped = true;
      }
      abort() {
        this.aborted = true;
      }
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition =
      FakeSpeechRecognition;
  });

  await mockExternalAndAIRoutes(page);
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  await page.getByTestId("ai-chat-fab").click();
  const voiceBtn = page.getByTestId("ai-chat-voice-btn");
  const input = page.getByTestId("ai-chat-input");
  await expect(voiceBtn).toBeVisible({ timeout: 15_000 });
  await voiceBtn.click();

  // Chunk 1 (interim -> final): fills composer, ZERO auto-submit
  await page.evaluate(() => {
    const sr = (window as unknown as { __fakeSR: { instances: any[] } }).__fakeSR;
    sr.instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "افتح البيتكوين" } }],
    });
  });
  await expect(input).toHaveValue("افتح البيتكوين");
  await expect(page.getByTestId("ai-chat-msg-user")).toHaveCount(0);

  await page.evaluate(() => {
    const sr = (window as unknown as { __fakeSR: { instances: any[] } }).__fakeSR;
    sr.instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "افتح البيتكوين ساعة" } }],
    });
  });
  await expect(input).toHaveValue("افتح البيتكوين ساعة");
  await expect(page.getByTestId("ai-chat-msg-user")).toHaveCount(0);

  // Unexpected Chrome onend mid-sentence -> auto-restarts while keeping chunk 1
  await page.evaluate(() => {
    const sr = (window as unknown as { __fakeSR: { instances: any[] } }).__fakeSR;
    sr.instances[0].onend();
  });
  await page.waitForFunction(
    () => (window as unknown as { __fakeSR: { instances: any[] } }).__fakeSR.instances.length >= 2
  );
  await expect(voiceBtn).toHaveAttribute("aria-pressed", "true");

  // Chunk 2 (final): combines cleanly, STILL zero auto-submit
  await page.evaluate(() => {
    const sr = (window as unknown as { __fakeSR: { instances: any[] } }).__fakeSR;
    sr.instances[1].onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "وحلل الشارت وارسم المستويات" } }],
    });
  });
  await expect(input).toHaveValue("افتح البيتكوين ساعة وحلل الشارت وارسم المستويات");
  await expect(page.getByTestId("ai-chat-msg-user")).toHaveCount(0);

  // Verify zero backdrop-filter on voice interim tooltip
  const tipBlur = await page
    .getByTestId("voice-interim-preview")
    .evaluate((el) => window.getComputedStyle(el).backdropFilter);
  expect(tipBlur).toBe("none");

  // User clicks Send -> stops mic and submits full combined sentence once
  await page.getByTestId("ai-chat-send-btn").click();
  await expect(voiceBtn).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("ai-chat-msg-user").last()).toContainText(
    "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات",
    { timeout: 10_000 }
  );

  expect(errors).toEqual([]);
});
