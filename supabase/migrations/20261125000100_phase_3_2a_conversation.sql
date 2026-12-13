-- PREPARED / UNAPPLIED. Review and validate only in a NEW disposable environment.
-- Does not modify historical functions, policies, fixtures or migration history.
begin;
do $preflight$
begin
  if current_user <> 'postgres' or pg_catalog.current_setting('server_encoding') <> 'UTF8' then
    raise exception 'Conversation migration prerequisites unavailable'; end if;
  if pg_catalog.to_regprocedure('davis_private.p24_eligible(uuid)') is null
    or pg_catalog.to_regprocedure('davis_private.p24_require_read_committed()') is null
    or pg_catalog.to_regprocedure('davis_private.p24_departure(date,time without time zone)') is null
    or pg_catalog.to_regprocedure('public.withdraw_trip_request(uuid,uuid)') is null then
    raise exception 'Reviewed participation foundation required'; end if;
  if not pg_catalog.has_table_privilege('postgres','auth.users','SELECT')
    or not pg_catalog.has_table_privilege('postgres','auth.users','UPDATE')
    or not (select r.rolsuper or r.rolbypassrls from pg_catalog.pg_roles r where r.rolname='postgres') then
    raise exception 'Required eligibility locking privileges unavailable'; end if;
  if exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='davis_private' and p.proname like 'p32_%') then
    raise exception 'Conversation objects already exist; do not overwrite'; end if;
end;
$preflight$;

create function davis_private.p32_body_valid(p_body text) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select case when p_body is null or pg_catalog.char_length(p_body) not between 1 and 1000 then false
    -- Explicit ECMAScript trim code points, paired with conversationTrimCodePoints
    -- in src/lib/conversation.ts. No locale-dependent whitespace classification.
    else exists (
      select 1 from pg_catalog.generate_series(1,pg_catalog.char_length(p_body)) w(n)
      where pg_catalog.ascii(pg_catalog.substr(p_body,w.n,1)) <> all(array[
        9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,
        8199,8200,8201,8202,8232,8233,8239,8287,12288,65279])) and not exists (
      select 1 from pg_catalog.generate_series(1,pg_catalog.char_length(p_body)) g(n)
      where (pg_catalog.ascii(pg_catalog.substr(p_body,g.n,1))<32
        and pg_catalog.ascii(pg_catalog.substr(p_body,g.n,1)) not in (9,10,13))
        or pg_catalog.ascii(pg_catalog.substr(p_body,g.n,1))=127) end;
$$;

create table public.trip_messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null,
  body text not null check (davis_private.p32_body_valid(body)),
  speaker_number integer not null check (speaker_number>=0), -- 0 = organizer; otherwise room-only label
  created_at timestamptz not null default pg_catalog.clock_timestamp() check (pg_catalog.isfinite(created_at)),
  moderation_state text not null default 'visible' check (moderation_state in ('visible','hidden')),
  moderated_at timestamptz,
  moderation_reason text check (moderation_reason in ('harassment','spam','privacy','other')),
  constraint trip_messages_moderation_consistent check (
    (moderation_state='visible' and moderated_at is null and moderation_reason is null)
    or (moderation_state='hidden' and moderated_at is not null and moderation_reason is not null)),
  constraint trip_messages_sender_submission unique(sender_id,submission_id),
  constraint trip_messages_identity_trip unique(id,trip_id)
);
create index trip_messages_visible_page on public.trip_messages(trip_id,created_at,id) where moderation_state='visible';
create index trip_messages_sender_rate on public.trip_messages(sender_id,created_at);
create index trip_messages_room_speaker on public.trip_messages(trip_id,sender_id);
create table public.trip_message_reports (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  message_id uuid not null,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('harassment','spam','privacy','other')),
  created_at timestamptz not null default pg_catalog.clock_timestamp() check (pg_catalog.isfinite(created_at)),
  resolution text not null default 'open' check (resolution in ('open','dismissed','actioned')),
  reviewed_at timestamptz,
  foreign key(message_id,trip_id) references public.trip_messages(id,trip_id) on delete cascade,
  unique(reporter_id,message_id),
  check ((resolution='open' and reviewed_at is null) or (resolution<>'open' and reviewed_at is not null))
);
create index trip_message_reports_rate on public.trip_message_reports(reporter_id,created_at);
create index trip_message_reports_queue on public.trip_message_reports(created_at,id) where resolution='open';
alter table public.trip_messages enable row level security;
alter table public.trip_messages force row level security;
alter table public.trip_message_reports enable row level security;
alter table public.trip_message_reports force row level security;
-- Projection RPCs are the ONLY client interface. Even authorized room members
-- receive no raw table rows (sender IDs / submission IDs / reporter IDs).
create policy trip_messages_no_client_access on public.trip_messages as restrictive for all to anon,authenticated using(false) with check(false);
create policy trip_reports_no_client_access on public.trip_message_reports as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on public.trip_messages,public.trip_message_reports from public,anon,authenticated,service_role;

