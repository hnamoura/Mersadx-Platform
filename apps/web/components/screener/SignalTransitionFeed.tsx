"use client";

import * as React from "react";
import {
  Bell,
  BellOff,
  ChevronDown,
  ChevronUp,
  Radio,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  formatNullablePercent,
  formatSignedAtr,
  getFeatureLabel,
  getRegimeMeta,
  isFiniteNumber,
  type RegimeKey,
  type ScreenerCoinIntelligence,
  type SignalDirection,
  type SignalTransition,
} from "@/lib/screener-intelligence";

export const TRANSITION_FEED_STORAGE_KEY = "mersadx:screener-transitions:v1";
export const TRANSITION_CHIME_STORAGE_KEY = "mersadx:screener-transition-chime";
export const MAX_TRANSITION_ENTRIES = 40;

export interface SignalTransitionEntry {
  key: string;
  symbol: string;
  timeframe: string;
  transition: Exclude<SignalTransition, "steady">;
  direction: SignalDirection;
  isActionable: boolean;
  expectedValueAtr: number | null;
  evLcb: number | null;
  dominantRegime: RegimeKey;
  dominantRegimeProb: number | null;
  topDriverLabelEn: string | null;
  topDriverLabelAr: string | null;
  topDriverFeature: string | null;
  timestampMs: number;
  coin: ScreenerCoinIntelligence;
}

export function buildTransitionDedupeKey(
  symbol: string,
  timeframe: string,
  transition: SignalTransition,
  direction: SignalDirection,
  timestampMs: number
): string {
  const minuteBucket = Math.floor(timestampMs / 60_000);
  return `${symbol.toUpperCase()}:${timeframe}:${transition}:${direction}:${minuteBucket}`;
}

export function mergeSignalTransitions(
  existing: SignalTransitionEntry[],
  coins: ScreenerCoinIntelligence[],
  timeframe: string,
  nowMs = Date.now()
): { entries: SignalTransitionEntry[]; newlyActionable: SignalTransitionEntry[] } {
  const seen = new Set(existing.map((e) => e.key));
  const added: SignalTransitionEntry[] = [];
  const newlyActionable: SignalTransitionEntry[] = [];

  for (const coin of coins) {
    const tr = coin.signal_state?.transition;
    if (tr !== "entered" && tr !== "flipped" && tr !== "exited") continue;

    const dir = coin.signal_state.direction ?? "neutral";
    const key = buildTransitionDedupeKey(coin.symbol, timeframe, tr, dir, nowMs);
    if (seen.has(key)) continue;
    seen.add(key);

    const domReg = coin.signal_state.dominant_regime ?? "chop";
    const domProb = coin.regime_probs?.[domReg];
    const drv = coin.top_drivers?.[0] ?? null;

    const entry: SignalTransitionEntry = {
      key,
      symbol: coin.symbol.toUpperCase(),
      timeframe,
      transition: tr,
      direction: dir,
      isActionable: Boolean(coin.signal_state.is_actionable),
      expectedValueAtr: isFiniteNumber(coin.quant?.expected_value_atr)
        ? coin.quant.expected_value_atr
        : null,
      evLcb: isFiniteNumber(coin.quant?.ev_lcb) ? coin.quant.ev_lcb : null,
      dominantRegime: domReg,
      dominantRegimeProb: isFiniteNumber(domProb) ? domProb : null,
      topDriverLabelEn: drv?.label_en ?? null,
      topDriverLabelAr: drv?.label_ar ?? null,
      topDriverFeature: drv?.feature ?? null,
      timestampMs: nowMs,
      coin,
    };

    added.push(entry);
    if (entry.isActionable && (tr === "entered" || tr === "flipped")) {
      newlyActionable.push(entry);
    }
  }

  if (added.length === 0) {
    return { entries: existing, newlyActionable: [] };
  }

  const merged = [...added, ...existing].slice(0, MAX_TRANSITION_ENTRIES);
  return { entries: merged, newlyActionable };
}

