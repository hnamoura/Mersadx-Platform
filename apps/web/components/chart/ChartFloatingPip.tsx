"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ExternalLink, GripHorizontal, Minimize2, X } from "lucide-react";
import {
  formatAssetPrice,
  formatSignedPercent,
  stripSymbolWorkspaceTag,
  type TickerView,
} from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import { AssetIcon } from "@/components/ui/AssetIcon";

export const FLOATING_PIP_POS_KEY = "mersadx.floating_pip.pos.v1";
const PIP_MARGIN_PX = 8;
const DEFAULT_PIP_SIZE = { width: 256, height: 220 };

export interface PipPosition {
  x: number;
  y: number;
}

export function clampPipPosition(
  pos: PipPosition,
  cardSize: { width: number; height: number },
  viewport: { width: number; height: number }
): PipPosition {
  const safeW = Number.isFinite(cardSize.width) && cardSize.width > 0 ? cardSize.width : DEFAULT_PIP_SIZE.width;
  const safeH = Number.isFinite(cardSize.height) && cardSize.height > 0 ? cardSize.height : DEFAULT_PIP_SIZE.height;
  const safeVw = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1024;
  const safeVh = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 768;

  const maxX = Math.max(PIP_MARGIN_PX, safeVw - safeW - PIP_MARGIN_PX);
  const maxY = Math.max(PIP_MARGIN_PX, safeVh - safeH - PIP_MARGIN_PX);
  const x = Math.min(maxX, Math.max(PIP_MARGIN_PX, Number.isFinite(pos.x) ? pos.x : PIP_MARGIN_PX));
  const y = Math.min(maxY, Math.max(PIP_MARGIN_PX, Number.isFinite(pos.y) ? pos.y : PIP_MARGIN_PX));
  return { x: Math.round(x), y: Math.round(y) };
}

type DocumentPipApi = {
  requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
};

function getDocumentPipApi(): DocumentPipApi | null {
  if (typeof window === "undefined") return null;
  const api = (window as unknown as { documentPictureInPicture?: Partial<DocumentPipApi> })
    .documentPictureInPicture;
  if (api && typeof api.requestWindow === "function") {
    return api as DocumentPipApi;
  }
  return null;
}

export function isDocumentPipSupported(): boolean {
  return getDocumentPipApi() !== null;
}

export function syncThemeAttributesToPip(sourceDoc: Document, targetDoc: Document): void {
  const srcRoot = sourceDoc.documentElement;
  const tgtRoot = targetDoc.documentElement;
  const theme = srcRoot.getAttribute("data-theme");
  if (theme !== null) {
    tgtRoot.setAttribute("data-theme", theme);
  } else {
    tgtRoot.removeAttribute("data-theme");
  }
  const dir = srcRoot.getAttribute("dir");
  if (dir !== null) {
    tgtRoot.setAttribute("dir", dir);
  } else {
    tgtRoot.removeAttribute("dir");
  }
  const lang = srcRoot.getAttribute("lang");
  if (lang !== null) {
    tgtRoot.setAttribute("lang", lang);
  }
  tgtRoot.className = srcRoot.className;
}

export function syncStylesAndThemeToPipWindow(sourceDoc: Document, targetDoc: Document): void {
  syncThemeAttributesToPip(sourceDoc, targetDoc);

  const copiedHrefs = new Set<string>();
  const sheets = Array.from(sourceDoc.styleSheets ?? []);

  for (const sheet of sheets) {
    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        const styleEl = targetDoc.createElement("style");
        let cssText = "";
        for (const rule of Array.from(rules)) {
          cssText += `${rule.cssText}\n`;
        }
        styleEl.textContent = cssText;
        targetDoc.head.appendChild(styleEl);
        continue;
      }
    } catch {
      // Cross-origin stylesheets throw SecurityError on sheet.cssRules — clone <link> instead
    }

    if (sheet.href && !copiedHrefs.has(sheet.href)) {
      copiedHrefs.add(sheet.href);
      const linkEl = targetDoc.createElement("link");
      linkEl.rel = "stylesheet";
      linkEl.href = sheet.href;
      const owner = sheet.ownerNode as HTMLLinkElement | null;
      if (owner?.crossOrigin) {
        linkEl.crossOrigin = owner.crossOrigin;
      }
      targetDoc.head.appendChild(linkEl);
      continue;
    }

    const owner = sheet.ownerNode;
    if (owner && owner.nodeName === "STYLE" && owner.textContent) {
      const styleEl = targetDoc.createElement("style");
      styleEl.textContent = owner.textContent;
      targetDoc.head.appendChild(styleEl);
    }
  }
}

interface ChartFloatingPipProps {
  pipSymbols: string[];
  symbol: string;
  liveFloatPrice: number | null;
  allTickers: TickerView[];
  setSymbol: (sym: string) => void;
  addPipSymbol: (sym: string) => void;
  removePipSymbol: (sym: string) => void;
  onClose: () => void;
}

