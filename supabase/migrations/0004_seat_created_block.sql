-- The block of the table's createTable transaction, kept with seat 0, so clients can bound the access log's log reads.
alter table public.seats add column if not exists created_block numeric;
