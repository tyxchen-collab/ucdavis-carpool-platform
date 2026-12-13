-- Additive ACL correction only. No data, ownership, role, policy or hook changes.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

do $$
begin
  if current_user <> 'postgres'
    or to_regprocedure('davis_private.p42_retention_batch(integer)') is null then
    raise exception 'Reviewed ten-migration foundation required';
  end if;
end $$;

-- No application adapter uses service_role. Remove all direct table privileges,
-- including PG17 MAINTAIN and any legacy CRUD grant, without changing clients.
revoke all privileges on table public.profiles, public.trips,
  public.trip_participants from service_role;

-- Only this creator/schema/object class and these administrative privileges.
-- Schema-local revokes cannot cancel global defaults or inherited role grants;
-- the assertions below fail closed if either would preserve unwanted access.
alter default privileges for role postgres in schema public
  revoke truncate, maintain, references, trigger on tables
  from public, anon, authenticated, service_role;

do $$
declare r text; t text; p text;
begin
  foreach t in array array['public.profiles','public.trips','public.trip_participants',
    'public.trip_messages','public.trip_message_reports',
    'davis_private.conversation_moderators','davis_private.moderation_audit',
    'davis_private.retention_audit','davis_private.pilot_admission'] loop
    foreach r in array array['anon','authenticated','service_role'] loop
      foreach p in array array['TRUNCATE','MAINTAIN','REFERENCES','TRIGGER'] loop
        if pg_catalog.has_table_privilege(r,t,p) then
          raise exception 'Unexpected effective administrative table privilege';
        end if;
      end loop;
      if r='service_role' and pg_catalog.has_table_privilege(r,t,
        'SELECT,INSERT,UPDATE,DELETE') then
        raise exception 'Unexpected effective service table privilege';
      end if;
    end loop;
  end loop;
  -- Include PUBLIC and transitive inherited grants, not just named ACL entries.
  if exists (
    select 1 from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    where d.defaclrole='postgres'::regrole and d.defaclobjtype='r'
      and (d.defaclnamespace=0 or d.defaclnamespace='public'::regnamespace)
      and a.privilege_type in ('TRUNCATE','MAINTAIN','REFERENCES','TRIGGER')
      and case when a.grantee=0 then true else exists (
        select 1 from pg_catalog.pg_roles target
        where target.rolname in ('anon','authenticated','service_role')
          and pg_catalog.pg_has_role(target.oid,a.grantee,'USAGE')) end
  ) then
    raise exception 'Unexpected effective administrative table default';
  end if;
end $$;
commit;
