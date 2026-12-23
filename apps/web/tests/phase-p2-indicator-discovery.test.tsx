import * as React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { INDICATOR_DEFS, CATEGORY_ORDER } from "@/lib/indicators";
import {
  filterAndRankIndicators,
  getIndicatorSubFamilies,
  INDICATOR_SUB_FAMILY_CHIPS,
} from "@/lib/indicator-discovery";
import { LocaleProvider } from "@/lib/locale";
import { ChartProvider, useChartStore } from "@/lib/store";
import { ToastProvider } from "@/lib/toast";
import { IndicatorsModal } from "@/components/indicators/IndicatorsModal";

function OpenModalHelper({ children }: { children: React.ReactNode }) {
  const { setIndicatorsModalOpen } = useChartStore();
  React.useEffect(() => {
    setIndicatorsModalOpen(true);
  }, [setIndicatorsModalOpen]);
  return <>{children}</>;
}

function renderModal(locale: "ar" | "en") {
  window.localStorage.setItem("mersadx:locale", locale);
  return render(
    <LocaleProvider>
      <ToastProvider>
        <ChartProvider>
          <OpenModalHelper>
            <IndicatorsModal />
          </OpenModalHelper>
        </ChartProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}

describe("Phase P2 — G-20 Indicator Sub-Families & Discovery UX", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("preserves exact INDICATOR_DEFS.length === 63 and maps every indicator to a functional sub-family", () => {
    expect(INDICATOR_DEFS.length).toBe(63);
    expect(CATEGORY_ORDER).toEqual([
      "trend",
      "momentum",
      "volatility",
      "volume",
      "profile",
      "patterns",
    ]);

    const unmapped: string[] = [];
    for (const def of INDICATOR_DEFS) {
      const fams = getIndicatorSubFamilies(def);
      if (fams.length === 0) unmapped.push(def.id);
    }
    expect(unmapped).toEqual([]);
  });

  it("ranks AR/EN alias and fuzzy search queries accurately", () => {
    const cases: Array<[string, string]> = [
      ["CVD", "cvd"],
      ["FP", "footprint"],
      ["BUB", "volume-bubbles"],
      ["TPO", "tpo-profile"],
      ["SMC", "key-levels"],
      ["RSI", "rsi"],
      ["EMA", "ema"],
      ["المتوسط", "ma"],
      ["فقاعات", "volume-bubbles"],
      ["الدلتا", "cvd"],
    ];

    for (const [query, expectedId] of cases) {
      const ranked = filterAndRankIndicators(INDICATOR_DEFS, { query });
      expect(ranked.length).toBeGreaterThan(0);
      expect(ranked[0].id).toBe(expectedId);
    }

    // Subsequence fuzzy match
    const bbFuzzy = filterAndRankIndicators(INDICATOR_DEFS, { query: "bbnd" });
    expect(bbFuzzy.some((d) => d.id === "bollinger")).toBe(true);
  });

  it("filters New chip and renders bilingual New badges inside IndicatorsModal", () => {
    const en = renderModal("en");
    expect(screen.getByTestId("indicator-subfamily-chips")).toBeTruthy();
    expect(INDICATOR_SUB_FAMILY_CHIPS.length).toBe(9);

    fireEvent.click(screen.getByTestId("indicator-subfamily-new"));
    const enBadges = screen.getAllByTestId("indicator-new-badge");
    // footprint, volume-bubbles, cvd, tpo-profile
    expect(enBadges.length).toBe(4);
    expect(enBadges[0].textContent).toBe("New");
    en.unmount();

    renderModal("ar");
    fireEvent.click(screen.getByTestId("indicator-subfamily-new"));
    const arBadges = screen.getAllByTestId("indicator-new-badge");
    expect(arBadges.length).toBe(4);
    expect(arBadges[0].textContent).toBe("جديد");
  });

  it("filters Orderflow, Smart Money, Quant & AI, and Favorites chips cleanly", () => {
    renderModal("en");

    fireEvent.click(screen.getByTestId("indicator-subfamily-orderflow"));
    expect(screen.getByText(/14 indicators/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("indicator-subfamily-smart-money"));
    expect(screen.getByText(/9 indicators/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("indicator-subfamily-quant-ai"));
    expect(screen.getByText(/12 indicators/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("indicator-subfamily-favorites"));
    expect(screen.getByText(/0 indicators/i)).toBeTruthy();

    // Alias search via modal search input
    fireEvent.click(screen.getByTestId("indicator-subfamily-all"));
    const input = screen.getByPlaceholderText(/Search indicator/i);
    fireEvent.change(input, { target: { value: "FP" } });
    expect(screen.getByText("Footprint Imbalance Delta")).toBeTruthy();
  });
});
