// ═══════════════════════════════════════════════════════════════════════════════
// app/bootstrap.js — composition root.
// The only place that knows both the feature modules and the legacy globals
// (github.js, ui.js). Modules get what they need as a plain `host` object.
// ═══════════════════════════════════════════════════════════════════════════════

import { createPlanner } from '../modules/planner/index.js';
import { createSearch } from '../modules/search/index.js';
import { createPublish } from '../modules/publish/index.js';
import { createSync } from '../modules/sync/index.js';
import { createNotes } from '../modules/notes/index.js';
import { createReports } from '../modules/reports/index.js';
import { createGalaxy } from '../modules/galaxy/index.js';

const g = name => window[name];

// `fileCache` is a top-level `const` in state.js: visible by bare name, but not on window
const legacyFileCache = () => { try { return fileCache; } catch { return null; } };

function apiUrl(path) {
    const base = g('getGithubAPI')?.();
    return base ? `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}` : null;
}

function httpError(res, what) {
    const e = new Error(`${what}: HTTP ${res.status}`);
    e.status = res.status;
    return e;
}

let warnedAuth = false;
const warnAuth = () => {
    if (warnedAuth) return;
    warnedAuth = true;
    g('showToast')?.('Planner: GitHub refused the save. Check the token and that it can write to this repository', 'error');
};

