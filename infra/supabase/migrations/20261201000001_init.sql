-- Enable UUID extension
create extension if not exists "pgcrypto";

-- 1. User Profiles & Plan Entitlements
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro', 'premium')),
  ai_daily_used int not null default 0,
  ai_quota_reset_at timestamptz not null default now(),
  invite_quota int not null default 50,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Invite Codes (Optional Gated Onboarding)
create table public.invite_codes (
  code text primary key,
  creator_id uuid references public.profiles(id) on delete set null,
  max_uses int not null default 1,
  used_count int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Saved Chart Workspaces & Layouts
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Default Workspace',
  layout_mode text not null default '1x1' check (layout_mode in ('1x1', '1x2', '2x1', '2x2')),
  panes_json jsonb not null default '[]'::jsonb,
  watchlist_json jsonb not null default '["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT"]'::jsonb,
  is_default boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 4. Persisted Chart Drawings (Per User + Symbol)
create table public.drawings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null,
  overlay_type text not null,
  points_json jsonb not null,
  styles_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Custom Indicators & Strategies (MersadScript DSL + Pro JS WASM)
create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  kind text not null default 'indicator' check (kind in ('indicator', 'strategy')),
  language text not null default 'mersadscript' check (language in ('mersadscript', 'js_wasm')),
  source_code text not null,
  is_overlay boolean not null default true,
  is_public boolean not null default false,
  is_private_runtime boolean not null default false,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Price & Indicator Alerts
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null default '1h',
  condition_type text not null check (condition_type in ('price_above', 'price_below', 'cross_up', 'cross_down', 'script_alert')),
  target_value numeric,
  script_id uuid references public.scripts(id) on delete set null,
  message text,
  status text not null default 'active' check (status in ('active', 'triggered', 'paused')),
  triggered_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. AI Chart Analysis History
create table public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null,
  school text not null check (school in ('smc', 'ict', 'sr', 'fibonacci', 'general')),
  zones_json jsonb not null,
  summary_ar text,
  summary_en text,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security on all tables
alter table public.profiles enable row level security;
alter table public.invite_codes enable row level security;
alter table public.workspaces enable row level security;
alter table public.drawings enable row level security;
alter table public.scripts enable row level security;
alter table public.alerts enable row level security;
alter table public.ai_analyses enable row level security;

-- RLS Policies: users can only access their own rows

-- profiles: users can read/update their own profile
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

-- invite_codes: anyone can read (for validation), only creator can manage
create policy "invite_codes_select_all" on public.invite_codes
  for select using (true);
create policy "invite_codes_insert_creator" on public.invite_codes
  for insert with check (auth.uid() = creator_id);
create policy "invite_codes_update_creator" on public.invite_codes
  for update using (auth.uid() = creator_id);

-- workspaces: users can CRUD their own workspaces
create policy "workspaces_select_own" on public.workspaces
  for select using (auth.uid() = user_id);
create policy "workspaces_insert_own" on public.workspaces
  for insert with check (auth.uid() = user_id);
create policy "workspaces_update_own" on public.workspaces
  for update using (auth.uid() = user_id);
create policy "workspaces_delete_own" on public.workspaces
  for delete using (auth.uid() = user_id);

-- drawings: users can CRUD their own drawings
create policy "drawings_select_own" on public.drawings
  for select using (auth.uid() = user_id);
create policy "drawings_insert_own" on public.drawings
  for insert with check (auth.uid() = user_id);
create policy "drawings_update_own" on public.drawings
  for update using (auth.uid() = user_id);
create policy "drawings_delete_own" on public.drawings
  for delete using (auth.uid() = user_id);

-- scripts: users can CRUD their own scripts; public scripts readable by all
create policy "scripts_select_own_or_public" on public.scripts
  for select using (auth.uid() = owner_id or is_public = true);
create policy "scripts_insert_own" on public.scripts
  for insert with check (auth.uid() = owner_id);
create policy "scripts_update_own" on public.scripts
  for update using (auth.uid() = owner_id);
create policy "scripts_delete_own" on public.scripts
  for delete using (auth.uid() = owner_id);

-- alerts: users can CRUD their own alerts
create policy "alerts_select_own" on public.alerts
  for select using (auth.uid() = user_id);
create policy "alerts_insert_own" on public.alerts
  for insert with check (auth.uid() = user_id);
create policy "alerts_update_own" on public.alerts
  for update using (auth.uid() = user_id);
create policy "alerts_delete_own" on public.alerts
  for delete using (auth.uid() = user_id);

-- ai_analyses: users can CRUD their own analyses
create policy "ai_analyses_select_own" on public.ai_analyses
  for select using (auth.uid() = user_id);
create policy "ai_analyses_insert_own" on public.ai_analyses
  for insert with check (auth.uid() = user_id);
create policy "ai_analyses_update_own" on public.ai_analyses
  for update using (auth.uid() = user_id);
create policy "ai_analyses_delete_own" on public.ai_analyses
  for delete using (auth.uid() = user_id);

-- Updated at triggers
create or replace function public.update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger update_profiles_updated_at before update on public.profiles
  for each row execute procedure public.update_updated_at_column();
create trigger update_workspaces_updated_at before update on public.workspaces
  for each row execute procedure public.update_updated_at_column();
create trigger update_drawings_updated_at before update on public.drawings
  for each row execute procedure public.update_updated_at_column();
create trigger update_scripts_updated_at before update on public.scripts
  for each row execute procedure public.update_updated_at_column();
create trigger update_alerts_updated_at before update on public.alerts
  for each row execute procedure public.update_updated_at_column();
