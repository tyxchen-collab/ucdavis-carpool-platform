-- Prepared DB-native scheduler entry point; NO cron extension/job is created here.
-- Ordinary unreported messages only. Report/evidence retention remains unapproved.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';
create function davis_private.p41c_retention_batch(p_limit integer default 50) returns jsonb
language plpgsql volatile security invoker set search_path='' set lock_timeout='3s' as $$
declare t public.trips%rowtype; v_now timestamptz:=clock_timestamp(); v_deleted integer:=0; v_n integer; v_trips integer:=0;
begin
 if current_user<>'postgres' then raise exception 'Retention unavailable' using errcode='42501'; end if;
 perform davis_private.p24_require_read_committed();
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid retention batch' using errcode='22023'; end if;
 if not pg_catalog.pg_try_advisory_xact_lock(410127,1) then return jsonb_build_object('status','busy','deleted',0,'trips',0); end if;
 -- Fixed trip ceiling and global message ceiling. Trip-first order matches mutations.
 for t in select x.* from public.trips x
  where davis_private.p34_retention_cutoff(x)<=v_now
   and exists(select 1 from public.trip_messages m where m.trip_id=x.id
    and not exists(select 1 from public.trip_message_reports r where r.message_id=m.id))
  order by davis_private.p34_retention_cutoff(x),x.id limit 5 for update of x skip locked
 loop
  exit when v_deleted>=p_limit;
  with eligible as (select m.id from public.trip_messages m where m.trip_id=t.id
   and not exists(select 1 from public.trip_message_reports r where r.message_id=m.id)
   order by m.created_at,m.id limit (p_limit-v_deleted) for update of m)
  delete from public.trip_messages m using eligible e where m.id=e.id;
  get diagnostics v_n=row_count;
  if v_n>0 then
   insert into davis_private.retention_audit(trip_id,deleted_messages,deleted_audits) values(t.id,v_n,0);
   v_trips:=v_trips+1;v_deleted:=v_deleted+v_n;
  end if;
 end loop;
 return jsonb_build_object('status','ok','deleted',v_deleted,'trips',v_trips);
end $$;
revoke all on function davis_private.p41c_retention_batch(integer) from public,anon,authenticated,service_role,supabase_auth_admin;
commit;
