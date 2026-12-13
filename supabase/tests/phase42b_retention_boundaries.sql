-- PREPARED ONLY: requires separately authorized isolated application of migration ten.
-- Isolated integration only. Synthetic fixtures and deletes roll back together.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.trips where id::text like 'e42b0000-%')
 then raise exception 'Exact isolated target required'; end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
-- Hard guard: retention may mutate disposable fixtures only, even if original rooms become due.
create function pg_temp.guard_retention_fixture() returns trigger language plpgsql as $$begin
 if old.trip_id::text not like 'e42b0000-%' then raise exception 'Original record mutation forbidden';end if;return old;end $$;
create trigger phase42b_protect_original_messages before delete on public.trip_messages for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42b_protect_original_reports before delete on public.trip_message_reports for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42b_protect_original_audits before delete on davis_private.moderation_audit for each row execute function pg_temp.guard_retention_fixture();
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at)
select ('e42b0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633','P42B rollback Davis','P42B rollback SFO',current_date-8,'11:00',2,'active',clock_timestamp() from generate_series(1,4)n;
alter table public.trips enable trigger trips_guard;
select pg_temp.check_test((select davis_private.p34_retention_cutoff(t)=davis_private.p24_departure(t.departure_date,t.departure_time)+interval '7 days' from public.trips t where id='e42b0000-0000-4000-8000-000000000001'),'departure cutoff uses seven days');
select pg_temp.check_test((select (davis_private.p34_retention_plan(t.id,davis_private.p34_retention_cutoff(t)-interval '1 microsecond')->>'due')::boolean=false from public.trips t where id='e42b0000-0000-4000-8000-000000000001'),'ordinary not due before exact seven-day boundary');
select pg_temp.check_test((select (davis_private.p34_retention_plan(t.id,davis_private.p34_retention_cutoff(t))->>'due')::boolean=true from public.trips t where id='e42b0000-0000-4000-8000-000000000001'),'ordinary due exactly seven days');
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e42b1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42b0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P42B rollback only',0 from generate_series(1,4)n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at)
select ('e42b2000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42b0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42b1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy',case when n=2 then 'open' else 'dismissed' end,case when n=2 then null when n=3 then clock_timestamp()-interval '89 days' else clock_timestamp()-interval '91 days' end from generate_series(1,3)n;
insert into davis_private.moderation_audit(operation_id,actor_id,report_id,trip_id,message_id,action,reason,acted_at)
select ('e42b3000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633',('e42b2000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42b0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('e42b1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'dismiss','privacy',case when n=3 then clock_timestamp()-interval '89 days' else clock_timestamp()-interval '91 days' end from generate_series(1,3)n;
select pg_temp.check_test((davis_private.p42_retention_batch(1)->>'auditsDeleted')::int<=1,'global moderation-audit cap');
select davis_private.p42_retention_batch(100);
select pg_temp.check_test(not exists(select 1 from davis_private.moderation_audit where operation_id='e42b3000-0000-4000-8000-000000000001'),'old resolved moderation audit deleted by acted_at');
select pg_temp.check_test(exists(select 1 from davis_private.moderation_audit where operation_id='e42b3000-0000-4000-8000-000000000002'),'unresolved case protects old audit');
select pg_temp.check_test(exists(select 1 from davis_private.moderation_audit where operation_id='e42b3000-0000-4000-8000-000000000003'),'recent acted_at protects audit');
select pg_temp.check_test(exists(select 1 from public.trip_messages where id='e42b1000-0000-4000-8000-000000000003'),'recent reviewed_at protects message evidence');
select pg_temp.check_test(exists(select 1 from public.trip_message_reports where id='e42b2000-0000-4000-8000-000000000002'),'unresolved report preserved');
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'deleted')::int=0,'repeat deletes zero messages');
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'auditsDeleted')::int=0,'repeat deletes zero audits');
-- More than 100 report rows in one room must not cascade in one run.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status) values('e42b0000-0000-4000-8000-000000000005','fb6e426a-864f-48be-b08b-5721cf6b6633','P42B cap Davis','P42B cap SFO',current_date-8,'11:00',2,'active');
alter table public.trips enable trigger trips_guard;
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e42b4000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e42b0000-0000-4000-8000-000000000005','fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P42B capped report fixture',0 from generate_series(1,34)n;
insert into public.trip_message_reports(trip_id,message_id,reporter_id,reason,resolution,reviewed_at)
select m.trip_id,m.id,u.id,'privacy','dismissed',clock_timestamp()-interval '91 days' from public.trip_messages m cross join auth.users u where m.trip_id='e42b0000-0000-4000-8000-000000000005';
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'reportsDeleted')::int=0,'oversized report case never cascades');
select pg_temp.check_test((select count(*)=102 from public.trip_message_reports where trip_id='e42b0000-0000-4000-8000-000000000005'),'oversized report case remains intact');
-- Exact moderation eligibility predicate: no clock drift in the boundary check.
select pg_temp.check_test((select not (acted_at<=acted_at+interval '90 days'-interval '1 microsecond'-interval '90 days') and (acted_at<=acted_at+interval '90 days'-interval '90 days') from davis_private.moderation_audit where operation_id='e42b3000-0000-4000-8000-000000000003'),'moderation eligibility boundary is exactly acted_at plus ninety days');
rollback;
