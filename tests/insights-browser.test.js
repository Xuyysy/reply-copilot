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
 const win={document,location:{href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener(){},removeEventListener(){}};
 const article=document.createElement("article");article.dataset.testid="tweet";article.innerHTML='<div data-testid="User-Name"><a href="https://x.com/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span><a href="https://x.com/alice/status/123"><time datetime="'+new Date(Date.now()-10*60000).toISOString()+'"></time></a></div><div data-testid="tweetText">post</div><button data-testid="reply" aria-label="8 replies"></button><button data-testid="like" aria-label="100 likes"></button><button data-testid="retweet" aria-label="10 reposts"></button><button data-testid="bookmark" aria-label="2 bookmarks"></button><a href="https://x.com/alice/status/123/analytics" aria-label="20000 views"></a>';root.append(article);
 const hover=document.createElement("div");hover.dataset.testid="HoverCard";hover.innerHTML='<div data-testid="User-Name"><a href="https://x.com/alice">@alice</a></div><a href="https://x.com/alice/followers">12,800 Followers</a><a href="https://x.com/alice/following">320 Following</a><span data-testid="UserJoinDate">Joined November 2022</span>';document.body.append(hover);
 const stop=mountInsights({win,api:{},subscribe:(_,f)=>{change=f;return ()=>{change=null}}});change({accounts:true,posts:true,relationships:true});await tick();
 const text=(kind)=>article.querySelector('.xrh-insight-v1[data-kind="'+kind+'"]')?.textContent??"";
 const out={account:text("account").includes("12.8K 粉丝")&&text("account").includes("粉关比 40:1")&&text("account").includes("他关注我"),post:text("post").includes("浏览/回复 2500")&&text("post").includes("早期互动机会"),native:!!article.querySelector('[data-testid="reply"]')};
 hover.remove();await tick();out.cache=text("account").includes("12.8K");
 change({accounts:false,relationships:false,posts:true});await tick();out.independent=!text("account")&&Boolean(text("post"));
 viewer.href="https://x.com/other";await tick();change({accounts:true,relationships:true,posts:false});await tick();out.noStale=!text("account").includes("12.8K");
 change({accounts:false,relationships:false,posts:false});out.off=!document.querySelector(".xrh-insight-v1");stop();out.noRequests=requests===0&&change===null;
 return out;
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});
