"use client";

import { parseSymbolDescriptor, stripSymbolWorkspaceTag } from "@mersadx/shared";
import { getApiBaseUrl } from "@/lib/api";

export interface LogoManifestPayload {
  updatedAt: number;
  tickers: Record<string, string>;
  ids: Record<string, string>;
}

export const LOGO_MANIFEST_STORAGE_KEY = "mersadx.logo_manifest.v1";
export const RUNTIME_LOGO_STORAGE_KEY = "mersadx.runtime_logos.v1";
const MANIFEST_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_RUNTIME_LOGOS = 500;

let _manifest: LogoManifestPayload | null = null;
let _manifestFetchedAt = 0;
let _manifestHydratedFromStorage = false;
let _inFlightPromise: Promise<LogoManifestPayload | null> | null = null;

const _runtimeLogos = new Map<string, string>();
let _runtimeHydratedFromStorage = false;

let _version = 0;
const _listeners = new Set<() => void>();

export function isSafeHttpsLogoUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function notifyListeners(): void {
  _version += 1;
  _listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Never allow one subscriber error to break others.
    }
  });
}

export function subscribeLogoManifest(listener: () => void): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

export function getLogoManifestVersion(): number {
  return _version;
}

export function getServerLogoManifestVersion(): number {
  return 0;
}

function hydrateManifestFromStorage(): void {
  if (_manifestHydratedFromStorage || typeof window === "undefined") return;
  _manifestHydratedFromStorage = true;
  try {
    const raw = window.localStorage.getItem(LOGO_MANIFEST_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<{
      storedAt: number;
      data: LogoManifestPayload;
    }>;
    const storedAt = typeof parsed?.storedAt === "number" ? parsed.storedAt : 0;
    const data = parsed?.data;
    if (
      data &&
      typeof data === "object" &&
      data.tickers &&
      typeof data.tickers === "object" &&
      Date.now() - storedAt < MANIFEST_TTL_MS
    ) {
      _manifest = {
        updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : storedAt,
        tickers: sanitizeRecord(data.tickers),
        ids: sanitizeRecord(data.ids ?? {}),
      };
      _manifestFetchedAt = storedAt;
    }
  } catch {
    // Ignore corrupt or blocked localStorage.
  }
}

function hydrateRuntimeFromStorage(): void {
  if (_runtimeHydratedFromStorage || typeof window === "undefined") return;
  _runtimeHydratedFromStorage = true;
  try {
    const raw = window.localStorage.getItem(RUNTIME_LOGO_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        if (isSafeHttpsLogoUrl(v) && _runtimeLogos.size < MAX_RUNTIME_LOGOS) {
          _runtimeLogos.set(k, v.trim());
        }
      }
    }
  } catch {
    // Ignore corrupt or blocked localStorage.
  }
}

function persistRuntimeToStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Array.from(_runtimeLogos.entries()).slice(-MAX_RUNTIME_LOGOS);
    const obj: Record<string, string> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    window.localStorage.setItem(RUNTIME_LOGO_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota errors.
  }
}

function sanitizeRecord(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isSafeHttpsLogoUrl(v)) {
      out[k] = v.trim();
    }
  }
  return out;
}

function buildRuntimeKeys(symbol: string): string[] {
  const untagged = stripSymbolWorkspaceTag(symbol).trim();
  if (!untagged) return [];
  const desc = parseSymbolDescriptor(untagged);
  const keys: string[] = [];
  const push = (k: string) => {
    if (k && !keys.includes(k)) keys.push(k);
  };
  if (desc.exchange === "GT") {
    push(`GT:${desc.symbolWithoutPrefix.toLowerCase()}`);
    push(untagged.toLowerCase());
    return keys;
  }
  if (desc.exchange === "CG" && desc.cgId) {
    push(`CG:${desc.cgId}`);
    push(desc.canonical.toLowerCase());
    return keys;
  }
  push(desc.canonical.toUpperCase());
  push(untagged.toUpperCase());
  return keys;
}

