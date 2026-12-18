"use client";

import * as React from "react";
import { Headphones, MessageSquare, Mic, MicOff, Radio, Send, Volume2, VolumeX, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import type { LiveVoiceState } from "@/lib/live-voice";

export interface LiveChatMessage {
  id: string;
  author: string;
  text: string;
  at: number;
  isHost?: boolean;
}

const QUICK_REACTIONS = ["🚀", "🔥", "📉", "🎯"];

export function LiveRoomPanel({
  roomId,
  isHost,
  roomTitle,
  onTitleChange,
  latencyMs,
  isStale,
  messages,
  onSendMessage,
  onCloseOrStop,
  voice,
}: {
  roomId: string;
  isHost: boolean;
  roomTitle?: string;
  onTitleChange?: (nextTitle: string) => void;
  latencyMs?: number | null;
  isStale?: boolean;
  messages: LiveChatMessage[];
  onSendMessage: (text: string) => void;
  onCloseOrStop: () => void;
  voice?: LiveVoiceState;
}) {
  const { tx } = useLocale();
  const [chatOpen, setChatOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [titleDraft, setTitleDraft] = React.useState(roomTitle ?? "");

  React.useEffect(() => {
    setTitleDraft(roomTitle ?? "");
  }, [roomTitle]);

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean.slice(0, 200));
    setDraft("");
  };

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1.5">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1 rounded-lg border border-up/50 bg-surface/95 backdrop-blur text-xs shadow-lg font-mono">
        <span className={`w-2 h-2 rounded-full ${isStale ? "bg-amber-400" : "bg-up animate-pulse"}`} />
        <Radio className="w-3.5 h-3.5 text-up" />
        <span className="text-up font-bold">
          {isHost ? tx(`تَبث #${roomId}`, `LIVE HOST #${roomId}`) : tx(`بث مباشر #${roomId}`, `LIVE VIEW #${roomId}`)}
        </span>

        {!isHost && latencyMs !== null && latencyMs !== undefined && (
          <span
            dir="ltr"
            className={`px-1.5 py-0.5 rounded text-xs ${
              isStale ? "bg-amber-500/15 text-amber-400" : "bg-surface-2 text-muted"
            }`}
          >
            {isStale ? tx("متأخر/متوقف", "Stale host") : `${latencyMs}ms`}
          </span>
        )}

        {isHost && onTitleChange ? (
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              if (titleDraft.trim() && titleDraft.trim() !== roomTitle) {
                onTitleChange(titleDraft.trim().slice(0, 80));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && titleDraft.trim()) {
                e.currentTarget.blur();
              }
            }}
            maxLength={80}
            placeholder={tx("عنوان البث…", "Stream title…")}
            className="w-36 rounded border border-border bg-bg px-1.5 py-0.5 text-xs font-sans text-text outline-none focus:border-accent"
          />
        ) : (
          roomTitle && <span className="font-sans text-muted truncate max-w-[140px]">{roomTitle}</span>
        )}

        {voice && isHost && (
          <div className="flex items-center gap-1">
            {!voice.voiceActive ? (
              <button
                type="button"
                onClick={() => void voice.startVoice()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border text-muted hover:text-accent hover:border-accent"
                title={tx("تشغيل البث الصوتي P2P", "Start free P2P analyst voice")}
              >
                <Mic className="w-3 h-3" />
                <span>{tx("صوت", "Voice")}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={voice.toggleMicMute}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                    voice.micMuted
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                      : "border-up/60 bg-up/15 text-up"
                  }`}
                  title={voice.micMuted ? tx("إلغاء كتم المايك", "Unmute mic") : tx("كتم المايك", "Mute mic")}
                >
                  {voice.micMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                  <span>{voice.micMuted ? tx("مكتوم", "Muted") : tx("مباشر", "On Air")}</span>
                  {voice.listenerCount > 0 && (
                    <span className="text-[10px] opacity-80">({voice.listenerCount})</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={voice.stopVoice}
                  className="px-1.5 py-0.5 rounded border border-border text-[11px] text-muted hover:text-down"
                  title={tx("إيقاف الصوت", "Stop voice")}
                >
                  {tx("إيقاف", "End")}
                </button>
              </>
            )}
          </div>
        )}

        {voice && !isHost && (
          <div className="flex items-center gap-1">
            <audio ref={voice.remoteAudioRef} autoPlay playsInline className="hidden" />
            {voice.hostVoiceAvailable ? (
              !voice.listenerJoined ? (
                <button
                  type="button"
                  onClick={voice.joinVoice}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-up/60 bg-up/15 text-up hover:bg-up/25"
                  title={tx("الاستماع لصوت المحلل", "Join analyst voice")}
                >
                  <Headphones className="w-3 h-3" />
                  <span>{tx("استماع", "Join Voice")}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={voice.toggleSpeakerMute}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                      voice.speakerMuted
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-400"
                        : "border-accent bg-accent/15 text-accent"
                    }`}
                    title={voice.speakerMuted ? tx("تشغيل السماعة", "Unmute speaker") : tx("كتم السماعة", "Mute speaker")}
                  >
                    {voice.speakerMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    <span>
                      {voice.hostMicMuted
                        ? tx("المحلل مكتوم", "Host muted")
                        : voice.speakerMuted
                        ? tx("مكتوم", "Muted")
                        : tx("متصل", "Listening")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={voice.leaveVoice}
                    className="px-1.5 py-0.5 rounded border border-border text-[11px] text-muted hover:text-down"
                    title={tx("مغادرة الصوت", "Leave voice")}
                  >
                    {tx("خروج", "Leave")}
                  </button>
                </>
              )
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-surface-2 text-[11px] text-muted">
                {tx("بدون صوت", "No audio")}
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setChatOpen((v) => !v)}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
            chatOpen ? "border-accent bg-accent/15 text-accent" : "border-border text-muted hover:text-text"
          }`}
        >
          <MessageSquare className="w-3 h-3" />
          <span>{messages.length}</span>
        </button>

        <button
          type="button"
          onClick={onCloseOrStop}
          className="text-muted hover:text-down"
          title={isHost ? tx("إيقاف البث", "Stop broadcast") : tx("مغادرة البث", "Leave stream")}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {voice?.voiceError && (
        <div className="px-2.5 py-1 rounded border border-down/50 bg-surface/95 text-[11px] text-down shadow">
          {voice.voiceError}
        </div>
      )}

      {chatOpen && (
        <div className="w-72 sm:w-80 rounded-xl border border-border bg-surface/95 backdrop-blur p-2.5 shadow-2xl space-y-2 text-xs">
          <div className="max-h-40 overflow-y-auto space-y-1.5 px-1">
            {messages.length === 0 ? (
              <div className="py-4 text-center text-muted">
                {tx("لا توجد رسائل بعد. شارك رأيك أو تفاعلاً سريعاً!", "No messages yet. Say hello or react below.")}
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="leading-snug">
                  <span className={`font-semibold me-1.5 ${m.isHost ? "text-accent" : "text-text"}`}>
                    {m.author}:
                  </span>
                  <span className="text-text/90 break-words">{m.text}</span>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-1">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onSendMessage(emoji)}
                className="px-2 py-0.5 rounded border border-border bg-bg hover:border-accent"
              >
                {emoji}
              </button>
            ))}
          </div>

          <form onSubmit={submitChat} className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={200}
              placeholder={tx("اكتب رسالة للبث…", "Chat in live room…")}
              className="flex-1 min-w-0 rounded border border-border bg-bg px-2 py-1 text-text outline-none focus:border-accent"
            />
            <button
              type="submit"
              className="p-1.5 rounded bg-accent text-white hover:bg-accent-hover"
              aria-label={tx("إرسال", "Send")}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
