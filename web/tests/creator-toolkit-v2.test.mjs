import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../src/"+p,import.meta.url),"utf8");
test("creator toolkit shares bilingual registry and updates across routes",()=>{
 const data=read("data/features.ts");
 assert.deepEqual([...data.matchAll(/slug:"([^"]+)"/g)].map(m=>m[1]),["ai-reply","creator-momentum","account-insights","post-insights"]);
 assert.match(data,/version:"0.3.25"/);
 assert.ok(read("components/home/FeatureGrid.astro").includes("features.filter"));
 assert.ok(read("pages/features/[slug].astro").includes("getStaticPaths"));
 assert.ok(read("pages/features/index.astro").includes("<FeatureGrid/>"));
 assert.ok(read("pages/changelog.astro").includes("<LatestUpdates/>"));
 assert.match(read("pages/guide.astro"),/insights-guide/);
 assert.match(read("pages/faq.astro"),/洞察功能常见问题/);
 assert.match(read("pages/privacy.astro"),/不将这些洞察数据上传至服务器/);
 assert.ok(read("pages/pricing.astro").includes('href="/features/"'));
 const layout=read("layouts/Base.astro");
 const header=layout.slice(layout.indexOf('<header class="site-header">'),layout.indexOf("</header>"));
 const footer=layout.slice(layout.indexOf('<footer class="footer">'),layout.indexOf("</footer>"));
 assert.ok(!header.includes('href="/features/"'),"Features must not crowd either navigation");
 assert.ok(footer.includes('href="/features/"'),"Footer retains feature discovery");
 assert.ok(read("pages/index.astro").includes('href="/features/"'),"Home retains feature discovery");
});

test("public product presentations omit release numbers and retain dated updates",()=>{
 const home=read("pages/index.astro");
 const cards=read("components/home/FeatureGrid.astro");
 const updates=read("components/home/LatestUpdates.astro");
 for(const source of [home,cards,updates]){
  assert.doesNotMatch(source,/v\d+\.\d+\.\d+|updates\[0\]\.version|update\.version|feature\.since|toolkit-version/);
 }
 assert.ok(updates.includes("<time datetime={update.date}>"));
 assert.ok(updates.includes("update.zh")&&updates.includes("update.en"));
 assert.ok(read("data/features.ts").includes('version:"0.3.25"'),"keep internal release metadata");
});

test("AI reply and Creator Momentum are core; account and post insights are supporting only",()=>{
 const data=read("data/features.ts");
 const tiers=[...data.matchAll(/slug:"([^"]+)"[^\n]*tier:"([^"]+)"/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(tiers,[["ai-reply","core"],["creator-momentum","core"],["account-insights","support"],["post-insights","support"]]);
 const home=read("pages/index.astro");
 assert.ok(home.indexOf('toolkit-home-overview')<home.indexOf('class="momentum-v2-grid"'));
 assert.deepEqual([...home.matchAll(/data-home-feature="([^"]+)" data-tier="([^"]+)"/g)].map(m=>[m[1],m[2]]),tiers);
 assert.ok(home.indexOf('id="product-features"')<home.indexOf('id="reply-assistant"'));
 assert.ok(home.indexOf('id="product-features"')<home.indexOf('id="momentum-framework"'));
 assert.ok(home.includes('<FeatureGrid/>'));
 const preview=read("components/home/FloatingReplyPreview.astro");
 assert.ok(preview.includes('compact&&<div class="floating-insight-strip">'));
 for(const slug of ["account-insights","post-insights"])assert.ok(preview.includes('data-demo-support="'+slug+'"'));
 const demo=read("components/home/ProductDemo.astro");
 assert.ok(demo.includes('const {mode="core"}'));
 assert.ok(demo.includes('const insights=mode==="account-insights"||mode==="post-insights"'));
 assert.ok(read("pages/features/[slug].astro").includes('<ProductDemo mode={feature.slug}/>'));
});

test("feature pages foreground benefits; floating preview reflects published controls and CMI copy is preserved",()=>{
 const data=read("data/features.ts"), detail=read("pages/features/[slug].astro"), preview=read("components/home/FloatingReplyPreview.astro");
 assert.equal((data.match(/taglineZh:/g)||[]).length,4);
 assert.doesNotMatch(data,/空间不足|自动换行|when they wrap|safe wrapping/);
 assert.ok(detail.includes("feature.highlights.map")&&detail.includes("founderNarrative.map"));
 assert.ok(detail.indexOf("toolkit-highlight-list")<detail.indexOf("toolkit-actions"));
 assert.ok(read("data/momentum-intro.ts").includes("CMI 互动势能指数"));
 for(const label of ["自动生成建议","换一个 ↻","复制","自然","幽默","观点","打开侧边栏","⚙　−　×","悬浮窗界面示意"])assert.ok(preview.includes(label),label);
 assert.ok(read("pages/index.astro").includes("<FloatingReplyPreview/>"));
 assert.ok(read("components/home/ProductDemo.astro").includes('<FloatingReplyPreview compact={mode==="core"}/>'));
});
