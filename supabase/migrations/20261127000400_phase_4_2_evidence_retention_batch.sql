-- UNAPPLIED: approved 90-day resolved evidence policy, no scheduler activation.
-- Reuses canonical per-trip semantics: reviewed_at for reports, acted_at for audits.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';
create function davis_private.p42_retention_batch(p_limit integer default 50) returns jsonb
language plpgsql volatile security invoker set search_path='' set lock_timeout='3s' as $$
declare t public.trips%rowtype; v_now timestamptz:=clock_timestamp(); v_messages integer:=0; v_audits integer:=0; v_result jsonb; v_remaining integer; v_trips integer:=0; v_reports integer:=0; v_before integer;
begin
 if current_user<>'postgres' then raise exception 'Retention unavailable' using errcode='42501'; end if;
 perform davis_private.p24_require_read_committed();
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid retention batch' using errcode='22023'; end if;
 -- Same overlap key as ordinary-only runner; never run both jobs independently.
 if not pg_catalog.pg_try_advisory_xact_lock(410127,1) then return jsonb_build_object('status','busy','deleted',0,'auditsDeleted',0,'trips',0); end if;
 for t in select x.* from public.trips x
 where davis_private.p34_retention_cutoff(x)<=v_now
 and (select count(*) from public.trip_message_reports r where r.trip_id=x.id)<=100 and (
  exists(select 1 from public.trip_messages m where m.trip_id=x.id and not exists(
   select 1 from public.trip_message_reports r where r.message_id=m.id
   and (r.resolution='open' or r.reviewed_at>v_now-interval '90 days')))
  or exists(select 1 from davis_private.moderation_audit a where a.trip_id=x.id
   and a.acted_at<=v_now-interval '90 days' and not exists(
    select 1 from public.trip_message_reports r where r.trip_id=x.id and r.resolution='open')))
 order by davis_private.p34_retention_cutoff(x),x.id limit 5 for update of x skip locked
 loop
  v_remaining:=least(p_limit-v_messages,p_limit-v_audits);exit when v_remaining<=0;
  select count(*) into v_before from public.trip_message_reports where trip_id=t.id;
  if v_before>100-v_reports then continue; end if;
  -- Canonical helper re-locks this trip, rechecks age/holds and writes count-only audit.
  v_result:=davis_private.p34_apply_retention(t.id,true,v_remaining);
  v_messages:=v_messages+(v_result->>'deleted')::integer;
  v_audits:=v_audits+(v_result->>'auditsDeleted')::integer;v_trips:=v_trips+1;
  v_reports:=v_reports+v_before-(select count(*) from public.trip_message_reports where trip_id=t.id);
 end loop;
 return jsonb_build_object('status','ok','deleted',v_messages,'auditsDeleted',v_audits,'reportsDeleted',v_reports,'trips',v_trips);
end $$;
revoke all on function davis_private.p42_retention_batch(integer) from public,anon,authenticated,service_role,supabase_auth_admin;
commit;
