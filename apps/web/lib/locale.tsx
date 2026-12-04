"use client";

import { createContext, useContext, useCallback, useEffect } from "react";
import * as React from "react";

export type Locale = "ar" | "en";

export interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  dir: "rtl" | "ltr";
  lang: string;
  isAr: boolean;
  tx: (ar: string, en: string) => string;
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
  const hydratedRef = React.useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem("mersadx:locale");
      if (saved === "ar" || saved === "en") {
        setLocaleState(saved);
      }
    } catch {
      // ignore
    } finally {
      hydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("lang", locale === "ar" ? "ar" : "en");
    root.setAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem("mersadx:locale", locale);
    } catch {
      // ignore storage errors
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("lang", next);
      document.documentElement.setAttribute("dir", next === "ar" ? "rtl" : "ltr");
    }
    try {
      localStorage.setItem("mersadx:locale", next);
    } catch {
      // ignore
    }
  }, []);

  const dir = locale === "ar" ? "rtl" : "ltr";
  const lang = locale === "ar" ? "ar" : "en";
  const isAr = locale === "ar";
  const tx = useCallback(
    (ar: string, en: string) => (locale === "ar" ? ar : en),
    [locale]
  );

  return (
    <LocaleContext.Provider value={{ locale, setLocale, dir, lang, isAr, tx }}>
      {children}
    </LocaleContext.Provider>
  );
};

export const useLocale = (): LocaleContextValue => {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useLocale must be used within LocaleProvider");
  return ctx;
};
