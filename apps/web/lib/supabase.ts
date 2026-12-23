import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { isSchemaMissingError } from "@/lib/cloud-sync-merge";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey);

let sbClient: SupabaseClient | null = null;
let journalColumnUnsupported = false;

export function resetJournalColumnSupportFlag(): void {
  journalColumnUnsupported = false;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!hasSupabase) return null;
  if (!sbClient) {
    sbClient = createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return sbClient;
}

export function isSupabaseConfigured(): boolean {
  return hasSupabase;
}

export type ProfileStatus = "active" | "pending" | "pending_invite" | "suspended" | "banned";

export type Profile = {
  id: string;
  email?: string | null;
  display_name?: string | null;
  username?: string | null;
  bio?: string | null;
  timezone?: string;
  default_chart_type?: string;
  locale: string;
  theme: string;
  plan_tier: string;
  role?: string;
  status?: ProfileStatus;
  ban_reason?: string | null;
  suspended_until?: string | null;
  force_logout_at?: string | null;
  is_verified_creator?: boolean;
  ai_daily_limit_override?: number | null;
  invite_code_used?: string | null;
  ai_daily_used: number;
  ai_quota_reset_at: string;
  invite_quota: number;
  telegram_chat_id?: string | null;
  notification_email?: string | null;
  push_subscription_json?: Record<string, any> | null;
};

export type UserPreferencesRow = {
  user_id: string;
  watchlists_json: any;
  symbol_flags_json: Record<string, string>;
  custom_colors_json: { candleUpColor?: string | null; candleDownColor?: string | null };
  chart_settings_json: Record<string, any>;
  favorite_tools_json: string[];
  drawing_templates_json: any[];
  indicator_templates_json: any[];
  journal_data_json?: Record<string, any>;
  replay_progress_json: Record<string, any>;
  custom_scripts_json?: any[];
  updated_at?: string;
};

export type Workspace = {
  id: string;
  user_id: string;
  name: string;
  layout_mode: string;
  panes_json: any;
  watchlist_json: string[];
  is_default: boolean;
  updated_at: string;
};

export type DrawingRow = {
  id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  overlay_type: string;
  points_json: any;
  styles_json: any;
  created_at: string;
  updated_at: string;
};

