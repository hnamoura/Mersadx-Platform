import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LocaleProvider } from "@/lib/locale";
import { SecurityMfaPanel } from "@/components/auth/SecurityMfaPanel";

const mockMfa = {
  listFactors: vi.fn(),
  enroll: vi.fn(),
  challengeAndVerify: vi.fn(),
  unenroll: vi.fn(),
};
const mockSignOut = vi.fn();

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => ({
    auth: {
      mfa: mockMfa,
      signOut: mockSignOut,
    },
  }),
}));

function renderPanel(locale: "ar" | "en" = "en") {
  return render(
    <LocaleProvider defaultLocale={locale}>
      <SecurityMfaPanel />
    </LocaleProvider>
  );
}

describe("SecurityMfaPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
    mockMfa.enroll.mockResolvedValue({
      data: {
        id: "factor-1",
        totp: {
          qr_code: "data:image/svg+xml;utf8,<svg></svg>",
          secret: "JBSWY3DPEHPK3PXP",
        },
      },
      error: null,
    });
    mockMfa.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
    mockMfa.unenroll.mockResolvedValue({ data: {}, error: null });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("enrolls TOTP factor, rejects short code, and verifies 6-digit code", async () => {
    renderPanel("en");
    expect(await screen.findByText("Disabled")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Enable 2FA" }));
    expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeTruthy();

    const input = screen.getByLabelText("6-digit verification code");
    fireEvent.change(input, { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByText("Enter a valid 6-digit code")).toBeTruthy();
    expect(mockMfa.challengeAndVerify).not.toHaveBeenCalled();

    mockMfa.listFactors.mockResolvedValue({
      data: { totp: [{ id: "factor-1", status: "verified", friendly_name: "MersadX" }] },
      error: null,
    });

    fireEvent.change(input, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));

    await waitFor(() => {
      expect(mockMfa.challengeAndVerify).toHaveBeenCalledWith({
        factorId: "factor-1",
        code: "654321",
      });
    });
    expect(await screen.findByText("Two-factor authentication (TOTP) enabled.")).toBeTruthy();
    expect(await screen.findByText("Enabled")).toBeTruthy();
  });

  it("normalizes Arabic-Indic digits during verification and renders Arabic UI", async () => {
    renderPanel("ar");
    expect(await screen.findByText("غير مفعّل")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "تفعيل 2FA" }));
    const input = await screen.findByLabelText("رمز التحقق من 6 أرقام");
    fireEvent.change(input, { target: { value: "١٢٣٤٥٦" } });
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));

    await waitFor(() => {
      expect(mockMfa.challengeAndVerify).toHaveBeenCalledWith({
        factorId: "factor-1",
        code: "123456",
      });
    });
  });

  it("disables an existing verified TOTP factor and signs out other devices", async () => {
    mockMfa.listFactors.mockResolvedValue({
      data: { totp: [{ id: "factor-9", status: "verified", friendly_name: "MersadX" }] },
      error: null,
    });

    renderPanel("en");
    expect(await screen.findByText("Enabled")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Disable 2FA" }));
    await waitFor(() => {
      expect(mockMfa.unenroll).toHaveBeenCalledWith({ factorId: "factor-9" });
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign Out Others" }));
    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledWith({ scope: "others" });
    });
    expect(await screen.findByText("Signed out of all other devices.")).toBeTruthy();
  });
});
