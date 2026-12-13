-- Additive release operations. No moderator assignments or cleanup schedules.
begin;
do $$ begin
  if current_user <> 'postgres' or to_regprocedure('davis_private.p32_moderate_message(uuid,uuid,boolean,text)') is null then
    raise exception 'Reviewed conversation foundation required';
  end if;
end $$;

create table davis_private.conversation_moderators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  assigned_at timestamptz not null default clock_timestamp()
);
create table davis_private.moderation_audit (
  operation_id uuid primary key,
  actor_id uuid references auth.users(id) on delete set null,
  report_id uuid not null,
  trip_id uuid not null,
  message_id uuid not null,
  action text not null check (action in ('hide','dismiss')),
  reason text not null check (reason in ('harassment','spam','privacy','other')),
  acted_at timestamptz not null default clock_timestamp()
);
create index moderation_audit_trip_time on davis_private.moderation_audit(trip_id,acted_at);
create table davis_private.retention_audit (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  deleted_messages integer not null check(deleted_messages>=0),
  deleted_audits integer not null check(deleted_audits>=0),
  applied_at timestamptz not null default clock_timestamp()
);
alter table davis_private.conversation_moderators enable row level security;
alter table davis_private.conversation_moderators force row level security;
alter table davis_private.moderation_audit enable row level security;
alter table davis_private.moderation_audit force row level security;
alter table davis_private.retention_audit enable row level security;
alter table davis_private.retention_audit force row level security;
revoke all on davis_private.conversation_moderators,davis_private.moderation_audit,davis_private.retention_audit from public,anon,authenticated,service_role;

create function davis_private.p34_require_moderator() returns void
language plpgsql stable security invoker set search_path='' as $$
begin
  perform davis_private.p24_require_read_committed();
  if auth.uid() is null or not davis_private.p24_eligible(auth.uid()) or not exists(
    select 1 from davis_private.conversation_moderators where user_id=auth.uid() and enabled
  ) then raise exception 'Moderation unavailable' using errcode='42501'; end if;
end $$;

