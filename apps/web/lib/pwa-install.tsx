"use client";

import * as React from "react";

export const PWA_DISMISS_STORAGE_KEY = "mersadx:pwa-install-dismissed-at";
export const PWA_DISMISS_TTL_MS = 14 * 86_400_000; // 14 days

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

export interface PwaInstallContextValue {
  canPromptInstall: boolean;
  isIosSafari: boolean;
  isInstalled: boolean;
  dismissed: boolean;
  iosGuideOpen: boolean;
  setIosGuideOpen: (open: boolean) => void;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismissBanner: () => void;
  resetDismissal: () => void;
}

export function detectIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  const ua = userAgent;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!isIosDevice) return false;
  // Exclude alternative iOS browsers that cannot show Safari Add-to-Home-Screen flow
  if (/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) return false;
  return /Safari/i.test(ua);
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  } catch {
    // ignore matchMedia failures
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

export function isDismissalActive(
  storedTs: string | null,
  nowMs = Date.now(),
  ttlMs = PWA_DISMISS_TTL_MS
): boolean {
  if (!storedTs) return false;
  const parsed = Number(storedTs);
  if (!Number.isFinite(parsed) || parsed <= 0) return false;
  return nowMs - parsed < ttlMs;
}

const DEFAULT_CONTEXT: PwaInstallContextValue = {
  canPromptInstall: false,
  isIosSafari: false,
  isInstalled: false,
  dismissed: false,
  iosGuideOpen: false,
  setIosGuideOpen: () => {},
  promptInstall: async () => "unavailable",
  dismissBanner: () => {},
  resetDismissal: () => {},
};

const PwaInstallContext = React.createContext<PwaInstallContextValue>(DEFAULT_CONTEXT);

export function PwaInstallProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = React.useState(false);
  const [isInstalled, setIsInstalled] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [iosGuideOpen, setIosGuideOpen] = React.useState(false);

  React.useEffect(() => {
    setIsInstalled(isStandaloneDisplayMode());
    setIsIosSafari(
      detectIosSafari(window.navigator.userAgent || "", window.navigator.maxTouchPoints || 0)
    );
    try {
      const stored = window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY);
      setDismissed(isDismissalActive(stored));
    } catch {
      setDismissed(false);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setIosGuideOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const promptInstall = React.useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    if (!deferredPrompt) return "unavailable";
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") {
        setIsInstalled(true);
      }
      return choice.outcome;
    } catch {
      setDeferredPrompt(null);
      return "unavailable";
    }
  }, [deferredPrompt]);

  const dismissBanner = React.useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(PWA_DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  }, []);

  const resetDismissal = React.useCallback(() => {
    setDismissed(false);
    try {
      window.localStorage.removeItem(PWA_DISMISS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = React.useMemo<PwaInstallContextValue>(
    () => ({
      canPromptInstall: Boolean(deferredPrompt) && !isInstalled,
      isIosSafari,
      isInstalled,
      dismissed,
      iosGuideOpen,
      setIosGuideOpen,
      promptInstall,
      dismissBanner,
      resetDismissal,
    }),
    [
      deferredPrompt,
      isInstalled,
      isIosSafari,
      dismissed,
      iosGuideOpen,
      promptInstall,
      dismissBanner,
      resetDismissal,
    ]
  );

  return <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>;
}

export function usePwaInstall(): PwaInstallContextValue {
  return React.useContext(PwaInstallContext);
}
