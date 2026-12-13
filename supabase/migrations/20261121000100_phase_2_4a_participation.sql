-- Phase 2.4A: PREPARED ONLY. No application or fixture DML in this migration.
-- Apply once as postgres, only after separate review and approval.
begin;

do $preflight$
begin
  if current_user <> 'postgres' then raise exception 'Migration must run as postgres'; end if;
  if md5(pg_get_functiondef('davis_private.guard_participant_write()'::regprocedure)) <> '56430a90ca2f51b21e6da3e8390ca7f5' then
    raise exception 'Unexpected participant guard; preserve and review existing work';
  end if;
  if md5(pg_get_functiondef('davis_private.guard_trip_write()'::regprocedure)) <> '9197a9d25a889a2ae4aaf5680fe6d29e'
    or not (select prosecdef and proowner='postgres'::regrole from pg_proc where oid='davis_private.guard_participant_write()'::regprocedure)
    or not pg_catalog.has_table_privilege('authenticated','public.trip_participants','SELECT')
    or not pg_catalog.has_column_privilege('authenticated','public.trip_participants','status','UPDATE')
    or (select count(*) from pg_class where oid in ('public.profiles'::regclass,'public.trips'::regclass,'public.trip_participants'::regclass) and relrowsecurity)<>3
    or not exists(select 1 from pg_constraint where conrelid='public.trip_participants'::regclass and conname='trip_participants_one_request_per_user' and contype='u' and convalidated) then
    raise exception 'Unexpected Phase 2.1 security baseline; stop and review';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='public' and p.proname in ('request_trip_participation','decide_trip_request','withdraw_trip_request','trip_capacity_summary','owner_trip_requests','my_trip_requests'))
       or (n.nspname='davis_private' and p.proname like 'p24_%')) then
    raise exception 'Phase 2.4 objects already exist; do not overwrite or rerun';
  end if;
  if exists (select 1 from public.trips t join public.trip_participants p on p.trip_id=t.id and p.status='approved'
    group by t.id having sum(p.party_size)>t.additional_companions_requested) then
    raise exception 'Existing capacity invariant is violated; no automatic repair';
  end if;
end;
$preflight$;

-- Capacity snapshots must be refreshed AFTER the trip lock is acquired.
-- Refuse fixed-snapshot isolation rather than silently accepting stale totals.
create function davis_private.p24_require_read_committed()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'READ COMMITTED is required' using errcode='40001';
  end if;
end;
$$;

create function davis_private.p24_eligible(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id=p_user
    and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and (u.banned_until is null or u.banned_until<=pg_catalog.statement_timestamp())
    and pg_catalog.lower(u.email) ~ '^[^@[:space:]]+@ucdavis[.]edu$');
$$;

-- California's future DST transitions differ by one hour. Round-trip detects
-- gaps; the adjacent-hour checks detect both interpretations of a repeated time.
-- NULL means unavailable, never silently normalize a gap or choose a fold side.
create function davis_private.p24_departure(p_date date,p_time time without time zone)
returns timestamptz language plpgsql stable security invoker set search_path = '' as $$
declare wall timestamp; instant timestamptz;
begin
  if p_date is null or p_time is null or not pg_catalog.isfinite(p_date)
    or p_date<date '0001-01-01' or p_date>date '9999-12-31'
    or p_time>=time '24:00' or extract(second from p_time)<>0 then return null; end if;
  wall:=p_date+p_time;
  instant:=wall at time zone 'America/Los_Angeles';
  if (instant at time zone 'America/Los_Angeles')<>wall
    or ((instant-interval '1 hour') at time zone 'America/Los_Angeles')=wall
    or ((instant+interval '1 hour') at time zone 'America/Los_Angeles')=wall then return null; end if;
  return instant;
end;
$$;

-- Private and VOLATILE: a post-lock query sees preceding committed approvals.
create function davis_private.p24_approved_people(p_trip uuid)
returns bigint language sql volatile security definer set search_path = '' as $$
  select coalesce(pg_catalog.sum(p.party_size),0) from public.trip_participants p
  where p.trip_id=p_trip and p.status='approved';
$$;

create function davis_private.p24_receipt(p public.trip_participants)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object('application_id',(p).id,'party_size',(p).party_size,
    'status',(p).status,'created_at',(p).created_at,'updated_at',(p).updated_at);
$$;

