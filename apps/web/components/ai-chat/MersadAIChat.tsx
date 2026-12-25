"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bot,
  MousePointerClick,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
  ShieldAlert,
  Check,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import {
  cancelChatAction,
  confirmChatAction,
  dispatchUserPrompt,
  getChatSlot,
  getPluginRegistryVersion,
  subscribePluginRegistry,
} from "@/lib/ai-chat/action-bus";
import type { ActionExecutionContext, ChatMessage } from "@/lib/ai-chat/types";

const TTS_STORAGE_KEY = "mersadx:ai-chat:tts";

function readTtsPref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(TTS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^[-•*]\s+/gm, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cancelSpeech(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore speech cancel errors
  }
}

function speakText(raw: string, locale: "ar" | "en"): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const text = stripMarkdownForSpeech(raw);
  if (!text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 600));
    utter.lang = locale === "ar" ? "ar-SA" : "en-US";
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech errors
  }
}

function renderInlineMarkdown(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${partIdx++}`} className="font-bold text-text">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${partIdx++}`}
          dir="ltr"
          className="rounded bg-surface border border-border px-1 py-0.2 font-mono text-[11px] text-accent"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

export function renderSafeMarkdown(content: string): React.ReactNode {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (idx: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${idx}`} className="list-disc ps-4 space-y-0.5 my-1">
        {listItems.map((item, li) => (
          <li key={`li-${idx}-${li}`}>{renderInlineMarkdown(item, `li-${idx}-${li}`)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    const bulletMatch = /^[-•*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }
    flushList(idx);
    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-1" />);
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="whitespace-pre-wrap break-words">
        {renderInlineMarkdown(rawLine, `p-${idx}`)}
      </p>
    );
  });
  flushList(lines.length);

  return <div className="space-y-0.5">{blocks}</div>;
}

const QUICK_SUGGESTIONS: Array<{ ar: string; en: string }> = [
  { ar: "افتح الذهب 4 ساعات", en: "open gold on 4 hours" },
  { ar: "خذني للسكرينر", en: "take me to screener" },
  { ar: "افتح الأخبار", en: "open news" },
  { ar: "أضف RSI", en: "add RSI" },
  { ar: "الوضع الفاتح", en: "light mode" },
];

export const MersadAIChat: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const { locale, setLocale, dir, tx } = useLocale();
  const { setTheme } = useChartStore();

  const open = useAIChatStore((s) => s.open);
  const executionMode = useAIChatStore((s) => s.executionMode);
  const messages = useAIChatStore((s) => s.messages);
  const isBusy = useAIChatStore((s) => s.isBusy);
  const quotaRemaining = useAIChatStore((s) => s.quotaRemaining);
  const pendingPrompt = useAIChatStore((s) => s.pendingPrompt);

  const setOpen = useAIChatStore((s) => s.setOpen);
  const toggleOpen = useAIChatStore((s) => s.toggleOpen);
  const toggleExecutionMode = useAIChatStore((s) => s.toggleExecutionMode);
  const clearMessages = useAIChatStore((s) => s.clearMessages);
  const consumePendingPrompt = useAIChatStore((s) => s.consumePendingPrompt);

  const [input, setInput] = React.useState("");
  const [voiceStopSignal, setVoiceStopSignal] = React.useState(0);
  const [ttsEnabled, setTtsEnabled] = React.useState(false);
  const lastSpokenIdRef = React.useRef<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listEndRef = React.useRef<HTMLDivElement>(null);

  const lastClearedCount = useAIChatStore((s) => s.lastClearedDrawings.length);

  React.useEffect(() => {
    setTtsEnabled(readTtsPref());
  }, []);

  const toggleTts = () => {
    const next = !ttsEnabled;
    setTtsEnabled(next);
    if (!next) cancelSpeech();
    try {
      window.localStorage.setItem(TTS_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  };

  React.useEffect(() => {
    if (!open) cancelSpeech();
  }, [open]);

  React.useEffect(() => {
    if (!ttsEnabled || !open) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || last.id === lastSpokenIdRef.current) return;
    lastSpokenIdRef.current = last.id;
    speakText(last.content, locale);
  }, [messages, ttsEnabled, open, locale]);

  const buildContext = React.useCallback((): ActionExecutionContext => {
    return {
      currentRoute: pathname,
      locale,
      navigate: (path) => router.push(path),
      setTheme,
      setLocale,
      tx,
    };
  }, [pathname, locale, router, setTheme, setLocale, tx]);

  const handleSend = React.useCallback(
    async (textOverride?: string) => {
      const value = (textOverride ?? input).trim();
      if (!value || isBusy) return;
      // Stop any active continuous mic recording cleanly before submitting once
      setVoiceStopSignal((n) => n + 1);
      if (!textOverride) setInput("");
      await dispatchUserPrompt(value, buildContext());
    },
    [input, isBusy, buildContext]
  );

  // Global keyboard shortcuts: Ctrl+Shift+K / Cmd+Shift+K / Alt+M (do NOT hijack Ctrl+K!)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isCtrlShiftK = (e.ctrlKey || e.metaKey) && e.shiftKey && key === "k";
      const isAltM = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && key === "m";

      if (isCtrlShiftK || isAltM) {
        e.preventDefault();
        e.stopPropagation();
        toggleOpen();
        return;
      }

      if (key === "escape" && useAIChatStore.getState().open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleOpen, setOpen]);

  // Focus input when opened
  React.useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(id);
  }, [open]);

  // Handle handoff prompts from other components (e.g. SymbolSearchModal in F3)
  React.useEffect(() => {
    if (!open || !pendingPrompt) return;
    const next = consumePendingPrompt();
    if (next) {
      void handleSend(next);
    }
  }, [open, pendingPrompt, consumePendingPrompt, handleSend]);

  // Scroll to bottom on new messages
  React.useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView?.({ behavior: "auto" });
  }, [messages.length, open]);

  // Reactively re-render when F2/F3 plugins register UI slots
  const registryVersion = React.useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistryVersion,
    () => 0
  );
  void registryVersion;

  const newsCitationSlot = getChatSlot("news_citation");
  const confirmationCardSlot = getChatSlot("confirmation_card");
  const voiceInputSlot = getChatSlot("voice_input");
  const walkthroughTourSlot = getChatSlot("walkthrough_tour");

  const renderMessage = (msg: ChatMessage) => {
    const isUser = msg.role === "user";
    const status = msg.confirmationStatus ?? "pending";

    return (
      <div
        key={msg.id}
        data-testid={`ai-chat-msg-${msg.role}`}
        className={`flex flex-col gap-1.5 ${isUser ? "items-end" : "items-start"}`}
      >
        <div
          className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed border ${
            isUser
              ? "bg-accent text-white border-accent"
              : msg.isError
                ? "bg-surface-2 text-down border-down/50"
                : "bg-surface-2 text-text border-border"
          }`}
        >
          {!isUser && msg.tier && (
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-mono uppercase text-muted">
              {msg.tier === "tier1" ? (
                <>
                  <Zap className="w-3 h-3 text-up" />
                  <span>{tx("محلي · 0 توكن", "Local · 0 tokens")}</span>
                </>
              ) : msg.tier === "tier2" ? (
                <>
                  <Sparkles className="w-3 h-3 text-accent" />
                  <span>{msg.provider ? `AI · ${msg.provider}` : "MersadX AI"}</span>
                </>
              ) : (
                <span>{tx("النظام", "System")}</span>
              )}
            </div>
          )}

          {renderSafeMarkdown(msg.content)}

          {!isUser &&
            lastClearedCount > 0 &&
            msg.actions?.some(
              (a) => a.type === "clear_drawings" || a.type === "clear_ai_drawings"
            ) && (
              <div className="mt-1.5">
                <button
                  type="button"
                  data-testid="ai-chat-undo-drawings-chip"
                  onClick={() => void handleSend(tx("تراجع", "undo"))}
                  className="inline-flex items-center gap-1 rounded-full bg-surface hover:bg-surface-3 border border-border px-2 py-0.5 text-[10px] font-medium text-accent transition-colors"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>{tx("تراجع", "Undo")}</span>
                </button>
              </div>
            )}

          {msg.disclaimer && (
            <p className="mt-1.5 pt-1.5 border-t border-border text-[10px] text-muted">
              {msg.disclaimer}
            </p>
          )}
        </div>

        {/* Optional F2 News Citations Slot */}
        {!isUser && msg.citations && msg.citations.length > 0 && newsCitationSlot && (
          <div className="w-full max-w-[94%]">
            {newsCitationSlot({ citations: msg.citations, locale })}
          </div>
        )}

        {/* Confirmation Gate Card (uses F3 slot if registered, otherwise F1 safe fallback) */}
        {!isUser && msg.confirmationRequired && (
          <div className="w-full max-w-[94%]">
            {confirmationCardSlot ? (
              confirmationCardSlot({
                messageId: msg.id,
                payload: msg.confirmationRequired,
                status,
                locale,
                onConfirm: () => {
                  const latest = useAIChatStore
                    .getState()
                    .messages.find((m) => m.id === msg.id);
                  if (latest?.confirmationStatus === "pending") {
                    void confirmChatAction(msg.id, buildContext());
                  }
                },
                onCancel: () => cancelChatAction(msg.id),
              })
            ) : (
              <div
                data-testid="ai-chat-confirm-card"
                className="rounded-xl bg-surface-2 border border-warn/50 p-2.5 text-xs space-y-2"
              >
                <div className="flex items-center gap-1.5 font-semibold text-text">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    {tx(
                      msg.confirmationRequired.title_ar,
                      msg.confirmationRequired.title_en
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-muted">
                  {tx(
                    msg.confirmationRequired.summary_ar,
                    msg.confirmationRequired.summary_en
                  )}
                </p>
                {status === "pending" ? (
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid="ai-chat-confirm-btn"
                      onClick={() => void confirmChatAction(msg.id, buildContext())}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-white py-1.5 px-2.5 text-[11px] font-semibold transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{tx("تأكيد", "Confirm")}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="ai-chat-cancel-btn"
                      onClick={() => cancelChatAction(msg.id)}
                      className="flex-1 inline-flex items-center justify-center rounded-lg bg-surface hover:bg-surface-3 border border-border text-text py-1.5 px-2.5 text-[11px] font-medium transition-colors"
                    >
                      {tx("إلغاء", "Cancel")}
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-muted">
                    {status === "confirmed"
                      ? tx("تم التأكيد والتنفيذ", "Confirmed & executed")
                      : tx("تم الإلغاء", "Cancelled")}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {walkthroughTourSlot?.({ locale })}

      {/* Persistent Floating Orb (logical end gutter; compact on non-chart routes so tables never collide) */}
      {!open && (
        <button
          type="button"
          data-testid="ai-chat-fab"
          onClick={() => setOpen(true)}
          aria-label={tx(
            "فتح مساعد مرصاد الذكي (Ctrl+Shift+K)",
            "Open MersadX AI Chat (Ctrl+Shift+K)"
          )}
          title={tx(
            "مساعد مرصاد الذكي (Ctrl+Shift+K أو Alt+M)",
            "MersadX AI Chat (Ctrl+Shift+K or Alt+M)"
          )}
          className={`fixed z-[140] rounded-full bg-accent hover:bg-accent-hover text-white border border-border shadow-2xl flex items-center justify-center transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-accent ${
            pathname.startsWith("/chart")
              ? "end-4 bottom-4 w-12 h-12"
              : "end-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-4 w-11 h-11"
          }`}
        >
          <Sparkles className="w-5 h-5" />
        </button>
      )}

      {/* Opaque Zero-Blur Floating Chat Drawer (strictly NO backdrop-filter / .glass-floating) */}
      {open && (
        <section
          dir={dir}
          role="dialog"
          aria-modal="false"
          aria-label={tx("مساعد مرصاد الذكي", "MersadX AI Chat")}
          data-testid="ai-chat-panel"
          className="fixed end-4 bottom-4 z-[140] w-[min(92vw,390px)] h-[min(78vh,580px)] rounded-2xl bg-surface border border-border shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <header className="flex items-center justify-between gap-2 px-3 py-2.5 bg-surface-2 border-b border-border shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/40 text-accent flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-text truncate">
                  {tx("مرصاد AI", "MersadX AI")}
                </h2>
                <p className="text-[10px] text-muted truncate font-mono">
                  {quotaRemaining !== null
                    ? tx(`المتبقي: ${quotaRemaining}`, `Quota: ${quotaRemaining}`)
                    : "Ctrl+Shift+K · Alt+M"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="ai-chat-mode-toggle"
                onClick={toggleExecutionMode}
                aria-pressed={executionMode === "guided"}
                title={
                  executionMode === "guided"
                    ? tx(
                        "الوضع الموجّه: المؤشر يتحرك للعنصر قبل التنفيذ",
                        "Guided mode: Ghost cursor glides to target before executing"
                      )
                    : tx(
                        "الوضع الفوري: تنفيذ مباشر بدون حركة مؤشر",
                        "Instant mode: execute immediately without cursor glide"
                      )
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                  executionMode === "guided"
                    ? "bg-accent/15 border-accent/50 text-accent"
                    : "bg-surface border-border text-muted hover:text-text"
                }`}
              >
                {executionMode === "guided" ? (
                  <>
                    <MousePointerClick className="w-3 h-3" />
                    <span>{tx("موجّه", "Guided")}</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-3 h-3" />
                    <span>{tx("فوري", "Instant")}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="ai-chat-tts-toggle"
                onClick={toggleTts}
                aria-pressed={ttsEnabled}
                aria-label={tx("قراءة الردود صوتياً", "Speak replies aloud")}
                title={
                  ttsEnabled
                    ? tx("إيقاف القراءة الصوتية للردود", "Disable spoken replies")
                    : tx("تشغيل القراءة الصوتية للردود", "Speak replies aloud")
                }
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                  ttsEnabled
                    ? "bg-accent/15 border-accent/50 text-accent"
                    : "bg-surface border-border text-muted hover:text-text"
                }`}
              >
                {ttsEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                data-testid="ai-chat-clear-btn"
                onClick={clearMessages}
                disabled={messages.length === 0}
                aria-label={tx("مسح المحادثة", "Clear chat")}
                title={tx("مسح المحادثة", "Clear chat")}
                className="w-7 h-7 rounded-lg bg-surface border border-border text-muted hover:text-down disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="ai-chat-close-btn"
                onClick={() => setOpen(false)}
                aria-label={tx("إغلاق المساعد", "Close AI Chat")}
                title={tx("إغلاق (Esc)", "Close (Esc)")}
                className="w-7 h-7 rounded-lg bg-surface border border-border text-muted hover:text-text flex items-center justify-center transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-surface">
            {messages.length === 0 && (
              <div className="rounded-xl bg-surface-2 border border-border p-3 text-xs space-y-2">
                <p className="font-semibold text-text">
                  {tx(
                    "أهلاً بك في مساعد مرصاد الذكي",
                    "Welcome to MersadX AI Copilot"
                  )}
                </p>
                <p className="text-[11px] text-muted leading-relaxed">
                  {tx(
                    "جرّب الأوامر المحلية الفورية (0 توكن) باللغة العربية أو الإنجليزية:",
                    "Try instant local commands (0 tokens) in Arabic or English:"
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_SUGGESTIONS.map((chip) => {
                    const label = tx(chip.ar, chip.en);
                    return (
                      <button
                        key={chip.en}
                        type="button"
                        data-testid="ai-chat-suggestion-chip"
                        onClick={() => void handleSend(label)}
                        className="rounded-full bg-surface hover:bg-surface-3 border border-border hover:border-accent px-2.5 py-1 text-[11px] text-text transition-colors"
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {messages.map(renderMessage)}

            {isBusy && (
              <div className="flex items-center gap-2 text-[11px] text-muted px-2 py-1">
                <Sparkles className="w-3.5 h-3.5 text-accent animate-pulse" />
                <span>{tx("جارٍ التفكير…", "Thinking…")}</span>
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {/* Quick chips strip when history exists */}
          {messages.length > 0 && (
            <div className="px-3 py-1.5 bg-surface border-t border-border flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {QUICK_SUGGESTIONS.slice(0, 3).map((chip) => {
                const label = tx(chip.ar, chip.en);
                return (
                  <button
                    key={chip.en}
                    type="button"
                    onClick={() => void handleSend(label)}
                    className="whitespace-nowrap rounded-full bg-surface-2 hover:bg-surface-3 border border-border px-2 py-0.5 text-[10px] text-muted hover:text-text transition-colors shrink-0"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-1.5 p-2.5 bg-surface-2 border-t border-border shrink-0"
          >
            {voiceInputSlot?.({
              locale,
              disabled: isBusy,
              value: input,
              stopSignal: voiceStopSignal,
              onTranscript: (text) => {
                setInput(text);
              },
              onAutoSubmit: (text) => {
                const clean = text.trim();
                if (!clean) return;
                setInput("");
                void handleSend(clean);
              },
              onListeningChange: (listening) => {
                if (listening) cancelSpeech();
              },
            })}

            <input
              ref={inputRef}
              type="text"
              data-testid="ai-chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isBusy}
              placeholder={tx(
                "اكتب أمراً… مثال: افتح الذهب 4 ساعات",
                "Type a command… e.g. open gold 4h"
              )}
              className="flex-1 min-w-0 rounded-xl bg-surface border border-border focus:border-accent px-3 py-2 text-xs text-text placeholder:text-muted outline-none transition-colors"
            />

            <button
              type="submit"
              data-testid="ai-chat-send-btn"
              disabled={!input.trim() || isBusy}
              aria-label={tx("إرسال", "Send")}
              className="w-8 h-8 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </form>
        </section>
      )}
    </>
  );
};