export type Script = {
  id: string;
  owner_id: string;
  title: string;
  kind: string;
  language: string;
  source_code: string;
  is_overlay: boolean;
  is_public: boolean;
  is_private_runtime: boolean;
  inputs_json?: Record<string, any> | null;
  description?: string | null;
  downloads?: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type AlertRow = {
  id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  condition_type: string;
  target_value: number | null;
  script_id: string | null;
  drawing_id?: string | null;
  indicator_config?: Record<string, any> | null;
  repeat?: boolean;
  webhook_url?: string | null;
  message: string | null;
  status: string;
  triggered_at: string | null;
  created_at: string;
};

export type AlertLogRow = {
  id: string;
  alert_id: string | null;
  user_id: string;
  symbol: string;
  trigger_price: number | null;
  message: string | null;
  webhook_status: number | null;
  delivery_channel?: string | null;
  delivery_status?: string | null;
  delivery_error?: string | null;
  retry_count?: number | null;
  triggered_at: string;
};

export type SymbolNoteRow = {
  id: string;
  user_id: string;
  symbol: string;
  note: string;
  updated_at: string;
};

export type PortfolioEntryRow = {
  id: string;
  user_id: string;
  symbol: string;
  amount: number;
  avg_buy_price: number;
  created_at: string;
  updated_at: string;
};

export type AIAnalysis = {
  id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  school: string;
  zones_json: any;
  summary_ar: string | null;
  summary_en: string | null;
  created_at: string;
};

export async function fetchServerProfileMe(
  accessToken: string,
  apiBaseOverride?: string
): Promise<{ profile: Profile | null; forceLoggedOut: boolean }> {
  const configuredBase = (
    apiBaseOverride ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    "https://mersadx-api.onrender.com"
  ).replace(/\/+$/, "");
  try {
    const res = await fetch(`${configuredBase}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (res.status === 401) {
      return { profile: null, forceLoggedOut: true };
    }
    if (res.ok) {
      const data = await res.json();
      return { profile: (data?.profile as Profile) ?? null, forceLoggedOut: false };
    }
  } catch {
    // Fallback cleanly to direct Supabase query if API is cold-starting
  }
  return { profile: null, forceLoggedOut: false };
}

export async function ensureUserProfile(
  supabase: SupabaseClient,
  user: User,
  displayNameOverride?: string
): Promise<Profile | null> {
  // Always reconcile with server /api/v1/auth/me first so ADMIN_EMAILS & status stay authoritative
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      const srv = await fetchServerProfileMe(token);
      if (srv.forceLoggedOut) {
        await supabase.auth.signOut();
        return null;
      }
      if (srv.profile) {
        return srv.profile;
      }
    }
  } catch {
    // ignore and check Supabase table directly
  }

  const { data: existing, error: selErr } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!selErr && existing) {
    return existing as Profile;
  }

  const displayName =
    displayNameOverride?.trim() ||
    (user.user_metadata?.full_name as string | undefined) ||
    (user.user_metadata?.name as string | undefined) ||
    user.email?.split("@")[0] ||
    "Trader";

  const { data: inserted, error: insErr } = await supabase
    .from("profiles")
    .insert({
      id: user.id,
      display_name: displayName,
      locale: "ar",
      theme: "dark",
    })
    .select("*")
    .single();

  if (insErr) {
    const { data: retryRow } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();
    return (retryRow as Profile) ?? null;
  }
  return inserted as Profile;
}

export async function fetchDefaultWorkspace(
  supabase: SupabaseClient,
  userId: string
): Promise<Workspace | null> {
  const { data, error } = await supabase
    .from("workspaces")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data as Workspace;
}

export async function saveDefaultWorkspace(
  supabase: SupabaseClient,
  userId: string,
  payload: {
    name?: string;
    layout_mode: string;
    panes_json: any;
    watchlist_json: string[];
  },
  existingId?: string | null
): Promise<Workspace | null> {
  if (existingId) {
    const { data, error } = await supabase
      .from("workspaces")
      .update({
        ...(payload.name ? { name: payload.name } : {}),
        layout_mode: payload.layout_mode,
        panes_json: payload.panes_json,
        watchlist_json: payload.watchlist_json,
        is_default: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingId)
      .eq("user_id", userId)
      .select("*")
      .single();
    return error ? null : (data as Workspace);
  }

  const { data, error } = await supabase
    .from("workspaces")
    .insert({
      user_id: userId,
      name: payload.name || "Default Workspace",
      layout_mode: payload.layout_mode,
      panes_json: payload.panes_json,
      watchlist_json: payload.watchlist_json,
      is_default: true,
    })
    .select("*")
    .single();
  return error ? null : (data as Workspace);
}

export async function fetchUserPreferences(
  supabase: SupabaseClient,
  userId: string
): Promise<UserPreferencesRow | null> {
  const { data, error } = await supabase
    .from("user_preferences")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as UserPreferencesRow;
}

export async function saveUserPreferences(
  supabase: SupabaseClient,
  userId: string,
  payload: Partial<Omit<UserPreferencesRow, "user_id" | "updated_at">>
): Promise<boolean> {
  const hasJournalField = Object.prototype.hasOwnProperty.call(payload, "journal_data_json");
  const buildRow = (omitJournal: boolean) => {
    const rest = { ...payload };
    if (omitJournal) delete rest.journal_data_json;
    return {
      user_id: userId,
      ...rest,
      updated_at: new Date().toISOString(),
    };
  };

  try {
    const { error } = await supabase
      .from("user_preferences")
      .upsert(buildRow(journalColumnUnsupported), { onConflict: "user_id" });

    if (!error) return true;

    // Graceful pre-migration fallback: if journal_data_json column is missing (42703 / 42P01 / PGRST204),
    // remember for the session and retry once without journal_data_json so templates keep syncing cleanly.
    if (hasJournalField && !journalColumnUnsupported && isSchemaMissingError(error)) {
      journalColumnUnsupported = true;
      const { error: retryError } = await supabase
        .from("user_preferences")
        .upsert(buildRow(true), { onConflict: "user_id" });
      return !retryError;
    }

    return false;
  } catch {
    return false;
  }
}
