-- Phase v0.8.0 Fixes: Invite Code RPCs, Support & Plan Tickets, Scripts Store Metadata

-- 1. Extend public.scripts with Store metadata (description & claim count)
alter table public.scripts
  add column if not exists description text,
  add column if not exists downloads int not null default 0;

-- 2. Support Tickets & Plan Upgrade Requests table
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  email text,
  category text not null default 'support' check (category in ('support', 'bug', 'feature', 'plan_upgrade')),
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz not null default now()
);

alter table public.support_tickets enable row level security;
drop policy if exists "support_tickets_insert_any" on public.support_tickets;
create policy "support_tickets_insert_any" on public.support_tickets
  for insert with check (user_id is null or auth.uid() = user_id);
drop policy if exists "support_tickets_select_own" on public.support_tickets;
create policy "support_tickets_select_own" on public.support_tickets
  for select using (auth.uid() = user_id);

-- 3. Secure Invite Code Redemption RPC (bypasses creator-only UPDATE RLS during signup)
create or replace function public.redeem_invite_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_code text;
begin
  update public.invite_codes
  set used_count = used_count + 1
  where code = trim(p_code)
    and used_count < max_uses
    and (expires_at is null or expires_at > now())
  returning code into updated_code;

  return updated_code is not null;
end;
$$;

grant execute on function public.redeem_invite_code(text) to anon, authenticated;

-- 4. Create personal invite code RPC respecting profile invite_quota
create or replace function public.create_user_invite_code(p_max_uses int default 1)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  q int;
  new_code text;
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;

  select invite_quota into q from public.profiles where id = uid for update;
  if q is null or q <= 0 then
    raise exception 'Invite quota exhausted';
  end if;

  new_code := 'MX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.invite_codes (code, creator_id, max_uses, used_count)
  values (new_code, uid, greatest(1, least(coalesce(p_max_uses, 1), 25)), 0);

  update public.profiles
  set invite_quota = greatest(0, invite_quota - 1), updated_at = now()
  where id = uid;

  return new_code;
end;
$$;

grant execute on function public.create_user_invite_code(int) to authenticated;

-- 5. Atomic store claim counter helper
create or replace function public.increment_script_download(p_script_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.scripts
  set downloads = downloads + 1
  where id = p_script_id and (is_public = true or owner_id = auth.uid());
end;
$$;

grant execute on function public.increment_script_download(uuid) to anon, authenticated;

-- 6. Useful indexes for cloud queries
create index if not exists idx_alert_logs_user_triggered on public.alert_logs (user_id, triggered_at desc);
create index if not exists idx_symbol_notes_user_symbol on public.symbol_notes (user_id, symbol);
create index if not exists idx_portfolio_entries_user on public.portfolio_entries (user_id);
create index if not exists idx_paper_orders_user_created on public.paper_orders (user_id, created_at desc);

-- 7. Public Developer Profile & Script Authors RPC (safe public columns only)
create or replace function public.get_developer_public_profile(p_key text)
returns table (
  id uuid,
  username text,
  display_name text,
  bio text,
  created_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.display_name, p.bio, p.created_at
  from public.profiles p
  where p.id::text = p_key or lower(p.username) = lower(p_key) or lower(p.display_name) = lower(p_key)
  limit 1;
$$;

grant execute on function public.get_developer_public_profile(text) to anon, authenticated;

create or replace function public.list_public_script_authors(p_owner_ids uuid[])
returns table (
  id uuid,
  username text,
  display_name text
)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where p.id = any(p_owner_ids);
$$;

grant execute on function public.list_public_script_authors(uuid[]) to anon, authenticated;
