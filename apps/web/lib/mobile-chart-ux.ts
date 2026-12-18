"use client";

import * as React from "react";

export const MOBILE_MODE_STORAGE_KEY = "mersadx:mobile-mode";
export const MOBILE_BREAKPOINT_PX = 768;

export type MobileMode = "simple" | "advanced";

export function readStoredMobileMode(): MobileMode | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(MOBILE_MODE_STORAGE_KEY);
    if (val === "simple" || val === "advanced") return val;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function writeStoredMobileMode(mode: MobileMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOBILE_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function resolveDefaultMobileMode(
  viewportWidth: number,
  stored: MobileMode | null
): MobileMode {
  if (stored === "simple" || stored === "advanced") return stored;
  return viewportWidth < MOBILE_BREAKPOINT_PX ? "simple" : "advanced";
}

export function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    const check = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT_PX);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  return isMobile;
}

export function useIsMobileLandscape(): boolean {
  const [isLandscape, setIsLandscape] = React.useState(false);

  React.useEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches;
      setIsLandscape(w > h && h > 0 && h <= 500 && (w < 1024 || coarse));
    };
    check();
    window.addEventListener("resize", check);
    window.addEventListener("orientationchange", check);
    return () => {
      window.removeEventListener("resize", check);
      window.removeEventListener("orientationchange", check);
    };
  }, []);

  return isLandscape;
}

export interface CandleInspectionInput {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleInspectionMetrics extends CandleInspectionInput {
  delta: number;
  deltaPct: number;
  range: number;
  isUp: boolean;
}

export function computeCandleInspectionMetrics(
  bar: CandleInspectionInput
): CandleInspectionMetrics {
  const delta = bar.close - bar.open;
  const deltaPct = bar.open !== 0 ? (delta / bar.open) * 100 : 0;
  const range = Math.max(0, bar.high - bar.low);
  return {
    ...bar,
    delta,
    deltaPct,
    range,
    isUp: bar.close >= bar.open,
  };
}

export function computeTapInspectCardPosition(
  tapX: number,
  tapY: number,
  containerW: number,
  containerH: number,
  cardW = 214,
  cardH = 128
): { left: number; top: number; side: "left" | "right" } {
  const pad = 10;
  const safeW = Math.max(cardW + pad * 2, containerW);
  const safeH = Math.max(cardH + pad * 2, containerH);
  const tapOnLeft = tapX < safeW / 2;
  const side: "left" | "right" = tapOnLeft ? "right" : "left";
  const left = tapOnLeft
    ? Math.max(pad, safeW - cardW - pad)
    : pad;
  const top =
    tapY < safeH * 0.42
      ? Math.min(safeH - cardH - pad, Math.max(pad, tapY + 26))
      : pad + 36;
  return {
    left: Math.round(left),
    top: Math.round(Math.max(pad, Math.min(safeH - cardH - pad, top))),
    side,
  };
}

export function computeInitialOffsetCrosshair(
  fingerX: number,
  fingerY: number,
  containerW: number,
  containerH: number,
  offsetY = 48
): { x: number; y: number } {
  const safeW = Math.max(20, containerW);
  const safeH = Math.max(20, containerH);
  const rawY = fingerY < offsetY + 18 ? fingerY + offsetY : fingerY - offsetY;
  return {
    x: Math.max(6, Math.min(safeW - 6, fingerX)),
    y: Math.max(6, Math.min(safeH - 6, rawY)),
  };
}

export function computeOffsetCrosshairPoint(
  startFingerX: number,
  startFingerY: number,
  curFingerX: number,
  curFingerY: number,
  startCrossX: number,
  startCrossY: number,
  containerW: number,
  containerH: number
): { x: number; y: number } {
  const dx = curFingerX - startFingerX;
  const dy = curFingerY - startFingerY;
  const safeW = Math.max(20, containerW);
  const safeH = Math.max(20, containerH);
  return {
    x: Math.max(6, Math.min(safeW - 6, startCrossX + dx)),
    y: Math.max(6, Math.min(safeH - 6, startCrossY + dy)),
  };
}

export function computeMagnifierLoupePosition(
  touchX: number,
  touchY: number,
  containerW: number,
  containerH: number,
  size = 96
): { left: number; top: number } {
  const pad = 10;
  const safeW = Math.max(size + pad * 2, containerW);
  const safeH = Math.max(size + pad * 2, containerH);
  const half = size / 2;
  const left = Math.max(pad, Math.min(safeW - size - pad, touchX - half));
  const preferAbove = touchY - size - 32;
  const top =
    preferAbove >= pad
      ? preferAbove
      : Math.min(safeH - size - pad, touchY + 34);
  return {
    left: Math.round(left),
    top: Math.round(Math.max(pad, top)),
  };
}
