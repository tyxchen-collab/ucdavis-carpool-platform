# PREPARED / NOT EXECUTED. Nine existing sends, two rooms, one account.
setup { SELECT phase32_tests.setup_rate_boundary(); }
teardown { SELECT phase32_tests.teardown(); }
session "a"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "a_begin" { BEGIN; }
step "a_ok" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','a rate winner') AS r) SELECT phase32_tests.check_test(r->>'status'='ok' and r->'receipt'->'message'->>'body'='a rate winner','a_ok exact rate outcome') FROM result; }
step "a_limited" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','a rate winner') AS r) SELECT phase32_tests.check_test(r->>'status'='rejected' and r->>'reason'='rate-limit' and not (r ? 'receipt'),'a_limited exact rate outcome') FROM result; }
step "a_commit" { COMMIT; }
session "b"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "b_begin" { BEGIN; }
step "b_ok" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000002','d3200000-0000-4000-8000-000000000002','b rate winner') AS r) SELECT phase32_tests.check_test(r->>'status'='ok' and r->'receipt'->'message'->>'body'='b rate winner','b_ok exact rate outcome') FROM result; }
step "b_limited" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000002','d3200000-0000-4000-8000-000000000002','b rate winner') AS r) SELECT phase32_tests.check_test(r->>'status'='rejected' and r->>'reason'='rate-limit' and not (r ? 'receipt'),'b_limited exact rate outcome') FROM result; }
step "b_commit" { COMMIT; }
session "observer"
step "a_stored" { SELECT phase32_tests.check_test((SELECT count(*)=10 AND count(*) FILTER (WHERE submission_id='d3200000-0000-4000-8000-000000000001' AND trip_id='c3200000-0000-4000-8000-000000000001' AND body='a rate winner')=1 AND count(*) FILTER (WHERE submission_id='d3200000-0000-4000-8000-000000000002')=0 AND count(*) FILTER (WHERE created_at>clock_timestamp()-interval '1 minute')=10 AND bool_and(sender_id='a3200000-0000-4000-8000-000000000002') FROM public.trip_messages),'global ten-message limit and exact a winner persisted'); }
step "b_stored" { SELECT phase32_tests.check_test((SELECT count(*)=10 AND count(*) FILTER (WHERE submission_id='d3200000-0000-4000-8000-000000000002' AND trip_id='c3200000-0000-4000-8000-000000000002' AND body='b rate winner')=1 AND count(*) FILTER (WHERE submission_id='d3200000-0000-4000-8000-000000000001')=0 AND count(*) FILTER (WHERE created_at>clock_timestamp()-interval '1 minute')=10 AND bool_and(sender_id='a3200000-0000-4000-8000-000000000002') FROM public.trip_messages),'global ten-message limit and exact b winner persisted'); }
# Both paths force Auth-row contention while each worker owns a DIFFERENT trip.
permutation "a_begin" "a_ok" "b_begin" "b_limited" "a_commit" "b_commit" "a_stored"
permutation "b_begin" "b_ok" "a_begin" "a_limited" "b_commit" "a_commit" "b_stored"
