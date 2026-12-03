import type { Metadata } from "next";
import { Cairo, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { QueryProviders } from "@/lib/providers";
import { ToastProvider } from "@/lib/toast";
import { LocaleProvider } from "@/lib/locale";
import { ThemeProvider } from "@/lib/theme-provider";
import { ChartProvider } from "@/lib/store";
import { ServiceWorkerRegistration } from "@/lib/sw-registration";

const cairo = Cairo({ subsets: ["arabic", "latin"], variable: "--font-cairo" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "MersadX (مرصاد إكس) — Crypto Charting Workbench",
  description: "Arabic-first crypto charting, screener, heatmap, and dual-mode scripting on Binance Vision.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      data-theme="dark"
      className={`${cairo.variable} ${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}
    >
      <body className="bg-surface text-text min-h-screen selection:bg-accent/30">
        <ToastProvider>
          <QueryProviders>
            <LocaleProvider defaultLocale="ar">
              <ChartProvider>
                <ThemeProvider>
                  <ServiceWorkerRegistration />
                  {children}
                </ThemeProvider>
              </ChartProvider>
            </LocaleProvider>
          </QueryProviders>
        </ToastProvider>
      </body>
    </html>
  );
}
