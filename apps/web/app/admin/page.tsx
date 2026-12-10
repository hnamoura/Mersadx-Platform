"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { marketApiBase } from "@/lib/market-data";
import { MobileNav } from "@/components/layout/MobileNav";
import {
  Users,
  Crown,
  Activity,
  FileCode,
  Search,
  Trash2,
  RotateCcw,
  Shield,
  Loader2,
} from "lucide-react";

type Tab = "overview" | "users" | "scripts" | "tickets";

interface AdminStats {
  total_users: number;
  plan_breakdown: Record<string, number>;
  ai_analyses_today: number;
  total_scripts: number;
}

interface AdminUser {
  id: string;
  display_name?: string;
  plan_tier: string;
  role: string;
  ai_daily_used: number;
  created_at: string;
}

interface AdminScript {
  id: string;
  title: string;
  owner_id: string;
  language: string;
  kind: string;
  is_public: boolean;
  created_at: string;
}

interface AdminTicket {
  id: string;
  user_id?: string | null;
  email?: string | null;
  category: string;
  subject: string;
  message: string;
  status: string;
  created_at: string;
}

const PLAN_TIERS = ["free", "pro", "premium"] as const;
const USER_ROLES = ["user", "admin"] as const;

export default function AdminPage() {
  const router = useRouter();
  const { locale, dir } = useLocale();
  const isAr = locale === "ar";

  const [status, setStatus] = React.useState<"loading" | "ready">("loading");
  const [tab, setTab] = React.useState<Tab>("overview");
  const [token, setToken] = React.useState<string | null>(null);

  const [stats, setStats] = React.useState<AdminStats | null>(null);
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [usersTotal, setUsersTotal] = React.useState(0);
  const [scripts, setScripts] = React.useState<AdminScript[]>([]);
  const [scriptsTotal, setScriptsTotal] = React.useState(0);
  const [tickets, setTickets] = React.useState<AdminTicket[]>([]);
  const [ticketsTotal, setTicketsTotal] = React.useState(0);
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busyRow, setBusyRow] = React.useState<string | null>(null);

  // ── Auth + role gate ─────────────────────────────────────────────────────
  React.useEffect(() => {
    let active = true;
    (async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        router.replace("/chart");
        return;
      }
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!session) {
        router.replace("/chart");
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.user.id)
        .single();
      if (!active) return;
      if (profile?.role !== "admin") {
        router.replace("/chart");
        return;
      }
      setToken(session.access_token);
      setStatus("ready");
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const apiFetch = React.useCallback(
    async (path: string, init?: RequestInit) => {
      if (!token) throw new Error("No admin token");
      const res = await fetch(`${marketApiBase()}/api/v1/admin${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(init?.headers || {}),
        },
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        throw new Error(detail.detail || `Admin API ${res.status}`);
      }
      return res.json();
    },
    [token]
  );

  const loadStats = React.useCallback(async () => {
    try {
      const data = await apiFetch("/stats");
      setStats(data);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [apiFetch]);

  const loadUsers = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "100" });
      if (search) qs.set("search", search);
      const data = await apiFetch(`/users?${qs}`);
      setUsers(data.users ?? []);
      setUsersTotal(data.total ?? 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, search]);

  const loadScripts = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch("/scripts?limit=100");
      setScripts(data.scripts ?? []);
      setScriptsTotal(data.total ?? 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  const loadTickets = React.useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch("/tickets?limit=100");
      setTickets(data.tickets ?? []);
      setTicketsTotal(data.total ?? 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  React.useEffect(() => {
    if (status !== "ready") return;
    void loadStats();
  }, [status, loadStats]);

  React.useEffect(() => {
    if (status !== "ready" || tab !== "users") return;
    const t = setTimeout(() => void loadUsers(), 250);
    return () => clearTimeout(t);
  }, [status, tab, loadUsers]);

  React.useEffect(() => {
    if (status !== "ready" || tab !== "scripts") return;
    void loadScripts();
  }, [status, tab, loadScripts]);

  React.useEffect(() => {
    if (status !== "ready" || tab !== "tickets") return;
    void loadTickets();
  }, [status, tab, loadTickets]);

  const updatePlan = async (user: AdminUser, plan_tier: string) => {
    setBusyRow(user.id);
    try {
      await apiFetch(`/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ plan_tier }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, plan_tier } : u))
      );
      void loadStats();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const updateRole = async (user: AdminUser, role: string) => {
    setBusyRow(user.id);
    try {
      await apiFetch(`/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, role } : u))
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const resetQuota = async (user: AdminUser) => {
    setBusyRow(user.id);
    try {
      await apiFetch(`/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ reset_ai_quota: true }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, ai_daily_used: 0 } : u))
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const deleteScript = async (script: AdminScript) => {
    setBusyRow(script.id);
    try {
      await apiFetch(`/scripts/${script.id}`, { method: "DELETE" });
      setScripts((prev) => prev.filter((s) => s.id !== script.id));
      setScriptsTotal((n) => Math.max(0, n - 1));
      void loadStats();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  const updateTicket = async (ticket: AdminTicket, statusVal: string, grantPlan?: string) => {
    setBusyRow(ticket.id);
    try {
      await apiFetch(`/tickets/${ticket.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: statusVal,
          ...(grantPlan ? { grant_plan_tier: grantPlan } : {}),
        }),
      });
      setTickets((prev) =>
        prev.map((t) => (t.id === ticket.id ? { ...t, status: statusVal } : t))
      );
      if (grantPlan) void loadStats();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyRow(null);
    }
  };

  if (status === "loading") {
    return (
      <div className="flex h-dvh items-center justify-center bg-surface text-muted">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  const kpis = [
    { label: isAr ? "المستخدمون" : "Users", value: stats?.total_users ?? 0, icon: Users },
    {
      label: isAr ? "برو / بريميوم" : "Pro / Premium",
      value: (stats?.plan_breakdown?.pro ?? 0) + (stats?.plan_breakdown?.premium ?? 0),
      icon: Crown,
    },
    { label: isAr ? "تحليلات اليوم" : "Daily AI Calls", value: stats?.ai_analyses_today ?? 0, icon: Activity },
    { label: isAr ? "السكربتات" : "Scripts", value: stats?.total_scripts ?? 0, icon: FileCode },
  ];

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: isAr ? "نظرة عامة" : "Overview" },
    { key: "users", label: isAr ? "المستخدمون" : "Users" },
    { key: "scripts", label: isAr ? "إدارة السكربتات" : "Scripts" },
    { key: "tickets", label: isAr ? "التذاكر والترقيات" : "Tickets & Upgrades" },
  ];

  return (
    <div className="flex h-dvh flex-col bg-surface text-text" dir={dir}>
      <header className="h-12 border-b border-border bg-surface-2 flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
          <Shield className="w-4 h-4" />
          <span className="text-sm">{isAr ? "لوحة الإدارة" : "Admin Dashboard"}</span>
        </div>
        <button
          onClick={() => router.push("/chart")}
          className="rounded border border-border bg-surface px-3 py-1 text-xs text-muted hover:text-text transition-colors"
        >
          {isAr ? "العودة للرسم" : "Back to Chart"}
        </button>
      </header>

      <div className="flex gap-1 px-4 py-2 border-b border-border shrink-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              tab === t.key
                ? "bg-accent/10 text-accent border border-accent"
                : "bg-surface-2 text-muted border border-transparent hover:text-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mx-4 mt-3 p-2 rounded bg-down/10 border border-down/30 text-xs text-down">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {tab === "overview" && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {kpis.map((k) => (
              <div
                key={k.label}
                className="rounded-xl border border-border bg-surface-2 p-4 flex flex-col gap-2"
              >
                <k.icon className="w-5 h-5 text-accent" />
                <span className="text-2xl font-bold">{k.value}</span>
                <span className="text-xs text-muted">{k.label}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "users" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 absolute top-2 start-2 text-muted" />
                <input
                  className="w-full ps-8 pe-3 py-1.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                  placeholder={isAr ? "بحث…" : "Search…"}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <span className="text-xs text-muted">
                {usersTotal} {isAr ? "مستخدم" : "users"}
              </span>
            </div>
            <table className="w-full text-start border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted bg-surface-2">
                  <th className="pb-2 px-2">{isAr ? "المستخدم" : "User"}</th>
                  <th className="pb-2 px-2">{isAr ? "الخطة" : "Plan"}</th>
                  <th className="pb-2 px-2">{isAr ? "الدور" : "Role"}</th>
                  <th className="pb-2 px-2">{isAr ? "الذكاء اليومي" : "AI Used"}</th>
                  <th className="pb-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-surface/50 transition-colors">
                    <td className="py-2 px-2">
                      <div className="flex flex-col">
                        <span className="text-text">{u.display_name || u.id.slice(0, 8)}</span>
                        <span className="text-[10px] text-muted font-mono">{u.id.slice(0, 12)}…</span>
                      </div>
                    </td>
                    <td className="py-2 px-2">
                      <select
                        className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none disabled:opacity-50"
                        value={u.plan_tier}
                        disabled={busyRow === u.id}
                        onChange={(e) => void updatePlan(u, e.target.value)}
                      >
                        {PLAN_TIERS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <select
                        className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none disabled:opacity-50"
                        value={u.role}
                        disabled={busyRow === u.id}
                        aria-label={isAr ? "تغيير الدور" : "Change role"}
                        onChange={(e) => void updateRole(u, e.target.value)}
                      >
                        {USER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2 font-mono text-muted">{u.ai_daily_used}</td>
                    <td className="py-2 px-2">
                      <button
                        onClick={() => void resetQuota(u)}
                        disabled={busyRow === u.id}
                        className="flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-xs text-muted hover:text-text disabled:opacity-50 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {isAr ? "تصفير الحصة" : "Reset AI Quota"}
                      </button>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && !loading && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-muted">
                      {isAr ? "لا توجد نتائج" : "No users"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === "scripts" && (
          <div className="flex flex-col gap-3">
            <span className="text-xs text-muted">
              {scriptsTotal} {isAr ? "سكربت" : "scripts"}
            </span>
            <table className="w-full text-start border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted bg-surface-2">
                  <th className="pb-2 px-2">{isAr ? "العنوان" : "Title"}</th>
                  <th className="pb-2 px-2">{isAr ? "النوع" : "Kind"}</th>
                  <th className="pb-2 px-2">{isAr ? "لغة" : "Language"}</th>
                  <th className="pb-2 px-2">{isAr ? "عام" : "Public"}</th>
                  <th className="pb-2 px-2">{isAr ? "إجراءات" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {scripts.map((s) => (
                  <tr key={s.id} className="hover:bg-surface/50 transition-colors">
                    <td className="py-2 px-2 text-text">{s.title}</td>
                    <td className="py-2 px-2 text-muted">{s.kind}</td>
                    <td className="py-2 px-2 font-mono text-muted">{s.language}</td>
                    <td className="py-2 px-2 text-muted">{s.is_public ? "✓" : "—"}</td>
                    <td className="py-2 px-2">
                      <button
                        onClick={() => void deleteScript(s)}
                        disabled={busyRow === s.id}
                        className="flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-xs text-red-400 hover:bg-red-500/20 disabled:opacity-50 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        {isAr ? "حذف" : "Delete"}
                      </button>
                    </td>
                  </tr>
                ))}
                {scripts.length === 0 && !loading && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-muted">
                      {isAr ? "لا توجد سكربتات" : "No scripts"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === "tickets" && (
          <div className="flex flex-col gap-3">
            <span className="text-xs text-muted">
              {ticketsTotal} {isAr ? "تذكرة" : "tickets"}
            </span>
            <table className="w-full text-start border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted bg-surface-2">
                  <th className="pb-2 px-2">{isAr ? "الفئة" : "Category"}</th>
                  <th className="pb-2 px-2">{isAr ? "الموضوع والرسالة" : "Subject & Message"}</th>
                  <th className="pb-2 px-2">{isAr ? "الحالة" : "Status"}</th>
                  <th className="pb-2 px-2">{isAr ? "ترقية فورية" : "Quick Upgrade"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-surface/50 transition-colors align-top">
                    <td className="py-2 px-2 font-mono text-xs text-accent">{t.category}</td>
                    <td className="py-2 px-2">
                      <div className="font-medium text-text">{t.subject}</div>
                      <div className="text-xs text-muted mt-0.5 whitespace-pre-wrap">{t.message}</div>
                      {(t.email || t.user_id) && (
                        <div className="text-[10px] font-mono text-muted mt-1">
                          {t.email || t.user_id}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      <select
                        className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none disabled:opacity-50"
                        value={t.status}
                        disabled={busyRow === t.id}
                        onChange={(e) => void updateTicket(t, e.target.value)}
                      >
                        <option value="open">open</option>
                        <option value="in_progress">in_progress</option>
                        <option value="resolved">resolved</option>
                        <option value="closed">closed</option>
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      {t.user_id && t.category === "plan_upgrade" ? (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            disabled={busyRow === t.id}
                            onClick={() => void updateTicket(t, "resolved", "pro")}
                            className="px-2 py-1 rounded border border-accent/40 bg-accent/10 text-[11px] text-accent hover:bg-accent/20"
                          >
                            Pro
                          </button>
                          <button
                            type="button"
                            disabled={busyRow === t.id}
                            onClick={() => void updateTicket(t, "resolved", "premium")}
                            className="px-2 py-1 rounded border border-up/40 bg-up/10 text-[11px] text-up hover:bg-up/20"
                          >
                            Premium
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {tickets.length === 0 && !loading && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-xs text-muted">
                      {isAr ? "لا توجد تذاكر حالياً" : "No support tickets"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <MobileNav />
    </div>
  );
}