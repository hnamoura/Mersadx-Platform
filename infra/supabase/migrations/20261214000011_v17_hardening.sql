-- v1.7.0 Hardening: fix ai_analyses school CHECK, add missing indexes, dead-letter columns & tighten RLS

-- 1. Allow 'elliott' and 'confluence' in ai_analyses.school CHECK constraint
alter table public.ai_analyses drop constraint if exists ai_analyses_school_check;
alter table public.ai_analyses add constraint ai_analyses_school_check
  check (school in ('smc', 'ict', 'sr', 'fibonacci', 'elliott', 'confluence', 'general'));

-- 2. Add dead-letter retry telemetry columns on alert_logs & extended portfolio lot tracking
alter table public.alert_logs
  add column if not exists next_retry_at timestamptz,
  add column if not exists payload_json jsonb;

alter table public.portfolio_lots
  add column if not exists bought_at timestamptz,
  add column if not exists fee numeric default 0,
  add column if not exists sell_price numeric,
  add column if not exists closed_at timestamptz,
  add column if not exists note text;

-- 3. Add high-value performance & functional indexes
create index if not exists idx_alerts_user_status
  on public.alerts (user_id, status);

create index if not exists idx_alert_logs_status_triggered
  on public.alert_logs (delivery_status, triggered_at desc);

create index if not exists idx_alert_logs_retry_queue
  on public.alert_logs (delivery_status, retry_count, next_retry_at)
  where delivery_status = 'failed';

create index if not exists idx_script_reviews_script
  on public.script_reviews (script_id);

create index if not exists idx_analyst_predictions_user_status
  on public.analyst_predictions (user_id, status, created_at desc);

create index if not exists idx_analyst_predictions_status_created
  on public.analyst_predictions (status, created_at desc);

create index if not exists idx_challenge_scores_rating
  on public.challenge_scores (rating desc);

create index if not exists idx_crowd_votes_symbol_date
  on public.crowd_votes (symbol, vote_date);

create index if not exists idx_invite_codes_upper_code
  on public.invite_codes (upper(code));

create index if not exists idx_profiles_lower_username
  on public.profiles (lower(username))
  where username is not null;

-- 4. Tighten RLS policies cleanly without breaking in-app client features
drop policy if exists "ai_analyses_update_own" on public.ai_analyses;

drop policy if exists "alert_logs_insert_own" on public.alert_logs;
create policy "alert_logs_insert_own" on public.alert_logs
  for insert with check (
    auth.uid() = user_id
    and coalesce(delivery_channel, 'in_app') = 'in_app'
    and coalesce(delivery_status, 'delivered') = 'delivered'
    and coalesce(retry_count, 0) = 0
  );

drop policy if exists "crowd_votes_select_all" on public.crowd_votes;
drop policy if exists "crowd_votes_select_own" on public.crowd_votes;
create policy "crowd_votes_select_own" on public.crowd_votes
  for select using (auth.uid() = user_id);

-- 5. Privacy-preserving Crowd Sentiment aggregate RPC (no voter user_id exposure)
create or replace function public.list_crowd_sentiment_today()
returns table (
  symbol text,
  buy_count bigint,
  sell_count bigint,
  my_vote text
)
language sql
security definer
stable
set search_path = public
as $$
  select
    cv.symbol,
    count(*) filter (where cv.direction = 'buy')::bigint as buy_count,
    count(*) filter (where cv.direction = 'sell')::bigint as sell_count,
    max(case when cv.user_id = auth.uid() then cv.direction else null end)::text as my_vote
  from public.crowd_votes cv
  where cv.vote_date = (now() at time zone 'utc')::date
  group by cv.symbol;
$$;

revoke all on function public.list_crowd_sentiment_today() from public;
grant execute on function public.list_crowd_sentiment_today() to anon, authenticated, service_role;
