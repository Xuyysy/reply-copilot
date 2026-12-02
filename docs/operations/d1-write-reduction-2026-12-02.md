# D1 write reduction — 2026-12-02 (diagnostic only)
Pinned actual Production source 83ced358f7a8a9af2b1a6020085999925dcbda98. No runtime changes, schema migration, remote D1 SQL, configuration changes or deployment. Not a release candidate.
 
## Fastest existing option
The existing CF_FREE_ZERO_WRITE_ASSERTIONS flag is absent from both deployed environments. Do not redevelop the existing assertion. The exact production CI 46138605854 verified legacy vs read-only atomic assertion (6 vs 3 synthetic transaction rows written; assertion 3 vs 0), free/paid/subscription parity and rollback. Confirm actual Staging source supports the identical implementation and its existing approved release mechanism before requesting explicit Staging-only flag authorization. Do not enable Production or bypass an owner gate. Keep a pinned prior version and flag rollback. Keep ACK, all subscription events, budgets, payment/refund, and ledger semantics.
 
Production account D1 aggregate UTC 2026-11-27 through 12-01: 649236 Production rows vs 20029 elsewhere. Query Insights estimates credit_operation_assertions writes 15125/20187/17821 for Nov 29/30/Dec 1; estimated daily opportunity ~17711, not actual guaranteed savings. Insights daily estimates can materially differ from database aggregates (Dec 1 cleanup estimate 135618 vs whole Production aggregate 137608); do not attribute that estimate as a share or extrapolate blindly.
 
## Independent new evidence
Prior source-only partial expiry index experiment (670cb19452f6322171e0c1e4ff9d8832c25e9702) showed one fewer write per synthetic generate+ACK. Do not repeat it. New isolated test measures the *actual cleanup UPDATE* on 12000 synthetic retained rows with NULL-heavy history, 240 expired and 60 unexpired payloads, and the actual permanent-credit timeout selection. Validate identical cleared/future rows, zero-change repeat, no external calls and compare D1 metadata. DDL is confined to an ephemeral local DB. No production migration file is introduced. If benefit is not measured or timeout scan worsens, do not promote.
 
## Next decision
After targeted evidence and explicit authorization, enable only the existing flag on verified Staging, verify owner-controlled generation/ACK parity and monitor actual D1 writes. Request Production authorization independently if Staging passes. No new remote index or financial schema changes. Keep Paid. A later index proposal needs separate approval and backup/rollback review, including build cost and stale recovery tradeoffs.
