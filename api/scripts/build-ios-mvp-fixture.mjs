// Explicit local-only integration artifact. Not included in existing
// simulator install, staging extension, or release packaging.
import {buildSync} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve} from "node:path";
const root=fileURLToPath(new URL("../../",import.meta.url));
function replace(s,a,b){if(s.split(a).length!==2)throw Error("Unexpected pinned fixture source");return s.replace(a,b);}
export function buildLocalMvpFixture(){
 execFileSync(process.execPath,[resolve(root,"scripts/build-userscript.mjs")],{cwd:root});
 const mock=readFileSync(resolve(root,"dist/userscript-staging/x-reply-helper-staging.user.js"),"utf8");
 const split="// ==/UserScript==\n";
 if(mock.split(split).length!==2)throw Error("Unexpected mock metadata");
 const bundled=buildSync({entryPoints:[resolve(root,"userscript/phase1/local-gm-session.mjs")],bundle:true,write:false,platform:"browser",format:"iife",globalName:"RhLocalMvp",target:"safari18"}).outputFiles[0].text;
 const meta="// ==UserScript==\n// @name Reply Helper LOCAL MVP fixture ONLY\n// @namespace reply-helper-ci-local-mvp\n// @version 0.0.1\n// @match http://127.0.0.1/*\n// @run-at document-idle\n// @inject-into content\n// @grant GM.getValue\n// @grant GM.setValue\n// @grant GM.setClipboard\n// @noframes\n"+split;
 let body=mock.split(split)[1];
 body=replace(body,'(()=>{\n"use strict";\nconst globalThis=Object.create(null);',
  '(async()=>{\n"use strict";\nconst actual=window.location;\n'+
  'if(window.top!==window||actual.origin!=="http://127.0.0.1:18765"||!/^\\/rh-mvp\\/[0-9a-f]{32}\\/reply$/.test(actual.pathname)||actual.search||actual.hash)return;\n'+
  'const globalThis=Object.create(null);\nconst location=Object.freeze({href:"https://x.com/home",hostname:"x.com"});\n'+bundled);
 body=replace(body,'const localMvp=null;',
  'const localMvp=await RhLocalMvp.createLocalGmSession({gm:GM,fetchImpl:fetch.bind(window),randomUUID:()=>crypto.randomUUID(),locks:navigator.locks});');
 return meta+body;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const output=resolve(root,"dist/userscript-staging/local-mvp-fixture.user.js");
 writeFileSync(output,buildLocalMvpFixture());
 console.log("LOCAL MVP FIXTURE ONLY",output);
}
