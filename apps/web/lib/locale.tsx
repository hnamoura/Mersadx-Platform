"use client";

import { createContext, useContext, useCallback, useEffect } from "react";
import * as React from "react";

export type Locale = "ar" | "en";

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  dir: "rtl" | "ltr";
  lang: string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export const LocaleProvider = ({ children, defaultLocale = "ar" }: { children: React.ReactNode; defaultLocale?: Locale }) => {
  const [locale, setLocaleState] = React.useState<Locale>(() => {
    if (typeof window === "undefined") return defaultLocale;
    const saved = localStorage.getItem("mersadx:locale") as Locale | null;
    return saved ?? defaultLocale;
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("lang", locale === "ar" ? "ar" : "en");
    root.setAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    localStorage.setItem("mersadx:locale", locale);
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
