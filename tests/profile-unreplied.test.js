import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../content/profile-unreplied.js", import.meta.url), "utf8");
const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

test("own-post detail view shows its unreplied filter directly below the post", () => {
  assert.doesNotThrow(() => new vm.Script(source));
  assert.ok(manifest.content_scripts.some(entry =>
    entry.world === "MAIN" && entry.run_at === "document_idle" &&
    entry.js.includes("content/profile-unreplied.js")
  ));
  assert.match(source, /function detailRoute\(\)/);
  assert.match(source, /insertAdjacentElement\("afterend", panel\)/);
  assert.doesNotMatch(source, /location\.href\s*=/);
  assert.doesNotMatch(source, /\/search\?/);
  assert.match(source, /event\.isTrusted/);
  assert.match(source, /parentId === task\.rootId/);
});

test("inline unreplied panel removes a comment when an owner reply appears, without hiding X rows", () => {
  assert.match(source, /answered\.add\(parent\.id\)/);
  assert.match(source, /pending = rootComments\.filter\(item => !answered\.has\(item\.id\)\)/);
  assert.match(source, /向下滚动此帖回复继续加载/);
  assert.doesNotMatch(source, /display:\s*none|visibility:\s*hidden/);
  assert.doesNotMatch(source, /\.click\s*\(|fetch\s*\(|XMLHttpRequest/);
});
