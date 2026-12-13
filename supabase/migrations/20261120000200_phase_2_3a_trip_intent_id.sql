-- Phase 2.3A: PREPARED ONLY. Do not apply until separately approved.
-- Existing primary-key uniqueness supplies publication-intent idempotency.
-- Ownership, verification, status defaults, immutable identity, and all RLS stay intact.
begin;
grant insert (id) on table public.trips to authenticated;
commit;
