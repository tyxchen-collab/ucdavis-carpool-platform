# Davis Carpool

**Find students going the same way. Coordinate the trip together.**

As an international student at UC Davis, I found that getting from Davis to airports
such as SFO could be expensive and difficult to coordinate. I wanted a simple way
to find other students with similar travel plans, agree on timing and luggage, and
arrange a ride together. Davis Carpool helps people find companions; it does not
provide transportation, book rides or handle payments.

This is my personal engineering project, built with AI assistance. The interface
is primarily in Chinese. It is not an official UC Davis service or a public launch.
The acceptance evidence below comes from a real local integration environment with
clearly labelled demonstration data, not real customer activity or active-user metrics.

## What works

- Email-confirmed UC Davis accounts with server-enforced pilot invitations.
- Trip publication with validation, preview and explicit confirmation.
- Route-text and departure-date filtering, California-time display and trip history.
- Whole-party requests, organizer approval/rejection, withdrawal and capacity updates.
- Trip-specific group chat for eligible organizers and approved applicants, with
  manual refresh, pagination, reporting and recovery after uncertain sends.
- Private moderator authorization, cancellation/revocation and bounded retention rules.

**Live search does not offer matching scores.** There are no payments, general direct
messages, attachments, read receipts, typing indicators or real-time subscriptions.
All feature flags default to OFF in the supplied configuration.

## How I Work with AI

I first discussed my idea with ChatGPT and explained what I wanted to achieve.
ChatGPT asked me questions to help refine my requirements. I then used ChatGPT to
create structured technical prompts for Codex. Codex helped me implement the website,
while I was responsible for defining the goals, reviewing the results, checking the
data, and testing the features.

For example, I worked through whole-party capacity rules, stale account/session
responses, uncertain message sends, and the difference between UI checks and database
authorization. I used isolated integration tests and real browser flows to check the
results rather than treating generated code or a successful build as proof of safety.
I do not claim that I wrote every line independently or that AI review is a security
certification. [Architecture and boundaries](docs/ARCHITECTURE.md).

## Stack and architecture

Next.js 16 App Router · React 19 · TypeScript 7 · Tailwind CSS 4 · Supabase Auth/PostgreSQL.

```text
React components → authenticated Server Actions → session-bound adapters
                 → PostgreSQL RPCs, constraints, grants and RLS
```

Authorization is enforced on the server and in the database, not just by hidden
buttons. Trip-first locking protects capacity decisions. Conversation membership is
derived from ownership and approved participation. Room-scoped speaker labels avoid
exposing private identities. Durable submission IDs and read-only reconciliation
prevent automatic mutation retries. All eleven canonical migrations are included;
no user database, credentials or private infrastructure configuration is supplied.

## Run and test

Use Node.js 24+ and npm. From a fresh checkout without private .env files:

```sh
npm ci
npm test
npm run typecheck
npm run build:offline
```

These check commands disable features and block network access. To view the actual
application with features disabled, copy `.env.example` to `.env.local`, then run
`npm run dev -- --hostname 127.0.0.1` and open http://127.0.0.1:3000.
Full login/write workflows require your own correctly configured local Supabase,
email confirmation and administrator-managed invitations; the fresh checkout will
not invent working accounts or silently connect to the author's environment.
[Detailed setup and synthetic preview](docs/LOCAL_DEVELOPMENT.md).

## Validation

Verified in this portfolio checkout with Node.js 26.13.0:

| Check | Result |
|---|---|
| Offline Node tests (including mounted React tests) | 342/342 passed, none skipped |
| TypeScript and generated route types | Passed |
| Network-guarded Webpack production build | Passed |
| Runtime source / canonical migration integrity | 78 source files / 11 migrations unchanged |

Offline tests cover rendered components, requests and approvals, state isolation,
authorization adapters, message validation, outbox expiry and no automatic resend.
TypeScript and a network-guarded Webpack build are checked separately.

In the real local demonstration, a two-person request was approved and remaining
capacity changed from 2 to 0. Organizer and passenger exchanged two demo messages.
Anonymous room access, passenger owner-management access and direct message-table
reads were denied. This is scoped local acceptance, not proof of production readiness.
[Exact evidence scope and limitations](docs/VALIDATION.md).

## Screenshots

Actual locally running application, **demonstration data only**. Images are cropped
for readability; no states, message text or counts were generated or retouched.

### Homepage

![Homepage showing the airport trip search](docs/screenshots/home.png)

The starting point for students planning the same journey.

### Preview before publication

![Trip preview with a separate final confirmation](docs/screenshots/publish.png)

The Davis → SFO plan is reviewed before any publication is saved.

### Search results

![Route and date filters returning a published trip](docs/screenshots/search.png)

Real stored trip discovery by route text and date, without a matching score.

### Organizer approval

![A pending two-person request with approval and rejection controls](docs/screenshots/approval.png)

The organizer decides on the whole party; a pending request does not reserve capacity.

### Capacity after approval

![Approved party of two with zero remaining capacity](docs/screenshots/capacity.png)

Database-backed approval changes available capacity from two places to zero.

### Trip group conversation

![Two labelled demonstration messages in the trip room](docs/screenshots/conversation.png)

Approved members coordinate timing and luggage without exposing email addresses.

## Current limits and next steps

- No public deployment or production activation is claimed. Hosting, email delivery,
  moderation operations and production-specific acceptance remain release prerequisites.
- Manual refresh is intentional for the first version; search uses text containment.
- Some legacy availability notices remain. Historical scoring modules are isolated
  prototype experiments, not features of the current live trip routes.
- Seven-day browser outbox cleanup cannot erase a closed or suspended browser remotely.
  Ordinary conversation retention is seven days; resolved evidence has a 90-day policy
  and unresolved evidence remains held. No cleanup schedule is activated by this repo.
- Next steps are a small owner-approved student pilot, production smoke checks and
  feedback on reliability and clarity, rather than adding a large social platform.
