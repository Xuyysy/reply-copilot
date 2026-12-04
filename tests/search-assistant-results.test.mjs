import test from "node:test";import assert from "node:assert/strict";import {nativeBlue,summarize} from "../staging/search-assistant/results.js";
function fixture(handle,blue,following,id="1"){
 const badge={closest:s=>s==="article"?surface:null,getAttribute:k=>k==="fill"?blue:null,style:{},querySelector:()=>null,querySelectorAll:()=>[]};
 const name={isConnected:true,querySelectorAll:()=>blue?[badge]:[]};
 const surface={isConnected:true,contains:x=>x===name,identity:{statusId:id,sourceUrl:"https://x.com/"+handle+"/status/"+id}};
 return {surface,name,handle,following,followsYou:null};
}
test("only explicit owned blue badge is confirmed; absence is unknown",()=>{const a=fixture("alice","#1d9bf0",false);assert.equal(nativeBlue(a.name,a.surface),true);const b=fixture("bob",null,false);assert.equal(nativeBlue(b.name,b.surface),null);});
test("strict candidates require canonical author and explicit not-following, deduplicate",()=>{globalThis.ZaneReplyCopilotContent={postExtractor:{postIdentity:s=>s.identity}};try{const rows=[fixture("alice","#1d9bf0",false),fixture("alice","#1d9bf0",false,"2"),fixture("bob","#1d9bf0",true),fixture("carol","#1d9bf0",null),fixture("dave",null,false),fixture("viewer","#1d9bf0",false),fixture("eve","#1d9bf0",false)];rows[6].surface.identity.sourceUrl="https://x.com/other/status/1";const r=summarize(rows,{blue:true,relationship:"not-following"},"viewer");assert.deepEqual(r.matches.map(x=>x.handle),["alice"]);assert.equal(r.unknown,2);assert.equal(r.excluded,2);assert.equal(r.total,5);}finally{delete globalThis.ZaneReplyCopilotContent;}});