-- Existing trigger identity is retained. The only untrusted UPDATE path is
-- removed below; status RPCs acquire trip -> request locks before this fires.
create or replace function davis_private.guard_participant_write()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare parent public.trips%rowtype; caller uuid:=auth.uid(); used bigint; eligible_after_lock boolean;
begin
  perform davis_private.p24_require_read_committed();
  if caller is null or not davis_private.p24_eligible(caller) then
    raise exception 'Verified university account required' using errcode='42501'; end if;
  if tg_op='INSERT' then
    select t.* into parent from public.trips t where t.id=new.trip_id for share;
  else
    if row(new.id,new.trip_id,new.user_id,new.party_size,new.created_at)
      is distinct from row(old.id,old.trip_id,old.user_id,old.party_size,old.created_at) then
      raise exception 'Request identity and party size are immutable' using errcode='42501'; end if;
    select t.* into parent from public.trips t where t.id=new.trip_id for update;
  end if;
  if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
  if tg_op='INSERT' then
    -- A separate SQL statement in this VOLATILE trigger obtains a fresh READ
    -- COMMITTED snapshot after a possible parent lock wait. The STABLE helper
    -- uses that new snapshot, not the outer INSERT/RLS statement's older one.
    select davis_private.p24_eligible(caller) into eligible_after_lock;
    if eligible_after_lock is not true then
      raise exception 'Verified university account required' using errcode='42501'; end if;
    if new.user_id is distinct from caller or parent.owner_id=caller or new.status<>'pending' then
      raise exception 'Only own pending requests are allowed' using errcode='42501'; end if;
    if parent.status<>'active' or (davis_private.p24_departure(parent.departure_date,parent.departure_time)>pg_catalog.clock_timestamp()) is not true then
      raise exception 'Trip unavailable' using errcode='23514'; end if;
    used:=davis_private.p24_approved_people(parent.id);
    if used+new.party_size>parent.additional_companions_requested then
      raise exception 'Insufficient recruitment capacity' using errcode='23514'; end if;
  elsif old.status='pending' and new.status='approved' then
    if parent.owner_id<>caller or new.user_id=caller or not davis_private.p24_eligible(new.user_id) then
      raise exception 'Approval not permitted' using errcode='42501'; end if;
    if parent.status<>'active' or (davis_private.p24_departure(parent.departure_date,parent.departure_time)>pg_catalog.clock_timestamp()) is not true then
      raise exception 'Trip unavailable' using errcode='23514'; end if;
    used:=davis_private.p24_approved_people(parent.id);
    if used+new.party_size>parent.additional_companions_requested then
      raise exception 'Insufficient recruitment capacity' using errcode='23514'; end if;
  elsif old.status='pending' and new.status='rejected' and parent.owner_id=caller then
    null; -- Pending rejection is allowed even after trip closure.
  elsif new.status='withdrawn' and new.user_id=caller and old.status in ('pending','approved') then
    if old.status='approved' and (davis_private.p24_departure(parent.departure_date,parent.departure_time)>pg_catalog.clock_timestamp()) is not true then
      raise exception 'Approved withdrawal is only allowed before departure' using errcode='23514'; end if;
  else
    raise exception 'Request transition not permitted' using errcode='42501';
  end if;
  new.updated_at:=pg_catalog.clock_timestamp();
  return new;
end;
$$;

-- Parent UPDATE already owns the trip row lock. This guard also protects direct
-- owner capacity edits, not just future website controls or approval RPCs.
create function davis_private.p24_guard_capacity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.additional_companions_requested is distinct from old.additional_companions_requested then
    perform davis_private.p24_require_read_committed();
    if auth.uid() is distinct from old.owner_id or not davis_private.p24_eligible(auth.uid()) then
      raise exception 'Capacity change not permitted' using errcode='42501'; end if;
    if new.additional_companions_requested<davis_private.p24_approved_people(old.id) then
      raise exception 'Recruitment limit is below approved people' using errcode='23514'; end if;
  end if;
  return new;
end;
$$;
create trigger trips_capacity_guard before update on public.trips
for each row execute function davis_private.p24_guard_capacity();

