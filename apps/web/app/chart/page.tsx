"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { TopBar, DrawingRail, Watchlist, Footer, MobileNav } from "@/components/layout/shell";
import { ChartNav, FoldChip, CompareBar, ChartSettingsGear } from "@/components/chart/nav";
import { AlertsChecker } from "@/components/chart/AlertsChecker";

export default function ChartPage() {
  const { symbol, timeframe } = useChartStore();

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <TopBar />
      <div className="flex-1 flex overflow-hidden relative">
        <DrawingRail />
        <main className="flex-1 min-w-0 relative bg-surface">
          <div className="absolute inset-0 flex items-center justify-center">
            <KLineChartAdapter symbol={symbol} interval={timeframe} />
          </div>
          <ChartNav />
          <FoldChip />
          <CompareBar />
          <ChartSettingsGear />
        </main>
        <Watchlist />
        <AlertsChecker />
      </div>
      <Footer />
      <MobileNav />
    </div>
  );
}
