-- PREPARED ONLY. Installs disposable-test helpers, NOT application schema.
-- Requires the bootstrap, historical migrations and NEW conversation migration.
do $$
begin
  if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
    or current_setting('dcp.phase32_disposable',true) is distinct from 'fresh-project-only'
    or (select count(*) from auth.users)<>0 or (select count(*) from public.trips)<>0 then
    raise exception 'Empty disposable environment required'; end if;
end;
$$;
create schema phase32_tests;
create function phase32_tests.check_test(p_ok boolean,p_name text) returns text language plpgsql as $$
begin if p_ok is not true then raise exception 'FAIL: %',p_name; end if; return 'PASS: '||p_name; end;
$$;
create function phase32_tests.setup() returns void language plpgsql set search_path='' as $$
begin
  if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
    or current_setting('dcp.phase32_disposable',true) is distinct from 'fresh-project-only'
    or exists(select 1 from public.trips) or exists(select 1 from auth.users) then raise exception 'Disposable setup refused'; end if;
  insert into auth.users(id,email,email_confirmed_at) values
    ('a3200000-0000-4000-8000-000000000001','phase32-owner@ucdavis.edu',pg_catalog.clock_timestamp()),
    ('a3200000-0000-4000-8000-000000000002','phase32-member@ucdavis.edu',pg_catalog.clock_timestamp());
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000001',true);
  insert into public.trips(id,origin,destination,departure_date,departure_time,additional_companions_requested)
    values('c3200000-0000-4000-8000-000000000001','Synthetic concurrency Davis','Synthetic SFO',current_date+7,'10:00',4);
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',true);
  insert into public.trip_participants(id,trip_id,user_id,party_size)
    values('b3200000-0000-4000-8000-000000000001','c3200000-0000-4000-8000-000000000001','a3200000-0000-4000-8000-000000000002',2);
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000001',true);
  perform public.decide_trip_request('c3200000-0000-4000-8000-000000000001','b3200000-0000-4000-8000-000000000001','approved');
end;
$$;
create function phase32_tests.teardown() returns void language plpgsql set search_path='' as $$
begin
  if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
    or exists(select 1 from public.trips t where t.id not in ('c3200000-0000-4000-8000-000000000001','c3200000-0000-4000-8000-000000000002'))
    or exists(select 1 from auth.users u where u.id not in ('a3200000-0000-4000-8000-000000000001','a3200000-0000-4000-8000-000000000002')) then
    raise exception 'Disposable teardown refused'; end if;
  delete from auth.users u where u.id in ('a3200000-0000-4000-8000-000000000001','a3200000-0000-4000-8000-000000000002');
end;
$$;
grant usage on schema phase32_tests to authenticated;
revoke all on function phase32_tests.setup(),phase32_tests.teardown() from public,anon,authenticated,service_role;
grant execute on function phase32_tests.check_test(boolean,text) to authenticated;

-- Invoker-only, disposable test assertions. No database work is authorized now.
create function phase32_tests.check_read_access(p_reason text default null) returns text
language plpgsql security invoker set search_path='' as $$
declare v_summary jsonb; v_history jsonb; v_newer jsonb; v_verify jsonb;
begin
  v_summary:=public.trip_conversation_summary('c3200000-0000-4000-8000-000000000001');
  v_history:=public.trip_conversation_history('c3200000-0000-4000-8000-000000000001');
  v_newer:=public.trip_conversation_history('c3200000-0000-4000-8000-000000000001','newer');
  v_verify:=public.verify_trip_message_submission('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001');
  if p_reason is null then
    return phase32_tests.check_test(v_summary->>'status'='ok' and v_history->>'status'='ok'
      and v_newer->>'status'='ok' and v_verify->>'status'='found','all READ COMMITTED read entry points');
  end if;
  return phase32_tests.check_test(v_summary->>'reason'=p_reason and v_history->>'reason'=p_reason
    and v_newer->>'reason'=p_reason and v_verify->>'reason'=p_reason,'all subsequent reads denied: '||p_reason);
end;
$$;
create function phase32_tests.check_isolation_rejected() returns text
language plpgsql security invoker set search_path='' as $$
declare v_command text;
begin
  foreach v_command in array array[
    'select public.trip_conversation_summary(''c3200000-0000-4000-8000-000000000001'')',
    'select public.trip_conversation_history(''c3200000-0000-4000-8000-000000000001'')',
    'select public.trip_conversation_history(''c3200000-0000-4000-8000-000000000001'',''newer'')',
    'select public.verify_trip_message_submission(''c3200000-0000-4000-8000-000000000001'',''d3200000-0000-4000-8000-000000000001'')'] loop
    begin
      execute v_command;
      raise exception 'FAIL: fixed snapshot read was accepted';
    exception when sqlstate '40001' then null; end;
  end loop;
  return 'PASS: all fixed snapshot read entry points rejected';
end;
$$;
create function phase32_tests.setup_rate_boundary() returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform phase32_tests.setup();
  -- New second trip, same organizer and approved applicant; no shared trip lock.
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000001',true);
  insert into public.trips(id,origin,destination,departure_date,departure_time,additional_companions_requested)
    values('c3200000-0000-4000-8000-000000000002','Second synthetic Davis','Second synthetic SFO',current_date+7,'11:00',4);
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',true);
  insert into public.trip_participants(id,trip_id,user_id,party_size)
    values('b3200000-0000-4000-8000-000000000002','c3200000-0000-4000-8000-000000000002','a3200000-0000-4000-8000-000000000002',2);
  perform pg_catalog.set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000001',true);
  perform public.decide_trip_request('c3200000-0000-4000-8000-000000000002','b3200000-0000-4000-8000-000000000002','approved');
  insert into public.trip_messages(trip_id,sender_id,submission_id,body,speaker_number,created_at)
    select 'c3200000-0000-4000-8000-000000000001','a3200000-0000-4000-8000-000000000002',pg_catalog.gen_random_uuid(),
      'rate baseline '||g.n,1,pg_catalog.clock_timestamp() from pg_catalog.generate_series(1,9) g(n);
end;
$$;
revoke all on function phase32_tests.setup_rate_boundary() from public,anon,authenticated,service_role;
grant execute on function phase32_tests.check_read_access(text),phase32_tests.check_isolation_rejected() to authenticated;