create function public.request_trip_participation(p_trip_id uuid,p_party_size integer)
returns jsonb language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare parent public.trips%rowtype; request public.trip_participants%rowtype; caller uuid:=auth.uid();
begin
  perform davis_private.p24_require_read_committed();
  if caller is null or not davis_private.p24_eligible(caller) then raise exception 'Request not permitted' using errcode='42501'; end if;
  if p_party_size is null or p_party_size not between 1 and 6 then raise exception 'Invalid party size' using errcode='22023'; end if;
  select t.* into parent from public.trips t where t.id=p_trip_id for share;
  if not found or parent.owner_id=caller then raise exception 'Trip unavailable' using errcode='42501'; end if;
  if not davis_private.p24_eligible(caller) then raise exception 'Request not permitted' using errcode='42501'; end if;
  -- Read-only receipt recovery is safe after closure; never reopen terminal rows.
  select p.* into request from public.trip_participants p where p.trip_id=p_trip_id and p.user_id=caller;
  if found then
    if request.party_size=p_party_size and request.status in ('pending','approved') then return davis_private.p24_receipt(request); end if;
    raise exception 'Existing application conflicts; reapplication is disabled' using errcode='23514';
  end if;
  begin
    insert into public.trip_participants(trip_id,user_id,party_size) values(p_trip_id,caller,p_party_size) returning * into request;
  exception when unique_violation then
    select p.* into request from public.trip_participants p where p.trip_id=p_trip_id and p.user_id=caller;
    if not found or request.party_size<>p_party_size or request.status not in ('pending','approved') then
      raise exception 'Application conflict' using errcode='23514'; end if;
  end;
  return davis_private.p24_receipt(request);
end;
$$;

create function public.decide_trip_request(p_trip_id uuid,p_request_id uuid,p_decision text)
returns jsonb language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare parent public.trips%rowtype; request public.trip_participants%rowtype; caller uuid:=auth.uid();
begin
  perform davis_private.p24_require_read_committed();
  if caller is null or not davis_private.p24_eligible(caller) then raise exception 'Decision not permitted' using errcode='42501'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode='22023'; end if;
  select t.* into parent from public.trips t where t.id=p_trip_id and t.owner_id=caller for update;
  if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
  select p.* into request from public.trip_participants p where p.id=p_request_id and p.trip_id=p_trip_id for update;
  if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
  if not davis_private.p24_eligible(caller) then raise exception 'Decision not permitted' using errcode='42501'; end if;
  if request.status=p_decision then return davis_private.p24_receipt(request); end if;
  if request.status<>'pending' then raise exception 'Request already resolved' using errcode='23514'; end if;
  -- Guard rechecks ownership, both accounts, trip time/status and post-lock SUM.
  update public.trip_participants set status=p_decision where id=request.id returning * into request;
  return davis_private.p24_receipt(request);
end;
$$;

