-- Release 6: Mandatory Registration Gate, 8-Tab Admin Control Center, RLS Hardening, Reviews & Challenges

-- 1. Global Singleton Platform Settings (controlled from /admin)
create table if not exists public.site_settings (
  id int primary key check (id = 1),
  require_auth_for_app boolean not null default true,
  allow_guest_demo boolean not null default false,
  require_invite_code boolean not null default false,
  approval_required_on_signup boolean not null default false,
  maintenance_mode boolean not null default false,
  maintenance_message_ar text not null default 'الموقع تحت الصيانة مؤقتاً، سنعود قريباً.',
  maintenance_message_en text not null default 'MersadX is undergoing brief maintenance and will be back shortly.',
  announcement_enabled boolean not null default false,
  announcement_type text not null default 'info' check (announcement_type in ('info', 'warning', 'success', 'danger')),
  announcement_ar text not null default '',
  announcement_en text not null default '',
  ai_limits_json jsonb not null default '{"free":10,"pro":50,"premium":500}'::jsonb,
  feature_flags_json jsonb not null default '{"ai":true,"store":true,"challenges":true,"pro_js":true,"live":true,"public_market_api":false}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

insert into public.site_settings (id) values (1) on conflict (id) do nothing;

alter table public.site_settings enable row level security;
drop policy if exists "site_settings_select_all" on public.site_settings;
create policy "site_settings_select_all" on public.site_settings
  for select using (true);

drop trigger if exists update_site_settings_updated_at on public.site_settings;
create trigger update_site_settings_updated_at before update on public.site_settings
  for each row execute procedure public.update_updated_at_column();

-- 2. Profiles Moderation, Invite & Verification Columns + Email Backfill
alter table public.profiles
  add column if not exists email text,
  add column if not exists status text not null default 'active',
  add column if not exists ban_reason text,
  add column if not exists suspended_until timestamptz,
  add column if not exists force_logout_at timestamptz,
  add column if not exists is_verified_creator boolean not null default false,
  add column if not exists ai_daily_limit_override int,
  add column if not exists invite_code_used text;

alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles
  add constraint profiles_status_check
  check (status in ('active', 'pending', 'pending_invite', 'suspended', 'banned'));

update public.profiles p
set email = lower(u.email)
from auth.users u
where u.id = p.id
  and u.email is not null
  and (p.email is null or p.email <> lower(u.email));

-- 3. Harden public.invite_codes (disable public enumeration & client tampering)
alter table public.invite_codes
  add column if not exists is_active boolean not null default true,
  add column if not exists revoked_at timestamptz,
  add column if not exists note text;

drop policy if exists "invite_codes_select_all" on public.invite_codes;
drop policy if exists "invite_codes_insert_creator" on public.invite_codes;
drop policy if exists "invite_codes_update_creator" on public.invite_codes;
drop policy if exists "invite_codes_select_own" on public.invite_codes;
create policy "invite_codes_select_own" on public.invite_codes
  for select using (auth.uid() = creator_id);

-- Read-only validation helper (never exposes rows)
create or replace function public.validate_invite_code(p_code text)
returns table (
  valid boolean,
  reason text
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_rec record;
begin
  if v_code = '' then
    return query select false, 'missing'::text;
    return;
  end if;

  select ic.code, ic.is_active, ic.used_count, ic.max_uses, ic.expires_at
    into v_rec
  from public.invite_codes ic
  where upper(ic.code) = v_code
  limit 1;

  if not found then
    return query select false, 'not_found'::text;
    return;
  end if;

  if not coalesce(v_rec.is_active, true) then
    return query select false, 'revoked'::text;
    return;
  end if;

  if v_rec.expires_at is not null and v_rec.expires_at <= now() then
    return query select false, 'expired'::text;
    return;
  end if;

  if coalesce(v_rec.used_count, 0) >= coalesce(v_rec.max_uses, 1) then
    return query select false, 'exhausted'::text;
    return;
  end if;

  return query select true, 'ok'::text;
end;
$$;

revoke all on function public.validate_invite_code(text) from public;
grant execute on function public.validate_invite_code(text) to anon, authenticated, service_role;

-- Restrict redeem_invite_code from anonymous callers so invites cannot be burned before signup
create or replace function public.redeem_invite_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated text;
begin
  update public.invite_codes
  set used_count = used_count + 1
  where upper(code) = upper(trim(coalesce(p_code, '')))
    and is_active = true
    and used_count < max_uses
    and (expires_at is null or expires_at > now())
  returning code into v_updated;

  return v_updated is not null;
end;
$$;

revoke all on function public.redeem_invite_code(text) from public, anon;
grant execute on function public.redeem_invite_code(text) to authenticated, service_role;

-- Atomic server-side invite redemption + status transition for OAuth pending_invite accounts
create or replace function public.redeem_user_invite_code(p_user_id uuid, p_code text)
returns table (
  ok boolean,
  new_status text,
  invite_code text,
  reason text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_updated_code text;
  v_approval_req boolean := false;
  v_target_status text;
  v_cur_status text;
  v_existing_used text;
begin
  if v_code = '' then
    return query select false, ''::text, ''::text, 'missing'::text;
    return;
  end if;

  select p.status, p.invite_code_used
    into v_cur_status, v_existing_used
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    return query select false, ''::text, ''::text, 'profile_not_found'::text;
    return;
  end if;

  if v_cur_status in ('banned', 'suspended') then
    return query select false, v_cur_status, coalesce(v_existing_used, ''), 'account_restricted'::text;
    return;
  end if;

  if v_existing_used is not null and v_cur_status in ('active', 'pending') then
    return query select true, v_cur_status, v_existing_used, 'already_redeemed'::text;
    return;
  end if;

  update public.invite_codes
  set used_count = used_count + 1
  where upper(code) = v_code
    and is_active = true
    and used_count < max_uses
    and (expires_at is null or expires_at > now())
  returning code into v_updated_code;

  if v_updated_code is null then
    return query select false, v_cur_status, ''::text, 'invalid_or_exhausted'::text;
    return;
  end if;

  select coalesce(s.approval_required_on_signup, false)
    into v_approval_req
  from public.site_settings s
  where s.id = 1;

  v_target_status := case
    when v_cur_status = 'pending_invite' then (case when v_approval_req then 'pending' else 'active' end)
    else v_cur_status
  end;

  update public.profiles
  set invite_code_used = v_updated_code,
      status = v_target_status,
      updated_at = now()
  where id = p_user_id;

  return query select true, v_target_status, v_updated_code, 'ok'::text;
end;
$$;

revoke all on function public.redeem_user_invite_code(uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_user_invite_code(uuid, text) to service_role;

-- 4. Auth Trigger & Hardened Profile Guard (handles Email + Google OAuth consistently)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_require_invite boolean := false;
  v_approval_req boolean := false;
  v_raw_code text;
  v_used_code text := null;
  v_status text;
  v_display_name text;
begin
  select coalesce(s.require_invite_code, false),
         coalesce(s.approval_required_on_signup, false)
    into v_require_invite, v_approval_req
  from public.site_settings s
  where s.id = 1;

  v_raw_code := nullif(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')), '');
  if v_raw_code is not null then
    update public.invite_codes
    set used_count = used_count + 1
    where upper(code) = upper(v_raw_code)
      and is_active = true
      and used_count < max_uses
      and (expires_at is null or expires_at > now())
    returning code into v_used_code;
  end if;

  if v_require_invite then
    if v_used_code is not null then
      v_status := case when v_approval_req then 'pending' else 'active' end;
    else
      v_status := 'pending_invite';
    end if;
  else
    v_status := case when v_approval_req then 'pending' else 'active' end;
  end if;

  v_display_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Trader'
  );

  insert into public.profiles (
    id,
    email,
    display_name,
    locale,
    theme,
    plan_tier,
    status,
    invite_code_used
  )
  values (
    new.id,
    case when new.email is not null then lower(new.email) else null end,
    left(v_display_name, 80),
    case when (new.raw_user_meta_data ->> 'locale') in ('ar', 'en') then (new.raw_user_meta_data ->> 'locale') else 'ar' end,
    case when (new.raw_user_meta_data ->> 'theme') in ('dark', 'light') then (new.raw_user_meta_data ->> 'theme') else 'dark' end,
    'free',
    v_status,
    v_used_code
  )
  on conflict (id) do update
  set email = coalesce(excluded.email, public.profiles.email),
      display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name),
      updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

create or replace function public.handle_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = case when new.email is not null then lower(new.email) else null end,
        updated_at = now()
    where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute procedure public.handle_auth_user_updated();

-- Update profile column guard to cover all moderation/quota/verification fields
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_require_invite boolean := false;
  v_approval_req boolean := false;
  v_auth_email text;
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      select coalesce(s.require_invite_code, false),
             coalesce(s.approval_required_on_signup, false)
        into v_require_invite, v_approval_req
      from public.site_settings s
      where s.id = 1;

      select case when u.email is not null then lower(u.email) else null end
        into v_auth_email
      from auth.users u
      where u.id = new.id;

      new.email := coalesce(v_auth_email, new.email);
      new.role := 'user';
      new.plan_tier := 'free';
      new.ai_daily_used := 0;
      new.ai_quota_reset_at := coalesce(new.ai_quota_reset_at, now());
      new.invite_quota := 50;
      new.ban_reason := null;
      new.suspended_until := null;
      new.force_logout_at := null;
      new.is_verified_creator := false;
      new.ai_daily_limit_override := null;
      new.invite_code_used := null;
      new.status := case
        when v_require_invite then 'pending_invite'
        when v_approval_req then 'pending'
        else 'active'
      end;
    elsif tg_op = 'UPDATE' then
      if new.role is distinct from old.role
         or new.plan_tier is distinct from old.plan_tier
         or new.status is distinct from old.status
         or new.ban_reason is distinct from old.ban_reason
         or new.suspended_until is distinct from old.suspended_until
         or new.force_logout_at is distinct from old.force_logout_at
         or new.is_verified_creator is distinct from old.is_verified_creator
         or new.ai_daily_limit_override is distinct from old.ai_daily_limit_override
         or new.ai_daily_used is distinct from old.ai_daily_used
         or new.ai_quota_reset_at is distinct from old.ai_quota_reset_at
         or new.invite_quota is distinct from old.invite_quota
         or new.invite_code_used is distinct from old.invite_code_used
         or new.email is distinct from old.email then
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

-- Update consume_ai_quota to honor user status, suspension, overrides & dynamic site_settings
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
  v_status text;
  v_suspended timestamptz;
  v_override int;
  v_limits jsonb := '{}'::jsonb;
  v_settings_raw text;
  v_settings_limit int := null;
  v_default_limit int;
  v_limit int;
  v_utc_midnight timestamptz;
begin
  select p.plan_tier, p.ai_daily_used, p.ai_quota_reset_at, p.status, p.suspended_until, p.ai_daily_limit_override
    into v_tier, v_used, v_reset, v_status, v_suspended, v_override
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    return query select false, 0, 'free'::text;
    return;
  end if;

  if coalesce(v_status, 'active') <> 'active' or (v_suspended is not null and v_suspended > now()) then
    return query select false, 0, v_tier;
    return;
  end if;

  select coalesce(s.ai_limits_json, '{}'::jsonb)
    into v_limits
  from public.site_settings s
  where s.id = 1;

  v_default_limit := case v_tier
    when 'premium' then 500
    when 'pro' then 50
    else 10
  end;

  v_settings_raw := v_limits ->> v_tier;
  if v_settings_raw is not null and v_settings_raw ~ '^[0-9]+$' then
    v_settings_limit := v_settings_raw::int;
  end if;

  v_limit := greatest(0, coalesce(v_override, v_settings_limit, v_default_limit));

  v_utc_midnight := (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
  if v_reset is null or v_reset < v_utc_midnight then
    v_used := 0;
    update public.profiles
      set ai_daily_used = 0,
          ai_quota_reset_at = now(),
          updated_at = now()
      where id = p_user_id;
  end if;

  if v_used < v_limit then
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

-- 5. Scripts Moderation, Featured Flags, Reviews & Developer Verification RPCs
alter table public.scripts
  add column if not exists moderation_status text not null default 'approved',
  add column if not exists is_featured boolean not null default false,
  add column if not exists moderation_reason text,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

alter table public.scripts drop constraint if exists scripts_moderation_status_check;
alter table public.scripts
  add constraint scripts_moderation_status_check
  check (moderation_status in ('pending', 'approved', 'rejected'));

drop policy if exists "scripts_select_own_or_public" on public.scripts;
create policy "scripts_select_own_or_public" on public.scripts
  for select using (
    auth.uid() = owner_id
    or (is_public = true and is_private_runtime = false and moderation_status = 'approved')
  );

-- Guard moderation/download fields and enforce plan script caps on client writes
create or replace function public.guard_scripts_client_writes()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_tier text;
  v_existing int;
  v_cap int;
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      select p.plan_tier into v_tier from public.profiles p where p.id = new.owner_id;
      v_cap := case coalesce(v_tier, 'free')
        when 'premium' then 2147483647
        when 'pro' then 10
        else 2
      end;
      select count(*)::int into v_existing from public.scripts s where s.owner_id = new.owner_id;
      if v_existing >= v_cap then
        raise exception 'Saved scripts limit reached for your plan (%)' , v_cap using errcode = '42501';
      end if;

      new.moderation_status := 'approved';
      new.is_featured := false;
      new.moderation_reason := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.downloads := 0;
    elsif tg_op = 'UPDATE' then
      if new.moderation_status is distinct from old.moderation_status
         or new.is_featured is distinct from old.is_featured
         or new.moderation_reason is distinct from old.moderation_reason
         or new.reviewed_by is distinct from old.reviewed_by
         or new.reviewed_at is distinct from old.reviewed_at
         or new.downloads is distinct from old.downloads then
        raise exception 'Script moderation fields are protected' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_scripts_client_writes_trg on public.scripts;
create trigger guard_scripts_client_writes_trg
  before insert or update on public.scripts
  for each row execute procedure public.guard_scripts_client_writes();

-- Store Reviews Table (replaces static ratings on /store & /developers/[id])
create table if not exists public.script_reviews (
  id uuid primary key default gen_random_uuid(),
  target_slug text not null,
  script_id uuid references public.scripts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_slug, user_id)
);

alter table public.script_reviews enable row level security;
drop policy if exists "script_reviews_select_all" on public.script_reviews;
create policy "script_reviews_select_all" on public.script_reviews
  for select using (true);
drop policy if exists "script_reviews_insert_own" on public.script_reviews;
create policy "script_reviews_insert_own" on public.script_reviews
  for insert with check (auth.uid() = user_id);
drop policy if exists "script_reviews_update_own" on public.script_reviews;
create policy "script_reviews_update_own" on public.script_reviews
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "script_reviews_delete_own" on public.script_reviews;
create policy "script_reviews_delete_own" on public.script_reviews
  for delete using (auth.uid() = user_id);

drop trigger if exists update_script_reviews_updated_at on public.script_reviews;
create trigger update_script_reviews_updated_at before update on public.script_reviews
  for each row execute procedure public.update_updated_at_column();

-- Recreate public script & developer RPCs to include moderation filter, featured flag, verified creator & aggregated ratings
drop function if exists public.list_public_scripts(int);
create function public.list_public_scripts(p_limit int default 40)
returns table (
  id uuid,
  owner_id uuid,
  title text,
  kind text,
  language text,
  source_code text,
  is_overlay boolean,
  is_public boolean,
  is_private_runtime boolean,
  description text,
  downloads int,
  version int,
  created_at timestamptz,
  updated_at timestamptz,
  is_featured boolean,
  rating_avg numeric,
  rating_count int
)
language sql
security definer
set search_path = public
stable
as $$
  select
    s.id,
    s.owner_id,
    s.title,
    s.kind,
    s.language,
    case when s.is_private_runtime and s.owner_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
      then ''
      else s.source_code
    end as source_code,
    s.is_overlay,
    s.is_public,
    s.is_private_runtime,
    s.description,
    s.downloads,
    s.version,
    s.created_at,
    s.updated_at,
    s.is_featured,
    coalesce(r.avg_rating, 0)::numeric as rating_avg,
    coalesce(r.cnt, 0)::int as rating_count
  from public.scripts s
  left join lateral (
    select round(avg(sr.rating)::numeric, 2) as avg_rating, count(*)::int as cnt
    from public.script_reviews sr
    where sr.script_id = s.id or sr.target_slug = ('script:' || s.id::text)
  ) r on true
  where s.is_public = true
    and s.moderation_status = 'approved'
  order by s.is_featured desc, s.downloads desc, s.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 40), 100));
