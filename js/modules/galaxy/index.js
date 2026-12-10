// ═══════════════════════════════════════════════════════════════════════════════
// modules/galaxy — public entry. A 3D galaxy of your GitHub repositories.
//
//   createGalaxy(host) → { open, close }   (see view.js for `host`)
// three.js is supplied lazily by the composition root (host.loadThree), so the
// module costs nothing until the first time the galaxy is opened.
// ═══════════════════════════════════════════════════════════════════════════════

import { createView } from './view.js';

export function createGalaxy(host) {
    return createView(host);
}
