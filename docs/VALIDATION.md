# Validation scope

The portfolio is based on the reviewed Phase 4.4B application and unchanged eleven
canonical migrations. Final offline results (Node.js 26.13.0): 342/342 Node tests passed, zero failures
and zero skipped; TypeScript and route generation exited 0; the network-guarded
Webpack production build exited 0. Dependencies were installed from the existing
cache with offline mode and install scripts disabled; no versions were upgraded.
Prepared SQL tests must not be counted as newly passed.

## Real local demonstration — December 13, 2026 (California time)

Actual signed-in browser sessions used an isolated local Supabase integration
environment. One explicitly labelled Davis campus → SFO demonstration trip was
published. A separate synthetic passenger requested two places; owner approval
changed remaining capacity from 2 to 0. Two labelled demonstration messages were
exchanged in the real room and read through manual refresh.

Before approval the passenger could not read the room. The passenger could not
open owner management. API checks denied anonymous room access (401), passenger
owner-list access (403) and direct message-table reads (403); approved summary
access succeeded (200). Database read-only checks confirmed the trip, approved
party and two messages. Opening then cancelling the withdrawal confirmation made
no withdrawal mutation. No new cancellation, uncertain-send injection or pagination
stress suite was run in that demonstration.

This was local demonstration data, not real customer activity or production
acceptance. Existing other-record counts stayed unchanged; this is not a fresh
comprehensive database fingerprint comparison. No live database is accessed by
the portfolio's npm checks. Earlier database acceptance is historical evidence,
not a fresh SQL test result. The seven concurrency specifications are retained
for later explicitly authorized validation.

Screenshots are mechanical crops of actual browser captures. Only outside margins
and browser overlays were removed; message bodies, counts, controls and states
were not generated, rewritten or retouched. Some old availability copy remains
inconsistent with integration participation; private direct messaging is not offered.
No screen-reader or production-operations certification is claimed.

## Portfolio-only test corrections

The old mounted test expected a retained 30-day receipt-recovery control. Under
seven-day expiry an expired identifier is not accepted for receipt verification.
The updated regression directly checks the seven-day TTL and OUTBOX_EXPIRED,
then asserts a persistent visible warning, read-only history refresh, a disabled
composer/send button and zero send/verify dispatches. A second mounted case checks
that a marker just before seven days still offers read-only receipt verification.
Existing exact-boundary/sweep/lock regressions remain intact. During test preparation
an overly specific seven-day notice assertion failed: ordinary history loading uses
the persistent generic warning instead. No runtime was changed to satisfy the tests.

The home regression uses the public source manifest rather than private deployment
inventories: all source paths and hashes, all eleven migration hashes, and every
relative/local import must be accounted for. It continues rejecting production
imports of synthetic fixtures and test modules.
