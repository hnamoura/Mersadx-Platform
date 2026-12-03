"use client";

import { createContext, useContext, useCallback, useEffect } from "react";
import * as React from "react";

export type Locale = "ar" | "en";

export interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  dir: "rtl" | "ltr";
  lang: string;
}

export const LocaleContext = createContext<LocaleContextValue | null>(null);

export const LocaleProvider = ({
  children,
  defaultLocale = "ar",
}: {
  children: React.ReactNode;
  defaultLocale?: Locale;
}) => {
  const [locale, setLocaleState] = React.useState<Locale>(defaultLocale);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem("mersadx:locale") as Locale | null;
    if (saved === "ar" || saved === "en") {
      setLocaleState(saved);
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("lang", locale === "ar" ? "ar" : "en");
    root.setAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    try {
      localStorage.setItem("mersadx:locale", locale);
    } catch {
      // ignore storage errors
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const dir = locale === "ar" ? "rtl" : "ltr";
  const lang = locale === "ar" ? "ar" : "en";

  return (
    <LocaleContext.Provider value={{ locale, setLocale, dir, lang }}>
      {children}
    </LocaleContext.Provider>
  );
};

export const useLocale = (): LocaleContextValue => {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useLocale must be used within LocaleProvider");
  return ctx;
};
