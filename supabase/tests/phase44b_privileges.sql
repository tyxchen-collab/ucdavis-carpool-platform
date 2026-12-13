-- After migration eleven, isolated integration only; no business-record changes.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 then raise exception 'Exact isolated target required';end if;
end $$;
create table public.phase44b_acl_probe(id uuid);
do $$declare r text;t text;p text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['public.profiles','public.trips','public.trip_participants',
   'public.trip_messages','public.trip_message_reports','davis_private.conversation_moderators',
   'davis_private.moderation_audit','davis_private.retention_audit','davis_private.pilot_admission',
   'public.phase44b_acl_probe'] loop
   foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,t,p) then raise exception 'FAIL: administrative privilege retained';end if;
    raise notice 'PASS: no administrative privilege % % %',r,t,p;
   end loop;
   if r='service_role' and t<>'public.phase44b_acl_probe' then
    if has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: service CRUD retained';end if;
    raise notice 'PASS: no service CRUD %',t;
   end if;
  end loop;
 end loop;
 if not has_table_privilege('authenticated','public.profiles','SELECT')
 or not has_table_privilege('authenticated','public.trips','SELECT')
 or not has_column_privilege('authenticated','public.profiles','nickname','UPDATE')
 or not has_column_privilege('authenticated','public.trips','origin','INSERT')
 or not has_column_privilege('authenticated','public.trip_participants','party_size','INSERT')
 or has_column_privilege('authenticated','public.trip_participants','status','UPDATE')
 or has_column_privilege('authenticated','public.trip_participants','user_id','SELECT') then
  raise exception 'FAIL: intended client column boundaries changed';end if;
 raise notice 'PASS: intended authenticated table and column boundaries';
 if not has_function_privilege('supabase_auth_admin','davis_private.before_user_created(jsonb)','EXECUTE')
 or has_function_privilege('authenticated','davis_private.before_user_created(jsonb)','EXECUTE') then
  raise exception 'FAIL: signup hook access changed';end if;
 raise notice 'PASS: signup hook boundary';
end $$;
rollback;
