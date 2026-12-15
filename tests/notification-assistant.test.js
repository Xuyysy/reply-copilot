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
  const doc={body:{},querySelectorAll:()=>[]};
  const context={window,document:doc,location:{pathname:"/home"},ZaneReplyCopilotContent:api,MutationObserver:class{observe(){}},chrome:{storage:{onChanged:{addListener(){}}}},setTimeout:()=>1,clearTimeout(){}};
  window.addEventListener=()=>{};
  vm.runInNewContext(source,context);
  const {classifyIcon,shouldHide}=api.notificationFilters;
  assert.equal(classifyIcon("M20.884 13.19c-1.351 2.48-4.00 rest"),"like");
  assert.equal(classifyIcon("M17.863 13.44c1.477 1.58 2.366 rest"),"follow");
  assert.equal(classifyIcon("M4.75 3.79l4.603 4.3-1.706 1.8 rest"),"repost");
  assert.equal(classifyIcon("new icon"),"unknown");
  assert.equal(shouldHide("pending","reply",true),true);
  assert.equal(shouldHide("pending","reply",false),false);
  assert.equal(shouldHide("done","reply",null),false);
  assert.equal(shouldHide("done","reply",true),false);
  assert.equal(shouldHide("like","unknown",null),false);
  assert.equal(shouldHide("like","follow",null),true);
  assert.equal(shouldHide("all","reply",true),false);
});
