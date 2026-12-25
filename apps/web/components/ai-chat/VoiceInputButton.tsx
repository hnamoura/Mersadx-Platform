"use client";

import * as React from "react";
import { Loader2, Mic, Square } from "lucide-react";
import {
  transcribeAudioEndpoint,
  TranscriptionUnavailableError,
} from "@/lib/ai-chat/tier2-client";
import {
  appendFinalNoDup,
  joinVoiceChunks,
  readVoiceAutoSendPref,
  stripTrailingSendPhrase,
  writeVoiceAutoSendPref,
} from "@/lib/ai-chat/voice-commands";
import type { ChatSlotProps } from "@/lib/ai-chat/types";

const MAX_RECORDING_SECONDS = 45;
const SILENCE_TRIGGER_MS = 2_500;
const COUNTDOWN_SECONDS = 2;
const VAD_POLL_MS = 120;
const VAD_RMS_THRESHOLD = 0.025;
const RESTART_DELAY_MS = 120;
const RECORDER_TIMESLICE_MS = 250;
const TRAILING_SILENCE_GRACE_MS = 600;
const MIC_WARMUP_SETTLE_MS = 120;
const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

export interface TimedAudioChunk {
  blob: Blob;
  timestampMs: number;
}

/**
 * Drop trailing silent MediaRecorder chunks recorded more than `graceMs` after `lastSpeechAtMs`.
 * Always retains `chunks[0]` (container init/header segment) so WebM/MP4 stays valid.
 */
export function trimTrailingSilentChunks(
  chunks: TimedAudioChunk[],
  lastSpeechAtMs: number,
  graceMs = TRAILING_SILENCE_GRACE_MS
): Blob[] {
  if (chunks.length === 0) return [];
  if (chunks.length === 1) return [chunks[0].blob];
  if (lastSpeechAtMs <= 0) return chunks.map((c) => c.blob);
  const cutoffMs = lastSpeechAtMs + graceMs;
  const kept: Blob[] = [chunks[0].blob];
  for (let i = 1; i < chunks.length; i++) {
    if (chunks[i].timestampMs <= cutoffMs) {
      kept.push(chunks[i].blob);
    }
  }
  return kept;
}

const VOICE_DRAFT_CANCEL_RE =
  /^(?:الغاء|إلغاء|امسح\s+الكلام|امسح|كنسل|cancel\s+draft|cancel|clear\s+draft|abort)[.!?،,\s]*$/i;

function isVoiceDraftCancelPhrase(raw: string): boolean {
  const folded = raw
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا");
  return VOICE_DRAFT_CANCEL_RE.test(folded);
}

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
  const MR = (
    window as unknown as { MediaRecorder?: { isTypeSupported?: (t: string) => boolean } }
  ).MediaRecorder;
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

