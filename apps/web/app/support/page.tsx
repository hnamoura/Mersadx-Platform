"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { LifeBuoy, Mail, Send } from "lucide-react";

export default function SupportPage() {
  const { tx } = useLocale();
  const { add } = useToast();
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [sent, setSent] = React.useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSent(true);
    setSubject("");
    setMessage("");
    add({
      title: tx("تم إرسال رسالتك", "Feedback Submitted"),
      description: tx("شكراً لتواصلك مع فريق مرصاد إكس.", "Thank you for contacting MersadX support."),
      type: "success",
      duration: 3000,
    });
  };

  return (
    <div className="min-h-screen bg-surface text-text">
      <MarketingNav activePath="/support" />
      <main className="max-w-2xl mx-auto px-6 py-12 space-y-6">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <LifeBuoy className="w-7 h-7 text-accent" />
          <span>{tx("الدعم الفني والتواصل", "Support & Contact")}</span>
        </h1>
        <div className="p-4 rounded-xl border border-border bg-surface-2/60 flex items-center gap-2 text-sm text-muted">
          <Mail className="w-4 h-4 text-accent" />
          <span>support@mersadx.com</span>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-border bg-surface-2/60 p-6">
          <label className="block space-y-1 text-xs">
            <span className="text-muted">{tx("الموضوع", "Subject")}</span>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-muted">{tx("تفاصيل المشكلة أو الاقتراح", "Details")}</span>
            <textarea
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
            />
          </label>
          <button
            type="submit"
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{tx("إرسال للفريق", "Send Message")}</span>
          </button>
          {sent && (
            <p className="text-xs text-up">{tx("تم استلام ملاحظتك بنجاح.", "Your note has been logged.")}</p>
          )}
        </form>
      </main>
    </div>
  );
}
