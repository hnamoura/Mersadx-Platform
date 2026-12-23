import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider, useLocale } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { NewsRailTab } from "@/components/layout/NewsRailTab";
import { CalendarRailTab, formatMacroCountdown } from "@/components/layout/CalendarRailTab";
import { OnboardingChecklist } from "@/components/chart/OnboardingChecklist";
import { Watchlist } from "@/components/layout/RightRail";

const fetchMarketNewsPayloadMock = vi.fn();
const fetchMarketCalendarMock = vi.fn();

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchMarketNewsPayload: (...args: unknown[]) => fetchMarketNewsPayloadMock(...args),
    fetchMarketCalendar: (...args: unknown[]) => fetchMarketCalendarMock(...args),
  };
});

function createWrapper(defaultLocale: "ar" | "en" = "ar") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <LocaleProvider defaultLocale={defaultLocale}>{children}</LocaleProvider>
      </QueryClientProvider>
    );
  };
}

function LocaleSwitchHelper() {
  const { setLocale } = useLocale();
  return (
    <button type="button" data-testid="switch-to-ar" onClick={() => setLocale("ar")}>
      AR
    </button>
  );
}

describe("NewsRailTab & CalendarRailTab (react-query)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("defaults NewsRailTab to app locale AR, renders titleAr RTL, and shows parse_failed notice", async () => {
    fetchMarketNewsPayloadMock.mockResolvedValue({
      articles: [
        {
          title: "Bitcoin breaks resistance",
          titleAr: "البيتكوين يخترق المقاومة",
          url: "https://example.com/1",
          source: "MersadNews",
          seendate: new Date().toISOString(),
        },
      ],
      translated: false,
      translationUnavailable: "parse_failed",
    });

    const Wrapper = createWrapper("ar");
    render(
      <Wrapper>
        <NewsRailTab activeSymbol="BTCUSDT" />
      </Wrapper>
    );

    const toggle = screen.getByTestId("news-lang-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    await waitFor(() => {
      expect(fetchMarketNewsPayloadMock).toHaveBeenCalledWith("BTCUSDT", "ar", "crypto");
    });

    const headline = await screen.findByText("البيتكوين يخترق المقاومة");
    expect(headline.getAttribute("dir")).toBe("rtl");
    expect(screen.getByTestId("news-trans-note")).toBeTruthy();
  });

  it("strips exchange prefix/tags, forwards asset_class, sets explicit dir=ltr on untranslated EN titles, and shows native AR pill", async () => {
    fetchMarketNewsPayloadMock.mockResolvedValue({
      articles: [
        {
          title: "SOL/USD breaks $200 resistance!",
          url: "https://coindesk.com/sol",
          source: "CoinDesk Global Markets Daily",
          seendate: new Date().toISOString(),
        },
        {
          title: "سولانا تسجل ارتفاعاً قوياً",
          titleAr: "سولانا تسجل ارتفاعاً قوياً",
          nativeAr: true,
          url: "https://ar.cointelegraph.com/sol",
          source: "كوينتيليغراف",
          seendate: new Date().toISOString(),
        },
      ],
      translated: true,
    });

    const Wrapper = createWrapper("ar");
    render(
      <Wrapper>
        <NewsRailTab activeSymbol="BINANCE:SOLUSDT#swing" />
      </Wrapper>
    );

    await waitFor(() => {
      expect(fetchMarketNewsPayloadMock).toHaveBeenCalledWith("SOLUSDT", "ar", "crypto");
    });

    const enHeadline = await screen.findByText("SOL/USD breaks $200 resistance!");
    expect(enHeadline.getAttribute("dir")).toBe("ltr");

    const arHeadline = screen.getByText("سولانا تسجل ارتفاعاً قوياً");
    expect(arHeadline.getAttribute("dir")).toBe("rtl");
    expect(screen.getByText("أصلي")).toBeTruthy();
    expect(screen.getByText("CoinDesk Global Markets Daily").parentElement?.className).toContain("min-w-0");
  });

  it("shows fallback translation notice in AR mode when backend returns untranslated English headlines", async () => {
    fetchMarketNewsPayloadMock.mockResolvedValue({
      articles: [
        {
          title: "Macro rally boosts indices",
          url: "https://example.com/2",
          source: "MersadWire",
          seendate: new Date().toISOString(),
        },
      ],
      translated: false,
    });

    const Wrapper = createWrapper("ar");
    render(
      <Wrapper>
        <NewsRailTab activeSymbol="SPY" />
      </Wrapper>
    );

    const headline = await screen.findByText("Macro rally boosts indices");
    expect(headline.getAttribute("dir")).toBe("ltr");
    expect(fetchMarketNewsPayloadMock).toHaveBeenCalledWith("SPY", "ar", "us");
    expect(screen.getByTestId("news-trans-note")).toBeTruthy();
  });

  it("respects manual NewsRailTab language toggle even if app locale changes later", async () => {
    fetchMarketNewsPayloadMock.mockResolvedValue({
      articles: [
        {
          title: "Ethereum update",
          url: "https://example.com/3",
          source: "MersadWire",
          seendate: new Date().toISOString(),
        },
      ],
      translated: false,
    });

    const Wrapper = createWrapper("en");
    render(
      <Wrapper>
        <LocaleSwitchHelper />
        <NewsRailTab activeSymbol="ETHUSDT" />
      </Wrapper>
    );

    await waitFor(() => {
      expect(fetchMarketNewsPayloadMock).toHaveBeenCalledWith("ETHUSDT", "en", "crypto");
    });

    const toggle = screen.getByTestId("news-lang-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    // Toggle to AR then back to EN so user has manually touched the toggle
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute("aria-pressed")).toBe("true");
    });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
    });

    fireEvent.click(screen.getByTestId("switch-to-ar"));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders CalendarRailTab events and filters by impact and currency", async () => {
    const futureMs = Date.now() + 2 * 60 * 60 * 1000;
    fetchMarketCalendarMock.mockResolvedValue([
      {
        id: "ev-1",
        currency: "USD",
        impact: "high",
        titleEn: "US CPI",
        titleAr: "مؤشر أسعار المستهلكين الأمريكي",
        dateMs: futureMs,
        forecast: "3.1%",
        previous: "3.0%",
      },
      {
        id: "ev-2",
        currency: "EUR",
        impact: "low",
        titleEn: "EU Trade Balance",
        titleAr: "الميزان التجاري الأوروبي",
        dateMs: futureMs + 3600_000,
      },
    ]);

    const Wrapper = createWrapper("en");
    render(
      <Wrapper>
        <CalendarRailTab />
      </Wrapper>
    );

    expect(await screen.findByText("US CPI")).toBeTruthy();
    expect(screen.getByText("EU Trade Balance")).toBeTruthy();
    expect(screen.getByText("Next High-Impact")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "EUR" }));
    expect(screen.queryByText("US CPI")).toBeNull();
    expect(screen.getByText("EU Trade Balance")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "High" }));
    expect(screen.getByText("No events match current filters.")).toBeTruthy();
  });

  it("formats macro countdowns accurately and returns null for past targets", () => {
    const tx = (_ar: string, en: string) => en;
    const now = 1_700_000_000_000;
    expect(formatMacroCountdown(now - 1000, now, tx)).toBeNull();
    expect(formatMacroCountdown(now + 15 * 60_000, now, tx)).toBe("in 15m");
    expect(formatMacroCountdown(now + 3 * 60 * 60_000 + 20 * 60_000, now, tx)).toBe("in 3h 20m");
    expect(formatMacroCountdown(now + 72 * 60 * 60_000, now, tx)).toBe("in 3d");
  });
});

