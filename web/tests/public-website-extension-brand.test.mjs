import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Keep website styling tied to the Chrome extension's existing Design System V1.
// Intentional public-only styling: account, pricing and landing pages share it;
// the /admin page is explicitly excluded.
const read = (name) => readFileSync(name, "utf8");
const extension = read("content/design-tokens.css");
const site = read("web/src/styles/global.css");
const layout = read("web/src/layouts/Base.astro");
const home = read("web/src/pages/index.astro");

test("public site uses exact extension brand and PRO colors", () => {
  for (const [token, hex] of Object.entries({
    "--xrh-brand": "#315be8",
    "--xrh-ink": "#17233c",
    "--xrh-muted": "#65758e",
    "--xrh-canvas": "#f6f8fc",
    "--xrh-surface": "#ffffff",
    "--xrh-pro-surface": "#eef4ff",
    "--xrh-pro-line": "#cbd9f9",
  })) {
    const extensionHex = token === "--xrh-surface" ? "#ffffff" : hex;
    assert.match(extension.toLowerCase(), new RegExp(token + "\\s*:\\s*" + extensionHex.toLowerCase()), token + " must exist in the extension");
    const webHex = token === "--xrh-surface" ? "#fff" : hex;
    assert.match(site.toLowerCase(), new RegExp(token + "\\s*:\\s*" + webHex.toLowerCase()), token + " must match the extension");
  }
  assert.match(site, /\.public-refresh \.home-hero \{/);
  assert.match(site, /\.public-refresh \.momentum-showcase \{/);
  assert.match(site, /background:var\(--xrh-pro-surface\)/);
});

test("redesign stays out of administrator views and preserves browser navigation", () => {
  assert.match(layout, /const isAdminPage = Astro\.url\.pathname\.startsWith\("\/admin"\)/);
  assert.match(layout, /"public-refresh": !isAdminPage/);
  assert.match(layout, /<main id="site-main"><slot \/><\/main>/);
  assert.match(layout, /<details class="mobile-nav">/);
  assert.doesNotMatch(layout, /ClientRouter|ViewTransitions/);
});

test("home preserves dynamic account, package, CMS and bilingual momentum story", () => {
  assert.match(home, /id="creator-momentum"/);
  assert.match(home, /data-site-text="homeTitle"/);
  assert.match(home, /data-account-cta/);
  assert.match(home, /renderFeaturedPackages/);
  assert.match(home, /\/v1\/packages/);
  assert.match(home, /我认为，原创帖的传播机会/);
  assert.match(home, /我将这种互动积累过程中/);
  assert.match(home, /互动是蓄势，临界是信号，原创是释放。/);
  assert.match(home, /Engagement builds momentum\. Thresholds signal opportunity/);
  assert.match(home, /role="img"/);
});

test("core-first homepage preserves founder research, account CTA, pricing and feature registry", () => {
  const firstFold = home.indexOf('<section id="creator-momentum" class="momentum-v2-landing"');
  const features = home.indexOf('id="product-features"');
  const reply = home.indexOf('id="reply-assistant"');
  const research = home.indexOf('id="momentum-framework"');
  assert.ok(firstFold>0&&firstFold<features&&features<reply&&reply<research);
  assert.ok(home.slice(firstFold,reply).includes("<ProductDemo/>"));
  assert.match(home.slice(firstFold,reply), /data-reply-assistant-cta/);
  assert.match(home.slice(firstFold,reply), /href="#product-features"/);
  assert.ok(home.includes('<FeatureGrid/>'));
  assert.doesNotMatch(home,/LatestUpdates|近期更新|Recent updates|\/changelog\//);
  assert.match(home, /data-account-cta/);
  assert.match(home, /renderFeaturedPackages/);
  assert.ok(home.includes("/v1/packages"));
  assert.match(home, /互动是蓄势，临界是信号，原创是释放。/);
  assert.ok(layout.includes('data-nav-id="momentum-terminal"'));
  assert.ok(layout.includes('href="/features/"'));
  assert.ok(!layout.includes('href="/changelog/"'));
  const demo=read("web/src/components/home/ProductDemo.astro");
  assert.match(demo,/虚构示例/);
  assert.ok(demo.includes('data-demo-core="ai-reply"')&&demo.includes('data-demo-core="creator-momentum"'));
  assert.match(demo,/由你确认发送/);
  assert.ok(read("web/src/styles/creator-toolkit.css").includes(".public-refresh .toolkit-grid"));
});
