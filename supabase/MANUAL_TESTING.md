# Database testing boundary

Do not execute SQL in this repository against a production, shared, or existing
test database without separate authorization. Start with a fresh disposable real
Supabase PostgreSQL 17/Auth instance with independent credentials, storage and
loopback ports. Verify its identity before each migration or test sequence.

Review and apply all eleven migrations in filename order, one verified transaction
at a time. Stop on failure or uncertain outcomes; inspect read-only before any retry.
Keep before-user-created hook, email confirmation, admission and RLS enabled.
Use synthetic users only. The rollback security suites and seven phase32 isolation
specifications should verify actual RPC results and persisted state, not exit status
alone. Isolation tests can commit synthetic fixtures; they are not safe against
valuable data. Preserve original records and evidence holds. Never use db reset on
an existing environment. This document does not grant execution permission.
