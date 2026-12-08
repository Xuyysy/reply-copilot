// Explicitly separate minimal acceptance bundle. No deployment, no release.
import {buildSync} from "esbuild";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve,dirname} from "node:path";
import {createHash} from "node:crypto";
const root=fileURLToPath(new URL("../../",import.meta.url));
const pinned={"post-extractor.js":"3ca1483fb2c6ca150cace73d394094344af4cc12","reply-detector.js":"0f6d55f9a729e0ae3c3a9c8fa3896b6a2e31990d","composer-adapter.js":"32c4e72a0166a23b0755ad84f9ee0bf2dcd9185a"};
export function buildMinimalIosCandidate(){
 const shared=Object.entries(pinned).map(([name,sha])=>{
  const b=readFileSync(resolve(root,"userscript/reference/content",name));
  if(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex")!==sha)throw Error("Unreviewed helper "+name);
  return b.toString("utf8");
 }).join("\n");
 const bundle=buildSync({stdin:{contents:'export {startMinimal} from "./userscript/minimal/reply.mjs"; export {createStagingGmSession} from "./userscript/phase1/local-gm-session.mjs";',resolveDir:root},bundle:true,write:false,platform:"browser",format:"iife",globalName:"RhMinimal",target:"safari18"}).outputFiles[0].text;
 return `// ==UserScript==
// @name X Reply Helper Minimal - STAGING ACCEPTANCE ONLY
// @namespace reply-helper-ios-minimal-acceptance
// @version 0.0.1
// @description Acceptance only. Do not send test drafts.
// @match https://x.com/*
// @run-at document-idle
// @inject-into content
// @grant GM.getValue
// @grant GM.setValue
// @grant GM.setClipboard
// @noframes
// ==/UserScript==
(async()=>{
"use strict";
if(window.top!==window||window.location.origin!=="https://x.com")return;
const globalThis=Object.create(null);
`+shared+"\n"+bundle+`
const session=await RhMinimal.createStagingGmSession({gm:GM,fetchImpl:fetch.bind(window),randomUUID:()=>crypto.randomUUID(),locks:navigator.locks});
RhMinimal.startMinimal({session,api:globalThis.ZaneReplyCopilotContent,gm:GM});
})().catch(()=>{});
`;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=="--acceptance-candidate")throw Error("Explicit --acceptance-candidate required");
 const output=resolve(root,"dist/userscript-staging/x-reply-helper-ios-minimal-acceptance.user.js");
 mkdirSync(dirname(output),{recursive:true});
 const code=buildMinimalIosCandidate();writeFileSync(output,code);
 console.log("UNACCEPTED BUILD ONLY",output,createHash("sha256").update(code).digest("hex"));
}