create function public.withdraw_trip_request(p_trip_id uuid,p_request_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare parent public.trips%rowtype; request public.trip_participants%rowtype; caller uuid:=auth.uid();
begin
  perform davis_private.p24_require_read_committed();
  if caller is null or not davis_private.p24_eligible(caller) then raise exception 'Withdrawal not permitted' using errcode='42501'; end if;
  -- Authorize before locking someone else's parent. Identity is immutable;
  -- recheck the same request after obtaining trip -> request locks.
  if not exists(select 1 from public.trip_participants p where p.id=p_request_id and p.trip_id=p_trip_id and p.user_id=caller) then
    raise exception 'Request unavailable' using errcode='42501'; end if;
  select t.* into parent from public.trips t where t.id=p_trip_id for update;
  if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
  select p.* into request from public.trip_participants p where p.id=p_request_id and p.trip_id=p_trip_id and p.user_id=caller for update;
  if not found then raise exception 'Request unavailable' using errcode='42501'; end if;
  if not davis_private.p24_eligible(caller) then raise exception 'Withdrawal not permitted' using errcode='42501'; end if;
  if request.status='withdrawn' then return davis_private.p24_receipt(request); end if;
  if request.status not in ('pending','approved') then raise exception 'Request already resolved' using errcode='23514'; end if;
  update public.trip_participants set status='withdrawn' where id=request.id returning * into request;
  return davis_private.p24_receipt(request);
end;
$$;

create function public.trip_capacity_summary(p_trip_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; caller uuid:=auth.uid();
begin
  if caller is null or not davis_private.p24_eligible(caller) then raise exception 'Summary unavailable' using errcode='42501'; end if;
  -- One snapshot for trip limit and approved sum; no applicant identities.
  select pg_catalog.jsonb_build_object('trip_id',t.id,'recruitment_limit',t.additional_companions_requested,
    'approved_people',coalesce(pg_catalog.sum(p.party_size),0),
    'remaining_capacity',t.additional_companions_requested-coalesce(pg_catalog.sum(p.party_size),0)) into result
  from public.trips t left join public.trip_participants p on p.trip_id=t.id and p.status='approved'
  where t.id=p_trip_id and (t.owner_id=caller or (t.status='active' and davis_private.p24_departure(t.departure_date,t.departure_time)>pg_catalog.statement_timestamp()))
  group by t.id;
  if result is null then raise exception 'Summary unavailable' using errcode='42501'; end if;
  return result;
end;
$$;

create function public.owner_trip_requests(p_trip_id uuid,p_before_created_at timestamptz default null,p_before_id uuid default null,p_limit integer default 50)
returns table(application_id uuid,party_size smallint,status text,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare caller uuid:=auth.uid();
begin
  if caller is null or not davis_private.p24_eligible(caller) or not exists(select 1 from public.trips t where t.id=p_trip_id and t.owner_id=caller) then
    raise exception 'Requests unavailable' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 100 or (p_before_created_at is null)<>(p_before_id is null) then
    raise exception 'Invalid pagination' using errcode='22023'; end if;
  return query select p.id,p.party_size,p.status,p.created_at,p.updated_at from public.trip_participants p
    where p.trip_id=p_trip_id and (p_before_id is null or (p.created_at,p.id)<(p_before_created_at,p_before_id))
    order by p.created_at desc,p.id desc limit p_limit;
end;
$$;

create function public.my_trip_requests(p_before_created_at timestamptz default null,p_before_id uuid default null,p_limit integer default 50)
returns table(application_id uuid,trip_id uuid,party_size smallint,status text,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare caller uuid:=auth.uid();
begin
  if caller is null or not davis_private.p24_eligible(caller) then raise exception 'Requests unavailable' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 100 or (p_before_created_at is null)<>(p_before_id is null) then
    raise exception 'Invalid pagination' using errcode='22023'; end if;
  return query select p.id,p.trip_id,p.party_size,p.status,p.created_at,p.updated_at from public.trip_participants p
    where p.user_id=caller and (p_before_id is null or (p.created_at,p.id)<(p_before_created_at,p_before_id))
    order by p.created_at desc,p.id desc limit p_limit;
end;
$$;

-- Reads require current verification even if direct SELECT is restored later.
alter policy participants_read_self_or_owner on public.trip_participants using (
  (select davis_private.is_verified_ucdavis_user()) and
  (user_id=(select auth.uid()) or exists(select 1 from public.trips t where t.id=trip_id and t.owner_id=(select auth.uid())))
);

-- Complete the RPC surface BEFORE narrowing grants, within the same transaction.
-- Table-wide SELECT would disclose user_id despite narrow UI/RPC projections.
revoke select on public.trip_participants from authenticated;
revoke update (status) on public.trip_participants from authenticated;

revoke all on function davis_private.p24_require_read_committed() from public,anon,authenticated,service_role;
revoke all on function davis_private.p24_eligible(uuid) from public,anon,authenticated,service_role;
revoke all on function davis_private.p24_departure(date,time without time zone) from public,anon,authenticated,service_role;
revoke all on function davis_private.p24_approved_people(uuid) from public,anon,authenticated,service_role;
revoke all on function davis_private.p24_receipt(public.trip_participants) from public,anon,authenticated,service_role;
revoke all on function davis_private.p24_guard_capacity() from public,anon,authenticated,service_role;
revoke all on function davis_private.guard_participant_write() from public,anon,authenticated,service_role;

revoke all on function public.request_trip_participation(uuid,integer) from public,anon,authenticated,service_role;
revoke all on function public.decide_trip_request(uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.withdraw_trip_request(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.trip_capacity_summary(uuid) from public,anon,authenticated,service_role;
revoke all on function public.owner_trip_requests(uuid,timestamptz,uuid,integer) from public,anon,authenticated,service_role;
revoke all on function public.my_trip_requests(timestamptz,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.request_trip_participation(uuid,integer),public.decide_trip_request(uuid,uuid,text),
  public.withdraw_trip_request(uuid,uuid),public.trip_capacity_summary(uuid),
  public.owner_trip_requests(uuid,timestamptz,uuid,integer),public.my_trip_requests(timestamptz,uuid,integer) to authenticated;

-- Fail rather than leave a broad inherited/default privilege behind.
do $permissions$
begin
  if pg_catalog.has_column_privilege('authenticated','public.trip_participants','status','UPDATE')
     or pg_catalog.has_column_privilege('authenticated','public.trip_participants','user_id','SELECT') then
    raise exception 'Unexpected inherited participant privileges remain';
  end if;
end;
$permissions$;
commit;
