"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { theme, setTheme } = useChartStore();

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("mersadx:theme");
      if (saved === "dark" || saved === "light") {
        setTheme(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [setTheme]);

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
  }, [theme]);

  return <>{children}</>;
};
