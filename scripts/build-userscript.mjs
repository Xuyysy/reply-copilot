import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
// Preserve the already-reviewed mobile snapshot without replacing desktop's live content modules.
const ref=resolve(process.argv[2]||resolve(root,'userscript/reference'));
const files={'post-extractor.js':'3ca1483fb2c6ca150cace73d394094344af4cc12','reply-detector.js':'0f6d55f9a729e0ae3c3a9c8fa3896b6a2e31990d','composer-adapter.js':'32c4e72a0166a23b0755ad84f9ee0bf2dcd9185a'};
const shared=Object.entries(files).map(([p,sha])=>{const b=readFileSync(resolve(ref,'content',p));if(createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')!==sha)throw Error(`Unreviewed source: ${p}`);return b.toString('utf8');});
const meta=`// ==UserScript==\n// @name X Reply Helper - iOS Mock PoC\n// @namespace https://app.x-reply-helper.top/poc/ios\n// @version 0.0.1\n// @description LOCAL MOCK TEST ONLY. Do not publish test drafts.\n// @match https://x.com/*\n// @match https://twitter.com/*\n// @match https://www.x.com/*\n// @match https://www.twitter.com/*\n// @run-at document-idle\n// @inject-into content\n// @grant GM.setClipboard\n// @noframes\n// ==/UserScript==\n`;
const code=meta+'\n(()=>{\n"use strict";\nconst globalThis=Object.create(null);\n'+shared.join('\n')+'\n'+readFileSync(resolve(root,'userscript/mobile-inline-poc.js'),'utf8')+'\n})();\n';
const out=resolve(root,'dist/userscript-staging/x-reply-helper-staging.user.js');mkdirSync(dirname(out),{recursive:true});writeFileSync(out,code);console.log(out);console.log('SHA256 '+createHash('sha256').update(code).digest('hex'));
