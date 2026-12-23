"use client";

import * as React from "react";
import { Mic, MicOff } from "lucide-react";
import type { ChatSlotProps } from "@/lib/ai-chat/types";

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

export const VoiceInputButton: React.FC<ChatSlotProps["voice_input"]> = ({
  locale,
  disabled,
  onTranscript,
}) => {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [interimText, setInterimText] = React.useState("");
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const finalBufferRef = React.useRef("");
  const committedRef = React.useRef(false);

  React.useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

  const stopListening = React.useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore stop errors when already ended
      }
    }
    setListening(false);
    setInterimText("");
  }, []);

  React.useEffect(() => {
    if (disabled && listening) {
      stopListening();
    }
  }, [disabled, listening, stopListening]);

  React.useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          if (typeof rec.abort === "function") rec.abort();
          else rec.stop();
        } catch {
          // ignore unmount cleanup errors
        }
      }
    };
  }, []);

  if (!supported) return null;

  const commitFinal = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || committedRef.current) return;
    committedRef.current = true;
    onTranscript(trimmed);
  };

  const handleToggle = () => {
    if (disabled) return;
    if (listening) {
      const buffered = finalBufferRef.current;
      stopListening();
      if (buffered.trim()) {
        commitFinal(buffered);
      }
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    finalBufferRef.current = "";
    committedRef.current = false;
    setInterimText("");

    const rec = new Ctor();
    rec.lang = locale === "ar" ? "ar-SA" : "en-US";
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript ?? "";
        if (res?.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      if (finalChunk.trim()) {
        finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
        commitFinal(finalBufferRef.current);
      }
      setInterimText(interim.trim());
    };

    rec.onerror = () => {
      stopListening();
    };

    rec.onend = () => {
      const buffered = finalBufferRef.current;
      recognitionRef.current = null;
      setListening(false);
      setInterimText("");
      if (buffered.trim()) {
        commitFinal(buffered);
      }
    };

    try {
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  };

  const label = listening
    ? locale === "ar"
      ? "إيقاف الإدخال الصوتي"
      : "Stop voice input"
    : locale === "ar"
      ? "إدخال صوتي مجاني"
      : "Free voice input";

  return (
    <div className="relative flex items-center shrink-0">
      {listening && interimText && (
        <div
          role="status"
          aria-live="polite"
          data-testid="voice-interim-preview"
          className="absolute bottom-full mb-2 start-0 max-w-[240px] truncate rounded-lg bg-surface border border-accent px-2.5 py-1 text-[11px] text-text shadow-lg pointer-events-none"
        >
          {interimText}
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
        {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};
