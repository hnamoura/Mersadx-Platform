import type { Alert } from "@/lib/store-types";
import { calcOrderSizing, type PaperOrderSide } from "@/lib/paper-trading";

export const TRADE_RELAY_COOLDOWNS_KEY = "mersadx.trade_relay.cooldowns.v1";
export const DEFAULT_PAPER_RELAY_COOLDOWN_SEC = 60;
export const MAX_WEBHOOK_PAYLOAD_BYTES = 8 * 1024;
const COOLDOWN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_COOLDOWN_ENTRIES = 200;

export const WEBHOOK_TEMPLATE_TOKENS = [
  "{{ticker}}",
  "{{close}}",
  "{{interval}}",
  "{{side}}",
  "{{time}}",
  "{{alert_name}}",
] as const;

export type WebhookTemplateToken = (typeof WEBHOOK_TEMPLATE_TOKENS)[number];

export const DEFAULT_WEBHOOK_PAYLOAD_TEMPLATE = JSON.stringify(
  {
    event: "mersadx_alert",
    ticker: "{{ticker}}",
    side: "{{side}}",
    price: "{{close}}",
    interval: "{{interval}}",
    time: "{{time}}",
    alert_name: "{{alert_name}}",
  },
  null,
  2
);

export interface WebhookTemplateContext {
  ticker: string;
  close: number;
  interval?: string;
  side?: string;
  time?: string;
  alert_name?: string;
}

export interface WebhookTemplateRenderResult {
  ok: boolean;
  raw: string;
  parsed?: Record<string, unknown>;
  byteLength?: number;
  error?: string;
}

const TOKEN_REGEX = /\{\{(ticker|close|interval|side|time|alert_name)\}\}/g;

function jsonEscapeInner(value: string): string {
  // JSON.stringify wraps in double quotes and escapes quotes, backslashes,
  // newlines, tabs, and control characters safely.
  return JSON.stringify(value).slice(1, -1);
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return Buffer.byteLength(text, "utf8");
}

/**
 * Substitute template placeholders using a JSON-string-aware scanner so quotes,
 * newlines, and control characters in dynamic values (e.g. alert names) can never
 * break JSON syntax or inject extra fields.
 */
function substituteTemplateJsonSafe(template: string, ctx: WebhookTemplateContext): string {
  const stringValues: Record<string, string> = {
    ticker: String(ctx.ticker ?? ""),
    interval: String(ctx.interval ?? ""),
    side: String(ctx.side ?? ""),
    time: String(ctx.time ?? ""),
    alert_name: String(ctx.alert_name ?? ""),
  };
  const closeFinite = typeof ctx.close === "number" && Number.isFinite(ctx.close);
  const closeNumStr = closeFinite ? String(ctx.close) : "null";

  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < template.length) {
    const ch = template[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        i += 1;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        escaped = true;
        i += 1;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        i += 1;
        continue;
      }
    } else if (ch === '"') {
      out += ch;
      inString = true;
      i += 1;
      continue;
    }

    if (ch === "{" && template[i + 1] === "{") {
      TOKEN_REGEX.lastIndex = i;
      const match = TOKEN_REGEX.exec(template);
      if (match && match.index === i) {
        const key = match[1];
        if (key === "close") {
          out += inString ? (closeFinite ? closeNumStr : "") : closeNumStr;
        } else {
          const val = stringValues[key] ?? "";
          out += inString ? jsonEscapeInner(val) : JSON.stringify(val);
        }
        i += match[0].length;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function renderWebhookPayloadTemplate(
  template: string,
  ctx: WebhookTemplateContext
): WebhookTemplateRenderResult {
  const trimmed = typeof template === "string" ? template.trim() : "";
  if (!trimmed) {
    return { ok: false, raw: "", error: "Webhook payload template is empty" };
  }

  const substituted = substituteTemplateJsonSafe(trimmed, ctx);

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(substituted);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON syntax";
    return { ok: false, raw: substituted, error: msg };
  }

  if (typeof parsedUnknown !== "object" || parsedUnknown === null || Array.isArray(parsedUnknown)) {
    return {
      ok: false,
      raw: substituted,
      error: "Webhook payload must be a JSON object ({ ... })",
    };
  }

  const parsed = parsedUnknown as Record<string, unknown>;
  const serialized = JSON.stringify(parsed);
  const byteLength = utf8ByteLength(serialized);
  if (byteLength > MAX_WEBHOOK_PAYLOAD_BYTES) {
    return {
      ok: false,
      raw: serialized,
      byteLength,
      error: `Payload exceeds ${MAX_WEBHOOK_PAYLOAD_BYTES} bytes limit (${byteLength} B)`,
    };
  }

  return {
    ok: true,
    raw: JSON.stringify(parsed, null, 2),
    parsed,
    byteLength,
  };
}

export function canExecutePaperRelay(
  alertId: string,
  nowMs: number,
  cooldownSec: number,
  lastExecMap: Map<string, number>
): boolean {
  if (!alertId || !Number.isFinite(nowMs)) return false;
  const safeCooldownSec =
    typeof cooldownSec === "number" && Number.isFinite(cooldownSec) && cooldownSec >= 0
      ? cooldownSec
      : DEFAULT_PAPER_RELAY_COOLDOWN_SEC;
  const lastExec = lastExecMap.get(alertId);
  if (typeof lastExec !== "number" || !Number.isFinite(lastExec)) {
    return true;
  }
  return nowMs - lastExec >= safeCooldownSec * 1000;
}

export function recordPaperRelayExecution(
  alertId: string,
  nowMs: number,
  lastExecMap: Map<string, number>
): void {
  if (!alertId || !Number.isFinite(nowMs)) return;
  lastExecMap.set(alertId, nowMs);
}

export function loadRelayCooldowns(storage?: Pick<Storage, "getItem"> | null): Map<string, number> {
  const map = new Map<string, number>();
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return map;
  try {
    const raw = target.getItem(TRADE_RELAY_COOLDOWNS_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return map;
    }
    const cutoff = Date.now() - COOLDOWN_TTL_MS;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === "string" && k && typeof v === "number" && Number.isFinite(v) && v >= cutoff) {
        map.set(k, v);
      }
    }
  } catch {
    // ignore corrupted storage or restricted browsing mode
  }
  return map;
}

