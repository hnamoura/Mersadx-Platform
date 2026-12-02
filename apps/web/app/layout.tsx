import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { QueryProviders } from "@/lib/providers";
import { ToastProvider } from "@/lib/toast";
import { LocaleProvider } from "@/lib/locale";
import { ThemeProvider } from "@/lib/theme-provider";
import { ChartProvider } from "@/lib/store";
import { ServiceWorkerRegistration } from "@/lib/sw-registration";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "MersadX — Crypto Charting Workbench",
  description: "Arabic-first crypto charting, screener, heatmap, and dual-mode scripting on Binance Vision.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${inter.variable} font-sans antialiased`}>
      <body className="bg-surface text-text min-h-screen selection:bg-accent/30">
        <ToastProvider>
          <QueryProviders>
            <ChartProvider>
              <ThemeProvider>
                <LocaleProvider defaultLocale="ar">
                  <ServiceWorkerRegistration />
                  {children}
                </LocaleProvider>
              </ThemeProvider>
            </ChartProvider>
          </QueryProviders>
        </ToastProvider>
      </body>
    </html>
  );
}