$$;

grant execute on function public.list_public_scripts(int) to anon, authenticated;

drop function if exists public.list_developer_public_scripts(uuid);
create function public.list_developer_public_scripts(p_owner_id uuid)
returns table (
  id uuid,
  owner_id uuid,
  title text,
  kind text,
  language text,
  source_code text,
  is_overlay boolean,
  is_public boolean,
  is_private_runtime boolean,
  description text,
  downloads int,
  version int,
  created_at timestamptz,
  updated_at timestamptz,
  is_featured boolean,
  rating_avg numeric,
  rating_count int
)
language sql
security definer
set search_path = public
stable
as $$
  select
    s.id,
    s.owner_id,
    s.title,
    s.kind,
    s.language,
    case when s.is_private_runtime and s.owner_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
      then ''
      else s.source_code
    end as source_code,
    s.is_overlay,
    s.is_public,
    s.is_private_runtime,
    s.description,
    s.downloads,
    s.version,
    s.created_at,
    s.updated_at,
    s.is_featured,
    coalesce(r.avg_rating, 0)::numeric as rating_avg,
    coalesce(r.cnt, 0)::int as rating_count
  from public.scripts s
  left join lateral (
    select round(avg(sr.rating)::numeric, 2) as avg_rating, count(*)::int as cnt
    from public.script_reviews sr
    where sr.script_id = s.id or sr.target_slug = ('script:' || s.id::text)
  ) r on true
  where s.owner_id = p_owner_id
    and s.is_public = true
    and s.moderation_status = 'approved'
  order by s.is_featured desc, s.downloads desc, s.updated_at desc;
