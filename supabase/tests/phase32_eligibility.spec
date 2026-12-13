# PREPARED / NOT EXECUTED. Auth-row lock serialization, no live operation authorized.
setup { SELECT phase32_tests.setup(); }
teardown { SELECT phase32_tests.teardown(); }
session "sender"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "s_begin" { BEGIN; }
step "s_send" { SELECT send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','race body')->>'status'; }
step "s_commit" { COMMIT; }
step "denied" { SELECT phase32_tests.check_test(trip_conversation_summary('c3200000-0000-4000-8000-000000000001')->>'reason'='ineligible','eligibility revocation visible'); }
session "administrator"
setup { SET statement_timeout='15s'; SET lock_timeout='3s'; }
step "a_begin" { BEGIN; }
step "a_ban" { UPDATE auth.users SET banned_until=clock_timestamp()+interval '1 day' WHERE id='a3200000-0000-4000-8000-000000000002'; }
step "a_commit" { COMMIT; }
step "send_won" { SELECT phase32_tests.check_test((SELECT count(*)=1 FROM public.trip_messages),'send before ban'); }
step "ban_won" { SELECT phase32_tests.check_test((SELECT count(*)=0 FROM public.trip_messages),'ban before send'); }
permutation "s_begin" "s_send" "a_begin" "a_ban" "s_commit" "a_commit" "denied" "send_won"
permutation "a_begin" "a_ban" "s_begin" "s_send" "a_commit" "s_commit" "denied" "ban_won"
