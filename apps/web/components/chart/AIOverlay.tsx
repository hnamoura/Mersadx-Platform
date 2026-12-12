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
  onRunLocalScan?: (schoolOverride?: AISchool) => void;
  onEnhanceCloud?: () => void;
  docked?: boolean;
}

export function AIAnalysisBanner({
  bars,
  onRunLocalScan,
  onEnhanceCloud,
  docked = false,
}: AIAnalysisBannerProps) {
  return (
    <ChartAIInspector
      bars={bars}
      onRunLocalScan={onRunLocalScan}
      onEnhanceCloud={onEnhanceCloud}
      docked={docked}
    />
  );
}
