import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withMomentumBrowser } from "../../tests/helpers/momentum-browser.js";

// Test ACTUAL built Astro markup/styles in headless Chrome, no live API.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetDir = path.join(root, "dist", "_astro");
const css = readdirSync(assetDir).filter(f => f.endsWith(".css"))
  .map(f => readFileSync(path.join(assetDir, f), "utf8")).join("\n");

function staticFixture(route) {
  const file = path.join(root, "dist", ...(route === "index" ? ["index.html"] : [route, "index.html"]));
  const html = readFileSync(file, "utf8");
  const body = html.match(/<body\b[^>]*>[\s\S]*?<\/body>/i)?.[0];
  assert.ok(body, "Missing built body for "+route);
  // Isolate rendered structure. Auth/payment behavior has separate browser tests.
  const safeBody = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  return '<html lang="zh-CN"><head><meta charset="utf-8"><style>'
    + css.replaceAll("</style", "<\\/style") + '</style></head>'
    + safeBody + '<script>window.momentumReady=true</script></html>';
}

const routes = ["index", "guide", "login", "account", "faq", "feedback", "pricing", "checkout", "privacy", "terms", "refunds", "partners", "features", "features/ai-reply", "features/account-insights", "features/post-insights", "features/creator-momentum"];

test("real built user pages fit phone, tablet and desktop viewports", { timeout: 180_000 }, async () => {
  for (const route of routes) {
    await withMomentumBrowser(staticFixture(route), async ({ evaluate, call }) => {
      assert.equal(await evaluate("document.body.classList.contains('public-refresh')"), true, route+": public theme");
      assert.equal(await evaluate('Array.from(document.querySelectorAll("main *,header *,footer *")).some(n=>n.children.length===0 && /\\bv?\\d+\\.\\d+\\.\\d+\\b/i.test(n.textContent||"") && getComputedStyle(n).display!=="none" && n.getClientRects().length>0)'),false,route+": no visible product version numbers");
      assert.equal(await evaluate('document.querySelectorAll(\'header a[href="/features/"]\').length'),0,route+": no duplicate feature entry in desktop or mobile navigation");
      assert.equal(await evaluate('document.querySelectorAll(\'footer a[href="/features/"]\').length'),1,route+": feature discovery remains in footer");
      assert.equal(await evaluate('document.querySelectorAll(\'a[href="/changelog/"],a[href="/changelog"],.toolkit-updates,.toolkit-update\').length'),0,route+": no public release history");
      assert.equal(await evaluate('Array.from(document.querySelectorAll("main *,header *,footer *")).some(n=>n.children.length===0 && /近期更新|更新日志|查看版本更新|Recent updates|Full changelog|Product changelog|WHAT.S NEW/i.test(n.textContent||"") && getComputedStyle(n).display!=="none" && n.getClientRects().length>0)'),false,route+": no public update-feed text");
      for (const width of [320, 375, 768, 1280]) {
        await call("Emulation.setDeviceMetricsOverride", {
          width, height: 850, deviceScaleFactor: 1, mobile: width <= 768
        });
        const result = await evaluate("({html:document.documentElement.scrollWidth,body:document.body.scrollWidth,view:innerWidth,main:!!document.querySelector('#site-main'),nav:getComputedStyle(document.querySelector('.mobile-nav')).display})");
        assert.ok(result.html <= result.view + 1, route+"@"+width+": html overflows "+JSON.stringify(result));
        assert.ok(result.body <= result.view + 1, route+"@"+width+": body overflows "+JSON.stringify(result));
        assert.ok(result.main, route+": missing accessible main landmark");
        assert.equal(result.nav === "none", width > 820, route+"@"+width+": mobile nav");
        if(route==="index"){
          const overview=await evaluate('Array.from(document.querySelectorAll("[data-home-feature]"),a=>({slug:a.dataset.homeFeature,href:a.getAttribute("href"),visible:a.getBoundingClientRect().width>0&&a.getBoundingClientRect().height>0,bottom:a.getBoundingClientRect().bottom}))');
          assert.deepEqual(overview.map(a=>a.slug),["ai-reply","creator-momentum","account-insights","post-insights"]);
          assert.ok(overview.every(a=>a.href==="/features/"+a.slug+"/"&&a.visible&&a.bottom<=850),route+"@"+width+": all four links visible in the initial viewport "+JSON.stringify(overview));
          const hero=await evaluate('(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const h=r("#momentum-v2-title"),c=r(".momentum-v2-copy"),p=r(".toolkit-hero-device"),o=r(".toolkit-home-overview");return {titleTop:h.top,titleBottom:h.bottom,copyTop:c.top,copyHeight:c.height,previewTop:p.top,previewHeight:p.height,overviewTop:o.top,overviewBottom:o.bottom}})()');
          assert.ok(hero.titleBottom<=hero.overviewTop,route+"@"+width+": headline precedes all four capabilities");
          if(width===1280){
            assert.ok(hero.previewHeight<=650, "compact desktop product illustration: "+JSON.stringify(hero));
            assert.ok(Math.abs(hero.copyTop-hero.previewTop)<=100, "balanced desktop hero: "+JSON.stringify(hero));
          }else if(width<=768){
            assert.ok(hero.overviewBottom<=hero.previewTop, "mobile shows capabilities before illustration");
          }
        }
      }
      if (route === "partners") {
        assert.equal(await evaluate('document.querySelectorAll(".partner-nav-entry[href=\'/partners\']").length'), 1);
        assert.equal(await evaluate('document.querySelectorAll(".mobile-nav-list a[href=\'/partners\']").length'), 1);
        assert.equal(await evaluate('document.querySelector(".partner-nav-entry").getAttribute("aria-current")'), "page");
      }
      if (route === "index") {
        assert.equal(await evaluate('Boolean(document.querySelector("#creator-momentum .toolkit-demo") && document.querySelector("#momentum-framework .momentum-curve"))'), true);
        assert.equal(await evaluate('document.querySelectorAll("#product-features [data-feature]").length'),4);
        assert.equal(await evaluate('document.querySelectorAll("#creator-momentum [data-demo-core]").length'),2);
        assert.equal(await evaluate('document.querySelectorAll("#creator-momentum [data-demo-support]").length'),2);
        assert.equal(await evaluate('document.querySelectorAll("#creator-momentum [data-floating-window]").length'),1);
        assert.equal(await evaluate('document.querySelectorAll(".home-hero [data-floating-window]").length'),1);
        assert.equal(await evaluate('document.querySelectorAll("#creator-momentum .floating-browser,#creator-momentum .floating-compose,#creator-momentum .floating-status,#creator-momentum .floating-quick,#creator-momentum .floating-sidepanel").length'),0,"compact hero omits redundant chrome and secondary controls");
        assert.equal(await evaluate('document.querySelectorAll(".home-hero .floating-browser,.home-hero .floating-compose,.home-hero .floating-status,.home-hero .floating-quick,.home-hero .floating-sidepanel").length'),5,"full-size preview retains all controls");
        assert.equal(await evaluate('document.querySelectorAll("#creator-momentum .floating-tabs span").length'),3,"all three reply styles remain visible in the first fold");
        assert.equal(await evaluate('document.querySelector("#product-features").compareDocumentPosition(document.querySelector("#momentum-framework")) & Node.DOCUMENT_POSITION_FOLLOWING'),4);
        assert.match(await evaluate('document.querySelector(".momentum-signature").dataset.zh'), /互动是蓄势/);
      }
      if (route === "features") {
        assert.equal(await evaluate('document.querySelectorAll("[data-tier=core] [data-feature]").length'),2);
        assert.equal(await evaluate('document.querySelectorAll("[data-tier=support] [data-feature]").length'),2);
        assert.equal(await evaluate('document.querySelector("[data-tier=core]").compareDocumentPosition(document.querySelector("[data-tier=support]")) & Node.DOCUMENT_POSITION_FOLLOWING'),4);
      }
      if (route.startsWith("features/")) {
        assert.equal(await evaluate('document.querySelector(".toolkit-demo").dataset.demoMode'),route.split("/")[1]);
        assert.equal(await evaluate('document.querySelectorAll(".toolkit-detail .toolkit-highlight").length'),3);
        assert.equal(await evaluate('document.querySelector(".toolkit-highlight-list").compareDocumentPosition(document.querySelector(".toolkit-detail .toolkit-actions")) & Node.DOCUMENT_POSITION_FOLLOWING'),4);
        assert.equal(await evaluate('document.querySelectorAll(".toolkit-detail [data-floating-window]").length'),route==="features/ai-reply"?1:0);
        if(route==="features/creator-momentum")assert.equal(await evaluate('document.querySelectorAll(".toolkit-founder p").length'),7);

      }
      if (route === "faq") {
        assert.equal(await evaluate("document.querySelectorAll('.public-faq-item').length"), 4);
        assert.equal(await evaluate("document.querySelectorAll('.toolkit-info-list .toolkit-info-card').length"), 3, "retain all timeline insights FAQs without release-history classes");
        assert.equal(await evaluate("document.querySelector('.public-faq-item').open"), true);
      }
    });
  }
});
