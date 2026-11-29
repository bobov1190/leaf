// ══════════════════════════════════════════════════════════════════
// IDB-CACHE.JS — IndexedDB caching for file contents
// Caches file content locally for instant loading and offline support
// ══════════════════════════════════════════════════════════════════

const IDBCache = (() => {
    const DB_NAME = 'leaf-cache';
    const DB_VERSION = 1;
    const STORE_NAME = 'files';
    const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours

    let dbPromise = null;

    /**
     * Open IndexedDB connection
     * @returns {Promise<IDBDatabase>}
     */
    function openDB() {
        if (dbPromise) return dbPromise;

        dbPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                
                // Create object store with path as key
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: 'path' });
                    store.createIndex('timestamp', 'timestamp', { unique: false });
                    store.createIndex('repo', 'repo', { unique: false });
                }
            };
        });

        return dbPromise;
    }

    /**
     * Cache file content
     * @param {string} path - File path
     * @param {string} content - File content
     * @param {Object} meta - Additional metadata
     */
    async function cacheFile(path, content, meta = {}) {
        try {
            const db = await openDB();
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);

            await store.put({
                path,
                content,
                timestamp: Date.now(),
                repo: window.currentActiveVault || 'default',
                ...meta
            });

            await tx.complete;
        } catch (err) {
            console.warn('IDB cache write failed:', err);
        }
    }

    /**
     * Get cached file
     * @param {string} path - File path
     * @returns {Promise<Object|null>}
     */
    async function getCachedFile(path) {
        try {
            const db = await openDB();
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            
            const result = await store.get(path);

            if (!result) return null;

            // Check if cache is still valid
            if (Date.now() - result.timestamp > CACHE_TTL) {
                // Cache expired, delete it
                await clearCachedFile(path);
                return null;
            }

            return result;
        } catch (err) {
            console.warn('IDB cache read failed:', err);
            return null;
        }
    }

    /**
     * Clear cached file
     * @param {string} path - File path
     */
    async function clearCachedFile(path) {
        try {
            const db = await openDB();
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            await store.delete(path);
            await tx.complete;
        } catch (err) {
            console.warn('IDB cache delete failed:', err);
        }
    }

    /**
     * Clear all cached files for current repo
     */
    async function clearRepoCache() {
        try {
            const db = await openDB();
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const index = store.index('repo');
            const repo = window.currentActiveVault || 'default';

            const request = index.openCursor(IDBKeyRange.only(repo));
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    cursor.delete();
                    cursor.continue();
                }
            };

            await tx.complete;
        } catch (err) {
            console.warn('IDB repo cache clear failed:', err);
        }
    }

    /**
     * Get cache statistics
     */
    async function getCacheStats() {
        try {
            const db = await openDB();
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            
            const count = await store.count();
            
            return { count };
        } catch (err) {
            return { count: 0, error: err.message };
        }
    }

    // Public API
    return {
        cacheFile,
        getCachedFile,
        clearCachedFile,
        clearRepoCache,
        getCacheStats
    };
})();

// Make it globally available
window.IDBCache = IDBCache;

console.log('💾 IndexedDB cache initialized');
