-- Isolated integration only. Synthetic fixtures and deletes roll back together.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or exists(select 1 from public.trips where id::text like 'e41c0000-%')
 then raise exception 'Exact isolated target required'; end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
-- Transaction-scoped fixtures use the existing reviewed historical-trip technique.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at) values
 ('e41c0000-0000-4000-8000-000000000001','fb6e426a-864f-48be-b08b-5721cf6b6633','P41C rollback Davis','P41C rollback SFO',current_date-8,'11:00',2,'active',clock_timestamp()),
 ('e41c0000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633','P41C rollback Davis','P41C rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '8 days'),
 ('e41c0000-0000-4000-8000-000000000003','fb6e426a-864f-48be-b08b-5721cf6b6633','P41C rollback Davis','P41C rollback SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '6 days');
alter table public.trips enable trigger trips_guard;
select pg_temp.check_test((select tgenabled='O' from pg_trigger where tgrelid='public.trips'::regclass and tgname='trips_guard'),'guard restored');
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e41c1000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e41c0000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P41C rollback message',0 from generate_series(1,4)n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at) values
 ('e41c2000-0000-4000-8000-000000000001','e41c0000-0000-4000-8000-000000000002','e41c1000-0000-4000-8000-000000000002','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','open',null),
 ('e41c2000-0000-4000-8000-000000000002','e41c0000-0000-4000-8000-000000000002','e41c1000-0000-4000-8000-000000000003','7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy','dismissed',clock_timestamp()-interval '180 days');
select pg_temp.check_test(not has_function_privilege('anon','davis_private.p41c_retention_batch(integer)','EXECUTE'),'anonymous cannot schedule');
select pg_temp.check_test(not has_function_privilege('authenticated','davis_private.p41c_retention_batch(integer)','EXECUTE'),'authenticated cannot schedule');
select pg_temp.check_test(not has_function_privilege('service_role','davis_private.p41c_retention_batch(integer)','EXECUTE'),'service key cannot schedule');
select pg_temp.check_test(not has_function_privilege('supabase_auth_admin','davis_private.p41c_retention_batch(integer)','EXECUTE'),'Auth role cannot schedule');
do $$begin begin perform davis_private.p41c_retention_batch(101);exception when invalid_parameter_value then raise notice 'PASS: oversized batch rejected';return;end;raise exception 'FAIL: oversized batch accepted';end $$;
select pg_temp.check_test((davis_private.p41c_retention_batch(1)->>'deleted')::int=1,'global one-message budget');
select pg_temp.check_test((davis_private.p41c_retention_batch(100)->>'deleted')::int=1,'remaining ordinary message deleted');
select pg_temp.check_test((select count(*)=2 from public.trip_messages where trip_id='e41c0000-0000-4000-8000-000000000002'),'all reported messages held');
select pg_temp.check_test((select count(*)=2 from public.trip_message_reports where trip_id='e41c0000-0000-4000-8000-000000000002'),'no report deletion');
select pg_temp.check_test((davis_private.p41c_retention_batch(100)->>'deleted')::int=0,'repeat is idempotent');
select pg_temp.check_test((select bool_and(deleted_audits=0) from davis_private.retention_audit where trip_id='e41c0000-0000-4000-8000-000000000002'),'no moderation audit deletion');
select pg_temp.check_test((select count(*)=2 from davis_private.retention_audit where trip_id='e41c0000-0000-4000-8000-000000000002'),'repeat adds no empty audit');
-- Verify fixed five-trip ceiling using six extra due synthetic rooms.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at)
select ('e41c0000-0000-4000-8000-'||lpad((10+n)::text,12,'0'))::uuid,'fb6e426a-864f-48be-b08b-5721cf6b6633','P41C rollback Davis','P41C rollback SFO',current_date-9,'11:00',2,'active',clock_timestamp() from generate_series(1,6)n;
alter table public.trips enable trigger trips_guard;
insert into public.trip_messages(trip_id,sender_id,submission_id,body,speaker_number)
select id,owner_id,gen_random_uuid(),'P41C trip ceiling',0 from public.trips where id::text like 'e41c0000-%' and origin='P41C rollback Davis' and departure_date=current_date-9;
select pg_temp.check_test((davis_private.p41c_retention_batch(100)->>'deleted')::int=5,'fixed five-trip ceiling');
select pg_temp.check_test((davis_private.p41c_retention_batch(100)->>'deleted')::int=1,'remaining due trip handled next run');
set local role authenticated;
do $$begin begin perform davis_private.p41c_retention_batch(1);exception when insufficient_privilege then raise notice 'PASS: actual client invocation denied';return;end;raise exception 'FAIL: client invocation accepted';end $$;
reset role;
rollback;
