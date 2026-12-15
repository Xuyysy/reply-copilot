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
