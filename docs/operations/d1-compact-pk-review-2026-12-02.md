# Compact primary-key experiment, 2026-12-02

## Rejected previous candidate
Exact source c25a90678d10de52cc60dae50a9115f033c683cc; [diagnostic CI 46806393933](https://github.com/Xuyysy/reply-copilot/actions/runs/46806393933). Free/paid/subscription batch writes 39→38 /39→38 /43→42, history probe rowsRead 10→3001 for all. Credit query matches release reconciliation; subscription probe is illustrative. Do not replace allocation indexes with stable-key-only definitions. No rollout.

## External implementation
[Cloudflare Agents session storage](https://github.com/cloudflare/agents/blob/6201c11ea5a4020fd14a99f89560c64cea7cc40a/docs/agents/sessions.md) uses WITHOUT ROWID composite keys and no secondary indexes for one logical append to one billed row. We borrow the storage-layout concept, not code. Their DO workload differs from D1; measure rather than assume. Existing XRH reporting indexes and unique/FK constraints must remain. No third-party code copied.

## New isolated test
On actual Production source and local migrated Miniflare D1, compare empty rate_limits, ai_usage_costs and subscription_usage_events using original schema vs original schema plus WITHOUT ROWID. Rebuild local synthetic empty tables only, reject inbound FK, preserve explicit indexes, exact existing rate-limit UPSERT, reject invalid/duplicate keys, concurrent 40-request admission at limit 12, expiration and repeat cleanup. Separately measure actual mocked Worker generate/ACK/replay with assertion SELECT on both arms and compare account, allocation, ledger, quota, cost and event snapshots. Batch metadata excludes standalone SQL; rate-limit standalone metadata measured separately. No claim of production billing. No remote SQL, schema proposal, runtime source change, release or deployment. Any migration cost, dependencies, query plans on retained data and failure/rollback paths require separate review and authorization.
