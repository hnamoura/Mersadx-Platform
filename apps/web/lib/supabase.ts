import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey);

let sbClient: SupabaseClient | null = null;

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

export type Profile = {
  id: string;
  display_name?: string | null;
  username?: string | null;
  bio?: string | null;
  timezone?: string;
  default_chart_type?: string;
  locale: string;
  theme: string;
  plan_tier: string;
  role?: string;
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

export async function ensureUserProfile(
  supabase: SupabaseClient,
  user: User,
  displayNameOverride?: string
): Promise<Profile | null> {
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
    .upsert(
      {
        id: user.id,
        display_name: displayName,
        locale: "ar",
        theme: "dark",
        plan_tier: "free",
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();

  if (insErr) return null;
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
  const { error } = await supabase
    .from("user_preferences")
    .upsert(
      {
        user_id: userId,
        ...payload,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
  return !error;
}