export function saveRelayCooldowns(
  map: Map<string, number>,
  storage?: Pick<Storage, "setItem"> | null,
  nowMs: number = Date.now()
): void {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return;
  try {
    const cutoff = nowMs - COOLDOWN_TTL_MS;
    const entries = Array.from(map.entries())
      .filter(([k, v]) => Boolean(k) && Number.isFinite(v) && v >= cutoff)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_COOLDOWN_ENTRIES);
    const obj: Record<string, number> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    target.setItem(TRADE_RELAY_COOLDOWNS_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage quota errors
  }
}

export interface RelayPaperOrderParams {
  symbol: string;
  side: PaperOrderSide;
  orderType: "market";
  qty: number;
  entryPrice: number;
  marketPrice: number;
  sl?: number;
  tp?: number;
  note: string;
}

export function buildRelayPaperOrderParams(
  alert: Alert,
  triggerPrice: number,
  accountBalance: number
): RelayPaperOrderParams | null {
  const relay = alert.paperRelay;
  if (!relay?.enabled) return null;
  if (!Number.isFinite(accountBalance) || accountBalance <= 0) return null;
  if (!Number.isFinite(triggerPrice) || triggerPrice <= 0) return null;
  if (!alert.symbol || !alert.symbol.trim()) return null;

  const side: PaperOrderSide = relay.side === "sell" ? "sell" : "buy";

  // Validate optional SL/TP percentages strictly
  let sl: number | undefined;
  if (relay.slPct !== undefined) {
    if (!Number.isFinite(relay.slPct) || relay.slPct <= 0 || relay.slPct >= 100) {
      return null;
    }
    sl = side === "buy" ? triggerPrice * (1 - relay.slPct / 100) : triggerPrice * (1 + relay.slPct / 100);
    if (!Number.isFinite(sl) || sl <= 0) return null;
  }

  let tp: number | undefined;
  if (relay.tpPct !== undefined) {
    if (!Number.isFinite(relay.tpPct) || relay.tpPct <= 0 || relay.tpPct >= 1000) {
      return null;
    }
    tp = side === "buy" ? triggerPrice * (1 + relay.tpPct / 100) : triggerPrice * (1 - relay.tpPct / 100);
    if (!Number.isFinite(tp) || tp <= 0) return null;
  }

  // Validate sizing mode input strictly before delegating to calcOrderSizing
  if (relay.sizingMode === "fixed_qty") {
    if (typeof relay.qty !== "number" || !Number.isFinite(relay.qty) || relay.qty <= 0) {
      return null;
    }
  } else if (relay.sizingMode === "risk_pct") {
    if (
      typeof relay.riskPct !== "number" ||
      !Number.isFinite(relay.riskPct) ||
      relay.riskPct <= 0 ||
      relay.riskPct > 25
    ) {
      return null;
    }
  } else {
    return null;
  }

  const sizing = calcOrderSizing({
    balance: accountBalance,
    entryPrice: triggerPrice,
    sl,
    tp,
    side,
    sizingMode: relay.sizingMode,
    riskPct: relay.riskPct,
    fixedQty: relay.qty,
  });

  if (!sizing.valid || !Number.isFinite(sizing.qty) || sizing.qty <= 0) {
    return null;
  }

  return {
    symbol: alert.symbol.trim().toUpperCase(),
    side,
    orderType: "market",
    qty: sizing.qty,
    entryPrice: triggerPrice,
    marketPrice: triggerPrice,
    ...(sl !== undefined ? { sl } : {}),
    ...(tp !== undefined ? { tp } : {}),
    note: `Auto relay from alert ${alert.id}`,
  };
}
