import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../content/profile-unreplied.js", import.meta.url), "utf8");
const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

test("own post detail places the filter beside X's reply sort control", () => {
  assert.doesNotThrow(() => new vm.Script(source));
  assert.ok(manifest.content_scripts.some(entry =>
    entry.world === "MAIN" && entry.run_at === "document_idle" &&
    entry.js.includes("content/profile-unreplied.js")
  ));
  assert.match(source, /function sortControl\(column\)/);
  assert.match(source, /sort \|\| root/);
  assert.match(source, /installControl\(sort \|\| root, route\.rootId\)/);
  assert.match(source, /aria-label/);
  assert.match(source, /getAttribute\("title"\)/);
  assert.match(source, /relevance/);
  assert.match(source, /function tweetState\(article, expectedId = null\)/);
  assert.match(source, /fiber\.alternate\?\.memoizedProps/);
  assert.match(source, /fiber\.stateNode\?\.matches\?\.\("li\[data-index\]"\)/);
  assert.doesNotMatch(source, /target\.row && !virtualizerFor\(target\.list\)/);
  assert.match(source, /main \[data-xrh-unreplied-hidden\]/);
  assert.match(source, /aria-pressed/);
  assert.match(source, /筛选未回复/);
  assert.doesNotMatch(source, /location\.href\s*=/);
});

test("filter keeps native unanswered comment cards and hides only known non-results", () => {
  assert.match(source, /function applyFilter\(column, rootId, owner\)/);
  assert.match(source, /item\.parentId === rootId/);
  assert.match(source, /visibleIds\.has\(firstLevelId\)/);
  assert.match(source, /setAttribute\(FILTER_MARK, ""\)/);
  assert.match(source, /removeAttribute\(FILTER_MARK\)/);
  assert.match(source, /if \(!firstLevelId/);
  assert.doesNotMatch(source, /createElement\("section"\)|data-xrh-unreplied-panel/);
  assert.doesNotMatch(source, /fetch\s*\(|XMLHttpRequest|\.click\s*\(/);
});

test("virtualized X rows shrink and restore their measured height", () => {
  assert.match(source, /li\[data-index\]:has/);
  assert.match(source, /height:1px!important;min-height:1px!important;overflow:hidden!important/);
  assert.match(source, /function syncVirtualRows\(column\)/);
  assert.match(source, /virtualizer\.resizeItem\(entry\.index, entry\.height\)/);
  assert.match(source, /const previous = previousHiddenRows\.get\(list\)/);
  assert.doesNotMatch(source, /target\.row && !virtualizerFor\(target\.list\)/);
  assert.match(source, /desired\.add\(target\.item\)/);
});
