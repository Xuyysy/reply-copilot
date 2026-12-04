// ==UserScript==
// @name         Reply Helper isolated simulator GM probe
// @namespace    reply-helper-ci
// @version      0.1.0
// @match        http://127.0.0.1/*
// @run-at       document-start
// @inject-into  content
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.xmlHttpRequest
// ==/UserScript==
(async () => {
  'use strict';
  const url = new URL(location.href);
  const match = /^\/rh-probe\/([0-9a-f]{32})\/([12])$/.exec(url.pathname);
  if (url.origin !== 'http://127.0.0.1:18765' || !match || url.search || url.hash || window.top !== window) return;
  const [, nonce, phaseText] = match;
  const phase = Number(phaseText);
  const readyState = document.readyState;
  const result = {nonce, phase, readyState, prior: null, stored: null, http: null, challenge: null, error: null};
  try {
    const key = 'rh-ci-' + nonce;
    result.prior = await GM.getValue(key, 0);
    if (result.prior !== phase - 1) throw Error('unexpected prior storage');
    await GM.setValue(key, phase);
    result.stored = await GM.getValue(key, -1);
    if (result.stored !== phase) throw Error('storage readback mismatch');
    const response = await GM.xmlHttpRequest({
      method: 'GET', url: 'http://127.0.0.1:18766/challenge/' + nonce + '/' + phase,
      timeout: 10000, responseType: 'text'
    });
    result.http = response.status;
    result.challenge = response.responseText;
    if (result.http !== 200 || typeof result.challenge !== 'string' || !/^[0-9a-f]{32}$/.test(result.challenge)) {
      throw Error('unexpected HTTP response');
    }
  } catch (e) {
    result.error = String(e);
  }
  // Marker observed by the fixture, not written by WebDriver or the fixture itself.
  const publish = () => {
    if (!document.documentElement) return false;
    document.documentElement.setAttribute('data-rh-probe-result', JSON.stringify(result));
    return true;
  };
  if (!publish()) {
    const observer = new MutationObserver(() => { if (publish()) observer.disconnect(); });
    observer.observe(document, {childList: true, subtree: true});
  }
})();
