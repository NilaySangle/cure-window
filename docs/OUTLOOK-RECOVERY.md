# Outlook synchronization and production recovery

The current CLI reconciles a single authorized inbox folder. It validates opaque Graph continuations, persists nextLink after successful intake of the page, and persists deltaLink at the end of the round. Replay uses mailbox namespace plus immutable message ID, with SQL account/source uniqueness. It restarts once from the configured baseline on HTTP 410. The sprint adds up to two retries for HTTP 429, respecting Retry-After within a 30-second per-wait ceiling and returning control for longer waits. Other failures do not enter the throttle retry loop. This is fixture tested.

The private checkpoint and exclusive lock are host-local. An abrupt exit can leave a stale lock. Stop the runner and independently verify there is no remaining owner before removing it. Never delete based on age. Atomic rename is not a multi-host fencing or power-loss guarantee.

## Proposed production service

Store subscription ID, mailbox and folder scope, expiry, and the last successful delta round. Renew before expiry. Validate lifecycle notifications and clientState, then enqueue reconciliation. Reauthorize valid subscriptions and recreate expired or removed subscriptions. Run scheduled health checks and periodic delta sweeps independently of notifications. Alert on failed renewal, expiry margin, sync lag, revoked consent and stalled queue jobs.

Serialize each mailbox/folder with a fenced DB lease and guard cursor updates with the same fence. Drain the last saved link after a notification gap. Honor Retry-After and use bounded backoff for transient failures. For HTTP 410 or confirmed invalid sync state, establish a fresh scoped baseline and use the existing idempotency boundary. Do not reset on permission errors. Immutable IDs are mailbox scoped, and archiving or reimport can change them. Delta is eventually consistent and scoped per folder. Data removed before baseline recovery may not be reconstructible.

[Microsoft lifecycle notifications](https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events) · [Delta reset](https://learn.microsoft.com/en-us/graph/delta-query-overview) · [Throttling](https://learn.microsoft.com/en-us/graph/throttling) · [Immutable IDs](https://learn.microsoft.com/en-us/graph/outlook-immutable-id)