$$;

grant execute on function public.list_developer_public_scripts(uuid) to anon, authenticated;

drop function if exists public.get_developer_public_profile(text);
create function public.get_developer_public_profile(p_key text)
returns table (
  id uuid,
  username text,
  display_name text,
  bio text,
  created_at timestamptz,
  is_verified_creator boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.display_name, p.bio, p.created_at, coalesce(p.is_verified_creator, false)
  from public.profiles p
  where p.id::text = p_key or lower(p.username) = lower(p_key) or lower(p.display_name) = lower(p_key)
  limit 1;
$$;

grant execute on function public.get_developer_public_profile(text) to anon, authenticated;

drop function if exists public.list_public_script_authors(uuid[]);
create function public.list_public_script_authors(p_owner_ids uuid[])
returns table (
  id uuid,
  username text,
  display_name text,
  is_verified_creator boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select p.id, p.username, p.display_name, coalesce(p.is_verified_creator, false)
  from public.profiles p
  where p.id = any(p_owner_ids);
$$;

grant execute on function public.list_public_script_authors(uuid[]) to anon, authenticated;

-- 6. Admin Audit Logs & Worker Telemetry Tables (service_role only)
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  details_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs enable row level security;

create table if not exists public.worker_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  evaluated int not null default 0,
  triggered int not null default 0,
  errors_count int not null default 0,
  details_json jsonb not null default '{}'::jsonb,
  ran_at timestamptz not null default now()
);

alter table public.worker_runs enable row level security;

-- 7. Server-Backed Challenges, Live Rooms, Support Replies & Alert Cooldowns
create table if not exists public.challenge_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('funded', 'puzzle', 'duel')),
  symbol text not null,
  timeframe text not null default '1h',
  status text not null default 'active' check (status in ('active', 'passed', 'breached', 'completed')),
  initial_balance numeric not null default 100000,
  equity numeric not null default 100000,
  peak_equity numeric not null default 100000,
  max_drawdown_pct numeric not null default 0,
  state_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.challenge_runs enable row level security;
