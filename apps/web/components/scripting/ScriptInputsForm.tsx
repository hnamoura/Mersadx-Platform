"use client";

import * as React from "react";
import type { ScriptInputDef } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Crosshair } from "lucide-react";

interface ScriptInputsFormProps {
  defs: ScriptInputDef[];
  values: Record<string, number | string | boolean>;
  onChange: (patch: Record<string, number | string | boolean>) => void;
  compact?: boolean;
  onPickPoints?: () => void;
  onPickSinglePoint?: (pointKey: string) => void;
}

const NAMED_HEX_MAP: Record<string, string> = {
  blue: "#3b82f6",
  white: "#ffffff",
  ink: "#17161a",
  red: "#ef4444",
  green: "#22c55e",
  yellow: "#f59e0b",
  gray: "#94a3b8",
  sky: "#38bdf8",
  gold: "#fbbf24",
  sand: "#e2b979",
  rose: "#f43f5e",
  mint: "#34d399",
  violet: "#8b5cf6",
  cyan: "#06b6d4",
  orange: "#f97316",
};

function toHexColor(val: unknown): string {
  if (typeof val !== "string") return "#3b82f6";
  const t = val.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(t)) {
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  }
  if (/^#[0-9a-f]{6}$/i.test(t)) return t;
  if (/^#[0-9a-f]{8}$/i.test(t)) return t.slice(0, 7);
  return NAMED_HEX_MAP[t] ?? "#3b82f6";
}

function toUtcInputValue(ms: unknown): string {
  const num = Number(ms);
  if (!Number.isFinite(num) || num <= 0) return "";
  try {
    return new Date(num).toISOString().slice(0, 16);
  } catch {
    return "";
  }
}

export const ScriptInputsForm: React.FC<ScriptInputsFormProps> = ({
  defs,
  values,
  onChange,
  compact = false,
  onPickPoints,
  onPickSinglePoint,
}) => {
  const { tx } = useLocale();
  if (defs.length === 0) return null;

  const renderControl = (inp: ScriptInputDef) => {
    const curVal = values[inp.key] ?? inp.default;
    const isBool = inp.kind === "bool" || typeof inp.default === "boolean";
    const isOptions =
      inp.kind === "options" || (Array.isArray(inp.options) && inp.options.length > 0);
    const isColor = inp.kind === "color";
    const isSymbol = inp.kind === "symbol";
    const isTime = inp.kind === "time";
    const isPoint = inp.kind === "point";
    const isNumber = inp.kind === "number" || (!inp.kind && typeof inp.default === "number");

    if (isBool) {
      return (
        <label className="flex items-center gap-1.5 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(curVal)}
            onChange={(e) => onChange({ [inp.key]: e.target.checked })}
          />
          {!compact && (
            <span>{Boolean(curVal) ? tx("مفعّل", "Enabled") : tx("معطّل", "Disabled")}</span>
          )}
        </label>
      );
    }

    if (isOptions) {
      const opts = inp.options ?? [];
      const isIndexed = typeof inp.default === "number";
      const selectedVal = isIndexed
        ? String(Number.isFinite(Number(curVal)) ? Math.trunc(Number(curVal)) : 0)
        : String(curVal ?? opts[0] ?? "");
      return (
        <select
          value={selectedVal}
          onChange={(e) =>
            onChange({ [inp.key]: isIndexed ? Number(e.target.value) : e.target.value })
          }
          className={`${compact ? "w-28 py-0.5 px-1.5 text-xs" : "w-full min-h-10 sm:min-h-0 py-1.5 px-2 text-sm"} rounded border border-border bg-surface text-text outline-none focus:border-accent`}
        >
          {opts.map((opt, idx) => (
            <option key={`${opt}-${idx}`} value={isIndexed ? String(idx) : opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (isColor) {
      const hex = toHexColor(curVal);
      return (
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={hex}
            onChange={(e) => onChange({ [inp.key]: e.target.value })}
            className="w-7 h-6 p-0 border border-border rounded bg-transparent cursor-pointer"
          />
          <input
            type="text"
            dir="ltr"
            value={String(curVal)}
            onChange={(e) => onChange({ [inp.key]: e.target.value })}
            className={`${compact ? "w-20 py-0.5 px-1.5 text-xs" : "flex-1 py-1 px-2 text-xs"} font-mono rounded border border-border bg-surface text-text outline-none focus:border-accent`}
          />
        </div>
      );
    }

    if (isTime) {
      const isoVal = toUtcInputValue(curVal);
      return (
        <input
          type="datetime-local"
          dir="ltr"
          value={isoVal}
          onChange={(e) => {
            const raw = e.target.value;
            if (!raw) {
              onChange({ [inp.key]: 0 });
              return;
            }
            const isoNormalized = /T\d{2}:\d{2}:\d{2}/.test(raw) ? `${raw}Z` : `${raw}:00Z`;
            const parsed = Date.parse(isoNormalized);
            if (Number.isFinite(parsed)) onChange({ [inp.key]: parsed });
          }}
          className={`${compact ? "py-0.5 px-1.5 text-xs" : "w-full py-1.5 px-2 text-xs"} font-mono rounded border border-border bg-surface text-text outline-none focus:border-accent`}
        />
      );
    }

    if (isPoint) {
      const tsNum = Number(curVal);
      const pxVal = values[`${inp.key}_price`] ?? inp.pointPrice ?? 0;
      const dateStr =
        Number.isFinite(tsNum) && tsNum > 0
          ? new Date(tsNum).toISOString().replace("T", " ").slice(0, 16)
          : tx("غير محدد", "Unset");
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border font-mono text-xs text-muted">
            {dateStr}
          </span>
          <input
            type="number"
            step="any"
            value={Number.isFinite(Number(pxVal)) ? Number(pxVal) : 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) onChange({ [`${inp.key}_price`]: n });
            }}
            placeholder={tx("السعر", "Price")}
            className="w-24 px-1.5 py-0.5 rounded border border-border bg-surface font-mono text-xs text-text outline-none focus:border-accent"
          />
          {(onPickSinglePoint || onPickPoints) && (
            <button
              type="button"
              onClick={() => (onPickSinglePoint ? onPickSinglePoint(inp.key) : onPickPoints?.())}
              className="inline-flex items-center gap-1 min-h-7 px-2 py-0.5 rounded border border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 text-xs"
              title={tx("اختيار النقطة من الشارت", "Pick point on chart")}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{tx("الشارت", "Chart")}</span>
            </button>
          )}
        </div>
      );
    }

    if (isSymbol) {
      return (
        <input
          type="text"
          dir="ltr"
          value={String(curVal)}
          onChange={(e) => onChange({ [inp.key]: e.target.value.toUpperCase() })}
          placeholder="BTCUSDT"
          className={`${compact ? "w-28 py-0.5 px-1.5 text-xs" : "w-full min-h-10 sm:min-h-0 py-1.5 px-2 text-sm"} font-mono uppercase rounded border border-border bg-surface text-text outline-none focus:border-accent`}
        />
      );
    }

    if (isNumber) {
      return (
        <input
          type="number"
          dir="ltr"
          min={inp.min}
          max={inp.max}
          step="any"
          value={Number(curVal)}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (!Number.isNaN(n)) {
              onChange({ [inp.key]: n });
            }
          }}
          className={`${compact ? "w-16 py-0.5 px-1.5 text-xs" : "w-full min-h-10 sm:min-h-0 py-1.5 px-2 text-sm"} font-mono rounded border border-border bg-surface text-text outline-none focus:border-accent`}
        />
      );
    }

    return (
      <input
        type="text"
        value={String(curVal)}
        onChange={(e) => onChange({ [inp.key]: e.target.value })}
        className={`${compact ? "w-24 py-0.5 px-1.5 text-xs" : "w-full min-h-10 sm:min-h-0 py-1.5 px-2 text-sm"} rounded border border-border bg-surface text-text outline-none focus:border-accent`}
      />
    );
  };

  if (compact) {
    let lastGroup: string | undefined;
    return (
      <div className="flex flex-wrap items-center gap-3">
        {defs.map((inp) => {
          const showGroup = inp.group && inp.group !== lastGroup;
          if (inp.group) lastGroup = inp.group;
          return (
            <React.Fragment key={inp.key}>
              {showGroup && (
                <span
                  dir="auto"
                  className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-xs font-semibold"
                >
                  {inp.group}
                </span>
              )}
              <div className="flex items-center gap-1.5 text-text">
                <span dir="auto" className="text-muted text-xs">{inp.label}</span>
                {renderControl(inp)}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    );
  }

  let lastGroup: string | undefined;
  return (
    <div className="space-y-3">
      {defs.map((inp) => {
        const showGroup = inp.group && inp.group !== lastGroup;
        if (inp.group) lastGroup = inp.group;
        return (
          <React.Fragment key={inp.key}>
            {showGroup && (
              <div className="pt-2 border-t border-border/60 text-xs font-semibold text-accent">
                {inp.group}
              </div>
            )}
            <div>
              <label className="block text-xs text-text mb-1">{inp.label}</label>
              {renderControl(inp)}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};
