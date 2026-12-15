-- A chat room is one table of one contract deployment on one chain: "<chain id>:<contract>:<table id>"
--. A new deployment starts its table ids at zero again; without the
-- contract in the key, its players would see an older deployment's history and the seat mirror would overwrite it.
-- Rows written before this migration all belong to the deployment of 2026-12-13.
alter table public.seats add column if not exists room text;
alter table public.messages add column if not exists room text;
update public.seats set room = '11155111:0xb81d21aaf6169c43880a8f4c2b5fcdd60f3ceb0d:' || table_id::text where room is null;
update public.messages set room = '11155111:0xb81d21aaf6169c43880a8f4c2b5fcdd60f3ceb0d:' || table_id::text where room is null;
alter table public.seats alter column room set not null;
alter table public.messages alter column room set not null;
alter table public.seats add constraint seats_room_shape
  check (room ~ '^[0-9]+:0x[0-9a-f]{40}:[0-9]+$' and split_part(room, ':', 3)::numeric = table_id);
alter table public.messages add constraint messages_room_shape
  check (room ~ '^[0-9]+:0x[0-9a-f]{40}:[0-9]+$' and split_part(room, ':', 3)::numeric = table_id);
alter table public.seats drop constraint seats_pkey;
alter table public.seats add primary key (room, seat);
create index if not exists messages_room_idx on public.messages (room, id);

create or replace function public.is_seated_in(p_room text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.seats s where s.room = p_room and s.address = public.web3_address()
  )
$$;
revoke all on function public.is_seated_in(text) from public, anon;
grant execute on function public.is_seated_in(text) to authenticated;

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages
  for select to authenticated
  using (public.is_seated_in(room));

drop policy if exists messages_write on public.messages;
create policy messages_write on public.messages
  for insert to authenticated
  with check (public.is_seated_in(room) and sender = public.web3_address());

drop function if exists public.is_seated(numeric);