export function registerRuntimeLogoUrl(
  symbol: string,
  url: string | null | undefined
): void {
  if (!isSafeHttpsLogoUrl(url)) return;
  hydrateRuntimeFromStorage();
  const safeUrl = url.trim();
  const keys = buildRuntimeKeys(symbol);
  if (keys.length === 0) return;

  let changed = false;
  for (const key of keys) {
    if (_runtimeLogos.get(key) !== safeUrl) {
      _runtimeLogos.set(key, safeUrl);
      changed = true;
    }
  }
  if (!changed) return;

  while (_runtimeLogos.size > MAX_RUNTIME_LOGOS) {
    const oldestKey = _runtimeLogos.keys().next().value;
    if (oldestKey === undefined) break;
    _runtimeLogos.delete(oldestKey);
  }
  persistRuntimeToStorage();
  notifyListeners();
}

export function getRuntimeLogoUrl(symbol: string): string | null {
  hydrateRuntimeFromStorage();
  const keys = buildRuntimeKeys(symbol);
  for (const key of keys) {
    const hit = _runtimeLogos.get(key);
    if (hit && isSafeHttpsLogoUrl(hit)) return hit;
  }
  return null;
}

export function getManifestLogoUrl(symbol: string): string | null {
  hydrateManifestFromStorage();
  if (!_manifest) return null;
  const untagged = stripSymbolWorkspaceTag(symbol).trim();
  if (!untagged) return null;
  const desc = parseSymbolDescriptor(untagged);

  if (desc.exchange === "GT") {
    return null;
  }
  if (desc.exchange === "CG" && desc.cgId) {
    const idHit = _manifest.ids[desc.cgId];
    return isSafeHttpsLogoUrl(idHit) ? idHit : null;
  }

  // Handle dominance indices like BTC.D, ETH.D, SOL.D, USDT.D, USDC.D, BNB.D, XRP.D
  if (desc.iconTicker) {
    const tickerHit = _manifest.tickers[desc.iconTicker.toUpperCase()];
    if (isSafeHttpsLogoUrl(tickerHit)) return tickerHit;
  }

  return null;
}

export function ensureLogoManifestLoaded(): Promise<LogoManifestPayload | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  hydrateManifestFromStorage();
  hydrateRuntimeFromStorage();

  if (_manifest && Date.now() - _manifestFetchedAt < MANIFEST_TTL_MS) {
    return Promise.resolve(_manifest);
  }
  if (_inFlightPromise) return _inFlightPromise;

  const base = getApiBaseUrl();
  const url = `${base}/api/v1/market/logo-manifest`;

  _inFlightPromise = fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
  })
    .then(async (res) => {
      if (!res.ok) return _manifest;
      const raw = (await res.json()) as Partial<LogoManifestPayload>;
      const tickers = sanitizeRecord(raw?.tickers ?? {});
      const ids = sanitizeRecord(raw?.ids ?? {});
      if (Object.keys(tickers).length === 0 && Object.keys(ids).length === 0) {
        return _manifest;
      }
      const next: LogoManifestPayload = {
        updatedAt: typeof raw?.updatedAt === "number" ? raw.updatedAt : Date.now(),
        tickers,
        ids,
      };
      _manifest = next;
      _manifestFetchedAt = Date.now();
      try {
        window.localStorage.setItem(
          LOGO_MANIFEST_STORAGE_KEY,
          JSON.stringify({ storedAt: _manifestFetchedAt, data: next })
        );
      } catch {
        // Ignore quota / privacy mode errors.
      }
      notifyListeners();
      return next;
    })
    .catch(() => _manifest)
    .finally(() => {
      _inFlightPromise = null;
    });

  return _inFlightPromise;
}

export function resetLogoManifestForTests(): void {
  _manifest = null;
  _manifestFetchedAt = 0;
  _manifestHydratedFromStorage = false;
  _inFlightPromise = null;
  _runtimeLogos.clear();
  _runtimeHydratedFromStorage = false;
  _version = 0;
  _listeners.clear();
}
