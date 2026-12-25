import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import * as React from "react";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider } from "@/lib/store";
import { IntroShowcase } from "@/components/intro/IntroShowcase";
import FeaturesPage from "@/app/features/page";
import ChangelogPage from "@/app/changelog/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/market-data", () => ({
  fetchIntroPreview: vi.fn(async () => null),
  fetchUnifiedKlineChartPoints: vi.fn(async () => []),
  fetchUnifiedKlines: vi.fn(async () => ({ klines: [], source: "Mock", delayed: false })),
  fetchMarketQuotes: vi.fn(async () => []),
  fetchCryptoIndicesQuotes: vi.fn(async () => []),
}));

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: [],
    allTickers: [],
    isLoading: false,
    error: null,
    dataUpdatedAt: Date.now(),
  }),
}));

describe("Phase F Showcase (IntroShowcase, /features, /changelog)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders Phase F MersadX AI Chat Copilot spotlight on IntroShowcase (AR & EN)", () => {
    const { container: enC, unmount } = render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <IntroShowcase activePath="/" />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );
    expect(screen.getByTestId("intro-ai-copilot-spotlight")).toBeTruthy();
    expect(enC.textContent).toContain("Ctrl+Shift+K");
    expect(enC.textContent).toContain("Groq Whisper");
    expect(enC.textContent).toContain("v2.7.0");
    unmount();

    const { container: arC } = render(
      <LocaleProvider defaultLocale="ar">
        <ToastProvider>
          <ChartProvider>
            <IntroShowcase activePath="/" />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );
    expect(arC.textContent).toContain("أوكي أرسل");
    expect(arC.textContent).toContain("CRYPTOCAP");
  });

  it("renders Phase F AI Chat Copilot section on /features with bottom padding", () => {
    const { container } = render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <FeaturesPage />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );
    expect(screen.getByTestId("features-ai-copilot-section")).toBeTruthy();
    expect(container.textContent).toContain("2-Tier Copilot Architecture");
    expect(container.textContent).toContain("All 15 Canonical AI Schools");
    expect(container.textContent).toContain("Hands-Free Groq Whisper Voice");
    expect(container.querySelector("main")?.className).toContain("pb-20");
  });

  it("renders v2.7.0 Phase F release entry at the top of /changelog", () => {
    const { container } = render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <ChangelogPage />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );
    expect(container.textContent).toContain("v2.7.0");
    expect(container.textContent).toContain("Phase F: MersadX AI Chat Copilot");
    expect(container.textContent).toContain("CRYPTOCAP");
    expect(container.querySelector("main")?.className).toContain("pb-20");
  });
});
