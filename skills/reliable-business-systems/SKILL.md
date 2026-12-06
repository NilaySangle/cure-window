---
name: reliable-business-systems
description: Build and verify business workflows that combine provider integrations, durable jobs, AI evidence, and independent approval.
---

Newly formalized after Cure Window. It captures practices used on the project and was not active as a skill during its development.

1. Write acceptance criteria before implementation. Include role transitions, system of record, failure cases, and authoritative timestamps.
2. Keep authorization server-side. Use scoped database policies and RPCs, ordered migrations, and separate identities to test tenant and role boundaries.
3. Validate provider inputs and signatures where applicable. Keep secrets server-side, redact diagnostics, and restrict outbound continuation URLs to the expected resource.
4. Persist work before acknowledging receipt. Use stable idempotency keys, bounded retries, lease recovery, and fencing. Advance provider checkpoints only after durable handling.
5. Require scoped source references for AI findings. Reconstruct exact quotations on the backend. Reject unsupported or stale references and keep review mandatory.
6. Put deterministic rules and exact revision approval at the business decision boundary. Persist a receipt atomically and enforce one receipt per approved revision.
7. Test false permissions, duplicate events, interrupted workers, stale leases, cutoff boundaries, and partial retries. Run integration checks against authorized synthetic data.
8. Verify the deployment and read back critical outcomes independently. Separate fixture, historical live and current hosted evidence in the handoff.
