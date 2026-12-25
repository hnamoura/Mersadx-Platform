-- Phase G (Slice G1): Self-learning quant screener snapshots & learned IC state
-- 100% idempotent migration; backend accesses via service_role and degrades gracefully in memory if unmigrated.

create table if not exists public.screener_shadow_snapshots (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  timeframe text not null,
  market text not null default 'crypto',
  z_vector jsonb not null default '{}'::jsonb,
  regime_probs jsonb not null default '{}'::jsonb,
  entry_price double precision not null,
  entry_atr double precision not null,
  funding_rate_hourly double precision,
  y_1h double precision,
  y_4h double precision,
  y_12h double precision,
  y_24h double precision,
  mfe_4h double precision,
  mae_4h double precision,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_screener_snapshots_tf_market_created
  on public.screener_shadow_snapshots (timeframe, market, created_at desc);

create index if not exists idx_screener_snapshots_symbol_tf_created
  on public.screener_shadow_snapshots (symbol, timeframe, created_at desc);

create index if not exists idx_screener_snapshots_unresolved
  on public.screener_shadow_snapshots (created_at asc)
  where resolved_at is null;

create table if not exists public.screener_ic_state (
  id text primary key,
  market text not null default 'crypto',
  timeframe text not null,
  ic_weights jsonb not null default '{}'::jsonb,
  effective_n jsonb not null default '{}'::jsonb,
  sample_count integer not null default 0,
  oos_hit_rate double precision,
  mean_realized_ev_atr double precision,
  feature_names jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_screener_ic_state_updated
  on public.screener_ic_state (updated_at desc);

alter table public.screener_shadow_snapshots enable row level security;
alter table public.screener_ic_state enable row level security;

revoke all on table public.screener_shadow_snapshots from anon, authenticated;
revoke all on table public.screener_ic_state from anon, authenticated;
grant all on table public.screener_shadow_snapshots to service_role;
grant all on table public.screener_ic_state to service_role;

drop policy if exists "screener_shadow_snapshots_service_role" on public.screener_shadow_snapshots;
create policy "screener_shadow_snapshots_service_role"
  on public.screener_shadow_snapshots
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "screener_ic_state_service_role" on public.screener_ic_state;
create policy "screener_ic_state_service_role"
  on public.screener_ic_state
  for all
  to service_role
  using (true)
  with check (true);
