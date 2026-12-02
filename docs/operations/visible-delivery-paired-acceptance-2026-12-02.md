# Green acceptance evidence and targeted speed refinement — 2026-12-02

All previous candidate pins and artifacts are historical unless explicitly repeated here. Production source baselines remain Chrome 0.3.27 18dabd520198644353bdb59e8fc4e00f15630c96 and API/web f5a774222936620fbba2d66fcb5b3bdce98def98.

- API/admin 1f2d6f54643237676b865d1649f6ec4b2683fae9, PR #299: full push CI 46849267547, 1587/1587 passed, zero skipped. Pages artifact 15588456074 and matching provenance artifact 15587408813; no deployment authorized.
- Previous exact Chrome dbb055b69be9c5e001f20f02d374d327220d7757, PR #298: full CI 46850202168, 1328/1328 passed, zero skipped. Staging artifact 15588354980 is now historical.
- Previous exact pair b32e31b46e38058032192292f2ad0d5ecb158c78: full CI 46850275588, 1596/1596 passed, zero skipped. Lost and malformed server responses at last available credit did not require a separate cancellation before B.
- Local synthetic P90 ms (base -> previous candidate): cold model start 77.835 -> 86.812, candidate shown 151.291 -> 140.337, verified editor 230.966 -> 223.040; warm model start 58.420 -> 67.008, candidate shown 132.159 -> 121.444, editor 212.089 -> 204.033. All within existing <10 ms regression gate; display/insert improved, model-start overhead ~9 ms still worth reducing.
- New Chrome 73073752fd2689e0be18628071dbf06cd481f205 parallelizes independent recovery storage and token snapshot reads, reuses snapshot only within owner lookup, retains post-lookup live token check and AccountClient expectedToken enforcement. New unit test checks account rotation rejects before registration with two reads rather than three. Updated paired fixture uses actual new owner lookup callback. Require fresh full Chrome and paired CI before trusting this refinement or its artifacts.
- No deployment, remote D1/real AI/real balances, Store submission, or merge. Real X/Staging latency and failure acceptance remain open. Do not claim synthetic timing as production latency.

---

# Coequal P0 speed gate — 2026-12-02

Owner explicitly requires no speed regression. Exact published 0.3.27 source 18dabd520198644353bdb59e8fc4e00f15630c96 is the control; current Chrome candidate dbb055b69be9c5e001f20f02d374d327220d7757. New alternating warm/cold local full-path A/B test checks model start, candidate display and verified fill p90 increase <10 ms (synthetic tolerance, not a production SLA), normal path API count 5 cold / 2 warm in the existing fixture, zero added old-request recovery calls, and verified fill before deliberately delayed 250 ms ACK. Never sacrifice identity/security, evidence or actual entitlement limits for latency. Real-X paired measurements remain required before release. API audit full CI 46849267547 passed 1587/1587 including expiry audit; exact latest Chrome and paired CI pending. No deploy, remote D1 or Store action.

---

# P0 priority: immediate next Reply after any per-request generation failure

Owner explicitly prioritized this above all other work on 2026-12-02. For a different trusted Reply gesture with valid source, a failed, timed-out, cancelled, malformed, or unacknowledged A must never impose a recovery screen, queue wait, refresh, or manual abandonment on B. B may use its own available quota or a proven terminal A reservation handed off atomically, including the last credit. A's late result cannot replace B or auto-insert into the wrong editor. No display means no debit; all outcomes remain auditable. Distinguish request-specific failure from genuine shared service/network/auth/storage outage, budget/rate limit, unsafe editor identity or exhausted actual entitlement: never bypass these constraints or promise generation when unavailable. In ambiguous native editor cases use verified copy-only when appropriate. The new Chrome pin is 5e9c50602fe6cae4e892bbff183a5cc5fb3e3bac; API pin 1f2d6f54643237676b865d1649f6ec4b2683fae9. Chrome stages terminal intent before exposing a generation failure. Added network/parser/timeout coordinator tests and two actual paired tests for lost/malformed A response after server reservation, with no explicit cancellation before B. Earlier 0.3.27 port CI 46848763682 passed 1324/1324; new pins require new CI. No deployment, remote D1 or Store action.

---

# Current audit candidate pins — 2026-12-02

NO-GO for deployment. Chrome PR #298 remains 63135f23d6097560dcb49cde00dacc9755b30f78; API/admin PR #299 now 1f2d6f54643237676b865d1649f6ec4b2683fae9. All earlier API and paired pins below are historical. New read-only display audit projection distinguishes receipt-time consumption from current settlement state. UI explicitly reports unsupported/unenabled display auditing. A new local test injects a debit failure after receipt persistence, expires the reservation, verifies the display and zero-delta release remain auditable, and checks B consumes its own credit once. Existing bounded expiry is preserved; no retroactive charge, automatic compensation or indefinite hold. This is a conservative source-only policy pending acceptance. No deployment, remote SQL or real balance mutation. Require exact-SHA full CI and new paired artifacts before any separate release authorization.

