"use client";

export const VOICE_AUTO_SEND_STORAGE_KEY = "mersadx:ai-chat:voice-autosend";

const SEND_PHRASE_PATTERNS: Array<{ rx: RegExp; label: string }> = [
  { rx: /(?:^|[\s،,.;:!?؟])(اوكي\s+ارسل)[\s،,.;:!?؟]*$/i, label: "أوكي أرسل" },
  { rx: /(?:^|[\s،,.;:!?؟])(اوكي\s+ابعت)[\s،,.;:!?؟]*$/i, label: "أوكي ابعت" },
  { rx: /(?:^|[\s،,.;:!?؟])(تمام\s+ارسل)[\s،,.;:!?؟]*$/i, label: "تمام أرسل" },
  { rx: /(?:^|[\s،,.;:!?؟])(يلا\s+ارسل)[\s،,.;:!?؟]*$/i, label: "يلا أرسل" },
  { rx: /(?:^|[\s،,.;:!?؟])(ارسل\s+الان)[\s،,.;:!?؟]*$/i, label: "أرسل الآن" },
  { rx: /(?:^|[\s،,.;:!?؟])(ابعت\s+الان)[\s،,.;:!?؟]*$/i, label: "ابعت الآن" },
  { rx: /(?:^|[\s،,.;:!?؟])(ok\s+send)[\s،,.;:!?؟]*$/i, label: "ok send" },
  { rx: /(?:^|[\s،,.;:!?؟])(okay\s+send)[\s،,.;:!?؟]*$/i, label: "okay send" },
  { rx: /(?:^|[\s،,.;:!?؟])(send\s+it)[\s،,.;:!?؟]*$/i, label: "send it" },
  { rx: /(?:^|[\s،,.;:!?؟])(send\s+now)[\s،,.;:!?؟]*$/i, label: "send now" },
];

function normalizeForMatch(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

/**
 * Detect and strip an explicit trailing voice send command (AR/EN, diacritic/case insensitive).
 * Maps the normalized match span back onto the original string to preserve user spelling/casing.
 */
export function stripTrailingSendPhrase(raw: string): {
  text: string;
  matched: boolean;
  phrase: string | null;
} {
  const original = raw.trim();
  if (!original) return { text: "", matched: false, phrase: null };

  // Build normalized string with index mapping back to original characters
  const normChars: string[] = [];
  const origIdx: number[] = [];
  for (let i = 0; i < original.length; i++) {
    const ch = original[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    normChars.push(normalizeForMatch(ch));
    origIdx.push(i);
  }
  const normalized = normChars.join("");

  for (const { rx, label } of SEND_PHRASE_PATTERNS) {
    const m = rx.exec(normalized);
    if (!m || m.index === undefined) continue;
    const cutStart = origIdx[m.index] ?? original.length;
    const cleaned = original.slice(0, cutStart).replace(/[\s،,.;:!?؟]+$/g, "").trim();
    return { text: cleaned, matched: true, phrase: label };
  }

  return { text: original, matched: false, phrase: null };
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
