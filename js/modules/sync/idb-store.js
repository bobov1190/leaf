export function createIdbStore(idb, { name = 'leaf-offline', version = 1, storeName = 'write-queue' } = {}) {
    let dbPromise = null;

    function open() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = idb.open(name, version);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => resolve(req.result);
            req.onupgradeneeded = e => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(storeName)) {
                    db.createObjectStore(storeName, { keyPath: 'path' }).createIndex('vault', 'vault', { unique: false });
                }
            };
        }).catch(err => {
            dbPromise = null;
            throw err;
        });
        return dbPromise;
    }

    async function run(mode, fn) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            const req = fn(tx.objectStore(storeName));
            tx.oncomplete = () => resolve(req.result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    return {
        put: record => run('readwrite', s => s.put(record)),
        get: key => run('readonly', s => s.get(key)),
        delete: key => run('readwrite', s => s.delete(key)),
        getAll: () => run('readonly', s => s.getAll()),
    };
}
