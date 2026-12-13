-- Additive Phase 2.2 hook only. PREPARED, NOT APPLIED.
-- Does not alter Phase 2.1 tables, policies, data, or trigger functions.
begin;
create function davis_private.before_user_created(event jsonb)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
declare
  email text := lower(event->'user'->>'email');
begin
  -- Exact domain, no whitespace, no subdomains, no phone-only registrations.
  if email is null or char_length(email) > 254
     or email !~ '^[^@[:space:]]+@ucdavis[.]edu$' then
    return jsonb_build_object('error',jsonb_build_object(
      'http_code',403,'message','仅支持 UC Davis 邮箱注册。'));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function davis_private.before_user_created(jsonb) from public, anon, authenticated, service_role;
grant usage on schema davis_private to supabase_auth_admin;
grant execute on function davis_private.before_user_created(jsonb) to supabase_auth_admin;
comment on function davis_private.before_user_created(jsonb) is 'Auth signup hook; exact UC Davis email domain only. Does not verify mailbox ownership.';
commit;
