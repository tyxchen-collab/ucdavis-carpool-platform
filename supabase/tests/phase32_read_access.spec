# PREPARED / NOT EXECUTED. No fixture state is assumed from other specs.
setup { SELECT phase32_tests.setup(); SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','read fixture'); }
teardown { SELECT phase32_tests.teardown(); }
session "reader"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "rc_begin" { BEGIN ISOLATION LEVEL READ COMMITTED; }
step "ro_begin" { BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY; }
step "rr_begin" { BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; }
step "serial_begin" { BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY; }
step "read_ok" { SELECT phase32_tests.check_read_access(); }
step "isolation_denied" { SELECT phase32_tests.check_isolation_rejected(); }
step "withdrawn" { SELECT phase32_tests.check_read_access('withdrawn'); }
step "cancelled" { SELECT phase32_tests.check_read_access('cancelled'); }
step "ineligible" { SELECT phase32_tests.check_read_access('ineligible'); }
step "read_commit" { COMMIT; }
step "read_rollback" { ROLLBACK; }
session "revoker"
setup { SET statement_timeout='15s'; SET lock_timeout='3s'; }
step "withdraw" { BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',true); SELECT public.withdraw_trip_request('c3200000-0000-4000-8000-000000000001','b3200000-0000-4000-8000-000000000001'); COMMIT; }
step "cancel" { BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000001',true); UPDATE public.trips SET status='cancelled' WHERE id='c3200000-0000-4000-8000-000000000001'; COMMIT; }
step "ban" { BEGIN; UPDATE auth.users SET banned_until=clock_timestamp()+interval '1 day' WHERE id='a3200000-0000-4000-8000-000000000002'; COMMIT; }
permutation "rc_begin" "read_ok" "read_commit"
permutation "ro_begin" "read_ok" "read_commit"
permutation "rr_begin" "isolation_denied" "read_rollback"
permutation "serial_begin" "isolation_denied" "read_rollback"
permutation "ro_begin" "read_ok" "withdraw" "withdrawn" "read_commit"
permutation "ro_begin" "read_ok" "cancel" "cancelled" "read_commit"
permutation "ro_begin" "read_ok" "ban" "ineligible" "read_commit"