const plannerHost = {
    localStorage: window.localStorage,
    now: () => Date.now(),
    getRepo: () => g('getActiveRepo')?.() || null,
    isReady: () => !!(window.currentActiveVault || window.currentUser?.isAnonymous),
    toast: (msg, type) => g('showToast')?.(msg, type),

    async readText(path) {
        const url = apiUrl(path);
        if (!url) return null;
        let res;
        try {
            res = await fetch(url, { headers: g('authHeaders')(), cache: 'no-store' });
        } catch (err) {
            const saved = await window.LeafSync?.mirror.get(g('getActiveRepo')(), path);
            if (saved?.base64 == null) throw err;
            return { text: g('decodeBase64UTF8')(saved.base64), sha: saved.sha };
        }
        if (res.status === 404) return null;
        if (!res.ok) throw httpError(res, 'read');
        const json = await res.json();
        return { text: g('decodeBase64UTF8')(String(json.content || '').replace(/\n/g, '')), sha: json.sha };
    },

    async writeText(path, text, sha, message) {
        const url = apiUrl(path);
        if (!url) throw new Error('No active repository');
        const body = { message, content: g('encodeBase64UTF8')(text) };
        if (sha) body.sha = sha;
        const res = await fetch(url, {
            method: 'PUT',
            headers: g('authHeaders')({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            if (res.status === 401 || res.status === 403 || res.status === 404) warnAuth();
            throw httpError(res, 'write');
        }
        const json = await res.json();
        return { sha: json.content?.sha || null };
    },
};

const Planner = createPlanner(plannerHost);
window.Planner = Planner;   // inline onclick="Planner.…" handlers in index.html use this
Planner.init();


// ── Search ──────────────────────────────────────────────────────────────────
const searchHost = {
    getFlexSearch: () => window.FlexSearch,
    listPaths: () => (window.fileStructure || []).filter(i => i.type === 'blob').map(i => i.path),

    async readLocal(path) {
        return legacyFileCache()?.get(path)?.raw ?? null;
    },

    async fetchRaw(path) {
        const url = apiUrl(path);
        if (!url) return null;
        const res = await fetch(url, { headers: g('authHeaders')?.() || {} });
        if (!res.ok) return null;
        const json = await res.json();
        return json.content ? g('decodeBase64UTF8')(json.content) : null;
    },

    openFile: path => g('openFileInTab')?.(path, false),
    onFilesChanged: cb => window.onStateChange?.('fileStructure', cb),
};

const Search = createSearch(searchHost);
window.LeafSearch = Search;   // the toolbar button in index.html calls LeafSearch.open()
Search.init();


// ── Publish ─────────────────────────────────────────────────────────────────
const Publish = createPublish({
    getToken: () => g('getTokenLocally')?.() || '',
    getVault: () => window.currentActiveVault || null,
    getCurrentFile: () => (typeof currentFile !== 'undefined' ? currentFile : null),
    toast: (msg, type) => g('showToast')?.(msg, type),
    openTokenModal: () => g('openTokenModal')?.(),
});
window.Publish = Publish;                       // inline onclick="Publish.…" in index.html
window.updatePublishBtn = Publish.updateButton; // legacy: renderer.js calls this on file change
Publish.updateButton();


// ── Sync ────────────────────────────────────────────────────────────────────
const openFilePath = () => (typeof currentFile !== 'undefined' ? currentFile : null);
const clearDraft = file => { if (typeof AS !== 'undefined') AS.clear(file); };

const Sync = createSync({
    document,
    indexedDB: window.indexedDB,
    localStorage: window.localStorage,
    fetch: (...args) => window.fetch(...args),
    now: () => Date.now(),
    getToken: () => g('getTokenLocally')?.() || '',
    getVault: () => window.currentActiveVault || null,
    isOnline: () => navigator.onLine,
    toast: (msg, type) => g('showToast')?.(msg, type),

    // Offline-first: the local version always wins a conflict (GitHub keeps the old one in history)
    getConflictPolicy: () => 'mine',

    // Bodies worth keeping for offline use: notes, code and the PDF/PPTX the viewers open
    isWanted: path => (typeof isTextFile === 'function' && isTextFile(path)) || (typeof isViewerFile === 'function' && isViewerFile(path)),

    onSaved: clearDraft,

    onSynced({ file, sha, content }) {
        const cached = legacyFileCache()?.get(file);
        if (cached) { cached.sha = sha; cached.raw = content; }
        if (file === openFilePath()) g('setState')?.('currentFileSha', sha);
    },

    onRemoteTaken({ file }) {
        legacyFileCache()?.delete(file);
        clearDraft(file);
        if (file === openFilePath()) g('loadFile')?.(file, true);
    },

    // A pull brought changes from GitHub: drop stale caches, refresh the tree and the open note
    onPulled({ added, updated, removed }, { treeKnown }) {
        const cache = legacyFileCache();
        [...updated, ...removed].forEach(file => cache?.delete(file));
        if (!treeKnown && (added.length || removed.length)) g('loadRepository')?.();
        const open = openFilePath();
        if (!open) return;
        const dirty = typeof _leDirty !== 'undefined' && _leDirty;
        if (removed.includes(open)) {
            g('showToast')?.(`${open} was deleted on GitHub`, 'error');
        } else if (updated.includes(open) && !dirty && !Sync.drafts.hasPendingDraft(open, null)) {
            g('loadFile')?.(open, true);
        }
    },
});

window.LeafSync = Sync;
window.leafSyncReady?.();
window.LeafNotes = createNotes({ parse: text => window.marked.parse(text) });
window.OfflineQueue = { save: Sync.save, drain: Sync.drain, pendingCount: Sync.pendingCount };


// ── Reports ─────────────────────────────────────────────────────────────────
const Reports = window.Reports = createReports({
    localStorage: window.localStorage,
    fetch: (...args) => window.fetch(...args),
    now: () => Date.now(),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    getToken: () => g('getTokenLocally')?.() || '',
    getOwner: () => window.currentActiveVault?.owner || null,
    toast: (msg, type) => g('showToast')?.(msg, type),
});


// ── Galaxy (3D view of the repositories, three.js is loaded on first open) ──
const THREE_URLS = [
    'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
];
let threePromise = null;

function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => { s.remove(); reject(new Error(`Failed to load ${src}`)); };
        document.head.appendChild(s);
    });
}

function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    threePromise ||= (async () => {
        for (const url of THREE_URLS) {
            try { await loadScriptOnce(url); if (window.THREE) return window.THREE; } catch { /* try the next mirror */ }
        }
        throw new Error('three.js не загрузился. Проверь интернет и попробуй ещё раз');
    })().catch(e => { threePromise = null; throw e; });
    return threePromise;
}