drop policy if exists "challenge_runs_select_own" on public.challenge_runs;
create policy "challenge_runs_select_own" on public.challenge_runs
  for select using (auth.uid() = user_id);

drop trigger if exists update_challenge_runs_updated_at on public.challenge_runs;
create trigger update_challenge_runs_updated_at before update on public.challenge_runs
  for each row execute procedure public.update_updated_at_column();

-- Challenge ELO scores: strictly server-written through service_role endpoints
drop policy if exists "challenge_scores_all_own" on public.challenge_scores;

create table if not exists public.live_rooms (
  id text primary key,
  host_id uuid not null references public.profiles(id) on delete cascade,
  host_name text not null,
  title text not null,
  symbol text not null default 'BTCUSDT',
  timeframe text not null default '1h',
  is_active boolean not null default true,
  viewer_count int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.live_rooms enable row level security;
drop policy if exists "live_rooms_select_auth" on public.live_rooms;
create policy "live_rooms_select_auth" on public.live_rooms
  for select using (auth.uid() is not null);
drop policy if exists "live_rooms_insert_host" on public.live_rooms;
create policy "live_rooms_insert_host" on public.live_rooms
  for insert with check (auth.uid() = host_id);
drop policy if exists "live_rooms_update_host" on public.live_rooms;
create policy "live_rooms_update_host" on public.live_rooms
  for update using (auth.uid() = host_id) with check (auth.uid() = host_id);
drop policy if exists "live_rooms_delete_host" on public.live_rooms;
create policy "live_rooms_delete_host" on public.live_rooms
  for delete using (auth.uid() = host_id);

drop trigger if exists update_live_rooms_updated_at on public.live_rooms;
create trigger update_live_rooms_updated_at before update on public.live_rooms
  for each row execute procedure public.update_updated_at_column();

-- Support Ticket admin replies
alter table public.support_tickets
  add column if not exists admin_reply text,
  add column if not exists replied_by uuid references public.profiles(id) on delete set null,
  add column if not exists replied_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists update_support_tickets_updated_at on public.support_tickets;
create trigger update_support_tickets_updated_at before update on public.support_tickets
  for each row execute procedure public.update_updated_at_column();

-- Alerts per-symbol watchlist cooldown map + plan cap enforcement
alter table public.alerts
  add column if not exists symbol_cooldowns_json jsonb not null default '{}'::jsonb;

create or replace function public.guard_alerts_plan_cap()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_tier text;
  v_cap int;
  v_active_cnt int;
begin
  if current_user in ('authenticated', 'anon') then
    if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
      select p.plan_tier into v_tier from public.profiles p where p.id = new.user_id;
      v_cap := case coalesce(v_tier, 'free')
        when 'premium' then 1000
        when 'pro' then 200
        else 20
      end;
      select count(*)::int into v_active_cnt
      from public.alerts a
      where a.user_id = new.user_id and a.status = 'active' and a.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);
      if v_active_cnt >= v_cap then
        raise exception 'Active alerts limit reached for your plan (%)', v_cap using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_alerts_plan_cap_trg on public.alerts;
