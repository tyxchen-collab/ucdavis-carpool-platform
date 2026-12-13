-- Additive pilot boundary. No identities, production activation or global grants.
begin;
do $$begin
 if current_user<>'postgres' or to_regprocedure('davis_private.p34_require_moderator()') is null
 or to_regprocedure('davis_private.before_user_created(jsonb)') is null then
 raise exception 'Reviewed release foundation required';end if;
end $$;
create function davis_private.p41_invites_valid(emails text[]) returns boolean
language sql immutable security invoker set search_path='' as $$
 select emails is not null and coalesce(array_ndims(emails),1)=1 and cardinality(emails)<=10
 and cardinality(emails)=(select count(distinct e) from unnest(emails) e)
 and not exists(select 1 from unnest(emails) e where e is null or char_length(e)>254
   or e<>lower(e) or e !~ '^[^@[:space:]]+@ucdavis[.]edu$')
$$;
create table davis_private.pilot_admission (
 singleton boolean primary key default true check(singleton),
 active boolean not null default false,
 invited_emails text[] not null default '{}' check(davis_private.p41_invites_valid(invited_emails))
);
alter table davis_private.pilot_admission enable row level security;
alter table davis_private.pilot_admission force row level security;
revoke all on davis_private.pilot_admission from public,anon,authenticated,service_role,supabase_auth_admin;
insert into davis_private.pilot_admission(singleton) values(true);

create function davis_private.p41_admitted(p_user uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 perform davis_private.p24_require_read_committed();
 return exists(select 1 from auth.users u cross join davis_private.pilot_admission a
 where a.singleton and a.active and u.id=p_user and u.email_confirmed_at is not null
 and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and lower(u.email) ~ '^[^@[:space:]]+@ucdavis[.]edu$' and lower(u.email)=any(a.invited_emails));
end $$;

-- Preserve the original hook identity/OID: existing prepared Auth calls cannot
-- continue calling a renamed domain-only function. Same domain rule, plus invite.
create or replace function davis_private.before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare email text:=lower(event->'user'->>'email');
begin
 if email is null or char_length(email)>254 or email !~ '^[^@[:space:]]+@ucdavis[.]edu$' then
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','仅支持 UC Davis 邮箱注册。'));
 end if;
 if not exists(select 1 from davis_private.pilot_admission a where a.singleton and a.active and email=any(a.invited_emails)) then
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','当前账号无法加入试点。'));
 end if;
 return '{}'::jsonb;
end $$;

-- Keep existing RPC/trigger signatures and trip-first locking. These helpers are
-- queried again after existing locks; no client/JWT admission claim is trusted.
create or replace function davis_private.is_verified_ucdavis_user() returns boolean
language sql stable security definer set search_path='' as $$
 select davis_private.p41_admitted(auth.uid())
$$;
create or replace function davis_private.p24_eligible(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select davis_private.p41_admitted(p_user)
$$;

-- Close old owner/self SELECT and cancellation exceptions for removed invitations,
-- including direct REST requests with a still-valid pre-removal JWT.
do $$declare t text;begin
 foreach t in array array['profiles','trips','trip_participants','trip_messages','trip_message_reports'] loop
  execute format('create policy pilot_admission_required on public.%I as restrictive for all to authenticated using ((select davis_private.is_verified_ucdavis_user())) with check ((select davis_private.is_verified_ucdavis_user()))',t);
 end loop;
end $$;
create function public.pilot_admission_status() returns boolean
language sql stable security definer set search_path='' as $$
 select davis_private.p41_admitted(auth.uid())
$$;
revoke all on function davis_private.p41_invites_valid(text[]),davis_private.p41_admitted(uuid) from public,anon,authenticated,service_role,supabase_auth_admin;
revoke all on function davis_private.before_user_created(jsonb) from public,anon,authenticated,service_role;
grant execute on function davis_private.before_user_created(jsonb) to supabase_auth_admin;
revoke all on function public.pilot_admission_status() from public,anon,authenticated,service_role;
grant execute on function public.pilot_admission_status() to authenticated;
commit;
