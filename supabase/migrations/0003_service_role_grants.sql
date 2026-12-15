-- This project does not grant new tables to service_role by default. The server (secret key) writes seats from
-- contract data and may clean up test rows; players never get these rights.
grant select, insert, update, delete on public.seats to service_role;
grant select, insert, delete on public.messages to service_role;
grant select, insert, update, delete on public.drips to service_role;
