import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/readex-pro/400.css";
import "@fontsource/readex-pro/500.css";
import "@fontsource/readex-pro/600.css";
import "@fontsource/readex-pro/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/ibm-plex-mono/700.css";
import "./globals.css";
import { QueryProviders } from "@/lib/providers";
import { ToastProvider } from "@/lib/toast";
import { LocaleProvider } from "@/lib/locale";
import { ThemeProvider } from "@/lib/theme-provider";
import { ChartProvider } from "@/lib/store";
import { SiteConfigProvider } from "@/lib/site-config";
import { AuthGate } from "@/components/auth/AuthGate";
import { ServiceWorkerRegistration } from "@/lib/sw-registration";
import { PwaInstallProvider } from "@/lib/pwa-install";
import { PwaInstallBanner } from "@/components/pwa/PwaInstallBanner";
import { GlobalAIChatMount } from "@/components/ai-chat/GlobalAIChatMount";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://mersadx.app").replace(/\/$/, "");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#06080e" },
    { media: "(prefers-color-scheme: light)", color: "#f4f6fa" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "MersadX — Multi-Asset Charting & Quant Workbench",
    template: "%s | MersadX",
  },
  description:
    "Bilingual Arabic-first crypto, equities, forex & commodities charting workbench with AI Copilot, technical gauges, dual-mode MersadScript, and 24/7 cloud alerts.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon-192.png",
    apple: "/icon-192.png",
  },
  appleWebApp: {
    capable: true,
    title: "MersadX",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    type: "website",
    siteName: "MersadX",
    title: "MersadX — Multi-Asset Charting & Quant Workbench",
    description:
      "Bilingual Arabic-first charting, multi-timeframe technical screener, AI analysis, and backtesting workbench.",
    url: SITE_URL,
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "MersadX" }],
  },
  twitter: {
    card: "summary",
    title: "MersadX — Multi-Asset Charting & Quant Workbench",
    description:
      "Arabic-first live charts, multi-timeframe indicators, portfolio analytics, and 24/7 cloud alerts.",
    images: ["/icon-512.png"],
  },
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
    var ss = localStorage.getItem("mersadx:surface-style");
    var surfaceStyle = (ss === "glass" || ss === "solid" || ss === "oled") ? ss : "glass";
    var root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = surfaceStyle === "oled" ? "dark" : theme;
    root.setAttribute("lang", locale);
    root.setAttribute("dir", locale === "en" ? "ltr" : "rtl");
    root.setAttribute("data-ui-density", density);
    root.setAttribute("data-surface-style", surfaceStyle);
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
      data-surface-style="glass"
      suppressHydrationWarning
      className="font-sans antialiased"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_LOCALE_INIT_SCRIPT }} />
      </head>
      <body className="glass-app-bg text-text min-h-screen selection:bg-accent/30">
        <ToastProvider>
          <QueryProviders>
            <LocaleProvider defaultLocale="ar">
              <SiteConfigProvider>
                <ChartProvider>
                  <ThemeProvider>
                    <PwaInstallProvider>
                      <ServiceWorkerRegistration />
                      <AuthGate>{children}</AuthGate>
                      <GlobalAIChatMount />
                      <PwaInstallBanner />
                    </PwaInstallProvider>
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
