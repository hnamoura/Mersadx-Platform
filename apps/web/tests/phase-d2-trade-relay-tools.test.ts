import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Alert } from "@/lib/store-types";
import {
  DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE,
  MAX_WEBHOOK_PAYLOAD_BYTES,
  TRADE_RELAY_COOLDOWNS_KEY,
  buildRelayPaperOrderParams,
  canExecutePaperRelay,
  loadRelayCooldowns,
  recordPaperRelayExecution,
  renderWebhookPayloadTemplate,
  saveRelayCooldowns,
} from "@/lib/trade-relay";
import {
  calculateDrawdownRecovery,
  calculatePipValue,
  calculateRiskOfRuin,
  calculateStandaloneMargin,
  calculateStandalonePnl,
} from "@/lib/tools-calculators";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import ToolsHubPage from "@/app/tools/page";
import { AlertsModal } from "@/components/indicators/AlertsModal";
import { AlertsChecker } from "@/components/chart/AlertsChecker";

const mockGetSession = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/tools",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: () => mockGetSession(),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
  }),
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

const mockTickers = [
  {
    symbol: "BTCUSDT",
    lastPrice: 95000,
    priceChange: 1200,
    priceChangePercent: 1.28,
    highPrice: 96000,
    lowPrice: 93000,
    volume: 15000,
    quoteVolume: 1_400_000_000,
  },
];

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: mockTickers,
    allTickers: mockTickers,
    loading: false,
  }),
}));

function renderWithProviders(ui: React.ReactElement, locale: "ar" | "en" = "ar") {
  window.localStorage.setItem("mersadx:locale", locale);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    React.createElement(
      QueryClientProvider,
      { client: qc },
      React.createElement(LocaleProvider, {
        defaultLocale: locale,
        children: React.createElement(
          ToastProvider,
          null,
          React.createElement(ChartProvider, null, ui)
        ),
      })
    )
  );
}

function makeAlert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: "alert-d2-1",
    symbol: "BTCUSDT",
    condition: "priceAbove",
    value: 94000,
    timeframe: "15m",
    active: true,
    triggered: false,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("Slice D2 — Trade Relay Webhook Template Renderer", () => {
  it("substitutes all 6 tokens cleanly in quoted and unquoted positions", () => {
    const tpl =
      '{"ticker":"{{ticker}}","close":{{close}},"closeStr":"{{close}}","interval":"{{interval}}","side":"{{side}}","time":"{{time}}","alert":"{{alert_name}}"}';
    const res = renderWebhookPayloadTemplate(tpl, {
      ticker: "BTCUSDT",
      close: 95420.5,
      interval: "15m",
      side: "buy",
      time: "2026-12-23T12:00:00Z",
      alert_name: "Breakout Long",
    });

    expect(res.ok).toBe(true);
    expect(res.parsed).toEqual({
      ticker: "BTCUSDT",
      close: 95420.5,
      closeStr: "95420.5",
      interval: "15m",
      side: "buy",
      time: "2026-12-23T12:00:00Z",
      alert: "Breakout Long",
    });
    expect(res.byteLength).toBeGreaterThan(0);
    expect(res.byteLength).toBeLessThanOrEqual(MAX_WEBHOOK_PAYLOAD_BYTES);
  });

  it("JSON-escapes quotes, newlines, and injection attempts in alert_name", () => {
    const hostileName = 'Breakout", "injected": true, "x": "line1\nline2\\end';
    const res = renderWebhookPayloadTemplate(DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE, {
      ticker: 'BTC"USDT',
      close: 100,
      interval: "1h",
      side: "buy",
      time: "2026-12-23T12:00:00Z",
      alert_name: hostileName,
    });

    expect(res.ok).toBe(true);
    expect(res.parsed?.alert_name).toBe(hostileName);
    expect(res.parsed?.ticker).toBe('BTC"USDT');
    expect("injected" in (res.parsed ?? {})).toBe(false);
  });

  it("safely quotes unquoted string tokens so they cannot inject JSON keys", () => {
    const res = renderWebhookPayloadTemplate('{"name":{{alert_name}},"price":{{close}}}', {
      ticker: "ETHUSDT",
      close: 3200,
      alert_name: 'bad", "evil": 1}',
    });
    expect(res.ok).toBe(true);
    expect(res.parsed).toEqual({
      name: 'bad", "evil": 1}',
      price: 3200,
    });
    expect("evil" in (res.parsed ?? {})).toBe(false);
  });

  it("rejects empty templates, invalid JSON syntax, non-object JSON, and > 8 KB payloads", () => {
    expect(renderWebhookPayloadTemplate("   ", { ticker: "BTCUSDT", close: 100 }).ok).toBe(false);
    expect(renderWebhookPayloadTemplate("{bad json", { ticker: "BTCUSDT", close: 100 }).ok).toBe(false);
    expect(renderWebhookPayloadTemplate("[1,2,3]", { ticker: "BTCUSDT", close: 100 }).ok).toBe(false);
    expect(renderWebhookPayloadTemplate('"hello"', { ticker: "BTCUSDT", close: 100 }).ok).toBe(false);

    const oversized = JSON.stringify({ data: "A".repeat(MAX_WEBHOOK_PAYLOAD_BYTES + 100) });
    const overRes = renderWebhookPayloadTemplate(oversized, { ticker: "BTCUSDT", close: 100 });
    expect(overRes.ok).toBe(false);
    expect(overRes.error).toContain("8192");
  });

  it("handles non-finite close price safely without emitting NaN JSON", () => {
    const res = renderWebhookPayloadTemplate('{"price":{{close}},"ticker":"{{ticker}}"}', {
      ticker: "BTCUSDT",
      close: Number.NaN,
    });
    expect(res.ok).toBe(true);
    expect(res.parsed?.price).toBeNull();
  });
});

