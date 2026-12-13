-- Focused synthetic integration-only tests. Validated 2026-11-26: 24/24; rollback.
-- psql -X -v ON_ERROR_STOP=1. One rollback transaction; never a cleanup job.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or not exists(select 1 from auth.users where id='fb6e426a-864f-48be-b08b-5721cf6b6633' and email='phase33-c-20261126@ucdavis.edu')
 or exists(select 1 from public.trips where id in ('e3400000-0000-4000-8000-000000000001','e3400000-0000-4000-8000-000000000002')) then raise exception 'Exact isolated synthetic environment required';end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.denied(sql text,label text) returns void language plpgsql as $$begin begin execute sql;exception when insufficient_privilege then raise notice 'PASS: %',label;return;end;raise exception 'FAIL: %',label;end $$;
-- Same transaction-scoped historical-fixture technique as the reviewed Phase 3.2
-- suite. Exclusive table lock; restore before assertions; rollback restores all.
alter table public.trips disable trigger trips_guard;
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested,status,updated_at)
values ('e3400000-0000-4000-8000-000000000001','fb6e426a-864f-48be-b08b-5721cf6b6633','P34 rollback Davis','P34 rollback SFO',current_date-31,'11:00',2,'active',clock_timestamp()),
 ('e3400000-0000-4000-8000-000000000002','fb6e426a-864f-48be-b08b-5721cf6b6633','P34 cancelled Davis','P34 cancelled SFO',current_date+10,'11:00',2,'cancelled',clock_timestamp()-interval '31 days');
alter table public.trips enable trigger trips_guard;
select pg_temp.check_test((select tgenabled='O' from pg_trigger where tgrelid='public.trips'::regclass and tgname='trips_guard'),'trip guard restored');
insert into public.trip_messages(id,trip_id,sender_id,submission_id,body,speaker_number)
select ('e3410000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e3400000-0000-4000-8000-000000000001','fb6e426a-864f-48be-b08b-5721cf6b6633',gen_random_uuid(),'P34 rollback only '||n,0 from generate_series(1,4) n;
insert into public.trip_message_reports(id,trip_id,message_id,reporter_id,reason,resolution,reviewed_at)
select ('e3420000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'e3400000-0000-4000-8000-000000000001',('e3410000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'7dc52e14-31d5-488d-b2a3-c4d6f71e44fc','privacy',case when n=2 then 'open' else 'dismissed' end,case when n=2 then null when n=3 then clock_timestamp()-interval '89 days' else clock_timestamp()-interval '91 days' end from generate_series(2,4) n;
set local role authenticated;
select set_config('request.jwt.claim.sub','10ad86cb-691e-4d15-bc91-f44f0edafa9d',true);
select pg_temp.denied('select public.moderation_report_queue()','ordinary organizer denied queue');
select pg_temp.denied('select public.resolve_message_report(null,''hide'',gen_random_uuid())','ordinary user denied mutation');
select pg_temp.denied('select * from davis_private.conversation_moderators','no direct allowlist reads');
select pg_temp.denied('select * from davis_private.moderation_audit','no direct audit reads');
select pg_temp.denied('select davis_private.p34_apply_retention(null,true,50)','no client retention capability');
reset role;
insert into davis_private.conversation_moderators(user_id) values('fb6e426a-864f-48be-b08b-5721cf6b6633');
set local role authenticated;
select set_config('request.jwt.claim.sub','fb6e426a-864f-48be-b08b-5721cf6b6633',true);
select pg_temp.check_test(public.moderation_report_queue()->>'status'='ok','explicit moderator reads queue');
select pg_temp.check_test(not (public.moderation_report_queue()::text ~ 'sender_id|reporter_id|@ucdavis'),'queue excludes private identities');
select pg_temp.check_test(public.moderation_operation('e3430000-0000-4000-8000-000000000001')->>'status'='unknown','missing operation cannot prove absence');
select pg_temp.check_test(public.resolve_message_report('e3420000-0000-4000-8000-000000000002','hide','e3430000-0000-4000-8000-000000000001')->>'resolution'='actioned','atomic hide and resolve');
select pg_temp.check_test(public.resolve_message_report('e3420000-0000-4000-8000-000000000002','hide','e3430000-0000-4000-8000-000000000001')->>'status'='ok','exact duplicate operation receipt');
do $$begin begin perform public.resolve_message_report('e3420000-0000-4000-8000-000000000002','dismiss','e3430000-0000-4000-8000-000000000001');exception when invalid_parameter_value then raise notice 'PASS: conflicting operation rejected';return;end;raise exception 'FAIL: conflicting operation accepted';end $$;
reset role;
select pg_temp.check_test((select moderation_state='hidden' from public.trip_messages where id='e3410000-0000-4000-8000-000000000002'),'hidden persisted');
select pg_temp.check_test((select count(*)=1 from davis_private.moderation_audit where operation_id='e3430000-0000-4000-8000-000000000001'),'one audit receipt');
select pg_temp.check_test((davis_private.p34_retention_plan('e3400000-0000-4000-8000-000000000001')->>'held')::integer=2,'open/recent evidence held');
select pg_temp.check_test((select (davis_private.p34_retention_plan(id,davis_private.p34_retention_cutoff(t)-interval '1 microsecond')->>'due')::boolean=false from public.trips t where id='e3400000-0000-4000-8000-000000000001'),'before 30 day boundary');
select pg_temp.check_test((select (davis_private.p34_retention_plan(id,davis_private.p34_retention_cutoff(t))->>'due')::boolean from public.trips t where id='e3400000-0000-4000-8000-000000000001'),'exact 30 day boundary');
select pg_temp.check_test((select davis_private.p34_retention_cutoff(t)=t.updated_at+interval '30 days' from public.trips t where id='e3400000-0000-4000-8000-000000000002'),'cancelled server timestamp anchor');
select pg_temp.denied('select davis_private.p34_apply_retention(''e3400000-0000-4000-8000-000000000001'',false,50)','approval required even for postgres');
select pg_temp.check_test((davis_private.p34_apply_retention('e3400000-0000-4000-8000-000000000001',true,1)->>'deleted')::integer=1,'bounded retention batch');
select pg_temp.check_test((davis_private.p34_apply_retention('e3400000-0000-4000-8000-000000000001',true,50)->>'deleted')::integer=1,'eligible old evidence expires');
select pg_temp.check_test((select count(*)=2 from public.trip_messages where trip_id='e3400000-0000-4000-8000-000000000001'),'reported evidence remains');
select pg_temp.check_test((select count(*)=2 from public.trip_message_reports where trip_id='e3400000-0000-4000-8000-000000000001'),'only expired report evidence cascades');
update davis_private.conversation_moderators set enabled=false where user_id='fb6e426a-864f-48be-b08b-5721cf6b6633';
set local role authenticated;
select pg_temp.denied('select public.moderation_report_queue()','revoked moderator denied');
reset role;
rollback;
