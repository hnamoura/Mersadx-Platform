-- Release 1 (v0.10.0) Security, Atomic AI Quota, Support Constraints & Multi-Lot Portfolio

-- 1. Protect privileged columns on public.profiles for client INSERT/UPDATE
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.role := 'user';
      new.plan_tier := 'free';
      new.ai_daily_used := 0;
      new.ai_quota_reset_at := coalesce(new.ai_quota_reset_at, now());
      new.invite_quota := 50;
    elsif tg_op = 'UPDATE' then
      if new.role is distinct from old.role
         or new.plan_tier is distinct from old.plan_tier
         or new.ai_daily_used is distinct from old.ai_daily_used
         or new.ai_quota_reset_at is distinct from old.ai_quota_reset_at
         or new.invite_quota is distinct from old.invite_quota then
        raise exception 'Privileged profile columns are protected' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profiles_privileged_cols on public.profiles;
create trigger guard_profiles_privileged_cols
  before insert or update on public.profiles
  for each row execute procedure public.guard_profile_privileged_columns();

-- 2. Service-role-only atomic AI quota consumption & refund RPCs
create or replace function public.consume_ai_quota(p_user_id uuid)
returns table (
  allowed boolean,
  remaining int,
  plan_tier text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tier text;
  v_used int;
  v_reset timestamptz;
  v_limit int;
  v_utc_midnight timestamptz;
begin
  select p.plan_tier, p.ai_daily_used, p.ai_quota_reset_at
    into v_tier, v_used, v_reset
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    return query select false, 0, 'free'::text;
    return;
  end if;

  v_limit := case v_tier
    when 'premium' then 2147483647
    when 'pro' then 50
    else 10
  end;

  v_utc_midnight := (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
  if v_reset is null or v_reset < v_utc_midnight then
    v_used := 0;
    update public.profiles
      set ai_daily_used = 0,
          ai_quota_reset_at = now(),
          updated_at = now()
      where id = p_user_id;
  end if;

  if v_tier = 'premium' or v_used < v_limit then
    update public.profiles
      set ai_daily_used = v_used + 1,
          updated_at = now()
      where id = p_user_id;
    return query select true, greatest(0, v_limit - (v_used + 1)), v_tier;
    return;
  end if;

  return query select false, 0, v_tier;
end;
$$;

revoke all on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;

create or replace function public.refund_ai_quota(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
    set ai_daily_used = greatest(0, ai_daily_used - 1),
        updated_at = now()
    where id = p_user_id;
end;
$$;

revoke all on function public.refund_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid) to service_role;

-- 3. Support tickets payload length validation
alter table public.support_tickets
  drop constraint if exists chk_support_subject_len,
  drop constraint if exists chk_support_message_len,
  drop constraint if exists chk_support_email_len;

alter table public.support_tickets
  add constraint chk_support_subject_len check (char_length(subject) between 1 and 200),
  add constraint chk_support_message_len check (char_length(message) between 1 and 4000),
  add constraint chk_support_email_len check (email is null or char_length(email) <= 254);

-- 4. Zero-downtime Multi-Lot Portfolio table (leaves portfolio_entries intact for live rollover)
create table if not exists public.portfolio_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  qty numeric not null check (qty > 0),
  buy_price numeric not null check (buy_price > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_portfolio_lots_user_sym
  on public.portfolio_lots (user_id, symbol);

alter table public.portfolio_lots enable row level security;
drop policy if exists "portfolio_lots_all_own" on public.portfolio_lots;
create policy "portfolio_lots_all_own" on public.portfolio_lots
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop trigger if exists update_portfolio_lots_updated_at on public.portfolio_lots;
create trigger update_portfolio_lots_updated_at before update on public.portfolio_lots
  for each row execute procedure public.update_updated_at_column();

insert into public.portfolio_lots (id, user_id, symbol, qty, buy_price, created_at, updated_at)
select pe.id, pe.user_id, pe.symbol, pe.amount, pe.avg_buy_price, pe.created_at, pe.updated_at
from public.portfolio_entries pe
where pe.amount > 0 and pe.avg_buy_price > 0
on conflict (id) do nothing;