export const ChartFloatingPip: React.FC<ChartFloatingPipProps> = ({
  pipSymbols,
  symbol,
  liveFloatPrice,
  allTickers,
  setSymbol,
  addPipSymbol,
  removePipSymbol,
  onClose,
}) => {
  const { tx, dir } = useLocale();
  const [pipDraftSym, setPipDraftSym] = React.useState("");
  const [pipSupported, setPipSupported] = React.useState(false);
  const [pipWindow, setPipWindow] = React.useState<Window | null>(null);
  const [pipError, setPipError] = React.useState<string | null>(null);
  const [pos, setPos] = React.useState<PipPosition | null>(null);

  const cardRef = React.useRef<HTMLDivElement>(null);
  const pipWindowRef = React.useRef<Window | null>(null);
  const pageHideHandlerRef = React.useRef<(() => void) | null>(null);
  const posRef = React.useRef<PipPosition | null>(null);
  const dragCleanupRef = React.useRef<(() => void) | null>(null);
  posRef.current = pos;

  const getCardSize = React.useCallback(() => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { width: rect.width, height: rect.height };
    }
    return DEFAULT_PIP_SIZE;
  }, []);

  const persistPosition = React.useCallback((nextPos: PipPosition) => {
    try {
      window.localStorage.setItem(FLOATING_PIP_POS_KEY, JSON.stringify(nextPos));
    } catch {
      // ignore storage quota / privacy errors
    }
  }, []);

  const closeActivePipWindow = React.useCallback(() => {
    const activeWin = pipWindowRef.current;
    pipWindowRef.current = null;
    if (activeWin) {
      if (pageHideHandlerRef.current) {
        try {
          activeWin.removeEventListener("pagehide", pageHideHandlerRef.current);
        } catch {
          // ignore
        }
        pageHideHandlerRef.current = null;
      }
      if (!activeWin.closed) {
        try {
          activeWin.close();
        } catch {
          // ignore
        }
      }
    }
    setPipWindow(null);
  }, []);

  // SSR-safe feature detection, persisted position hydration, viewport resize clamping, and cleanup
  React.useEffect(() => {
    setPipSupported(isDocumentPipSupported());

    try {
      const raw = window.localStorage.getItem(FLOATING_PIP_POS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PipPosition>;
        if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
          const clamped = clampPipPosition(
            { x: parsed.x, y: parsed.y },
            getCardSize(),
            { width: window.innerWidth, height: window.innerHeight }
          );
          setPos(clamped);
        }
      }
    } catch {
      // ignore corrupt storage
    }

    const handleResize = () => {
      const current = posRef.current;
      if (!current) return;
      const clamped = clampPipPosition(
        current,
        getCardSize(),
        { width: window.innerWidth, height: window.innerHeight }
      );
      if (clamped.x !== current.x || clamped.y !== current.y) {
        setPos(clamped);
        persistPosition(clamped);
      }
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      closeActivePipWindow();
    };
  }, [closeActivePipWindow, getCardSize, persistPosition]);

  // Keep theme/dir/class synchronized while Document PiP window is open
  React.useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    syncThemeAttributesToPip(document, pipWindow.document);
    if (typeof MutationObserver === "undefined") return;
    const obs = new MutationObserver(() => {
      if (!pipWindow.closed) {
        syncThemeAttributesToPip(document, pipWindow.document);
      }
    });
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class", "dir", "lang"],
    });
    return () => obs.disconnect();
  }, [pipWindow]);

  const handlePopOut = async () => {
    const pipApi = getDocumentPipApi();
    if (!pipApi) return;
    setPipError(null);
    try {
      closeActivePipWindow();
      const win = await pipApi.requestWindow({ width: 290, height: 240 });
      syncStylesAndThemeToPipWindow(document, win.document);
      win.document.title = tx("مراقبة الأسعار الحية — MersadX", "Live Watch PiP — MersadX");
      win.document.body.style.margin = "0";
      win.document.body.style.padding = "8px";
      win.document.body.style.background = "var(--bg, #0b0e18)";
      win.document.body.style.color = "var(--text, #eef2f7)";

      const handlePageHide = () => {
        if (pipWindowRef.current === win) {
          pipWindowRef.current = null;
          pageHideHandlerRef.current = null;
          setPipWindow(null);
        }
      };
      pageHideHandlerRef.current = handlePageHide;
      win.addEventListener("pagehide", handlePageHide);

      pipWindowRef.current = win;
      setPipWindow(win);
    } catch {
      setPipError(
        tx("تعذر فتح النافذة العائمة الخارجية", "Unable to open floating PiP window")
      );
    }
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pipWindow && !pipWindow.closed) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, form")) return;

    const cardEl = cardRef.current;
    if (!cardEl) return;

    const rect = cardEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    const size = { width: rect.width || DEFAULT_PIP_SIZE.width, height: rect.height || DEFAULT_PIP_SIZE.height };

    dragCleanupRef.current?.();

    const onPointerMove = (moveEvent: PointerEvent) => {
      const next = clampPipPosition(
        { x: moveEvent.clientX - offsetX, y: moveEvent.clientY - offsetY },
        size,
        { width: window.innerWidth, height: window.innerHeight }
      );
      setPos(next);
    };

    const onPointerUp = () => {
      cleanup();
      if (posRef.current) {
        persistPosition(posRef.current);
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const renderCardContent = (inPipWindow: boolean) => (
    <>
      <div
        onPointerDown={inPipWindow ? undefined : handleHeaderPointerDown}
        className={`flex items-center justify-between gap-2 border-b border-border/70 pb-1.5 ${
          inPipWindow ? "" : "cursor-grab active:cursor-grabbing select-none"
        }`}
      >
        <div className="flex items-center gap-1 min-w-0">
          {!inPipWindow && <GripHorizontal className="w-3.5 h-3.5 text-muted shrink-0" aria-hidden="true" />}
          <span className="font-semibold text-text truncate">
            {tx("نافذة الأسعار العائمة", "Floating Price PiP")} ({pipSymbols.length}/5)
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!inPipWindow && pipSupported && (
            <button
              type="button"
              onClick={() => void handlePopOut()}
              className="text-muted hover:text-accent p-0.5 rounded transition-colors"
              title={tx("فتح في نافذة عائمة خارجية", "Pop out to floating window")}
              aria-label={tx("فتح في نافذة عائمة خارجية", "Pop out to floating window")}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {inPipWindow && (
            <button
              type="button"
              onClick={closeActivePipWindow}
              className="text-muted hover:text-accent p-0.5 rounded transition-colors"
              title={tx("إرجاع داخل الصفحة", "Dock back inside page")}
              aria-label={tx("إرجاع داخل الصفحة", "Dock back inside page")}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              closeActivePipWindow();
              onClose();
            }}
            className="text-muted hover:text-down p-0.5 rounded transition-colors"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {pipError && !inPipWindow && (
        <p className="text-[11px] text-amber-400 leading-snug">{pipError}</p>
      )}

      <div className="space-y-1">
        {pipSymbols.slice(0, 5).map((ps) => {
          const clean = stripSymbolWorkspaceTag(ps).toUpperCase();
          const ticker = allTickers.find((x) => x.symbol === ps || x.symbol === clean);
          const px = ps === symbol ? liveFloatPrice ?? ticker?.lastPrice : ticker?.lastPrice;
          const pct = ticker?.priceChangePercent;
          return (
            <div
              key={ps}
              className="flex items-center justify-between gap-2 px-1.5 py-1 rounded bg-surface-2/60 hover:bg-surface-2"
            >
              <button
                type="button"
                onClick={() => setSymbol(ps)}
                className="inline-flex items-center gap-1.5 font-mono font-semibold text-text hover:text-accent truncate text-start min-w-0"
              >
                <AssetIcon symbol={ps} size={16} />
                <span className="truncate">{clean}</span>
              </button>
              <div dir="ltr" className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                <span className="text-text font-semibold">
                  {typeof px === "number" ? formatAssetPrice(px, ps) : "--"}
                </span>
                {typeof pct === "number" && (
                  <span className={pct >= 0 ? "text-up" : "text-down"}>
                    {formatSignedPercent(pct)}
                  </span>
                )}
                {pipSymbols.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removePipSymbol(ps)}
                    className="text-muted hover:text-down"
                    aria-label={`Remove ${clean} from PiP`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {pipSymbols.length < 5 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pipDraftSym.trim()) return;
            addPipSymbol(pipDraftSym.trim().toUpperCase());
            setPipDraftSym("");
          }}
          className="flex items-center gap-1 pt-1"
        >
          <input
            type="text"
            value={pipDraftSym}
            onChange={(e) => setPipDraftSym(e.target.value.toUpperCase())}
            placeholder={tx("إضافة رمز (حتى 5)…", "Add symbol (up to 5)…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
          />
          <button type="submit" className="px-2 py-1 rounded bg-accent text-white text-xs">
            +
          </button>
        </form>
      )}
    </>
  );

  if (pipWindow && !pipWindow.closed) {
    return createPortal(
      <div
        data-testid="floating-pip-card"
        dir={dir}
        className="w-full rounded-xl border border-accent/45 glass-surface-elevated p-3 space-y-2 text-xs tabular-nums"
      >
        {renderCardContent(true)}
      </div>,
      pipWindow.document.body
    );
  }

  return (
    <div
      ref={cardRef}
      data-testid="floating-pip-card"
      dir={dir}
      style={pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto" } : undefined}
      className={`fixed z-50 w-64 rounded-xl border border-accent/45 glass-floating p-3 space-y-2 text-xs tabular-nums ${
        pos ? "" : "bottom-12 end-6"
      }`}
    >
      {renderCardContent(false)}
    </div>
  );
};
