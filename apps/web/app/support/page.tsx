"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { marketApiBase } from "@/lib/market-data";
import { useToast } from "@/lib/toast";
import { LifeBuoy, Mail, Send } from "lucide-react";

type TicketCategory = "support" | "bug" | "feature";

export default function SupportPage() {
  const { tx } = useLocale();
  const { add } = useToast();
  const [email, setEmail] = React.useState("");
  const [category, setCategory] = React.useState<TicketCategory>("support");
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [sentTicketId, setSentTicketId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const sb = getSupabaseClient();
      const session = sb ? (await sb.auth.getSession()).data.session : null;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (session?.access_token) {
        headers["Authorization"] = `Bearer ${session.access_token}`;
      }
      const resp = await fetch(`${marketApiBase()}/api/v1/support/tickets`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: email.trim() || null,
          category,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(json.detail || `Server error (${resp.status})`);
      }
      setSentTicketId(String(json?.ticket_id || "OK").slice(0, 8));
      setSubject("");
      setMessage("");
      add({
        title: tx("تم إرسال التذكرة بنجاح", "Support Ticket Submitted"),
        description: tx("شكراً لتواصلك مع فريق مرصاد إكس.", "Your ticket has been saved for the support team."),
        type: "success",
        duration: 3000,
      });
    } catch (err: any) {
      const msg = err?.message || tx("تعذر إرسال التذكرة.", "Failed to submit support ticket.");
      setErrorMsg(msg);
      add({
        title: tx("تعذر الإرسال", "Submission Failed"),
        description: msg,
        type: "error",
        duration: 4000,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-text flex flex-col">
      <MarketingNav activePath="/support" />
      <main className="max-w-2xl mx-auto px-6 py-12 space-y-6 flex-1 w-full">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <LifeBuoy className="w-7 h-7 text-accent" />
          <span>{tx("الدعم الفني والتواصل", "Support & Contact")}</span>
        </h1>
        <div className="p-4 rounded-xl border border-border bg-surface-2/60 flex items-center gap-2 text-sm text-muted">
          <Mail className="w-4 h-4 text-accent" />
          <span>support@mersadx.com</span>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 rounded-xl border border-border bg-surface-2/60 p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1 text-xs">
              <span className="text-muted">{tx("الفئة", "Category")}</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
              >
                <option value="support">{tx("دعم عام", "General Support")}</option>
                <option value="bug">{tx("بلاغ خطأ تقني", "Bug Report")}</option>
                <option value="feature">{tx("اقتراح ميزة", "Feature Request")}</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted">{tx("البريد للتواصل (اختياري للمسجلين)", "Contact Email (optional if signed in)")}</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
              />
            </label>
          </div>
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
            disabled={sending}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? tx("جاري الإرسال…", "Submitting…") : tx("إرسال للفريق", "Send Message")}</span>
          </button>
          {sentTicketId && (
            <p className="text-xs text-up font-mono">
              {tx("تم تسجيل التذكرة بنجاح — رقم المرجع:", "Ticket recorded in database — Reference:")} #{sentTicketId}
            </p>
          )}
          {errorMsg && <p className="text-xs text-down">{errorMsg}</p>}
        </form>
      </main>
      <MobileNav />
    </div>
  );
}
