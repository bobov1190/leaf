// ═══════════════════════════════════════════════════════════════════════════════
// planner/store.js — data model, merge rules, persistence flow.
// No DOM, no globals: everything outside comes in through the `host` port.
//
// Data lives in the open repository as `.leaf/planner.json` (one file per repo).
// Every item carries `updatedAt`; deleting leaves a tombstone, so two devices
// can be merged item by item instead of the last writer erasing the other.
// ═══════════════════════════════════════════════════════════════════════════════

export const DATA_PATH = '.leaf/planner.json';
const COLLECTIONS = ['events', 'todos', 'messages', 'team'];
const TOMBSTONE_TTL = 30 * 24 * 3600 * 1000;
const FLUSH_DELAY   = 2000;
const CACHE_PREFIX  = 'leaf_planner_cache::';
const MIGRATED_KEY  = 'leaf_planner_migrated';

const emptyData = () => ({ version: 1, events: [], todos: [], messages: [], team: [] });

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ── Pure helpers (exported for tests) ───────────────────────────────────────

export function normalize(raw) {
    const d = emptyData();
    if (!raw || typeof raw !== 'object') return d;
    for (const c of COLLECTIONS) {
        if (Array.isArray(raw[c])) d[c] = raw[c].filter(x => x && x.id != null).map(x => ({ ...x, id: String(x.id) }));
    }
    return d;
}

/** Item-by-item merge: the newer `updatedAt` wins, ties go to `b` (remote). */
export function merge(a, b) {
    const out = emptyData();
    for (const c of COLLECTIONS) {
        const map = new Map();
        for (const it of a[c]) map.set(it.id, it);
        for (const it of b[c]) {
            const cur = map.get(it.id);
            if (!cur || (it.updatedAt || 0) >= (cur.updatedAt || 0)) map.set(it.id, it);
        }
        out[c] = [...map.values()];
    }
    return out;
}

export function purgeTombstones(d, now) {
    for (const c of COLLECTIONS) d[c] = d[c].filter(it => !(it.deleted && now - (it.updatedAt || 0) > TOMBSTONE_TTL));
    return d;
}

export const serialize = d => JSON.stringify(d, null, 2) + '\n';

export function parse(text) {
    try { return normalize(JSON.parse(text)); } catch { return null; }
}

const DEMO_TITLES = new Set(['Global Summit 2025', 'Elite Athlete Invitational', 'World Design Challenge',
    'Organize equipment inventory', 'Plan training drills', 'Review game footage',
    'Savannah Nguyen', 'Kristin Watson', 'Jake Morrison']);

/** Reads the old per-browser localStorage data, minus the template demo rows. */
export function readLegacy(storage, now) {
    const get = k => { try { return JSON.parse(storage.getItem('leaf_planner_' + k)); } catch { return null; } };
    const d = emptyData();
    const ev = get('events') || [], td = get('todos') || [], ms = get('messages') || [];
    for (const e of ev) if (!DEMO_TITLES.has(e.title)) d.events.push({ ...e, id: 'l' + e.id, updatedAt: now });
    for (const t of td) if (!DEMO_TITLES.has(t.task)) {
        d.todos.push({ id: 'l' + t.id, task: t.task, done: !!t.done, due: null, legacyDate: t.date || null, updatedAt: now });
    }
    for (const m of ms) if (!DEMO_TITLES.has(m.author)) d.messages.push({ ...m, id: 'l' + m.id, updatedAt: now });
    return d;
}

export const countLive = d => COLLECTIONS.reduce((n, c) => n + d[c].filter(i => !i.deleted).length, 0);

// ── Store ───────────────────────────────────────────────────────────────────

/**
 * host: {
 *   getRepo(): 'owner/repo' | null,
 *   readText(path): Promise<{text, sha} | null>,
 *   writeText(path, text, sha, message): Promise<{sha}>   // rejects with err.status 409/422 on conflict
 *   toast(msg, type?), localStorage, now()
 * }
 */