describe("Slice D2 — Cooldown Idempotency & Storage Persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("enforces deterministic cooldown window and handles NaN/missing timestamps", () => {
    const map = new Map<string, number>();
    expect(canExecutePaperRelay("a1", 10_000, 60, map)).toBe(true);

    recordPaperRelayExecution("a1", 10_000, map);
    expect(canExecutePaperRelay("a1", 10_000, 60, map)).toBe(false);
    expect(canExecutePaperRelay("a1", 69_999, 60, map)).toBe(false);
    expect(canExecutePaperRelay("a1", 70_000, 60, map)).toBe(true);

    // Invalid inputs
    expect(canExecutePaperRelay("", 70_000, 60, map)).toBe(false);
    expect(canExecutePaperRelay("a1", Number.NaN, 60, map)).toBe(false);
  });

  it("persists and reloads cooldown timestamps under mersadx.trade_relay.cooldowns.v1", () => {
    const now = Date.now();
    const map = new Map<string, number>([
      ["fresh-alert", now - 5_000],
      ["stale-alert", now - 10 * 24 * 60 * 60 * 1000],
    ]);
    saveRelayCooldowns(map, window.localStorage, now);

    const raw = JSON.parse(window.localStorage.getItem(TRADE_RELAY_COOLDOWNS_KEY) ?? "{}");
    expect(raw["fresh-alert"]).toBe(now - 5_000);
    expect(raw["stale-alert"]).toBeUndefined();

    const reloaded = loadRelayCooldowns(window.localStorage);
    expect(reloaded.get("fresh-alert")).toBe(now - 5_000);
    expect(reloaded.has("stale-alert")).toBe(false);

    // Corrupted JSON degrades safely to empty map
    window.localStorage.setItem(TRADE_RELAY_COOLDOWNS_KEY, "{not-json");
    expect(loadRelayCooldowns(window.localStorage).size).toBe(0);
  });
});

