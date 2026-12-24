"use client";

import * as React from "react";
import { Loader2, Mic, Square } from "lucide-react";
import {
  transcribeAudioEndpoint,
  TranscriptionUnavailableError,
} from "@/lib/ai-chat/tier2-client";
import type { ChatSlotProps } from "@/lib/ai-chat/types";

const MAX_RECORDING_SECONDS = 45;
const MAX_SILENCE_MS = 15_000;
const RESTART_DELAY_MS = 120;
const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
];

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

function canUseMediaRecorder(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return (
    typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === "function" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

function pickSupportedMimeType(): string {
  const MR = (window as unknown as { MediaRecorder?: { isTypeSupported?: (t: string) => boolean } })
    .MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== "function") return "";
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (MR.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported query errors
    }
  }
  return "";
}

function extForMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "mp4";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  return "webm";
}

function formatTimer(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function joinChunks(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");
}

/**
 * Append a newly finalized SpeechRecognition phrase only if it does not duplicate
 * the tail of the already-accumulated transcript (fixes Chrome/Safari restart echo).
 */
function appendFinalNoDup(accumulated: string, phrase: string): string {
  const acc = accumulated.trim();
  const next = phrase.trim();
  if (!next) return acc;
  if (!acc) return next;
  if (acc === next || acc.endsWith(next)) return acc;
  const accWords = acc.split(/\s+/);
  const nextWords = next.split(/\s+/);
  const maxOverlap = Math.min(accWords.length, nextWords.length);
  for (let k = maxOverlap; k >= 1; k--) {
    const tail = accWords.slice(accWords.length - k).join(" ").toLowerCase();
    const head = nextWords.slice(0, k).join(" ").toLowerCase();
    if (tail === head) {
      const rest = nextWords.slice(k).join(" ");
      return rest ? `${acc} ${rest}` : acc;
    }
  }
  return `${acc} ${next}`;
}

export const VoiceInputButton: React.FC<ChatSlotProps["voice_input"]> = ({
  locale,
  disabled,
  value,
  stopSignal,
  onTranscript,
  onListeningChange,
}) => {
  const [hasMediaRecorder, setHasMediaRecorder] = React.useState(false);
  const [hasSpeechRec, setHasSpeechRec] = React.useState(false);
  const [mode, setMode] = React.useState<"idle" | "recording" | "transcribing" | "fallback">("idle");
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [interimText, setInterimText] = React.useState("");
  const [statusError, setStatusError] = React.useState<string | null>(null);

  const whisperUnavailableRef = React.useRef(false);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const discardRecordingRef = React.useRef(false);
  const recordTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const maxDurationTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = React.useRef(true);
  const prefixTextRef = React.useRef("");
  const accumulatedFinalRef = React.useRef("");
  const silenceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const unmountedRef = React.useRef(false);
  const modeRef = React.useRef<"idle" | "recording" | "transcribing" | "fallback">("idle");
  const onTranscriptRef = React.useRef(onTranscript);
  const onListeningChangeRef = React.useRef(onListeningChange);
  const valueRef = React.useRef(value ?? "");
  const lastStopSignalRef = React.useRef(stopSignal);
  const localeRef = React.useRef(locale);

  onTranscriptRef.current = onTranscript;
  onListeningChangeRef.current = onListeningChange;
  valueRef.current = value ?? "";
  localeRef.current = locale;

  React.useEffect(() => {
    setHasMediaRecorder(canUseMediaRecorder());
    setHasSpeechRec(Boolean(getSpeechRecognitionCtor()));
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const showTempError = React.useCallback((msg: string) => {
    if (unmountedRef.current) return;
    setStatusError(msg);
    if (errorTimerRef.current !== null) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => {
      if (!unmountedRef.current) setStatusError(null);
    }, 4500);
  }, []);

  const clearAllTimers = React.useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recordTimerRef.current !== null) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (maxDurationTimerRef.current !== null) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
  }, []);

  const setActiveMode = React.useCallback(
    (next: "idle" | "recording" | "transcribing" | "fallback") => {
      modeRef.current = next;
      if (!unmountedRef.current) setMode(next);
      onListeningChangeRef.current?.(next === "recording" || next === "fallback");
    },
    []
  );

  const stopMediaTracks = React.useCallback(() => {
    const stream = mediaStreamRef.current;
    mediaStreamRef.current = null;
    if (!stream) return;
    try {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  }, []);

  const detachRecognition = React.useCallback((action: "stop" | "abort") => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      if (action === "abort" && typeof rec.abort === "function") {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      // ignore stop/abort errors when already ended
    }
  }, []);

  const stopFallbackRecognition = React.useCallback(
    (action: "stop" | "abort" = "stop") => {
      manualStopRef.current = true;
      clearAllTimers();
      detachRecognition(action);
      if (!unmountedRef.current) setInterimText("");
      setActiveMode("idle");
    },
    [clearAllTimers, detachRecognition, setActiveMode]
  );

  const abortMediaRecorder = React.useCallback(() => {
    discardRecordingRef.current = true;
    clearAllTimers();
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.ondataavailable = null;
        rec.onstop = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
    audioChunksRef.current = [];
    stopMediaTracks();
    setActiveMode("idle");
  }, [clearAllTimers, stopMediaTracks, setActiveMode]);

  const stopMediaRecorderAndTranscribe = React.useCallback(() => {
    clearAllTimers();
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === "inactive") {
      stopMediaTracks();
      setActiveMode("idle");
      return;
    }
    discardRecordingRef.current = false;
    try {
      rec.stop();
    } catch {
      stopMediaTracks();
      setActiveMode("idle");
    }
  }, [clearAllTimers, stopMediaTracks, setActiveMode]);

  const resetSilenceTimer = React.useCallback(() => {
    if (silenceTimerRef.current !== null) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = setTimeout(() => {
      if (!manualStopRef.current && modeRef.current === "fallback") {
        stopFallbackRecognition("stop");
      }
    }, MAX_SILENCE_MS);
  }, [stopFallbackRecognition]);

  const startFallbackSession = React.useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || manualStopRef.current || unmountedRef.current) return;

    const rec = new Ctor();
    rec.lang = localeRef.current === "ar" ? "ar-SA" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      if (manualStopRef.current || unmountedRef.current) return;
      resetSilenceTimer();

      const results = event.results;
      const total = results?.length ?? 0;
      const startIdx = Math.max(0, Math.min(event.resultIndex ?? 0, total));
      const interimParts: string[] = [];

      // Strictly read ONLY from event.resultIndex to prevent re-appending finalized segments
      for (let i = startIdx; i < total; i++) {
        const res = results[i];
        const transcript = (res?.[0]?.transcript ?? "").trim();
        if (!transcript) continue;
        if (res?.isFinal) {
          accumulatedFinalRef.current = appendFinalNoDup(
            accumulatedFinalRef.current,
            transcript
          );
        } else {
          interimParts.push(transcript);
        }
      }

      const interim = interimParts.join(" ");
      setInterimText(interim);

      const combined = joinChunks(
        prefixTextRef.current,
        accumulatedFinalRef.current,
        interim
      );
      if (combined) {
        onTranscriptRef.current(combined);
      }
    };

    rec.onerror = (ev) => {
      const code = String(ev?.error ?? "").toLowerCase();
      if (code === "no-speech" && !manualStopRef.current) return;
      if (FATAL_ERRORS.has(code)) {
        stopFallbackRecognition("stop");
        return;
      }
      if (manualStopRef.current) {
        stopFallbackRecognition("stop");
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      if (!unmountedRef.current) setInterimText("");

      if (manualStopRef.current || unmountedRef.current) {
        clearAllTimers();
        setActiveMode("idle");
        return;
      }

      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        if (!manualStopRef.current && !unmountedRef.current) {
          startFallbackSession();
        }
      }, RESTART_DELAY_MS);
    };

    try {
      recognitionRef.current = rec;
      setActiveMode("fallback");
      resetSilenceTimer();
      rec.start();
    } catch {
      recognitionRef.current = null;
      manualStopRef.current = true;
      clearAllTimers();
      setActiveMode("idle");
    }
  }, [clearAllTimers, resetSilenceTimer, setActiveMode, stopFallbackRecognition]);

  const startWhisperRecording = React.useCallback(async () => {
    setStatusError(null);
    prefixTextRef.current = valueRef.current.trim();
    audioChunksRef.current = [];
    discardRecordingRef.current = false;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      showTempError(
        localeRef.current === "ar"
          ? "تعذر الوصول إلى الميكروفون. تحقق من الأذونات."
          : "Microphone access denied or unavailable."
      );
      return;
    }

    if (unmountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    mediaStreamRef.current = stream;
    const mimeType = pickSupportedMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      stopMediaTracks();
      whisperUnavailableRef.current = true;
      if (getSpeechRecognitionCtor()) {
        accumulatedFinalRef.current = "";
        manualStopRef.current = false;
        startFallbackSession();
      } else {
        showTempError(
          localeRef.current === "ar"
            ? "المتصفح لا يدعم تسجيل الصوت."
            : "Audio recording is not supported in this browser."
        );
      }
      return;
    }

    mediaRecorderRef.current = recorder;
    setElapsedSec(0);
    setActiveMode("recording");

    const startedAt = Date.now();
    recordTimerRef.current = setInterval(() => {
      if (!unmountedRef.current) {
        setElapsedSec(Math.min(MAX_RECORDING_SECONDS, Math.floor((Date.now() - startedAt) / 1000)));
      }
    }, 500);

    maxDurationTimerRef.current = setTimeout(() => {
      if (modeRef.current === "recording") {
        stopMediaRecorderAndTranscribe();
      }
    }, MAX_RECORDING_SECONDS * 1000);

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        audioChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      clearAllTimers();
      const wasDiscarded = discardRecordingRef.current;
      const recordedMime = recorder.mimeType || mimeType || "audio/webm";
      const chunks = audioChunksRef.current;
      audioChunksRef.current = [];
      mediaRecorderRef.current = null;
      stopMediaTracks();

      if (wasDiscarded || unmountedRef.current) {
        setActiveMode("idle");
        return;
      }

      const blob = new Blob(chunks, { type: recordedMime });
      if (blob.size === 0) {
        setActiveMode("idle");
        return;
      }

      setActiveMode("transcribing");
      const filename = `voice.${extForMime(recordedMime)}`;
      void transcribeAudioEndpoint(blob, localeRef.current, filename)
        .then((res) => {
          if (unmountedRef.current || discardRecordingRef.current) return;
          if (res.text) {
            const combined = joinChunks(prefixTextRef.current, res.text);
            // Strictly manual Send: ONLY fill the composer input, NEVER auto-submit
            onTranscriptRef.current(combined);
          }
          setActiveMode("idle");
        })
        .catch((err) => {
          if (unmountedRef.current || discardRecordingRef.current) return;
          if (err instanceof TranscriptionUnavailableError) {
            whisperUnavailableRef.current = true;
            setActiveMode("idle");
            showTempError(
              getSpeechRecognitionCtor()
                ? localeRef.current === "ar"
                  ? "خدمة Whisper غير متاحة — تم التحويل للإملاء المحلي."
                  : "Whisper unavailable — switched to browser dictation."
                : err.message
            );
            return;
          }
          setActiveMode("idle");
          showTempError(
            err instanceof Error
              ? err.message
              : localeRef.current === "ar"
                ? "فشل تحويل الصوت إلى نص."
                : "Failed to transcribe audio."
          );
        });
    };

    try {
      recorder.start();
    } catch {
      clearAllTimers();
      mediaRecorderRef.current = null;
      stopMediaTracks();
      setActiveMode("idle");
    }
  }, [
    clearAllTimers,
    setActiveMode,
    showTempError,
    startFallbackSession,
    stopMediaRecorderAndTranscribe,
    stopMediaTracks,
  ]);

  // Stop cleanly when Send / Enter triggers `stopSignal`
  React.useEffect(() => {
    if (stopSignal === lastStopSignalRef.current) return;
    lastStopSignalRef.current = stopSignal;
    if (modeRef.current === "recording" || modeRef.current === "transcribing") {
      abortMediaRecorder();
    } else if (modeRef.current === "fallback" || !manualStopRef.current) {
      stopFallbackRecognition("stop");
    }
  }, [stopSignal, abortMediaRecorder, stopFallbackRecognition]);

  React.useEffect(() => {
    if (!disabled) return;
    if (modeRef.current === "recording") {
      abortMediaRecorder();
    } else if (modeRef.current === "fallback") {
      stopFallbackRecognition("stop");
    }
  }, [disabled, abortMediaRecorder, stopFallbackRecognition]);

  React.useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) clearTimeout(errorTimerRef.current);
      discardRecordingRef.current = true;
      manualStopRef.current = true;
      clearAllTimers();
      const rec = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (rec && rec.state !== "inactive") {
        try {
          rec.ondataavailable = null;
          rec.onstop = null;
          rec.stop();
        } catch {
          // ignore
        }
      }
      stopMediaTracks();
      detachRecognition("abort");
    };
  }, [clearAllTimers, detachRecognition, stopMediaTracks]);

  if (!hasMediaRecorder && !hasSpeechRec) return null;

  const isListening = mode === "recording" || mode === "fallback";
  const isTranscribing = mode === "transcribing";

  const handleToggle = () => {
    if (disabled || isTranscribing) return;

    if (modeRef.current === "recording") {
      stopMediaRecorderAndTranscribe();
      return;
    }

    if (modeRef.current === "fallback") {
      const finalText = joinChunks(prefixTextRef.current, accumulatedFinalRef.current);
      stopFallbackRecognition("stop");
      if (finalText) {
        onTranscriptRef.current(finalText);
      }
      return;
    }

    // Prefer Groq Whisper via MediaRecorder; fall back to SpeechRecognition if unsupported/503
    if (hasMediaRecorder && !whisperUnavailableRef.current) {
      void startWhisperRecording();
      return;
    }

    if (hasSpeechRec) {
      prefixTextRef.current = valueRef.current.trim();
      accumulatedFinalRef.current = "";
      manualStopRef.current = false;
      setInterimText("");
      setStatusError(null);
      startFallbackSession();
    }
  };

  const label =
    mode === "recording"
      ? locale === "ar"
        ? "جاري التسجيل... اضغط لإيقاف والتحويل لنص"
        : "Recording... click to stop & transcribe"
      : mode === "transcribing"
        ? locale === "ar"
          ? "جارٍ تحويل الصوت إلى نص…"
          : "Transcribing audio…"
        : mode === "fallback"
          ? locale === "ar"
            ? "إيقاف التسجيل — راجع النص ثم اضغط إرسال"
            : "Stop recording — review text then press Send"
          : locale === "ar"
            ? "إدخال صوتي ذكي (Whisper) — مراجعة قبل الإرسال"
            : "Smart voice input (Whisper) — manual send";

  return (
    <div className="relative flex items-center shrink-0">
      {mode === "recording" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-recording-pill"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-surface border border-down/60 px-2.5 py-1 text-[11px] text-text shadow-lg pointer-events-none"
        >
          <span className="w-2 h-2 rounded-full bg-down animate-pulse shrink-0" />
          <span className="font-mono tabular-nums text-down font-semibold">
            {formatTimer(elapsedSec)}
          </span>
          <span className="truncate max-w-[200px]">
            {locale === "ar"
              ? "جاري التسجيل... اضغط لإيقاف والتحويل لنص"
              : "Recording... click to stop & transcribe"}
          </span>
        </div>
      )}

      {mode === "transcribing" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-transcribing-pill"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-surface border border-accent/60 px-2.5 py-1 text-[11px] text-text shadow-lg pointer-events-none"
        >
          <Loader2 className="w-3 h-3 text-accent animate-spin shrink-0" />
          <span>
            {locale === "ar" ? "جارٍ تحويل الصوت إلى نص…" : "Transcribing audio…"}
          </span>
        </div>
      )}

      {mode === "fallback" && (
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

      {mode === "idle" && statusError && (
        <div
          role="alert"
          data-testid="voice-error-pill"
          className="absolute bottom-full mb-2 start-0 max-w-[250px] truncate rounded-lg bg-surface border border-down/60 px-2.5 py-1 text-[11px] text-down shadow-lg pointer-events-none"
        >
          {statusError}
        </div>
      )}

      <button
        type="button"
        data-testid="ai-chat-voice-btn"
        onClick={handleToggle}
        disabled={disabled || isTranscribing}
        aria-pressed={isListening}
        aria-busy={isTranscribing}
        aria-label={label}
        title={label}
        className={`relative w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-60 ${
          isListening
            ? "bg-down/15 border-down text-down"
            : isTranscribing
              ? "bg-accent/15 border-accent text-accent"
              : "bg-surface border-border text-muted hover:text-text hover:border-accent"
        }`}
      >
        {isListening && (
          <span
            data-testid="voice-listening-dot"
            className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-down animate-pulse"
          />
        )}
        {isTranscribing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : isListening ? (
          <Square className="w-3 h-3 fill-current" />
        ) : (
          <Mic className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
};
