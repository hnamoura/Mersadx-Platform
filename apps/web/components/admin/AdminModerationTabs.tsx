"use client";

import * as React from "react";
import { Check, Eye, Star, Trash2, X } from "lucide-react";
import type { AdminApiFn, AdminPrediction, AdminReview, AdminScript } from "./types";

type ConfirmTarget = {
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
};

export function AdminModerationTab({
  apiFetch,
  isAr,
  onStatsChanged,
}: {
  apiFetch: AdminApiFn;
  isAr: boolean;
  onStatsChanged: () => void;
}) {
  const [subTab, setSubTab] = React.useState<"scripts" | "reviews" | "predictions">("scripts");
  const [scripts, setScripts] = React.useState<AdminScript[]>([]);
  const [reviews, setReviews] = React.useState<AdminReview[]>([]);
  const [predictions, setPredictions] = React.useState<AdminPrediction[]>([]);
  const [inspectScript, setInspectScript] = React.useState<AdminScript | null>(null);
  const [confirmTarget, setConfirmTarget] = React.useState<ConfirmTarget | null>(null);
  const [confirmBusy, setConfirmBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    setError(null);
    try {
      const [sRes, rRes, pRes] = await Promise.all([
        apiFetch("/scripts?limit=100"),
        apiFetch("/reviews?limit=100"),
        apiFetch("/predictions?limit=100"),
      ]);
      setScripts(sRes.scripts ?? []);
      setReviews(rRes.reviews ?? []);
      setPredictions(pRes.predictions ?? []);
    } catch (e) {
      setError(
        (e as Error).message ||
          (isAr ? "تعذر تحميل بيانات المراجعة" : "Failed to load moderation data")
      );
    }
  }, [apiFetch, isAr]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runMutation = React.useCallback(
    async (fn: () => Promise<void>, fallbackAr: string, fallbackEn: string) => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message || (isAr ? fallbackAr : fallbackEn));
      }
    },
    [isAr]
  );

  const moderateScript = async (s: AdminScript, payload: Record<string, any>) => {
    await runMutation(
      async () => {
        await apiFetch(`/scripts/${s.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        await loadAll();
        onStatsChanged();
      },
      "تعذر تحديث حالة السكربت",
      "Failed to update script moderation status"
    );
  };

  const formatModerationLabel = (status: string | undefined) => {
    const s = status || "approved";
    if (!isAr) return s;
    if (s === "approved") return "معتمد";
    if (s === "pending") return "قيد المراجعة";
    if (s === "rejected") return "مرفوض";
    return s;
  };

  const executeConfirm = async () => {
    if (!confirmTarget) return;
    setConfirmBusy(true);
    try {
      await confirmTarget.onConfirm();
      setConfirmTarget(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex gap-2">
        {[
          { id: "scripts" as const, ar: `السكربتات (${scripts.length})`, en: `Scripts (${scripts.length})` },
          { id: "reviews" as const, ar: `التقييمات (${reviews.length})`, en: `Reviews (${reviews.length})` },
          { id: "predictions" as const, ar: `توقعات المحللين (${predictions.length})`, en: `Predictions (${predictions.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`px-3 py-1.5 rounded border font-medium ${
              subTab === item.id
                ? "border-accent bg-accent/10 text-accent"
                : "border-border bg-surface-2 text-muted"
            }`}
          >
            {isAr ? item.ar : item.en}
          </button>
        ))}
      </div>

      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}

      {subTab === "scripts" && (
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-border text-muted bg-surface-2">
                <th className="py-2 px-2">{isAr ? "العنوان" : "Title"}</th>
                <th className="py-2 px-2">{isAr ? "النوع / اللغة" : "Kind / Lang"}</th>
                <th className="py-2 px-2">{isAr ? "الاعتماد" : "Moderation"}</th>
                <th className="py-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {scripts.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 px-2">
                    <div className="font-semibold text-text">{s.title}</div>
                    <div className="text-xs text-muted">
                      {s.downloads ?? 0} {isAr ? "تحميل" : "claims"} ·{" "}
                      {s.is_public ? (isAr ? "عام" : "public") : isAr ? "خاص" : "private"}
                    </div>
                  </td>
                  <td className="py-2 px-2 font-mono text-muted">{s.kind} · {s.language}</td>
                  <td className="py-2 px-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-mono ${
                        s.moderation_status === "rejected"
                          ? "bg-down/15 text-down"
                          : s.moderation_status === "pending"
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-up/15 text-up"
                      }`}
                    >
                      {formatModerationLabel(s.moderation_status)}
                    </span>
                  </td>
                  <td className="py-2 px-2 flex flex-wrap gap-1">
                    <button type="button" onClick={() => setInspectScript(s)} className="px-2 py-1 rounded border border-border bg-surface inline-flex items-center gap-1">
                      <Eye className="w-3 h-3" /> {isAr ? "فحص" : "Code"}
                    </button>
                    <button type="button" onClick={() => void moderateScript(s, { moderation_status: "approved" })} className="px-2 py-1 rounded border border-up/40 bg-up/10 text-up inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> {isAr ? "اعتماد" : "Approve"}
                    </button>
                    <button type="button" onClick={() => void moderateScript(s, { moderation_status: "rejected", moderation_reason: "Policy violation" })} className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      {isAr ? "رفض" : "Reject"}
                    </button>
                    <button type="button" onClick={() => void moderateScript(s, { is_featured: !s.is_featured })} className={`px-2 py-1 rounded border inline-flex items-center gap-1 ${s.is_featured ? "border-amber-400 bg-amber-400/15 text-amber-700 dark:text-amber-300" : "border-border bg-surface text-muted"}`}>
                      <Star className="w-3 h-3" /> {isAr ? "مميز" : "Feature"}
                    </button>
                    <button
                      type="button"
                      aria-label={isAr ? "حذف السكربت" : "Delete script"}
                      title={isAr ? "حذف السكربت" : "Delete script"}
                      onClick={() =>
                        setConfirmTarget({
                          title: isAr ? "تأكيد حذف السكربت" : "Confirm Script Deletion",
                          description: isAr
                            ? `هل تريد حذف السكربت "${s.title}" نهائياً؟`
                            : `Permanently delete script "${s.title}"?`,
                          onConfirm: async () => {
                            await runMutation(
                              async () => {
                                await apiFetch(`/scripts/${s.id}`, { method: "DELETE" });
                                await loadAll();
                                onStatsChanged();
                              },
                              "تعذر حذف السكربت",
                              "Failed to delete script"
                            );
                          },
                        })
                      }
                      className="px-2 py-1 rounded border border-down/40 bg-down/10 text-down"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {scripts.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    {isAr ? "لا توجد سكربتات" : "No scripts"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "reviews" && (
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-border text-muted bg-surface-2">
                <th className="py-2 px-2">{isAr ? "العنصر المستهدف" : "Target"}</th>
                <th className="py-2 px-2">{isAr ? "التقييم" : "Rating"}</th>
                <th className="py-2 px-2">{isAr ? "التعليق" : "Comment"}</th>
                <th className="py-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reviews.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 px-2 font-mono text-text">{r.target_slug}</td>
                  <td className="py-2 px-2 text-amber-600 dark:text-amber-400">{"★".repeat(r.rating)}</td>
                  <td className="py-2 px-2 text-muted">{r.comment || "—"}</td>
                  <td className="py-2 px-2">
                    <button
                      type="button"
                      aria-label={isAr ? "حذف التقييم" : "Delete review"}
                      title={isAr ? "حذف التقييم" : "Delete review"}
                      onClick={() =>
                        setConfirmTarget({
                          title: isAr ? "تأكيد حذف التقييم" : "Confirm Review Deletion",
                          description: isAr
                            ? `هل تريد حذف تقييم "${r.target_slug}" نهائياً؟`
                            : `Permanently delete review for "${r.target_slug}"?`,
                          onConfirm: async () => {
                            await runMutation(
                              async () => {
                                await apiFetch(`/reviews/${r.id}`, { method: "DELETE" });
                                await loadAll();
                              },
                              "تعذر حذف التقييم",
                              "Failed to delete review"
                            );
                          },
                        })
                      }
                      className="px-2 py-1 rounded border border-down/40 bg-down/10 text-down"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {reviews.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    {isAr ? "لا توجد تقييمات" : "No reviews"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "predictions" && (
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-border text-muted bg-surface-2">
                <th className="py-2 px-2">{isAr ? "المحلل / الزوج" : "Analyst / Pair"}</th>
                <th className="py-2 px-2">{isAr ? "المستويات" : "Levels"}</th>
                <th className="py-2 px-2">{isAr ? "الحالة" : "Status"}</th>
                <th className="py-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {predictions.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 px-2">
                    <div className="font-semibold text-text">{p.author_name}</div>
                    <div className="font-mono text-muted">{p.symbol} · {p.direction.toUpperCase()}</div>
                  </td>
                  <td dir="ltr" className="py-2 px-2 font-mono text-muted">
                    E:{p.entry_price} · SL:{p.stop_price} · TP:{p.target_price}
                  </td>
                  <td className="py-2 px-2">
                    <select
                      value={p.status}
                      aria-label={isAr ? "تحديث حالة التوقع" : "Update prediction status"}
                      onChange={(e) => {
                        const nextStatus = e.target.value;
                        void runMutation(
                          async () => {
                            await apiFetch(`/predictions/${p.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ status: nextStatus }),
                            });
                            await loadAll();
                          },
                          "تعذر تحديث حالة التوقع",
                          "Failed to update prediction status"
                        );
                      }}
                      className="rounded border border-border bg-surface px-2 py-1 text-text"
                    >
                      <option value="open">{isAr ? "مفتوح" : "open"}</option>
                      <option value="hit_target">{isAr ? "تحقق الهدف" : "hit_target"}</option>
                      <option value="stopped">{isAr ? "ضرب الوقف" : "stopped"}</option>
                      <option value="closed">{isAr ? "مغلق" : "closed"}</option>
                    </select>
                  </td>
                  <td className="py-2 px-2">
                    <button
                      type="button"
                      aria-label={isAr ? "حذف التوقع" : "Delete prediction"}
                      title={isAr ? "حذف التوقع" : "Delete prediction"}
                      onClick={() =>
                        setConfirmTarget({
                          title: isAr ? "تأكيد حذف التوقع" : "Confirm Prediction Deletion",
                          description: isAr
                            ? `هل تريد حذف توقع ${p.author_name} (${p.symbol}) نهائياً؟`
                            : `Permanently delete ${p.author_name}'s prediction for ${p.symbol}?`,
                          onConfirm: async () => {
                            await runMutation(
                              async () => {
                                await apiFetch(`/predictions/${p.id}`, { method: "DELETE" });
                                await loadAll();
                              },
                              "تعذر حذف التوقع",
                              "Failed to delete prediction"
                            );
                          },
                        })
                      }
                      className="px-2 py-1 rounded border border-down/40 bg-down/10 text-down"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {predictions.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    {isAr ? "لا توجد توقعات" : "No predictions"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {inspectScript && (
        <div className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4" onClick={() => setInspectScript(null)}>
          <div className="w-full max-w-2xl rounded-2xl glass-floating p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-text">{inspectScript.title}</span>
              <button type="button" onClick={() => setInspectScript(null)} aria-label={isAr ? "إغلاق" : "Close"}>
                <X className="w-4 h-4 text-muted" />
              </button>
            </div>
            <pre className="p-3 rounded bg-surface border border-border text-xs font-mono overflow-auto max-h-96 whitespace-pre-wrap text-text" dir="ltr">
              {inspectScript.source_code || (isAr ? "// لا يوجد كود مصدري" : "// No source_code returned")}
            </pre>
          </div>
        </div>
      )}

      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4"
          onClick={() => !confirmBusy && setConfirmTarget(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl glass-floating p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm text-text">{confirmTarget.title}</h3>
            <p className="text-xs text-muted leading-relaxed">{confirmTarget.description}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmTarget(null)}
                className="px-3 py-1.5 rounded border border-border bg-surface text-text disabled:opacity-50"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void executeConfirm()}
                className="px-4 py-1.5 rounded bg-down text-white font-semibold disabled:opacity-50"
              >
                {confirmBusy ? (isAr ? "جارٍ الحذف…" : "Deleting…") : isAr ? "تأكيد الحذف" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminChallengesTab({ apiFetch, isAr }: { apiFetch: AdminApiFn; isAr: boolean }) {
  const [scores, setScores] = React.useState<any[]>([]);
  const [runs, setRuns] = React.useState<any[]>([]);
  const [votes, setVotes] = React.useState<any[]>([]);
  const [confirmTarget, setConfirmTarget] = React.useState<ConfirmTarget | null>(null);
  const [confirmBusy, setConfirmBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch("/challenges");
      setScores(res.scores ?? []);
      setRuns(res.runs ?? []);
      setVotes(res.crowd_votes ?? []);
    } catch (e) {
      setError(
        (e as Error).message ||
          (isAr ? "تعذر تحميل بيانات التحديات" : "Failed to load challenge data")
      );
    }
  }, [apiFetch, isAr]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const runMutation = React.useCallback(
    async (fn: () => Promise<void>, fallbackAr: string, fallbackEn: string) => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message || (isAr ? fallbackAr : fallbackEn));
      }
    },
    [isAr]
  );

  const executeConfirm = async () => {
    if (!confirmTarget) return;
    setConfirmBusy(true);
    try {
      await confirmTarget.onConfirm();
      setConfirmTarget(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}
      <div className="rounded-xl glass-surface p-4 space-y-2">
        <h3 className="font-bold text-sm text-text">{isAr ? "تصنيف المتداولين ELO" : "Challenge Leaderboard Scores"}</h3>
        <table className="w-full text-start border-collapse">
          <thead>
            <tr className="border-b border-border text-muted">
              <th className="py-1.5 px-2">{isAr ? "المستخدم" : "User"}</th>
              <th className="py-1.5 px-2">{isAr ? "التقييم ELO" : "ELO"}</th>
              <th className="py-1.5 px-2">{isAr ? "فوز / خسارة / سلسلة" : "W / L / Streak"}</th>
              <th className="py-1.5 px-2">{isAr ? "إجراء" : "Action"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {scores.map((sc) => (
              <tr key={sc.user_id}>
                <td className="py-1.5 px-2 font-mono">{sc.user_id}</td>
                <td className="py-1.5 px-2 font-bold text-accent">{sc.rating}</td>
                <td dir="ltr" className="py-1.5 px-2 font-mono text-muted">{sc.wins}W / {sc.losses}L · {sc.streak}</td>
                <td className="py-1.5 px-2">
                  <button
                    type="button"
                    onClick={() =>
                      void runMutation(
                        async () => {
                          await apiFetch(`/challenges/${sc.user_id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ reset_stats: true }),
                          });
                          await loadData();
                        },
                        "تعذر تصفير نقاط ELO",
                        "Failed to reset ELO score"
                      )
                    }
                    className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  >
                    {isAr ? "تصفير ELO" : "Reset Score"}
                  </button>
                </td>
              </tr>
            ))}
            {scores.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-muted">
                  {isAr ? "لا توجد نتائج تصنيف بعد" : "No leaderboard scores yet"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl glass-surface p-4 space-y-2">
          <h3 className="font-bold text-sm text-text">{isAr ? "آخر جولات التحديات" : "Recent Challenge Runs"}</h3>
          <div className="space-y-1.5 max-h-64 overflow-y-auto font-mono text-xs">
            {runs.map((r) => (
              <div key={r.id} className="flex justify-between border-b border-border/50 pb-1">
                <span>{r.mode} · {r.symbol} · {r.status}</span>
                <span>${Number(r.equity || 0).toFixed(0)}</span>
              </div>
            ))}
            {runs.length === 0 && (
              <div className="text-muted">{isAr ? "لا توجد جولات تحديات" : "No challenge runs"}</div>
            )}
          </div>
        </div>
        <div className="rounded-xl glass-surface p-4 space-y-2">
          <h3 className="font-bold text-sm text-text">{isAr ? "أصوات الحشود اليومية" : "Recent Crowd Votes"}</h3>
          <div className="space-y-1.5 max-h-64 overflow-y-auto font-mono text-xs">
            {votes.map((v) => (
              <div key={v.id} className="flex items-center justify-between border-b border-border/50 pb-1">
                <span>{v.symbol} · {v.direction} · {v.vote_date}</span>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmTarget({
                      title: isAr ? "تأكيد حذف التصويت" : "Confirm Vote Deletion",
                      description: isAr
                        ? `هل تريد حذف تصويت ${v.symbol} (${v.vote_date}) نهائياً؟`
                        : `Permanently delete crowd vote for ${v.symbol} (${v.vote_date})?`,
                      onConfirm: async () => {
                        await runMutation(
                          async () => {
                            await apiFetch(`/crowd-votes/${v.id}`, { method: "DELETE" });
                            await loadData();
                          },
                          "تعذر حذف التصويت",
                          "Failed to delete crowd vote"
                        );
                      },
                    })
                  }
                  className="text-down hover:underline"
                >
                  {isAr ? "حذف" : "Delete"}
                </button>
              </div>
            ))}
            {votes.length === 0 && (
              <div className="text-muted">{isAr ? "لا توجد أصوات حشود" : "No crowd votes"}</div>
            )}
          </div>
        </div>
      </div>

      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4"
          onClick={() => !confirmBusy && setConfirmTarget(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl glass-floating p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm text-text">{confirmTarget.title}</h3>
            <p className="text-xs text-muted leading-relaxed">{confirmTarget.description}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmTarget(null)}
                className="px-3 py-1.5 rounded border border-border bg-surface text-text disabled:opacity-50"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void executeConfirm()}
                className="px-4 py-1.5 rounded bg-down text-white font-semibold disabled:opacity-50"
              >
                {confirmBusy ? (isAr ? "جارٍ الحذف…" : "Deleting…") : isAr ? "تأكيد الحذف" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
