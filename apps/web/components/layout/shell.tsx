"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Sun, Moon, Layout, MessageCircle, Smartphone, Bell, Undo, Redo, PanelLeft } from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";

export const TopBar: React.FC = () => {
  const { symbol, theme, setTheme, timeframe, setTimeframe } = useChartStore();
  const { locale, setLocale, dir } = useLocale();

  return (
    <header className={`h-12 border-b border-e border-border bg-surface flex items-center justify-between px-4 shrink-0 no-select ${dir === "rtl" ? "text-right" : "text-left"}`}>
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
          <span className="text-xl">M</span>
          <span className="text-sm font-medium">ersadX</span>
        </div>
        <div className="flex items-center gap-1 hidden md:flex">
          <button className="flex items-center gap-2 rounded border border-border bg-surface-2 px-3 py-1.5 text-sm text-muted hover:text-text transition-colors" aria-label="Symbol search">
            <MessageCircle className="w-4 h-4" />
            <span>{symbol}</span>
          </button>
          <select
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted outline-none"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value as any)}
            aria-label="Timeframe"
          >
            {BINANCE_INTERVALS.map((iv) => (
              <option key={iv.value} value={iv.value}>
                {iv.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label="Replay mode"
          title="Replay mode (deferred)"
        >
          <Smartphone className="w-4 h-4 opacity-50" />
        </button>
        <button
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label="Alerts bell"
          title="Alerts"
        >
          <Bell className="w-4 h-4" />
        </button>
        <button
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label="Undo"
          title="Undo"
        >
          <Undo className="w-4 h-4" />
        </button>
        <button
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label="Redo"
          title="Redo"
        >
          <Redo className="w-4 h-4" />
        </button>
        <button
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <button
          onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
          className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
          aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
          title={locale === "ar" ? "English" : "العربية"}
        >
          {locale === "ar" ? "EN" : "AR"}
        </button>
      </div>
    </header>
  );
};

export const DrawingRail: React.FC = () => (
  <aside className="w-12 border-s border-border shrink-0 flex flex-col items-center gap-1 p-1 no-select" aria-label="Drawing tools">
    <button className="w-8 h-8 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center" title="Crosshair" aria-label="Crosshair tool">
      <PanelLeft className="w-4 h-4" />
    </button>
  </aside>
);

export const Watchlist: React.FC = () => (
  <aside className="w-[300px] border-s border-border bg-surface shrink-0 flex flex-col p-2 overflow-hidden" aria-label="Watchlist">
    <div className="flex items-center justify-between mb-2 px-1">
      <span className="text-xs font-semibold text-muted">Watchlist</span>
    </div>
    <div className="flex-1 overflow-y-auto space-y-1">
      {["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"].map((sym) => (
        <div key={sym} className="flex items-center justify-between px-2 py-1.5 rounded border border-transparent hover:border-border hover:bg-surface-2 cursor-pointer text-sm group">
          <span className="text-text">{sym}</span>
          <span className="text-xs text-muted">--</span>
        </div>
      ))}
    </div>
  </aside>
);

export const Footer: React.FC = () => (
  <footer className="h-7 border-t border-border bg-surface shrink-0 flex items-center justify-between px-4 text-xs text-muted">
    <span>MersadX &middot; Binance Vision</span>
    <span id="mersadx-connection">● Live</span>
  </footer>
);

export const MobileNav: React.FC = () => (
  <nav className="h-14 border-t border-border bg-surface flex items-center justify-around px-2 md:hidden">
    <button className="flex flex-col items-center gap-1 text-accent" aria-label="Chart">
      <PanelLeft className="w-5 h-5" />
      <span className="text-[10px]">Chart</span>
    </button>
    <button className="flex flex-col items-center gap-1 text-muted" aria-label="Screener">
      <Layout className="w-5 h-5" />
      <span className="text-[10px]">Screener</span>
    </button>
    <button className="flex flex-col items-center gap-1 text-muted" aria-label="Markets">
      <MessageCircle className="w-5 h-5" />
      <span className="text-[10px]">Markets</span>
    </button>
  </nav>
);
