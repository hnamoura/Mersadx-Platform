"use client";

import * as React from "react";
import { X } from "lucide-react";
import { parseSymbolDescriptor } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";

interface PaneSymbolModalProps {
  paneIndex: number;
  value: string;
  onChange: (val: string) => void;
  onApply: (canonicalSymbol: string) => void;
  onClose: () => void;
}

export const PaneSymbolModal: React.FC<PaneSymbolModalProps> = ({
  paneIndex,
  value,
  onChange,
  onApply,
  onClose,
}) => {
  const { tx } = useLocale();

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const nextSym = parseSymbolDescriptor(value).canonical;
          if (nextSym) onApply(nextSym);
          onClose();
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs rounded-xl border border-border bg-surface p-4 shadow-2xl space-y-3 text-xs"
      >
        <div className="font-bold text-sm text-text">
          {tx(`تعيين رمز اللوحة ${paneIndex + 1}`, `Set Pane ${paneIndex + 1} Symbol`)}
        </div>
        <input
          type="text"
          autoFocus
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          placeholder="BTCUSDT, AAPL, GC=F, EURUSD=X"
          className="w-full h-9 px-3 rounded-lg border border-border bg-surface-2 font-mono text-text outline-none focus:border-accent"
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-text"
          >
            {tx("إلغاء", "Cancel")}
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover"
          >
            {tx("تطبيق", "Apply")}
          </button>
        </div>
      </form>
    </div>
  );
};

interface GoToDateModalProps {
  value: string;
  onChange: (val: string) => void;
  onJump: (timestampMs: number) => void;
  onClose: () => void;
}

export const GoToDateModal: React.FC<GoToDateModalProps> = ({
  value,
  onChange,
  onJump,
  onClose,
}) => {
  const { tx } = useLocale();

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const ts = Date.parse(`${value}T00:00:00Z`);
          if (Number.isFinite(ts)) onJump(ts);
          onClose();
        }}
        className="w-full max-w-xs rounded-xl border border-border bg-surface p-4 shadow-2xl space-y-3 text-xs"
      >
        <div className="flex items-center justify-between font-bold text-sm text-text">
          <span>{tx("الانتقال إلى تاريخ", "Go to Date")}</span>
          <button type="button" onClick={onClose} className="text-muted hover:text-text">
            <X className="w-4 h-4" />
          </button>
        </div>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded border border-border bg-surface-2 px-2.5 py-1.5 text-sm text-text font-mono outline-none focus:border-accent"
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-border bg-surface-2 text-muted hover:text-text"
          >
            {tx("إلغاء", "Cancel")}
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded bg-accent text-white font-medium hover:bg-accent-hover"
          >
            {tx("انتقال", "Jump")}
          </button>
        </div>
      </form>
    </div>
  );
};
