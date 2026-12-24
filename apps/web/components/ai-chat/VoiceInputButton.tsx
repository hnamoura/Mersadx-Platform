"use client";

import * as React from "react";
import { Mic, Square } from "lucide-react";
import type { ChatSlotProps } from "@/lib/ai-chat/types";

const MAX_SILENCE_MS = 15_000;
const RESTART_DELAY_MS = 120;
const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionResultAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function joinChunks(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");
}

export const VoiceInputButton: React.FC<ChatSlotProps["voice_input"]> = ({
  locale,
  disabled,
  value,
  stopSignal,
  onTranscript,
  onListeningChange,
}) => {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [interimText, setInterimText] = React.useState("");

  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = React.useRef(true);
  const prefixTextRef = React.useRef("");
  const accumulatedFinalRef = React.useRef("");
  const sessionFinalRef = React.useRef("");
  const silenceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTranscriptRef = React.useRef(onTranscript);
  const onListeningChangeRef = React.useRef(onListeningChange);
  const valueRef = React.useRef(value ?? "");
  const lastStopSignalRef = React.useRef(stopSignal);
  const listeningRef = React.useRef(false);

  onTranscriptRef.current = onTranscript;
  onListeningChangeRef.current = onListeningChange;
  valueRef.current = value ?? "";

  React.useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

  const clearTimers = React.useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const updateListening = React.useCallback((next: boolean) => {
    listeningRef.current = next;
    setListening(next);
    onListeningChangeRef.current?.(next);
  }, []);

  const detachAndStop = React.useCallback((mode: "stop" | "abort") => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      if (mode === "abort" && typeof rec.abort === "function") {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      // ignore stop/abort errors when already ended
    }
  }, []);

  const stopListening = React.useCallback(
    (mode: "stop" | "abort" = "stop") => {
      manualStopRef.current = true;
      clearTimers();
      // Fold any in-flight session final before shutting down
      if (sessionFinalRef.current.trim()) {
        accumulatedFinalRef.current = joinChunks(
          accumulatedFinalRef.current,
          sessionFinalRef.current
        );
        sessionFinalRef.current = "";
      }
      detachAndStop(mode);
      updateListening(false);
      setInterimText("");
    },
    [clearTimers, detachAndStop, updateListening]
  );

  const resetSilenceTimer = React.useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
    }
    silenceTimerRef.current = setTimeout(() => {
      if (!manualStopRef.current) {
        stopListening("stop");
      }
    }, MAX_SILENCE_MS);
  }, [stopListening]);

  // Stop cleanly when Send / Enter triggers `stopSignal`
  React.useEffect(() => {
    if (stopSignal === lastStopSignalRef.current) return;
    lastStopSignalRef.current = stopSignal;
    if (listeningRef.current || !manualStopRef.current) {
      stopListening("stop");
    }
  }, [stopSignal, stopListening]);

  React.useEffect(() => {
    if (disabled && listeningRef.current) {
      stopListening("stop");
    }
  }, [disabled, stopListening]);

  React.useEffect(() => {
    return () => {
      manualStopRef.current = true;
      clearTimers();
      detachAndStop("abort");
    };
  }, [clearTimers, detachAndStop]);

  const startSession = React.useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || manualStopRef.current) return;

    sessionFinalRef.current = "";
    const rec = new Ctor();
    rec.lang = locale === "ar" ? "ar-SA" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      if (manualStopRef.current) return;
      resetSilenceTimer();

      const finalParts: string[] = [];
      const interimParts: string[] = [];
      const total = event.results?.length ?? 0;
      for (let i = 0; i < total; i++) {
        const res = event.results[i];
        const transcript = (res?.[0]?.transcript ?? "").trim();
        if (!transcript) continue;
        if (res?.isFinal) {
          finalParts.push(transcript);
        } else {
          interimParts.push(transcript);
        }
      }

      sessionFinalRef.current = finalParts.join(" ");
      const interim = interimParts.join(" ");
      setInterimText(interim);

      const combined = joinChunks(
        prefixTextRef.current,
        accumulatedFinalRef.current,
        sessionFinalRef.current,
        interim
      );
      if (combined) {
        onTranscriptRef.current(combined);
      }
    };

    rec.onerror = (ev) => {
      const code = String(ev?.error ?? "").toLowerCase();
      if (code === "no-speech" && !manualStopRef.current) {
        // Keep session alive through brief breathing pauses; silence timer guards stuck mics.
        return;
      }
      if (FATAL_ERRORS.has(code)) {
        stopListening("stop");
        return;
      }
      // For transient errors (e.g. network hiccup/aborted during auto-restart), let onend decide.
      if (manualStopRef.current) {
        stopListening("stop");
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      // Fold this session's finalized text without duplicating words across restarts
      if (sessionFinalRef.current.trim()) {
        accumulatedFinalRef.current = joinChunks(
          accumulatedFinalRef.current,
          sessionFinalRef.current
        );
        sessionFinalRef.current = "";
      }
      setInterimText("");

      if (manualStopRef.current) {
        clearTimers();
        updateListening(false);
        return;
      }

      // Chrome frequently fires `onend` mid-sentence during brief pauses.
      // Restart transparently while preserving the accumulated transcript.
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        if (!manualStopRef.current) {
          startSession();
        }
      }, RESTART_DELAY_MS);
    };

    try {
      recognitionRef.current = rec;
      updateListening(true);
      resetSilenceTimer();
      rec.start();
    } catch {
      recognitionRef.current = null;
      manualStopRef.current = true;
      clearTimers();
      updateListening(false);
    }
  }, [clearTimers, locale, resetSilenceTimer, stopListening, updateListening]);

  if (!supported) return null;

  const handleToggle = () => {
    if (disabled) return;
    if (listeningRef.current) {
      const finalText = joinChunks(
        prefixTextRef.current,
        accumulatedFinalRef.current,
        sessionFinalRef.current
      );
      stopListening("stop");
      if (finalText) {
        onTranscriptRef.current(finalText);
      }
      return;
    }

    prefixTextRef.current = valueRef.current.trim();
    accumulatedFinalRef.current = "";
    sessionFinalRef.current = "";
    manualStopRef.current = false;
    setInterimText("");
    startSession();
  };

  const label = listening
    ? locale === "ar"
      ? "إيقاف التسجيل — راجع النص ثم اضغط إرسال"
      : "Stop recording — review text then press Send"
    : locale === "ar"
      ? "إدخال صوتي مستمر (لا يُرسل تلقائياً)"
      : "Continuous voice input (manual send)";

  return (
    <div className="relative flex items-center shrink-0">
      {listening && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-interim-preview"
          className="absolute bottom-full mb-2 start-0 max-w-[260px] truncate rounded-lg bg-surface border border-down/60 px-2.5 py-1 text-[11px] text-text shadow-lg pointer-events-none"
        >
          {interimText ||
            (locale === "ar"
              ? "جارٍ الاستماع… اضغط إيقاف أو إرسال عند الانتهاء"
              : "Listening… press Stop or Send when done")}
        </div>
      )}

      <button
        type="button"
        data-testid="ai-chat-voice-btn"
        onClick={handleToggle}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={label}
        title={label}
        className={`relative w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 ${
          listening
            ? "bg-down/15 border-down text-down"
            : "bg-surface border-border text-muted hover:text-text hover:border-accent"
        }`}
      >
        {listening && (
          <span
            data-testid="voice-listening-dot"
            className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-down animate-pulse"
          />
        )}
        {listening ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};
