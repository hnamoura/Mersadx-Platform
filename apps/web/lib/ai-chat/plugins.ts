"use client";

let initialized = false;

/**
 * Bootstrap hook for Phase F AI Chat plugins.
 * Invoked once on client mount in GlobalAIChatMount.tsx so Slices F2 and F3
 * can register transports, action executors, and UI slots cleanly without
 * modifying F1 shell components.
 */
export function initAIChatPlugins(): void {
  if (initialized) return;
  initialized = true;
  // F2 / F3 register extensions here or via side-effect registration calls.
}