---

# Current candidate pins: Chrome 0.3.27 and latest website — 2026-12-02

NO-GO for deployment. All earlier candidate pins and artifacts in this document are historical evidence ONLY.

- Chrome Draft PR #298: 63135f23d6097560dcb49cde00dacc9755b30f78, direct parent 18dabd520198644353bdb59e8fc4e00f15630c96 (0.3.27 official candidate). Preserves legacy media hotfix including modernLayout quarantine metadata and production association DOM tests. No version bump or Store upload.
- API / Admin Draft PR #299: 71facb81f1e8eb08cd01e42a1e3a1461c58ce625, direct parent f5a774222936620fbba2d66fcb5b3bdce98def98 (latest public website). Fourteen exact P0 blobs ported; no overlap with public website update. Preserve new creator-toolkit pages.
- Historical #296 full Chrome CI 46837261935: 1324/1324 passed; prior paired CI 46837308157: 1589/1589 passed. These results are not evidence for the new pins.
- The current paired branch uses the actual new API candidate as parent and imports the exact new Chrome candidate via git archive. Seven cross-endpoint local tests retained. Require full new exact-SHA Chrome, API and paired CI. Use only new matching verified artifacts, never older artifacts listed below.
- No remote D1, deployment, real customer quota, Store submission or merge. Existing open risks and acceptance matrix remain in effect.

---

# Superseding Chrome candidate — 2026-12-02

Owner reported publication of Chrome 0.3.26. All previous 0.3.23 Chrome candidate pins, artifacts and release instructions below are historical only. Use new draft PR #296 based on release/chrome-0326-modern-x-compat-production-20261202 at 35c20c2347a7a3cc4a5b7dcd0332a0a18da782c9. New candidate Chrome SHA 877cafb942c4351a87a9355717fdf7fbb6b18c5a; manifest remains 0.3.26 for development/Staging only, never upload over the already published Store release. Previous #291 remains historical. The 19-file port preserves every unchanged new-base blob, including account/post insights, and integrates overlapping native Reply button checks and expanded media/quote Chromium tests. Added a fresh exact native button route requirement for independent copy-only switches, with positive and wrong-route Chromium tests. API PR #290 remains b088c62ec2b79376cade06e06974715b378c4e87. Old final paired CI 46809671790 passed 1589/1589 (seven paired scenarios) against ea96cef9c9980641462f9e65240c0ac5bb73b585, NOT the new Chrome candidate. New exact-pinned full Chrome and paired CI must pass before any new artifact is trusted. No Store upload, version bump, deployment or remote D1 access is authorized.

---

# P0 visible-delivery acceptance handoff — 2026-12-02

Status: **NO-GO for any deployment**. This is a source/test handoff only. Neither Draft PR is merged. No remote SQL (including SELECT), Worker/config/Pages change, real provider call, real customer balance adjustment, or compensation is authorized by this record.

## Candidate identity and evidence

