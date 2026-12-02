import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => readFileSync(file, "utf8");
const home = read("web/src/pages/index.astro");

test("AI reply and Momentum lead the homepage; supporting tools and pricing follow", () => {
  const a = home.indexOf('id="creator-momentum"');
  const features = home.indexOf('id="product-features"');
  const b = home.indexOf('id="reply-assistant"');
  const research = home.indexOf('id="momentum-framework"');
  const c = home.indexOf('id="home-subscriptions"');
  assert.ok(a >= 0 && a < b && b < research && research < features && features < c);
  for (const token of ["<ProductDemo/>", "data-reply-assistant-cta"]) {
    assert.ok(home.slice(a,b).includes(token), token);
  }
  const demo = read("web/src/components/home/ProductDemo.astro");
  for (const token of ["toolkit-ai-panel","toolkit-momentum-panel","FloatingReplyPreview","虚构示例","由你确认发送"]) {
    assert.ok(demo.includes(token), token);
  }
  for (const token of ['<FeatureGrid tier="support"/>',"momentum-curve",'data-site-text="homeTitle"',"data-account-cta"]) {
    assert.ok(home.includes(token), token);
  }
});

test("live catalog controls subscription cards and keeps live-CNY credit packs available", () => {
  for (const id of ["home-subscriptions", "home-legacy-pricing"]) {
    assert.equal(home.split('id="' + id + '"').length - 1, 1, id + " must be unique");
  }
  assert.ok(home.includes('id="home-subscriptions" class="section soft" hidden'));
  for (const token of ["/v1/subscriptions/plans","data.autoRenew!==false","data.plans.length>4","homeSubscriptions=data.plans","subscriptionCheckout=data.checkoutAvailable===true","document.getElementById('home-legacy-pricing')!.hidden=true","renderFeaturedPackages(document,container,featuredSource","reply-copilot-language',renderHomeSubscriptions","订阅结账尚未开放","永久额度包不主动过期"]) {
    assert.ok(home.includes(token), token);
  }
  assert.ok(home.includes('id="home-credit-packages"'),"permanent CNY packages remain visible below subscriptions");
  assert.ok(home.includes('section.hidden=container.hidden'),"credit visibility follows package catalog, not subscription state");
  assert.ok(!home.includes("if(homeSubscriptions){container.hidden=true;return;}"));
  assert.ok(!home.includes("无需订阅，也无需自行配置 API Key。"));
  assert.ok(!home.includes("No subscription or personal API key required."));
  assert.ok(home.includes("30 天订阅"));
});

test("public refresh keeps checkout, account and admin implementation unchanged", () => {
  const pricing = read("web/src/pages/pricing.astro");
  const checkout = read("web/src/pages/subscription-checkout.astro");
  const account = read("web/src/pages/account.astro");
  const layout = read("web/src/layouts/Base.astro");
  assert.ok(pricing.includes("/v1/subscriptions/plans"));
  assert.ok(pricing.includes('id="subscription-section"'));
  assert.ok(checkout.includes("SubscriptionCheckout"));
  assert.ok(account.includes("AccountDashboard client:load"));
  assert.ok(layout.includes('"public-refresh": !isAdminPage'));
  assert.ok(!layout.includes("ClientRouter") && !layout.includes("ViewTransitions"));
});
