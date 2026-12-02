"use client";

import * as React from "react";

export type Locale = "ar" | "en";
export type Theme = "dark" | "light";
export type ChartType = "candles" | "line" | "area";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";
export type SplitLayout = "1x1" | "1x2" | "2x1" | "2x2";

export interface ChartState {
  symbol: string;
  setSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  setTimeframe: (timeframe: Timeframe) => void;
  chartType: ChartType;
  setChartType: (chartType: ChartType) => void;
  splitLayout: SplitLayout;
  setSplitLayout: (splitLayout: SplitLayout) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

const DEFAULT_TIMEFRAME: Timeframe = "1h";
const DEFAULT_SYMBOL = "BTCUSDT";

const ChartContext = React.createContext<ChartState | null>(null);

export const ChartProvider = ({ children }: { children: React.ReactNode }) => {
  const [symbol, setSymbolState] = React.useState(DEFAULT_SYMBOL);
  const [timeframe, setTimeframeState] = React.useState<Timeframe>(DEFAULT_TIMEFRAME);
  const [chartType, setChartTypeState] = React.useState<ChartType>("candles");
  const [splitLayout, setSplitLayoutState] = React.useState<SplitLayout>("1x1");
  const [theme, setThemeState] = React.useState<Theme>("dark");
  const [locale, setLocaleState] = React.useState<Locale>("ar");

  const value = React.useMemo(
    () => ({
      symbol,
      setSymbol: setSymbolState,
      timeframe,
      setTimeframe: setTimeframeState,
      chartType,
      setChartType: setChartTypeState,
      splitLayout,
      setSplitLayout: setSplitLayoutState,
      theme,
      setTheme: setThemeState,
      locale,
      setLocale: setLocaleState,
    }),
    [symbol, timeframe, chartType, splitLayout, theme, locale]
  );

  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>;
};

export const useChartStore = (): ChartState => {
  const ctx = React.useContext(ChartContext);
  if (!ctx) throw new Error("useChartStore must be used within ChartProvider");
  return ctx;
};