describe("Slice D2 — buildRelayPaperOrderParams Sizing & Guards", () => {
  it("computes fixed_qty and risk_pct paper order parameters with SL/TP", () => {
    const fixedAlert = makeAlert({
      paperRelay: {
        enabled: true,
        side: "buy",
        sizingMode: "fixed_qty",
        qty: 0.25,
        slPct: 2,
        tpPct: 4,
      },
    });
    const fixed = buildRelayPaperOrderParams(fixedAlert, 100, 10_000);
    expect(fixed).not.toBeNull();
    expect(fixed?.qty).toBeCloseTo(0.25, 6);
    expect(fixed?.sl).toBeCloseTo(98, 6);
    expect(fixed?.tp).toBeCloseTo(104, 6);
    expect(fixed?.side).toBe("buy");

    // Risk 1% of $10,000 = $100; sell @ 100 with SL 2% (102) => dist = 2 => qty = 50
    const riskAlert = makeAlert({
      paperRelay: {
        enabled: true,
        side: "sell",
        sizingMode: "risk_pct",
        riskPct: 1,
        slPct: 2,
        tpPct: 5,
      },
    });
    const risked = buildRelayPaperOrderParams(riskAlert, 100, 10_000);
    expect(risked).not.toBeNull();
    expect(risked?.side).toBe("sell");
    expect(risked?.qty).toBeCloseTo(50, 6);
    expect(risked?.sl).toBeCloseTo(102, 6);
    expect(risked?.tp).toBeCloseTo(95, 6);
  });

  it("skips cleanly when balance, price, qty, riskPct, slPct, or tpPct are invalid", () => {
    const base = makeAlert({
      paperRelay: { enabled: true, side: "buy", sizingMode: "fixed_qty", qty: 1 },
    });
    expect(buildRelayPaperOrderParams(makeAlert(), 100, 10_000)).toBeNull();
    expect(buildRelayPaperOrderParams(base, 100, 0)).toBeNull();
    expect(buildRelayPaperOrderParams(base, 100, -500)).toBeNull();
    expect(buildRelayPaperOrderParams(base, 0, 10_000)).toBeNull();
    expect(buildRelayPaperOrderParams(base, Number.NaN, 10_000)).toBeNull();

    expect(
      buildRelayPaperOrderParams(
        makeAlert({ paperRelay: { enabled: true, side: "buy", sizingMode: "fixed_qty", qty: 0 } }),
        100,
        10_000
      )
    ).toBeNull();
    expect(
      buildRelayPaperOrderParams(
        makeAlert({ paperRelay: { enabled: true, side: "buy", sizingMode: "risk_pct", riskPct: 0 } }),
        100,
        10_000
      )
    ).toBeNull();
    expect(
      buildRelayPaperOrderParams(
        makeAlert({ paperRelay: { enabled: true, side: "buy", sizingMode: "risk_pct", riskPct: 30 } }),
        100,
        10_000
      )
    ).toBeNull();
    expect(
      buildRelayPaperOrderParams(
        makeAlert({
          paperRelay: { enabled: true, side: "buy", sizingMode: "fixed_qty", qty: 1, slPct: 100 },
        }),
        100,
        10_000
      )
    ).toBeNull();
    expect(
      buildRelayPaperOrderParams(
        makeAlert({
          paperRelay: { enabled: true, side: "buy", sizingMode: "fixed_qty", qty: 1, tpPct: -5 },
        }),
        100,
        10_000
      )
    ).toBeNull();
  });
});

