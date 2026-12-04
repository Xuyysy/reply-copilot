# X Reply Helper Test Lab — reusable engineering infrastructure

Scope: all extension feature work, actual packaged MV3 in disposable Chrome, synthetic X fixtures only. Keep production and Staging releases separate, no live account/credential/payment/data calls.

## Research and observed evidence
- [Playwright screenshotter](https://github.com/microsoft/playwright/blob/2b9f878491699cbf85272fa8a36959174c2b4911/packages/playwright-core/src/server/screenshotter.ts): queued capture, prepare/restore, wait for fonts.
- [Playwright page.ts](https://github.com/microsoft/playwright/blob/2b9f878491699cbf85272fa8a36959174c2b4911/packages/playwright-core/src/server/page.ts): prechecks, two animation frames and stable screenshot expectation, bounded polling and failure diagnostics.
- [Puppeteer issue #12712](https://github.com/puppeteer/puppeteer/issues/12712) / PR #12724: historical new-headless inactive-tab capture timeout. Our exact failure is not proven identical; reference only. [CDP Page.ts](https://github.com/puppeteer/puppeteer/blob/95566d66587cf5480d502d5d57629af23a757e7d/packages/puppeteer-core/src/cdp/Page.ts) capture options.
- Prior x-search-pro workflows, wingman-x pipeline, pikabo reporting are source references. No new runtime/test package dependency. Playwright itself remains a candidate, notably official extension test docs recommend bundled Chromium (Chrome sideload flags removed); our tested CDP Extensions.loadUnpacked remains authoritative for packaged Chrome until separately compared.

CI 47331318332, 8576753: 1338/1339, personal workflow passed. Downloaded artifact 15838539190 and inspected report.json and actual screenshots 01.png and 05.png. Matrix completed six captures; final compose-recovered geometry passed, Page.captureScreenshot timeout; failure capture succeeded. Screenshots show Chinese tofu boxes in Linux, not acceptable visual evidence. No confirmed live product defect from timeout. No approved pixel baseline.

## Infrastructure contracts
- Existing momentum-browser.js: isolated profile, CDP, exact offline fixture allowlist, network isolation, opt-in viewport and diagnostics.
- extension-test-lab.js: common case lifecycle, trusted CDP input, fresh locators, bounded waits, screenshot after bring-to-front/fonts/two RAFs; one recorded retry of acquisition timeout only. PNG dimensions + digest, screenshots and geometry; never retry product assertions. Reports separate test status and evidence; failure snapshots diagnostic only.
- verify-extension-test-lab.mjs: explicit expected cases/checkpoints; missing/wrong-source/tampered evidence is a failure. CI uploads artifacts even on failure; CI runner installs CJK font package and checks glyph coverage. No automatic screenshot baseline update.
- Current matrix: desktop 1440×900, 1280×720, 1920×1080, narrow 1024×768; theme switch, clipped sidebar, compose restore; personal template CRUD partly covered (delete pending), reload/execute. Existing tests cover blue/relationship, account/session, production exclusion.
- Future: stable reviewed pixel baseline per pinned browser/font/theme/viewport, diff artifacts; full saved-template delete/settings/failure cases, X DOM variants, native controls/hit targets; module-specific AI pipeline/insights/radar/momentum, performance budgets relative to a measured baseline, worker lifecycle and offline/error scenarios. Geometry and PNG integrity are not pixel regression. Keep separate small focused suite and full release gate; no screenshot claim without actual review. Do not upload actual user page screenshots or secrets.

## Local execution
Use supported Chrome and CJK fonts; from repository root run:
```sh
XRH_TEST_LAB_DIR="$(mktemp -d)" node --test --test-concurrency=1 tests/extension-test-lab-infrastructure.test.js tests/search-assistant-lab.test.js
```
For a persistent report directory, set XRH_TEST_LAB_DIR to an explicit outside-repo directory for both test run and node scripts/verify-extension-test-lab.mjs. Set SOURCE_SHA to the exact source commit if running against a clean checkout. Full CI remains required for delivery.

## Visual comparison foundation (offline evidence; no approved pixel baseline yet)

CI 47332890662 (a7eff41) passed 1342/1342; artifact 15840392354 was downloaded and reviewed: 9 PNGs, Chinese glyphs restored (Noto Sans CJK SC), light/dark and desktop/narrow states visible, 0 capture retries. The artifact has only the font family, not font hashes or runner-image identity; Chrome is still selected as stable, so it is a reviewed candidate, not a formal pinned visual baseline.

Reference: [Playwright comparators.ts](https://github.com/microsoft/playwright/blob/2b9f878491699cbf85272fa8a36959174c2b4911/packages/utils/comparators.ts) (Apache-2.0): decoded-pixel equality, explicit dimensions, difference images and zero default changed-pixel allowance. Our independent initial comparator uses Pillow (CI/test-only Ubuntu package; no extension/web runtime dependency), exact RGBA changes rather than perceptual thresholds. No Playwright/pixelmatch/axe-core dependency added. Local Pillow unit checks: 8 passed; actual legacy artifact compared to itself: 9 identical checkpoints, diagnostic status only. Local package registry access was unavailable, so no untested npm additions.

Full CI now captures visual-environment.json (OS release, architecture, runner image identity, fontconfig version, CJK match, digest of visible font files) and runs isolated comparator self-tests. The separate CLI also checks exact SHA, successful evidence summaries, matching report checkpoint identities, PNG hashes/decoded size, browser/Node/platform/viewport/DPR. Nonmatching or missing environment fails closed; legacy diagnostic mode is never a pass. Changed pixels produce expected/actual/diff PNGs and a JSON report in a new output directory; never alters baseline inputs. Run with Python 3 and Pillow:

```sh
python3 tests/test_extension_visual.py
python3 scripts/compare-extension-visual.py compare /path/to/reviewed-baseline /path/to/current /path/to/new-output --baseline-sha FULL_SHA --current-sha FULL_SHA
```

This is tooling, not an automatic release pixel gate: before promotion, pin the visual environment/browser, acquire repeat independent captures, establish durable reviewed baseline storage and an explicit checkpoint registry, and verify reproducibility. The existing Node evidence gate remains mandatory. Do not use diagnostic comparisons, self-comparisons, or automatically updated images as release approval. Next: add repeat-capture evidence, full saved-template delete/language/failure tests, service-worker recovery, and broader module scenarios.
