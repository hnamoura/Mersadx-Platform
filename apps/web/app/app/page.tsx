"use client";

import * as React from "react";
import Link from "next/link";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { Smartphone, Monitor, Download, Zap, Keyboard, Wifi } from "lucide-react";

export default function AppInstallPage() {
  const { tx } = useLocale();
  const [deferredPrompt, setDeferredPrompt] = React.useState<any>(null);
  const [installed, setInstalled] = React.useState(false);

  React.useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col selection:bg-accent/30">
      <MarketingNav activePath="/app" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8 flex-1 w-full">
        <section className="rounded-2xl liquid-panel p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/15 border border-accent/30 text-accent text-xs font-mono">
              <Smartphone className="w-3.5 h-3.5" />
              <span>PWA · Windows · macOS · iOS · Android</span>
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              {tx("تطبيق مرصاد X لسطح المكتب والجوال", "MersadX Desktop & Mobile App")}
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              {tx(
                "ثبّت المنصة كتطبيق مستقل كامل الشاشة مع تحديثات فورية، اختصارات لوحة المفاتيح، وتنبيهات الدفع بدون إطار المتصفح.",
                "Install MersadX as a distraction-free standalone application with native launch shortcuts, instant cached static shell, and full-screen charting."
              )}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              {deferredPrompt ? (
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{tx("تثبيت التطبيق الآن", "Install App Now")}</span>
                </button>
              ) : installed ? (
                <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-up/15 border border-up/30 text-up text-sm font-semibold">
                  ✓ {tx("التطبيق مثبّت بالفعل", "Already Installed")}
                </span>
              ) : (
                <Link
                  href="/chart"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors"
                >
                  <Monitor className="w-4 h-4" />
                  <span>{tx("فتح الشارت كامل الشاشة", "Launch Chart Terminal")}</span>
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs shrink-0">
            <div className="p-4 rounded-2xl liquid-card space-y-1.5">
              <div className="font-bold text-text">Windows / macOS</div>
              <p className="text-muted leading-relaxed">
                {tx(
                  "من Chrome أو Edge اضغط أيقونة «تثبيت» في شريط العنوان.",
                  "In Chrome/Edge click the Install icon in the address bar."
                )}
              </p>
            </div>
            <div className="p-4 rounded-2xl liquid-card space-y-1.5">
              <div className="font-bold text-text">iOS Safari / Android</div>
              <p className="text-muted leading-relaxed">
                {tx(
                  "اضغط مشاركة ⬆ ثم «إضافة إلى الشاشة الرئيسية».",
                  "Tap Share / Menu then 'Add to Home Screen'."
                )}
              </p>
            </div>
          </div>
        </section>

        <section className="grid sm:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <Zap className="w-5 h-5 text-accent" />
            <h3 className="font-bold">{tx("سرعة استجابة فائقة", "Native App Window")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "واجهة بدون أشرطة تبويب متصفح تعطي الشارت أقصى مساحة عرض على الشاشات الصغيرة والكبيرة.",
                "Frameless standalone window maximizes vertical chart height for multi-pane layouts."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <Keyboard className="w-5 h-5 text-up" />
            <h3 className="font-bold">{tx("35+ اختصار تداول سريع", "Full Pro Shortcuts")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "Alt+T للاتجاه، Alt+H للخط الأفقي، Shift+Ctrl+Z للتراجع، وكتابة الإطار مباشرة.",
                "Alt+T Trendline, Alt+H Horizontal, Alt+L Log Scale, Ctrl+K Symbol Switcher, and Just-Type TF."
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl liquid-card space-y-2">
            <Wifi className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold">{tx("تحديث فوري دائم", "Network-First Updates")}</h3>
            <p className="text-xs text-muted leading-relaxed">
              {tx(
                "عامل الخدمة المحدّث mersadx-v2 يجلب أحدث إصدار مباشرة دون تخزين صفحات قديمة.",
                "Service Worker v2 ensures fresh network-first UI deployments with automatic asset caching."
              )}
            </p>
          </div>
        </section>
      </main>

      <MobileNav />
    </div>
  );
}
