"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { usePwaInstall } from "@/lib/pwa-install";

export const PwaInstallBanner: React.FC = () => {
  const pathname = usePathname();
  const { tx, dir } = useLocale();
  const {
    canPromptInstall,
    isIosSafari,
    isInstalled,
    dismissed,
    iosGuideOpen,
    setIosGuideOpen,
    promptInstall,
    dismissBanner,
  } = usePwaInstall();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const showFloatingBanner =
    pathname !== "/app" &&
    !isInstalled &&
    !dismissed &&
    (canPromptInstall || isIosSafari);

  return (
    <>
      {showFloatingBanner && (
        <aside
          dir={dir}
          data-testid="pwa-install-banner"
          aria-label={tx("تثبيت تطبيق مرصاد X", "Install MersadX App")}
          className="fixed bottom-16 md:bottom-4 end-4 z-[80] max-w-xs sm:max-w-sm rounded-2xl glass-floating p-3.5 shadow-2xl border border-border/80 flex items-center gap-3"
        >
          <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-xs font-bold text-text truncate">
              {tx("ثبّت تطبيق مرصاد X", "Install MersadX App")}
            </div>
            <p className="text-[11px] text-muted leading-snug">
              {isIosSafari && !canPromptInstall
                ? tx(
                    "وصول أسرع بملء الشاشة على iOS عبر Safari",
                    "Faster full-screen launch on iOS Safari"
                  )
                : tx(
                    "تجربة مستقلة بملء الشاشة وتنبيهات فورية",
                    "Full-screen standalone window with fast launch"
                  )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canPromptInstall ? (
              <button
                type="button"
                data-testid="pwa-install-cta"
                onClick={() => void promptInstall()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx("تثبيت التطبيق", "Install App")}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="pwa-ios-guide-trigger"
                onClick={() => setIosGuideOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
              >
                <Share className="w-3.5 h-3.5" />
                <span>{tx("تثبيت على iOS", "Add to Home Screen")}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="pwa-install-dismiss"
              onClick={dismissBanner}
              aria-label={tx("إغلاق إشعار التثبيت", "Dismiss install prompt")}
              className="w-7 h-7 rounded-lg glass-chip flex items-center justify-center text-muted hover:text-text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </aside>
      )}

      {iosGuideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tx("تثبيت مرصاد X على iOS", "Install MersadX on iOS")}
          data-testid="pwa-ios-guide-modal"
          className="fixed inset-0 z-[110] bg-black/55 flex items-end sm:items-center justify-center p-4"
          onClick={() => setIosGuideOpen(false)}
        >
          <div
            dir={dir}
            className="w-full max-w-sm rounded-2xl glass-floating p-5 space-y-4 border border-border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-text">
                {tx("إضافة مرصاد X إلى الشاشة الرئيسية", "Add MersadX to Home Screen")}
              </h3>
              <button
                type="button"
                onClick={() => setIosGuideOpen(false)}
                aria-label={tx("إغلاق", "Close")}
                className="w-7 h-7 rounded-lg glass-chip flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <ol className="space-y-3 text-xs text-text">
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-accent/15 text-accent font-mono font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="leading-relaxed">
                  {tx("اضغط زر المشاركة", "Tap the")} <Share className="inline w-3.5 h-3.5 text-accent mx-0.5" />{" "}
                  {tx("في أسفل متصفح Safari.", "Share button in Safari.")}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-accent/15 text-accent font-mono font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="leading-relaxed">
                  {tx("مرر للأسفل واختر", "Scroll and select")}{" "}
                  <PlusSquare className="inline w-3.5 h-3.5 text-accent mx-0.5" />{" "}
                  <strong>{tx("«إضافة إلى الشاشة الرئيسية»", "“Add to Home Screen”")}</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-accent/15 text-accent font-mono font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span className="leading-relaxed">
                  {tx(
                    "اضغط «إضافة» أعلى الشاشة لتشغيل مرصاد X كتطبيق مستقل.",
                    "Tap “Add” in the top corner to launch MersadX standalone."
                  )}
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="w-full py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
            >
              {tx("فهمت", "Got it")}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
