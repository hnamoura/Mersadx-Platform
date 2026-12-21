"use client";

import * as React from "react";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import type { AISchool } from "@/lib/ai/types";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";

export function AIOverlay() {
  return null;
}

interface AIAnalysisBannerProps {
  bars?: SimpleBar[];
  onRunLocalScan?: (
    schoolOverride?: AISchool | readonly AISchool[],
    limitOverride?: 30 | 60 | 120 | 200
  ) => void;
  onEnhanceCloud?: () => void;
  aiBarsLimit?: 30 | 60 | 120 | 200;
  onChangeBarsLimit?: (n: 30 | 60 | 120 | 200) => void;
  aiRegionMode?: "bars" | "visible" | "custom";
  onChangeRegionMode?: (mode: "bars" | "visible" | "custom") => void;
  customBarRange?: { startIdx: number; endIdx: number };
  onChangeCustomBarRange?: (range: { startIdx: number; endIdx: number }) => void;
  totalAvailableBars?: number;
  docked?: boolean;
}

export function AIAnalysisBanner({
  bars,
  onRunLocalScan,
  onEnhanceCloud,
  aiBarsLimit,
  onChangeBarsLimit,
  aiRegionMode,
  onChangeRegionMode,
  customBarRange,
  onChangeCustomBarRange,
  totalAvailableBars,
  docked = false,
}: AIAnalysisBannerProps) {
  return (
    <ChartAIInspector
      bars={bars}
      onRunLocalScan={onRunLocalScan}
      onEnhanceCloud={onEnhanceCloud}
      aiBarsLimit={aiBarsLimit}
      onChangeBarsLimit={onChangeBarsLimit}
      aiRegionMode={aiRegionMode}
      onChangeRegionMode={onChangeRegionMode}
      customBarRange={customBarRange}
      onChangeCustomBarRange={onChangeCustomBarRange}
      totalAvailableBars={totalAvailableBars}
      docked={docked}
    />
  );
}
