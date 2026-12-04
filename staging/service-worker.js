import {momentum, momentumView, accountStates, accountClient} from '../background/service-worker.js';
import {registerMomentumTesting} from './momentum-background.js';
registerMomentumTesting({momentum, momentumView, accountStates, accountClient});

import {registerInsightsPreferences} from "./insights/preferences.js";
registerInsightsPreferences(chrome);

import {registerSearchPreferences} from "./search-assistant/preferences.js";
registerSearchPreferences(chrome);
