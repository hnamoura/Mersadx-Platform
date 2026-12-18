"use client";

import * as React from "react";
import Link from "next/link";
import {
  Camera,
  Clock,
  Globe,
  Lock,
  LayoutDashboard,
  X,
  Upload,
  Trash2,
  ExternalLink,
  Unlock,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import { getSupabaseClient, type Script } from "@/lib/supabase";
import {
  captureChartCanvasThumbnail,
  getEditWindowStatus,
  loadScriptThumbnails,
  saveScriptThumbnail,
  removeScriptThumbnail,
} from "@/lib/store-bundles";

interface SellerDashboardModalProps {
  open: boolean;
  onClose: () => void;
  onThumbnailsChanged?: (map: Record<string, string>) => void;
  onScriptUpdated?: (updated: Script) => void;
}

export function SellerDashboardModal({
  open,
  onClose,
  onThumbnailsChanged,
  onScriptUpdated,
}: SellerDashboardModalProps) {
  const { tx } = useLocale();
  const { profile, setAuthModalOpen } = useChartStore();
  const { add: addToast } = useToast();

  const [scripts, setScripts] = React.useState<Script[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [thumbnails, setThumbnails] = React.useState<Record<string, string>>({});
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const uploadTargetIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setThumbnails(loadScriptThumbnails());
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const loadScripts = React.useCallback(async () => {
    if (!profile) {
      setScripts([]);
      return;
    }
    const sb = getSupabaseClient();
    if (!sb) return;
    setLoading(true);
    try {
      const { data, error } = await sb
        .from("scripts")
        .select("*")
        .eq("owner_id", profile.id)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      setScripts(Array.isArray(data) ? (data as Script[]) : []);
    } catch (err: any) {
      addToast({
        title: tx("تعذر تحميل سكربتاتك", "Failed to load creator scripts"),
        description: err?.message,
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [profile, addToast, tx]);

  React.useEffect(() => {
    if (open) void loadScripts();
  }, [open, loadScripts]);

  if (!open) return null;

  const totalDownloads = scripts.reduce((sum, s) => sum + Number(s.downloads ?? 0), 0);
  const publicCount = scripts.filter((s) => s.is_public).length;
  const openSourceCount = scripts.filter((s) => s.is_public && !s.is_private_runtime).length;

  const handleCaptureCanvas = (scriptId: string) => {
    const dataUrl = captureChartCanvasThumbnail();
    if (!dataUrl) {
      addToast({
        title: tx("افتح الشارت لالتقاط صورة مباشرة", "Open /chart to Capture Live Canvas"),
        description: tx(
          "لا يوجد رسم بياني معروض في هذه الصفحة. افتح لوحة البائع من داخل الشارت أو ارفع صورة معاينة.",
          "No chart canvas is mounted on this route. Open Seller Dashboard inside /chart or upload a snapshot."
        ),
        type: "warning",
      });
      return;
    }
    const next = saveScriptThumbnail(scriptId, dataUrl);
    setThumbnails(next);
    onThumbnailsChanged?.(next);
    addToast({
      title: tx("تم التقاط صورة المعاينة من الشارت", "Thumbnail Captured from Chart"),
      type: "success",
      duration: 2500,
    });
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetIdRef.current;
    e.target.value = "";
    if (!file || !targetId) return;
    if (!file.type.startsWith("image/")) return;
    if (file.size > 1_500_000) {
      addToast({
        title: tx("حجم الصورة كبير جداً (الحد 1.5MB)", "Image too large (max 1.5MB)"),
        type: "warning",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (!result || !result.startsWith("data:image/")) return;
      const next = saveScriptThumbnail(targetId, result);
      setThumbnails(next);
      onThumbnailsChanged?.(next);
      addToast({
        title: tx("تم تحديث صورة المعاينة", "Preview Thumbnail Updated"),
        type: "success",
        duration: 2200,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveThumbnail = (scriptId: string) => {
    const next = removeScriptThumbnail(scriptId);
    setThumbnails(next);
    onThumbnailsChanged?.(next);
  };

  const handleToggleOpenSource = async (script: Script) => {
    const sb = getSupabaseClient();
    if (!sb || !profile) return;
    if (script.language === "js_wasm") return;
    const nextPrivate = !script.is_private_runtime;
    setBusyId(script.id);
    try {
      const { data, error } = await sb
        .from("scripts")
        .update({ is_private_runtime: nextPrivate })
        .eq("id", script.id)
        .eq("owner_id", profile.id)
        .select("*")
        .single();
      if (error) throw error;
      const updated = (data as Script) ?? { ...script, is_private_runtime: nextPrivate };
      setScripts((prev) => prev.map((s) => (s.id === script.id ? updated : s)));
      onScriptUpdated?.(updated);
      addToast({
        title: nextPrivate
          ? tx("تم التحويل إلى تشغيل خاص (سيرفر)", "Switched to Private Runtime")
          : tx("تم تفعيل المصدر المفتوح للسكربت المجاني", "Open-Source Enabled for Free Script"),
        type: "success",
        duration: 2500,
      });
    } catch (err: any) {
      addToast({
        title: tx("تعذر تحديث حالة المصدر", "Failed to Update Visibility"),
        description: err?.message,
        type: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePublic = async (script: Script) => {
    const sb = getSupabaseClient();
    if (!sb || !profile) return;
    const nextPublic = !script.is_public;
    setBusyId(script.id);
    try {
      const { data, error } = await sb
        .from("scripts")
        .update({ is_public: nextPublic })
        .eq("id", script.id)
        .eq("owner_id", profile.id)
        .select("*")
        .single();
      if (error) throw error;
      const updated = (data as Script) ?? { ...script, is_public: nextPublic };
      setScripts((prev) => prev.map((s) => (s.id === script.id ? updated : s)));
      onScriptUpdated?.(updated);
      addToast({
        title: nextPublic
          ? tx("تم نشر السكربت في المتجر العام", "Published to Store")
          : tx("تم تحويل السكربت إلى مسودة خاصة", "Moved to Private Draft"),
        type: "success",
        duration: 2500,
      });
    } catch (err: any) {
      addToast({
        title: tx("تعذر تحديث حالة النشر", "Failed to Update Publish Status"),
        description: err?.message,
        type: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={tx("لوحة البائع والمطور", "Seller Dashboard")}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        className="hidden"
        onChange={handleFileSelected}
      />
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-border liquid-panel shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-accent/15 text-accent flex items-center justify-center">
              <LayoutDashboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-text">
                {tx("لوحة البائع والمطورين", "Seller Dashboard")}
              </h2>
              <p className="text-xs text-muted">
                {tx(
                  "التقط صورة المعاينة من الشارت، فعّل المصدر المفتوح، وتابع نافذة التعديل (ساعة بعد النشر).",
                  "Capture chart thumbnails, toggle open-source for free scripts, and track the 1-hour post-publish edit window."
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-surface-2 transition-colors"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!profile ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center space-y-3">
              <p className="text-sm text-muted">
                {tx(
                  "سجّل دخولك لإدارة مؤشراتك المنشورة والتقاط صور المعاينة من الشارت.",
                  "Sign in to manage your published scripts, open-source settings, and chart thumbnails."
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setAuthModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
              >
                {tx("تسجيل الدخول", "Sign In")}
              </button>
            </div>
          ) : (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1">{tx("إجمالي السكربتات", "My Scripts")}</div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-text">
                    {scripts.length}
                    <span className="text-xs font-normal text-muted ms-1.5">
                      ({publicCount} {tx("منشور", "live")})
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1">{tx("المصدر المفتوح", "Open Source")}</div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-up">
                    {openSourceCount}
                    <span className="text-xs font-normal text-muted ms-1.5">
                      / {publicCount || 0}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="text-muted mb-1">{tx("إجمالي التثبيتات", "Total Installs")}</div>
                  <div dir="ltr" className="font-mono text-lg font-bold text-accent">
                    {totalDownloads.toLocaleString()}
                  </div>
                </div>
              </div>

              {loading ? (
                <div className="text-center py-8 text-xs text-muted">
                  {tx("جاري تحميل سكربتاتك…", "Loading your scripts…")}
                </div>
              ) : scripts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface/60 p-8 text-center space-y-3">
                  <p className="text-sm text-muted">
                    {tx(
                      "لا توجد سكربتات محفوظة بعد. أنشئ أول مؤشر MersadScript من الشارت.",
                      "You haven't saved any scripts yet. Build your first MersadScript indicator from the chart workbench."
                    )}
                  </p>
                  <Link
                    href="/chart"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
                  >
                    <span>{tx("فتح الشارت", "Open Chart Workbench")}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {scripts.map((s) => {
                    const thumb = thumbnails[s.id];
                    const isOpenSource = !s.is_private_runtime;
                    const editWin = getEditWindowStatus(s.created_at || s.updated_at, nowMs);
                    const isBusy = busyId === s.id;
                    return (
                      <div
                        key={s.id}
                        className="rounded-xl border border-border bg-surface p-3.5 flex flex-col sm:flex-row gap-3.5"
                      >
                        {/* Thumbnail preview */}
                        <div className="sm:w-44 shrink-0 space-y-1.5">
                          <div className="h-24 rounded-lg border border-border bg-surface-2 overflow-hidden flex items-center justify-center relative">
                            {thumb ? (
                              <>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={thumb}
                                  alt={s.title}
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveThumbnail(s.id)}
                                  className="absolute top-1 end-1 p-1 rounded bg-black/65 text-white hover:bg-down transition-colors"
                                  title={tx("حذف الصورة", "Remove thumbnail")}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-muted px-2 text-center">
                                {tx("بدون صورة معاينة", "No thumbnail yet")}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCaptureCanvas(s.id)}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg border border-accent/40 bg-accent/10 text-accent text-[11px] font-medium hover:bg-accent/20 transition-colors"
                            >
                              <Camera className="w-3 h-3" />
                              <span>{tx("التقاط الشارت", "Capture")}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                uploadTargetIdRef.current = s.id;
                                fileInputRef.current?.click();
                              }}
                              className="inline-flex items-center justify-center p-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-text transition-colors"
                              title={tx("رفع صورة", "Upload image")}
                            >
                              <Upload className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Metadata & Controls */}
                        <div className="flex-1 min-w-0 space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-bold text-text truncate">{s.title}</h3>
                                <span
                                  dir="ltr"
                                  className="px-1.5 py-0.5 rounded bg-surface-2 border border-border/60 font-mono text-[10px] text-muted"
                                >
                                  v{s.version ?? 1}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-accent/10 text-accent text-[10px] uppercase font-mono">
                                  {s.language === "js_wasm" ? "JS/WASM" : "MersadScript"}
                                </span>
                              </div>
                              <p className="text-[11px] text-muted mt-0.5">
                                {Number(s.downloads ?? 0)} {tx("تثبيت", "installs")} ·{" "}
                                {s.kind === "strategy"
                                  ? tx("استراتيجية", "Expert")
                                  : s.kind === "tool"
                                    ? tx("أداة رسم", "Tool")
                                    : tx("مؤشر", "Indicator")}
                              </p>
                            </div>

                            {/* 1-hour post-publish edit window indicator */}
                            <div
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 ${
                                s.is_public && editWin.isOpen
                                  ? "border-up/40 bg-up/10 text-up"
                                  : s.is_public
                                    ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                                    : "border-border bg-surface-2 text-muted"
                              }`}
                            >
                              {s.is_public && editWin.isOpen ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : s.is_public ? (
                                <AlertCircle className="w-3 h-3" />
                              ) : (
                                <Clock className="w-3 h-3" />
                              )}
                              {!s.is_public ? (
                                <span>{tx("مسودة غير منشورة", "Unpublished Draft")}</span>
                              ) : editWin.isOpen ? (
                                <span dir="ltr" className="font-mono">
                                  {tx("نافذة التعديل:", "Edit:")} {editWin.remainingLabel}
                                </span>
                              ) : (
                                <span>{tx("انتهت نافذة الساعة — احفظ كإصدار جديد", "1h window closed · new version")}</span>
                              )}
                            </div>
                          </div>

                          {s.is_public && editWin.isOpen && (
                            <div className="h-1.5 w-full rounded-full bg-surface-2 overflow-hidden">
                              <div
                                className="h-full bg-up transition-all duration-1000"
                                style={{ width: `${editWin.progressPct}%` }}
                              />
                            </div>
                          )}

                          {/* Toggles row */}
                          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTogglePublic(s)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                                s.is_public
                                  ? "border-up/40 bg-up/10 text-up"
                                  : "border-border bg-surface-2 text-muted hover:text-text"
                              }`}
                            >
                              <Globe className="w-3.5 h-3.5" />
                              <span>
                                {s.is_public ? tx("منشور بالمتجر", "Public in Store") : tx("نشر في المتجر", "Publish to Store")}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || s.language === "js_wasm"}
                              onClick={() => void handleToggleOpenSource(s)}
                              title={
                                s.language === "js_wasm"
                                  ? tx("سكربتات JS/WASM تعمل محلياً دائماً", "JS/WASM scripts always run client-side")
                                  : tx(
                                      "السكربتات المجانية يمكن مشاركتها كمصدر مفتوح أو تشغيل خاص",
                                      "Free scripts can be shared open-source or run privately server-side"
                                    )
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                                isOpenSource
                                  ? "border-accent/40 bg-accent/10 text-accent"
                                  : "border-amber-500/40 bg-amber-500/10 text-amber-400"
                              }`}
                            >
                              {isOpenSource ? (
                                <>
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>{tx("مفتوح المصدر (مجاني)", "Open-Source (Free)")}</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>{tx("كود محمي (سيرفر خاص)", "Protected (Private Runtime)")}</span>
                                </>
                              )}
                            </button>

                            <Link
                              href="/chart"
                              className="ms-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface-2 text-text hover:border-accent/50 transition-colors"
                            >
                              <span>{tx("فتح بالمحرر", "Open in Editor")}</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
