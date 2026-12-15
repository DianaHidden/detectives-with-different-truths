-- Gas drip safety.
-- 1. One sender at a time: a lease on the drip wallet, held from signing until the transfer is broadcast, so every
--    transfer takes the next nonce. A lease expires by itself if its holder dies.
-- 2. A reservation is given back only for a transfer that never went out: the hash is recorded before broadcasting
--    and drip_release now names it.
create table if not exists public.drip_lease (
  id smallint primary key default 1 check (id = 1),
  holder uuid not null,
  until timestamptz not null
);
alter table public.drip_lease enable row level security;
revoke all on public.drip_lease from anon, authenticated;

create or replace function public.drip_lease_acquire(p_holder uuid, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into drip_lease (id, holder, until) values (1, p_holder, now() + make_interval(secs => p_seconds))
  on conflict (id) do update set holder = excluded.holder, until = excluded.until
    where drip_lease.until < now() or drip_lease.holder = excluded.holder;
  return found;
end;
$$;

create or replace function public.drip_lease_release(p_holder uuid)
returns void language sql security definer set search_path = public as $$
  update drip_lease set until = now() - interval '1 second' where holder = p_holder;
$$;

drop function if exists public.drip_release(text);
create or replace function public.drip_release(p_address text, p_tx_hash text)
returns void language sql security definer set search_path = public as $$
  delete from drips where address = lower(p_address) and (tx_hash is null or tx_hash = p_tx_hash);
$$;

revoke all on function public.drip_lease_acquire(uuid, integer) from public, anon, authenticated;
revoke all on function public.drip_lease_release(uuid) from public, anon, authenticated;
revoke all on function public.drip_release(text, text) from public, anon, authenticated;
grant execute on function public.drip_lease_acquire(uuid, integer) to service_role;
grant execute on function public.drip_lease_release(uuid) to service_role;
grant execute on function public.drip_release(text, text) to service_role;