create trigger guard_alerts_plan_cap_trg
  before insert or update on public.alerts
  for each row execute procedure public.guard_alerts_plan_cap();

-- Analyst predictions integrity: authors may edit notes only; outcomes & levels are immutable for clients
create or replace function public.guard_prediction_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'UPDATE' then
      if new.user_id is distinct from old.user_id
         or new.author_name is distinct from old.author_name
         or new.symbol is distinct from old.symbol
         or new.timeframe is distinct from old.timeframe
         or new.direction is distinct from old.direction
         or new.entry_price is distinct from old.entry_price
         or new.stop_price is distinct from old.stop_price
         or new.target_price is distinct from old.target_price
         or new.status is distinct from old.status
         or new.pnl_pct is distinct from old.pnl_pct
         or new.resolved_at is distinct from old.resolved_at then
        raise exception 'Prediction parameters and outcomes are immutable' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_prediction_integrity_trg on public.analyst_predictions;
create trigger guard_prediction_integrity_trg
  before update on public.analyst_predictions
  for each row execute procedure public.guard_prediction_integrity();

-- Missing updated_at triggers on existing tables
drop trigger if exists update_paper_accounts_updated_at on public.paper_accounts;
create trigger update_paper_accounts_updated_at before update on public.paper_accounts
  for each row execute procedure public.update_updated_at_column();

