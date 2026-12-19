"use client";

import * as React from "react";
import { Pause, Play, Scissors, Shuffle, SkipBack, SkipForward, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import type { ChartControllerActions } from "@/lib/store";

interface ChartReplayBarProps {
  replayVisibleCount: number;
  setReplayVisibleCount: (val: number | ((prev: number) => number)) => void;
  replayPlaying: boolean;
  setReplayPlaying: (val: boolean) => void;
  replaySpeed: 1 | 2 | 5 | 10 | 25 | 50 | 100;
  setReplaySpeed: (val: 1 | 2 | 5 | 10 | 25 | 50 | 100) => void;
  replayDateInput: string;
  setReplayDateInput: (val: string) => void;
  replayPickingBar: boolean;
  setReplayPickingBar: (val: boolean) => void;
  paperOpen: boolean;
  setPaperOpen: React.Dispatch<React.SetStateAction<boolean>>;
  replayTesterOpen: boolean;
  setReplayTesterOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReplayMode: (val: boolean) => void;
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

export const ChartReplayBar: React.FC<ChartReplayBarProps> = ({
  replayVisibleCount,
  setReplayVisibleCount,
  replayPlaying,
  setReplayPlaying,
  replaySpeed,
  setReplaySpeed,
  replayDateInput,
  setReplayDateInput,
  replayPickingBar,
  setReplayPickingBar,
  paperOpen,
  setPaperOpen,
  replayTesterOpen,
  setReplayTesterOpen,
  setReplayMode,
  chartActionsRef,
}) => {
  const { tx } = useLocale();
  const total = Math.max(20, chartActionsRef.current?.getReplayState?.().totalBars ?? 250);

  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg border border-accent bg-surface/95 backdrop-blur text-xs shadow-lg">
      <span className="font-mono text-accent font-semibold">
        {tx(`الإعادة (${replayVisibleCount} شمعة)`, `Replay (${replayVisibleCount} bars)`)}
      </span>
      <button
        onClick={() => setReplayVisibleCount((n) => Math.max(10, n - 1))}
        className="p-1 rounded hover:bg-surface-2 text-muted hover:text-text"
        title={tx("خطوة للخلف", "Step back")}
      >
        <SkipBack className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => setReplayPlaying(!replayPlaying)}
        className="p-1 rounded bg-accent text-white"
        title={replayPlaying ? tx("إيقاف مؤقت", "Pause") : tx("تشغيل", "Play")}
      >
        {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      </button>
      <button
        onClick={() => setReplayVisibleCount((n) => n + 1)}
        className="p-1 rounded hover:bg-surface-2 text-muted hover:text-text"
        title={tx("خطوة للأمام", "Step forward")}
      >
        <SkipForward className="w-3.5 h-3.5" />
      </button>
      <div className="flex items-center gap-0.5 border-s border-border ps-1.5">
        {([1, 2, 5, 10, 25, 50, 100] as const).map((sp) => (
          <button
            key={sp}
            onClick={() => setReplaySpeed(sp)}
            className={`px-1 py-0.5 rounded font-mono text-xs ${
              replaySpeed === sp ? "bg-accent text-white" : "text-muted hover:text-text"
            }`}
          >
            {sp}x
          </button>
        ))}
      </div>
      <input
        type="date"
        value={replayDateInput}
        onChange={(e) => {
          const val = e.target.value;
          setReplayDateInput(val);
          const ts = Date.parse(`${val}T00:00:00Z`);
          if (Number.isFinite(ts)) {
            chartActionsRef.current?.jumpToReplayDate?.(ts);
          }
        }}
        className="hidden sm:inline-block rounded border border-border bg-surface-2 px-1 py-0.5 text-xs font-mono text-text outline-none focus:border-accent"
        title={tx("الانتقال لتاريخ البداية", "Jump replay to date")}
        aria-label="Replay start date"
      />
      <button
        type="button"
        onClick={() => chartActionsRef.current?.jumpToExtremeReplay?.("ath")}
        className="hidden md:inline px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs font-mono text-muted hover:text-up"
        title={tx("القفز لأعلى قمة تاريخية", "Jump to historical Peak")}
      >
        ATH
      </button>
      <button
        type="button"
        onClick={() => chartActionsRef.current?.jumpToExtremeReplay?.("crash")}
        className="hidden md:inline px-1.5 py-0.5 rounded border border-border bg-surface-2 text-xs font-mono text-muted hover:text-down"
        title={tx("القفز لأقوى هبوط تاريخي", "Jump to historical Drop")}
      >
        Low
      </button>
      <button
        type="button"
        onClick={() => setReplayPickingBar(!replayPickingBar)}
        className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-xs transition-colors ${
          replayPickingBar
            ? "border-accent bg-accent text-white"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("اضغط على أي شمعة بالشارت للبدء منها", "Click any historical bar on chart to start")}
        aria-label={tx("اختيار شمعة البداية", "Pick start bar")}
      >
        <Scissors className="w-3 h-3" />
        <span className="hidden sm:inline">{tx("اختر شمعة", "Pick Bar")}</span>
      </button>
      {replayPickingBar && (
        <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-xs font-medium">
          {tx("انقر على أي شمعة بالشارت للرجوع إليها", "Click any candle to rewind")}
        </span>
      )}
      <input
        type="range"
        min={10}
        max={total}
        value={Math.min(replayVisibleCount, total)}
        onChange={(e) => {
          setReplayPlaying(false);
          setReplayVisibleCount(Number(e.target.value));
        }}
        className="w-24 sm:w-32 accent-accent cursor-pointer"
        aria-label={tx("شريط تمرير الإعادة", "Replay scrubber")}
        title={`${replayVisibleCount} / ${total}`}
      />
      <button
        onClick={() => {
          const totalBars = chartActionsRef.current?.getReplayState?.().totalBars ?? 250;
          const maxStart = Math.max(25, totalBars - 15);
          const rand = Math.floor(20 + Math.random() * Math.max(10, maxStart - 20));
          setReplayVisibleCount(rand);
        }}
        className="p-1 rounded hover:bg-surface-2 text-muted hover:text-accent"
        title={tx("تاريخ عشوائي", "Random bar")}
        aria-label={tx("تاريخ عشوائي", "Random bar")}
      >
        <Shuffle className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => setPaperOpen((p) => !p)}
        className={`px-2 py-0.5 rounded border text-xs font-medium transition-colors ${
          paperOpen
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
      >
        {tx("ورقي", "Paper")}
      </button>
      <button
        type="button"
        onClick={() => setReplayTesterOpen((v) => !v)}
        className={`px-2 py-0.5 rounded border text-xs font-medium transition-colors ${
          replayTesterOpen
            ? "border-accent bg-accent/15 text-accent"
            : "border-border bg-surface-2 text-muted hover:text-text"
        }`}
        title={tx("اختبار مؤشر أو استراتيجية على الشموع المغلقة", "Test Indicator / Strategy in Replay")}
      >
        {tx("اختبار مؤشر", "Test Indicator")}
      </button>
      <button
        onClick={() => {
          setReplayTesterOpen(false);
          setReplayMode(false);
        }}
        className="p-1 rounded hover:bg-surface-2 text-muted hover:text-down"
        title={tx("إغلاق الإعادة", "Exit replay")}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
