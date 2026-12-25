// ═══════════════════════════════════════════════════════════════════════════════
// modules/planner — public entry. Everything the rest of the app may use comes
// from here; nothing outside this folder imports store.js or view.js directly.
//
//   createPlanner(host) → { open, close, setView, ... }   (see store.js for `host`)
// ═══════════════════════════════════════════════════════════════════════════════

import { createStore } from './store.js';
import { createView } from './view.js';
import { createActivity } from './activity.js';

export function createPlanner(host) {
    const store = createStore(host);
    const view = createView(store, createActivity({ getTasks: () => store.list('todos') }));
    return {
        ...view,
        /** Pushes pending changes to the repository right now. */
        sync: () => store.flush(),
        get status() { return store.status; },
    };
}
