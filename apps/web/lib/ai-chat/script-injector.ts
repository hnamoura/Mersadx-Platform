"use client";

import { check } from "@/lib/scripting/mersadscript/check";
import type { MersadScriptDiagnostic } from "@/lib/scripting/mersadscript/errors";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { autoRepairMersadScript } from "@/lib/scripting/script-auto-repair";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { useUIStore } from "@/lib/stores/ui-store";
import {
  isChartPathname,
  registerActionExecutor,
  resolveCurrentRoute,
} from "@/lib/ai-chat/action-bus";
import type {
  ActionExecutionContext,
  ActionExecutorResult,
  ChatAction,
  ScriptPayload,
} from "@/lib/ai-chat/types";

export const SCRIPT_INJECT_EVENT = "mersadx:ai-script-inject";
export const MAX_SILENT_REPAIR_ATTEMPTS = 2;

export interface ScriptInjectEventDetail {
  title: string;
  language: "mersadscript" | "js_wasm";
  code: string;
  overlay: boolean;
  autoRun: boolean;
  autoAddToChart: boolean;
}

export type ScriptRepairTransportFn = (params: {
  code: string;
  errorMessage: string;
  language: "mersadscript" | "js_wasm";
  attempt: 1 | 2;
  locale: "ar" | "en";
  symbol?: string;
  timeframe?: string;
}) => Promise<string | null>;

export interface MersadScriptValidationResult {
  ok: boolean;
  errors: MersadScriptDiagnostic[];
  message: string;
}

export interface ScriptInjectionResult {
  ok: boolean;
  code: string;
  language: "mersadscript" | "js_wasm";
  repairsApplied: number;
  repairAttempts: number;
  errors: string[];
}

let defaultRepairTransport: ScriptRepairTransportFn | null = null;

export function registerScriptRepairTransport(
  fn: ScriptRepairTransportFn | null
): void {
  defaultRepairTransport = fn;
}

/**
 * Synchronously parse + type-check MersadScript code locally.
 */
export function validateMersadScript(code: string): MersadScriptValidationResult {
  try {
    const ast = parse(code);
    const diags = check(ast);
    const errors = diags.filter((d) => d.severity === "error");
    if (errors.length === 0) {
      return { ok: true, errors: [], message: "" };
    }
    const message = errors
      .slice(0, 6)
      .map((e) => `L${e.line}:${e.col} [${e.code}] ${e.en}`)
      .join("\n");
    return { ok: false, errors, message };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : String(err || "Parse error");
    const synthetic: MersadScriptDiagnostic = {
      code: "parse_error",
      line: 1,
      col: 1,
      en: msg,
      ar: msg,
      severity: "error",
    };
    return { ok: false, errors: [synthetic], message: msg };
  }
}

export interface InjectScriptOptions {
  locale?: "ar" | "en";
  repairFn?: ScriptRepairTransportFn | null;
  skipOpen?: boolean;
}

/**
 * Validate, deterministically auto-repair, silently self-heal (hard-capped at
 * 2 retries via `mode: "script_repair"`), open `ScriptEditor`, and dispatch
 * `mersadx:ai-script-inject`.
 */
