"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { theme, setTheme, surfaceStyle, setSurfaceStyle } = useChartStore();

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("mersadx:theme");
      if (saved === "dark" || saved === "light") {
        setTheme(saved);
      }
      const savedSurface = localStorage.getItem("mersadx:surface-style");
      if (savedSurface === "glass" || savedSurface === "solid" || savedSurface === "oled") {
        setSurfaceStyle(savedSurface);
      }
    } catch {
      // ignore storage errors
    }
  }, [setTheme, setSurfaceStyle]);

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.setAttribute("data-surface-style", surfaceStyle);
    root.style.colorScheme = surfaceStyle === "oled" ? "dark" : theme;
  }, [theme, surfaceStyle]);

  return <>{children}</>;
};