function readStoredTransitions(): SignalTransitionEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(TRANSITION_FEED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is SignalTransitionEntry =>
          Boolean(e) && typeof e === "object" && typeof e.key === "string" && typeof e.symbol === "string"
      )
      .slice(0, MAX_TRANSITION_ENTRIES);
  } catch {
    return [];
  }
}

function writeStoredTransitions(entries: SignalTransitionEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      TRANSITION_FEED_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_TRANSITION_ENTRIES))
    );
  } catch {
    // ignore storage errors
  }
}

function playSoftTransitionChime(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore Web Audio autoplay / jsdom errors
  }
}

export interface SignalTransitionFeedProps {
  coins: ScreenerCoinIntelligence[];
  timeframe: string;
  onSelectSymbol: (symbol: string) => void;
  onAnalyzeWithAI: (symbol: string, coin: ScreenerCoinIntelligence) => void;
}

export function SignalTransitionFeed({
  coins,
  timeframe,
  onSelectSymbol,
  onAnalyzeWithAI,
}: SignalTransitionFeedProps) {
  const { locale, tx } = useLocale();
  const [entries, setEntries] = React.useState<SignalTransitionEntry[]>(() =>
    readStoredTransitions()
  );
  const [expanded, setExpanded] = React.useState(true);
  const [chimeEnabled, setChimeEnabled] = React.useState(false);
  const chimeRef = React.useRef(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TRANSITION_CHIME_STORAGE_KEY);
      if (saved === "1") {
        setChimeEnabled(true);
        chimeRef.current = true;
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  React.useEffect(() => {
    if (!coins || coins.length === 0) return;
    setEntries((prev) => {
      const { entries: next, newlyActionable } = mergeSignalTransitions(
        prev,
        coins,
        timeframe
      );
      if (next !== prev) {
        writeStoredTransitions(next);
        if (chimeRef.current && newlyActionable.length > 0) {
          playSoftTransitionChime();
        }
      }
      return next;
    });
  }, [coins, timeframe]);

  const toggleChime = () => {
    setChimeEnabled((prev) => {
      const next = !prev;
      chimeRef.current = next;
      try {
        window.localStorage.setItem(TRANSITION_CHIME_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const clearEntries = () => {
    setEntries([]);
    writeStoredTransitions([]);
  };

  return (
    <section
      data-testid="signal-transition-feed"
      aria-label={tx("إشارات حية الآن", "Live Signal Transitions")}
      className="border-b border-border bg-surface px-3 py-1.5 shrink-0"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          data-testid="transition-feed-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 font-semibold text-text hover:text-accent transition-colors whitespace-nowrap"
        >
          <Radio
            className={`w-3.5 h-3.5 ${
              entries.length > 0 ? "text-emerald-500 animate-pulse" : "text-muted"
            }`}
          />
          <span>{tx("إشارات حية الآن", "Live Signal Transitions")}</span>
          <span
            dir="ltr"
            data-testid="transition-feed-count"
            className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] font-bold ${
              entries.length > 0
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/35"
                : "bg-surface-2 text-muted border border-border"
            }`}
          >
            {entries.length}
          </span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-muted" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-muted" />
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="transition-feed-chime-toggle"
            aria-pressed={chimeEnabled}
            onClick={toggleChime}
            title={tx(
              "تنبيه صوتي ناعم عند دخول/انقلاب إشارة قابلة للتنفيذ",
              "Soft audio chime when a new actionable signal enters or flips"
            )}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
              chimeEnabled
                ? "border-accent/45 bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            {chimeEnabled ? (
              <Bell className="w-3 h-3" />
            ) : (
              <BellOff className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">
              {chimeEnabled ? tx("الصوت مفعّل", "Chime ON") : tx("تنبيه صوتي", "Chime OFF")}
            </span>
          </button>

          {entries.length > 0 && (
            <button
              type="button"
              data-testid="transition-feed-clear"
              onClick={clearEntries}
              title={tx("مسح السجل", "Clear feed")}
              className="inline-flex items-center justify-center p-1 rounded-md border border-border bg-surface-2 text-muted hover:text-down transition-colors"
              aria-label={tx("مسح سجل الإشارات", "Clear signal transitions")}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-1.5">
          {entries.length === 0 ? (
            <p className="text-[11px] text-muted py-1">
              {tx(
                "لا توجد تحولات إشارة جديدة في هذه الجلسة بعد — يتم الرصد تلقائياً مع كل تحديث.",
                "No signal state transitions detected in this session yet — monitoring live refreshes automatically."
              )}
            </p>
          ) : (
            <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {entries.map((entry) => {
                const regMeta = getRegimeMeta(entry.dominantRegime);
                const regPctText = isFiniteNumber(entry.dominantRegimeProb)
                  ? formatNullablePercent(entry.dominantRegimeProb * 100, 0, false)
                  : "—";
                const timeStr = new Date(entry.timestampMs).toLocaleTimeString(
                  locale === "ar" ? "ar-EG" : "en-US",
                  { hour: "2-digit", minute: "2-digit", hour12: false }
                );
                const driverLabel = entry.topDriverFeature
                  ? getFeatureLabel(entry.topDriverFeature, locale, {
                      label_ar: entry.topDriverLabelAr ?? undefined,
                      label_en: entry.topDriverLabelEn ?? undefined,
                    })
                  : null;

                const dirBadgeClass =
                  entry.direction === "long"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35"
                    : entry.direction === "short"
                      ? "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35"
                      : "bg-surface text-muted border-border";

                const trBadgeClass =
                  entry.transition === "entered"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : entry.transition === "flipped"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "border-border bg-surface text-muted";

                return (
                  <div
                    key={entry.key}
                    data-testid={`transition-entry-${entry.symbol}-${entry.transition}`}
                    onClick={() => onSelectSymbol(entry.symbol)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectSymbol(entry.symbol);
                      }
                    }}
                    className="shrink-0 min-w-[235px] max-w-[270px] rounded-lg border border-border bg-surface-2 hover:border-accent/60 p-2 text-[11px] space-y-1 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1 min-w-0">
                        <span dir="ltr" className="font-mono font-bold text-text truncate">
                          {entry.symbol}
                        </span>
                        <span
                          dir="ltr"
                          className="text-[10px] font-mono text-muted"
                        >
                          {entry.timeframe}
                        </span>
                        <span className={`px-1 py-0.2 rounded border text-[9px] font-bold ${trBadgeClass}`}>
                          {entry.transition === "entered"
                            ? tx("جديد", "NEW")
                            : entry.transition === "flipped"
                              ? tx("انقلب", "FLIP")
                              : tx("خروج", "EXIT")}
                        </span>
                      </div>
                      <span dir="ltr" className="text-[10px] font-mono tabular-nums text-muted shrink-0">
                        {timeStr}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${dirBadgeClass}`}>
                        {entry.direction === "long"
                          ? tx("▲ شراء", "▲ Long")
                          : entry.direction === "short"
                            ? tx("▼ بيع", "▼ Short")
                            : tx("● محايد", "● Neutral")}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap ${regMeta.pillClass}`}>
                        {locale === "ar" ? regMeta.labelAr : regMeta.labelEn}{" "}
                        <span dir="ltr" className="font-mono">{regPctText}</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                      <span className={entry.direction === "short" ? "text-down" : entry.direction === "long" ? "text-up" : "text-muted"}>
                        EV {formatSignedAtr(entry.expectedValueAtr, 2)}
                      </span>
                      <span className={entry.evLcb !== null && entry.evLcb > 0 ? "text-up" : "text-muted"}>
                        LCB {formatSignedAtr(entry.evLcb, 2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-0.5 border-t border-border/60">
                      <span className="text-[10px] text-muted truncate flex-1">
                        {driverLabel ?? tx("محرك إحصائي", "Statistical driver")}
                      </span>
                      <button
                        type="button"
                        data-testid={`transition-ai-btn-${entry.symbol}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAnalyzeWithAI(entry.symbol, entry.coin);
                        }}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white text-[10px] font-semibold transition-colors shrink-0"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>AI</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
