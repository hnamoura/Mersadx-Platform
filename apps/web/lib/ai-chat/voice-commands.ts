"use client";

export const VOICE_AUTO_SEND_STORAGE_KEY = "mersadx:ai-chat:voice-autosend";

// Mirrors backend `_TRAILING_SEND_CMD_RE` in apps/api/ai_chat.py
export const TRAILING_SEND_PHRASE_RE =
  /(?:^|(?<=[\s،,.;:!?؟\-]))(?:\s*[،,.\-!]*\s*)(?:و?\s*(?:أوكي|اوكي|أوك|اوك|وكي|وكى|تمام|يلا|خلاص)\s*(?:أرسل|ارسل|ابعت|أبعت|إرسال|ارسال)|(?:أرسل|ارسل|ابعت)\s*(?:الآن|الان)|ok(?:ay)?\s*send|send\s*(?:it|now))\s*[.!?،,]*$/i;

const CANONICAL_SEND_LABELS: Array<{ rx: RegExp; label: string }> = [
  { rx: /(?:اوكي|اوك|وكي)\s*(?:ارسل|ارسال)$/i, label: "أوكي أرسل" },
  { rx: /(?:اوكي|اوك|وكي)\s*(?:ابعت)$/i, label: "أوكي ابعت" },
  { rx: /تمام\s*(?:ارسل|ارسال|ابعت)$/i, label: "تمام أرسل" },
  { rx: /يلا\s*(?:ارسل|ارسال|ابعت)$/i, label: "يلا أرسل" },
  { rx: /خلاص\s*(?:ارسل|ارسال|ابعت)$/i, label: "خلاص أرسل" },
  { rx: /(?:ارسل|ابعت)\s*الان$/i, label: "أرسل الآن" },
  { rx: /okay\s*send$/i, label: "okay send" },
  { rx: /ok\s*send$/i, label: "ok send" },
  { rx: /send\s*it$/i, label: "send it" },
  { rx: /send\s*now$/i, label: "send now" },
];

function normalizeArabicText(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

function resolveSendLabel(matchedRaw: string): string {
  const norm = normalizeArabicText(
    matchedRaw.replace(/^[\s،,.;:!?؟\-]+|[\s،,.;:!?؟\-]+$/g, "").replace(/\s+/g, " ")
  );
  for (const { rx, label } of CANONICAL_SEND_LABELS) {
    if (rx.test(norm)) return label;
  }
  return matchedRaw.replace(/^[\s،,.;:!?؟\-]+|[\s،,.;:!?؟\-]+$/g, "").trim();
}

/**
 * Detect and strip an explicit trailing voice send command (AR/EN, diacritic/case insensitive).
 * Handles Whisper variants like "وكى أرسل", "وكي ارسل", "أوك أرسل", "و أوكي إرسال", "ok send".
 */
export function stripTrailingSendPhrase(raw: string): {
  text: string;
  matched: boolean;
  phrase: string | null;
} {
  const original = raw.trim();
  if (!original) return { text: "", matched: false, phrase: null };

  // Strip diacritics/tatweel while keeping original index map for accurate slicing
  const cleanChars: string[] = [];
  const origIdx: number[] = [];
  for (let i = 0; i < original.length; i++) {
    const ch = original[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    cleanChars.push(ch);
    origIdx.push(i);
  }
  const diacriticFree = cleanChars.join("");

  const m = TRAILING_SEND_PHRASE_RE.exec(diacriticFree);
  if (!m || m.index === undefined) {
    return { text: original, matched: false, phrase: null };
  }

  const cutStart = origIdx[m.index] ?? original.length;
  const cleaned = original.slice(0, cutStart).replace(/[\s،,.;:!?؟\-]+$/g, "").trim();
  const matchedSlice = original.slice(cutStart);
  return {
    text: cleaned,
    matched: true,
    phrase: resolveSendLabel(matchedSlice),
  };
}

export function joinVoiceChunks(...parts: string[]): string {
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
export function appendFinalNoDup(accumulated: string, phrase: string): string {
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

export function readVoiceAutoSendPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(VOICE_AUTO_SEND_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
    return true;
  } catch {
    return true;
  }
}

export function writeVoiceAutoSendPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VOICE_AUTO_SEND_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage quota errors
  }
}
