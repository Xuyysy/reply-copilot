# Offline prompt-prefix experiment — 2026-12-03

Base: `e598fdff8179980ad994cd9a310e1743b69b4873` (client performance candidate, 1318/1318 CI; not a production release).
Earlier paired mock path measurement: mean verified fill 223.266 → 222.874 ms, not evidence of user-visible gain. Redirect effort to actual model/provider latency.

Research pinned:
- vLLM `e87f2af7a56295e0ada7df45ca9ef681f033bc83` 2026-12-03: docs/features/automatic_prefix_caching.md, longest cached token prefix, benefits prefill not decode.
- Promptfoo `68ed6c1c243159a0c808ebb6bd18524325c9cee7` 2026-12-02: site/docs/configuration/expected-outputs/model-graded/index.md, rubric evaluation and candidate comparison.
- https://api-docs.deepseek.com/guides/kv_cache/ (default prefix cache, usage hit/miss fields)
- https://help.aliyun.com/en/model-studio/context-cache (model-dependent implicit cache; documented 1024-token shared-prefix condition for supported models)
- https://developers.googleblog.com/en/gemini-2-5-models-now-support-implicit-caching/ (model-dependent implicit caching; not assume applicability to our actual API route).

Source review: existing managed provider supports DeepSeek JSON and disabled thinking, model-specific Qwen thinking options, full-response validation, measured DNS/model durations; legacy DeepSeek fallback constant does not prove the current active production model. Current prompt puts dynamic voice profile before long static rules. Proposal: reorder intact profile block after static instructions/schema, preserve user message, language policy, all original rules, writing samples and history. V1 never changed. No new cache store, cache-control parameters, model selection, output budget, or provider costs/accounting changes. The experiment is not imported into any runtime entry point.

Offline source calculation: 12 synthetic cases, three different voice profiles × four languages; longest common system-message UTF-8 prefix across cases 832 → 5542 bytes (832 → 5510 UTF-16 code units); same-profile prefix unchanged (5813 code units). Total system bytes and user message unchanged per case. Bytes are not tokenizer counts, common prefixes do not prove provider cache hits, and same-profile repeated use may already benefit. No inference calls, no actual latency or quality results.

Future gate, only after separately authorized model calls with agreed cost cap and approved synthetic data: confirm active provider/model via authorized non-secret configuration, use provider-specific documented cache metrics; compare original and reordered prompt in separately controlled cold/warm cohorts, identical model/parameters/output limits, randomized paired evaluation, validate all three distinct replies and output schema, language/quote/skip semantics, injection resistance, naturalness, relevance, personalization and factual integrity. Measure full response latency and provider-reported cache tokens; TTFT only if an independently approved streaming benchmark supports it. Do not automatically share private profiles across tenants or add explicit cache persistence. Keep production prompt untouched unless measurable improvements and quality parity are demonstrated. No D1 access, deployment, live AI requests, API key reads or quota effects.
