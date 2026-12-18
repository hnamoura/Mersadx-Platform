"use client";

import * as React from "react";
import { X, Download, Copy, Link2, Check, Camera } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { resolveCanvasPalette } from "@/lib/chart-visual";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { formatAssetPrice, stripSymbolWorkspaceTag } from "@mersadx/shared";

interface SnapshotModalProps {
  open: boolean;
  rawDataUrl: string | null;
  onClose: () => void;
}

export const SnapshotModal: React.FC<SnapshotModalProps> = ({ open, rawDataUrl, onClose }) => {
  const {
    symbol,
    timeframe,
    chartType,
    splitLayout,
    priceScaleMode,
    priceInverted,
    activeIndicators,
    hoveredCandle,
    theme,
    surfaceStyle,
    chartThemePreset,
    watermarkVisible,
    watermarkText,
    watermarkOpacity,
    watermarkLogo,
  } = useChartStore();
  const { tx } = useLocale();
  const { add: addToast } = useToast();
  const [composedUrl, setComposedUrl] = React.useState<string | null>(null);
  const [caption, setCaption] = React.useState("");
  const [copiedImg, setCopiedImg] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);

  const shareUrl = React.useMemo(() => {
    if (typeof window === "undefined") return "";
    const u = new URL(window.location.href);
    u.searchParams.set("symbol", symbol);
    u.searchParams.set("interval", timeframe);
    if (splitLayout !== "1x1") u.searchParams.set("layout", splitLayout);
    else u.searchParams.delete("layout");
    u.searchParams.set("chartType", chartType);
    const scaleTag = `${priceScaleMode}${priceInverted ? ":inv" : ""}`;
    u.searchParams.set("scale", scaleTag);
    const visibleIds = activeIndicators
      .filter((i) => i.visible)
      .slice(0, 8)
      .map((i) => i.defId)
      .join(",");
    if (visibleIds) u.searchParams.set("ind", visibleIds);
    else u.searchParams.delete("ind");
    return u.toString();
  }, [symbol, timeframe, splitLayout, chartType, priceScaleMode, priceInverted, activeIndicators]);

  React.useEffect(() => {
    if (!open || !rawDataUrl) {
      setComposedUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = Math.max(900, img.naturalWidth || 1200);
      const headerH = 54;
      const footerH = 34;
      const imgH = Math.round(((img.naturalHeight || 640) / Math.max(1, img.naturalWidth || 1200)) * w);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = headerH + imgH + footerH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setComposedUrl(rawDataUrl);
        return;
      }
      const palette = resolveCanvasPalette({ theme, preset: chartThemePreset, surfaceStyle });
      const bgHex = palette.bgSurface;
      const barHex = palette.bgSurface2;
      const borderHex = palette.lineColor;
      const fgHex = palette.strongText;
      const mutedHex = palette.textColor;

      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = barHex;
      ctx.fillRect(0, 0, w, headerH);
      ctx.fillRect(0, headerH + imgH, w, footerH);

      ctx.strokeStyle = borderHex;
      ctx.beginPath();
      ctx.moveTo(0, headerH);
      ctx.lineTo(w, headerH);
      ctx.moveTo(0, headerH + imgH);
      ctx.lineTo(w, headerH + imgH);
      ctx.stroke();

      // Top branded pill
      ctx.fillStyle = "#7c3aed";
      ctx.fillRect(14, 13, 86, 28);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 13px monospace";
      ctx.textBaseline = "middle";
      ctx.fillText("MERSADX", 24, 27);

      const cleanSym = stripSymbolWorkspaceTag(symbol);
      ctx.fillStyle = fgHex;
      ctx.font = "bold 15px monospace";
      ctx.fillText(`${cleanSym} · ${timeframe} · ${chartType.toUpperCase()}`, 114, 27);

      if (hoveredCandle) {
        const pxStr = `C ${formatAssetPrice(hoveredCandle.close, symbol)} (${hoveredCandle.changePct >= 0 ? "+" : ""}${hoveredCandle.changePct.toFixed(2)}%)`;
        ctx.fillStyle = hoveredCandle.changePct >= 0 ? "#22c55e" : "#ef4444";
        ctx.font = "bold 13px monospace";
        ctx.fillText(pxStr, 430, 27);
      }

      if (caption.trim()) {
        ctx.fillStyle = mutedHex;
        ctx.font = "12px sans-serif";
        ctx.fillText(caption.trim().slice(0, 64), w - 340, 27);
      }

      ctx.drawImage(img, 0, headerH, w, imgH);

      const finishCompose = () => {
        if (watermarkVisible && watermarkText?.trim()) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.03, Math.min(0.35, watermarkOpacity || 0.08));
          ctx.fillStyle = fgHex;
          ctx.font = "bold 28px monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(watermarkText.trim(), w / 2, headerH + imgH / 2 + (watermarkLogo ? 52 : 0));
          ctx.restore();
        }

        const indStr = activeIndicators
          .filter((i) => i.visible)
          .slice(0, 5)
          .map((i) => i.defId.toUpperCase())
          .join(" · ");
        ctx.fillStyle = mutedHex;
        ctx.font = "11px monospace";
        ctx.fillText(
          `mersadx.com${indStr ? ` · ${indStr}` : ""}`,
          16,
          headerH + imgH + footerH / 2
        );
        const stamp = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
        ctx.fillText(stamp, w - 165, headerH + imgH + footerH / 2);

        setComposedUrl(canvas.toDataURL("image/png"));
      };

      if (watermarkVisible && watermarkLogo) {
        const logoImg = new Image();
        logoImg.onload = () => {
          if (cancelled) return;
          const maxLogoW = Math.min(180, w * 0.2);
          const ratio = logoImg.naturalWidth > 0 ? logoImg.naturalHeight / logoImg.naturalWidth : 1;
          const logoW = maxLogoW;
          const logoH = Math.max(24, Math.min(140, Math.round(logoW * ratio)));
          ctx.save();
          ctx.globalAlpha = Math.max(0.04, Math.min(0.4, watermarkOpacity || 0.12));
          ctx.drawImage(logoImg, (w - logoW) / 2, headerH + (imgH - logoH) / 2, logoW, logoH);
          ctx.restore();
          finishCompose();
        };
        logoImg.onerror = () => {
          if (!cancelled) finishCompose();
        };
        logoImg.src = watermarkLogo;
      } else {
        finishCompose();
      }
    };
    img.src = rawDataUrl;
    return () => {
      cancelled = true;
    };
  }, [
    open,
    rawDataUrl,
    symbol,
    timeframe,
    chartType,
    activeIndicators,
    hoveredCandle,
    caption,
    theme,
    surfaceStyle,
    chartThemePreset,
    watermarkVisible,
    watermarkText,
    watermarkOpacity,
    watermarkLogo,
  ]);

  if (!open) return null;

  const finalUrl = composedUrl || rawDataUrl;

  const handleDownload = () => {
    if (!finalUrl) return;
    const link = document.createElement("a");
    link.download = `mersadx-${stripSymbolWorkspaceTag(symbol)}-${timeframe}-${Date.now()}.png`;
    link.href = finalUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopyImage = async () => {
    if (!finalUrl) return;
    try {
      const blob = await (await fetch(finalUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      setCopiedImg(true);
      setTimeout(() => setCopiedImg(false), 2000);
      addToast({ title: tx("تم نسخ الصورة", "Image copied"), type: "success", duration: 2000 });
    } catch {
      handleDownload();
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      addToast({ title: tx("تم نسخ رابط الشارت", "Chart link copied"), type: "success", duration: 2000 });
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx("لقطة الشارت الموثقة", "Annotated Chart Snapshot")}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-border bg-surface text-text shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Camera className="w-4 h-4 text-accent" />
            <span>{tx("لقطة الشارت الاحترافية", "Chart Snapshot & Share")}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={64}
            placeholder={tx("عنوان أو ملاحظة على اللقطة (اختياري)…", "Optional setup caption / note…")}
            className="w-full rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs text-text outline-none focus:border-accent"
          />

          <div className="rounded-xl border border-border bg-surface-2 overflow-hidden flex items-center justify-center min-h-[260px] max-h-[55vh]">
            {finalUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={finalUrl} alt="Chart snapshot preview" className="max-h-[52vh] w-auto object-contain" />
            ) : (
              <span className="text-xs text-muted">{tx("جاري تجهيز اللقطة…", "Preparing snapshot…")}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white hover:bg-accent-hover transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx("تنزيل PNG", "Download PNG")}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyImage()}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-text hover:border-accent transition-colors"
              >
                {copiedImg ? <Check className="w-3.5 h-3.5 text-up" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedImg ? tx("تم النسخ", "Copied!") : tx("نسخ الصورة", "Copy Image")}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-accent hover:border-accent transition-colors"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-up" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedLink ? tx("تم نسخ الرابط", "Link Copied!") : tx("نسخ رابط الإعداد", "Copy Shareable URL")}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
