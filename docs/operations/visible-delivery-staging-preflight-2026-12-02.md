# P0 Staging preflight and authorization boundary — 2026-12-02

**Status: local CI accepted, remote NO-GO.** This operations-only record does not authorize a deployment, SQL execution or payment/account mutation. Keep runtime candidates frozen. Both draft PRs are unmerged. No remote D1 queries, Cloudflare state inspection, real provider calls or Staging changes performed during this review.

## Frozen sources and evidence

| Component | SHA | Verified full CI |
|---|---|---|
| Chrome #298 | 73073752fd2689e0be18628071dbf06cd481f205 | 46878774352, 1329/1329 |
| API/admin #299 | 1f2d6f54643237676b865d1649f6ec4b2683fae9 | 46849267547, 1587/1587 |
| Independent local pair, never deploy | 975acf9cd66b268156aeec6d0b83a72eeeddd0cd | 46878879774, 1596/1596 |

Chrome artifact 15601797750, inner SHA256 6f52d0db3fd20c34ee441a5de761f787cff6355d5b81350b14e2288821238ba5. Pages artifact 15588456074, archive SHA256 93f67dcf8a4bb9ce9e06080e80af37125433f407364e78191b839eb1dd4d0880, same-run provenance 15587408813; 60 files matched. Reuse exact hashes only. API-side old extension, Chrome-side Pages and test-only branch must never be deployed.

## Concrete deployment blockers found in repository

1. Trusted main (151248bf966b94457d33852f8fbe454ed65d2d28) deploy-staging.yml accepts arbitrary successful full-push Pages artifacts, but its optional Worker path is **owner-only and pinned to PR39 SHA 61a597f368a50e1853a4805eaad8e060b9401417**, with an exact file-diff and current-version guard. The P0 API SHA cannot use that Worker path. Do not change inputs to evade it, reuse the PR39 SHA, dispatch candidate-branch workflow with credentials, or weaken the main guard. A separately reviewed exact-SHA Worker release procedure is required.
2. Repository api/wrangler.jsonc Staging defaults to AI_MODE=production, PAYMENTS_ENABLED=1 and XIAODOU_WEBHOOKS_ENABLED=1. Source values are not evidence of currently deployed values. Do not deploy generic defaults, change payment/provider configuration, or enable a shared mock mode without explicit authorization and isolating test traffic. For functional fault tests use local mocks or a specifically approved isolated test setup with real AI and real payment calls disabled. The mock delay switch is development-only; do not assume it works in shared Staging. Live performance needs distinct authorization for real AI calls and a bounded test account/budget.
3. The source SQL proposal 0033 is outside the 24 migration files. Do not run migrations apply to infer/repair unknown drift or move 0033 into automatic migrations. It is not rerunnable (ALTER TABLE ADD COLUMN). A partial schema must stop the release, not trigger blind retry.
4. Readiness default off rejects visible-v1 generation with VISIBLE_DELIVERY_NOT_READY before reservation and also rejects display outcomes. The new extension is not safe to distribute against a legacy/unprepared Worker. After visible-v1 records exist, readiness must remain on; rolling back to a legacy-only Worker can bypass display evidence during ACK.

## Stage 1 — separate explicit authorization, read-only first

Scope must name only reply-copilot-api-staging, reply-copilot-staging D1 (cd44bb44-b525-42c4-b286-2cc84dae7fdb), x-reply-helper-staging Pages. No production access, secrets output, user-row dumps, real provider, payment/order, balance, refund or compensation actions. Verify live Worker version/source, bindings, Pages deployment identity, configuration key names and sanitized relevant settings, D1 migration list, backup/recovery point and approved scope. Prior Worker version from earlier discussions is historical, not a fresh precondition.

Inspect schema metadata only, after authorization. These are read-only candidate statements, NOT executed:

```sql
PRAGMA table_info('ai_requests');
PRAGMA index_list('ai_requests');
PRAGMA table_info('ai_display_events');
PRAGMA index_list('ai_display_events');
PRAGMA foreign_key_list('ai_display_events');
SELECT type, name, sql FROM sqlite_master
WHERE name IN ('ai_requests','ai_display_events',
 'ai_display_events_time_idx','ai_display_events_user_time_idx',
 'ai_requests_undisplayed_release_ref_idx');
```

Review the composite parent key (user_id,request_id), protocol default legacy, allowed CHECK values, event uniqueness, cascading FK, and exact indexes. Compare all five DDL statements in 0033 to actual schema; if completely present verify exact semantics, if completely absent propose application, if partial/different stop and investigate. No customer content needed. Do not issue these statements against production.

## Stage 2 — separate authorization for change

After read-only review, present exact schema diff, expected Worker version and rollback plan before mutation. Use one specifically reviewed additive schema procedure, verify all metadata after applying, then deploy exact API candidate through an approved Staging-only procedure that preserves live bindings/vars/secrets and payment configuration. Enable AI_VISIBLE_DELIVERY_SCHEMA_READY=1 only after full schema verification. No automatic migration, no schema downgrade. Record actual deployment ID. Verify health and unauthenticated request denial without generating AI; confirm readiness and legacy protocol using authorized synthetic fixtures. Stop on mismatch.

Pages can use the existing trusted main workflow **only after the compatible Worker is verified**, with source_sha=1f2d6f54643237676b865d1649f6ec4b2683fae9, ci_run_id=46849267547, deploy_worker=false. Never use the workflow defaults. The Pages workflow independently verifies same-run provenance, exact 60 files, Staging API and no Worker artifact. No dispatch executed. Then use exact independently verified Staging Chrome ZIP, not any production extension.

## Stage 3 — acceptance / stop criteria

Use the existing matrix in docs/operations/visible-delivery-paired-acceptance-2026-12-02.md. First local/synthetic fault cases, then authorized isolated Staging fixtures; separate approval before real X/provider performance measurement. No automatic sending. For each A/B case record build/version IDs, request IDs, A failure, B click and request start/display/fill, prior cancellation transport state, debit and release deltas, final audit status. Test network/provider timeout, malformed response, lost response, cancellation, old editor, confirmation loss, last available free/paid/subscription allowance, auth rotation, and visible-receipt expiry. Old request processing must not impose a recovery screen or wait. Genuine unavailable service/actual entitlement/rate limits remain valid denials. Real X paired warm/cold timing must not materially regress; local <10ms synthetic P90 gate is not a production SLA. No retroactive debit after released reservation, no indefinite hold.

Stop on wrong target, schema drift, stale version, mismatched hashes, failed auth/legacy check, incorrect debit, stuck B, unsafe editor association, actual performance regression, or real external service exposure. Preserve evidence and do not retry mutating operations blindly.

Rollback must be compatible with visible-v1 accounting and retain additive schema/readiness while records exist. Disable distribution of the new extension/restore prior Pages if needed, then separately approve a compatible Worker fix/rollback. A legacy Worker is not a safe default rollback after visible requests exist. Do not change production, restore a database over live writes, delete audit events, or adjust credits as a rollback.

## Current decision

No additional speculative runtime edits. The next step is explicit owner authorization for **Staging read-only inspection**. Deployment and schema changes are separate approvals after inspection. Real provider calls, test-account quota mutations and production remain excluded.
