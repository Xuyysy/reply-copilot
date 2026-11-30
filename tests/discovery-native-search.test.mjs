import test from "node:test";
import assert from "node:assert/strict";
import {buildNativeSearchLinks} from "../staging/discovery/native-search.js";
test("native search link uses a fixed X origin, latest mode and saved language",()=>{
 for(const lang of ["all","zh","en"]){
  const [item]=buildNativeSearchLinks([],lang),u=new URL(item.url);
  assert.equal(u.origin,"https://x.com");assert.equal(u.pathname,"/search");assert.equal(u.searchParams.get("f"),"live");
  assert.equal(u.searchParams.get("q"),"filter:blue_verified -filter:replies -filter:retweets"+(lang==="all"?"":" lang:"+lang));
  assert.deepEqual([...u.searchParams.keys()],["q","src","f"]);
 }
});
test("optional groups are individually encoded; reject injected operators and unknown language",()=>{
 const list=buildNativeSearchLinks([["AI","Agent"],["创业"]],"zh");
 assert.equal(list.length,2);
 assert.equal(new URL(list[0].url).searchParams.get("q"),'("AI" OR "Agent") filter:blue_verified -filter:replies -filter:retweets lang:zh');
 assert.equal(new URL(list[1].url).searchParams.get("q"),'("创业") filter:blue_verified -filter:replies -filter:retweets lang:zh');
 assert.throws(()=>buildNativeSearchLinks([["x&f=top"]],"en"));assert.throws(()=>buildNativeSearchLinks([],"ja"));
});
