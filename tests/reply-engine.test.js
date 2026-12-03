import test from "node:test";
import assert from "node:assert/strict";
import { ReplyEngine } from "../services/reply-engine.js";
import { validOutput } from "./helpers.js";

test("engine passes persona and history into the AI client and parses result", async () => {
  let input; let persona;
  const engine = new ReplyEngine({ aiClient: { async generateReplyAnalysis(value) { input = value; return JSON.stringify(validOutput); } }, historyService: { async getRecent() { return [{ reply: "chosen" }]; }, async getStats() { return {}; } }, persona: { identity: "Zane" } });
  persona = engine.persona;
  const result = await engine.generate({ sourceText: "Post text" });
  assert.equal(result.recommendation, "reply"); assert.ok(input.system.includes(persona.identity)); assert.ok(input.user.includes("chosen"));
});
test("engine validates request and propagates AI errors", async () => {
  const historyService = { async getRecent() { return []; }, async getStats() { return {}; } };
  const engine = new ReplyEngine({ aiClient: { async generateReplyAnalysis() { throw new Error("network"); } }, historyService });
  await assert.rejects(engine.generate({ sourceText: "  " }), /Select some text/);
  await assert.rejects(engine.generate({ sourceText: "ok" }), /network/);
});

test("explicit structured hosted route omits only unused local prompts and preserves the exact wire body", async()=>{
 const {HostedAIClient}=await import("../services/hosted-ai-client.js");
 const {DEFAULT_VOICE_PROFILE}=await import("../domain/voice-profile.js");
 const requests=[],inputs=[];
 const historyService={async getRecent(){throw Error("unexpected duplicate history read")},async getStats(){throw Error("unexpected duplicate stats read")}};
 const client=new HostedAIClient({config:{hostedApiUrl:"https://fixture.invalid",requestTimeoutMs:3000},accountClient:{async request(path,options){requests.push({path,body:options.body});return path==="/v1/ai/generate"?{raw:JSON.stringify(validOutput)}:{quota:{totalRemaining:2}};}}});
 const engine=new ReplyEngine({aiClient:{async generateReplies(input){inputs.push(input);return client.generateReplies(input);}},historyService});
 const request={postContext:{text:"Synthetic post 中文",url:"https://x.com/fixture/status/1"},voiceProfile:DEFAULT_VOICE_PROFILE,recentHistory:[{style:"natural",reply:"Earlier response"}],requestId:"00000000-0000-4000-8000-000000000001"};
 const opts={styleStats:{natural:2},replyStyle:"natural-friendly"};
 const before=await engine.generateReplies(request,opts);
 const after=await engine.generateReplies(request,{...opts,structuredInputOnly:true});
 assert.deepEqual(before,after);
 assert.equal(typeof inputs[0].system,"string");assert.equal(typeof inputs[0].user,"string");
 assert.equal(Object.hasOwn(inputs[1],"system"),false);assert.equal(Object.hasOwn(inputs[1],"user"),false);
 assert.deepEqual(requests.slice(0,2),requests.slice(2));
});
