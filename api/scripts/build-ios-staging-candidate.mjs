// Staging acceptance candidate, not a deploy or release command.
// Builds only on explicit invocation; the test suite uses the in-memory export.
import {buildSync} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
const root=fileURLToPath(new URL("../../",import.meta.url));
function replace(s,a,b){if(s.split(a).length!==2)throw Error("Unexpected pinned source");return s.replace(a,b);}
export function buildStagingIosCandidate(){
 execFileSync(process.execPath,[resolve(root,"scripts/build-userscript.mjs")],{cwd:root});
 const mock=readFileSync(resolve(root,"dist/userscript-staging/x-reply-helper-staging.user.js"),"utf8");
 const split="// ==/UserScript==\n";
 if(mock.split(split).length!==2)throw Error("Unexpected mock metadata");
 const bundled=buildSync({entryPoints:[resolve(root,"userscript/phase1/local-gm-session.mjs")],bundle:true,write:false,platform:"browser",format:"iife",globalName:"RhStagingMvp",target:"safari18"}).outputFiles[0].text;
 const meta="// ==UserScript==\n// @name X Reply Helper - iOS STAGING ACCEPTANCE ONLY\n// @namespace reply-helper-ios-staging-acceptance\n// @version 0.0.1\n// @description STAGING acceptance only. Do not send test drafts.\n// @match https://x.com/*\n// @run-at document-idle\n// @inject-into content\n// @grant GM.getValue\n// @grant GM.setValue\n// @grant GM.setClipboard\n// @noframes\n"+split;
 let body=mock.split(split)[1];
 body=replace(body,'(()=>{\n"use strict";\nconst globalThis=Object.create(null);',
  '(async()=>{\n"use strict";\nif(window.top!==window||window.location.origin!=="https://x.com")return;\n'+
  'const globalThis=Object.create(null);\n'+bundled);
 body=replace(body,'const localMvp=null;',
  'const localMvp=await RhStagingMvp.createStagingGmSession({gm:GM,fetchImpl:fetch.bind(window),randomUUID:()=>crypto.randomUUID(),locks:navigator.locks});');
 // Deliberately retain the existing TEST DRAFT / DO NOT SEND prefix,
 // explicit candidate choice and all editor protection checks.
 return meta+body.replaceAll("本地测试：","Staging 验收：");
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=="--acceptance-candidate")throw Error("Explicit --acceptance-candidate required");
 const output=resolve(root,"dist/userscript-staging/x-reply-helper-ios-staging-acceptance.user.js");
 const code=buildStagingIosCandidate();
 writeFileSync(output,code);
 console.log("STAGING ACCEPTANCE ONLY",output);
 console.log("SHA256 "+createHash("sha256").update(code).digest("hex"));
}
