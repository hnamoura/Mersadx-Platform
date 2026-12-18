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

export interface ScriptPackageInfo extends ScriptAttribution {
  version?: string;
  author?: string;
  description?: string;
  license?: string;
  homepage?: string;
  id?: string;
}

function sanitizeHttpsUrl(raw?: string): string | undefined {
  const val = raw?.trim();
  if (!val || !val.toLowerCase().startsWith("https://")) return undefined;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function extractScriptInfo(source: string): ScriptPackageInfo {
  if (!source?.trim()) return {};
  const raw: Record<string, string | undefined> = {};
  try {
    const def = parse(source);
    if (def.info) {
      for (const [k, v] of Object.entries(def.info)) {
        if (typeof v === "string" && v.trim()) raw[k] = v.trim();
      }
    }
  } catch {
    const infoLineRe = /^\s*(?:info|معلومة|معلومات)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+"([^"]+)"/gim;
    let m: RegExpExecArray | null;
    while ((m = infoLineRe.exec(source))) {
      const k = m[1].trim();
      const v = m[2].trim();
      if (k && v) raw[k] = v;
    }
  }

  const version = raw.version?.trim() || undefined;
  const author = raw.author?.trim() || undefined;
  const description = raw.description?.trim() || undefined;
  const license = raw.license?.trim() || undefined;
  const homepage = sanitizeHttpsUrl(raw.homepage);
  const id = raw.id?.trim() || undefined;
  const credit = raw.credit?.trim() || undefined;
  const sourceUrl = sanitizeHttpsUrl(raw.source);

  return {
    ...(version ? { version } : {}),
    ...(author ? { author } : {}),
    ...(description ? { description } : {}),
    ...(license ? { license } : {}),
    ...(homepage ? { homepage } : {}),
    ...(id ? { id } : {}),
    ...(credit ? { credit } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
  };
}

export function extractScriptCredit(source: string): ScriptAttribution {
  const info = extractScriptInfo(source);
  return {
    ...(info.credit ? { credit: info.credit } : {}),
    ...(info.sourceUrl ? { sourceUrl: info.sourceUrl } : {}),
  };
}
