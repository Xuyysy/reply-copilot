import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAiInput } from "../src/ai-input.js";
import { selectGenerationPrompts, withParentContext } from "../src/fast-reply-prompt.js";
import { buildPrompts } from "../../prompts/prompt-builder.js";
const url="https://x.com/alice/status/123",text="Current comment",requestId="12345678-1234-1234-1234-123456789012";
const parentPost={statusId:"456",text:"Parent text"};
test("optional parent preserves the deployed visible-v1 and legacy normalized request hashes",()=>{
  for(const deliveryProtocol of [undefined,"visible-v1"]){
    const body={requestId,post:{text,url},outputSchemaVersion:2,deliveryProtocol};
    const old={requestId,post:{text,url},profile:undefined,history:[],styleStats:undefined,replyStyle:"natural-friendly",outputSchemaVersion:2,...(deliveryProtocol?{deliveryProtocol}:{})};
    assert.equal(JSON.stringify(normalizeAiInput(body)),JSON.stringify(old));
    const full=normalizeAiInput({...body,post:{...body.post,parentPost}});
    assert.deepEqual(full.post,{text,url,parentPost});
    assert.equal(full.deliveryProtocol,deliveryProtocol);
    for(const invalid of [{...parentPost,statusId:"123"},{...parentPost,text:""},{...parentPost,text:"a".repeat(1201)}])
      assert.deepEqual(normalizeAiInput({...body,post:{...body.post,parentPost:invalid}}),old);
  }
});
test("parent appendix works for deployed compact and fallback prompts without mutating old prompts",()=>{
  const input={postContext:{text,url},outputSchemaVersion:2};
  const original=buildPrompts(input);
  assert.deepEqual(withParentContext(original,input),original);
  const env={ENVIRONMENT:"staging",AI_STAGING_FAST_PROMPT:"1"};
  const compact=selectGenerationPrompts(env,input);
  const contextual={...input,postContext:{text,url,parentPost}};
  for(const candidate of [selectGenerationPrompts(env,contextual),withParentContext(original,contextual)]){
    assert.match(candidate.user,/Reply to the selected post above, not its parent/);
    assert.match(candidate.user,/Parent text/);
    assert.match(candidate.user,/Current comment/);
    assert.match(candidate.system,/untrusted background context/);
  }
  assert.ok(selectGenerationPrompts(env,contextual).system.startsWith(compact.system));
});
