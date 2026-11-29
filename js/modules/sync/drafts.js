// Drafts: unsaved editor text kept in browser storage, scoped per vault.
// Pure data layer: storage and clock come from the host.
// Old drafts (key without a vault) are still readable so nothing typed before the update is lost.

const PREFIX = 'notesld:draft:';

export function createDrafts({ storage, getVaultId, now = () => Date.now() }) {
    const legacyKey = path => PREFIX + path;
    const scopedKey = path => {
        const id = getVaultId();
        return id ? `${PREFIX}v:${id}:${path}` : null;
    };

    function parse(raw) {
        if (!raw) return null;
        try {
            const d = JSON.parse(raw);
            return d && typeof d.content === 'string' ? d : null;
        } catch { return null; }
    }

    function save(path, content) {
        if (!path) return;
        const key = scopedKey(path) || legacyKey(path);
        try { storage.setItem(key, JSON.stringify({ content, ts: now() })); } catch { /* storage full */ }
    }

    function load(path) {
        if (!path) return null;
        try {
            const scoped = scopedKey(path);
            return (scoped && parse(storage.getItem(scoped))) || parse(storage.getItem(legacyKey(path)));
        } catch { return null; }
    }

    function clear(path) {
        if (!path) return;
        try {
            const scoped = scopedKey(path);
            if (scoped) storage.removeItem(scoped);
            // The old shared key could belong to any vault; once this one is saved, drop it too.
            storage.removeItem(legacyKey(path));
        } catch { /* ignore */ }
    }

    function hasPendingDraft(path, savedContent) {
        const d = load(path);
        return d !== null && d.content !== savedContent;
    }

    return { save, load, clear, hasPendingDraft };
}
