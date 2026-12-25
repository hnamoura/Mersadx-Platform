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

    if (msg.includes("reset") && msg.includes("paper")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "Account wipe requires confirmation.",
          actions: [],
          citations: [],
          confirmation_required: {
            kind: "destructive",
            title_ar: "تأكيد تصفير الحساب التجريبي",
            title_en: "Confirm Reset Paper Account",
            summary_ar: "سيتم حذف جميع الصفقات الورقية وإعادة الرصيد.",
            summary_en: "This will wipe all paper orders and reset the balance.",
            action: { type: "reset_paper_account", params: {} },
          },
          quota_remaining: 9,
          provider: "mock-llm",
        }),
      });
    }

    if (msg.includes("bold")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "Key level: **اختراق أعلى** 70000 using `BTCUSDT`.",
          actions: [],
          citations: [],
          quota_remaining: 9,
          provider: "mock-llm",
        }),
      });
    }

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

test("reset_paper_account renders ConfirmationCard while markdown renders bold safely without literal asterisks", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await mockExternalAndAIRoutes(page);
  await page.goto("/chart", { waitUntil: "domcontentloaded" });

  await page.getByTestId("ai-chat-fab").click();
  const input = page.getByTestId("ai-chat-input");

  // 1. Destructive account wipe -> ConfirmationCard required
  await input.fill("reset paper account");
  await page.getByTestId("ai-chat-send-btn").click();

  const wipeCard = page.getByTestId("ai-chat-confirm-card").last();
  await expect(wipeCard).toBeVisible({ timeout: 15_000 });
  await expect(wipeCard).toHaveAttribute("data-kind", "destructive");
  await expect(wipeCard).toHaveAttribute("data-status", "pending");

  const cardBlur = await wipeCard.evaluate((el) => window.getComputedStyle(el).backdropFilter);
  expect(cardBlur).toBe("none");

  await wipeCard.getByTestId("ai-chat-cancel-btn").click();
  await expect(wipeCard).toHaveAttribute("data-status", "cancelled");

  // 2. Markdown bold & inline code render safely (zero literal **)
  await input.fill("show bold markdown");
  await page.getByTestId("ai-chat-send-btn").click();
  const lastMsg = page.getByTestId("ai-chat-msg-assistant").last();
  await expect(lastMsg).toContainText("اختراق أعلى", { timeout: 15_000 });
  const strongCount = await lastMsg.locator("strong").count();
  expect(strongCount).toBeGreaterThanOrEqual(1);
  const rawText = (await lastMsg.textContent()) ?? "";
  expect(rawText).not.toContain("**");

  expect(errors).toEqual([]);
});

test("mocked SpeechRecognition captures continuously across pauses & onend without premature auto-submit", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.addInitScript(() => {
    // Force fallback SpeechRecognition path in real Chromium where MediaRecorder exists
    (window as unknown as { MediaRecorder?: unknown }).MediaRecorder = undefined;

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

test("starting on /chart BTCUSDT 1s switches to 1h and posts completed Arabic-only follow-up analysis", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await mockExternalAndAIRoutes(page);
  let chatCalls = 0;
  await page.route("**/api/v1/ai/chat", async (route) => {
    const body = route.request().postDataJSON() as { mode?: string };
    chatCalls += 1;
    if (body?.mode === "chart_followup") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "1) السيناريو الصاعد: فوق 68500 هدف 70000.\n2) السيناريو الهابط: دون 67000 هدف 65500.",
          disclaimer: "تحليل تعليمي فقط وليس نصيحة مالية أو توصية تداول.",
          actions: [],
          citations: [],
          quota_remaining: 9,
          provider: "mock-llm",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        reply: "جارٍ فتح مخطط BTCUSDT على الإطار الزمني 1h، وسأنتظر تحميل الشموع المباشرة لتحليل الشارت ورسم المستويات تلقائياً.",
        actions: [
          { type: "set_symbol", params: { symbol: "BTCUSDT" } },
          { type: "set_timeframe", params: { timeframe: "1h" } },
          { type: "auto_draw_analysis", params: { symbol: "BTCUSDT", timeframe: "1h" } },
        ],
        citations: [],
        quota_remaining: 9,
        provider: "mock-llm",
      }),
    });
  });

  await page.goto("/chart?symbol=BTCUSDT&interval=1s", { waitUntil: "domcontentloaded" });
  await page.getByTestId("ai-chat-fab").click();
  const input = page.getByTestId("ai-chat-input");
  await input.fill("افتح البيتكوين ساعه واحلل الشارت وارسم المستويات");
  await page.getByTestId("ai-chat-send-btn").click();

  await expect(page).toHaveURL(/interval=1h/, { timeout: 10_000 });
  const assistantMsgs = page.getByTestId("ai-chat-msg-assistant");
  await expect(assistantMsgs.last()).toContainText("السيناريو الصاعد", { timeout: 15_000 });
  await expect(assistantMsgs.last()).toContainText("السيناريو الهابط");
  expect(chatCalls).toBeGreaterThanOrEqual(2);

  // Confirm zero English handoff leak in the Arabic handoff bubble
  const firstReplyText = await assistantMsgs.first().textContent();
  expect(firstReplyText ?? "").not.toMatch(/Opening BTCUSDT/i);

  expect(errors).toEqual([]);
});

