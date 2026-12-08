-- Phase D Ecosystem Tables: Store Claims, Crowd Trade Daily Votes, Challenges ELO Ratings

create table if not exists public.store_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_slug text not null,
  created_at timestamptz not null default now(),
  unique (user_id, listing_slug)
);

alter table public.store_claims enable row level security;
drop policy if exists "store_claims_all_own" on public.store_claims;
create policy "store_claims_all_own" on public.store_claims
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.crowd_votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  symbol text not null,
  vote_date date not null default current_date,
  direction text not null check (direction in ('buy', 'sell')),
  created_at timestamptz not null default now(),
  unique (user_id, symbol, vote_date)
);

alter table public.crowd_votes enable row level security;
drop policy if exists "crowd_votes_select_all" on public.crowd_votes;
create policy "crowd_votes_select_all" on public.crowd_votes
  for select using (true);
drop policy if exists "crowd_votes_insert_own" on public.crowd_votes;
create policy "crowd_votes_insert_own" on public.crowd_votes
  for insert with check (auth.uid() = user_id);
drop policy if exists "crowd_votes_update_own" on public.crowd_votes;
create policy "crowd_votes_update_own" on public.crowd_votes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.challenge_scores (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  rating int not null default 1200,
  wins int not null default 0,
  losses int not null default 0,
  streak int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.challenge_scores enable row level security;
drop policy if exists "challenge_scores_select_all" on public.challenge_scores;
create policy "challenge_scores_select_all" on public.challenge_scores
  for select using (true);
drop policy if exists "challenge_scores_all_own" on public.challenge_scores;
create policy "challenge_scores_all_own" on public.challenge_scores
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
