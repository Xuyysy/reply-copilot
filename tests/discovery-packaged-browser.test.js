import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
test("actual packaged Staging MV3 content script mounts and restores home entry on an offline X fixture",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home";
 const html='<main><header data-page-header><div role="tablist"><button role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button><button role="tab" data-pinned-timeline="following">Following</button></div></header><div id="urt:home:one">native</div><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><article data-testid="tweet"><div data-testid="User-Name"><a href="/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span></div></article></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests})=>{
  const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,25));}throw Error("Fixture state not reached: "+expression+"; entry status="+JSON.stringify(await status()));};
  const set=enabled=>evaluateExtension(`chrome.storage.local.set({"xrh.discovery.enabled.v1":${enabled}}).then(()=>true)`);
  // Real packaged bootstrap, preferences, and native navigation choices;
  // offline fixture only, no actual X account or transport.
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  const status=()=>evaluateExtension('chrome.tabs.query({}).then(tabs=>Promise.all(tabs.filter(t=>Number.isInteger(t.id)).map(t=>chrome.tabs.sendMessage(t.id,{type:"XRH_DISCOVERY_ENTRY_STATUS_V1"},{frameId:0}).catch(()=>null)))).then(rows=>rows.filter(Boolean).map(r=>r.status))');
  await set(false);await wait('!document.querySelector(".xrh-discovery-entry-v1")');
  await wait('document.querySelector(".xrh-relationship-badge-v1")?.textContent.includes("他关注我")');
  await evaluateExtension('chrome.storage.local.set({"xrh.relationship.enabled.v1":false}).then(()=>true)');
  await wait('!document.querySelector(".xrh-relationship-badge-v1")');
  await set(true);await wait('document.querySelectorAll(".xrh-discovery-entry-v1").length===1');
  assert.ok((await status()).includes("ready"));
  assert.equal(await evaluate('document.querySelector("[role=tablist]").firstElementChild.matches(".xrh-discovery-entry-v1")'),true);
  await evaluate('document.querySelector(".xrh-discovery-entry-v1").click();true');
  await wait('document.querySelectorAll("[data-xrh-discovery-search=true]").length===5');
  assert.equal(await evaluate('new URL(document.querySelector("[data-xrh-discovery-search=true]").href).searchParams.get("q").includes("-filter:follows")'),true);
  assert.equal(await evaluate('new URL(document.querySelector("[data-xrh-discovery-search=true]").href).searchParams.get("f")'),"live");
  await evaluate('document.querySelector(".xrh-discovery-entry-v1").click();true');
  await wait('!document.querySelector(".xrh-discovery-panel-v1")');
  await evaluate('document.querySelector(".xrh-discovery-entry-v1").remove();true');
  await wait('document.querySelectorAll(".xrh-discovery-entry-v1").length===1');
  assert.equal(await evaluate('document.querySelector("[data-pinned-timeline=for-you]").getAttribute("aria-selected")'),"true");
  await set(false);await wait('!document.querySelector(".xrh-discovery-entry-v1")');
  assert.equal(await evaluate('getComputedStyle(document.getElementById("urt:home:one")).display!=="none"'),true);
  assert.ok(fixtureRequests.includes(url));assert.ok(!fixtureRequests.some(u=>u.includes("SearchTimeline")));
 },{extensionPath,fixtureUrl:url});
});
