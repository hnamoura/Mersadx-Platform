-- Phase A/B Full-Stack Sync: Workspaces Multi-Pane, Paper Trading, Notes, Portfolio, Preferences & Enhanced Alerts

-- 1. Extend profiles with username, bio, timezone, default chart type
alter table public.profiles
  add column if not exists username text unique,
  add column if not exists bio text,
  add column if not exists timezone text not null default 'UTC',
  add column if not exists default_chart_type text not null default 'candles';

-- 2. Extend alerts with repeat, webhook_url, drawing_id, indicator_config and broader condition types
alter table public.alerts
  add column if not exists repeat boolean not null default false,
  add column if not exists webhook_url text,
  add column if not exists drawing_id uuid references public.drawings(id) on delete set null,
  add column if not exists indicator_config jsonb;

alter table public.alerts drop constraint if exists alerts_condition_type_check;
alter table public.alerts
  add constraint alerts_condition_type_check
  check (
    condition_type in (
      'price_above',
      'price_below',
      'cross_up',
      'cross_down',
      'change_above',
      'change_below',
      'channel_enter',
      'channel_exit',
      'drawing_touch',
      'indicator_cross',
      'script_alert'
    )
  );

-- Alert trigger history log
create table if not exists public.alert_logs (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid references public.alerts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  trigger_price numeric,
  message text,
  webhook_status int,
  triggered_at timestamptz not null default now()
);

alter table public.alert_logs enable row level security;
drop policy if exists "alert_logs_select_own" on public.alert_logs;
create policy "alert_logs_select_own" on public.alert_logs
  for select using (auth.uid() = user_id);
drop policy if exists "alert_logs_insert_own" on public.alert_logs;
create policy "alert_logs_insert_own" on public.alert_logs
  for insert with check (auth.uid() = user_id);

-- 3. Paper Trading Accounts & Orders/Trades
create table if not exists public.paper_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric not null default 10000,
  initial_balance numeric not null default 10000,
  currency text not null default 'USD',
  updated_at timestamptz not null default now()
);

alter table public.paper_accounts enable row level security;
drop policy if exists "paper_accounts_all_own" on public.paper_accounts;
create policy "paper_accounts_all_own" on public.paper_accounts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.paper_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  side text not null check (side in ('buy', 'sell')),
  order_type text not null default 'market' check (order_type in ('market', 'limit', 'stop')),
  qty numeric not null,
  entry_price numeric not null,
  limit_price numeric,
  sl numeric,
  tp numeric,
  trailing_stop boolean not null default false,
  trailing_distance numeric,
  note text,
  status text not null default 'open' check (status in ('pending', 'open', 'closed', 'cancelled')),
  exit_price numeric,
  realized_pnl numeric,
  r_multiple numeric,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

alter table public.paper_orders enable row level security;
drop policy if exists "paper_orders_all_own" on public.paper_orders;
create policy "paper_orders_all_own" on public.paper_orders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. Private Per-Symbol Notes
create table if not exists public.symbol_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  note text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, symbol)
);

alter table public.symbol_notes enable row level security;
drop policy if exists "symbol_notes_all_own" on public.symbol_notes;
create policy "symbol_notes_all_own" on public.symbol_notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. Portfolio Holdings
create table if not exists public.portfolio_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  amount numeric not null default 0,
  avg_buy_price numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, symbol)
);

alter table public.portfolio_entries enable row level security;
drop policy if exists "portfolio_entries_all_own" on public.portfolio_entries;
create policy "portfolio_entries_all_own" on public.portfolio_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. Consolidated Cloud User Preferences (watchlists, flags, custom colors, favorites, templates)
create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  watchlists_json jsonb not null default '[]'::jsonb,
  symbol_flags_json jsonb not null default '{}'::jsonb,
  custom_colors_json jsonb not null default '{}'::jsonb,
  chart_settings_json jsonb not null default '{}'::jsonb,
  favorite_tools_json jsonb not null default '[]'::jsonb,
  drawing_templates_json jsonb not null default '[]'::jsonb,
  indicator_templates_json jsonb not null default '[]'::jsonb,
  replay_progress_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;
drop policy if exists "user_preferences_all_own" on public.user_preferences;
create policy "user_preferences_all_own" on public.user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