export const VoiceInputButton: React.FC<ChatSlotProps["voice_input"]> = ({
  locale,
  disabled,
  value,
  stopSignal,
  onTranscript,
  onAutoSubmit,
  onListeningChange,
}) => {
  const [hasMediaRecorder, setHasMediaRecorder] = React.useState(false);
  const [hasSpeechRec, setHasSpeechRec] = React.useState(false);
  const [mode, setMode] = React.useState<
    "idle" | "initializing" | "recording" | "countdown" | "transcribing" | "fallback"
  >("idle");
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [countdownSec, setCountdownSec] = React.useState(COUNTDOWN_SECONDS);
  const [interimText, setInterimText] = React.useState("");
  const [statusError, setStatusError] = React.useState<string | null>(null);
  const [autoSendEnabled, setAutoSendEnabled] = React.useState(true);
  const [warmupFlash, setWarmupFlash] = React.useState(false);

  const whisperUnavailableRef = React.useRef(false);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const vadDataRef = React.useRef<Uint8Array<ArrayBuffer> | null>(null);
  const audioChunksRef = React.useRef<TimedAudioChunk[]>([]);

  const recordTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const maxDurationTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const warmupTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const warmupFlashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const vadTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const errorTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = React.useRef(true);
  const restartTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefixTextRef = React.useRef("");
  const accumulatedFinalRef = React.useRef("");
  const liveInterimRef = React.useRef("");
  const hasSpokenRef = React.useRef(false);
  const lastSpeechAtRef = React.useRef(0);
  const pendingActionRef = React.useRef<"manual" | "auto" | "discard">("manual");
  const stripCommandRef = React.useRef(false);
  const finalizedOnceRef = React.useRef(false);
  const autoSendRef = React.useRef(true);

  const unmountedRef = React.useRef(false);
  const modeRef = React.useRef<
    "idle" | "initializing" | "recording" | "countdown" | "transcribing" | "fallback"
  >("idle");
  const onTranscriptRef = React.useRef(onTranscript);
  const onAutoSubmitRef = React.useRef(onAutoSubmit);
  const onListeningChangeRef = React.useRef(onListeningChange);
  const valueRef = React.useRef(value ?? "");
  const lastStopSignalRef = React.useRef(stopSignal);
  const localeRef = React.useRef(locale);

  onTranscriptRef.current = onTranscript;
  onAutoSubmitRef.current = onAutoSubmit;
  onListeningChangeRef.current = onListeningChange;
  valueRef.current = value ?? "";
  localeRef.current = locale;
  autoSendRef.current = autoSendEnabled;

  React.useEffect(() => {
    setHasMediaRecorder(canUseMediaRecorder());
    setHasSpeechRec(Boolean(getSpeechRecognitionCtor()));
    setAutoSendEnabled(readVoiceAutoSendPref());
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

  const clearCountdownTimer = React.useCallback(() => {
    if (countdownTimerRef.current !== null) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const clearAllTimers = React.useCallback(() => {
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
    if (warmupTimerRef.current !== null) {
      clearTimeout(warmupTimerRef.current);
      warmupTimerRef.current = null;
    }
    if (warmupFlashTimerRef.current !== null) {
      clearTimeout(warmupFlashTimerRef.current);
      warmupFlashTimerRef.current = null;
    }
    if (vadTimerRef.current !== null) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    clearCountdownTimer();
  }, [clearCountdownTimer]);

  const setActiveMode = React.useCallback(
    (
      next:
        | "idle"
        | "initializing"
        | "recording"
        | "countdown"
        | "transcribing"
        | "fallback"
    ) => {
      modeRef.current = next;
      if (!unmountedRef.current) setMode(next);
      onListeningChangeRef.current?.(
        next === "recording" || next === "countdown" || next === "fallback"
      );
    },
    []
  );

  const stopAudioAnalyser = React.useCallback(() => {
    analyserRef.current = null;
    vadDataRef.current = null;
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      try {
        void ctx.close();
      } catch {
        // ignore close errors
      }
    }
  }, []);

  const stopMediaTracks = React.useCallback(() => {
    stopAudioAnalyser();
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
  }, [stopAudioAnalyser]);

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

  const getCurrentLiveText = React.useCallback((): string => {
    return joinVoiceChunks(
      prefixTextRef.current,
      accumulatedFinalRef.current,
      liveInterimRef.current
    );
  }, []);

  const deliverFinalText = React.useCallback(
    (rawText: string, intent: "manual" | "auto", stripCmd: boolean) => {
      const cleaned = stripCmd
        ? stripTrailingSendPhrase(rawText).text
        : rawText.trim();
      if (!cleaned) return;
      if (intent === "auto" && onAutoSubmitRef.current) {
        onTranscriptRef.current("");
        onAutoSubmitRef.current(cleaned);
      } else {
        onTranscriptRef.current(cleaned);
      }
    },
    []
  );

  const finishCapture = React.useCallback(
    (intent: "manual" | "auto" | "discard", stripSendCmd = false) => {
      if (finalizedOnceRef.current && intent !== "discard") return;
      finalizedOnceRef.current = true;
      pendingActionRef.current = intent;
      stripCommandRef.current = stripSendCmd;
      manualStopRef.current = true;
      clearAllTimers();
      detachRecognition(
        intent === "discard" && unmountedRef.current ? "abort" : "stop"
      );
      if (!unmountedRef.current) setInterimText("");

      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          if (intent === "discard") {
            rec.ondataavailable = null;
            rec.onstop = null;
            rec.stop();
            mediaRecorderRef.current = null;
            audioChunksRef.current = [];
            stopMediaTracks();
            setActiveMode("idle");
            return;
          }
          rec.stop();
          return;
        } catch {
          mediaRecorderRef.current = null;
          stopMediaTracks();
        }
      }

      stopMediaTracks();
      setActiveMode("idle");
      if (intent === "discard") return;
      const liveText = getCurrentLiveText();
      if (liveText) {
        deliverFinalText(liveText, intent, stripSendCmd);
      }
    },
    [
      clearAllTimers,
      deliverFinalText,
      detachRecognition,
      getCurrentLiveText,
      setActiveMode,
      stopMediaTracks,
    ]
  );

  const cancelCountdownResume = React.useCallback(() => {
    if (modeRef.current !== "countdown") return;
    clearCountdownTimer();
    lastSpeechAtRef.current = Date.now();
    if (!unmountedRef.current) setCountdownSec(COUNTDOWN_SECONDS);
    setActiveMode(mediaRecorderRef.current ? "recording" : "fallback");
  }, [clearCountdownTimer, setActiveMode]);

  const startCountdown = React.useCallback(() => {
    if (
      modeRef.current === "countdown" ||
      modeRef.current === "transcribing" ||
      modeRef.current === "initializing" ||
      modeRef.current === "idle" ||
      !autoSendRef.current ||
      !hasSpokenRef.current ||
      !onAutoSubmitRef.current
    ) {
      return;
    }
    if (!unmountedRef.current) setCountdownSec(COUNTDOWN_SECONDS);
    setActiveMode("countdown");

    let remaining = COUNTDOWN_SECONDS;
    clearCountdownTimer();
    countdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearCountdownTimer();
        finishCapture("auto", true);
        return;
      }
      if (!unmountedRef.current) setCountdownSec(remaining);
    }, 1000);
  }, [clearCountdownTimer, finishCapture, setActiveMode]);

  const startSilenceWatcher = React.useCallback(() => {
    if (vadTimerRef.current !== null) clearInterval(vadTimerRef.current);
    vadTimerRef.current = setInterval(() => {
      if (manualStopRef.current || unmountedRef.current) return;
      const analyser = analyserRef.current;
      const buf = vadDataRef.current;
      if (analyser && buf) {
        try {
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / buf.length);
          if (rms >= VAD_RMS_THRESHOLD) {
            hasSpokenRef.current = true;
            lastSpeechAtRef.current = Date.now();
            if (modeRef.current === "countdown") {
              cancelCountdownResume();
            }
            return;
          }
        } catch {
          // ignore analyser read errors
        }
      }

      if (
        autoSendRef.current &&
        hasSpokenRef.current &&
        modeRef.current !== "countdown" &&
        modeRef.current !== "transcribing" &&
        Date.now() - lastSpeechAtRef.current >= SILENCE_TRIGGER_MS
      ) {
        startCountdown();
      }
    }, VAD_POLL_MS);
  }, [cancelCountdownResume, startCountdown]);

  const setupAudioAnalyser = React.useCallback((stream: MediaStream) => {
    try {
      const AC =
        (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      vadDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // Gracefully rely on live transcript timestamps if AudioContext unavailable
    }
  }, []);

  const startLiveSpeechTrack = React.useCallback(
    (isFallbackOnly: boolean) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor || manualStopRef.current || unmountedRef.current) return;

      const rec = new Ctor();
      rec.lang = localeRef.current === "ar" ? "ar-SA" : "en-US";
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event) => {
        if (manualStopRef.current || unmountedRef.current) return;

        const results = event.results;
        const total = results?.length ?? 0;
        const startIdx = Math.max(0, Math.min(event.resultIndex ?? 0, total));
        const interimParts: string[] = [];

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
        liveInterimRef.current = interim;
        setInterimText(interim);

        const combined = getCurrentLiveText();
        if (!combined) return;

        // Mark active speech and immediately cancel any countdown when user resumes talking
        hasSpokenRef.current = true;
        lastSpeechAtRef.current = Date.now();
        if (modeRef.current === "countdown") {
          cancelCountdownResume();
        }

        // Trigger 0: Voice draft cancel ("إلغاء" / "امسح الكلام" / "cancel draft")
        const speechBody = joinVoiceChunks(accumulatedFinalRef.current, interim);
        if (isVoiceDraftCancelPhrase(speechBody) || isVoiceDraftCancelPhrase(interim)) {
          prefixTextRef.current = "";
          accumulatedFinalRef.current = "";
          liveInterimRef.current = "";
          onTranscriptRef.current("");
          finishCapture("discard", false);
          return;
        }

        // Trigger 1: Explicit voice send phrase ("أوكي أرسل" / "وكى أرسل" / "ok send")
        const cmdCheck = stripTrailingSendPhrase(speechBody);
        if (cmdCheck.matched) {
          // Strip immediately so live preview never displays trailing send commands
          const cleanLive = stripTrailingSendPhrase(combined).text;
          onTranscriptRef.current(cleanLive);
          finishCapture("auto", true);
          return;
        }

        // Stream live words right into the chat input box (deduplicated)
        onTranscriptRef.current(combined);
      };

      rec.onerror = (ev) => {
        const code = String(ev?.error ?? "").toLowerCase();
        if (code === "no-speech" && !manualStopRef.current) return;
        if (FATAL_ERRORS.has(code) && isFallbackOnly) {
          finishCapture("manual", false);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (!unmountedRef.current) setInterimText("");
        liveInterimRef.current = "";

        if (manualStopRef.current || unmountedRef.current) {
          if (isFallbackOnly && !mediaRecorderRef.current) {
            clearAllTimers();
            setActiveMode("idle");
          }
          return;
        }

        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null;
          if (!manualStopRef.current && !unmountedRef.current) {
            startLiveSpeechTrack(isFallbackOnly);
          }
        }, RESTART_DELAY_MS);
      };

      try {
        recognitionRef.current = rec;
        if (isFallbackOnly) {
          setActiveMode("fallback");
          startSilenceWatcher();
        }
        rec.start();
      } catch {
        recognitionRef.current = null;
        if (isFallbackOnly) {
          manualStopRef.current = true;
          clearAllTimers();
          setActiveMode("idle");
        }
      }
    },
    [
      cancelCountdownResume,
      clearAllTimers,
      finishCapture,
      getCurrentLiveText,
      setActiveMode,
      startSilenceWatcher,
    ]
  );

  const startDualTrackRecording = React.useCallback(async () => {
    setStatusError(null);
    prefixTextRef.current = valueRef.current.trim();
    accumulatedFinalRef.current = "";
    liveInterimRef.current = "";
    hasSpokenRef.current = false;
    lastSpeechAtRef.current = Date.now();
    pendingActionRef.current = "manual";
    stripCommandRef.current = false;
    finalizedOnceRef.current = false;
    manualStopRef.current = false;
    audioChunksRef.current = [];
    setInterimText("");
    setElapsedSec(0);
    setActiveMode("initializing");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      manualStopRef.current = true;
      setActiveMode("idle");
      showTempError(
        localeRef.current === "ar"
          ? "تعذر الوصول إلى الميكروفون. تحقق من الأذونات."
          : "Microphone access denied or unavailable."
      );
      return;
    }

    if (unmountedRef.current || manualStopRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      setActiveMode("idle");
      return;
    }

    mediaStreamRef.current = stream;
    setupAudioAnalyser(stream);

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
        startLiveSpeechTrack(true);
      } else {
        setActiveMode("idle");
        showTempError(
          localeRef.current === "ar"
            ? "المتصفح لا يدعم تسجيل الصوت."
            : "Audio recording is not supported in this browser."
        );
      }
      return;
    }

    mediaRecorderRef.current = recorder;

    const playWarmupCue = () => {
      try {
        const ctx = audioCtxRef.current;
        if (ctx && ctx.state !== "closed") {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.value = 660;
          gain.gain.value = 0.03;
          osc.connect(gain);
          gain.connect(ctx.destination);
          const now = ctx.currentTime;
          osc.start(now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
          osc.stop(now + 0.075);
        }
      } catch {
        // Ignore audio cue errors in restricted/headless environments
      }
      if (!unmountedRef.current) {
        setWarmupFlash(true);
        if (warmupFlashTimerRef.current !== null) clearTimeout(warmupFlashTimerRef.current);
        warmupFlashTimerRef.current = setTimeout(() => {
          warmupFlashTimerRef.current = null;
          if (!unmountedRef.current) setWarmupFlash(false);
        }, 280);
      }
    };

    let didEnterRecording = false;
    const activateRecordingUI = () => {
      if (
        unmountedRef.current ||
        manualStopRef.current ||
        pendingActionRef.current === "discard"
      ) {
        return;
      }
      lastSpeechAtRef.current = Date.now();
      setElapsedSec(0);
      setActiveMode("recording");
      playWarmupCue();

      const startedAt = Date.now();
      recordTimerRef.current = setInterval(() => {
        if (!unmountedRef.current) {
          setElapsedSec(
            Math.min(MAX_RECORDING_SECONDS, Math.floor((Date.now() - startedAt) / 1000))
          );
        }
      }, 500);

      maxDurationTimerRef.current = setTimeout(() => {
        if (modeRef.current === "recording" || modeRef.current === "countdown") {
          finishCapture(autoSendRef.current ? "auto" : "manual", true);
        }
      }, MAX_RECORDING_SECONDS * 1000);

      // Start SpeechRecognition cleanly in parallel once mic capture is genuinely live
      if (getSpeechRecognitionCtor()) {
        startLiveSpeechTrack(false);
      }
      // Track B: RMS silence detector (VAD) for smart 2.5s silence -> 2s countdown auto-send
      startSilenceWatcher();
    };

    const enterRecordingState = () => {
      if (
        didEnterRecording ||
        unmountedRef.current ||
        manualStopRef.current ||
        pendingActionRef.current === "discard"
      ) {
        return;
      }
      didEnterRecording = true;
      // Wait 120ms audio pipeline settle before flipping "جاري فتح الميكروفون..." -> "تحدث الآن..."
      warmupTimerRef.current = setTimeout(() => {
        warmupTimerRef.current = null;
        activateRecordingUI();
      }, MIC_WARMUP_SETTLE_MS);
    };

    recorder.onstart = enterRecordingState;

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        audioChunksRef.current.push({ blob: ev.data, timestampMs: Date.now() });
      }
    };

    recorder.onstop = () => {
      clearAllTimers();
      const intent = pendingActionRef.current;
      const stripCmd = stripCommandRef.current;
      const recordedMime = recorder.mimeType || mimeType || "audio/webm";
      const timedChunks = audioChunksRef.current;
      audioChunksRef.current = [];
      mediaRecorderRef.current = null;
      stopMediaTracks();

      const liveFallbackText = getCurrentLiveText();

      if (intent === "discard" || unmountedRef.current) {
        setActiveMode("idle");
        return;
      }

      // Drop trailing dead-air chunks (>600ms after lastSpeechAtMs) when auto-finalizing,
      // always preserving chunks[0] so the container header stays valid.
      const blobs =
        intent === "auto"
          ? trimTrailingSilentChunks(
              timedChunks,
              lastSpeechAtRef.current,
              TRAILING_SILENCE_GRACE_MS
            )
          : timedChunks.map((c) => c.blob);
      const blob = new Blob(blobs, { type: recordedMime });
      if (blob.size === 0) {
        setActiveMode("idle");
        if (liveFallbackText) {
          deliverFinalText(liveFallbackText, intent, stripCmd);
        }
        return;
      }

      setActiveMode("transcribing");
      const filename = `voice.${extForMime(recordedMime)}`;
      void transcribeAudioEndpoint(blob, localeRef.current, filename, {
        stripSendCommand: stripCmd,
      })
        .then((res) => {
          if (unmountedRef.current || pendingActionRef.current === "discard") return;
          const useWhisper = !res.rejected_garble && Boolean(res.text);
          const polished = useWhisper
            ? joinVoiceChunks(prefixTextRef.current, res.text)
            : liveFallbackText;
          setActiveMode("idle");
          if (polished) {
            deliverFinalText(polished, intent, stripCmd);
          } else if (res.rejected_garble) {
            showTempError(
              localeRef.current === "ar"
                ? "لم يتضح الصوت — حاول التحدث مجدداً."
                : "Audio was unclear — please try again."
            );
          }
        })
        .catch((err) => {
          if (unmountedRef.current || pendingActionRef.current === "discard") return;
          if (err instanceof TranscriptionUnavailableError) {
            whisperUnavailableRef.current = true;
            setActiveMode("idle");
            if (liveFallbackText) {
              deliverFinalText(liveFallbackText, intent, stripCmd);
            } else {
              showTempError(
                getSpeechRecognitionCtor()
                  ? localeRef.current === "ar"
                    ? "خدمة Whisper غير متاحة — تم التحويل للإملاء المحلي."
                    : "Whisper unavailable — switched to browser dictation."
                  : err.message
              );
            }
            return;
          }
          setActiveMode("idle");
          if (liveFallbackText) {
            // Gracefully fall back to live preview transcript when Whisper fails
            deliverFinalText(liveFallbackText, intent, stripCmd);
          } else {
            showTempError(
              err instanceof Error
                ? err.message
                : localeRef.current === "ar"
                  ? "فشل تحويل الصوت إلى نص."
                  : "Failed to transcribe audio."
            );
          }
        });
    };

    try {
      recorder.start(RECORDER_TIMESLICE_MS);
    } catch {
      clearAllTimers();
      mediaRecorderRef.current = null;
      stopMediaTracks();
      setActiveMode("idle");
    }
  }, [
    clearAllTimers,
    deliverFinalText,
    finishCapture,
    getCurrentLiveText,
    setActiveMode,
    setupAudioAnalyser,
    showTempError,
    startLiveSpeechTrack,
    startSilenceWatcher,
    stopMediaTracks,
  ]);

  // Stop & discard cleanly when parent submits manually via Send / Enter (`stopSignal`)
  React.useEffect(() => {
    if (stopSignal === lastStopSignalRef.current) return;
    lastStopSignalRef.current = stopSignal;
    if (modeRef.current !== "idle") {
      finishCapture("discard", false);
    }
  }, [stopSignal, finishCapture]);

  React.useEffect(() => {
    if (!disabled) return;
    if (modeRef.current === "recording" || modeRef.current === "countdown" || modeRef.current === "fallback") {
      finishCapture("discard", false);
    }
  }, [disabled, finishCapture]);

  React.useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) clearTimeout(errorTimerRef.current);
      pendingActionRef.current = "discard";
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

  const isInitializing = mode === "initializing";
  const isListening =
    mode === "recording" || mode === "countdown" || mode === "fallback";
  const isTranscribing = mode === "transcribing";

  const handleToggleAutoSend = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !autoSendEnabled;
    setAutoSendEnabled(next);
    autoSendRef.current = next;
    writeVoiceAutoSendPref(next);
    if (!next && modeRef.current === "countdown") {
      cancelCountdownResume();
    }
  };

  const handleCancelAndEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    finishCapture("manual", false);
  };

  const handleToggle = () => {
    if (disabled || isTranscribing) return;

    if (modeRef.current === "initializing") {
      manualStopRef.current = true;
      setActiveMode("idle");
      return;
    }

    if (modeRef.current !== "idle") {
      // Clicking Stop always polishes with Whisper and leaves text editable (never auto-sends)
      finishCapture("manual", false);
      return;
    }

    if (hasMediaRecorder && !whisperUnavailableRef.current) {
      void startDualTrackRecording();
      return;
    }

    if (hasSpeechRec) {
      prefixTextRef.current = valueRef.current.trim();
      accumulatedFinalRef.current = "";
      liveInterimRef.current = "";
      hasSpokenRef.current = false;
      lastSpeechAtRef.current = Date.now();
      pendingActionRef.current = "manual";
      stripCommandRef.current = false;
      finalizedOnceRef.current = false;
      manualStopRef.current = false;
      setInterimText("");
      setStatusError(null);
      startLiveSpeechTrack(true);
    }
  };

  const label =
    mode === "initializing"
      ? locale === "ar"
        ? "جاري فتح الميكروفون..."
        : "Opening mic..."
      : mode === "countdown"
        ? locale === "ar"
          ? `إرسال تلقائي خلال ${countdownSec}ث... اضغط للتعديل`
          : `Auto-sending in ${countdownSec}s... click to edit`
        : mode === "recording"
          ? locale === "ar"
            ? "تحدث الآن... اضغط للإيقاف والتعديل أو قل أوكي أرسل"
            : "Speak now... click to stop & edit or say ok send"
          : mode === "transcribing"
            ? locale === "ar"
              ? "جارٍ تحسين النص عبر Whisper…"
              : "Polishing transcript with Whisper…"
            : mode === "fallback"
              ? locale === "ar"
                ? "إيقاف التسجيل — راجع النص أو قل أوكي أرسل"
                : "Stop recording — review text or say ok send"
              : locale === "ar"
                ? "إدخال صوتي مباشر (مع Whisper و«أوكي أرسل»)"
                : "Live voice input (Whisper + 'ok send')";

  return (
    <div className="relative flex items-center shrink-0">
      {mode === "initializing" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-initializing-pill"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-2 whitespace-nowrap rounded-lg bg-surface border border-accent/60 px-2.5 py-1 text-[11px] text-text shadow-lg z-20"
        >
          <Loader2 className="w-3 h-3 text-accent animate-spin shrink-0" />
          <span>{locale === "ar" ? "جاري فتح الميكروفون..." : "Opening mic..."}</span>
        </div>
      )}

      {mode === "recording" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-recording-pill"
          className={`absolute bottom-full mb-2 start-0 flex items-center gap-2 whitespace-nowrap rounded-lg bg-surface border px-2.5 py-1 text-[11px] text-text shadow-lg z-20 transition-colors ${
            warmupFlash ? "border-up ring-2 ring-up/40" : "border-down/60"
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-down animate-pulse shrink-0" />
          <span className="font-mono tabular-nums text-down font-semibold">
            {formatTimer(elapsedSec)}
          </span>
          <span className="truncate max-w-[160px]">
            {locale === "ar" ? "تحدث الآن..." : "Speak now..."}
          </span>
          <button
            type="button"
            data-testid="voice-autosend-toggle"
            onClick={handleToggleAutoSend}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium border transition-colors ${
              autoSendEnabled
                ? "bg-accent/15 border-accent/50 text-accent"
                : "bg-surface-2 border-border text-muted hover:text-text"
            }`}
          >
            {locale === "ar"
              ? autoSendEnabled
                ? "إرسال تلقائي: مفعّل"
                : "إرسال تلقائي: معطّل"
              : autoSendEnabled
                ? "Auto-send: ON"
                : "Auto-send: OFF"}
          </button>
        </div>
      )}

      {mode === "countdown" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-countdown-pill"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-2 whitespace-nowrap rounded-lg bg-surface border border-accent px-2.5 py-1 text-[11px] text-text shadow-lg z-20"
        >
          <span className="w-2 h-2 rounded-full bg-accent animate-pulse shrink-0" />
          <span className="font-semibold text-accent">
            {locale === "ar"
              ? `إرسال تلقائي خلال ${countdownSec}ث...`
              : `Auto-sending in ${countdownSec}s...`}
          </span>
          <button
            type="button"
            data-testid="voice-countdown-cancel-btn"
            onClick={handleCancelAndEdit}
            className="rounded bg-surface-2 hover:bg-surface-3 border border-border px-1.5 py-0.5 text-[10px] font-medium text-text transition-colors"
          >
            {locale === "ar" ? "إلغاء / تعديل" : "Edit"}
          </button>
        </div>
      )}

      {mode === "transcribing" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-transcribing-pill"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-surface border border-accent/60 px-2.5 py-1 text-[11px] text-text shadow-lg pointer-events-none z-20"
        >
          <Loader2 className="w-3 h-3 text-accent animate-spin shrink-0" />
          <span>
            {locale === "ar"
              ? "جارٍ تحسين النص عبر Whisper…"
              : "Polishing with Whisper…"}
          </span>
        </div>
      )}

      {mode === "fallback" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-interim-preview"
          className="absolute bottom-full mb-2 start-0 flex items-center gap-2 max-w-[300px] rounded-lg bg-surface border border-down/60 px-2.5 py-1 text-[11px] text-text shadow-lg z-20"
        >
          <span className="truncate">
            {interimText ||
              (locale === "ar"
                ? "جارٍ الاستماع… قل «أوكي أرسل» أو اضغط إيقاف"
                : "Listening… say 'ok send' or press Stop")}
          </span>
          <button
            type="button"
            data-testid="voice-autosend-toggle"
            onClick={handleToggleAutoSend}
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium border transition-colors ${
              autoSendEnabled
                ? "bg-accent/15 border-accent/50 text-accent"
                : "bg-surface-2 border-border text-muted hover:text-text"
            }`}
          >
            {locale === "ar"
              ? autoSendEnabled
                ? "تلقائي"
                : "يدوي"
              : autoSendEnabled
                ? "Auto"
                : "Manual"}
          </button>
        </div>
      )}

      {mode === "idle" && statusError && (
        <div
          role="alert"
          data-testid="voice-error-pill"
          className="absolute bottom-full mb-2 start-0 max-w-[250px] truncate rounded-lg bg-surface border border-down/60 px-2.5 py-1 text-[11px] text-down shadow-lg pointer-events-none z-20"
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
        aria-busy={isInitializing || isTranscribing}
        aria-label={label}
        title={label}
        className={`relative w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-60 ${
          mode === "countdown"
            ? "bg-accent/15 border-accent text-accent"
            : isListening
              ? "bg-down/15 border-down text-down"
              : isInitializing || isTranscribing
                ? "bg-accent/15 border-accent text-accent"
                : "bg-surface border-border text-muted hover:text-text hover:border-accent"
        }`}
      >
        {isListening && (
          <span
            data-testid="voice-listening-dot"
            className={`absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full animate-pulse ${
              mode === "countdown" ? "bg-accent" : "bg-down"
            }`}
          />
        )}
        {isInitializing || isTranscribing ? (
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
