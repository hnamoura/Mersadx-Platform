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
  onRunLocalScan?: (schoolOverride?: AISchool, limitOverride?: 30 | 60 | 120 | 200) => void;
  onEnhanceCloud?: () => void;
  aiBarsLimit?: 30 | 60 | 120 | 200;
  onChangeBarsLimit?: (n: 30 | 60 | 120 | 200) => void;
  docked?: boolean;
}

export function AIAnalysisBanner({
  bars,
  onRunLocalScan,
  onEnhanceCloud,
  aiBarsLimit,
  onChangeBarsLimit,
  docked = false,
}: AIAnalysisBannerProps) {
  return (
    <ChartAIInspector
      bars={bars}
      onRunLocalScan={onRunLocalScan}
      onEnhanceCloud={onEnhanceCloud}
      aiBarsLimit={aiBarsLimit}
      onChangeBarsLimit={onChangeBarsLimit}
      docked={docked}
    />
  );
}
