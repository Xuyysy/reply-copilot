import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../content/profile-unreplied.js", import.meta.url), "utf8");
const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

test("own-profile filter opens X's native conversation search for a specific post", () => {
  assert.doesNotThrow(() => new vm.Script(source));
  assert.ok(manifest.content_scripts.some(entry =>
    entry.world === "MAIN" && entry.run_at === "document_idle" &&
    entry.js.includes("content/profile-unreplied.js")
  ));
  assert.match(source, /conversation_id:/);
  assert.match(source, /filter:replies/);
  assert.match(source, /event\.isTrusted/);
  assert.match(source, /parentId === task\.rootId/);
});

test("unreplied panel removes a comment when an owner reply appears, without hiding X rows", () => {
  assert.match(source, /answered\.add\(parent\.id\)/);
  assert.match(source, /pending = rootComments\.filter\(item => !answered\.has\(item\.id\)\)/);
  assert.match(source, /滚动下方搜索结果继续加载/);
  assert.doesNotMatch(source, /display:\s*none|visibility:\s*hidden/);
  assert.doesNotMatch(source, /\.click\s*\(|fetch\s*\(|XMLHttpRequest/);
});
