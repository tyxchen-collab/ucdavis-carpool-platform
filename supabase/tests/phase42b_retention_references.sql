-- PREPARED ONLY: requires separately authorized isolated application of migration ten.
-- Isolated integration only. Synthetic fixtures and deletes roll back together.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.trips where id::text like 'e42c0000-%')
 then raise exception 'Exact isolated target required'; end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
-- Hard guard: retention may mutate disposable fixtures only, even if original rooms become due.
create function pg_temp.guard_retention_fixture() returns trigger language plpgsql as $$begin
 if old.trip_id::text not like 'e42c0000-%' then raise exception 'Original record mutation forbidden';end if;return old;end $$;
create trigger phase42c_protect_original_messages before delete on public.trip_messages for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42c_protect_original_reports before delete on public.trip_message_reports for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42c_protect_original_audits before delete on davis_private.moderation_audit for each row execute function pg_temp.guard_retention_fixture();
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status)
select ('e42c0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633','P42C rollback Davis','P42C rollback SFO',current_date-8,'11:00',2,'active' from generate_series(1,2)n;
alter table public.trips enable trigger trips_guard;
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e42c1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42c0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P42C timestamps only',0 from generate_series(1,2)n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at)
select ('e42c2000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42c0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42c1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','dismissed',clock_timestamp()-case when n=1 then interval '89 days' else interval '91 days' end from generate_series(1,2)n;
insert into davis_private.moderation_audit(operation_id,actor_id,report_id,trip_id,message_id,action,reason,acted_at)
select ('e42c3000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633',('e42c2000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42c0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42c1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'dismiss','privacy',clock_timestamp()-case when n=1 then interval '91 days' else interval '89 days' end from generate_series(1,2)n;
select davis_private.p42_retention_batch(100);
select pg_temp.check_test(exists(select 1 from public.trip_messages where id='e42c1000-0000-4000-8000-000000000001'),'recent reviewed_at holds message despite old acted_at');
select pg_temp.check_test(not exists(select 1 from davis_private.moderation_audit where operation_id='e42c3000-0000-4000-8000-000000000001'),'old acted_at expires audit despite recent reviewed_at');
select pg_temp.check_test(not exists(select 1 from public.trip_messages where id='e42c1000-0000-4000-8000-000000000002'),'old reviewed_at expires message despite recent acted_at');
select pg_temp.check_test(exists(select 1 from davis_private.moderation_audit where operation_id='e42c3000-0000-4000-8000-000000000002'),'recent acted_at holds audit despite old reviewed_at');
select pg_temp.check_test(position('a.acted_at<=v_now-interval ''90 days''' in pg_get_functiondef('davis_private.p34_apply_retention(uuid,boolean,integer)'::regprocedure))>0,'actual audit executor includes exact ninety-day equality');
select pg_temp.check_test(position('r.reviewed_at>v_now-interval ''90 days''' in pg_get_functiondef('davis_private.p34_apply_retention(uuid,boolean,integer)'::regprocedure))>0,'actual report executor releases hold at exact ninety-day equality');
rollback;
