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
  }
  return out;
}
