-- Owner-approved ordinary conversation retention: seven days after departure/cancellation.
-- Only the cutoff changes. Report/evidence holds, grants and scheduling remain unchanged.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';
create or replace function davis_private.p34_retention_cutoff(p_trip public.trips) returns timestamptz
language sql stable security invoker set search_path='' as $$
  select case when p_trip.status='cancelled' then p_trip.updated_at
    else davis_private.p24_departure(p_trip.departure_date,p_trip.departure_time) end + interval '7 days'
$$;
commit;
