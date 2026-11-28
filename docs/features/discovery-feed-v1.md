# Discover Feed V1 — engineering checkpoint (not releasable)

Base: Chrome 0.3.23 `2617531e2e4cd2546d1276bbb157c9d0b504e700`. Independent from draft PRs #263/#266. No production or staging deployment.

## Implemented

Pure candidate normalization, strict positive blue verification plus explicit same-viewer not-following evidence (fresh within 15 minutes by default), identity/age checks, original/quote filtering, latest/opportunity ranking, author diversity, confirmed-reply exclusion, bounded search planning, round-robin pagination and fail-closed owner/cursor validation. Numeric IDs are strings; unknown fields are not interpreted as negative evidence. All metrics are optional and no unknown metric is shown as zero. A search operator is not verification evidence. The score is a heuristic, not predicted reach. No automatic write actions.

The injected provider must establish platform authorization, project source provenance, session identity and normalize explicit blue and viewer-relationship evidence; `identify` and `readPage` must honor cancellation and enforce transport timeout/rate budgets. The collector itself makes zero network requests, has a page cap, stops on provider error rather than falling back, and returns no results on exception. Its cursor output is a diagnostic checkpoint, not yet a persisted resume contract. No default transport is registered. No user UI, persistence or automatic scheduler has been enabled; no mocks are shipped as a live feed. The code is in the existing staging-only directory; production and development packaging are unchanged. A complete follow snapshot can be considered later only after source validation, freshness and owner proof; partial absence is never enough. The existing history service does not prove posting; callers must supply confirmed reply IDs only.

## Evidence and blockers

Prior pinned references: [Xplore custom feeds](https://github.com/devploit/Xplore/blob/2e1d175bca3acbdb853f0d34a88aacbe6fb57179/src/ui/pages/Timelines.tsx), [paging](https://github.com/devploit/Xplore/blob/2e1d175bca3acbdb853f0d34a88aacbe6fb57179/src/data/jobs/paging.ts), [FeedSieve query builder](https://github.com/realchendahuang/feedsieve/blob/f3ecda9d652c6d70031850f96e19e95c87ae59d8/apps/extension/src/lib/search/advanced.ts). Independent original implementation, no copied transport or third-party source. #266's real interface acceptance remains blocked, including reported schema_changed; no real X session or authorized live response has been validated in this increment. No tokens, cookies, request headers, remote D1, or external AI calls.

Next gates: confirm allowed web data access and isolated live environment; validate actual blue/gold/grey and viewer relationship fields, cursor and identity, including contradictions/unknowns. Implement provider with bounded deadlines, account-partitioned IndexedDB, view lifecycle, real X native reply integration and browser regressions. Keep entry disabled until live acceptance and full exact-SHA Push CI, staging artifact verification and separate release approval. Never silently broaden eligibility to fill feed.

Seven focused synthetic cases exercised directly during authoring; Node tests included for later full CI. Intermediate ci-lite commit is not a release candidate.
