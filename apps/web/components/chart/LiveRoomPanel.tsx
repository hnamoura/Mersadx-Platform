"use client";

import * as React from "react";
import { MessageSquare, Radio, Send, X } from "lucide-react";
import { useLocale } from "@/lib/locale";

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
