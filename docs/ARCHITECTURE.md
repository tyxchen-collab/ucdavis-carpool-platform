# Architecture and boundaries

React UI → authenticated Next.js Server Actions → session-bound Supabase adapters
→ PostgreSQL RPCs, constraints, grants and row-level security.

- Auth verifies the current account and campus email; private invitation admission
  is rechecked server-side. A feature flag is not an authorization substitute.
- A trip has an organizer and whole-party requests. Approval locks the trip before
  the request and reserves the entire party size atomically. Pending requests do
  not consume capacity. No payments or transport booking occur.
- A room is identified by its trip. Only its eligible organizer and currently
  approved applicants can read/send. Companions do not get independent access.
  Withdrawal, cancellation and departure +24 hours revoke subsequent access.
- Read-committed read RPCs avoid fixed-snapshot authorization. Writes preserve
  compatible trip-first locks. Durable submission IDs reject conflicting reuse.
- Principal/generation-scoped controllers discard stale responses. Uncertain sends
  stay locked and use explicit read-only reconciliation, never automatic resends.
- Messages are plain text, bounded and rate-limited. Speaker labels are room-scoped;
  message responses do not expose private sender IDs or email addresses.
- Reporting and moderation use separate private authorization. Organizers are not
  moderators by default. Ordinary retention is seven days after departure/cancellation;
  resolved evidence has a 90-day policy and unresolved evidence remains held.
  Bounded database cleanup is prepared; no scheduler is enabled by this checkout.

Database-enforced authorization is separate from mocked UI tests. Retained SQL and
isolation tests need explicit disposable-environment execution. Static inspection
alone is not proof of runtime concurrency correctness or production security.

Historical MatchResults/SearchForm/TripCard/matching modules remain for isolated
prototype tests and preview provenance. They are not used by the live trip routes.
Current live search uses route-text containment and date filters, with no score.