window.Galaxy = createGalaxy({
    loadThree,
    load: () => Reports.load(),
    snapshot: () => Reports.snapshot(),
    subscribe: fn => Reports.subscribe(fn),
    toast: (msg, type) => g('showToast')?.(msg, type),
});

// ── Workspace menu (Planner / Reports / Galaxy live behind one toolbar button) ──
(() => {
    const btn = document.getElementById('workspaceBtn');
    const menu = document.getElementById('workspaceDropdown');
    const wrap = document.getElementById('workspaceWrap');
    if (!btn || !menu) return;

    const close = () => { menu.classList.remove('show'); btn.classList.remove('active'); };
    btn.addEventListener('click', e => {
        e.stopPropagation();
        const open = menu.classList.toggle('show');
        btn.classList.toggle('active', open);
        if (!open) return;
        const r = btn.getBoundingClientRect();
        menu.style.top = (r.bottom + 6) + 'px';
        // keep the menu inside the viewport on narrow sidebars
        menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    });
    menu.addEventListener('click', close);
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();

// ── Offline-first triggers: connection back, tab visible again, and a slow heartbeat ──
const syncSoon = () => Sync.syncNow();
window.addEventListener('online', () => { Sync.setStatus('synced'); syncSoon(); Planner.sync(); });
window.addEventListener('offline', () => Sync.setStatus('offline'));
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon(); });
setInterval(() => { if (!document.hidden && navigator.onLine) syncSoon(); }, 60_000);
setTimeout(syncSoon, 3000);
if (!navigator.onLine) Sync.setStatus('offline');

// -- Products (registry of what is being built and sold) --
import { createProducts } from '../modules/products/index.js';
window.Products = createProducts({
    ...plannerHost,
    document,
    fetch: (...args) => window.fetch(...args),
    snapshot: () => Reports.snapshot().repos,
    loadRepos: () => Reports.load(),
    onClose: () => Hub.refresh(),
});

// -- Hub: the start screen with every feature --
import { createHub } from '../modules/hub/index.js';
const click = sel => document.querySelector(sel)?.click();
const ACTIONS = {
    today: () => window.LeafQuick.today(), new: () => window.LeafQuick.newNote(),
    search: () => window.LeafSearch.open(), commands: () => click('#commandBtn'),
    planner: () => window.Planner.open(), products: () => window.Products.open(), clients: () => window.Products.open('clients'),
    reports: () => window.Reports.open(), graph: () => click('#graphBtn'), galaxy: () => window.Galaxy.open(),
    ai: () => openView('ai'), upload: () => click('#uploadBtn'),
};
registerViews();
const Hub = createHub({
    document,
    isReady: () => plannerHost.isReady(),
    summary: () => window.Products.summary(),
    snapshot: () => { const s = Reports.snapshot(); return s.demo ? [] : s.repos; },
    loadRepos: () => Reports.load(),
    run: action => ACTIONS[action]?.(),
    files: () => searchHost.listPaths(),
    openFile: path => window.LeafQuick.open(path),
    addTask(text) {
        // same parser and storage as typing into the task field
        const input = document.querySelector('#plHome .hm-add input');
        if (!input) return;
        input.value = text;
        input.form.requestSubmit();
    },
    searchText(query) {
        window.LeafSearch.open();
        const input = document.getElementById('searchInput');
        input.value = query;
        input.dispatchEvent(new Event('input'));
    },
    askAI(query) {
        const panel = document.getElementById('aiPanel');
        const box = panel?.getBoundingClientRect();
        if (!box || box.width < 50 || box.left >= window.innerWidth) click('#aiPanelBtn');
        // the chat is loaded lazily on first open: put the question in, the user presses Enter
        setTimeout(() => {
            const field = document.getElementById('aiTextarea');
            if (!field) return;
            field.value = query;
            field.focus();
        }, 400);
    },
});
Hub.init();