create function davis_private.p32_iso(p_value timestamptz) returns text
language sql stable security invoker set search_path = '' as $$
  select pg_catalog.to_char(p_value at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
$$;
-- STABLE reads use one statement snapshot. VOLATILE mutators call this in a new
-- SQL statement AFTER locks, obtaining the fresh READ COMMITTED snapshot.
create function davis_private.p32_access(p_trip uuid,p_caller uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_trip public.trips%rowtype; v_status text; v_departure timestamptz;
begin
  -- Shared gate covers every public read (including newer refresh) and mutator.
  -- READ ONLY + READ COMMITTED is supported; fixed snapshots fail before access.
  perform davis_private.p24_require_read_committed();
  if p_caller is null or not davis_private.p24_eligible(p_caller) then
    return pg_catalog.jsonb_build_object('status','revoked','reason','ineligible'); end if;
  select t.* into v_trip from public.trips t where t.id=p_trip;
  if not found then return pg_catalog.jsonb_build_object('status','unavailable','reason','unavailable'); end if;
  if v_trip.owner_id<>p_caller then
    select p.status into v_status from public.trip_participants p where p.trip_id=p_trip and p.user_id=p_caller;
    if v_status='withdrawn' then return pg_catalog.jsonb_build_object('status','revoked','reason','withdrawn'); end if;
    if v_status is distinct from 'approved' then return pg_catalog.jsonb_build_object('status','unavailable','reason','unavailable'); end if;
  end if;
  if v_trip.status='cancelled' then return pg_catalog.jsonb_build_object('status','revoked','reason','cancelled'); end if;
  v_departure:=davis_private.p24_departure(v_trip.departure_date,v_trip.departure_time);
  if v_departure is null or extract(year from v_departure+interval '24 hours')>9999 then return pg_catalog.jsonb_build_object('status','unavailable','reason','unavailable'); end if;
  if pg_catalog.clock_timestamp()>=v_departure+interval '24 hours' then
    return pg_catalog.jsonb_build_object('status','revoked','reason','expired'); end if;
  return null;
end;
$$;
create function davis_private.p32_summary(p_trip uuid,p_caller uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('roomId',t.id,'tripTitle',pg_catalog.left(t.origin||' → '||t.destination,240),
    'departureAt',davis_private.p32_iso(davis_private.p24_departure(t.departure_date,t.departure_time)),
    'accessExpiresAt',davis_private.p32_iso(davis_private.p24_departure(t.departure_date,t.departure_time)+interval '24 hours'),
    'role',case when t.owner_id=p_caller then 'organizer' else 'member' end,
    'speakerLabel',case when t.owner_id=p_caller then '发起人' else coalesce(
      (select '同行成员 '||m.speaker_number::text from public.trip_messages m where m.trip_id=p_trip and m.sender_id=p_caller order by m.created_at,m.id limit 1),'同行成员') end)
    from public.trips t where t.id=p_trip;
$$;
create function davis_private.p32_message(p_message public.trip_messages,p_caller uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object('id',(p_message).id,'roomId',(p_message).trip_id,'body',(p_message).body,
    'createdAt',davis_private.p32_iso((p_message).created_at),'mine',(p_message).sender_id=p_caller,
    'role',case when (p_message).speaker_number=0 then 'organizer' else 'member' end,
    'speakerLabel',case when (p_message).speaker_number=0 then '发起人' else '同行成员 '||(p_message).speaker_number::text end);
$$;
create function public.trip_conversation_summary(p_trip_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_denial jsonb; v_caller uuid:=auth.uid();
begin
  v_denial:=davis_private.p32_access(p_trip_id,v_caller); if v_denial is not null then return v_denial; end if;
  return pg_catalog.jsonb_build_object('status','ok','data',davis_private.p32_summary(p_trip_id,v_caller));
end;
$$;
create function public.trip_conversation_history(p_trip_id uuid,p_direction text default 'initial',
  p_cursor_created_at timestamptz default null,p_cursor_id uuid default null,p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_denial jsonb; v_caller uuid:=auth.uid(); v_items jsonb; v_more boolean; v_older jsonb:=null; v_newer jsonb:=null;
begin
  v_denial:=davis_private.p32_access(p_trip_id,v_caller); if v_denial is not null then return v_denial; end if;
  if p_direction is null or p_direction not in ('initial','older','newer') or p_limit is distinct from 30
    or (p_cursor_created_at is null)<>(p_cursor_id is null)
    or (p_cursor_created_at is not null and not pg_catalog.isfinite(p_cursor_created_at))
    or (p_direction='initial' and p_cursor_id is not null) or (p_direction='older' and p_cursor_id is null) then
    return pg_catalog.jsonb_build_object('status','error'); end if;
  with candidates as (
    select m.* from public.trip_messages m where m.trip_id=p_trip_id and m.moderation_state='visible'
      and (p_cursor_id is null or case when p_direction='older' then (m.created_at,m.id)<(p_cursor_created_at,p_cursor_id)
        else (m.created_at,m.id)>(p_cursor_created_at,p_cursor_id) end)
    order by case when p_direction='newer' then m.created_at end asc,
      case when p_direction='newer' then m.id end asc,
      case when p_direction<>'newer' then m.created_at end desc,
      case when p_direction<>'newer' then m.id end desc limit 31
  ), numbered as (
    select c.*,pg_catalog.row_number() over(order by case when p_direction='newer' then c.created_at end asc,
      case when p_direction='newer' then c.id end asc,case when p_direction<>'newer' then c.created_at end desc,
      case when p_direction<>'newer' then c.id end desc) as ordinal from candidates c
  )
  select coalesce(pg_catalog.jsonb_agg(davis_private.p32_message(m,v_caller) order by m.created_at,m.id)
      filter(where n.ordinal<=30),'[]'::jsonb),coalesce(pg_catalog.bool_or(n.ordinal>30),false)
    into v_items,v_more from numbered n join public.trip_messages m on m.id=n.id;
  if v_more then
    if p_direction='newer' then v_newer:=pg_catalog.jsonb_build_object('createdAt',v_items->-1->>'createdAt','id',v_items->-1->>'id');
    else v_older:=pg_catalog.jsonb_build_object('createdAt',v_items->0->>'createdAt','id',v_items->0->>'id'); end if;
  end if;
  return pg_catalog.jsonb_build_object('status','ok','data',pg_catalog.jsonb_build_object(
    'summary',davis_private.p32_summary(p_trip_id,v_caller),'items',v_items,'olderCursor',v_older,'newerCursor',v_newer));
end;
$$;

create function public.send_trip_message(p_trip_id uuid,p_submission_id uuid,p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare v_caller uuid:=auth.uid(); v_trip public.trips%rowtype; v_denial jsonb;
  v_message public.trip_messages%rowtype; v_number integer; v_created timestamptz; v_now timestamptz;
begin
  perform davis_private.p24_require_read_committed();
  if v_caller is null or not davis_private.p24_eligible(v_caller) then return pg_catalog.jsonb_build_object('status','revoked','reason','ineligible'); end if;
  if p_submission_id is null or not davis_private.p32_body_valid(p_body) then return pg_catalog.jsonb_build_object('status','rejected','reason','invalid'); end if;
  v_denial:=davis_private.p32_access(p_trip_id,v_caller); if v_denial is not null then return v_denial; end if;
  -- Lock order: trip -> caller auth row -> new message/unique key. The auth row
  -- serializes GLOBAL per-account rate limits and eligibility changes.
  select t.* into v_trip from public.trips t where t.id=p_trip_id for update;
  if not found then return pg_catalog.jsonb_build_object('status','unavailable','reason','unavailable'); end if;
  perform 1 from auth.users u where u.id=v_caller for update;
  select davis_private.p32_access(p_trip_id,v_caller) into v_denial;
  if v_denial is not null then return v_denial; end if;
  select m.* into v_message from public.trip_messages m where m.sender_id=v_caller and m.submission_id=p_submission_id;
  if found then
    if v_message.trip_id<>p_trip_id or v_message.body<>p_body then return pg_catalog.jsonb_build_object('status','rejected','reason','invalid'); end if;
    if v_message.moderation_state<>'visible' then return pg_catalog.jsonb_build_object('status','uncertain'); end if;
  else
    v_now:=pg_catalog.clock_timestamp();
    if (select count(*) from public.trip_messages m where m.sender_id=v_caller and m.created_at>v_now-interval '1 minute')>=10
      or (select count(*) from public.trip_messages m where m.sender_id=v_caller and m.created_at>v_now-interval '1 hour')>=100 then
      return pg_catalog.jsonb_build_object('status','rejected','reason','rate-limit'); end if;
    if v_trip.owner_id=v_caller then v_number:=0;
    else
      select m.speaker_number into v_number from public.trip_messages m where m.trip_id=p_trip_id and m.sender_id=v_caller order by m.created_at,m.id limit 1;
      if not found then select coalesce(max(m.speaker_number),0)+1 into v_number from public.trip_messages m where m.trip_id=p_trip_id; end if;
    end if;
    -- Preserve strict keyset order even if the host clock steps backwards.
    select greatest(v_now,coalesce(max(m.created_at)+interval '1 microsecond',v_now)) into v_created from public.trip_messages m where m.trip_id=p_trip_id;
    insert into public.trip_messages(trip_id,sender_id,submission_id,body,speaker_number,created_at)
      values(p_trip_id,v_caller,p_submission_id,p_body,v_number,v_created) returning * into v_message;
  end if;
  return pg_catalog.jsonb_build_object('status','ok','receipt',pg_catalog.jsonb_build_object(
    'roomId',p_trip_id,'submissionId',p_submission_id,'message',davis_private.p32_message(v_message,v_caller)));
end;
$$;
create function public.verify_trip_message_submission(p_trip_id uuid,p_submission_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_caller uuid:=auth.uid(); v_denial jsonb; v_message public.trip_messages%rowtype;
begin
  v_denial:=davis_private.p32_access(p_trip_id,v_caller); if v_denial is not null then return v_denial; end if;
  select m.* into v_message from public.trip_messages m where m.trip_id=p_trip_id and m.sender_id=v_caller
    and m.submission_id=p_submission_id and m.moderation_state='visible';
  -- SELECT-only, usable inside READ ONLY. Missing is UNKNOWN, never definitive
  -- absence: an original send could still be in flight or dispatched later.
  if not found then return pg_catalog.jsonb_build_object('status','error'); end if;
  return pg_catalog.jsonb_build_object('status','found','receipt',pg_catalog.jsonb_build_object(
    'roomId',p_trip_id,'submissionId',p_submission_id,'message',davis_private.p32_message(v_message,v_caller)));
end;
$$;
create function public.report_trip_message(p_trip_id uuid,p_message_id uuid,p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare v_caller uuid:=auth.uid(); v_denial jsonb; v_report_id uuid;
begin
  perform davis_private.p24_require_read_committed();
  if v_caller is null or not davis_private.p24_eligible(v_caller) then return pg_catalog.jsonb_build_object('status','revoked','reason','ineligible'); end if;
  if p_reason is null or p_reason not in ('harassment','spam','privacy','other') then return pg_catalog.jsonb_build_object('status','error'); end if;
  v_denial:=davis_private.p32_access(p_trip_id,v_caller); if v_denial is not null then return v_denial; end if;
  perform 1 from public.trips t where t.id=p_trip_id for update;
  if not found then return pg_catalog.jsonb_build_object('status','unavailable','reason','unavailable'); end if;
  perform 1 from auth.users u where u.id=v_caller for update;
  select davis_private.p32_access(p_trip_id,v_caller) into v_denial;
  if v_denial is not null then return v_denial; end if;
  if not exists(select 1 from public.trip_messages m where m.trip_id=p_trip_id and m.id=p_message_id and m.sender_id<>v_caller and m.moderation_state='visible') then
    return pg_catalog.jsonb_build_object('status','error'); end if;
  select r.id into v_report_id from public.trip_message_reports r where r.reporter_id=v_caller and r.message_id=p_message_id;
  if not found then
    if (select count(*) from public.trip_message_reports r where r.reporter_id=v_caller and r.created_at>pg_catalog.clock_timestamp()-interval '1 hour')>=20 then
      return pg_catalog.jsonb_build_object('status','error'); end if;
    insert into public.trip_message_reports(trip_id,message_id,reporter_id,reason) values(p_trip_id,p_message_id,v_caller,p_reason) returning id into v_report_id;
  end if;
  return pg_catalog.jsonb_build_object('status','ok','reportId',v_report_id);
end;
$$;

-- Prepared moderation capability ONLY for existing postgres administration.
-- No new role or organizer/client/service-role privilege is granted.
create function davis_private.p32_moderate_message(p_trip uuid,p_message uuid,p_hide boolean,p_reason text) returns void
language plpgsql volatile security invoker set search_path = '' set lock_timeout = '3s' as $$
begin
  if current_user<>'postgres' then raise exception 'Moderation unavailable' using errcode='42501'; end if;
  perform davis_private.p24_require_read_committed();
  if p_hide is null or (p_hide and (p_reason is null or p_reason not in ('harassment','spam','privacy','other'))) then raise exception 'Invalid moderation' using errcode='22023'; end if;
  perform 1 from public.trips t where t.id=p_trip for update;
  update public.trip_messages m set moderation_state=case when p_hide then 'hidden' else 'visible' end,
    moderated_at=case when p_hide then pg_catalog.clock_timestamp() else null end,
    moderation_reason=case when p_hide then p_reason else null end where m.id=p_message and m.trip_id=p_trip;
  if not found then raise exception 'Moderation unavailable' using errcode='42501'; end if;
end;
$$;
create function davis_private.p32_resolve_report(p_trip uuid,p_report uuid,p_resolution text) returns void
language plpgsql volatile security invoker set search_path = '' set lock_timeout = '3s' as $$
begin
  if current_user<>'postgres' then raise exception 'Moderation unavailable' using errcode='42501'; end if;
  perform davis_private.p24_require_read_committed();
  if p_resolution is null or p_resolution not in ('dismissed','actioned') then raise exception 'Invalid moderation' using errcode='22023'; end if;
  perform 1 from public.trips t where t.id=p_trip for update;
  update public.trip_message_reports r set resolution=p_resolution,reviewed_at=pg_catalog.clock_timestamp() where r.id=p_report and r.trip_id=p_trip;
  if not found then raise exception 'Moderation unavailable' using errcode='42501'; end if;
end;
$$;

revoke all on function davis_private.p32_body_valid(text),davis_private.p32_iso(timestamptz),
  davis_private.p32_access(uuid,uuid),davis_private.p32_summary(uuid,uuid),
  davis_private.p32_message(public.trip_messages,uuid),davis_private.p32_moderate_message(uuid,uuid,boolean,text),
  davis_private.p32_resolve_report(uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.trip_conversation_summary(uuid),public.trip_conversation_history(uuid,text,timestamptz,uuid,integer),
  public.send_trip_message(uuid,uuid,text),public.verify_trip_message_submission(uuid,uuid),
  public.report_trip_message(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.trip_conversation_summary(uuid),public.trip_conversation_history(uuid,text,timestamptz,uuid,integer),
  public.send_trip_message(uuid,uuid,text),public.verify_trip_message_submission(uuid,uuid),
  public.report_trip_message(uuid,uuid,text) to authenticated;
do $permissions$
declare v_role text; v_table text; v_function text;
begin
  foreach v_role in array array['anon','authenticated','service_role'] loop
    foreach v_table in array array['public.trip_messages','public.trip_message_reports'] loop
      if pg_catalog.has_table_privilege(v_role,v_table,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'Unexpected conversation table privileges'; end if;
    end loop;
  end loop;
  foreach v_function in array array['public.trip_conversation_summary(uuid)',
    'public.trip_conversation_history(uuid,text,timestamptz,uuid,integer)','public.send_trip_message(uuid,uuid,text)',
    'public.verify_trip_message_submission(uuid,uuid)','public.report_trip_message(uuid,uuid,text)'] loop
    if pg_catalog.has_function_privilege('anon',v_function,'EXECUTE')
      or pg_catalog.has_function_privilege('service_role',v_function,'EXECUTE') then
      raise exception 'Unexpected inherited conversation RPC privileges'; end if;
  end loop;
  foreach v_function in array array['davis_private.p32_body_valid(text)','davis_private.p32_iso(timestamptz)',
    'davis_private.p32_access(uuid,uuid)','davis_private.p32_summary(uuid,uuid)',
    'davis_private.p32_message(public.trip_messages,uuid)','davis_private.p32_moderate_message(uuid,uuid,boolean,text)',
    'davis_private.p32_resolve_report(uuid,uuid,text)'] loop
    foreach v_role in array array['anon','authenticated','service_role'] loop
      if pg_catalog.has_function_privilege(v_role,v_function,'EXECUTE') then
        raise exception 'Unexpected private conversation helper privileges'; end if;
    end loop;
  end loop;
end;
$permissions$;
comment on table public.trip_messages is 'Phase 3.2A prepared only. No retention job. Proposed retention: 30 days after departure/cancellation, pending operational approval.';
comment on table public.trip_message_reports is 'Private moderation queue. No organizer administration. Retention and moderator operations require separate release policy.';
commit;