| Component | Exact source SHA | Completed full push CI | Artifact to use |
|---|---|---|---|
| API Worker + admin Web | b088c62ec2b79376cade06e06974715b378c4e87 | [1582/1582](https://github.com/Xuyysy/reply-copilot/actions/runs/46806415666) | Pages artifact 15569576967, plus matching provenance 15568912115 |
| Chrome candidate | ea96cef9c9980641462f9e65240c0ac5bb73b585 | [1312/1312](https://github.com/Xuyysy/reply-copilot/actions/runs/46808413890) | Staging extension artifact 15569393379 |
| Prior local paired test | 1f84a5f71556712ee313342f1e2097b241434293 | [1585/1585](https://github.com/Xuyysy/reply-copilot/actions/runs/46808005673) | Test only; paired Chrome pin was 725566384183001208eccc6e480ec7435181810d |
| Updated local paired test | c7140d3d59de35dd2f2ae91ea8f0cb2909815551 | Pending at time of record | Test only; latest Chrome pin ea96cef9c9980641462f9e65240c0ac5bb73b585 |

The actual Chrome Staging ZIP (inner ZIP, not Actions wrapper) was independently checked against the release manifest and checksum: `59e085525b09c4b0aa0db2051a38650338b7b3e32708972a4408c5673778eadf`. Manifest version 0.3.23, staging channel, extension ID kaaehkpihjenlhjjfjcopkjhegmfmchk, Staging API https://api-staging.x-reply-helper.top. Visible-v1 and expectedToken recovery code are present in the archive.

API Pages artifact has 54 exact checksum-matching files including admin/index.html and index.html; no _worker.js or _routes.json. The API-side matching provenance archive contains an **older 0.3.10 extension**; it is NOT the new Chrome candidate. The Chrome-side Pages artifact is not the new admin release. Never substitute artifacts across branches. The independent paired test branch is never deployable. All pins and checksums must be reverified if any source changes.

## Before any Staging mutation

- [ ] Final pinned local pair CI passes, including last credit with lost terminal HTTP, late A generation, pending A receipt, successful debit with lost HTTP response, auth rotation, packaged bootstrap, legacy wire with schema absent and present.
- [ ] Owner separately approves exact scope for remote D1 inspection/proposal application and Staging deployment. No approval is implied by successful CI or this document.
- [ ] Verify actual Staging Worker, Pages and schema compatibility using only explicitly authorized access. Do not infer deployed state from source CI.
- [ ] Review additive proposal api/sql-proposals/0033_ai_visible_delivery.sql against actual schema; keep out of automated migrations; retain readiness off until verified. Review backup/restore and compatible rollback plan before applying anything.
- [ ] Keep existing payment, account freeze, rate limit, budget and credit invariant protections; no production credentials or real provider needed for isolated acceptance.

## Approved Staging sequencing (future, not executed)

1. Approved schema change and verification, if needed; then exact compatible Worker with AI_VISIBLE_DELIVERY_SCHEMA_READY=1 only after schema is verified. Readiness stays on while any visible-v1 records exist.
2. Deploy only API-side Pages artifact via trusted manually approved Staging workflow; do not use paired branch or Chrome-side Pages.
3. Load only the independently verified Chrome Staging artifact. Check channel/origin and current extension build before opening a dedicated authorized test account.
4. Legacy client smoke before newer client: no unexpected protocol rejection, no extra debit. New client must not launch against an unprepared Worker.
5. Execute the matrix below with synthetic/authorized Staging fixtures. No production accounts or balance changes. Record exact build IDs, scenario, timestamps, request IDs (redact personal data), balance before/after, allocation state, audit event, and screenshots of UI outcome where appropriate. No auto-send.

## Owner acceptance matrix (not yet executed on real X)

| Case | Required outcome |
|---|---|
| Free / permanent paid / daily subscription with 1 available credit; A cancelled before ready; immediate B | A releases only own reservation; B generates and only B display consumes once |
| A ready but unshown; immediate B; cancellation transport unavailable | Terminal handoff in B request; no separate recovery response needed |
| A displayed; receipt pending or successful HTTP response lost; B has own available credit | B proceeds; retry same A receipt, no double debit; no A release on false hidden evidence |
| Hidden document / closed panel before candidate paint and no verified editor readback | No debit; audit zero-delta event; reservation released on terminal closure or expiry |
| A provider output late after B click | B result never overwritten; no A charge if no usable display |
| A ambiguous old editor remains; B verified post click | B copy-only; no write into A editor; no submit |
| A closed; next normal verified B editor | Automatic insertion restored, no page reload; preserve user draft/media |
| Recovery A/B rapid switching; account rotation | Only exact rendered request can confirm; no cross-account replay or local record contamination |
| Old/new X native modal, textarea/contenteditable, quote, direct detail and feed | Correct source and editor identity; safe fallback when uncertain |
| Admin timeline for every case | Request ID, outcome, source, actual ledger delta and release/confirmation state traceable; missing telemetry is unknown, not proof of display |
| Genuine exhausted quota, account freeze, rate/cost guard | Correct denial; independence must never bypass funding/auth/budget rules |

## Open risks and explicit limits

- A browser crash or full transport loss before it can report cancellation cannot prove a prior result was unseen. Existing bounded expiry remains the conservative fallback; never free a reservation solely from absent telemetry or invent available credit.
- If the service stored a valid displayed event but debit failed until expiry, existing cleanup can release the reservation. This must remain traceable as an exception (display event + release ledger) rather than automatically compensating or retrying a charge outside the supported protocol. Verify expiry/receipt race in acceptance; decide any further policy before production. Do not create an indefinite reservation lock.
- Real Staging D1/Worker/Pages and actual X page tests are not evidenced by local synthetic Chromium or in-memory SQL tests.
- Production is a separately approved release after all gates; do not disable readiness or roll back to a legacy-only Worker with outstanding visible-v1 records. No 50-credit customer compensation has been executed.

## Design references reviewed

- Stripe RequestSender: https://github.com/stripe/stripe-node/blob/master/src/RequestSender.ts — bounded, idempotency-keyed retries; retry an operation rather than duplicate it.
- TanStack query observer: https://github.com/TanStack/query/blob/main/packages/query-core/src/queryObserver.ts — detach old identity and avoid stale observer state.
- Redux Toolkit async thunk: https://github.com/reduxjs/redux-toolkit/blob/master/packages/toolkit/src/createAsyncThunk.ts — scoped requestId and cancellation.
These patterns guide our existing implementation, not third-party code copied into the project.
