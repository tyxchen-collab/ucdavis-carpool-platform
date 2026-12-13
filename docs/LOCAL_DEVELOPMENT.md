# Local development

## Requirements

Use Node.js 24 or newer and npm. Versions are pinned by package-lock.json.
This portfolio checkout contains no credentials or existing database contents.

## Offline checks (no database required)

```sh
npm ci
npm test
npm run typecheck
npm run build:offline
```

Run these **before** creating private .env files. The small offline launcher rejects
such files, removes inherited service/hosting configuration, disables all features
and uses the existing transport guard to block network/database connections.
Typecheck generates Next.js types when needed. Webpack is the verified build path.
Installation obtains dependencies; test/typecheck/build are offline. To use an
already populated npm cache without network, use `npm ci --offline --ignore-scripts`.

## View the actual application with features disabled

```sh
# PowerShell: Copy-Item .env.example .env.local
cp .env.example .env.local
npm run dev -- --hostname 127.0.0.1
```

Open http://127.0.0.1:3000. Leave all flags false and the key empty. The homepage,
forms and unavailable/disabled states are visible. It does not invent trips or
provide working login without a backend. This disabled view is different from the
authenticated local integration demonstration in the screenshots.

For a richer **synthetic-only** UI preview, run
`node tests/browser-preview/server.mjs` and open http://127.0.0.1:4187/preview.
Its mocked services are outside production routes and cannot persist real data.

## Optional full local integration

This requires your own fresh, compatible real Supabase PostgreSQL 17/Auth instance;
no ready-made account, private Docker configuration or shared project is supplied.
Review supabase/README.md first. Explicitly approve the eleven migrations in order,
configure email confirmation and the before-user-created database hook, keep
davis_private outside exposed schemas, and use the private administrator-managed
pilot_admission allowlist. The owner must invite and activate the local pilot before
registration; never fake email-confirmed state, bypass admission or disable RLS.

The normal developer target is origin http://127.0.0.1:3000 and local API
http://127.0.0.1:54321. Use only that instance's browser-safe anon/publishable key.
Only after the backend checks pass should its operator explicitly enable the Auth,
admission, participation and conversation server flags in their own untracked local
configuration. Moderator assignment and retention scheduling are separate operations.
No production key, service-role key or database password belongs in browser config.
Local test-mail confirmation is not evidence of ownership of an external mailbox.

The special Integration Mode uses a separate approved origin/API pair; it is not a
general URL bypass and is not needed to browse this portfolio. No hosted deployment
or feature activation is part of this release. Offline checks refuse .env.local;
use another clean checkout for checks rather than exposing local credentials.

The supplied supabase/templates/confirmation.html shows the scoped local callback
format using provider template variables, not embedded credentials. Configure the
local Auth site URL and permitted redirect origin to your loopback application, and
review the existing /auth/confirm handler. The production-labelled template is source
only, not permission to create cloud resources or configure production email.
