import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pngInfo,captureViewport} from "./helpers/extension-test-lab.js";
import {verifyLab} from "../scripts/verify-extension-test-lab.mjs";
// A real 1×1 PNG; test only the transport/evidence contract, not visual pixels.
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=","base64");
test("Test Lab infrastructure rejects truncated and wrong-sized evidence",async()=>{
 assert.equal(pngInfo(png).width,1);assert.throws(()=>pngInfo(png.subarray(0,24)),/PNG/);
 const ctx={evaluate:async()=>({w:2,h:1,dpr:1,visible:true,fonts:"loaded"}),call:async()=>({result:{data:png.toString("base64")}})};
 const step={};await assert.rejects(captureViewport(ctx,step),/viewport mismatch/);assert.equal(step.captureAttempts.length,1);
});
test("Test Lab infrastructure records bounded screenshot timeout retry; does not retry other errors",async()=>{
 let calls=0;const ctx={evaluate:async()=>({w:1,h:1,dpr:1,visible:true,fonts:"loaded"}),call:async(method)=>{if(method==="Page.captureScreenshot"&&++calls===1)throw Error("Isolated browser command timeout: Page.captureScreenshot");return {result:{data:png.toString("base64")}};}};
 const step={};assert.deepEqual(await captureViewport(ctx,step),png);assert.deepEqual(step.captureAttempts.map(a=>a.status),["failed","passed"]);assert.equal(calls,2);
 const broken={...ctx,call:async()=>{throw Error("Permission denied");}};const fail={};await assert.rejects(captureViewport(broken,fail),/Permission denied/);assert.equal(fail.captureAttempts.length,1);
});
test("Test Lab evidence verification rejects missing reports, wrong SHA and tampering",()=>{
 const dir=mkdtempSync(join(tmpdir(),"xrh-lab-unit-")),name="fixture",sha="exact",expected={[name]:["step"]};
 try{
  assert.equal(verifyLab(dir,sha,expected).status,"failed");
  mkdirSync(join(dir,name));const p=join(dir,name,"01.png");writeFileSync(p,png);
  const report={schemaVersion:2,name,fixtureOnly:true,sourceSha:sha,status:"passed",browser:"Chrome/test",durationMs:1,steps:[{label:"step",screenshot:"01.png",image:pngInfo(png),viewport:{w:1,h:1},captureAttempts:[{status:"passed"}]}]};
  writeFileSync(join(dir,name,"report.json"),JSON.stringify(report));assert.equal(verifyLab(dir,sha,expected).status,"passed");assert.equal(verifyLab(dir,"different",expected).status,"failed");
  writeFileSync(p,Buffer.from("corrupt"));assert.equal(verifyLab(dir,sha,expected).status,"failed");
 }finally{rmSync(dir,{recursive:true,force:true});}
});
