"use client";

import * as React from "react";

export const ServiceWorkerRegistration: React.FC = () => {
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // silent; PWA optional
    });
  }, []);
  return null;
};
