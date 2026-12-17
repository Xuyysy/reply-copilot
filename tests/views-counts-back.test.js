import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../content/views-counts-back.js", import.meta.url), "utf8");
const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

test("view count restorer runs in the X main world at document start", () => {
  assert.doesNotThrow(() => new vm.Script(source));
  assert.ok(manifest.content_scripts.some(entry =>
    entry.world === "MAIN" && entry.run_at === "document_start" &&
    entry.matches.includes("https://x.com/*") && entry.matches.includes("https://twitter.com/*") &&
    entry.js.includes("content/views-counts-back.js")
  ));
  assert.deepEqual(manifest.permissions, ["contextMenus", "storage", "sidePanel", "clipboardWrite"]);
  assert.ok(source.includes("api\\.(x|twitter)\\.com"));
  assert.match(source, /startsWith\("\/i\/api\/"\)/);
  assert.doesNotMatch(source, /\bfetch\s*\(\s*["']/);
});

test("view count restores X-style analytics link and uses the MIT attribution", () => {
  assert.match(source, /\/i\/status\/[" ]? \+ id \+ [" ]?\/analytics/);
  assert.match(source, /const native =/);
  assert.match(source, /data-xrh-views-back-count/);
  assert.match(source, /const fromReact =/);
  assert.ok(fs.existsSync(new URL("../third_party/x-view-counts-back/LICENSE", import.meta.url)));
});
