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
