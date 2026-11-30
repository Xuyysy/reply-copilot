import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
test("actual packaged Staging MV3 content script mounts and restores home entry on an offline X fixture",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home";
 const html='<main><header data-page-header><div role="tablist"><button role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button><button role="tab" data-pinned-timeline="following">Following</button></div></header><div id="urt:home:one">native</div></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests})=>{
  const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,25));}throw Error("Fixture state not reached: "+expression);};
  const set=enabled=>evaluateExtension(`chrome.storage.local.set({"xrh.discovery.enabled.v1":${enabled}}).then(()=>true)`);
  // Do not click the discovery entry: this test exercises the real packaged
  // bootstrap and preferences, not actual X account identity or transport.
  await set(false);await wait('!document.querySelector(".xrh-discovery-entry-v1")');
  await set(true);await wait('document.querySelectorAll(".xrh-discovery-entry-v1").length===1');
  await evaluate('document.querySelector(".xrh-discovery-entry-v1").remove();true');
  await wait('document.querySelectorAll(".xrh-discovery-entry-v1").length===1');
  assert.equal(await evaluate('document.querySelector("[data-pinned-timeline=for-you]").getAttribute("aria-selected")'),"true");
  await set(false);await wait('!document.querySelector(".xrh-discovery-entry-v1")');
  assert.equal(await evaluate('getComputedStyle(document.getElementById("urt:home:one")).display!=="none"'),true);
  assert.ok(fixtureRequests.includes(url));assert.ok(!fixtureRequests.some(u=>u.includes("SearchTimeline")));
 },{extensionPath,fixtureUrl:url});
});
