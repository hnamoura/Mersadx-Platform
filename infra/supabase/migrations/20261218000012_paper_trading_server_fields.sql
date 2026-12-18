-- Migration 12: Server-side paper trading execution metadata (leverage, spread, slippage, liquidation, tags)

alter table public.paper_accounts
  add column if not exists spread_bps numeric not null default 0,
  add column if not exists slippage_bps numeric not null default 0,
  add column if not exists commission_pct numeric not null default 0,
  add column if not exists leverage integer not null default 1;

alter table public.paper_orders
  add column if not exists leverage integer not null default 1,
  add column if not exists commission_paid numeric not null default 0,
  add column if not exists spread_bps numeric not null default 0,
  add column if not exists slippage_bps numeric not null default 0,
  add column if not exists liquidation_price numeric,
  add column if not exists close_reason text,
  add column if not exists setup_tag text,
  add column if not exists mistake_tag text;

create index if not exists idx_paper_orders_status_symbol
  on public.paper_orders (status, symbol)
  where status in ('pending', 'open');
