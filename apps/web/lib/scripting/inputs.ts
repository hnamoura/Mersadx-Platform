import { parse } from "./mersadscript/parser";
import type { ScriptInputDef } from "@/lib/store";
import type { ScriptLanguage } from "./engine";

export function parseScriptInputDefs(
  language: ScriptLanguage,
  source: string
): ScriptInputDef[] {
  if (language === "mersadscript") {
    try {
      const def = parse(source);
      return def.inputs.map((inp) => ({
        key: inp.key,
        label: inp.label,
        default: inp.default,
        min: inp.min,
        max: inp.max,
        kind: inp.kind,
        options: inp.options,
        group: inp.group,
        pointPrice: inp.pointPrice,
      }));
    } catch {
      return [];
    }
  }

  // Parse `ctx.inputs.<key> ?? <default>` or `ctx.inputs.<key> || <default>` in Pro JS
  const seen = new Map<string, ScriptInputDef>();
  const re = /ctx\.inputs\.([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*(?:\?\?|\|\|)\s*([0-9.+-]+|"[^"]*"|'[^']*'|true|false))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const key = m[1];
    if (seen.has(key)) continue;
    const raw = m[2]?.trim();
    let defVal: number | string | boolean = 14;
    if (raw !== undefined) {
      if (raw === "true") defVal = true;
      else if (raw === "false") defVal = false;
      else if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
        defVal = raw.slice(1, -1);
      } else if (!Number.isNaN(Number(raw))) {
        defVal = Number(raw);
      }
    }
    seen.set(key, { key, label: key, default: defVal });
  }
  return Array.from(seen.values());
}

export function resolveScriptInputValues(
  defs: ScriptInputDef[],
  overrides: Record<string, number | string | boolean> = {}
): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {};
  for (const d of defs) {
    out[d.key] = overrides[d.key] ?? d.default;
    if (d.kind === "point") {
      const priceKey = `${d.key}_price`;
      const priceVal = overrides[priceKey] ?? d.pointPrice;
      if (priceVal !== undefined) {
        out[priceKey] = priceVal;
      }
    }
  }
  return out;
}

export interface ScriptAttribution {
  credit?: string;
  sourceUrl?: string;
}

export function extractScriptCredit(source: string): ScriptAttribution {
  if (!source?.trim()) return {};
  let credit: string | undefined;
  let rawSource: string | undefined;
  try {
    const def = parse(source);
    credit = def.info?.credit?.trim() || undefined;
    rawSource = def.info?.source?.trim() || undefined;
  } catch {
    const cMatch = /^\s*info\s+credit\s+"([^"]+)"/im.exec(source);
    const sMatch = /^\s*info\s+source\s+"([^"]+)"/im.exec(source);
    credit = cMatch?.[1]?.trim() || undefined;
    rawSource = sMatch?.[1]?.trim() || undefined;
  }
  let sourceUrl: string | undefined;
  if (rawSource && rawSource.toLowerCase().startsWith("https://")) {
    try {
      const parsed = new URL(rawSource);
      if (parsed.protocol === "https:") {
        sourceUrl = parsed.toString();
      }
    } catch {
      sourceUrl = undefined;
    }
  }
  return { ...(credit ? { credit } : {}), ...(sourceUrl ? { sourceUrl } : {}) };
}
