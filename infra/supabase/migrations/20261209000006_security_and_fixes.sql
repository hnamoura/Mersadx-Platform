-- Phase v0.9.0 Security & Trigger Fixes: Alerts updated_at, Private-Runtime Script Isolation

-- 1. Fix missing updated_at column on public.alerts so update_alerts_updated_at trigger succeeds
alter table public.alerts
  add column if not exists updated_at timestamptz not null default now();

-- 2. Restrict direct SELECT on public.scripts so non-owners cannot query private-runtime source_code through REST
drop policy if exists "scripts_select_own_or_public" on public.scripts;
create policy "scripts_select_own_or_public" on public.scripts
  for select using (
    auth.uid() = owner_id
    or (is_public = true and is_private_runtime = false)
  );

-- 3. Safe public script listing RPCs (masks source_code when is_private_runtime = true for non-owners)
create or replace function public.list_public_scripts(p_limit int default 40)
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
  updated_at timestamptz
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
    s.updated_at
  from public.scripts s
  where s.is_public = true
  order by s.downloads desc, s.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 40), 100));
$$;

grant execute on function public.list_public_scripts(int) to anon, authenticated;

create or replace function public.list_developer_public_scripts(p_owner_id uuid)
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
  updated_at timestamptz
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
    s.updated_at
  from public.scripts s
  where s.owner_id = p_owner_id and s.is_public = true
  order by s.downloads desc, s.updated_at desc;
$$;

grant execute on function public.list_developer_public_scripts(uuid) to anon, authenticated;
