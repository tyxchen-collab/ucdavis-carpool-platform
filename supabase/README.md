# Database source

The eleven ordered files in migrations/ are the canonical schema through Phase
4.4B. Their exact hashes are in ../docs/PUBLIC_SOURCE_MANIFEST.json. They require
a compatible real Supabase PostgreSQL 17/Auth environment, trusted migration role,
provider roles and the Auth schema; a simplified Auth shim is not equivalent.

Tables and RPCs cover trips, private applications, room messages, reports,
moderation and retention. The private schema must not be exposed through the Data
API. RLS, restricted grants, fixed search paths and trip-first locks are essential.
The final hardening migration checks provider privilege assumptions and fails closed
on incompatible global/inherited grants. Do not bypass its checks to make setup pass.

No database contents, credentials, accounts or working Docker deployment are included.
Never run these files against an existing/shared database merely to view the UI.
Full setup needs a fresh disposable Supabase environment, explicit migration approval,
email-confirmation and before-user-created hook configuration, and administrator-managed
pilot invitations. No automatic migration, signup-hook activation or retention job runs
when you install, test or build the website.

The SQL suites and PostgreSQL isolation specifications in tests/ contain synthetic
fixtures. They are retained as executable specifications, not run by npm test. Their
execution needs real Supabase Auth, PostgreSQL 17 isolation-test tooling and a separate
authorized disposable environment. No database tests were rerun for this portfolio.
See [local development](../docs/LOCAL_DEVELOPMENT.md) and
[validation](../docs/VALIDATION.md) for scope and limits.