export function createStore(host) {
    const ls  = host.localStorage;
    const now = () => (host.now ? host.now() : Date.now());

    let data = emptyData();
    let repo;                      // undefined until the first load()
    let loaded = false;
    let dirty = false;
    let version = 0;               // bumps on every local edit
    let timer = 0;
    let flushing = null;
    let status = 'local';          // 'local' | 'synced' | 'saving' | 'offline'
    const listeners = new Set();

    const emit = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    const setStatus = s => { if (status !== s) { status = s; emit(); } };
    const cacheKey = () => CACHE_PREFIX + (repo || 'sandbox');

    const writeCache = () => {
        try { ls.setItem(cacheKey(), JSON.stringify({ data, dirty })); } catch { /* quota */ }
    };
    const readCache = () => {
        try { return JSON.parse(ls.getItem(cacheKey())); } catch { return null; }
    };

    async function flushOnce() {
        for (let attempt = 0; attempt < 3; attempt++) {
            const remote = await host.readText(DATA_PATH);
            const remoteData = remote ? (parse(remote.text) || emptyData()) : emptyData();
            const merged = purgeTombstones(merge(data, remoteData), now());
            const text = serialize(merged);
            if (remote && remote.text === text) { data = merge(merged, data); return; }
            try {
                await host.writeText(DATA_PATH, text, remote ? remote.sha : null, 'planner: update');
                // keep edits made while the request was in flight (their updatedAt is newer)
                data = merge(merged, data);
                return;
            } catch (e) {
                if ((e.status === 409 || e.status === 422) && attempt < 2) continue;
                throw e;
            }
        }
    }

    async function flush() {
        clearTimeout(timer); timer = 0;
        if (!dirty) return;
        if (!repo) { dirty = false; writeCache(); setStatus('local'); return; }
        if (flushing) return flushing;
        setStatus('saving');
        const sentVersion = version;
        flushing = (async () => {
            try {
                await flushOnce();
                dirty = version !== sentVersion;   // edited again while saving: keep going
                writeCache();
                setStatus('synced');
                if (dirty) schedule();
                emit();
            } catch (e) {
                console.warn('[planner] sync failed:', e);
                setStatus('offline');
            } finally { flushing = null; }
        })();
        return flushing;
    }

    const schedule = () => { clearTimeout(timer); timer = setTimeout(flush, FLUSH_DELAY); };

    /** (Re)loads data for the currently open repository. Cheap when nothing changed. */
    async function load() {
        const nextRepo = host.getRepo() || null;
        if (loaded && repo === nextRepo) { if (dirty && repo) flush(); return; }
        if (loaded && dirty) await flush();
        repo = nextRepo; loaded = true; dirty = false;
        data = emptyData();

        const cached = readCache();
        if (cached?.data) { data = normalize(cached.data); dirty = !!cached.dirty; }
        emit();
        if (!repo) { setStatus('local'); return; }

        try {
            const remote = await host.readText(DATA_PATH);
            if (remote) {
                const remoteData = parse(remote.text);
                if (!remoteData) {
                    host.toast('Planner file in the repository is not valid JSON, leaving it untouched', 'error');
                    dirty = false;
                    setStatus('offline');
                    return;
                }
                data = merge(data, remoteData);
                setStatus('synced');
            } else {
                // No file in this repo yet: bring over the old per-browser data, once
                if (!ls.getItem(MIGRATED_KEY)) {
                    const legacy = readLegacy(ls, now());
                    const n = countLive(legacy);
                    if (n) {
                        data = merge(data, legacy);
                        dirty = true;
                        host.toast(`Planner: imported ${n} item(s) from this browser into ${repo}`);
                    }
                    ls.setItem(MIGRATED_KEY, repo);
                }
                setStatus('local');
            }
            writeCache();
            emit();
            if (dirty) await flush();
        } catch (e) {
            console.warn('[planner] load failed:', e);
            setStatus('offline');
        }
    }

    function mutate(fn) {
        fn(data);
        dirty = true;
        version++;
        writeCache();
        emit();
        schedule();
    }

    const live = c => data[c].filter(i => !i.deleted);
    const touch = it => ({ ...it, updatedAt: now() });

    // ── Public store API ────────────────────────────────────────────────────
    return {
        load, flush,
        get status() { return status; },
        get repo() { return repo || null; },
        get dirty() { return dirty; },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        list: live,
        find: (c, id) => live(c).find(i => i.id === id) || null,
        add(c, fields) {
            const item = touch({ id: newId(), ...fields });
            mutate(d => { d[c].push(item); });
            return item;
        },
        prepend(c, fields) {
            const item = touch({ id: newId(), ...fields });
            mutate(d => { d[c].unshift(item); });
            return item;
        },
        update(c, id, patch) {
            mutate(d => { d[c] = d[c].map(i => i.id === id ? touch({ ...i, ...patch }) : i); });
        },
        remove(c, id) {
            mutate(d => { d[c] = d[c].map(i => i.id === id ? { id, deleted: true, updatedAt: now() } : i); });
        },
    };
}
