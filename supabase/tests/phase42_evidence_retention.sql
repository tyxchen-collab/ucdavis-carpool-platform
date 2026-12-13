-- PREPARED ONLY: requires separately authorized isolated application of migration ten.
-- Isolated integration only. Synthetic fixtures and deletes roll back together.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.trips where id::text like 'e4200000-%')
 then raise exception 'Exact isolated target required'; end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
-- Hard guard: retention may mutate disposable fixtures only, even if original rooms become due.
create function pg_temp.guard_retention_fixture() returns trigger language plpgsql as $$begin
 if old.trip_id::text not like 'e4200000-%' then raise exception 'Original record mutation forbidden';end if;return old;end $$;
create trigger phase42_protect_original_messages before delete on public.trip_messages for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42_protect_original_reports before delete on public.trip_message_reports for each row execute function pg_temp.guard_retention_fixture();
create trigger phase42_protect_original_audits before delete on davis_private.moderation_audit for each row execute function pg_temp.guard_retention_fixture();
-- Transaction-scoped fixtures use the existing reviewed historical-trip technique.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at) values
 ('e4200000-0000-4000-8000-000000000001','fb6e426a-864f-48be-b08b-5721cf6b6633','P42 rollback Davis','P42 rollback SFO',current_date-8,'11:00',2,'active',clock_timestamp()),
 ('e4200000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633','P42 rollback Davis','P42 rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '8 days'),
 ('e4200000-0000-4000-8000-000000000003','fb6e426a-864f-48be-b08b-5721cf6b6633','P42 rollback Davis','P42 rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '6 days');
alter table public.trips enable trigger trips_guard;
select pg_temp.check_test((select tgenabled='O' from pg_trigger where tgrelid='public.trips'::regclass and tgname='trips_guard'),'guard restored');
select pg_temp.check_test((select davis_private.p34_retention_cutoff(t)=updated_at+interval '7 days' from public.trips t where id='e4200000-0000-4000-8000-000000000002'),'cancellation cutoff uses server cancellation time plus seven days');
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e4201000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e4200000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P42 rollback message',0 from generate_series(1,3)n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at) values
 ('e4202000-0000-4000-8000-000000000001','e4200000-0000-4000-8000-000000000002','e4201000-0000-4000-8000-000000000002','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','open',null),
 ('e4202000-0000-4000-8000-000000000002','e4200000-0000-4000-8000-000000000002','e4201000-0000-4000-8000-000000000003','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','dismissed',clock_timestamp()-interval '180 days');
select pg_temp.check_test((select (davis_private.p34_retention_plan(trip_id,reviewed_at+interval '90 days'-interval '1 microsecond')->>'held')::int=2 from public.trip_message_reports where id='e4202000-0000-4000-8000-000000000002'),'resolved evidence held before 90 days');
select pg_temp.check_test((select (davis_private.p34_retention_plan(trip_id,reviewed_at+interval '90 days')->>'held')::int=1 from public.trip_message_reports where id='e4202000-0000-4000-8000-000000000002'),'resolved evidence due exactly at 90 days; open held');
select pg_temp.check_test(not has_function_privilege('anon','davis_private.p42_retention_batch(integer)','EXECUTE'),'anonymous cannot schedule');
select pg_temp.check_test(not has_function_privilege('authenticated','davis_private.p42_retention_batch(integer)','EXECUTE'),'authenticated cannot schedule');
select pg_temp.check_test(not has_function_privilege('service_role','davis_private.p42_retention_batch(integer)','EXECUTE'),'service key cannot schedule');
select pg_temp.check_test(not has_function_privilege('supabase_auth_admin','davis_private.p42_retention_batch(integer)','EXECUTE'),'Auth role cannot schedule');
do $$begin begin perform davis_private.p42_retention_batch(101);exception when invalid_parameter_value then raise notice 'PASS: oversized batch rejected';return;end;raise exception 'FAIL: oversized batch accepted';end $$;
select pg_temp.check_test((davis_private.p42_retention_batch(1)->>'deleted')::int=1,'global one-message ceiling');
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'deleted')::int=1,'180-day resolved evidence expires');
select pg_temp.check_test((select count(*)=1 from public.trip_messages where trip_id='e4200000-0000-4000-8000-000000000002'),'unresolved evidence remains');
select pg_temp.check_test((select count(*)=1 from public.trip_message_reports where trip_id='e4200000-0000-4000-8000-000000000002'),'open report protected');
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'deleted')::int=0,'repeat has no further message deletion');
-- Verify fixed five-trip ceiling using six extra due synthetic rooms.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at)
select ('e4200000-0000-4000-8000-'||lpad((10+n)::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633','P42 rollback Davis','P42 rollback SFO',current_date-9,'11:00',2,'active',clock_timestamp() from generate_series(1,6)n;
alter table public.trips enable trigger trips_guard;
insert into public.trip_messages(trip_id,sender_id,submission_id,body,speaker_number)
select id,owner_id,gen_random_uuid(),'P42 trip ceiling',0 from public.trips where id::text like 'e4200000-%' and origin='P42 rollback Davis' and departure_date=current_date-9;
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'deleted')::int=5,'fixed five-trip ceiling');
select pg_temp.check_test((davis_private.p42_retention_batch(100)->>'deleted')::int=1,'remaining due trip handled next run');
set local role authenticated;
do $$begin begin perform davis_private.p42_retention_batch(1);exception when insufficient_privilege then raise notice 'PASS: actual client invocation denied';return;end;raise exception 'FAIL: client invocation accepted';end $$;
reset role;
rollback;
