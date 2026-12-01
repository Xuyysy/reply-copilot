import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountInsights} from './staging/insights/runtime.js';import {mountInsightSettings} from './staging/insights/settings.js';window.mountInsights=mountInsights;window.mountInsightSettings=mountInsightSettings;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
const extractor=readFileSync(new URL("../content/post-extractor.js",import.meta.url),"utf8");
test("native account and post cards display only evidence, clean up and remain independent",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><div data-testid='primaryColumn'></div></main><script>"+extractor+"</script><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const root=document.querySelector('[data-testid="primaryColumn"]'),tick=()=>new Promise(r=>setTimeout(r,30));let change,requests=0;window.fetch=()=>{requests++;throw Error("unexpected request");};
 const viewer=document.createElement("a");viewer.dataset.testid="AppTabBar_Profile_Link";viewer.href="https://x.com/viewer";document.body.append(viewer);
 const win={document,getComputedStyle:window.getComputedStyle.bind(window),requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),setTimeout:window.setTimeout.bind(window),clearTimeout:window.clearTimeout.bind(window),location:{href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener(){},removeEventListener(){}};
 const article=document.createElement("article");article.dataset.testid="tweet";article.innerHTML='<div data-testid="User-Name"><a href="https://x.com/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span><a href="https://x.com/alice/status/123"><time datetime="'+new Date(Date.now()-10*60000).toISOString()+'"></time></a></div><div data-testid="tweetText">post</div><button data-testid="reply" aria-label="8 replies"></button><button data-testid="like" aria-label="100 likes"></button><button data-testid="retweet" aria-label="10 reposts"></button><button data-testid="bookmark" aria-label="2 bookmarks"></button><a href="https://x.com/alice/status/123/analytics" aria-label="20000 views"></a>';article.style.width="600px";article.querySelector('[data-testid="User-Name"]').style.cssText="display:flex;align-items:center;gap:4px;height:24px;";root.append(article);const originalHeight=article.getBoundingClientRect().height;
 const hover=document.createElement("div");hover.dataset.testid="HoverCard";hover.innerHTML='<div data-testid="User-Name"><a href="https://x.com/alice">@alice</a></div><a href="https://x.com/alice/followers">12,800 Followers</a><a href="https://x.com/alice/following">320 Following</a><span data-testid="UserJoinDate">Joined November 2022</span>';document.body.append(hover);
 const stop=mountInsights({win,api:{},subscribe:(_,f)=>{change=f;return ()=>{change=null}}});change({accounts:true,posts:true,relationships:true});await tick();
 const badge=()=>article.querySelector(".xrh-insight-v1"),text=()=>badge()?.textContent??"",detail=()=>badge()?.getAttribute("aria-label")??"";
 const initialDetail=detail();const out={account:detail().includes("12.8K 粉丝")&&detail().includes("粉关比 40:1")&&detail().includes("他关注我"),post:detail().includes("浏览/回复 2500")&&detail().includes("早期互动机会：浏览较快、回复较少")&&detail().includes("可见互动率 0.6%"),tooltip:detail().includes("\\n")&&badge()?.getAttribute("aria-label")===detail()&&badge()?.getAttribute("role")==="link",native:!!article.querySelector('[data-testid="reply"]'),one:article.querySelectorAll(".xrh-insight-v1").length===1,compact:badge()?.getBoundingClientRect().width<=96&&article.getBoundingClientRect().height<=originalHeight+1};
 hover.remove();await tick();out.cache=detail().includes("12.8K");out.priority=text().includes("⚡")&&detail().includes("优先考虑回复")&&detail().includes("传播倍数")&&detail().includes("收藏率")&&text().includes("🔥")&&detail().includes("潜力热帖");out.helpTopics=!!badge().querySelector("[data-help-topic=priority]")&&!!badge().querySelector("[data-help-topic=breakout]")&&detail().includes("点击相应标记");
 const original=article.getBoundingClientRect().height;badge().dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));const tip=document.querySelector(".xrh-insight-tooltip-v2");out.instant=!!tip&&tip.textContent.includes("对方关注了你，但你没有关注对方")&&!badge().hasAttribute("title")&&article.getBoundingClientRect().height===original;out.a11y=badge().getAttribute("aria-describedby")===tip?.id;badge().dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}));out.leave=!document.querySelector(".xrh-insight-tooltip-v2");badge().focus();out.focus=!!document.querySelector(".xrh-insight-tooltip-v2");document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));out.escape=!document.querySelector(".xrh-insight-tooltip-v2");badge().blur();
 const control=article.querySelector("button[aria-label=\'Follow @alice\']");control.setAttribute("aria-label","Following @alice");control.textContent="Following";await Promise.resolve();await Promise.resolve();await tick();out.followUpdated=text().includes("↔");control.remove();await tick();out.followRetained=text().includes("↔");
 change({accounts:false,relationships:false,posts:true});await tick();out.independent=!detail().includes("粉丝")&&detail().includes("浏览/回复");
 // A narrow name row that has no spare width must not gain height or lose native label width.
 const name=article.querySelector('[data-testid="User-Name"]');name.style.width="160px";name.style.flexWrap="wrap";
 const oldHeight=article.getBoundingClientRect().height;
 change({accounts:false,relationships:false,posts:true});await tick();out.narrow=article.getBoundingClientRect().height<=oldHeight+1;
 name.style.width="";name.style.flexWrap="";
 viewer.href="https://x.com/other";await tick();change({accounts:true,relationships:true,posts:false});await tick();out.noStale=!detail().includes("12.8K");
 change({accounts:false,relationships:false,posts:false});out.off=!document.querySelector(".xrh-insight-v1");stop();out.noRequests=requests===0&&change===null;
 return {out,initialDetail:initialDetail};
 })()`);assert.ok(Object.values(result.out).every(Boolean),JSON.stringify(result));
 });
});
