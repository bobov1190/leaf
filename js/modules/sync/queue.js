import { textToBase64, base64ToText } from './codec.js';

const keyOf = (vault, file) => `${vault}\u0000${file}`;
const normalize = record => ({ status: 'pending', kind: 'put', file: record.path, ...record });
const STOP_KINDS = new Set(['auth', 'rate', 'network', 'norepo']);

// Body of a put record: text edits carry `content`, binary uploads and moves carry `base64`.
const bodyOf = record => record.base64 ?? textToBase64(record.content ?? '');
const sameBody = (remote, record) =>
    typeof record.content === 'string' && record.base64 == null
        ? base64ToText(remote.base64) === record.content
        : remote.base64 === record.base64;

// conflictPolicy: 'mine' = the local version always wins (the remote one stays in git history),
//                 'ask'  = park the file and let the person choose (old behaviour).
export function createQueue({
    store, client, mirror, getVault, getToken, isOnline,
    conflictPolicy = () => 'ask', now = () => Date.now(), emit = {},
}) {
    const tails = new Map();
    const lastPushed = new Map();
    let draining = false;

    const vaultId = () => {
        const v = getVault();
        return v ? `${v.owner}/${v.repo}` : null;
    };

    const statusOf = res => {
        if (res.status === 'synced') return 'synced';
        if (res.status === 'conflict') return 'conflict';
        return isOnline() ? 'error' : 'local';
    };

    function lock(key, fn) {
        const prev = tails.get(key) || Promise.resolve();
        const run = prev.then(fn);
        const tail = run.catch(() => {});
        tails.set(key, tail);
        tail.then(() => {
            if (tails.get(key) === tail) tails.delete(key);
        });
        return run;
    }

    async function finish(record, sha) {
        const stored = await store.get(record.path);
        if (stored && stored.ts === record.ts) {
            await store.delete(record.path);
            await mirror?.putClean(record.vault, record.file, { sha, base64: bodyOf(record) });
        }
        lastPushed.set(record.path, sha);
        emit.onSynced?.({ file: record.file, sha, content: record.content });
        return { status: 'synced', sha };
    }

    async function finishDelete(record) {
        const stored = await store.get(record.path);
        if (stored && stored.ts === record.ts) {
            await store.delete(record.path);
            await mirror?.remove(record.vault, record.file);
        }
        lastPushed.delete(record.path);
        emit.onDeleted?.({ file: record.file });
        return { status: 'synced' };
    }

    async function markConflict(record, remote) {
        const updated = { ...record, status: 'conflict', remoteSha: remote ? remote.sha : null };
        await store.put(updated);
        emit.onConflict?.(updated);
        return { status: 'conflict', sha: record.sha };
    }

    function fail(record, err) {
        console.warn('[sync] push failed, staying queued:', record.file, err.message);
        emit.onError?.(err);
        return { status: 'queued', sha: record.sha, kind: err.kind, error: err.message };
    }

    async function push(record) {
        if (record.kind === 'delete') return pushDelete(record);
        const api = client.repo(record.vault);
        const mine = conflictPolicy() === 'mine';
        let sha = record.sha;
        for (let attempt = 0; attempt < (mine ? 3 : 2); attempt++) {
            try {
                const res = await api.putFile({
                    path: record.file,
                    base64: bodyOf(record),
                    sha,
                    message: record.commitMessage || `Update ${record.file.split('/').pop()}`,
                });
                return await finish(record, res.sha);
            } catch (err) {
                // The remote file is gone but we still hold its old sha: recreate it.
                if (mine && sha && err.kind === 'notfound') {
                    sha = undefined;
                    continue;
                }
                if (err.kind !== 'conflict') return fail(record, err);
                let remote;
                try {
                    remote = await api.getFile(record.file);
                } catch (e) {
                    if (e.kind !== 'notfound') return fail(record, e);
                    remote = null;
                }
                if (remote && sameBody(remote, record)) return finish(record, remote.sha);
                if (remote && attempt === 0 && remote.sha === lastPushed.get(record.path)) {
                    sha = remote.sha;
                    continue;
                }
                if (mine) {
                    // Local wins: write over whatever is on GitHub. Its sha is logged so the
                    // overwritten version can be restored from git history.
                    if (remote) {
                        const info = { file: record.file, vault: record.vault, overwrittenSha: remote.sha };
                        await mirror?.logOverwrite(record.vault, info);
                        emit.onOverwritten?.(info);
                    }
                    sha = remote ? remote.sha : undefined;
                    continue;
                }
                return markConflict(record, remote);
            }
        }
        return fail(record, new Error('Push did not settle'));
    }

    // Deletes always win: the file is removed with whatever sha it has on GitHub right now.
    async function pushDelete(record) {
        const api = client.repo(record.vault);
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const sha = await api.getSha(record.file);
                if (sha) {
                    await api.deleteFile({
                        path: record.file,
                        sha,
                        message: record.commitMessage || `Delete ${record.file.split('/').pop()}`,
                    });
                }
                return await finishDelete(record);
            } catch (err) {
                if (err.kind === 'notfound') return finishDelete(record);
                if (err.kind !== 'conflict') return fail(record, err);
            }
        }
        return fail(record, new Error('Delete did not settle'));
    }

    function save(file, content, sha, commitMessage) {
        const vault = vaultId() || 'default';
        const key = keyOf(vault, file);
        return lock(key, async () => {
            const record = { path: key, file, content, sha, commitMessage, vault, ts: now(), status: 'pending' };
            await store.put(record);
            if (vault !== 'default') await mirror?.putDirty(vault, file, { base64: textToBase64(content), sha });
            emit.onSaved?.(file);
            emit.onStatus?.('local');
            if (vault === 'default' || !isOnline()) return { status: 'queued', sha };
            emit.onStatus?.('syncing');
            const res = await push(record);
            emit.onStatus?.(statusOf(res));
            return res;
        });
    }

    // Local create / delete / binary upload. Only stores the change (and updates the mirror so
    // the app already shows it); `drain` delivers it. One record per path: the last change wins.
    function enqueue({ vault, file, kind = 'put', content, base64, sha, commitMessage }) {
        const key = keyOf(vault, file);
        return lock(key, async () => {
            const record = { path: key, file, kind, content, base64, sha, commitMessage, vault, ts: now(), status: 'pending' };
            await store.put(record);
            if (kind === 'delete') await mirror?.markDeleted(vault, file);
            else await mirror?.putDirty(vault, file, { base64: bodyOf(record), sha });
            emit.onStatus?.('local');
            return { status: 'queued', sha };
        });
    }

    async function drain() {
        if (draining) return;
        const vault = vaultId();
        if (!vault || !getToken() || !isOnline()) return;
        draining = true;
        try {
            const all = (await store.getAll()).map(normalize).filter(r => r.vault === vault);
            all.filter(r => r.status === 'conflict').forEach(r => emit.onConflict?.(r));
            // Uploads before deletes: if the connection drops halfway through a move,
            // the data is never in neither place.
            const items = all
                .filter(r => r.status !== 'conflict')
                .sort((a, b) => (a.kind === 'delete') - (b.kind === 'delete'));
            if (!items.length) return;

            emit.onStatus?.('syncing');
            let synced = 0;
            let failed = 0;
            let conflicts = all.length - items.length;
            for (const item of items) {
                const res = await lock(item.path, async () => {
                    const fresh = await store.get(item.path);
                    if (!fresh) return null;
                    const record = normalize(fresh);
                    return record.status === 'conflict' ? null : push(record);
                });
                if (!res) continue;
                if (res.status === 'synced') synced++;
                else if (res.status === 'conflict') conflicts++;
                else {
                    failed++;
                    if (STOP_KINDS.has(res.kind)) break;
                }
            }
            emit.onStatus?.(conflicts ? 'conflict' : failed ? 'error' : 'synced');
            if (synced) emit.onDrained?.(synced);
        } catch (err) {
            console.error('[sync] drain error:', err);
        } finally {
            draining = false;
        }
    }

    function resolve(key, choice) {
        return lock(key, async () => {
            const stored = await store.get(key);
            if (!stored) return { status: 'gone' };
            const record = normalize(stored);
            if (choice === 'theirs') {
                await store.delete(key);
                await mirror?.remove(record.vault, record.file);
                emit.onRemoteTaken?.({ file: record.file });
                emit.onStatus?.('synced');
                return { status: 'theirs' };
            }
            const api = client.repo(record.vault);
            let remote = null;
            try {
                remote = await api.getFile(record.file);
            } catch (err) {
                if (err.kind !== 'notfound') throw err;
            }
            const next = { ...record, status: 'pending', sha: remote ? remote.sha : undefined, remoteSha: undefined };
            await store.put(next);
            emit.onStatus?.('syncing');
            const res = await push(next);
            emit.onStatus?.(statusOf(res));
            return res;
        });
    }

    async function pendingCount() {
        try {
            return (await store.getAll()).length;
        } catch {
            return 0;
        }
    }

    // Files of one vault that still have a local change waiting (conflicts included).
    async function pendingFiles(vault) {
        try {
            return new Set((await store.getAll()).map(normalize).filter(r => r.vault === vault).map(r => r.file));
        } catch {
            return new Set();
        }
    }

    return { save, enqueue, drain, resolve, pendingCount, pendingFiles };
}
