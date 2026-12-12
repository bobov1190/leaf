// One IndexedDB database, three object stores, all keyed by `path`:
//   write-queue  edits that still have to reach GitHub
//   mirror       the local copy of the vault (tree + file bodies)
//   meta         small bookkeeping records (overwrite log)
// Version 2 only adds `mirror` and `meta`; existing queue records are untouched.

const STORES = ['write-queue', 'mirror', 'meta'];

export function createIdbStore(idb, { name = 'leaf-offline', version = 2, storeName = 'write-queue' } = {}) {
    let dbPromise = null;

    function open() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = idb.open(name, version);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => resolve(req.result);
            req.onupgradeneeded = e => {
                const db = e.target.result;
                for (const s of STORES) {
                    if (db.objectStoreNames.contains(s)) continue;
                    const os = db.createObjectStore(s, { keyPath: 'path' });
                    if (s !== 'meta') os.createIndex('vault', 'vault', { unique: false });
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

    // Walks every record and keeps what `mapper` returns (undefined = skip).
    // Lets callers list the mirror without holding every file body in memory.
    async function scan(mapper) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const out = [];
            const req = tx.objectStore(storeName).openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                const item = mapper(cursor.value);
                if (item !== undefined) out.push(item);
                cursor.continue();
            };
            tx.oncomplete = () => resolve(out);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    return {
        put: record => run('readwrite', s => s.put(record)),
        get: key => run('readonly', s => s.get(key)),
        delete: key => run('readwrite', s => s.delete(key)),
        getAll: () => run('readonly', s => s.getAll()),
        scan,
    };
}
