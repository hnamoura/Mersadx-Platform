import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey);

let sbClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!hasSupabase) return null;
  if (!sbClient) {
    sbClient = createClient(supabaseUrl!, supabaseAnonKey!);
  }
  return sbClient;
}

export function isSupabaseConfigured(): boolean {
  return hasSupabase;
}

export type Profile = {
  id: string;
  display_name?: string;
  locale: string;
  theme: string;
  plan_tier: string;
  role?: string;
  ai_daily_used: number;
  ai_quota_reset_at: string;
  invite_quota: number;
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

export type Drawing = {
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
  version: number;
  created_at: string;
  updated_at: string;
};

export type Alert = {
  id: string;
  user_id: string;
  symbol: string;
  timeframe: string;
  condition_type: string;
  target_value: number | null;
  script_id: string | null;
  message: string | null;
  status: string;
  triggered_at: string | null;
  created_at: string;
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
