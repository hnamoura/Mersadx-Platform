-- Phase B2 (G-22): Cross-device sync for Trade Journal envelope alongside Indicator & Drawing Templates
-- 100% idempotent migration; reuses existing user_preferences_all_own RLS policy (auth.uid() = user_id).

alter table public.user_preferences
  add column if not exists journal_data_json jsonb not null default '{}'::jsonb;
