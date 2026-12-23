import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import * as React from "react";

let mockPathname = "/chart";
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

import {
  PwaInstallProvider,
  PWA_DISMISS_STORAGE_KEY,
  PWA_DISMISS_TTL_MS,
  detectIosSafari,
  isDismissalActive,
} from "@/lib/pwa-install";
import { PwaInstallBanner } from "@/components/pwa/PwaInstallBanner";
import { LocaleProvider } from "@/lib/locale";

function renderBanner() {
  return render(
    <LocaleProvider defaultLocale="en">
      <PwaInstallProvider>
        <PwaInstallBanner />
      </PwaInstallProvider>
    </LocaleProvider>
  );
}

describe("Phase A — G-21 Global PWA Install Prompt", () => {
  const originalUa = window.navigator.userAgent;

  beforeEach(() => {
    window.localStorage.clear();
    mockPathname = "/chart";
    Object.defineProperty(window.navigator, "userAgent", {
      value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(window.navigator, "userAgent", {
      value: originalUa,
      configurable: true,
    });
  });

  it("detects iOS Safari accurately and excludes Chrome/Firefox/Edge iOS", () => {
    expect(
      detectIosSafari(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
      )
    ).toBe(true);
    expect(
      detectIosSafari(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.0.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(false);
    expect(
      detectIosSafari(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(false);
    expect(
      detectIosSafari(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36"
      )
    ).toBe(false);
  });

  it("enforces the 14-day localStorage dismissal window", () => {
    const now = 1_700_000_000_000;
    expect(isDismissalActive(null, now)).toBe(false);
    expect(isDismissalActive(String(now - 5_000), now)).toBe(true);
    expect(isDismissalActive(String(now - PWA_DISMISS_TTL_MS - 1_000), now)).toBe(false);
  });

  it("captures beforeinstallprompt and calls event.prompt() on one-tap install", async () => {
    renderBanner();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const installEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
      platforms: string[];
    };
    installEvent.platforms = ["web"];
    installEvent.prompt = promptMock;
    installEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    await waitFor(() => {
      expect(screen.getByTestId("pwa-install-banner")).toBeTruthy();
    });
    expect(installEvent.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByTestId("pwa-install-cta"));
    await waitFor(() => {
      expect(promptMock).toHaveBeenCalledTimes(1);
    });
  });

  it("persists dismissal to localStorage and suppresses banner within 14 days", async () => {
    renderBanner();

    const installEvent = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
      platforms: string[];
    };
    installEvent.platforms = ["web"];
    installEvent.prompt = vi.fn().mockResolvedValue(undefined);
    installEvent.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    await waitFor(() => {
      expect(screen.getByTestId("pwa-install-banner")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("pwa-install-dismiss"));
    expect(screen.queryByTestId("pwa-install-banner")).toBeNull();
    expect(window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY)).toBeTruthy();
  });

  it("renders iOS Safari Add to Home Screen instructions modal", async () => {
    Object.defineProperty(window.navigator, "userAgent", {
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      configurable: true,
    });

    renderBanner();

    await waitFor(() => {
      expect(screen.getByTestId("pwa-ios-guide-trigger")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("pwa-ios-guide-trigger"));
    expect(screen.getByTestId("pwa-ios-guide-modal")).toBeTruthy();
    expect(screen.getByText(/Add MersadX to Home Screen/i)).toBeTruthy();
  });
});
