-- Focused synthetic integration test; all fixtures/configuration roll back.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 or (select count(*) from auth.users)<>3
 or not exists(select 1 from auth.users where id='fb6e426a-864f-48be-b08b-5721cf6b6633' and email='phase33-c-20261126@ucdavis.edu')
 or exists(select 1 from public.trips where id='e4100000-0000-4000-8000-000000000001') then
 raise exception 'Exact synthetic integration target required';end if;
end $$;
create function pg_temp.check_test(ok boolean,label text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end $$;
create function pg_temp.denied(sql text,label text) returns void language plpgsql as $$begin begin execute sql;exception when insufficient_privilege then raise notice 'PASS: %',label;return;end;raise exception 'FAIL: %',label;end $$;
create function pg_temp.invalid(sql text,label text) returns void language plpgsql as $$begin begin execute sql;exception when check_violation or not_null_violation then raise notice 'PASS: %',label;return;end;raise exception 'FAIL: %',label;end $$;
select pg_temp.check_test((select not active and cardinality(invited_emails)=0 from davis_private.pilot_admission),'migration default closed with no identities');
select pg_temp.check_test(davis_private.before_user_created('{"user":{"email":"phase33-c-20261126@ucdavis.edu"}}')->'error'->>'http_code'='403','closed hook rejects even eligible domain');
set local role authenticated;
select set_config('request.jwt.claim.sub','fb6e426a-864f-48be-b08b-5721cf6b6633',true);
select pg_temp.check_test(not public.pilot_admission_status(),'existing JWT denied when configuration closed');
select pg_temp.denied('select * from davis_private.pilot_admission','no invitation list exposure');
select pg_temp.denied('update davis_private.pilot_admission set active=true','no client configuration write');
select pg_temp.denied('select davis_private.p41_admitted(null)','no arbitrary-user eligibility oracle');
reset role;
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=array(select ''phase41a-''||n||''@ucdavis.edu'' from generate_series(1,11)n)','hard cap ten');
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=array[''duplicate@ucdavis.edu'',''duplicate@ucdavis.edu'']','duplicate invitations rejected');
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=array[''x@example.org'']','non-university invitation rejected');
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=array[''Upper@ucdavis.edu'']','noncanonical invitation rejected');
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=array[null]::text[]','null invitation rejected');
select pg_temp.invalid('update davis_private.pilot_admission set invited_emails=null','missing invitation array rejected');
update davis_private.pilot_admission set active=true,invited_emails=array['phase33-c-20261126@ucdavis.edu'];
select pg_temp.check_test(has_function_privilege('supabase_auth_admin','davis_private.before_user_created(jsonb)','EXECUTE'),'Auth role has only intended hook execution');
select pg_temp.check_test(davis_private.before_user_created('{"user":{"email":"PHASE33-C-20261126@UCDAVIS.EDU"}}')='{}'::jsonb,'invited hook preserves canonical email normalization');
select pg_temp.check_test(davis_private.before_user_created('{"user":{"email":"not-invited@ucdavis.edu"}}')->'error'->>'http_code'='403','direct signup not invited rejected');
select pg_temp.check_test(davis_private.before_user_created('{"user":{"email":"x@dept.ucdavis.edu"}}')->'error'->>'http_code'='403','canonical domain rule retained');
select pg_temp.check_test(davis_private.before_user_created('{"user":{}}')->'error'->>'http_code'='403','missing hook email rejected');
select pg_temp.check_test(not has_table_privilege('supabase_auth_admin','davis_private.pilot_admission','SELECT'),'Auth role cannot enumerate list');
reset role;
insert into public.profiles(id,nickname,bio) values('fb6e426a-864f-48be-b08b-5721cf6b6633','P41A synthetic','before')
 on conflict(id) do update set bio='before';
set local role authenticated;
select pg_temp.check_test(public.pilot_admission_status(),'admitted confirmed account accepted');
select pg_temp.check_test((select count(*)=1 from public.profiles where id=auth.uid()),'admitted self profile visible');
insert into public.trips(id,owner_id,origin,destination,departure_date,departure_time,additional_companions_requested)
values('e4100000-0000-4000-8000-000000000001',auth.uid(),'P41A rollback Davis','P41A rollback SFO',current_date+10,'11:00',1);
select pg_temp.check_test((select count(*)=1 from public.trips where id='e4100000-0000-4000-8000-000000000001'),'admitted direct REST-equivalent publish remains allowed');
reset role;
update davis_private.pilot_admission set invited_emails='{}';
set local role authenticated;
select pg_temp.check_test(not public.pilot_admission_status(),'removal denies same existing JWT');
select pg_temp.check_test((select count(*)=0 from public.profiles where id=auth.uid()),'removal closes self profile policy');
select pg_temp.check_test((select count(*)=0 from public.trips where owner_id=auth.uid()),'removal closes owner trip read exception');
with changed as(update public.trips set status='cancelled' where id='e4100000-0000-4000-8000-000000000001' returning id)
 select pg_temp.check_test((select count(*)=0 from changed),'removal closes direct cancellation exception');
with changed as(update public.profiles set bio='unauthorized' where id=auth.uid() returning id)
 select pg_temp.check_test((select count(*)=0 from changed),'removed profile update cannot change data');
select pg_temp.denied('select public.my_trip_requests()','removed history RPC denied');
select pg_temp.denied('select public.owner_trip_requests(''e4100000-0000-4000-8000-000000000001'')','removed owner RPC denied');
select pg_temp.denied('select public.moderation_report_queue()','removed moderator role cannot bypass admission');
select pg_temp.check_test(public.trip_conversation_summary('e4100000-0000-4000-8000-000000000001')->>'reason'='ineligible','removed conversation read denied');
select pg_temp.check_test(public.send_trip_message('e4100000-0000-4000-8000-000000000001',gen_random_uuid(),'never accepted')->>'reason'='ineligible','removed conversation send denied');
reset role;
select pg_temp.check_test((select status='active' from public.trips where id='e4100000-0000-4000-8000-000000000001'),'denied cancellation preserves trip');
delete from davis_private.pilot_admission;
set local role authenticated;
select pg_temp.check_test(not public.pilot_admission_status(),'missing configuration fails closed');
reset role;
rollback;
