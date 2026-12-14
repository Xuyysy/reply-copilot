import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { extensionIdentity } from "./extension-identity.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const channel = process.argv[2];
if (!["development", "staging", "production"].includes(channel)) throw new Error("Use development, staging or production");
function productionOrigin(name) {
  const value = process.env[name];
  let url;
  try { url = new URL(value); } catch { throw new Error(`Production URLs must be configured HTTPS origins: ${name}`); }
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  if (url.protocol !== "https:" || value !== url.origin || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".invalid") || /^127\./.test(host) || /^\[(?:::1|::ffff:127\.[^\]]+)\]$/.test(host)) throw new Error(`Production URLs must be configured HTTPS origins: ${name}`);
  return url.origin;
}
const packagedChannel = channel === "staging" || channel === "production";
const websiteUrl = packagedChannel ? productionOrigin("REPLY_COPILOT_WEBSITE_URL") : "";
const hostedApiUrl = packagedChannel ? productionOrigin("REPLY_COPILOT_API_URL") : "";
if (packagedChannel && websiteUrl === hostedApiUrl) throw new Error("Website and API origins must be distinct");
const output = path.join(root, "dist", channel);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const name of ["background", "config", "content", "domain", "icons", "onboarding", "options", "prompts", "services", "sidepanel", "utils", "manifest.json", "privacy.html"]) cpSync(path.join(root, name), path.join(output, name), { recursive: true });
if (channel === "staging") cpSync(path.join(root, "staging"), path.join(output, "staging"), {recursive:true});
// Promote only the accepted insights modules, never the other Staging experiments.
if (channel === "production") {
  cpSync(path.join(root,"staging/insights"),path.join(output,"insights"),{recursive:true});
  const boot=path.join(output,"insights/bootstrap.js"),worker=path.join(output,"background/service-worker.js");
  writeFileSync(boot,readFileSync(boot,"utf8").replace("staging/insights/runtime.js","insights/runtime.js"));
  writeFileSync(worker,readFileSync(worker,"utf8")+'\nimport "../insights/worker.js";\n');
}
if (packagedChannel) {
  const configPath = path.join(output, "config", "runtime.js");
  writeFileSync(configPath, `export const RUNTIME_CONFIG = Object.freeze({ channel: ${JSON.stringify(channel)}, websiteUrl: ${JSON.stringify(websiteUrl)}, hostedApiUrl: ${JSON.stringify(hostedApiUrl)}, allowedHttpHosts: [], requestTimeoutMs: 30000 });\n`);
  const manifestPath = path.join(output, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  // Production must retain the existing store identity, including across clean builds.
  const stored = channel === "production" ? JSON.parse(readFileSync(path.join(root,"config/extension-store-identity.json"),"utf8")) : null;
  const publicKeyFile = process.env.REPLY_COPILOT_EXTENSION_PUBLIC_KEY_FILE;
  const expectedId = process.env.REPLY_COPILOT_EXTENSION_ID;
  if (stored && expectedId && expectedId !== stored.id) throw new Error("Production extension ID cannot differ from the existing Web Store item");
  if (stored || publicKeyFile) {
    const identity = extensionIdentity(publicKeyFile ? readFileSync(publicKeyFile,"utf8") : stored.publicKey, stored?.id || expectedId);
    manifest.key = identity.key;
    console.log(`Stable extension ID: ${identity.id}`);
  } else if (expectedId) {
    throw new Error("An expected extension ID requires its Web Store public key file");
  }
  if (channel === "staging") {
    manifest.background.service_worker = "staging/service-worker.js";
    manifest.content_scripts[0].js.unshift("staging/momentum-content.js");
  }
  const insightsDir=channel==="staging"?"staging/insights":"insights";
  // Bundle the exact locked local library, never remote code or Dexie Cloud.
  const dexie=path.join(root,"node_modules/dexie"),vendor=path.join(output,insightsDir,"vendor");
  if(JSON.parse(readFileSync(path.join(dexie,"package.json"),"utf8")).version!=="4.4.6")throw new Error("Run npm ci for the locked local Dexie version");
  mkdirSync(vendor,{recursive:true});
  cpSync(path.join(dexie,"dist/dexie.mjs"),path.join(vendor,"dexie.mjs"));
  cpSync(path.join(dexie,"LICENSE"),path.join(vendor,"LICENSE"));
  // Upstream notice is included from the official source tag.
  cpSync(path.join(root,"staging/insights/DEXIE-NOTICE.txt"),path.join(vendor,"NOTICE"));
  manifest.content_scripts[0].js.push(insightsDir+"/bootstrap.js");
  manifest.content_scripts.push({matches:["https://x.com/*","https://twitter.com/*"],js:[insightsDir+"/page-source.js"],run_at:"document_start",world:"MAIN"});
  manifest.web_accessible_resources.push({resources:["runtime.js","relationships.js","metrics.js","preferences.js","page-client.js","presentation.js","history.js"].map(name=>insightsDir+"/"+name),matches:["https://x.com/*","https://twitter.com/*"]});
  const bindingOrigin = channel === "production" ? "https://app.x-reply-helper.top" : "https://staging.x-reply-helper.top";
  if (websiteUrl === bindingOrigin) manifest.externally_connectable = {matches:[`${bindingOrigin}/*`]};
  manifest.host_permissions = [`${hostedApiUrl}/*`];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  if (existsSync(path.join(output, "dev")) || existsSync(path.join(output, "config", "dev-state.js")) || existsSync(path.join(output, "services", "deepseek-client.js"))) throw new Error("Development-only files entered hosted package");
  function scan(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (/\.(?:html|js|json|css)$/.test(entry.name) && /http:\/\/(?:127\.0\.0\.1|localhost)|api\.deepseek\.com|dev-mock-box|dev-setup|data-panel="ai"|byokFactory|testDeepSeekConnection/.test(readFileSync(file, "utf8"))) throw new Error(`Hosted artifact contains a development or direct-provider path: ${path.relative(output, file)}`);
    }
  }
  scan(output);
}
console.log(`Built ${channel} extension: ${output}`);
