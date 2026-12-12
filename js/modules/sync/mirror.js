// Mirror: the local copy of a vault. Every file the app has seen lives here, so the app
// can open, list and edit notes without a connection.
//
//   entry = { path: 'vault\0file', vault, file, sha, size, base64|null, dirty, deleted }
//
//   sha     the GitHub blob sha this copy is based on
//   base64  the body (null = known from the tree, body not downloaded yet)
//   dirty   local change that has not reached GitHub yet (it always wins over a pull)
//   deleted local delete waiting to be pushed (hidden from the tree)

const keyOf = (vault, file) => `${vault}\u0000${file}`;

export const sizeOfBase64 = b64 => {
    if (!b64) return 0;
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor((b64.length * 3) / 4) - pad;
};

const light = e => ({
    file: e.file,
    vault: e.vault,
    sha: e.sha || null,
    size: e.size || 0,
    dirty: !!e.dirty,
    deleted: !!e.deleted,
    hasContent: e.base64 != null,
});

const LOG_LIMIT = 200;

export function createMirror({ store, meta, now = () => Date.now() }) {
    const get = (vault, file) => store.get(keyOf(vault, file));

    // Entries without bodies: cheap, even for thousands of files.
    const list = vault => store.scan(e => (e.vault === vault ? light(e) : undefined));

    // Same shape as the GitHub tree, folders included. Local deletes are already hidden.
    async function tree(vault) {
        const files = (await list(vault)).filter(e => !e.deleted);
        const folders = new Set();
        for (const f of files) {
            const parts = f.file.split('/');
            for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
        }
        return [
            ...[...folders].sort().map(path => ({ path, type: 'tree' })),
            ...files.map(f => ({ path: f.file, type: 'blob', sha: f.sha, size: f.size })),
        ];
    }

    const entry = (vault, file, fields) => ({ path: keyOf(vault, file), vault, file, ts: now(), ...fields });

    function putClean(vault, file, { sha, base64, size }) {
        return store.put(entry(vault, file, {
            sha, base64, size: size ?? sizeOfBase64(base64), dirty: false, deleted: false,
        }));
    }

    // A pull never overwrites local work. Returns false when it skipped the file.
    async function putCleanUnlessDirty(vault, file, fields) {
        const prev = await get(vault, file);
        if (prev && (prev.dirty || prev.deleted)) return false;
        await putClean(vault, file, fields);
        return true;
    }

    // Tree knowledge only: keeps the body when the sha did not change.
    async function putRef(vault, file, { sha, size }) {
        const prev = await get(vault, file);
        if (prev && (prev.dirty || prev.deleted)) return;
        if (prev && prev.sha === sha && prev.base64 != null) return;
        await store.put(entry(vault, file, { sha, size, base64: null, dirty: false, deleted: false }));
    }

    async function putDirty(vault, file, { base64, sha }) {
        const prev = await get(vault, file);
        await store.put(entry(vault, file, {
            sha: sha ?? prev?.sha, base64, size: sizeOfBase64(base64), dirty: true, deleted: false,
        }));
    }

    async function markDeleted(vault, file) {
        const prev = await get(vault, file);
        await store.put(entry(vault, file, { sha: prev?.sha, base64: null, size: 0, dirty: true, deleted: true }));
    }

    const remove = (vault, file) => store.delete(keyOf(vault, file));

    // Overwrite log: what "my version wins" replaced on GitHub. The old version is still
    // in git history under this sha, so nothing is ever lost for good.
    async function logOverwrite(vault, info) {
        if (!meta) return;
        const key = `overwrites:${vault}`;
        const prev = (await meta.get(key)) || { path: key, items: [] };
        prev.items.unshift({ ...info, ts: now() });
        prev.items.length = Math.min(prev.items.length, LOG_LIMIT);
        await meta.put(prev);
    }

    async function overwrites(vault) {
        if (!meta) return [];
        return ((await meta.get(`overwrites:${vault}`)) || { items: [] }).items;
    }

    return { get, list, tree, putClean, putCleanUnlessDirty, putRef, putDirty, markDeleted, remove, logOverwrite, overwrites };
}
