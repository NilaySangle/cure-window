# Architecture

Next.js handlers validate requests, then pass each caller's bearer JWT to one PostgREST RPC. Supabase verifies JWTs when deployed. The database derives the actor from auth.uid(), checks current membership and uses transaction-scoped locks before writes. Private PostgreSQL tables hold rules, cases, evidence, jobs and audit history. Direct authenticated SQL projections use RLS and restricted columns. Customer output includes only published excerpts and scoped receipts.

Notice intake and job insertion commit together. Supervisor evidence is assigned database wall-clock time in the insert. If it commits, replay returns that original time. Rollback leaves no receipt or job. Worker processing time cannot change credit eligibility. Jobs use short claims, SKIP LOCKED, lease expiry, a fencing token, three attempts, backoff and a total deadline. The case locks while publishing and deciding. Customer approval atomically generates a versioned receipt. Reopening preserves past receipts and later acceptance explicitly supersedes the previous one.

The bounded notice agent proposes facts and next actions using case-scoped read tools. Consequential steps remain in the human workflow and SQL domain functions. The worker exposes actual lease, attempt and result state through manager diagnostics. The current work is backend-only.

## Hardening additions

An authenticated wrapper bounds request size and counts successful command calls in a database minute window. Worker RPCs explicitly exclude ordinary API roles under Supabase-style default grants. Frontend read endpoints expose real scoped case summaries and manager-only activity. Job state transitions are persisted without lease secrets. The worker reserves model budget transactionally against its current lease before starting a real model call. Per-day counts include reserved runs even when the provider later fails.
