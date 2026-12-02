# Chrome 0.3.27 official store candidate — legacy media context hotfix

Owner authorized preparation of the official Chrome store package on 2026-12-02. Based exclusively on full-CI-tested Staging 6c5abecfdbfd0565d1477b9c04b0d0e6291711ec, run 46840035814: 1312/1312 tests, zero failed/skipped, 43/43 nested modal association scenarios. Staging ZIP SHA-256 35a3c98014a2d0b496ef50e3362e8c86072ba73a3192e3ec8cd2c42b6d12512a.

The customer report was Production 0.3.25 on Windows, legacy X, repeated bound → mounted → unconfirmed_context → reply_context_unconfirmed. The new code handles owned media caption differences including adjacent pic.x.com references and native video; preserves identity, quarantine, draft and no-auto-submit fences. Diagnostic does not establish the exact root cause; no customer live acceptance or end-to-end performance measurement yet. Owner requested store candidate without reported live acceptance; do not claim the customer issue is definitively resolved.

Candidate changes from tested Staging are restricted to manifest version/version_name, workflow packaging gate, and this record. Previous official candidate 35c20c2347a7a3cc4a5b7dcd0332a0a18da782c9; no additional business runtime changes, permissions, network endpoints, backend deploy, D1 access, merge, or Chrome Web Store submission. Verify official extension ID fgfjajofkapebgphfidblngcjomkbdaj and exact ZIP provenance. Require full green Push CI before distribution. Confirm current 0.3.26 store review/publication state before manual upload.

Release notes: 修复旧版 X 部分图片、视频帖回复时因媒体链接展示差异导致操作异常停止的问题；改善原生视频节点识别；保留原帖关联和草稿保护机制。
