# External implementation review and allocation index experiment (2026-12-02)

Pinned Production source 83ced358f7a8a9af2b1a6020085999925dcbda98; diagnostic branch only. No deployment, schema migration or remote D1 SQL. Prior expiry cleanup test already passed, not rerun.

## Other developers' implementations inspected
- [hono-rate-limiter](https://github.com/rhinobase/hono-rate-limiter/blob/2353374eb5de871f60fed72f6aa031f4b935fd52/src/rateLimiter.ts) MIT, 657 stars at review. Native rate binding adapter separates the policy from the counter. Useful for approximate abuse protection only; not an exact distributed credit limit.
- [FlareStarter](https://github.com/flarestarter/flarestarter/blob/446571d2d7312e7f86bf25fced154a9d5e79abb7/src/features/waitlist/rate-limit.ts) Apache-2.0, 473 stars. Fixed-window KV limiter explicitly described as best-effort public-form abuse damping. Do not copy into XRH login, email, AI recovery or billing hard limits.
- [AgentFlowing](https://github.com/moutsea/agentflowing/blob/e51667007c341d0171852d877544238415199c04/src/server/middleware/rate-limit.ts) MIT, 15 stars; early starter, not proven production scale. Native binding and explicit 429. Candidate only for non-authoritative prefilter.
- [duyet/telemetry](https://github.com/duyet/telemetry/blob/43a6ba4e9c8c5c08a1f24ff638db5bf8975f44c4/src/rollup.ts) MIT, 0 stars at review; interesting design, not maturity proof. Analytics Engine events aggregated to per-project/day D1 rows. Potential for non-financial telemetry, never ledger, costs, quota or subscription events. Batch upsert alone does not reduce billed rows.
No third-party code copied. No claim that these projects are proven at XRH scale.

## Current decision
Keep exact D1 atomic rate limiting until alternative semantics, budget and concurrency are proven. Prioritize stable-key allocation indexes as an isolated experiment, not migration: compare unchanged zero-write assertion mode across full and stable-key index definitions, real local Workerd generation/ACK/replay, preserved financial snapshot, 3,000 synthetic retained records and state-selectivity read probe. The credit count query matches a release-reconciliation subquery; the subscription probe is illustrative. Any read regression, particularly on large history or FK operations, must be audited before a migration proposal. No runtime source changed; no existing historical evidence overwritten. Previous expiry experiment remains recorded in prior CI 46796079648.