export async function injectScriptPayload(
  payload: ScriptPayload,
  options: InjectScriptOptions = {}
): Promise<ScriptInjectionResult> {
  const language =
    payload.language === "js_wasm" ? "js_wasm" : "mersadscript";
  const locale = options.locale ?? "en";
  const repairFn =
    options.repairFn !== undefined ? options.repairFn : defaultRepairTransport;

  let code = String(payload.code ?? "").trim();
  let repairsApplied = 0;
  let repairAttempts = 0;
  let errors: string[] = [];

  if (language === "mersadscript") {
    let validation = validateMersadScript(code);

    if (!validation.ok) {
      // Step 1: Deterministic local auto-repair (preserves :=, #, keep/let)
      const localFix = autoRepairMersadScript(
        code,
        validation.message,
        "mersadscript"
      );
      if (localFix.changed) {
        code = localFix.repairedCode;
        repairsApplied += localFix.fixesApplied.length;
        validation = validateMersadScript(code);
      }
    }

    // Step 2: Up to 2 silent LLM self-heal retries (hard-capped at MAX_SILENT_REPAIR_ATTEMPTS)
    if (!validation.ok && repairFn) {
      const market = useMarketStore.getState();
      for (
        let attempt = 1;
        attempt <= MAX_SILENT_REPAIR_ATTEMPTS && !validation.ok;
        attempt++
      ) {
        repairAttempts += 1;
        try {
          const repaired = await repairFn({
            code,
            errorMessage: validation.message,
            language: "mersadscript",
            attempt: attempt as 1 | 2,
            locale,
            symbol: market.symbol,
            timeframe: market.timeframe,
          });
          if (!repaired || !repaired.trim()) continue;
          code = repaired.trim();
          validation = validateMersadScript(code);
          if (!validation.ok) {
            const localFix = autoRepairMersadScript(
              code,
              validation.message,
              "mersadscript"
            );
            if (localFix.changed) {
              code = localFix.repairedCode;
              repairsApplied += localFix.fixesApplied.length;
              validation = validateMersadScript(code);
            }
          }
        } catch {
          // Swallow transient repair error and let loop cap cleanly
        }
      }
    }

    if (!validation.ok) {
      errors = validation.errors.map((e) => `L${e.line}:${e.col} ${e.en}`);
    }
  }

  const detail: ScriptInjectEventDetail = {
    title: payload.title || "AI Script",
    language,
    code,
    overlay: payload.overlay !== false,
    autoRun: payload.auto_run !== false,
    autoAddToChart: payload.auto_add_to_chart !== false,
  };

  // Queue first so dynamically-mounted ScriptEditor always consumes it even if
  // the CustomEvent fires before the chunk/component finishes mounting.
  useAIChatStore.getState().setPendingScriptInjection(detail);

  if (!options.skipOpen) {
    useUIStore.getState().setScriptEditorOpen(true);
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<ScriptInjectEventDetail>(SCRIPT_INJECT_EVENT, { detail })
    );
  }

  return {
    ok: errors.length === 0,
    code,
    language,
    repairsApplied,
    repairAttempts,
    errors,
  };
}

async function executeOpenScriptEditorAction(
  action: ChatAction,
  context: ActionExecutionContext
): Promise<ActionExecutorResult> {
  const onChart = isChartPathname(resolveCurrentRoute(context.currentRoute));
  const code = typeof action.params.code === "string" ? action.params.code : "";
  if (!code.trim()) {
    useUIStore.getState().setScriptEditorOpen(true);
    if (!onChart) {
      context.navigate("/chart");
    }
    return {
      ok: true,
      messageAr: "تم فتح محرر السكربت.",
      messageEn: "Opened Script Editor.",
    };
  }

  const language: "mersadscript" | "js_wasm" =
    action.params.language === "js_wasm" ? "js_wasm" : "mersadscript";
  const res = await injectScriptPayload(
    {
      title: String(action.params.title ?? "AI Script"),
      language,
      code,
      overlay: action.params.overlay !== false,
      auto_run: action.params.auto_run !== false,
      auto_add_to_chart: action.params.auto_add_to_chart !== false,
    },
    { locale: context.locale }
  );

  if (!onChart) {
    context.navigate("/chart");
  }

  return {
    ok: res.ok,
    messageAr: res.ok
      ? "تم حقن السكربت وتشغيله في المحرر."
      : "تم فتح السكربت في المحرر مع وجود ملاحظات فحص.",
    messageEn: res.ok
      ? "Injected and ran the script in Script Editor."
      : "Opened the script in Script Editor with validation notes.",
  };
}

export function registerScriptExecutor(): () => void {
  return registerActionExecutor(
    "open_script_editor",
    executeOpenScriptEditorAction
  );
}
