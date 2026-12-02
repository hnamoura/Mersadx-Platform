"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { theme, setTheme } = useChartStore();

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    localStorage.setItem("mersadx:theme", theme);
  }, [theme]);

  React.useEffect(() => {
    const saved = localStorage.getItem("mersadx:theme") as "dark" | "light" | null;
    if (saved) setTheme(saved);
  }, [setTheme]);

  return <>{children}</>;
};
