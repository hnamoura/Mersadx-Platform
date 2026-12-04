"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { theme, setTheme } = useChartStore();
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("mersadx:theme");
      if (saved === "dark" || saved === "light") {
        setTheme(saved);
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, [setTheme]);

  React.useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    try {
      localStorage.setItem("mersadx:theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme, hydrated]);

  return <>{children}</>;
};
