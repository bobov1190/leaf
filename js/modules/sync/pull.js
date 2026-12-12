// Pull: bring the mirror up to date with GitHub.
//
// Rules (local always wins):
//   - a file with a local change waiting in the queue is never touched
//   - a file that is new or changed on GitHub is downloaded into the mirror
//   - a file that is gone from GitHub is removed from the mirror
// Only changed files are downloaded: the tree gives every blob sha, so a pull of an
// unchanged vault costs one request.

const MB = 1024 * 1024;

export function createPuller({
    mirror, client, queue,
    isWanted = () => true,      // (path, size) => should the body be stored for offline use
    maxBytes = 10 * MB,         // bigger files are fetched on demand, not in bulk
    concurrency = 6,
    emit = {},
}) {
    const running = new Map();

    async function run(vault, given) {
        const api = client.repo(vault);
        let remote = given;
        let truncated = false;
        if (!remote) {
            const t = await api.getTree();
            remote = t.tree;
            truncated = t.truncated;
        }
        const blobs = remote.filter(i => i.type === 'blob');
        const pending = await queue.pendingFiles(vault);
        const local = new Map((await mirror.list(vault)).map(e => [e.file, e]));

        const result = { added: [], updated: [], removed: [], failed: [], skipped: 0 };
        const downloads = [];

        for (const blob of blobs) {
            if (pending.has(blob.path)) {
                result.skipped++;
                continue;
            }
            const prev = local.get(blob.path);
            const wanted = isWanted(blob.path, blob.size || 0) && (blob.size || 0) <= maxBytes;
            if (prev && !prev.dirty && prev.sha === blob.sha && (prev.hasContent || !wanted)) continue;

            const changed = !prev || prev.sha !== blob.sha;
            if (changed) (prev ? result.updated : result.added).push(blob.path);
            await mirror.putRef(vault, blob.path, { sha: blob.sha, size: blob.size || 0 });
            if (wanted) downloads.push(blob.path);
        }

        if (downloads.length) emit.onStart?.(downloads.length);
        let next = 0;
        let fatal = null;
        async function worker() {
            while (!fatal && next < downloads.length) {
                const path = downloads[next++];
                try {
                    const file = await api.getFile(path);
                    await mirror.putCleanUnlessDirty(vault, path, { sha: file.sha, base64: file.base64, size: file.size });
                } catch (err) {
                    if (err.kind === 'network' || err.kind === 'rate' || err.kind === 'auth') fatal = err;
                    else result.failed.push(path);
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(concurrency, downloads.length) }, worker));
        if (fatal) throw fatal;

        // Never prune from a cut-off tree: missing entries would only mean "not listed".
        if (!truncated) {
            const present = new Set(blobs.map(b => b.path));
            const stillPending = await queue.pendingFiles(vault);
            for (const [file, e] of local) {
                if (present.has(file) || e.dirty || e.deleted || stillPending.has(file)) continue;
                await mirror.remove(vault, file);
                result.removed.push(file);
            }
        }

        if (result.added.length || result.updated.length || result.removed.length) emit.onPulled?.(result, { treeKnown: !!given });
        return result;
    }

    // One pull at a time; a call while one is running joins it.
    function pull(vault, { tree } = {}) {
        if (!running.has(vault)) running.set(vault, run(vault, tree).finally(() => running.delete(vault)));
        return running.get(vault);
    }

    return { pull };
}
