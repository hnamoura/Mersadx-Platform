import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export const PRODUCTION_API_URL = "https://mersadx-api.onrender.com";

/**
 * Resolve the backend FastAPI base URL from NEXT_PUBLIC_API_URL with the
 * production Render API URL as fallback.
 */
export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  return (configured || PRODUCTION_API_URL).replace(/\/+$/, "");
}

/**
 * Strictly validate an internal redirect target to block open redirects (e.g. //evil.com, https://...).
 */
export function validateNextPath(raw?: string | null, fallback = "/chart"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}

/**
 * Return the active Supabase JWT access token if signed in, or null cleanly.
 */
export async function getAuthAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const sb = getSupabaseClient();
  if (!sb) return null;
  try {
    const { data } = await sb.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Build optional Authorization headers for FastAPI requests using the active Supabase session.
 */
export async function getAuthFetchHeaders(
  extra?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const token = await getAuthAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}
