// Read-only verifier of offline synthetic Test Lab artifacts.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {pngInfo} from "../tests/helpers/extension-test-lab.js";
export const EXPECTED={
 "search-layout-matrix":["light-1440x900","light-1280x720","light-1920x1080","light-1024x768","dark-narrow","clipped-sidebar-recovery","compose-recovered"],
 "search-personal-workflow":["saved-and-reloaded","native-query"]
};
export function verifyCase(dir,name,labels,sha){
 const errors=[],images=[];let report;
 try{report=JSON.parse(readFileSync(join(dir,name,"report.json"),"utf8"));}catch(e){return {name,status:"missing",errors:["Missing or invalid report"],images};}
 if(report.schemaVersion!==2||report.name!==name||report.fixtureOnly!==true)errors.push("Invalid report identity");
 if(sha&&report.sourceSha!==sha)errors.push("Wrong source SHA");
 if(report.status!=="passed")errors.push("Case did not pass");
 if(typeof report.browser!=="string"||!report.browser||!Number.isFinite(report.durationMs))errors.push("Missing browser/timing");
 const steps=Array.isArray(report.steps)?report.steps:[];
 for(const label of labels){
  const matches=steps.filter(s=>s.label===label),s=matches[0];
  if(matches.length!==1||!s||typeof s.screenshot!=="string"||!/^\d{2,4}\.png$/.test(s.screenshot)){errors.push("Missing unique screenshot: "+label);continue;}
  try{
   const info=pngInfo(readFileSync(join(dir,name,s.screenshot)));
   if(info.sha256!==s.image?.sha256||info.width!==s.image?.width||info.height!==s.image?.height||info.bytes!==s.image?.bytes)throw Error("Image metadata mismatch");
   if(s.viewport&&(info.width!==s.viewport.w||info.height!==s.viewport.h))throw Error("Viewport mismatch");
   if(!Array.isArray(s.captureAttempts)||s.captureAttempts.at(-1)?.status!=="passed")throw Error("Missing successful capture record");
   images.push({label,file:s.screenshot,...info,retries:s.captureAttempts.length-1});
  }catch(e){errors.push(label+": "+e.message);}
 }
 return {name,status:errors.length?"failed":"passed",durationMs:report.durationMs,browser:report.browser,errors,images,diagnostics:report.diagnostics};
}
export function verifyLab(dir,sha,expected=EXPECTED){
 const cases=Object.entries(expected).map(([name,labels])=>verifyCase(dir,name,labels,sha));
 return {schemaVersion:1,sourceSha:sha??null,status:cases.every(c=>c.status==="passed")?"passed":"failed",cases};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=process.env.XRH_TEST_LAB_DIR;if(!dir)throw Error("XRH_TEST_LAB_DIR is required");
 mkdirSync(dir,{recursive:true});const result=verifyLab(dir,process.env.SOURCE_SHA||process.env.GITHUB_SHA);
 writeFileSync(join(dir,"summary.json"),JSON.stringify(result,null,2));
 console.log("## Extension Test Lab — "+result.status);
 for(const c of result.cases){console.log("- "+c.name+": "+c.status+"; "+c.images.length+" verified screenshots; "+c.images.reduce((a,x)=>a+x.retries,0)+" capture retries; "+(c.durationMs??0)+" ms");for(const e of c.errors)console.log("  - "+e);}
 if(result.status!=="passed")process.exitCode=1;
}
