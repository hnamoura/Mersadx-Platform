"use client";

import * as React from "react";
import { useToast } from "@/lib/toast";
import { useLocale } from "@/lib/locale";

export const ServiceWorkerRegistration: React.FC = () => {
  const { add: addToast } = useToast();
  const { tx } = useLocale();
  const notifiedRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    let active = true;

    const handleWaiting = (waitingWorker: ServiceWorker | null) => {
      if (!waitingWorker || notifiedRef.current) return;
      notifiedRef.current = true;
      addToast({
        title: tx("يتوفر تحديث جديد للتطبيق", "A new version of MersadX is ready"),
        description: tx("أعد تحميل الصفحة لتفعيل آخر التحسينات.", "Reload this tab to activate the latest update."),
        type: "info",
        duration: 8000,
      });
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        if (!active) return;
        if (reg.waiting && navigator.serviceWorker.controller) {
          handleWaiting(reg.waiting);
        }
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              handleWaiting(reg.waiting || installing);
            }
          });
        });
      })
      .catch(() => {
        // silent; PWA optional
      });

    return () => {
      active = false;
    };
  }, [addToast, tx]);

  return null;
};
