-- Release 4: Always-On 24/7 Alerts Worker, Telegram/WebPush Channels & Ecosystem Ledger

-- 1. User notification channels (self-editable by profile owner)
alter table public.profiles
  add column if not exists telegram_chat_id text,
  add column if not exists push_subscription_json jsonb;

-- 2. Compound alert rules, watchlist-wide alerts & trigger deduplication timestamp
alter table public.alerts
  add column if not exists rules_json jsonb,
  add column if not exists watchlist_wide boolean not null default false,
  add column if not exists last_triggered_at timestamptz;

-- 3. Alert delivery diagnostics & exponential backoff retry metadata
alter table public.alert_logs
  add column if not exists retry_count int not null default 0,
  add column if not exists delivery_channel text,
  add column if not exists delivery_error text,
  add column if not exists delivery_status text;

drop policy if exists "alert_logs_delete_own" on public.alert_logs;
create policy "alert_logs_delete_own" on public.alert_logs
  for delete using (auth.uid() = user_id);

-- 4. First-Week Onboarding checklist sync
create table if not exists public.first_week_progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  completed_steps jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.first_week_progress enable row level security;
drop policy if exists "first_week_all_own" on public.first_week_progress;
create policy "first_week_all_own" on public.first_week_progress
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. Verified Analyst Predictions immutable ledger
create table if not exists public.analyst_predictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  author_name text not null,
  symbol text not null,
  timeframe text not null default '4h',
  direction text not null check (direction in ('long', 'short')),
  entry_price numeric not null check (entry_price > 0),
  stop_price numeric not null check (stop_price > 0),
  target_price numeric not null check (target_price > 0),
  status text not null default 'open' check (status in ('open', 'hit_target', 'stopped', 'closed')),
  pnl_pct numeric,
  notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table public.analyst_predictions enable row level security;
drop policy if exists "predictions_select_public" on public.analyst_predictions;
create policy "predictions_select_public" on public.analyst_predictions
  for select using (true);
drop policy if exists "predictions_insert_own" on public.analyst_predictions;
create policy "predictions_insert_own" on public.analyst_predictions
  for insert with check (auth.uid() = user_id);
drop policy if exists "predictions_update_own" on public.analyst_predictions;
create policy "predictions_update_own" on public.analyst_predictions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 6. Allow Via 0.5 custom tool scripts ('tool' alongside 'indicator' / 'strategy')
alter table public.scripts drop constraint if exists scripts_kind_check;
alter table public.scripts
  add constraint scripts_kind_check
  check (kind in ('indicator', 'strategy', 'tool'));

-- 7. Safe optional pg_cron verification check (Edge Function `alerts-cron` triggers /api/v1/alerts/evaluate-due)
do $$
begin
  perform 1 from pg_extension where extname = 'pg_cron';
exception when others then
  null;
end
$$;
