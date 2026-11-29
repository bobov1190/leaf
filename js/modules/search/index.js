// ═══════════════════════════════════════════════════════════════════════════════
// modules/search — public entry.
//
//   createSearch(host) → { init, open, close, reindex }
//
// host: {
//   getFlexSearch(), listPaths(), readLocal(path), fetchRaw(path),
//   openFile(path), onFilesChanged(cb)
// }
// ═══════════════════════════════════════════════════════════════════════════════

import { createEngine } from './engine.js';
import { createIndexer } from './indexer.js';
import { createView } from './view.js';

export function createSearch(host) {
    const engine = createEngine(host.getFlexSearch);
    const indexer = createIndexer(host, engine);
    const view = createView(host, engine, indexer);

    // Repo tree changed (vault switch, create/move/delete): rebuild after the tree renders
    let timer = 0;
    const reindex = () => {
        indexer.reset();
        clearTimeout(timer);
        if (host.listPaths().length) timer = setTimeout(indexer.start, 1500);
    };

    return {
        init() {
            view.init();
            host.onFilesChanged(reindex);
            if (host.listPaths().length) timer = setTimeout(indexer.start, 2000);
        },
        open: view.open,
        close: view.close,
        reindex,
    };
}
