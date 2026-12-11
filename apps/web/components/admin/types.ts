import { marketApiBase } from "@/lib/market-data";

export type AdminTabKey =
  | "overview"
  | "settings"
  | "users"
  | "invites"
  | "moderation"
  | "challenges"
  | "alerts"
  | "tickets";

export interface AdminStats {
  total_users: number;
  active_users: number;
  pending_users: number;
  banned_users: number;
  plan_breakdown: Record<string, number>;
  ai_analyses_today: number;
  total_scripts: number;
  pending_scripts: number;
  open_tickets: number;
  active_alerts: number;
  failed_alerts_24h: number;
  active_live_rooms: number;
}

export interface AdminHealth {
  status: string;
  uptime_sec: number;
  requests_total: number;
  errors_5xx: number;
  last_latency_ms: number;
  binance_vision_cooldown: boolean;
  recent_worker_runs: WorkerRunRow[];
  top_routes: Record<string, number>;
}

export interface AdminUser {
  id: string;
  email?: string | null;
  display_name?: string | null;
  username?: string | null;
  plan_tier: string;
  role: string;
  status?: string;
  ban_reason?: string | null;
  suspended_until?: string | null;
  force_logout_at?: string | null;
  is_verified_creator?: boolean;
  ai_daily_limit_override?: number | null;
  ai_daily_used: number;
  invite_quota?: number;
  invite_code_used?: string | null;
  created_at: string;
}

export interface AdminInvite {
  code: string;
  creator_id?: string | null;
  max_uses: number;
  used_count: number;
  expires_at?: string | null;
  is_active?: boolean;
  revoked_at?: string | null;
  note?: string | null;
  created_at: string;
}

export interface AdminScript {
  id: string;
  title: string;
  description?: string | null;
  source_code?: string;
  owner_id: string;
  language: string;
  kind: string;
  is_public: boolean;
  is_private_runtime?: boolean;
  moderation_status?: string;
  is_featured?: boolean;
  moderation_reason?: string | null;
  downloads?: number;
  created_at: string;
}

export interface AdminReview {
  id: string;
  target_slug: string;
  script_id?: string | null;
  user_id: string;
  rating: number;
  comment?: string | null;
  created_at: string;
}

export interface AdminPrediction {
  id: string;
  user_id: string;
  author_name: string;
  symbol: string;
  timeframe: string;
  direction: string;
  entry_price: number;
  stop_price: number;
  target_price: number;
  status: string;
  pnl_pct?: number | null;
  notes?: string | null;
  created_at: string;
}

export interface AdminTicket {
  id: string;
  user_id?: string | null;
  email?: string | null;
  category: string;
  subject: string;
  message: string;
  status: string;
  admin_reply?: string | null;
  replied_at?: string | null;
  created_at: string;
}

export interface WorkerRunRow {
  id: string;
  job_name: string;
  evaluated: number;
  triggered: number;
  errors_count: number;
  ran_at: string;
}

export interface AdminAlertRow {
  id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  condition_type: string;
  target_value: number | null;
  status: string;
  watchlist_wide?: boolean;
  repeat?: boolean;
  last_triggered_at?: string | null;
  created_at: string;
}

export interface AdminAlertLogRow {
  id: string;
  alert_id?: string | null;
  user_id: string;
  symbol: string;
  trigger_price?: number | null;
  message?: string | null;
  delivery_channel?: string | null;
  delivery_status?: string | null;
  delivery_error?: string | null;
  retry_count?: number | null;
  triggered_at: string;
}

export interface AdminAuditLogRow {
  id: string;
  actor_id?: string | null;
  action: string;
  target_type: string;
  target_id?: string | null;
  details_json?: Record<string, any>;
  created_at: string;
}

export type AdminApiFn = (path: string, init?: RequestInit) => Promise<any>;

export async function adminFetchWithToken(token: string, path: string, init?: RequestInit) {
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
}