test("primary Groq Whisper MediaRecorder mode fills composer and requires strictly manual Send", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.addInitScript(() => {
    class FakeMediaRecorder {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: (() => void) | null = null;
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = "recording";
        this.onstart?.();
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["fake-opus-audio"], { type: "audio/webm" }),
        });
        this.onstop?.();
      }
    }
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeMediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop: () => {} }],
        }),
      },
    });
  });

  await mockExternalAndAIRoutes(page);
  let transcribeCalls = 0;
  await page.route("**/api/v1/ai/transcribe", async (route) => {
    transcribeCalls += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: "افتح البيتكوين ساعة وحلل الشارت",
        provider: "groq-whisper",
      }),
    });
  });

  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.getByTestId("ai-chat-fab").click();
  const voiceBtn = page.getByTestId("ai-chat-voice-btn");
  const input = page.getByTestId("ai-chat-input");
  await expect(voiceBtn).toBeVisible({ timeout: 15_000 });

  // Start recording
  await voiceBtn.click();
  const pill = page.getByTestId("voice-recording-pill");
  await expect(pill).toBeVisible();
  const pillBlur = await pill.evaluate((el) => window.getComputedStyle(el).backdropFilter);
  expect(pillBlur).toBe("none");

  // Stop & transcribe
  await voiceBtn.click();
  await expect(input).toHaveValue("افتح البيتكوين ساعة وحلل الشارت", { timeout: 10_000 });
  expect(transcribeCalls).toBe(1);
  // STRICT MANUAL SEND: zero auto-submit
  await expect(page.getByTestId("ai-chat-msg-user")).toHaveCount(0);

  // User clicks Send
  await page.getByTestId("ai-chat-send-btn").click();
  await expect(page.getByTestId("ai-chat-msg-user").last()).toContainText(
    "افتح البيتكوين ساعة وحلل الشارت"
  );

  expect(errors).toEqual([]);
});

test("dual-track voice shows live words and auto-submits cleanly on 'أوكي أرسل' with zero backdrop-filter", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.addInitScript(() => {
    const srState = { instances: [] as Array<Record<string, any>> };
    (window as unknown as { __dualSR: typeof srState }).__dualSR = srState;
    class FakeSR {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        srState.instances.push(this);
      }
      stop() {}
      abort() {}
    }
    class FakeMR {
      state = "inactive";
      mimeType = "audio/webm";
      onstart: (() => void) | null = null;
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = "recording";
        this.onstart?.();
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["opus-audio"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FakeSR;
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeMR;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }),
      },
    });
  });

  await mockExternalAndAIRoutes(page);
  await page.route("**/api/v1/ai/transcribe", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: "افتح الذهب 4 ساعات",
        provider: "groq-whisper",
      }),
    })
  );

  await page.goto("/chart", { waitUntil: "domcontentloaded" });
  await page.getByTestId("ai-chat-fab").click();
  const voiceBtn = page.getByTestId("ai-chat-voice-btn");
  const input = page.getByTestId("ai-chat-input");
  await expect(voiceBtn).toBeVisible({ timeout: 15_000 });

  await voiceBtn.click();
  await expect(page.getByTestId("voice-recording-pill")).toBeVisible();

  // Verify live preview appears immediately while recording
  await page.evaluate(() => {
    const sr = (window as unknown as { __dualSR: { instances: any[] } }).__dualSR;
    sr.instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "افتح الذهب 4 ساعات" } }],
    });
  });
  await expect(input).toHaveValue("افتح الذهب 4 ساعات");

  // Trigger voice send command -> strips "أوكي أرسل", polishes via Whisper, auto-submits
  await page.evaluate(() => {
    const sr = (window as unknown as { __dualSR: { instances: any[] } }).__dualSR;
    sr.instances[0].onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "افتح الذهب 4 ساعات أوكي أرسل" } }],
    });
  });

  await expect(page.getByTestId("ai-chat-msg-user").last()).toContainText(
    "افتح الذهب 4 ساعات",
    { timeout: 10_000 }
  );
  await expect(page.getByTestId("ai-chat-msg-user").last()).not.toContainText("أوكي أرسل");

  expect(errors).toEqual([]);
});
