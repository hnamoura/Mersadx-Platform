"use client";

import * as React from "react";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { getSupabaseClient } from "@/lib/supabase";
import { marketApiBase } from "@/lib/market-data";
import { useToast } from "@/lib/toast";
import { LifeBuoy, Mail, Send, MessageSquare } from "lucide-react";

type TicketCategory = "support" | "bug" | "feature";

type UserTicket = {
  id: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  admin_reply?: string | null;
  replied_at?: string | null;
  created_at: string;
};

export default function SupportPage() {
  const { tx } = useLocale();
  const { profile, setAuthModalOpen } = useChartStore();
  const { add } = useToast();
  const [email, setEmail] = React.useState("");
  const [category, setCategory] = React.useState<TicketCategory>("support");
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [sentTicketId, setSentTicketId] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [myTickets, setMyTickets] = React.useState<UserTicket[]>([]);

  const loadMyTickets = React.useCallback(async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    const { data: sess } = await sb.auth.getSession();
    const uid = sess.session?.user?.id;
    if (!uid) return;
    const { data } = await sb
      .from("support_tickets")
      .select("id,category,subject,message,status,admin_reply,replied_at,created_at")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(20);
    if (Array.isArray(data)) setMyTickets(data as UserTicket[]);
  }, []);

  React.useEffect(() => {
    void loadMyTickets();
  }, [loadMyTickets, profile?.id]);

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
      void loadMyTickets();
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
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <MarketingNav activePath="/support" />
      <main className="max-w-2xl mx-auto px-6 py-12 space-y-6 flex-1 w-full">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <LifeBuoy className="w-7 h-7 text-accent" />
          <span>{tx("الدعم الفني والتواصل", "Support & Contact")}</span>
        </h1>
        <a
          href="mailto:support@mersadx.com"
          className="p-4 rounded-xl liquid-card flex items-center gap-2 text-sm text-muted hover:text-text transition-colors"
        >
          <Mail className="w-4 h-4 text-accent" />
          <span dir="ltr">support@mersadx.com</span>
        </a>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 rounded-2xl border border-border liquid-panel p-6">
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
                dir="ltr"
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
            <Send className="w-3.5 h-3.5 rtl:rotate-180" />
            <span>{sending ? tx("جاري الإرسال…", "Submitting…") : tx("إرسال للفريق", "Send Message")}</span>
          </button>
          {sentTicketId && (
            <p className="text-xs text-up font-mono">
              {tx("تم تسجيل التذكرة بنجاح — رقم المرجع:", "Ticket recorded in database — Reference:")} #{sentTicketId}
            </p>
          )}
          {errorMsg && <p className="text-xs text-down">{errorMsg}</p>}
        </form>

        <section className="space-y-3">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-accent" />
            <span>{tx("تذاكر الدعم السابقة", "My Support Tickets")}</span>
          </h2>
          {!profile ? (
            <div className="rounded-xl liquid-card p-4 text-xs text-muted flex items-center justify-between gap-3">
              <span>{tx("سجّل الدخول لعرض سجل التذاكر وردود فريق الدعم.", "Sign in to view your previous tickets and team replies.")}</span>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold shrink-0"
              >
                {tx("دخول", "Sign In")}
              </button>
            </div>
          ) : myTickets.length === 0 ? (
            <div className="rounded-xl liquid-card p-5 text-center text-xs text-muted">
              {tx("لا توجد تذاكر دعم مسجلة لهذا الحساب بعد.", "No support tickets submitted on this account yet.")}
            </div>
          ) : (
            <div className="space-y-2.5">
              {myTickets.map((t) => {
                const catLabel =
                  t.category === "bug"
                    ? tx("بلاغ خطأ", "Bug")
                    : t.category === "feature"
                      ? tx("ميزة مقترحة", "Feature")
                      : t.category === "plan_upgrade"
                        ? tx("ترقية باقة", "Upgrade")
                        : tx("دعم عام", "Support");
                const statusLabel =
                  t.status === "resolved"
                    ? tx("تم الحل", "Resolved")
                    : t.status === "closed"
                      ? tx("مغلقة", "Closed")
                      : tx("مفتوحة", "Open");
                return (
                  <div key={t.id} className="rounded-xl liquid-card p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-semibold text-text text-sm">{t.subject}</span>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-surface border border-border font-mono text-[10px] text-muted">
                          {catLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                            t.status === "resolved" || t.status === "closed"
                              ? "bg-up/15 text-up"
                              : "bg-accent/15 text-accent"
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                    <p className="text-muted leading-relaxed">{t.message}</p>
                    {t.admin_reply && (
                      <div className="p-3 rounded-lg border border-up/30 bg-up/10 text-text space-y-1">
                        <div className="text-[10px] font-semibold text-up uppercase">
                          {tx("رد فريق الدعم", "Support Team Reply")}
                        </div>
                        <p className="leading-relaxed">{t.admin_reply}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <MarketingFooter />
      <MobileNav />
    </div>
  );
}
