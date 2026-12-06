# Cure Window code review

Cure Window takes a service failure notice through evidence review, an independent Customer decision and a deterministic service credit receipt. The hosted demo provisions synthetic accounts and uses its own worker path. Historical personal Outlook, Meta test WhatsApp and Claude checks ran separately. Hosted visitors do not invoke those services.

This review snapshot starts from acceptance checkpoint dfff80ce396b2bc9698ce6f039cf1129ba9ba4d2 and includes the three files updated for the subsequent hosted latency fix. The review history starts fresh.

## Run tests

Use Node 26. Run `npm ci`, `npm test`, `npm run typecheck` and `npm run build`. The test suite includes local PostgreSQL semantics via PGlite and provider fixtures.

## Run against a disposable Supabase project

Apply the SQL files in supabase/migrations in filename order to a new project. Copy the placeholder template .env.example to an ignored .env.local and supply the Supabase URL, anonymous key and server-only service role key. Keep MODEL_ENABLED=false and set APP_ORIGIN to the local URL. For one-click demo access set DEMO_ENABLED=true, DEMO_ONLY=true, and generate independent 32-byte hex values for DEMO_ENCRYPTION_KEY and DEMO_IP_KEY. Keep all provider secrets unset for demo use. Run `npm run dev` and open /studio/login. To exercise the separate operator worker with a synthetic local account, run `node --env-file=.env.local src/worker.ts`. Never point demo provisioning at a database with historical records.

Read docs/ARCHITECTURE.md and docs/API-CONTRACT.md for the architecture and API surfaces. The Graph integration is a CLI delta runner, not a hosted Outlook subscription. The environment template lists its configuration. The standalone worker uses SQL leases and fencing. The dedicated hosted demo also has a scheduled SQL worker and cleanup example under supabase/.