describe("Slice D2 — G-16 Remaining 5 Pure Calculators & Boundary Guards", () => {
  it("calculatePipValue handles fx_major, fx_jpy, gold, crypto, and invalid inputs", () => {
    const eur = calculatePipValue({ pairType: "fx_major", lotSize: 2, price: 1.085 });
    expect(eur.valid).toBe(true);
    expect(eur.pipValuePerLot).toBeCloseTo(10, 6);
    expect(eur.positionPipValue).toBeCloseTo(20, 6);
    expect(eur.valuePer10Pips).toBeCloseTo(200, 6);

    const jpy = calculatePipValue({ pairType: "fx_jpy", lotSize: 1, price: 150 });
    expect(jpy.valid).toBe(true);
    expect(jpy.pipValuePerLot).toBeCloseTo(1000 / 150, 4);

    const gold = calculatePipValue({ pairType: "gold", lotSize: 3, price: 2650 });
    expect(gold.valid).toBe(true);
    expect(gold.pipValuePerLot).toBeCloseTo(1, 6);
    expect(gold.positionPipValue).toBeCloseTo(3, 6);

    const btc = calculatePipValue({ pairType: "crypto", lotSize: 0.5, price: 95000 });
    expect(btc.valid).toBe(true);
    expect(btc.positionPipValue).toBeCloseTo(0.5, 6);

    expect(calculatePipValue({ pairType: "fx_major", lotSize: 0, price: 1.08 }).valid).toBe(false);
    expect(calculatePipValue({ pairType: "fx_major", lotSize: 1, price: -1 }).valid).toBe(false);
    expect(calculatePipValue({ pairType: "fx_major", lotSize: Number.NaN, price: 1.08 }).valid).toBe(false);
  });

  it("calculateDrawdownRecovery computes exact recovery math and guards [0, 100] bounds", () => {
    const dd20 = calculateDrawdownRecovery({ drawdownPct: 20, balance: 10_000, avgMonthlyReturnPct: 5 });
    expect(dd20.valid).toBe(true);
    expect(dd20.gainNeededPct).toBeCloseTo(25, 6);
    expect(dd20.lossAmount).toBeCloseTo(2000, 6);
    expect(dd20.remainingCapital).toBeCloseTo(8000, 6);
    expect(dd20.monthsToRecover).toBeCloseTo(Math.log(1.25) / Math.log(1.05), 4);

    const dd50 = calculateDrawdownRecovery({ drawdownPct: 50, balance: 10_000 });
    expect(dd50.valid).toBe(true);
    expect(dd50.gainNeededPct).toBeCloseTo(100, 6);
    expect(dd50.monthsToRecover).toBeNull();

    expect(calculateDrawdownRecovery({ drawdownPct: 0 }).valid).toBe(false);
    expect(calculateDrawdownRecovery({ drawdownPct: -10 }).valid).toBe(false);
    expect(calculateDrawdownRecovery({ drawdownPct: 100 }).valid).toBe(false);
    expect(calculateDrawdownRecovery({ drawdownPct: 120 }).valid).toBe(false);
    expect(calculateDrawdownRecovery({ drawdownPct: Number.NaN }).valid).toBe(false);
  });

  it("calculateRiskOfRuin computes edge, ruin %, Kelly %, and guards domain bounds", () => {
    const pos = calculateRiskOfRuin({
      winRatePct: 50,
      avgWinR: 2,
      avgLossR: 1,
      riskPerTradePct: 2,
      drawdownThresholdPct: 50,
    });
    expect(pos.valid).toBe(true);
    expect(pos.edgePerTradeR).toBeCloseTo(0.5, 6);
    expect(pos.kellyPct).toBeCloseTo(25, 6);
    expect(pos.riskOfRuinPct).toBeLessThan(1);
    expect(pos.consecutiveLossesToThreshold).toBeGreaterThan(20);

    const neg = calculateRiskOfRuin({
      winRatePct: 40,
      avgWinR: 1,
      avgLossR: 1,
      riskPerTradePct: 2,
    });
    expect(neg.valid).toBe(true);
    expect(neg.edgePerTradeR).toBeCloseTo(-0.2, 6);
    expect(neg.riskOfRuinPct).toBe(100);
    expect(neg.kellyPct).toBeCloseTo(-20, 6);

    expect(calculateRiskOfRuin({ winRatePct: 0, avgWinR: 2, avgLossR: 1, riskPerTradePct: 1 }).valid).toBe(false);
    expect(calculateRiskOfRuin({ winRatePct: 100, avgWinR: 2, avgLossR: 1, riskPerTradePct: 1 }).valid).toBe(false);
    expect(calculateRiskOfRuin({ winRatePct: 50, avgWinR: 2, avgLossR: 0, riskPerTradePct: 1 }).valid).toBe(false);
    expect(calculateRiskOfRuin({ winRatePct: 50, avgWinR: 2, avgLossR: 1, riskPerTradePct: 0 }).valid).toBe(false);
    expect(calculateRiskOfRuin({ winRatePct: 50, avgWinR: 2, avgLossR: 1, riskPerTradePct: 100 }).valid).toBe(false);
  });

  it("calculateStandaloneMargin computes notional, margin, % and free margin after", () => {
    const res = calculateStandaloneMargin({
      price: 95_000,
      qty: 0.5,
      leverage: 10,
      contractMultiplier: 1,
      availableBalance: 10_000,
    });
    expect(res.valid).toBe(true);
    expect(res.notionalValue).toBeCloseTo(47_500, 6);
    expect(res.requiredMargin).toBeCloseTo(4_750, 6);
    expect(res.marginPct).toBeCloseTo(10, 6);
    expect(res.freeMarginAfter).toBeCloseTo(5_250, 6);

    expect(calculateStandaloneMargin({ price: 100, qty: 1, leverage: 0 }).valid).toBe(false);
    expect(calculateStandaloneMargin({ price: 100, qty: 1, leverage: -5 }).valid).toBe(false);
    expect(calculateStandaloneMargin({ price: 0, qty: 1, leverage: 5 }).valid).toBe(false);
    expect(calculateStandaloneMargin({ price: 100, qty: Number.POSITIVE_INFINITY, leverage: 5 }).valid).toBe(false);
  });

  it("calculateStandalonePnl computes long/short gross, fees, net, returnPct, and roePct", () => {
    const longRes = calculateStandalonePnl({
      side: "long",
      entryPrice: 100,
      exitPrice: 110,
      qty: 10,
      feePct: 0.1,
      leverage: 5,
    });
    expect(longRes.valid).toBe(true);
    expect(longRes.grossPnl).toBeCloseTo(100, 6);
    expect(longRes.totalFees).toBeCloseTo(2.1, 6);
    expect(longRes.netPnl).toBeCloseTo(97.9, 6);
    expect(longRes.returnPct).toBeCloseTo(9.79, 4);
    expect(longRes.roePct).toBeCloseTo(48.95, 4);

    const shortRes = calculateStandalonePnl({
      side: "short",
      entryPrice: 100,
      exitPrice: 90,
      qty: 10,
      feePct: 0,
      leverage: 2,
    });
    expect(shortRes.valid).toBe(true);
    expect(shortRes.netPnl).toBeCloseTo(100, 6);
    expect(shortRes.roePct).toBeCloseTo(20, 6);

    expect(calculateStandalonePnl({ side: "long", entryPrice: 0, exitPrice: 110, qty: 1 }).valid).toBe(false);
    expect(calculateStandalonePnl({ side: "long", entryPrice: 100, exitPrice: 110, qty: 0 }).valid).toBe(false);
    expect(calculateStandalonePnl({ side: "long", entryPrice: 100, exitPrice: 110, qty: 1, feePct: -1 }).valid).toBe(false);
    expect(calculateStandalonePnl({ side: "long", entryPrice: 100, exitPrice: 110, qty: 1, leverage: 0 }).valid).toBe(false);
  });
});