vi.mock("@uiw/react-codemirror", () => ({
  useCodeMirror: () => ({ setContainer: () => {} }),
}));

describe("ScriptEditor collapsible inputs drawer", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("auto-collapses inputs drawer when a script defines > 6 inputs and toggles open", async () => {
    const { ScriptEditor } = await import("@/components/scripting/ScriptEditor");
    const manyInputsSource = [
      'indicator "Many Inputs" overlay',
      "input a1 = 1",
      "input a2 = 2",
      "input a3 = 3",
      "input a4 = 4",
      "input a5 = 5",
      "input a6 = 6",
      "input a7 = 7",
      "draw close",
    ].join("\n");

    function LoaderButton() {
      const { setScriptToEdit } = useChartStore();
      return (
        <button
          type="button"
          data-testid="load-many-inputs"
          onClick={() =>
            setScriptToEdit({
              id: "many-1",
              user_id: "u-1",
              title: "Many Inputs",
              language: "mersadscript",
              source_code: manyInputsSource,
              is_overlay: true,
              is_public: false,
              is_private_runtime: false,
              kind: "indicator",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            } as any)
          }
        >
          Load
        </button>
      );
    }

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <LocaleProvider defaultLocale="en">
            <ChartProvider>
              <LoaderButton />
              <ScriptEditor open onClose={() => {}} standalone />
            </ChartProvider>
          </LocaleProvider>
        </ToastProvider>
      </QueryClientProvider>
    );

    // Default example has 2 inputs (<= 6) -> expanded by default
    const panel = await screen.findByTestId("script-inputs-panel");
    const getToggle = () => screen.getByTestId("script-inputs-panel").querySelector("button")!;
    expect(getToggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel.textContent).toContain("2");

    // Load 7-input script (> 6) -> auto-collapses, then expands on click
    fireEvent.click(screen.getByTestId("load-many-inputs"));
    await waitFor(() => {
      expect(getToggle().getAttribute("aria-expanded")).toBe("false");
    });
    expect(screen.getByTestId("script-inputs-panel").textContent).toContain("7");

    fireEvent.click(getToggle());
    expect(getToggle().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(getToggle());
    expect(getToggle().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("RTL News & Rail physical anchoring", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("anchors OnboardingChecklist with physical left-14 in RTL when lockTerminalRails is enabled", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <LocaleProvider defaultLocale="ar">
            <ChartProvider>
              <OnboardingChecklist />
            </ChartProvider>
          </LocaleProvider>
        </ToastProvider>
      </QueryClientProvider>
    );

    const checklist = screen.getByTestId("onboarding-checklist");
    expect(checklist.className).toContain("left-14");
    expect(checklist.className).not.toContain("start-14");
  });

  it("anchors RightRail overflow popover with physical right-14 in RTL when visually right-docked", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <LocaleProvider defaultLocale="ar">
            <ChartProvider>
              <Watchlist />
            </ChartProvider>
          </LocaleProvider>
        </ToastProvider>
      </QueryClientProvider>
    );

    const moreBtn = screen.getByRole("button", { name: "المزيد وتخصيص الشريط" });
    fireEvent.click(moreBtn);
    const popover = screen.getByTestId("rail-overflow-popover");
    expect(popover.className).toContain("right-14");
    expect(popover.className).not.toContain("end-14");
  });
});
