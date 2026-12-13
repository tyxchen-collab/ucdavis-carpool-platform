# PREPARED / NOT EXECUTED. PostgreSQL isolationtester format; disposable only.
setup { SELECT phase32_tests.setup(); }
teardown { SELECT phase32_tests.teardown(); }
session "sender"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "s_begin" { BEGIN; }
step "s_send" { SELECT send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','race body')->>'status' AS send_status; }
step "s_commit" { COMMIT; }
session "other"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "o_begin" { BEGIN; }
step "o_action" { SELECT send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','race body')->>'status' AS duplicate_status; }
step "o_commit" { COMMIT; }
session "observer"
step "readonly_check" { BEGIN READ ONLY; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',true); SELECT phase32_tests.check_test(verify_trip_message_submission('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001')->>'status'='found','verification executes read only'); ROLLBACK; }
step "final_check" { SELECT phase32_tests.check_test((SELECT count(*)=1 FROM public.trip_messages WHERE trip_id='c3200000-0000-4000-8000-000000000001'),'one durable submission'); }
# First operation holds the trip lock; the other operation must visibly wait.
permutation "s_begin" "s_send" "o_begin" "o_action" "s_commit" "o_commit" "final_check" "readonly_check"
permutation "o_begin" "o_action" "s_begin" "s_send" "o_commit" "s_commit" "final_check" "readonly_check"
