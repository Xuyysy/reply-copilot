import {mountDiscoveryHome} from "./home.js";
import {locateNativeHome,subscribeNativeHome} from "./native-home.js";
import {mountNativeDiscoveryResults} from "./native-results.js";
import {createContentDiscoveryPreferences} from "./preference-bridge.js";
// Default Staging path: user-initiated native search only. The old authorized
// source remains testable separately but is not imported or invoked here.
export function mountStagingDiscovery({win=globalThis.window,chromeApi=globalThis.chrome,onStatus=()=>{}}={}){
 const prefs=createContentDiscoveryPreferences(chromeApi);
 const stopHome=mountDiscoveryHome({document:win.document,sourceReady:true,nativeSearchOnly:true,onStatus,preference:prefs.enabled,languagePreference:prefs.language,topicsPreference:prefs.topics,locateHome:()=>locateNativeHome(win.document,win.location.href),subscribeNavigation:listener=>subscribeNativeHome(win,listener),subscribeIdentity:()=>()=>{}});
 let stopResults;try{stopResults=mountNativeDiscoveryResults({win,preferences:prefs,onStatus});}catch(e){stopHome();throw e;}
 return ()=>{stopResults();stopHome();};
}
