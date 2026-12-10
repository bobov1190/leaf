// ═══════════════════════════════════════════════════════════════════════════════
// modules/reports — public entry. GitHub repository reports inside Leaf.
//
//   createReports(host) → { open, close }   (see store.js for `host`)
// ═══════════════════════════════════════════════════════════════════════════════

import { createStore } from './store.js';
import { createView } from './view.js';

export function createReports(host) {
    const store = createStore(host);
    return createView(store);
}
