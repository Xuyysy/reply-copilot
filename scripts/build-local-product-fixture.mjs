// A deliberately separate, local-only fixture artifact. Never distribute.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const dir=resolve('dist/userscript-staging');
const original=readFileSync(resolve(dir,'x-reply-helper-staging.user.js'),'utf8');
const split='// ==/UserScript==\n';
if(original.split(split).length!==2)throw Error('Unexpected product metadata');
const body=original.split(split)[1];
const anchor='const globalThis=Object.create(null);';
if(body.split(anchor).length!==2)throw Error('Unexpected product wrapper');
const isolated=body.replace(anchor,anchor+'\nconst location=Object.freeze({href:"https://x.com/home",hostname:"x.com"});');
const metadata='// ==UserScript==\n// @name Reply Helper LOCAL Safari fixture ONLY\n// @namespace reply-helper-ci-local-product\n// @version 0.0.1\n// @match http://127.0.0.1/*\n// @run-at document-idle\n// @inject-into content\n// @grant GM.setClipboard\n// @noframes\n'+split;
const guard='(()=>{\nconst actual=window.location;\nif(window.top!==window||actual.origin!=="http://127.0.0.1:18765"||!/^\\/rh-product\\/[0-9a-f]{32}\\/(textarea|contenteditable|draft|attachment)$/.test(actual.pathname)||actual.search||actual.hash)return;\n';
const result=metadata+guard+isolated+'\n})();\n';
const output=resolve(dir,'local-product-fixture.user.js');
writeFileSync(output,result);
console.log('LOCAL PRODUCT FIXTURE ONLY SHA256 '+createHash('sha256').update(result).digest('hex'));