describe("Slice D2 — /tools Hub (10/10), AlertsModal & AlertsChecker Integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "tok-test" } } });
  });

  it("renders all 9 calculator tabs + GlobalSessionsClock in AR (RTL) and EN (LTR)", () => {
    const ar = renderWithProviders(React.createElement(ToolsHubPage), "ar");
    expect((ar.container.firstElementChild as HTMLElement).getAttribute("dir")).toBe("rtl");
    expect(screen.getByTestId("global-sessions-clock")).toBeTruthy();

    const arTabs: Array<[RegExp, string]> = [
      [/حجم المركز/i, "calc-position-panel"],
      [/العائد للمخاطرة/i, "calc-rr-panel"],
      [/نقاط البيفوت/i, "calc-pivots-panel"],
      [/النمو المركب/i, "calc-compound-panel"],
      [/قيمة النقطة/i, "calc-pip-panel"],
      [/تعويض التراجع/i, "calc-drawdown-panel"],
      [/خطر الإفلاس/i, "calc-ruin-panel"],
      [/الهامش/i, "calc-margin-panel"],
      [/الربح والخسارة/i, "calc-pnl-panel"],
    ];
    for (const [label, testId] of arTabs) {
      fireEvent.click(screen.getByRole("tab", { name: label }));
      expect(screen.getByTestId(testId)).toBeTruthy();
      expect(ar.container.querySelector("[dir='ltr']")).toBeTruthy();
    }
    expect(ar.container.querySelector(".tabular-nums")).toBeTruthy();
    ar.unmount();

    const en = renderWithProviders(React.createElement(ToolsHubPage), "en");
    expect((en.container.firstElementChild as HTMLElement).getAttribute("dir")).toBe("ltr");
    expect(screen.getByRole("tab", { name: /Pip Value/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Drawdown Recovery/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Risk of Ruin/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Margin/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Profit \/ Loss/i })).toBeTruthy();
    en.unmount();
  });

  it("AlertsModal Trade Relay section toggles Auto Paper Order and validates live JSON template preview", () => {
    function ModalProbe() {
      const { setAlertsModalOpen } = useChartStore();
      React.useEffect(() => {
        setAlertsModalOpen(true);
      }, [setAlertsModalOpen]);
      return React.createElement(AlertsModal);
    }

    renderWithProviders(React.createElement(ModalProbe), "en");

    fireEvent.click(screen.getByTestId("trade-relay-toggle"));
    expect(screen.getByTestId("trade-relay-panel")).toBeTruthy();

    fireEvent.click(screen.getByTestId("relay-enabled-checkbox"));
    expect(screen.getByText(/Sizing Mode/i)).toBeTruthy();

    const tplInput = screen.getByTestId("webhook-template-input") as HTMLTextAreaElement;
    fireEvent.change(tplInput, { target: { value: "{invalid json" } });
    expect(screen.getByTestId("webhook-preview-status").textContent).toContain("Syntax error");

    fireEvent.click(screen.getByRole("button", { name: /Load example/i }));
    expect(screen.getByTestId("webhook-preview-status").textContent).toContain("Valid JSON");
    expect(screen.getByTestId("webhook-json-preview").textContent).toContain("BTCUSDT");
  });

  it("AlertsChecker auto-executes Paper Order exactly once (idempotent cooldown) and sends custom_payload webhook", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 200 }),
    } as unknown as Response);

    try {
      function CheckerProbe() {
        const { alerts, paperOrders, addAlert } = useChartStore();
        const seededRef = React.useRef(false);
        React.useEffect(() => {
          if (!seededRef.current) {
            seededRef.current = true;
            addAlert({
              symbol: "BTCUSDT",
              condition: "priceAbove",
              value: 90000,
              timeframe: "15m",
              active: true,
              webhookUrl: "https://hooks.example.com/relay",
              webhookPayloadTemplate:
                '{"ticker":"{{ticker}}","side":"{{side}}","price":{{close}},"name":"{{alert_name}}"}',
              customMessage: "Relay Break",
              paperRelay: {
                enabled: true,
                side: "buy",
                sizingMode: "fixed_qty",
                qty: 0.1,
                slPct: 2,
                tpPct: 4,
                cooldownSec: 60,
              },
            });
          }
        }, [addAlert]);

        return React.createElement(
          React.Fragment,
          null,
          React.createElement(AlertsChecker),
          React.createElement("div", { "data-testid": "orders-count" }, String(paperOrders.length)),
          React.createElement(
            "div",
            { "data-testid": "alerts-triggered" },
            String(alerts.filter((a) => a.triggered).length)
          )
        );
      }

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const buildTree = () =>
        React.createElement(
          QueryClientProvider,
          { client: qc },
          React.createElement(LocaleProvider, {
            defaultLocale: "en",
            children: React.createElement(
              ToastProvider,
              null,
              React.createElement(ChartProvider, null, React.createElement(CheckerProbe))
            ),
          })
        );
      window.localStorage.setItem("mersadx:locale", "en");
      const { rerender } = render(buildTree());

      await waitFor(() => {
        expect(screen.getByTestId("alerts-triggered").textContent).toBe("1");
        expect(screen.getByTestId("orders-count").textContent).toBe("1");
      });

      // Re-render must NOT double-fill
      await act(async () => {
        rerender(buildTree());
      });
      expect(screen.getByTestId("orders-count").textContent).toBe("1");

      // Persisted cooldown map should be stored under mersadx.trade_relay.cooldowns.v1
      const persisted = JSON.parse(window.localStorage.getItem(TRADE_RELAY_COOLDOWNS_KEY) ?? "{}");
      expect(Object.keys(persisted).length).toBeGreaterThanOrEqual(1);

      // Verify custom_payload was dispatched to /api/v1/alerts/dispatch-webhook
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalled();
      });
      const [url, init] = fetchSpy.mock.calls[0];
      expect(String(url)).toContain("/api/v1/alerts/dispatch-webhook");
      const sentBody = JSON.parse(String(init?.body ?? "{}"));
      expect(sentBody.custom_payload).toEqual({
        ticker: "BTCUSDT",
        side: "buy",
        price: 95000,
        name: "Relay Break",
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
