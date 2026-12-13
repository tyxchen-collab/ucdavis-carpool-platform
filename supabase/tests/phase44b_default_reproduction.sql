-- Isolated integration only. Every simulated production ACL and object rolls back.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 then raise exception 'Exact isolated target required'; end if;
end $$;
alter default privileges for role postgres revoke all on tables from public,anon,authenticated,service_role;
alter default privileges for role postgres in schema public revoke all on tables from public,anon,authenticated,service_role;
alter default privileges for role postgres in schema public grant truncate,maintain,references,trigger on tables to anon,authenticated,service_role;
create table public.phase44b_acl_probe(id uuid);
grant truncate,maintain,references,trigger on public.profiles,public.trips,public.trip_participants to service_role;
do $$declare r text; t text; p text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
   if not has_table_privilege(r,'public.phase44b_acl_probe',p) then raise exception 'FAIL: production default not reproduced';end if;
   raise notice 'PASS: reproduced future-table % %',r,p;
  end loop;
 end loop;
 foreach t in array array['public.profiles','public.trips','public.trip_participants'] loop
  foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
   if not has_table_privilege('service_role',t,p) then raise exception 'FAIL: base-table gap not reproduced';end if;
   raise notice 'PASS: reproduced base-table % %',t,p;
  end loop;
 end loop;
end $$;
rollback;
