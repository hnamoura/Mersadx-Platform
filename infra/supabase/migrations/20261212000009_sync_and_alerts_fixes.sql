-- Release 5: End-to-End Workspace Layout Sync, Custom Scripts Sync, Profile Email & Alerts Alignment

-- 1. Relax workspaces.layout_mode CHECK constraint to support all 8 split layouts
alter table public.workspaces drop constraint if exists workspaces_layout_mode_check;
alter table public.workspaces
  add constraint workspaces_layout_mode_check
  check (layout_mode in ('1x1', '1x2', '2x1', '2x2', '1x3', '2x3', '3x2', '4x2'));

-- 2. Add cloud sync storage for custom scripts in user_preferences
alter table public.user_preferences
  add column if not exists custom_scripts_json jsonb not null default '[]'::jsonb;

-- 3. Add optional notification email on profiles for Resend alert delivery
alter table public.profiles
  add column if not exists notification_email text;

-- 4. Store default inputs metadata on public.scripts
alter table public.scripts
  add column if not exists inputs_json jsonb not null default '{}'::jsonb;
