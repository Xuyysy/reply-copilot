import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
test("packaged Staging insights use restricted preferences and one inline badge without Discovery",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home";
 const html='<main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><article data-testid="tweet" style="width:600px"><div data-testid="User-Name" style="display:flex;align-items:center;height:24px;gap:4px"><a href="/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span></div><div data-testid="tweetText">native post</div></article></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests,call})=>{
  await call("Page.bringToFront");
  const status=()=>evaluateExtension('chrome.tabs.query({}).then(tabs=>Promise.all(tabs.filter(t=>Number.isInteger(t.id)).map(t=>chrome.tabs.sendMessage(t.id,{type:"XRH_INSIGHTS_STATUS_V1"},{frameId:0}).catch(()=>null)))).then(rows=>rows.filter(Boolean).map(r=>r.status))');
  const wait=async expr=>{for(let i=0;i<200;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Fixture state not reached: "+expr+"; states="+JSON.stringify(await status())+"; visibility="+await evaluate("document.visibilityState"));};
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  await wait('document.querySelector(".xrh-insight-v1")?.title.includes("他关注我")');
  assert.equal(await evaluate('document.querySelectorAll("article .xrh-insight-v1").length'),1);
  assert.ok((await status()).includes("ready"));
  assert.equal(await evaluate('document.querySelector(".xrh-insight-v1").getBoundingClientRect().width<=96'),true);
  const set=enabled=>evaluateExtension('chrome.storage.local.set({"xrh.insights.settings.v1":{relationships:'+enabled+',accounts:false,posts:false}}).then(()=>true)');
  await set(false);await wait('!document.querySelector(".xrh-insight-v1")');
  await set(true);await wait('document.querySelector(".xrh-insight-v1")?.title.includes("他关注我")');
  assert.equal(await evaluate('!document.querySelector(".xrh-discovery-entry-v1")'),true);
  assert.ok(fixtureRequests.includes(url));assert.ok(!fixtureRequests.some(u=>u.includes("SearchTimeline")));
 },{extensionPath,fixtureUrl:url});
});
