-- Isolated integration only. Synthetic fixtures and deletes roll back together.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.trips where id::text like 'e41b0000-%')
 then raise exception 'Exact isolated target required'; end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
-- Transaction-scoped fixtures use the existing reviewed historical-trip technique.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at) values
 ('e41b0000-0000-4000-8000-000000000001','fb6e426a-864f-48be-b08b-5721cf6b6633','P41B rollback Davis','P41B rollback SFO',current_date-8,'11:00',2,'active',clock_timestamp()),
 ('e41b0000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633','P41B rollback Davis','P41B rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '8 days'),
 ('e41b0000-0000-4000-8000-000000000003','fb6e426a-864f-48be-b08b-5721cf6b6633','P41B rollback Davis','P41B rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '6 days');
alter table public.trips enable trigger trips_guard;
select pg_temp.check_test((select tgenabled='O' from pg_trigger where tgrelid='public.trips'::regclass and tgname='trips_guard'),'guard restored');
select pg_temp.check_test((select davis_private.p34_retention_cutoff(t)=davis_private.p24_departure(departure_date,departure_time)+interval '7 days' from public.trips t where id='e41b0000-0000-4000-8000-000000000001'),'departure plus seven days');
select pg_temp.check_test((select davis_private.p34_retention_cutoff(t)=updated_at+interval '7 days' from public.trips t where id='e41b0000-0000-4000-8000-000000000002'),'cancellation plus seven days');
select pg_temp.check_test((select (davis_private.p34_retention_plan(id,davis_private.p34_retention_cutoff(t)-interval '1 microsecond')->>'due')::boolean=false from public.trips t where id='e41b0000-0000-4000-8000-000000000001'),'before boundary not due');
select pg_temp.check_test((select (davis_private.p34_retention_plan(id,davis_private.p34_retention_cutoff(t))->>'due')::boolean from public.trips t where id='e41b0000-0000-4000-8000-000000000001'),'exact boundary due');
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e41b1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e41b0000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P41B rollback message',0 from generate_series(1,3)n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at) values
 ('e41b2000-0000-4000-8000-000000000001','e41b0000-0000-4000-8000-000000000002','e41b1000-0000-4000-8000-000000000002','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','open',null),
 ('e41b2000-0000-4000-8000-000000000002','e41b0000-0000-4000-8000-000000000002','e41b1000-0000-4000-8000-000000000003','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','dismissed',clock_timestamp()-interval '8 days');
select pg_temp.check_test((davis_private.p34_apply_retention('e41b0000-0000-4000-8000-000000000003',true,50)->>'status')='not-due','six-day cancellation cannot delete');
select pg_temp.check_test((davis_private.p34_apply_retention('e41b0000-0000-4000-8000-000000000002',true,1)->>'deleted')::integer=1,'eight-day ordinary message actually deleted');
select pg_temp.check_test((select count(*)=2 from public.trip_messages where trip_id='e41b0000-0000-4000-8000-000000000002'),'open and recent report evidence held');
select pg_temp.check_test((select count(*)=2 from public.trip_message_reports where trip_id='e41b0000-0000-4000-8000-000000000002'),'report retention unchanged');
select pg_temp.check_test(not has_function_privilege('authenticated','davis_private.p34_retention_cutoff(public.trips)','EXECUTE'),'cutoff remains private');
select pg_temp.check_test(not has_function_privilege('service_role','davis_private.p34_apply_retention(uuid,boolean,integer)','EXECUTE'),'retention remains operator only');
select pg_temp.check_test((select proconfig=array['search_path=""'] and not prosecdef from pg_proc where oid='davis_private.p34_retention_cutoff(public.trips)'::regprocedure),'fixed search path and invoker unchanged');
rollback;
