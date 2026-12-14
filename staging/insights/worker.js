import Dexie from "./vendor/dexie.mjs";
import {createCreatorStore} from "./history-db.js";
import {registerInsightsPreferences} from "./preferences.js";
registerInsightsPreferences(chrome,createCreatorStore(Dexie,chrome));
