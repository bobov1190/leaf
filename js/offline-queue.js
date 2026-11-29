// ══════════════════════════════════════════════════════════════════════════════
// OFFLINE-QUEUE.JS — Offline-first save queue
//
// Flow:
//   1. User hits Ctrl+S → write to IDB queue immediately → show "Saved locally"
//   2. Try GitHub push right away if online → on success mark synced
//   3. If offline / GitHub fails → item stays in queue
//   4. On window 'online' event → drain queue → push all pending to GitHub
//
// Depends on: github.js (getGithubAPI, authHeaders, encodeBase64UTF8),
//             state.js, ui.js (showToast)
// ══════════════════════════════════════════════════════════════════════════════

const OfflineQueue = (() => {
    const DB_NAME    = 'leaf-offline';
    const DB_VERSION = 1;
    const STORE      = 'write-queue';

    let _db = null;
    let _draining = false;

    // ── IDB helpers ──────────────────────────────────────────────────────────

    function _openDB() {
        if (_db) return Promise.resolve(_db);
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onerror   = () => reject(req.error);
            req.onsuccess = () => { _db = req.result; resolve(_db); };
            req.onupgradeneeded = e => {
                const db    = e.target.result;
                if (!db.objectStoreNames.contains(STORE)) {
                    const s = db.createObjectStore(STORE, { keyPath: 'path' });
                    s.createIndex('vault', 'vault', { unique: false });
                }
            };
        });
    }

    async function _put(record) {
        const db = await _openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put(record);
            tx.oncomplete = resolve;
            tx.onerror    = () => reject(tx.error);
        });
    }

    async function _delete(path) {
        const db = await _openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).delete(path);
            tx.oncomplete = resolve;
            tx.onerror    = () => reject(tx.error);
        });
    }

    async function _getAll() {
        const db = await _openDB();
        return new Promise((resolve, reject) => {
            const tx  = db.transaction(STORE, 'readonly');
            const req = tx.objectStore(STORE).getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror   = () => reject(req.error);
        });
    }

    // ── Status badge ─────────────────────────────────────────────────────────

    function _badge(state) {
        // state: 'synced' | 'local' | 'syncing' | 'error'
        let el = document.getElementById('offlineBadge');
        if (!el) {
            el = document.createElement('div');
            el.id = 'offlineBadge';
            // Match .toast styles from components.css
            el.style.cssText = [
                'position:fixed',
                'bottom:34px',
                'right:18px',
                'z-index:9999',
                'padding:7px 13px',
                'border-radius:var(--r,6px)',
                'font-size:12px',
                'font-weight:500',
                'font-family:inherit',
                'pointer-events:none',
                'opacity:0',
                'transform:translateY(8px)',
                'transition:opacity .2s, transform .2s',
                'box-shadow:0 6px 20px rgba(0,0,0,.45)',
                'backdrop-filter:blur(8px)',
                '-webkit-backdrop-filter:blur(8px)',
                'background:var(--surface2,#1e1f22)',
                'border:1px solid var(--border-med,rgba(255,255,255,.1))',
            ].join(';');
            document.body.appendChild(el);
        }

        const MAP = {
            synced:  { text: '✓ Synced',        color: 'var(--green,#3ec88c)' },
            local:   { text: '💾 Saved locally', color: 'var(--text,#e0e0e0)' },
            syncing: { text: '↑ Syncing…',       color: 'var(--accent-text,#c4b8ff)' },
            error:   { text: '✗ Sync failed',    color: 'var(--red,#e05870)' },
        };
        const { text, color } = MAP[state] || MAP.synced;
        el.textContent  = text;
        el.style.color  = color;
        el.style.opacity   = '1';
        el.style.transform = 'translateY(0)';

        // Auto-hide after 3 s for terminal states
        if (state === 'synced' || state === 'error') {
            setTimeout(() => {
                el.style.opacity   = '0';
                el.style.transform = 'translateY(8px)';
            }, 3000);
        }
    }

    // ── Push one item to GitHub ───────────────────────────────────────────────

    async function _pushToGitHub(item) {
        const api = getGithubAPI();
        if (!api) throw new Error('No active vault');

        const res = await fetch(`${api}/contents/${item.path}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: item.commitMessage || `Update ${item.path.split('/').pop()}`,
                content: encodeBase64UTF8(item.content),
                sha: item.sha,
            }),
        });

        if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            throw new Error(e.message || `HTTP ${res.status}`);
        }

        const data   = await res.json();
        const newSha = data.content.sha;

        // Keep in-memory caches fresh
        if (window.currentFileSha !== undefined && item.path === window.currentFile) {
            setState('currentFileSha', newSha);
        }
        const cached = fileCache.get(item.path);
        if (cached) {
            cached.sha = newSha;
            cached.raw = item.content;
        }

        return newSha;
    }

    // ── Public API ────────────────────────────────────────────────────────────

    /**
     * Save content for a path.
     * Writes to IDB immediately, then tries GitHub.
     * If GitHub fails (offline etc.) item stays queued for later.
     *
     * @param {string} path
     * @param {string} content
     * @param {string} sha      — current GitHub SHA (needed for conflict-free PUT)
     * @returns {Promise<'synced'|'queued'>}
     */
    async function save(path, content, sha, commitMessage) {
        const vault = window.currentActiveVault
            ? `${window.currentActiveVault.owner}/${window.currentActiveVault.repo}`
            : 'default';

        // 1. Write to IDB queue immediately
        await _put({ path, content, sha, commitMessage, vault, ts: Date.now() });
        _badge('local');

        // Clear autosave draft — we own the save now
        if (typeof AS !== 'undefined') AS.clear(path);

        // 2. Try GitHub right away
        if (navigator.onLine) {
            try {
                _badge('syncing');
                const newSha = await _pushToGitHub({ path, content, sha });
                await _delete(path);
                _badge('synced');
                return { status: 'synced', sha: newSha };
            } catch (err) {
                console.warn('[OfflineQueue] GitHub push failed, staying queued:', err.message);
                _badge('error');
                // Will retry on reconnect
            }
        } else {
            _badge('local');
        }

        return { status: 'queued', sha };
    }

    /**
     * Drain the queue — push all pending items to GitHub.
     * Called automatically on 'online' event.
     */
    async function drain() {
        if (_draining) return;
        _draining = true;

        try {
            const items = await _getAll();
            if (!items.length) return;

            _badge('syncing');
            let failed = 0;

            for (const item of items) {
                try {
                    await _pushToGitHub(item);
                    await _delete(item.path);
                } catch (err) {
                    console.warn('[OfflineQueue] drain: failed for', item.path, err.message);
                    failed++;
                }
            }

            _badge(failed === 0 ? 'synced' : 'error');
            if (failed === 0 && items.length > 0) {
                showToast(`Synced ${items.length} file${items.length > 1 ? 's' : ''} to GitHub ✓`);
            }
        } catch (err) {
            console.error('[OfflineQueue] drain error:', err);
        } finally {
            _draining = false;
        }
    }

    /** How many items are pending sync. */
    async function pendingCount() {
        const items = await _getAll().catch(() => []);
        return items.length;
    }

    // ── Auto-drain on reconnect ───────────────────────────────────────────────
    window.addEventListener('online', () => {
        console.log('[OfflineQueue] back online — draining queue');
        drain();
    });

    // Drain on load too (in case items were left from a previous session)
    if (typeof window !== 'undefined') {
        window.addEventListener('DOMContentLoaded', () => {
            if (navigator.onLine) drain();
        });
    }

    return { save, drain, pendingCount };
})();

console.log('📡 Offline queue loaded');
