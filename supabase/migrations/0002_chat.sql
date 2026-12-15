-- Table chat (spec 003 req. 20; data-model.md messages.body, seats.address). Only the three seated players of a
-- table can read or write its messages. Players sign in with Supabase Auth "Sign in with Web3" (research R10); the
-- address comes from their Web3 identity in auth.identities, never from user_metadata (which users can edit).

create table if not exists public.seats (
  table_id numeric not null,
  seat smallint not null check (seat between 0 and 2),
  address text not null check (address ~ '^0x[0-9a-f]{40}$'),
  primary key (table_id, seat)
);
alter table public.seats enable row level security;
revoke all on public.seats from anon, authenticated;

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  table_id numeric not null,
  sender text not null check (sender ~ '^0x[0-9a-f]{40}$'),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_table_idx on public.messages (table_id, id);
alter table public.messages enable row level security;

-- The caller's Ethereum address from their Web3 identity (lower case), or null.
create or replace function public.web3_address()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(substring(i.provider_id from '^web3:ethereum:(0x[0-9a-fA-F]{40})$'))
  from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'web3'
  limit 1
$$;

create or replace function public.is_seated(p_table numeric)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.seats s where s.table_id = p_table and s.address = public.web3_address()
  )
$$;

revoke all on function public.web3_address() from public, anon;
revoke all on function public.is_seated(numeric) from public, anon;
grant execute on function public.web3_address() to authenticated;
grant execute on function public.is_seated(numeric) to authenticated;

revoke all on public.messages from anon, authenticated;
grant select, insert on public.messages to authenticated;

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages
  for select to authenticated
  using (public.is_seated(table_id));

drop policy if exists messages_write on public.messages;
create policy messages_write on public.messages
  for insert to authenticated
  with check (public.is_seated(table_id) and sender = public.web3_address());

-- Realtime: Postgres changes on messages, filtered by the same policies.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
