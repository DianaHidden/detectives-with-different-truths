-- Gas drip (spec 003 req. 9; data-model.md drips.address, drips.created_at). Server only: no access for anon or
-- authenticated. One drip per address, ever; a global daily cap.
create table if not exists public.drips (
  address text primary key check (address ~ '^0x[0-9a-f]{40}$'),
  amount_wei numeric not null check (amount_wei > 0),
  tx_hash text,
  created_at timestamptz not null default now()
);

alter table public.drips enable row level security;
revoke all on public.drips from anon, authenticated;

-- Reserves a drip atomically: 'already' if this address was ever dripped, 'cap' if today's total would pass the cap,
-- otherwise inserts the row and returns 'reserved'. Serialised with an advisory lock.
create or replace function public.drip_reserve(p_address text, p_amount_wei numeric, p_daily_cap_wei numeric)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  today_total numeric;
begin
  perform pg_advisory_xact_lock(hashtext('drips'));
  if exists (select 1 from drips where address = lower(p_address)) then
    return 'already';
  end if;
  select coalesce(sum(amount_wei), 0) into today_total from drips where created_at >= date_trunc('day', now());
  if today_total + p_amount_wei > p_daily_cap_wei then
    return 'cap';
  end if;
  insert into drips (address, amount_wei) values (lower(p_address), p_amount_wei);
  return 'reserved';
end;
$$;

create or replace function public.drip_record(p_address text, p_tx_hash text)
returns void language sql security definer set search_path = public as $$
  update drips set tx_hash = p_tx_hash where address = lower(p_address);
$$;

-- A failed transfer gives the reservation back.
create or replace function public.drip_release(p_address text)
returns void language sql security definer set search_path = public as $$
  delete from drips where address = lower(p_address) and tx_hash is null;
$$;

revoke all on function public.drip_reserve(text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.drip_record(text, text) from public, anon, authenticated;
revoke all on function public.drip_release(text) from public, anon, authenticated;
grant execute on function public.drip_reserve(text, numeric, numeric) to service_role;
grant execute on function public.drip_record(text, text) to service_role;
grant execute on function public.drip_release(text) to service_role;
