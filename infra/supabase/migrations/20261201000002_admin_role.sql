-- Phase 8: Admin role for platform administration ($0 admin dashboard)
-- Adds a role column to public.profiles so the FastAPI backend can gate
-- /api/v1/admin/* endpoints behind require_admin (403 for non-admins).

alter table public.profiles
  add column if not exists role text not null default 'user'
  check (role in ('user', 'admin'));

-- The existing "profiles_select_own" / "profiles_update_own" RLS policies still
-- apply: a user can read/update only their own row. Admin data access is done
-- server-side by the FastAPI backend using the service role key, which bypasses
-- RLS. The role column itself is only writable through the service role, so a
-- user cannot self-promote using the anon client.

-- Promote an account to admin by email (run in the Supabase SQL editor):
--
--   update public.profiles
--     set role = 'admin', updated_at = now()
--     where id = (select id from auth.users where email = 'you@example.com');
--
-- Verify:
--
--   select id, display_name, plan_tier, role
--     from public.profiles
--     where role = 'admin';