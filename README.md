# Cure Window code review

Cure Window takes a service failure notice through evidence review, an independent Customer decision and a deterministic service credit receipt. The hosted demo provisions synthetic accounts and uses its own worker path. Historical personal Outlook, Meta test WhatsApp and Claude checks ran separately. Hosted visitors do not invoke those services.

This review snapshot starts from acceptance checkpoint dfff80ce396b2bc9698ce6f039cf1129ba9ba4d2 and includes the three files updated for the subsequent hosted latency fix. The review history starts fresh.

## Run tests

Use Node 26. Run `npm ci`, `npm test`, `npm run typecheck` and `npm run build`. The test suite includes local PostgreSQL semantics via PGlite and provider fixtures.

## Run against a disposable Supabase project

Apply the SQL files in supabase/migrations in filename order to a new project. Copy the placeholder template .env.example to an ignored .env.local and supply the Supabase URL, anonymous key and server-only service role key. Keep MODEL_ENABLED=false and set APP_ORIGIN to the local URL. For one-click demo access set DEMO_ENABLED=true, DEMO_ONLY=true, and generate independent 32-byte hex values for DEMO_ENCRYPTION_KEY and DEMO_IP_KEY. Keep all provider secrets unset for demo use. Run `npm run dev` and open /studio/login. To exercise the separate operator worker with a synthetic local account, run `node --env-file=.env.local src/worker.ts`. Never point demo provisioning at a database with historical records.

Read docs/ARCHITECTURE.md and docs/API-CONTRACT.md for the architecture and API surfaces. The Graph integration is a CLI delta runner, not a hosted Outlook subscription. The environment template lists its configuration. The standalone worker uses SQL leases and fencing. The dedicated hosted demo also has a scheduled SQL worker and cleanup example under supabase/.

## Suggested review path

1. [Outlook runner](src/graph-sync.ts) resolves the folder, acquires local ownership, and advances the checkpoint using a temp file and rename only after the page returns success.
2. [Graph page handling](src/graph.ts#L20) validates the continuation, requests immutable IDs, and keys intake by mailbox namespace and message ID. [Core SQL](supabase/migrations/202612040001_core.sql#L5) enforces uniqueness on account and source.
3. [Operator worker](src/worker.ts) and [core SQL](supabase/migrations/202612040001_core.sql) show lease recovery and fenced completion. The same migration defines RLS, scoped commands, exact revision validation and atomic receipt creation.
4. [Graph retry and replay tests](test/graph-retry.test.mjs), [API fixtures](test/api.test.mjs), [database workflow tests](test/core.test.mjs), and [demo isolation tests](test/demo.test.mjs) cover the main failure boundaries.
5. [Agent](src/agent.ts) and [grounding tests](test/grounding.test.mjs) show validation of source references before human review.
6. [Architecture](docs/ARCHITECTURE.md), [production Outlook extension design](docs/OUTLOOK-RECOVERY.md), [existing project instructions](AGENTS.md), and [newly formalized skill](skills/reliable-business-systems/SKILL.md) explain the boundaries.

Public synthetic demo: https://cure-window-demo.vercel.app. The application uses Next.js, React, TypeScript, Supabase Auth and PostgreSQL. Routes are in app/api, application logic in src, screens in src/ui, SQL in supabase/migrations and tests in test.

The review sprint adds bounded Outlook delta-page throttle retries, new fixtures, CI and a presentation-only receipt extraction. The hosted build and historical provider checks predate these review changes. The Outlook runner still uses a private checkpoint file and exclusive host-local lock. Recovery of a stale lock requires an operator to stop or independently verify the absence of every owning process before removing it. A shared-volume or multi-host scheduler requires a new ownership design.

[CI](.github/workflows/ci.yml) runs the full npm application test suite, including embedded PGlite, plus TypeScript and the production build. The standalone native Supabase, PostgreSQL concurrency and browser harnesses under test require a separately configured disposable infrastructure and browser. See their environment guards. The Graph fixtures do not call Microsoft.