drop trigger if exists update_symbol_notes_updated_at on public.symbol_notes;
create trigger update_symbol_notes_updated_at before update on public.symbol_notes
  for each row execute procedure public.update_updated_at_column();

drop trigger if exists update_portfolio_entries_updated_at on public.portfolio_entries;
create trigger update_portfolio_entries_updated_at before update on public.portfolio_entries
  for each row execute procedure public.update_updated_at_column();

drop trigger if exists update_user_preferences_updated_at on public.user_preferences;
create trigger update_user_preferences_updated_at before update on public.user_preferences
  for each row execute procedure public.update_updated_at_column();

drop trigger if exists update_challenge_scores_updated_at on public.challenge_scores;
create trigger update_challenge_scores_updated_at before update on public.challenge_scores
  for each row execute procedure public.update_updated_at_column();

drop trigger if exists update_first_week_progress_updated_at on public.first_week_progress;
create trigger update_first_week_progress_updated_at before update on public.first_week_progress
  for each row execute procedure public.update_updated_at_column();

-- 8. Performance Indexes
create index if not exists idx_profiles_status on public.profiles (status, created_at desc);
create index if not exists idx_profiles_email on public.profiles (email);
create index if not exists idx_alerts_status_created on public.alerts (status, created_at desc);
create index if not exists idx_scripts_owner on public.scripts (owner_id, updated_at desc);
create index if not exists idx_scripts_public_featured on public.scripts (is_public, moderation_status, is_featured desc, downloads desc);
create index if not exists idx_workspaces_user on public.workspaces (user_id, updated_at desc);
create index if not exists idx_drawings_user_sym_tf on public.drawings (user_id, symbol, timeframe);
create index if not exists idx_ai_analyses_user_created on public.ai_analyses (user_id, created_at desc);
create index if not exists idx_support_tickets_status_created on public.support_tickets (status, created_at desc);
create index if not exists idx_script_reviews_target on public.script_reviews (target_slug, created_at desc);
create index if not exists idx_admin_audit_logs_created on public.admin_audit_logs (created_at desc);
create index if not exists idx_worker_runs_ran_at on public.worker_runs (ran_at desc);
create index if not exists idx_challenge_runs_user_mode on public.challenge_runs (user_id, mode, created_at desc);
create index if not exists idx_live_rooms_active on public.live_rooms (is_active, updated_at desc);
