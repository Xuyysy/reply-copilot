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
  // Separate local-only diagnostic. No production endpoint, real account,
  // actual credential or page-provided destination is ever accepted.
  const transport = /^\/rh-transport\/([0-9a-f]{32})\/page$/.exec(url.pathname);
  if (url.origin === 'http://127.0.0.1:18765' && transport && !url.search && !url.hash && window.top === window) {
    const nonce = transport[1], path = '/rh-transport/' + nonce + '/';
    const outcome = {};
    for (const kind of ['direct','redirect']) {
      const target = 'http://127.0.0.1:18766' + path + kind;
      const expected = kind === 'direct' ? target : 'http://127.0.0.1:18765' + path + 'landing';
      try {
        const response = await GM.xmlHttpRequest({
          method:'POST', url:target, timeout:10000, responseType:'text',
          headers:{'Content-Type':'application/json','Authorization':'Bearer rh-fixture-' + nonce},
          data:JSON.stringify({kind:'local-transport',nonce})
        });
        outcome[kind]={status:Number.isInteger(response.status)?response.status:0,
          exactResponseUrl:response.responseURL===expected,
          exactBody:response.responseText==='local transport '+(kind==='direct'?'direct':'landing')};
      } catch (_) {
        outcome[kind]={status:0,exactResponseUrl:false,exactBody:false};
      }
    }
    // Compare native Fetch in the same isolated userscript world. The local
    // fixture grants CORS only to the exact loopback page, never to real X.
    // No real tokens or page-supplied URL; no fallback to GM on failure.
    const nativeFetch = {};
    for (const kind of ['direct','redirect']) {
      const target = 'http://127.0.0.1:18766' + path + 'fetch-' + kind;
      try {
        const response = await fetch(target, {
          method:'POST', mode:'cors', redirect:'error', credentials:'omit',
          referrerPolicy:'no-referrer', cache:'no-store', signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json','Authorization':'Bearer rh-fixture-' + nonce},
          body:JSON.stringify({kind:'local-transport',nonce})
        });
        nativeFetch[kind]={status:response.status,exactResponseUrl:response.url===target,
          exactBody:await response.text()==='local transport fetch-'+kind};
      } catch (_) {
        nativeFetch[kind]={status:0,exactResponseUrl:false,exactBody:false};
      }
    }
    const publish=()=>{if(!document.documentElement)return false;document.documentElement.setAttribute('data-rh-transport-result',JSON.stringify({...outcome,nativeFetch}));return true;};
    if(!publish()){const observer=new MutationObserver(()=>{if(publish())observer.disconnect();});observer.observe(document,{childList:true,subtree:true});}
    return;
  }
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
