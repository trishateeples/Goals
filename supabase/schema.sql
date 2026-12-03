-- Run this once in your new Supabase project's SQL Editor.
create table if not exists public.daywell_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.daywell_state enable row level security;

drop policy if exists "Read own Daywell state" on public.daywell_state;
create policy "Read own Daywell state"
  on public.daywell_state for select
  using (auth.uid() = user_id);

drop policy if exists "Insert own Daywell state" on public.daywell_state;
create policy "Insert own Daywell state"
  on public.daywell_state for insert
  with check (auth.uid() = user_id);

drop policy if exists "Update own Daywell state" on public.daywell_state;
create policy "Update own Daywell state"
  on public.daywell_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Browser clients use the authenticated role; row-level security still limits access to the owner's row.
grant select, insert, update on public.daywell_state to authenticated;
