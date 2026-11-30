import {mountAuthorizedWebDiscovery} from "./runtime.js";
import {stagingSearchApproval} from "./approved-config.js";
import {createStagingIdentity} from "./account-identity.js";
import {createContentDiscoveryPreferences} from "./preference-bridge.js";
// Imported only by the Staging isolated-world bootstrap; never expose a page
// event or global capable of enabling a network read.
export function mountStagingDiscovery({win=globalThis.window,chromeApi=globalThis.chrome,request,store=win?.cookieStore,onStatus=()=>{}}={}){
 const approval=stagingSearchApproval(win.location.origin);
 const {identify,subscribeIdentity}=createStagingIdentity({win,store});
 return mountAuthorizedWebDiscovery({win,chromeApi,approval,identify,subscribeIdentity,request,onStatus,preferences:createContentDiscoveryPreferences(chromeApi)});
}
