"use client";

import * as React from "react";
import {
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserX,
} from "lucide-react";
import type { AdminApiFn, AdminInvite, AdminUser } from "./types";

const PLAN_TIERS = ["free", "pro", "premium"] as const;
const USER_ROLES = ["user", "admin"] as const;

export function AdminUsersTab({
  apiFetch,
  isAr,
  onStatsChanged,
}: {
  apiFetch: AdminApiFn;
  isAr: boolean;
  onStatsChanged: () => void;
}) {
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [total, setTotal] = React.useState(0);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [planFilter, setPlanFilter] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [busyRow, setBusyRow] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [actionUser, setActionUser] = React.useState<{
    user: AdminUser;
    mode: "suspend" | "ban" | "override";
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<AdminUser | null>(null);
  const [reasonInput, setReasonInput] = React.useState("");
  const [suspendHours, setSuspendHours] = React.useState(24);
  const [aiOverrideInput, setAiOverrideInput] = React.useState("");

  const loadUsers = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: "100" });
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter) qs.set("status", statusFilter);
      if (planFilter) qs.set("plan_tier", planFilter);
      const data = await apiFetch(`/users?${qs}`);
      setUsers(data.users ?? []);
      setTotal(data.total ?? 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, search, statusFilter, planFilter]);

  React.useEffect(() => {
    const t = setTimeout(() => void loadUsers(), 250);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const patchUser = async (uid: string, payload: Record<string, any>) => {
    setBusyRow(uid);
    setError(null);
    try {
      await apiFetch(`/users/${uid}`, { method: "PATCH", body: JSON.stringify(payload) });
      await loadUsers();
      onStatsChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const forceLogout = async (u: AdminUser) => {
    setBusyRow(u.id);
    setError(null);
    try {
      await apiFetch(`/users/${u.id}/force-logout`, { method: "POST" });
      await loadUsers();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const confirmDeleteUser = async (u: AdminUser) => {
    setBusyRow(u.id);
    setError(null);
    try {
      await apiFetch(`/users/${u.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      await loadUsers();
      onStatsChanged();
    } catch (e) {
      setError(
        (e as Error).message ||
          (isAr ? "تعذر حذف المستخدم" : "Failed to delete user")
      );
    } finally {
      setBusyRow(null);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 absolute top-2.5 start-2.5 text-muted" />
          <input
            className="w-full ps-8 pe-3 py-1.5 rounded border border-border bg-surface-2 text-text outline-none focus:border-accent"
            placeholder={isAr ? "بحث بالبريد، الاسم، @handle أو UUID…" : "Search email, name, handle, or UUID…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded border border-border bg-surface-2 px-2.5 py-1.5 text-text"
        >
          <option value="">{isAr ? "كل الحالات" : "All Statuses"}</option>
          <option value="active">{isAr ? "نشط" : "active"}</option>
          <option value="pending">{isAr ? "قيد الانتظار" : "pending"}</option>
          <option value="pending_invite">{isAr ? "بانتظار الدعوة" : "pending_invite"}</option>
          <option value="suspended">{isAr ? "موقوف" : "suspended"}</option>
          <option value="banned">{isAr ? "محظور" : "banned"}</option>
        </select>
        <select
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          className="rounded border border-border bg-surface-2 px-2.5 py-1.5 text-text"
        >
          <option value="">{isAr ? "كل الباقات" : "All Plans"}</option>
          <option value="free">{isAr ? "مجاني" : "free"}</option>
          <option value="pro">{isAr ? "احترافي (Pro)" : "pro"}</option>
          <option value="premium">{isAr ? "مميز (Premium)" : "premium"}</option>
        </select>
        <span className="text-muted ms-auto">
          {total} {isAr ? "مستخدم" : "users"}
        </span>
      </div>

      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}

      <div className="overflow-x-auto">
        <table className="w-full text-start border-collapse">
          <thead>
            <tr className="border-b border-border text-muted bg-surface-2">
              <th className="py-2 px-2">{isAr ? "الحساب" : "Account"}</th>
              <th className="py-2 px-2">{isAr ? "الحالة" : "Status"}</th>
              <th className="py-2 px-2">{isAr ? "الباقة" : "Plan"}</th>
              <th className="py-2 px-2">{isAr ? "الدور" : "Role"}</th>
              <th className="py-2 px-2">{isAr ? "AI" : "AI"}</th>
              <th className="py-2 px-2">{isAr ? "إجراءات التحكم" : "Controls"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.map((u) => {
              const st = u.status || "active";
              return (
                <tr key={u.id} className="hover:bg-surface/40">
                  <td className="py-2 px-2">
                    <div className="flex items-center gap-1.5 font-medium text-text">
                      <span>{u.display_name || u.email || u.id.slice(0, 8)}</span>
                      {u.is_verified_creator && (
                        <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-muted font-mono">
                      {u.email || "—"} {u.username ? `· @${u.username}` : ""}
                    </div>
                    {u.ban_reason && (
                      <div className="text-xs text-down mt-0.5">{u.ban_reason}</div>
                    )}
                  </td>
                  <td className="py-2 px-2">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full font-mono text-xs uppercase ${
                        st === "active"
                          ? "bg-up/15 text-up"
                          : st === "banned" || st === "suspended"
                            ? "bg-down/15 text-down"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {st}
                    </span>
                  </td>
                  <td className="py-2 px-2">
                    <select
                      className="rounded border border-border bg-surface px-2 py-1 text-text outline-none"
                      value={u.plan_tier}
                      disabled={busyRow === u.id}
                      onChange={(e) => void patchUser(u.id, { plan_tier: e.target.value })}
                    >
                      {PLAN_TIERS.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 px-2">
                    <select
                      className="rounded border border-border bg-surface px-2 py-1 text-text outline-none"
                      value={u.role}
                      disabled={busyRow === u.id}
                      aria-label={isAr ? "تغيير الدور" : "Change role"}
                      onChange={(e) => void patchUser(u.id, { role: e.target.value })}
                    >
                      {USER_ROLES.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 px-2 font-mono text-muted">
                    {u.ai_daily_used}
                    {u.ai_daily_limit_override != null ? `/${u.ai_daily_limit_override}` : ""}
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex flex-wrap gap-1">
                      {st !== "active" && (
                        <button
                          type="button"
                          disabled={busyRow === u.id}
                          onClick={() => void patchUser(u.id, { status: "active" })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-up/40 bg-up/10 text-up"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {isAr ? "تفعيل" : "Activate"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => void patchUser(u.id, { reset_ai_quota: true })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-muted hover:text-text"
                        title={isAr ? "تصفير حصة AI" : "Reset AI Quota"}
                      >
                        <RotateCcw className="w-3 h-3" />
                        {isAr ? "تصفير" : "Reset AI"}
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() =>
                          void patchUser(u.id, { is_verified_creator: !u.is_verified_creator })
                        }
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border ${
                          u.is_verified_creator
                            ? "border-sky-400/50 bg-sky-500/15 text-sky-400"
                            : "border-border bg-surface text-muted hover:text-text"
                        }`}
                      >
                        <BadgeCheck className="w-3 h-3" />
                        {isAr ? "توثيق" : "Verify"}
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => {
                          setActionUser({ user: u, mode: "override" });
                          setAiOverrideInput(
                            u.ai_daily_limit_override != null ? String(u.ai_daily_limit_override) : ""
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-muted hover:text-text"
                      >
                        {isAr ? "حد AI" : "AI Cap"}
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => {
                          setActionUser({ user: u, mode: "suspend" });
                          setReasonInput(u.ban_reason || "");
                          setSuspendHours(24);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      >
                        <Clock className="w-3 h-3" />
                        {isAr ? "إيقاف" : "Suspend"}
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => {
                          setActionUser({ user: u, mode: "ban" });
                          setReasonInput(u.ban_reason || "");
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-down/40 bg-down/10 text-down"
                      >
                        <Ban className="w-3 h-3" />
                        {isAr ? "حظر" : "Ban"}
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => void forceLogout(u)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface text-muted hover:text-text"
                        title={isAr ? "تسجيل خروج إجباري" : "Force Sign-Out"}
                      >
                        <LogOut className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyRow === u.id}
                        onClick={() => setDeleteTarget(u)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-down/40 bg-down/10 text-down"
                        title={isAr ? "حذف الحساب" : "Delete User"}
                        aria-label={isAr ? "حذف الحساب" : "Delete User"}
                      >
                        <UserX className="w-3 h-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {users.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted">
                  {isAr ? "لا توجد نتائج مطابقة" : "No users found"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4"
          onClick={() => busyRow !== deleteTarget.id && setDeleteTarget(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl glass-floating p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm text-text">
              {isAr ? "تأكيد حذف الحساب" : "Confirm Account Deletion"}
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {isAr
                ? `هل تريد حذف المستخدم ${deleteTarget.email || deleteTarget.display_name || deleteTarget.id} نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`
                : `Permanently delete user ${deleteTarget.email || deleteTarget.display_name || deleteTarget.id}? This action cannot be undone.`}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyRow === deleteTarget.id}
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 rounded border border-border bg-surface text-text disabled:opacity-50"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={busyRow === deleteTarget.id}
                onClick={() => void confirmDeleteUser(deleteTarget)}
                className="px-4 py-1.5 rounded bg-down text-white font-semibold disabled:opacity-50"
              >
                {busyRow === deleteTarget.id
                  ? isAr
                    ? "جارٍ الحذف…"
                    : "Deleting…"
                  : isAr
                    ? "تأكيد الحذف"
                    : "Delete User"}
              </button>
            </div>
          </div>
        </div>
      )}

      {actionUser && (
        <div
          className="fixed inset-0 z-50 glass-backdrop flex items-center justify-center p-4"
          onClick={() => setActionUser(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-floating p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-sm text-text">
              {actionUser.mode === "override"
                ? isAr
                  ? "تخصيص حد AI اليومي"
                  : "Custom Daily AI Limit"
                : actionUser.mode === "suspend"
                  ? isAr
                    ? "إيقاف مؤقت للمستخدم"
                    : "Suspend Account"
                  : isAr
                    ? "حظر الحساب"
                    : "Ban Account"}
            </h3>
            <div className="text-xs font-mono text-muted">
              {actionUser.user.email || actionUser.user.id}
            </div>
            {actionUser.mode === "override" ? (
              <div className="space-y-2">
                <input
                  type="number"
                  min={0}
                  value={aiOverrideInput}
                  onChange={(e) => setAiOverrideInput(e.target.value)}
                  placeholder={isAr ? "اتركه فارغاً لاستخدام حد الخطة" : "Leave empty for plan default"}
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-text"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setActionUser(null)} className="px-3 py-1.5 rounded border border-border">
                    {isAr ? "إلغاء" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const trimmed = aiOverrideInput.trim();
                      await patchUser(
                        actionUser.user.id,
                        trimmed ? { ai_daily_limit_override: Number(trimmed) } : { clear_ai_override: true }
                      );
                      setActionUser(null);
                    }}
                    className="px-4 py-1.5 rounded bg-accent text-white font-semibold"
                  >
                    {isAr ? "حفظ" : "Save"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {actionUser.mode === "suspend" && (
                  <div>
                    <label className="block text-muted mb-1">{isAr ? "المدة بالساعات" : "Duration (Hours)"}</label>
                    <input
                      type="number"
                      min={1}
                      max={8760}
                      value={suspendHours}
                      onChange={(e) => setSuspendHours(Number(e.target.value || 24))}
                      className="w-full rounded border border-border bg-surface px-3 py-1.5 text-text"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-muted mb-1">{isAr ? "السبب" : "Reason"}</label>
                  <input
                    type="text"
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    className="w-full rounded border border-border bg-surface px-3 py-1.5 text-text"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setActionUser(null)} className="px-3 py-1.5 rounded border border-border">
                    {isAr ? "إلغاء" : "Cancel"}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (actionUser.mode === "suspend") {
                        await patchUser(actionUser.user.id, {
                          status: "suspended",
                          suspended_hours: suspendHours,
                          ban_reason: reasonInput.trim() || null,
                        });
                      } else {
                        await patchUser(actionUser.user.id, {
                          status: "banned",
                          ban_reason: reasonInput.trim() || "Violation of terms",
                        });
                      }
                      setActionUser(null);
                    }}
                    className="px-4 py-1.5 rounded bg-down text-white font-semibold"
                  >
                    {isAr ? "تأكيد" : "Confirm"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminInvitesTab({ apiFetch, isAr }: { apiFetch: AdminApiFn; isAr: boolean }) {
  const [invites, setInvites] = React.useState<AdminInvite[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [count, setCount] = React.useState(1);
  const [prefix, setPrefix] = React.useState("MX");
  const [maxUses, setMaxUses] = React.useState(1);
  const [expiresDays, setExpiresDays] = React.useState("");
  const [note, setNote] = React.useState("");
  const [copied, setCopied] = React.useState<string | null>(null);

  const loadInvites = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch("/invites?limit=150");
      setInvites(data.invites ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  React.useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/invites", {
        method: "POST",
        body: JSON.stringify({
          count: Math.max(1, Math.min(50, count)),
          prefix: prefix.trim() || "MX",
          max_uses: Math.max(1, maxUses),
          ...(expiresDays.trim() ? { expires_days: Number(expiresDays) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setNote("");
      await loadInvites();
    } catch (e2) {
      setError((e2 as Error).message);
    }
  };

  const toggleActive = async (inv: AdminInvite) => {
    try {
      await apiFetch(`/invites/${encodeURIComponent(inv.code)}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !(inv.is_active ?? true) }),
      });
      await loadInvites();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteInvite = async (inv: AdminInvite) => {
    try {
      await apiFetch(`/invites/${encodeURIComponent(inv.code)}`, { method: "DELETE" });
      await loadInvites();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const copyShareUrl = (code: string) => {
    try {
      const link = `${window.location.origin}/intro?invite=${encodeURIComponent(code)}`;
      void navigator.clipboard?.writeText(link);
      setCopied(code);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <form
        onSubmit={handleCreate}
        className="rounded-xl glass-surface p-4 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-muted mb-1">{isAr ? "العدد" : "Count"}</label>
          <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value || 1))} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-text" />
        </div>
        <div>
          <label className="block text-muted mb-1">{isAr ? "البادئة" : "Prefix"}</label>
          <input type="text" dir="ltr" value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-text" />
        </div>
        <div>
          <label className="block text-muted mb-1">{isAr ? "الحد الأقصى" : "Max Uses"}</label>
          <input type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value || 1))} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-text" />
        </div>
        <div>
          <label className="block text-muted mb-1">{isAr ? "صلاحية (أيام)" : "Expires (Days)"}</label>
          <input type="number" min={1} placeholder={isAr ? "غير محدود" : "Never"} value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-text" />
        </div>
        <div>
          <label className="block text-muted mb-1">{isAr ? "ملاحظة" : "Note"}</label>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={isAr ? "مثال: دفعة VIP" : "VIP batch"} className="w-full rounded border border-border bg-surface px-2.5 py-1.5 text-text" />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-accent text-white font-semibold hover:bg-accent-hover">
          <Plus className="w-3.5 h-3.5" />
          <span>{isAr ? "إنشاء أكواد" : "Generate"}</span>
        </button>
      </form>

      {error && <div className="p-2.5 rounded bg-down/10 border border-down/30 text-down">{error}</div>}

      <div className="overflow-x-auto">
        <table className="w-full text-start border-collapse">
          <thead>
            <tr className="border-b border-border text-muted bg-surface-2">
              <th className="py-2 px-2"><KeyRound className="w-3.5 h-3.5 inline me-1" />{isAr ? "الكود" : "Code"}</th>
              <th className="py-2 px-2">{isAr ? "الاستخدام" : "Usage"}</th>
              <th className="py-2 px-2">{isAr ? "الحالة" : "Active"}</th>
              <th className="py-2 px-2">{isAr ? "الانتهاء" : "Expires"}</th>
              <th className="py-2 px-2">{isAr ? "ملاحظة" : "Note"}</th>
              <th className="py-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {invites.map((inv) => (
              <tr key={inv.code}>
                <td className="py-2 px-2 font-mono font-bold text-text">{inv.code}</td>
                <td className="py-2 px-2 font-mono text-muted">{inv.used_count}/{inv.max_uses}</td>
                <td className="py-2 px-2">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-mono ${inv.is_active !== false ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>
                    {inv.is_active !== false ? (isAr ? "نشط" : "active") : isAr ? "ملغى" : "revoked"}
                  </span>
                </td>
                <td className="py-2 px-2 text-muted font-mono">
                  {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : "—"}
                </td>
                <td className="py-2 px-2 text-muted">{inv.note || "—"}</td>
                <td className="py-2 px-2 flex gap-1.5">
                  <button type="button" onClick={() => copyShareUrl(inv.code)} className="px-2 py-1 rounded border border-border bg-surface inline-flex items-center gap-1">
                    {copied === inv.code ? <Check className="w-3 h-3 text-up" /> : <Copy className="w-3 h-3" />}
                    {isAr ? "رابط" : "Link"}
                  </button>
                  <button type="button" onClick={() => void toggleActive(inv)} className="px-2 py-1 rounded border border-border bg-surface text-muted hover:text-text">
                    {inv.is_active !== false ? (isAr ? "إلغاء" : "Revoke") : (isAr ? "تفعيل" : "Enable")}
                  </button>
                  <button type="button" onClick={() => void deleteInvite(inv)} className="px-2 py-1 rounded border border-down/40 bg-down/10 text-down">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </td>
              </tr>
            ))}
            {invites.length === 0 && !loading && (
              <tr><td colSpan={6} className="py-8 text-center text-muted">{isAr ? "لا توجد أكواد" : "No invites yet"}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
