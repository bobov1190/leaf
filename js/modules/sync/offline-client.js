// Offline-aware GitHub client. Same methods as client.repo(name), so the rest of the app
// does not know the difference.
//
//   reads   local change first, then GitHub (and the answer is kept in the mirror),
//           and when GitHub cannot be reached the mirror answers
//   writes  straight to GitHub while online and nothing is waiting; otherwise they become
//           queued local changes that `drain` delivers later (local always wins)

import { GitHubError } from './client.js';
import { bytesToBase64, textToBase64, base64ToText, base64ToBytes } from './codec.js';

const offlineError = what => new GitHubError(`${what} is not available offline`, 0, 'network');

function childrenOf(entries, dir) {
    const prefix = dir ? `${dir}/` : '';
    const files = [];
    const folders = new Set();
    for (const e of entries) {
        if (e.deleted || !e.file.startsWith(prefix)) continue;
        const rest = e.file.slice(prefix.length);
        if (!rest) continue;
        const slash = rest.indexOf('/');
        if (slash === -1) files.push({ name: rest, path: e.file, type: 'file', sha: e.sha, size: e.size });
        else folders.add(rest.slice(0, slash));
    }
    if (!files.length && !folders.size) return null;
    return [
        ...[...folders].map(name => ({ name, path: prefix + name, type: 'dir' })),
        ...files,
    ];
}

export function createOfflineClient({ client, mirror, queue, isOnline }) {
    function repo(name) {
        const api = client.repo(name);

        const hasPending = async () => (await queue.pendingFiles(name)).size > 0;
        const canGoDirect = async () => isOnline() && !(await hasPending());
        const kick = () => { if (isOnline()) queue.drain(); };

        async function getFile(path) {
            const e = await mirror.get(name, path);
            if (e?.deleted) throw new GitHubError(`${path} was deleted`, 404, 'notfound');
            const local = () => ({ sha: e.sha, size: e.size, base64: e.base64 });
            if (e?.dirty && e.base64 != null) return local();
            if (!isOnline()) {
                if (e?.base64 != null) return local();
                throw offlineError(path);
            }
            try {
                const file = await api.getFile(path);
                await mirror.putCleanUnlessDirty(name, path, file);
                return file;
            } catch (err) {
                if (err.kind === 'network' && e?.base64 != null) return local();
                throw err;
            }
        }

        async function readText(path) {
            const file = await getFile(path);
            return { text: base64ToText(file.base64), sha: file.sha };
        }

        async function getBytes(path) {
            return base64ToBytes((await getFile(path)).base64);
        }

        async function listDir(path) {
            if (isOnline() && !(await hasPending())) {
                try {
                    return await api.listDir(path);
                } catch (err) {
                    if (err.kind !== 'network') throw err;
                }
            }
            return childrenOf(await mirror.list(name), path);
        }

        async function getSha(path) {
            const e = await mirror.get(name, path);
            if (e?.deleted) return null;
            if (!isOnline()) return e ? e.sha : null;
            try {
                return await api.getSha(path);
            } catch (err) {
                if (err.kind === 'network' && e) return e.sha;
                throw err;
            }
        }

        async function putBytes({ path, bytes, message }) {
            if (await canGoDirect()) {
                try {
                    const res = await api.putBytes({ path, bytes, message });
                    await mirror.putClean(name, path, { sha: res.sha, base64: bytesToBase64(bytes), size: bytes.length });
                    return res;
                } catch (err) {
                    if (err.kind !== 'network') throw err;
                }
            }
            const prev = await mirror.get(name, path);
            await queue.enqueue({ vault: name, file: path, base64: bytesToBase64(bytes), sha: prev?.sha, commitMessage: message });
            kick();
            return { sha: prev?.sha || null, queued: true };
        }

        async function createText({ path, text, message }) {
            if (await canGoDirect()) {
                try {
                    const res = await api.createText({ path, text, message });
                    await mirror.putClean(name, path, { sha: res.sha, base64: textToBase64(text) });
                    return res;
                } catch (err) {
                    if (err.kind !== 'network') throw err;
                }
            }
            const prev = await mirror.get(name, path);
            if (prev && !prev.deleted) throw new GitHubError(`File already exists: ${path}`, 422, 'exists');
            await queue.enqueue({ vault: name, file: path, content: text, commitMessage: message });
            kick();
            return { sha: null, queued: true };
        }

        async function deleteFile({ path, sha, message }) {
            if (await canGoDirect()) {
                try {
                    await api.deleteFile({ path, sha, message });
                    await mirror.remove(name, path);
                    return;
                } catch (err) {
                    if (err.kind !== 'network') throw err;
                }
            }
            await queue.enqueue({ vault: name, file: path, kind: 'delete', sha, commitMessage: message });
            kick();
        }

        async function moveFile({ from, to, message }) {
            if (await canGoDirect()) {
                try {
                    const res = await api.moveFile({ from, to, message });
                    const prev = await mirror.get(name, from);
                    await mirror.remove(name, from);
                    if (prev?.base64 != null) await mirror.putClean(name, to, { sha: res.sha, base64: prev.base64 });
                    else await mirror.putRef(name, to, { sha: res.sha, size: prev?.size || 0 });
                    return res;
                } catch (err) {
                    if (err.kind !== 'network') throw err;
                }
            }
            const source = await mirror.get(name, from);
            if (!source || source.deleted) throw new GitHubError(`${from} does not exist`, 404, 'notfound');
            if (source.base64 == null) throw offlineError(from);
            const target = await mirror.get(name, to);
            if (target && !target.deleted) throw new GitHubError(`File already exists: ${to}`, 422, 'exists');
            await queue.enqueue({ vault: name, file: to, base64: source.base64, commitMessage: message });
            await queue.enqueue({ vault: name, file: from, kind: 'delete', sha: source.sha, commitMessage: `Remove ${from.split('/').pop()} (moved)` });
            kick();
            return { sha: null, queued: true };
        }

        return { ...api, getFile, readText, getBytes, listDir, getSha, putBytes, createText, deleteFile, moveFile };
    }

    return { repo };
}
