# Core Data Models (Supabase PostgreSQL)

All tables live in the `public` schema with **Row Level Security (RLS)** enabled. Users can only read/write their own rows unless explicitly marked `is_public = true`.

---

## 1. SQL Schema (DDL)

```sql
-- 1. User Profiles & Plan Entitlements
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro', 'premium')),
  ai_daily_used int not null default 0,
  ai_quota_reset_at timestamptz not null default now(),
  invite_quota int not null default 50,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Invite Codes (Optional Gated Onboarding)
create table public.invite_codes (
  code text primary key,
  creator_id uuid references public.profiles(id) on delete set null,
  max_uses int not null default 1,
  used_count int not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Saved Chart Workspaces & Layouts
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Default Workspace',
  layout_mode text not null default '1x1' check (layout_mode in ('1x1', '1x2', '2x1', '2x2')),
  panes_json jsonb not null default '[]'::jsonb, -- [{symbol, timeframe, chartType, indicators: []}]
  watchlist_json jsonb not null default '["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT"]'::jsonb,
  is_default boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 4. Persisted Chart Drawings (Per User + Symbol)
create table public.drawings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null,
  overlay_type text not null, -- trendline, fib, elliott_wave, rect, etc.
  points_json jsonb not null,
  styles_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Custom Indicators & Strategies (MersadScript DSL + Pro JS WASM)
create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  kind text not null default 'indicator' check (kind in ('indicator', 'strategy')),
  language text not null default 'mersadscript' check (language in ('mersadscript', 'js_wasm')),
  source_code text not null,
  is_overlay boolean not null default true,
  is_public boolean not null default false,
  is_private_runtime boolean not null default false, -- true = execute on Render backend only
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Price & Indicator Alerts
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null default '1h',
  condition_type text not null check (condition_type in ('price_above', 'price_below', 'cross_up', 'cross_down', 'script_alert')),
  target_value numeric,
  script_id uuid references public.scripts(id) on delete set null,
  message text,
  status text not null default 'active' check (status in ('active', 'triggered', 'paused')),
  triggered_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. AI Chart Analysis History
create table public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  timeframe text not null,
  school text not null check (school in ('smc', 'ict', 'sr', 'fibonacci', 'general')),
  zones_json jsonb not null, -- [{type: "OB"|"FVG"|"OTE"|"SR", price_high, price_low, time_start, time_end, bias}]
  summary_ar text,
  summary_en text,
  created_at timestamptz not null default now()
);
```

---

## 2. Plan Entitlement Matrix (Enforced in Frontend + Backend)

| Feature | `free` | `pro` | `premium` |
| :--- | :---: | :---: | :---: |
| Indicators per Chart | 5 | 15 | 30 |
| Split Chart Panes | 1 (`1x1`) | 2 (`1x2`, `2x1`) | 4 (`2x2`) |
| Daily AI Requests (Chart Analysis + Script Gen) | 10 / day | 50 / day | Unlimited |
| Saved Scripts (`MersadScript` + `Pro JS`) | 2 | 10 | Unlimited |
| Active Alerts | 20 | 200 | 1,000 |
