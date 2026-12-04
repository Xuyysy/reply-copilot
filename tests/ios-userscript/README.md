# iOS Userscripts cloud feasibility — isolated smoke
Reference baseline: Chrome 0.3.16, 9706c56cd0a7b8defe79216abf12eb7b137cb53a. This is not a release candidate. No production or staging deploy, D1, secrets, real AI, real X account, App Store, or personal device access.

Upstream: [Userscripts v4.8.6](https://github.com/quoid/userscripts/tree/06900223459036d2a238d93ab1af4d9f26cadbc7) GPL-3.0, fetched into temporary runner storage and built separately, not bundled with Reply Helper or distributed. The release uses npm run build:ios and iOS Debug scheme, unlike newer development branch scripts. Default Debug identifier is dev.debug.userscripts. Keep App Groups and entitlements intact.

References:
- [OpenSafari headless smoke](https://github.com/shaun0927/opensafari/blob/8d40c0eeb1b914cb8f14c57f9efb3f5c7ea89ed5/.github/workflows/headless-smoke.yml): simulator discovery, boot, Safari priming, bounded Web Inspector readiness.
- [Dummy iOS extension](https://github.com/theodo-fintech/dummy-ios-safari-extension/tree/e9ae8db5ada0f5a7ca9cc0f680e2100c0f71a136): build and install native Safari extension, enable in normal Settings.
- [mobile-safari-lab issue 8](https://github.com/dividedby/mobile-safari-lab/issues/8): installed Userscripts ran in real iPhone automated tab; no proof of hosted simulator integration.

First run checks build, embedded extension, ad-hoc signing evidence, simulator install, app launch and demo script initialization, then opens a local Safari fixture. Evidence artifacts are logs, screenshots and explicit result labels; openurl success does not prove page load or injection. No modification of system permission databases. Next gate: normal UI enable and site consent (XCUITest/Appium research), seed a benign script in initialized Documents, observe document-start and GM storage probe via a local fixture, then integrate Phase 0 Reply Helper. A simulator never substitutes for App Store build on physical iPhone.
