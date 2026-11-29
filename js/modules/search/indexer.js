// ═══════════════════════════════════════════════════════════════════════════════
// search/indexer.js — background indexing of the open repository.
// Order per file: local cache (free) → GitHub (costs rate limit). No DOM, no globals.
//
// host: {
//   listPaths(): string[]                       all blob paths of the open repo
//   readLocal(path): Promise<string|null>       IndexedDB / in-memory cache
//   fetchRaw(path): Promise<string|null>        GitHub, null on any failure
// }
// ═══════════════════════════════════════════════════════════════════════════════

import { isIndexable } from './engine.js';

const BATCH_SIZE  = 8;     // files per batch
const BATCH_DELAY = 300;   // ms between batches (respect rate limits)

export function createIndexer(host, engine) {
    let generation = 0;    // bumps on reset; stale loops stop and never write
    let running = false;
    let total = 0;
    let done = 0;
    const listeners = new Set();

    const emit = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const paths = () => host.listPaths().filter(isIndexable);

    async function load(path) {
        const local = await host.readLocal(path);
        return local != null ? local : host.fetchRaw(path);
    }

    async function start() {
        if (running) return;
        const list = paths();
        if (!list.length) return;

        const gen = generation;
        running = true; total = list.length; done = 0;
        emit();

        for (let i = 0; i < list.length && gen === generation; i += BATCH_SIZE) {
            await Promise.all(list.slice(i, i + BATCH_SIZE).map(async path => {
                try {
                    if (!engine.has(path)) {
                        const raw = await load(path);
                        if (raw != null && gen === generation) engine.add(path, raw);
                    }
                } catch { /* one bad file must not stop the rest */ }
                done++;
                emit();
            }));
            if (gen === generation && i + BATCH_SIZE < list.length) await wait(BATCH_DELAY);
        }

        if (gen === generation) { running = false; emit(); }
    }

    return {
        start,
        /** Drops the index (vault changed); a running loop notices and stops. */
        reset() { generation++; running = false; total = 0; done = 0; engine.clear(); emit(); },
        get running() { return running; },
        get total() { return total; },
        get done() { return done; },
        /** True when some indexable files are not in the index yet. */
        get incomplete() { return engine.size < paths().length; },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
}
