import type { Metadata } from "next";
import { IBM_Plex_Sans_Arabic, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { QueryProviders } from "@/lib/providers";
import { ToastProvider } from "@/lib/toast";
import { LocaleProvider } from "@/lib/locale";
import { ThemeProvider } from "@/lib/theme-provider";
import { ChartProvider } from "@/lib/store";
import { SiteConfigProvider } from "@/lib/site-config";
import { AuthGate } from "@/components/auth/AuthGate";
import { ServiceWorkerRegistration } from "@/lib/sw-registration";

const arabicFont = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic",
});
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "MersadX — Crypto & Markets Charting Workbench",
  description:
    "Bilingual Arabic-first crypto and multi-market charting, screener, heatmap, AI analysis, and dual-mode scripting.",
};

const THEME_LOCALE_INIT_SCRIPT = `
(function(){
  try {
    var t = localStorage.getItem("mersadx:theme");
    var theme = (t === "light" || t === "dark") ? t : "dark";
    var l = localStorage.getItem("mersadx:locale");
    var locale = (l === "en" || l === "ar") ? l : "ar";
    var d = localStorage.getItem("mersadx:ui-density");
    var density = (d === "compact" || d === "comfortable" || d === "large") ? d : "comfortable";
    var root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    root.setAttribute("lang", locale);
    root.setAttribute("dir", locale === "en" ? "ltr" : "rtl");
    root.setAttribute("data-ui-density", density);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      data-theme="dark"
      data-ui-density="comfortable"
      suppressHydrationWarning
      className={`${inter.variable} ${arabicFont.variable} ${jetbrainsMono.variable} font-sans antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_LOCALE_INIT_SCRIPT }} />
      </head>
      <body className="bg-bg text-text min-h-screen selection:bg-accent/30">
        <ToastProvider>
          <QueryProviders>
            <LocaleProvider defaultLocale="ar">
              <SiteConfigProvider>
                <ChartProvider>
                  <ThemeProvider>
                    <ServiceWorkerRegistration />
                    <AuthGate>{children}</AuthGate>
                  </ThemeProvider>
                </ChartProvider>
              </SiteConfigProvider>
            </LocaleProvider>
          </QueryProviders>
        </ToastProvider>
      </body>
    </html>
  );
}
