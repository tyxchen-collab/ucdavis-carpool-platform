-- Focused production-default before/after simulation; all changes roll back.
begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$begin
 if current_user<>'postgres' or current_database()<>'dcp_phase32_disposable'
 or (select system_identifier::text from pg_control_system())<>'7712211215724458014'
 then raise exception 'Exact isolated target required';end if;
end $$;
alter default privileges for role postgres revoke all on tables from public,anon,authenticated,service_role;
alter default privileges for role postgres in schema public revoke all on tables from public,anon,authenticated,service_role;
alter default privileges for role postgres in schema public grant truncate,maintain,references,trigger on tables to anon,authenticated,service_role;
create table public.phase44b_before_probe(id uuid);
do $$declare r text;p text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
   if not has_table_privilege(r,'public.phase44b_before_probe',p) then raise exception 'FAIL: production default missing';end if;
   raise notice 'PASS: production default before % %',r,p;
  end loop;
 end loop;
end $$;
-- Exact schema-local default-privilege correction from migration eleven.
alter default privileges for role postgres in schema public
 revoke truncate,maintain,references,trigger on tables from public,anon,authenticated,service_role;
create table public.phase44b_after_probe(id uuid);
do $$declare r text;p text;begin
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
   if has_table_privilege(r,'public.phase44b_after_probe',p) then raise exception 'FAIL: future privilege survived';end if;
   if not has_table_privilege(r,'public.phase44b_before_probe',p) then raise exception 'FAIL: unrelated existing object changed';end if;
   raise notice 'PASS: future corrected; existing probe preserved % %',r,p;
  end loop;
 end loop;
end $$;
rollback;
