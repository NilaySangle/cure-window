# API contract

POST /api/command accepts application/json and a Supabase access JWT in the Authorization Bearer header. All commands require an action and reject unknown fields. IDs and idempotency keys are UUIDs. See the exported route source schema for exact limits. Success returns requestId and result. Failures return requestId and a safe error code. Statuses include 400 validation, 401 missing session, 403 denied, 409 stale or incompatible state, 413 oversized, 429 busy and 503 unavailable. Financial receipt amounts are integer pence.

| Action | Required fields after action | Actor and result |
|---|---|---|
| intake | account, site, source, noticeAt ISO UTC/offset, text | Manager, case ID and optional duplicate flag |
| read | caseId | Scoped role, case state, published evidence and authorised receipts |
| diagnostics | caseId | Manager, internal source, job state and audit entries |
| confirm | caseId, ruleId | Manager, pins rule and opens case |
| submit | caseId, key, text | Supervisor, evidence ID and authoritative receipt |
| verify | caseId, evidenceId, decision verify/reject, excerpt or reason | Manager, resolves evidence |
| publish | caseId | Manager after cutoff and evidence resolution, publishes exact proposed revision |
| decide | caseId, revision, decision accept/correct, reason for correction | Independent customer, receipt or return to open |
| reopen | caseId, reason | Manager, opens new revision and retains prior receipt |

States progress intake → open → review → released. Correction returns review to open. The same route supports minimal frontend integration. User authentication is provided by Supabase. GET /api/whatsapp handles the Meta challenge. POST checks the raw HMAC and stores authorised correlated text as internal corroboration only.

## Frontend read endpoints

GET /api/overview returns the latest 100 scoped case summaries under the caller's RLS session. GET /api/activity?caseId={uuid} returns manager-only job transitions, observed WhatsApp times and an overdue evidence count. It combines persisted activity without raw messages or lease tokens. Shapes are defined in src/contracts.ts. Provider enablement and credentials remain operator-only. Overdue flags require review and do not trigger approval or rejection.

## Cookie-backed studio integration

POST /api/session accepts strict action=login with email/password, action=current, or action=logout. Tokens are held in HttpOnly cookies; login/current return the caller's workspace memberships and rules, logout returns true. POST /api/studio accepts resource=overview; resource=activity or communications with caseId; or resource=command with the existing command object. All require exact same-origin requests. The bridge validates Auth and forwards the caller's JWT to existing scoped RPCs; it never uses a service key. resource=communications is manager-only and returns source, notice, noticeAt and whatsapp text/receivedAt/providerTime entries. cw_workspace returns own active memberships and scoped rules. GET /studio/{screen} is protected except login. Workspace types are in src/ui/data.ts; existing command/data contracts remain in docs/frontend/contracts.ts. Errors use safe requestId/error envelopes. APP_ORIGIN is canonical in deployment; loopback fallback is provided for local development.