create function public.moderation_report_queue(p_before_created_at timestamptz default null,p_before_id uuid default null,p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_rows jsonb; v_next jsonb;
begin
  perform davis_private.p34_require_moderator();
  if p_limit is distinct from 20 or (p_before_created_at is null)<>(p_before_id is null)
    or (p_before_created_at is not null and not isfinite(p_before_created_at)) then
    raise exception 'Invalid review page' using errcode='22023'; end if;
  with rows as (
    select r.*,m.body,m.moderation_state,t.origin,t.destination from public.trip_message_reports r
    join public.trip_messages m on m.id=r.message_id join public.trips t on t.id=r.trip_id
    where p_before_id is null or (r.created_at,r.id)<(p_before_created_at,p_before_id)
    order by r.created_at desc,r.id desc limit 21
  ), numbered as (select *,row_number() over(order by created_at desc,id desc) as n from rows)
  select coalesce(jsonb_agg(jsonb_build_object('reportId',id,'tripId',trip_id,'messageId',message_id,
    'tripTitle',origin||' → '||destination,'body',body,'moderationState',moderation_state,
    'reason',reason,'resolution',resolution,'createdAt',davis_private.p32_iso(created_at))) filter(where n<=20),'[]'::jsonb),
    case when max(n)>20 then jsonb_build_object('createdAt',davis_private.p32_iso(max(created_at) filter(where n=20)),
      'id',(array_agg(id order by n) filter(where n=20))[1]) else null end into v_rows,v_next from numbered;
  return jsonb_build_object('status','ok','items',v_rows,'nextCursor',v_next);
end $$;

create function public.moderation_operation(p_operation_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v davis_private.moderation_audit%rowtype;
begin
  perform davis_private.p34_require_moderator();
  select * into v from davis_private.moderation_audit where operation_id=p_operation_id and actor_id=auth.uid();
  if not found then return jsonb_build_object('status','unknown'); end if;
  return jsonb_build_object('status','ok','operationId',v.operation_id,'reportId',v.report_id,'action',v.action,
    'resolution',case when v.action='hide' then 'actioned' else 'dismissed' end,'actedAt',davis_private.p32_iso(v.acted_at));
end $$;

create function public.resolve_message_report(p_report_id uuid,p_action text,p_operation_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' set lock_timeout='3s' as $$
declare r public.trip_message_reports%rowtype; a davis_private.moderation_audit%rowtype; v_trip uuid; v_actor uuid:=auth.uid();
begin
  perform davis_private.p34_require_moderator();
  if p_action is null or p_action not in ('hide','dismiss') or p_operation_id is null then
    raise exception 'Invalid moderation action' using errcode='22023'; end if;
  select * into a from davis_private.moderation_audit where operation_id=p_operation_id;
  if found then
    if a.actor_id is distinct from v_actor or a.report_id<>p_report_id or a.action<>p_action then
      raise exception 'Conflicting moderation operation' using errcode='22023'; end if;
    return public.moderation_operation(p_operation_id);
  end if;
  select trip_id into v_trip from public.trip_message_reports where id=p_report_id;
  if not found then raise exception 'Moderation unavailable' using errcode='42501'; end if;
  -- Compatible with sending/withdrawal: trip first, then caller Auth row.
  perform 1 from public.trips where id=v_trip for update;
  perform 1 from auth.users where id=v_actor for share;
  perform 1 from davis_private.conversation_moderators where user_id=v_actor and enabled for share;
  if not found then raise exception 'Moderation unavailable' using errcode='42501'; end if;
  perform davis_private.p34_require_moderator();
  -- Recheck after serialization: an identical concurrent request may have committed.
  select * into a from davis_private.moderation_audit where operation_id=p_operation_id;
  if found then
    if a.actor_id is distinct from v_actor or a.report_id<>p_report_id or a.action<>p_action then
      raise exception 'Conflicting moderation operation' using errcode='22023'; end if;
    return public.moderation_operation(p_operation_id);
  end if;
  select * into r from public.trip_message_reports where id=p_report_id for update;
  if not found or r.resolution<>'open' then raise exception 'Report already resolved' using errcode='40001'; end if;
  if p_action='hide' then perform davis_private.p32_moderate_message(v_trip,r.message_id,true,r.reason); end if;
  perform davis_private.p32_resolve_report(v_trip,r.id,case when p_action='hide' then 'actioned' else 'dismissed' end);
  insert into davis_private.moderation_audit(operation_id,actor_id,report_id,trip_id,message_id,action,reason)
    values(p_operation_id,v_actor,r.id,v_trip,r.message_id,p_action,r.reason);
  return public.moderation_operation(p_operation_id);
end $$;

-- Proposed policy only: 30 days after departure or terminal cancellation.
-- Existing guard makes cancelled.updated_at the server-generated cancellation time.
create function davis_private.p34_retention_cutoff(p_trip public.trips) returns timestamptz
language sql stable security invoker set search_path='' as $$
  select case when p_trip.status='cancelled' then p_trip.updated_at
    else davis_private.p24_departure(p_trip.departure_date,p_trip.departure_time) end + interval '30 days'
$$;
create function davis_private.p34_retention_plan(p_trip_id uuid,p_as_of timestamptz default clock_timestamp()) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare t public.trips%rowtype; v_cutoff timestamptz; v_total integer; v_hold integer;
begin
  if current_user<>'postgres' then raise exception 'Retention unavailable' using errcode='42501'; end if;
  if p_as_of is null or not isfinite(p_as_of) then raise exception 'Invalid retention time'; end if;
  select * into t from public.trips where id=p_trip_id;
  if not found then raise exception 'Retention unavailable'; end if;
  v_cutoff:=davis_private.p34_retention_cutoff(t);
  select count(*),count(*) filter(where exists(select 1 from public.trip_message_reports r where r.message_id=m.id
    and (r.resolution='open' or r.reviewed_at>p_as_of-interval '90 days'))) into v_total,v_hold
    from public.trip_messages m where m.trip_id=t.id;
  return jsonb_build_object('due',p_as_of>=v_cutoff,'cutoff',davis_private.p32_iso(v_cutoff),'messages',v_total,'held',v_hold);
end $$;
create function davis_private.p34_apply_retention(p_trip_id uuid,p_policy_approved boolean default false,p_limit integer default 50) returns jsonb
language plpgsql volatile security invoker set search_path='' set lock_timeout='3s' as $$
declare t public.trips%rowtype; v_now timestamptz:=clock_timestamp(); v_messages integer:=0; v_audits integer:=0;
begin
  if current_user<>'postgres' or p_policy_approved is distinct from true then raise exception 'Retention policy approval required' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid retention limit'; end if;
  perform davis_private.p24_require_read_committed();
  select * into t from public.trips where id=p_trip_id for update;
  if not found then raise exception 'Retention unavailable'; end if;
  if v_now<davis_private.p34_retention_cutoff(t) then return jsonb_build_object('status','not-due','deleted',0,'auditsDeleted',0); end if;
  with eligible as (select m.id from public.trip_messages m where m.trip_id=t.id
    and not exists(select 1 from public.trip_message_reports r where r.message_id=m.id
      and (r.resolution='open' or r.reviewed_at>v_now-interval '90 days'))
    order by m.created_at,m.id limit p_limit for update)
  delete from public.trip_messages m using eligible e where m.id=e.id;
  get diagnostics v_messages=row_count;
  with eligible as (select a.operation_id from davis_private.moderation_audit a where a.trip_id=t.id
    and a.acted_at<=v_now-interval '90 days' and not exists(select 1 from public.trip_message_reports r where r.trip_id=t.id and r.resolution='open')
    order by a.acted_at,a.operation_id limit p_limit)
  delete from davis_private.moderation_audit a using eligible e where a.operation_id=e.operation_id;
  get diagnostics v_audits=row_count;
  insert into davis_private.retention_audit(trip_id,deleted_messages,deleted_audits) values(t.id,v_messages,v_audits);
  return jsonb_build_object('status','ok','deleted',v_messages,'auditsDeleted',v_audits);
end $$;

revoke all on function davis_private.p34_require_moderator(),davis_private.p34_retention_cutoff(public.trips),
  davis_private.p34_retention_plan(uuid,timestamptz),davis_private.p34_apply_retention(uuid,boolean,integer) from public,anon,authenticated,service_role;
revoke all on function public.moderation_report_queue(timestamptz,uuid,integer),public.moderation_operation(uuid),public.resolve_message_report(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.moderation_report_queue(timestamptz,uuid,integer),public.moderation_operation(uuid),public.resolve_message_report(uuid,text,uuid) to authenticated;
commit;
