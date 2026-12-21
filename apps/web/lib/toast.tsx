"use client";

import * as React from "react";
import { X } from "lucide-react";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  title: string;
  description?: string;
  type: "info" | "success" | "warning" | "error";
  duration?: number;
  action?: ToastAction;
}

interface ToastState {
  toasts: Toast[];
  add: (toast: Omit<Toast, "id">) => void;
  remove: (id: string) => void;
}

const ToastContext = React.createContext<ToastState | null>(null);

let toastSeq = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  const add = React.useCallback((toast: Omit<Toast, "id">) => {
    toastSeq += 1;
    const id = `toast-${Date.now()}-${toastSeq}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    if (toast.duration !== 0) {
      const ms = toast.duration ?? 5000;
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, ms);
    }
  }, []);

  const remove = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, add, remove }}>
      {children}
      <ToastContainer />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

function ToastContainer() {
  const { toasts, remove } = useToast();
  return (
    <div className="fixed bottom-12 end-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-lg glass-floating text-sm min-w-[300px] text-text border ${
            t.type === "success"
              ? "border-up/60 [&>div:first-child]:text-up"
              : t.type === "warning"
                ? "border-amber-500/60 [&>div:first-child]:text-amber-500"
                : t.type === "error"
                  ? "border-down/60 [&>div:first-child]:text-down"
                  : "border-accent/60 [&>div:first-child]:text-accent"
          }`}
        >
          <div className="w-5 h-5 shrink-0">
            {t.type === "success" && <Circle className="w-5 h-5 fill-current" />}
            {t.type === "warning" && <AlertTriangle className="w-5 h-5 fill-current" />}
            {t.type === "error" && <AlertCircle className="w-5 h-5 fill-current" />}
            {t.type === "info" && <Info className="w-5 h-5 fill-current" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-medium">{t.title}</div>
            {t.description && <div className="text-xs text-muted">{t.description}</div>}
          </div>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action?.onClick();
                remove(t.id);
              }}
              className="px-2.5 py-1 rounded-md border border-accent/45 bg-accent/15 text-accent text-xs font-semibold hover:bg-accent/25 transition-colors shrink-0"
            >
              {t.action.label}
            </button>
          )}
          <button
            onClick={() => remove(t.id)}
            className="ms-1 w-5 h-5 rounded hover:bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
            aria-label="Dismiss"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

function Circle(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
    </svg>
  );
}

function AlertTriangle(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0" />
    </svg>
  );
}

function AlertCircle(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}

function Info(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20" />
      <path d="M12 12a1 1 0 1 0 0-2" />
    </svg>
  );
}
