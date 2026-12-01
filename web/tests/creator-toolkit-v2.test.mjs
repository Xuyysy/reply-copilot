import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../src/"+p,import.meta.url),"utf8");
test("creator toolkit shares bilingual registry and updates across routes",()=>{
 const data=read("data/features.ts");
 assert.deepEqual([...data.matchAll(/slug:"([^"]+)"/g)].map(m=>m[1]),["post-insights","account-insights","ai-reply","creator-momentum"]);
 assert.match(data,/version:"0.3.25"/);
 assert.ok(read("components/home/FeatureGrid.astro").includes("features.map"));
 assert.ok(read("pages/features/[slug].astro").includes("getStaticPaths"));
 assert.ok(read("pages/features/index.astro").includes("<FeatureGrid/>"));
 assert.ok(read("pages/changelog.astro").includes("<LatestUpdates/>"));
 assert.match(read("pages/guide.astro"),/insights-guide/);
 assert.match(read("pages/faq.astro"),/洞察功能常见问题/);
 assert.match(read("pages/privacy.astro"),/不将这些洞察数据上传至服务器/);
 assert.ok(read("pages/pricing.astro").includes('href="/features/"'));
 assert.ok(read("layouts/Base.astro").includes('!isAdminPage && <a class="toolkit-nav"'));
});
