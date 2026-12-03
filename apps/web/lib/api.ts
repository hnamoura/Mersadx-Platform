export const PRODUCTION_API_URL = "https://mersadx-api.onrender.com";

/**
 * Resolve the backend FastAPI base URL from NEXT_PUBLIC_API_URL with the
 * production Render API URL as fallback.
 */
export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  return (configured || PRODUCTION_API_URL).replace(/\/+$/, "");
}
