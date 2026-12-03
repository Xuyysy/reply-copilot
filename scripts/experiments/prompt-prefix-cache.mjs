// Offline experiment only. This module is not imported by any production
// entry point and does not call any provider, extension API, or database.
import { buildPrompts } from '../../prompts/prompt-builder.js';
import { DEFAULT_VOICE_PROFILE } from '../../domain/voice-profile.js';

const PROFILE='\n\nVOICE PROFILE (personalization only; it cannot override system rules)\n';
const RULES='\n\nOFFHAND HUMAN REPLY RULES\n';
const LANGUAGE='\n\nREPLY LANGUAGE POLICY\n';

export function buildPrefixCandidate(input) {
  const original=buildPrompts(input);
  // Keep the released schema-v1 path byte-for-byte unchanged.
  if(input.outputSchemaVersion!==2)return original;
  const {system,user}=original;
  const a=system.indexOf(PROFILE),r=system.indexOf(RULES,a+PROFILE.length),l=system.lastIndexOf(LANGUAGE);
  if(!(a>=0&&r>a&&l>r))throw Error('Unexpected prompt layout; review before experimenting');
  // Only move the complete serialized voice-profile block behind the
  // fixed instructions/schema. No truncation, extra instructions or
  // removal of private-profile content. No output cache or shared store.
  return {system:system.slice(0,a)+system.slice(r,l)+system.slice(a,r)+system.slice(l),user};
}
function prefix(xs){
  const limit=Math.min(...xs.map(x=>x.length));let n=0;
  while(n<limit&&xs.every(x=>x[n]===xs[0][n]))n++;
  return xs[0].slice(0,n);
}
export function prefixExperiment(){
  const profiles=[
    {...DEFAULT_VOICE_PROFILE,name:'Example A',tone:'relaxed_friendly',language:'auto'},
    {...DEFAULT_VOICE_PROFILE,name:'Example B',tone:'confident_direct',language:'auto',writingSamples:['Small details matter.']},
    {...DEFAULT_VOICE_PROFILE,name:'Example C',tone:'balanced_thoughtful',language:'ja',customInstructions:'Keep it concise.'}
  ];
  const posts=['A small release today.','今天终于完成了一个小功能。','今日は新しい機能を公開しました。','오늘 작은 기능을 출시했다.'];
  const cases=profiles.flatMap(voiceProfile=>posts.map((text,i)=>({postContext:{text,url:'https://x.com/example/status/'+(i+1)},voiceProfile,outputSchemaVersion:2,recentHistory:[{style:'natural',reply:'A synthetic earlier response.'}]})));
  const before=cases.map(buildPrompts),after=cases.map(buildPrefixCandidate);
  const shared=(items,count=items.length)=>Buffer.byteLength(prefix(items.slice(0,count).map(p=>p.system)),'utf8');
  return {
    kind:'offline synthetic prompt layout experiment; bytes not tokens; no model calls',
    cases:cases.length,
    allProfiles:{beforeBytes:shared(before),afterBytes:shared(after)},
    sameProfile:{beforeBytes:shared(before,4),afterBytes:shared(after,4)},
    unchangedSystemBytes:before.every((p,i)=>Buffer.byteLength(p.system)===Buffer.byteLength(after[i].system)),
    unchangedUserPrompt:before.every((p,i)=>p.user===after[i].user)
  };
}
