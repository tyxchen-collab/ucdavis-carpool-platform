# PREPARED / NOT EXECUTED. Every RPC outcome and winning stored body is asserted.
setup { SELECT phase32_tests.setup(); }
teardown { SELECT phase32_tests.teardown(); }
session "sender"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "s_begin" { BEGIN; }
step "s_ok" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','race body') AS r) SELECT phase32_tests.check_test(r->>'status'='ok' and r->'receipt'->'message'->>'body'='race body','s_ok exact outcome') FROM result; }
step "s_rejected" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','race body') AS r) SELECT phase32_tests.check_test(r->>'status'='rejected' and r->>'reason'='invalid' and not (r ? 'receipt'),'s_rejected exact outcome') FROM result; }
step "s_commit" { COMMIT; }
session "other"
setup { SET ROLE authenticated; SET statement_timeout='15s'; SET lock_timeout='3s'; SELECT set_config('request.jwt.claim.sub','a3200000-0000-4000-8000-000000000002',false); }
step "o_begin" { BEGIN; }
step "o_ok" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','conflicting body') AS r) SELECT phase32_tests.check_test(r->>'status'='ok' and r->'receipt'->'message'->>'body'='conflicting body','o_ok exact outcome') FROM result; }
step "o_rejected" { WITH result AS MATERIALIZED (SELECT public.send_trip_message('c3200000-0000-4000-8000-000000000001','d3200000-0000-4000-8000-000000000001','conflicting body') AS r) SELECT phase32_tests.check_test(r->>'status'='rejected' and r->>'reason'='invalid' and not (r ? 'receipt'),'o_rejected exact outcome') FROM result; }
step "o_commit" { COMMIT; }
session "observer"
step "s_stored" { SELECT phase32_tests.check_test((SELECT count(*)=1 AND bool_and(body='race body' AND submission_id='d3200000-0000-4000-8000-000000000001' AND sender_id='a3200000-0000-4000-8000-000000000002' AND trip_id='c3200000-0000-4000-8000-000000000001') FROM public.trip_messages),'exactly one authoritative s winner retained'); }
step "o_stored" { SELECT phase32_tests.check_test((SELECT count(*)=1 AND bool_and(body='conflicting body' AND submission_id='d3200000-0000-4000-8000-000000000001' AND sender_id='a3200000-0000-4000-8000-000000000002' AND trip_id='c3200000-0000-4000-8000-000000000001') FROM public.trip_messages),'exactly one authoritative o winner retained'); }
permutation "s_begin" "s_ok" "o_begin" "o_rejected" "s_commit" "o_commit" "s_stored"
permutation "o_begin" "o_ok" "s_begin" "s_rejected" "o_commit" "s_commit" "o_stored"
