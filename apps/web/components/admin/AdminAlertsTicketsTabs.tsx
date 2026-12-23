"use client";

import * as React from "react";
import { Loader2, Mail, Play, Send } from "lucide-react";
import type {
  AdminAlertLogRow,
  AdminAlertRow,
  AdminApiFn,
  AdminAuditLogRow,
  AdminTicket,
  WorkerRunRow,
} from "./types";

export function AdminAlertsTab({
  apiFetch,
  isAr,
  onStatsChanged,
}: {
  apiFetch: AdminApiFn;
  isAr: boolean;
  onStatsChanged: () => void;
}) {
  const [alerts, setAlerts] = React.useState<AdminAlertRow[]>([]);
  const [logs, setLogs] = React.useState<AdminAlertLogRow[]>([]);
  const [runs, setRuns] = React.useState<WorkerRunRow[]>([]);
  const [running, setRunning] = React.useState(false);
  const [runSummary, setRunSummary] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setError(null);
    try {
      const [aRes, lRes, wRes] = await Promise.all([
        apiFetch("/alerts?limit=100"),
        apiFetch("/alert-logs?limit=100"),
        apiFetch("/worker-runs?limit=30"),
      ]);
      setAlerts(aRes.alerts ?? []);
      setLogs(lRes.logs ?? []);
      setRuns(wRes.runs ?? []);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apiFetch]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRunNow = async () => {
    setRunning(true);
    setRunSummary(null);
    setError(null);
    try {
      const res = await apiFetch("/alerts/run-now", { method: "POST" });
      setRunSummary(
        isAr
          ? `تم التقييم: ${res.evaluated ?? 0} · تم التشغيل: ${res.triggered ?? 0}`
          : `Evaluated: ${res.evaluated ?? 0} · Triggered: ${res.triggered ?? 0}`
      );
      await loadAll();
      onStatsChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-sm text-text">
          {isAr ? "مراقبة التنبيهات 24/7 والتوصيل" : "24/7 Cloud Alerts Worker & Delivery Health"}
        </h3>
        <button
          type="button"
          disabled={running}
          onClick={() => void handleRunNow()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-white font-semibold hover:bg-accent-hover disabled:opacity-50"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isAr ? "تشغيل الفحص الآن" : "Run Alerts Cycle Now"}</span>
        </button>
      </div>

      {runSummary && <div className="p-2.5 rounded bg-up/10 border border-up/30 text-up">{runSummary}</div>}
      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl glass-surface p-4 space-y-2">
          <h4 className="font-bold text-text">{isAr ? `التنبيهات (${alerts.length})` : `Alerts (${alerts.length})`}</h4>
          <div className="max-h-72 overflow-y-auto divide-y divide-border">
            {alerts.map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-semibold text-text">
                    {a.symbol} · {a.condition_type} {a.watchlist_wide ? "(WL)" : ""}
                  </div>
                  <div className="text-xs text-muted">{a.timeframe} · {a.status}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      await apiFetch(`/alerts/${a.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ status: a.status === "active" ? "paused" : "active" }),
                      });
                      await loadAll();
                      onStatsChanged();
                    } catch (e) {
                      setError(
                        (e as Error).message ||
                          (isAr ? "تعذر تحديث حالة التنبيه" : "Failed to update alert status")
                      );
                    }
                  }}
                  className="px-2 py-1 rounded border border-border bg-surface text-muted hover:text-text"
                >
                  {a.status === "active" ? (isAr ? "إيقاف" : "Pause") : (isAr ? "تفعيل" : "Resume")}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl glass-surface p-4 space-y-2">
          <h4 className="font-bold text-text">{isAr ? "دورات Worker وسجل التسليم" : "Delivery Logs & Worker Runs"}</h4>
          <div className="max-h-32 overflow-y-auto space-y-1 font-mono text-xs border-b border-border pb-2">
            {runs.map((r) => (
              <div key={r.id} className="flex justify-between">
                <span>{new Date(r.ran_at).toLocaleString()}</span>
                <span>eval={r.evaluated} trig={r.triggered} err={r.errors_count}</span>
              </div>
            ))}
            {runs.length === 0 && (
              <div className="text-muted">
                {isAr ? "لا توجد دورات worker بعد" : "No worker runs yet"}
              </div>
            )}
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-border font-mono text-xs">
            {logs.map((l) => (
              <div key={l.id} className="py-1.5">
                <div className="flex justify-between">
                  <span className="text-text">{l.symbol} · {l.delivery_channel || "app"}</span>
                  <span className={l.delivery_status === "failed" ? "text-down" : "text-up"}>
                    {l.delivery_status || "ok"}
                  </span>
                </div>
                {l.delivery_error && <div className="text-down truncate">{l.delivery_error}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminTicketsAuditTab({
  apiFetch,
  isAr,
  onStatsChanged,
}: {
  apiFetch: AdminApiFn;
  isAr: boolean;
  onStatsChanged: () => void;
}) {
  const [tickets, setTickets] = React.useState<AdminTicket[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AdminAuditLogRow[]>([]);
  const [replyTarget, setReplyTarget] = React.useState<AdminTicket | null>(null);
  const [replyText, setReplyText] = React.useState("");
  const [replyGrantTier, setReplyGrantTier] = React.useState("");
  const [sendingReply, setSendingReply] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setError(null);
    try {
      const [tRes, aRes] = await Promise.all([
        apiFetch("/tickets?limit=100"),
        apiFetch("/audit-logs?limit=100"),
      ]);
      setTickets(tRes.tickets ?? []);
      setAuditLogs(aRes.logs ?? []);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apiFetch]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const submitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget || !replyText.trim()) return;
    setSendingReply(true);
    setError(null);
    try {
      await apiFetch(`/tickets/${replyTarget.id}/reply`, {
        method: "POST",
        body: JSON.stringify({
          reply: replyText.trim(),
          status: "resolved",
          ...(replyGrantTier ? { grant_plan_tier: replyGrantTier } : {}),
          send_email: true,
        }),
      });
      setReplyTarget(null);
      setReplyText("");
      setReplyGrantTier("");
      await loadData();
      onStatsChanged();
    } catch (e2) {
      setError((e2 as Error).message);
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}

      <div className="overflow-x-auto">
        <table className="w-full text-start border-collapse">
          <thead>
            <tr className="border-b border-border text-muted bg-surface-2">
              <th className="py-2 px-2">{isAr ? "الفئة" : "Category"}</th>
              <th className="py-2 px-2">{isAr ? "الموضوع والرد" : "Ticket & Reply"}</th>
              <th className="py-2 px-2">{isAr ? "الحالة" : "Status"}</th>
              <th className="py-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {tickets.map((t) => (
              <tr key={t.id} className="align-top">
                <td className="py-2 px-2 font-mono text-accent">{t.category}</td>
                <td className="py-2 px-2 space-y-1">
                  <div className="font-semibold text-text">{t.subject}</div>
                  <div className="text-muted whitespace-pre-wrap">{t.message}</div>
                  {t.admin_reply && (
                    <div className="p-2 rounded bg-accent/10 border border-accent/25 text-text mt-1">
                      <strong className="text-accent">{isAr ? "رد الإدارة:" : "Admin Reply:"}</strong>{" "}
                      {t.admin_reply}
                    </div>
                  )}
                  <div className="text-xs font-mono text-muted">{t.email || t.user_id || "guest"}</div>
                </td>
                <td className="py-2 px-2">
                  <select
                    value={t.status}
                    aria-label={isAr ? "تغيير حالة التذكرة" : "Change ticket status"}
                    onChange={async (e) => {
                      const nextStatus = e.target.value;
                      setError(null);
                      try {
                        await apiFetch(`/tickets/${t.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ status: nextStatus }),
                        });
                        await loadData();
                        onStatsChanged();
                      } catch (err) {
                        setError(
                          (err as Error).message ||
                            (isAr ? "تعذر تحديث حالة التذكرة" : "Failed to update ticket status")
                        );
                      }
                    }}
                    className="rounded border border-border bg-surface px-2 py-1 text-text"
                  >
                    <option value="open">{isAr ? "مفتوحة" : "open"}</option>
                    <option value="in_progress">{isAr ? "قيد المعالجة" : "in_progress"}</option>
                    <option value="resolved">{isAr ? "تم الحل" : "resolved"}</option>
                    <option value="closed">{isAr ? "مغلقة" : "closed"}</option>
                  </select>
                </td>
                <td className="py-2 px-2 flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(t);
                      setReplyText(t.admin_reply || "");
                      setReplyGrantTier("");
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-accent/40 bg-accent/10 text-accent"
                  >
                    <Mail className="w-3 h-3" />
                    {isAr ? "رد وبريد" : "Reply / Email"}
                  </button>
                  {t.user_id && t.category === "plan_upgrade" && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await apiFetch(`/tickets/${t.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ status: "resolved", grant_plan_tier: "pro" }),
                            });
                            await loadData();
                            onStatsChanged();
                          } catch (err) {
                            setError(
                              (err as Error).message ||
                                (isAr ? "تعذر ترقية المستخدم إلى Pro" : "Failed to grant Pro plan")
                            );
                          }
                        }}
                        className="px-2 py-1 rounded border border-accent/40 bg-accent/10 text-accent"
                      >
                        Pro
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await apiFetch(`/tickets/${t.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ status: "resolved", grant_plan_tier: "premium" }),
                            });
                            await loadData();
                            onStatsChanged();
                          } catch (err) {
                            setError(
                              (err as Error).message ||
                                (isAr ? "تعذر ترقية المستخدم إلى Premium" : "Failed to grant Premium plan")
                            );
                          }
                        }}
                        className="px-2 py-1 rounded border border-up/40 bg-up/10 text-up"
                      >
                        Premium
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {tickets.length === 0 && (
              <tr><td colSpan={4} className="py-6 text-center text-muted">{isAr ? "لا توجد تذاكر" : "No tickets"}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl glass-surface p-4 space-y-2">
        <h3 className="font-bold text-sm text-text">{isAr ? "سجل عمليات الإدارة (Audit Log)" : "Admin Audit Trail"}</h3>
        <div className="max-h-60 overflow-y-auto divide-y divide-border font-mono text-xs">
          {auditLogs.map((log) => (
            <div key={log.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-accent font-semibold">{log.action}</span>{" "}
                <span className="text-muted">→ {log.target_type} {log.target_id ? `(${log.target_id.slice(0, 10)})` : ""}</span>
              </div>
              <span className="text-muted">{new Date(log.created_at).toLocaleString()}</span>
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="text-muted">
              {isAr ? "لا توجد سجلات تدقيق بعد" : "No audit logs recorded yet"}
            </div>
          )}
        </div>
      </div>

      {replyTarget && (
        <div className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4" onClick={() => setReplyTarget(null)}>
          <form onSubmit={submitReply} className="w-full max-w-lg rounded-2xl glass-floating p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-sm text-text">{isAr ? "الرد على التذكرة" : "Reply to Support Ticket"}</h3>
            <div className="text-muted">{replyTarget.subject} · {replyTarget.email || "in-app"}</div>
            <textarea
              required
              rows={4}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={isAr ? "اكتب رد الإدارة (يُحفظ في حساب المستخدم ويُرسل بالبريد إن توفر)…" : "Write reply (saved on ticket and emailed through Resend if configured)…"}
              className="w-full rounded border border-border bg-surface p-2.5 text-text outline-none focus:border-accent"
            />
            {replyTarget.user_id && (
              <div>
                <label className="block text-muted mb-1">{isAr ? "ترقية باقة مع الرد (اختياري)" : "Grant Plan Upgrade with Reply (Optional)"}</label>
                <select value={replyGrantTier} onChange={(e) => setReplyGrantTier(e.target.value)} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-text">
                  <option value="">{isAr ? "بدون تغيير للباقة" : "No plan change"}</option>
                  <option value="pro">Pro</option>
                  <option value="premium">Premium</option>
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReplyTarget(null)} className="px-3 py-1.5 rounded border border-border">
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button type="submit" disabled={sendingReply} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-accent text-white font-semibold disabled:opacity-50">
                <Send className="w-3.5 h-3.5" />
                {sendingReply ? (isAr ? "جارٍ الإرسال…" : "Sending…") : (isAr ? "إرسال الرد" : "Send Reply")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
