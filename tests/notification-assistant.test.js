import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source=fs.readFileSync(new URL("../content/notification-assistant.js",import.meta.url),"utf8");
test("notification module parses and is wired to manifest after the native reply flow",()=>{
  assert.doesNotThrow(()=>new vm.Script(source));
  const manifest=JSON.parse(fs.readFileSync(new URL("../manifest.json",import.meta.url),"utf8"));
  const scripts=manifest.content_scripts[0].js;
  assert.ok(scripts.indexOf("content/notification-assistant.js")>scripts.indexOf("content/content-script.js"));
});
test("notification adapter never programmatically sends or clicks a native reply",()=>{
  assert.doesNotMatch(source,/\.click\s*\(|fetch\s*\(|sendMessage\s*\(|tweetButton|XMLHttpRequest/);
  assert.match(source,/api\.postExtractor\.extractPost/);
  assert.match(source,/api\.replyDetector\.isReplyControl/);
  assert.match(source,/e\.isTrusted/);
});

test("native type mapping and conservative filters",()=>{
  const api={};
  const window={};window.top=window;
  const doc={body:{},querySelectorAll:()=>[],addEventListener(){}};
  const context={window,document:doc,location:{pathname:"/home"},ZaneReplyCopilotContent:api,MutationObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){}};
  window.addEventListener=()=>{};
  vm.runInNewContext(source,context);
  const {classifyIcon,classifyModernIcon,classifyHeading,consensus,replyEvidence,shouldHide,createSelection,outerNotificationRow}=api.notificationFilters;
  assert.equal(classifyModernIcon("icon-repost-fill"),"repost");
  const column={};
  const outer={parentElement:column,matches:()=>true};
  const inner={parentElement:outer,matches:()=>true};
  const article={parentElement:inner,matches:()=>false};
  assert.equal(outerNotificationRow(article,column),outer);
  const bareColumn={};
  const bareArticle={parentElement:bareColumn,matches:()=>false};
  assert.equal(outerNotificationRow(bareArticle,bareColumn),bareArticle);
  assert.equal(classifyModernIcon("icon-heart-fill"),"like");
  assert.equal(classifyModernIcon("icon-person-fill"),"follow");
  assert.equal(classifyModernIcon("icon-repost"),"unknown");
  assert.equal(classifyHeading("retweeted your tweet"),"repost");
  const selection=createSelection();
  selection.set("alice","/notifications","unreplied");
  assert.equal(selection.get("alice","/notifications"),"unreplied");
  assert.equal(selection.get("bob","/notifications"),"all");
  assert.equal(selection.get("alice","/notifications/mentions"),"all");
  selection.set("alice","/notifications","like");
  assert.equal(selection.get("alice","/notifications"),"like");
  const staleStore=new Map([["xrh.notification.filter.v1:alice:/notifications","repost"]]);
  assert.equal(createSelection({getItem:k=>staleStore.get(k)}).get("alice","/notifications"),"all");
  assert.equal(classifyIcon("M20.884 13.19c-1.351 2.48-4.00 rest"),"like");
  assert.equal(classifyIcon("M17.863 13.44c1.477 1.58 2.366 rest"),"follow");
  assert.equal(classifyIcon("M4.75 3.79l4.603 4.3-1.706 1.8 rest"),"repost");
  assert.equal(classifyIcon("new icon"),"unknown");
  assert.equal(classifyHeading("liked 3 of your posts"),"like");
  assert.equal(classifyHeading("followed you"),"follow");
  assert.equal(classifyHeading("转发了你的帖子"),"repost");
  assert.equal(classifyHeading("I liked your post yesterday"),"unknown");
  assert.equal(consensus(["like","follow"]),"unknown");
  assert.equal(consensus(["like","unknown"]),"like");
  for(const label of ["0 Replies. Reply","0 replies","０ 回复","0件の返信"])assert.equal(replyEvidence(label),"unreplied",label);
  for(const label of ["Reply","",null,"1 Reply","2 Replies. Reply","0.1K replies","0 likes, 2 replies","Replying to @a"])assert.equal(replyEvidence(label),"unknown",String(label));
  assert.equal(shouldHide("unreplied","reply","unreplied"),false);
  assert.equal(shouldHide("unreplied","reply","unknown"),true);
  assert.equal(shouldHide("unreplied","reply",false),true);
  assert.equal(shouldHide("unreplied","like","unreplied"),true);
  assert.equal(shouldHide("like","unknown",null),true);
  assert.equal(shouldHide("like","follow",null),true);
  assert.equal(shouldHide("like","like",null),false);
  assert.equal(shouldHide("all","unknown",null),false);
});

test("notification filters add no per-card actions or local processing storage",()=>{
  assert.doesNotMatch(source,/data-xrh-notification-actions|查看原帖|标记已处理|状态不可用|chrome\.storage|article\.append\(/);
});

test("clickable notification summary is not confused with a nested action button",()=>{
  const api={};
  const window={addEventListener(){}};window.top=window;
  vm.runInNewContext(source,{window,document:{body:{},addEventListener(){}},location:{pathname:"/home"},ZaneReplyCopilotContent:api,MutationObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){}});
  const root={contains:()=>true,matches:()=>true};
  const eventIcon={parentElement:root,matches:()=>false};
  const action={parentElement:root,matches:()=>true};
  const actionIcon={parentElement:action,matches:()=>false};
  assert.equal(api.notificationFilters.headerNode(eventIcon,root),true);
  assert.equal(api.notificationFilters.headerNode(actionIcon,root),false);
  assert.equal(api.notificationFilters.headerNode(eventIcon,{contains:()=>false}),false);
});

test("grouped notification headings and tab-scoped reload restoration",()=>{
  const api={};
  const window={addEventListener(){}};window.top=window;
  vm.runInNewContext(source,{window,document:{body:{},addEventListener(){}},location:{pathname:"/home"},ZaneReplyCopilotContent:api,MutationObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){}});
  const {classifyHeading,createSelection}=api.notificationFilters;
  for(const [raw,kind] of [
    ["and 6 others liked your post·","like"],
    ["and 6 others followed you·","follow"],
    ["and 1 other reposted your reply ·","repost"],
    ["and 2 others retweeted your tweet •","repost"],
    ["and 2 others liked your idea","unknown"],
    ["I reposted your post·","unknown"]
  ])assert.equal(classifyHeading(raw),kind,raw);
  const map=new Map();
  const tabStore={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  createSelection(tabStore).set("alice","/notifications","unreplied");
  const restored=createSelection(tabStore);
  assert.equal(restored.get("alice","/notifications"),"unreplied");
  assert.equal(restored.get("bob","/notifications"),"all");
  assert.equal(restored.get("alice","/notifications/mentions"),"all");
  map.set("xrh.notification.filter.v1:charlie:/notifications","invalid");
  assert.equal(restored.get("charlie","/notifications"),"all");
  const blocked=createSelection({getItem(){throw Error("blocked")},setItem(){throw Error("blocked")}});
  assert.equal(blocked.get("alice","/notifications"),"all");
  blocked.set("alice","/notifications","like");
  assert.equal(blocked.get("alice","/notifications"),"like");
});

test("modern notification rows remain measurable and page-world sizing is wired",()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL("../manifest.json",import.meta.url),"utf8"));
  assert.ok(manifest.content_scripts.some(x=>x.world==="MAIN"&&x.js.includes("content/notification-row-sizing.js")));
  assert.match(source,/li\[data-index\]\[data-xrh-notification-filtered\]\{height:1px!important/);
  assert.match(source,/li\[data-index\]\[data-xrh-notification-filtered\] > \*\{display:none!important/);
  assert.match(source,/!node\.hasAttribute\(filterMarker\)/);
});

test("an event icon can itself be the sole virtual-row child",()=>{
  const api={},window={addEventListener(){}};window.top=window;
  vm.runInNewContext(source,{window,document:{body:{},addEventListener(){}},location:{pathname:"/home"},ZaneReplyCopilotContent:api,MutationObserver:class{observe(){}},setTimeout:()=>1,clearTimeout(){}});
  const icon={matches:s=>s==="[data-icon]",getAttribute:()=>"icon-repost-fill",querySelector:()=>null};
  assert.equal(api.notificationFilters.modernIcon(icon),icon);
  assert.equal(api.notificationFilters.modernIcon({matches:()=>false,querySelector:()=>icon}),icon);
});
