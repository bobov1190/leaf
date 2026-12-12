import { createClient } from './client.js';
import { createDrafts } from './drafts.js';
import { createIdbStore } from './idb-store.js';
import { createMirror } from './mirror.js';
import { createOfflineClient } from './offline-client.js';
import { createPuller } from './pull.js';
import { createQueue } from './queue.js';
import { createView } from './view.js';

export function createSync(host) {
    const rawClient = createClient({ getToken: host.getToken, fetch: host.fetch });
    const view = createView({
        document: host.document,
        toast: host.toast,
        resolve: (key, choice) => queue.resolve(key, choice),
    });

    const mirror = createMirror({
        store: createIdbStore(host.indexedDB, { storeName: 'mirror' }),
        meta: createIdbStore(host.indexedDB, { storeName: 'meta' }),
        now: host.now,
    });

    const vaultId = () => {
        const v = host.getVault();
        return v ? `${v.owner}/${v.repo}` : null;
    };

    let warnedAuth = false;
    const queue = createQueue({
        store: createIdbStore(host.indexedDB),
        client: rawClient,
        mirror,
        getVault: host.getVault,
        getToken: host.getToken,
        isOnline: host.isOnline,
        conflictPolicy: host.getConflictPolicy,
        now: host.now,
        emit: {
            onStatus: view.setStatus,
            onConflict: view.showConflict,
            onSaved: host.onSaved,
            onSynced: host.onSynced,
            onDeleted: host.onDeleted,
            onRemoteTaken: host.onRemoteTaken,
            onDrained: n => host.toast(`Synced ${n} change${n > 1 ? 's' : ''} to GitHub ✓`),
            onOverwritten: info => host.toast(`Your version of ${info.file} replaced the one on GitHub (still in git history)`),
            onError: err => {
                if (err.kind !== 'auth' || warnedAuth) return;
                warnedAuth = true;
                host.toast('GitHub refused the save. Check the token and that it can write to this repository', 'error');
            },
        },
    });

    let pulling = false;
    const endPull = ok => {
        if (!pulling) return;
        pulling = false;
        view.setStatus(ok ? 'synced' : 'error');
    };

    const puller = createPuller({
        mirror,
        client: rawClient,
        queue,
        isWanted: host.isWanted,
        emit: {
            onStart: () => { pulling = true; view.setStatus('pulling'); },
            onPulled: host.onPulled,
        },
    });

    const drafts = createDrafts({
        storage: host.localStorage,
        getVaultId: () => host.getVault()?.id || null,
        now: host.now,
    });

    // Everything the app reads or writes through goes via this one: offline reads come from
    // the mirror, offline writes become queued changes.
    const client = createOfflineClient({ client: rawClient, mirror, queue, isOnline: host.isOnline });

    let syncing = null;

    // One full round: push local changes first (so they win), then pull what changed on GitHub.
    function syncNow({ tree } = {}) {
        if (syncing) return syncing;
        syncing = (async () => {
            const vault = vaultId();
            if (!vault || !host.getToken() || !host.isOnline()) return { skipped: true };
            try {
                await queue.drain();
                const result = await puller.pull(vault, { tree });
                endPull(true);
                return result;
            } catch (err) {
                endPull(false);
                if (err.kind !== 'network') console.warn('[sync] pull failed:', err.message);
                return { error: err.message };
            }
        })().finally(() => { syncing = null; });
        return syncing;
    }

    // The saved copy of the vault, shaped like a GitHub tree (for opening the app offline).
    async function offlineTree() {
        const vault = vaultId();
        return vault ? mirror.tree(vault) : [];
    }

    async function overwrites() {
        const vault = vaultId();
        return vault ? mirror.overwrites(vault) : [];
    }

    // The tree is already in hand (the sidebar just loaded it): reuse it for the pull.
    function pullTree(tree) {
        const vault = vaultId();
        if (!vault || !host.getToken() || !host.isOnline()) return Promise.resolve({ skipped: true });
        return puller.pull(vault, { tree }).then(result => {
            endPull(true);
            return result;
        }).catch(err => {
            endPull(false);
            if (err.kind !== 'network') console.warn('[sync] pull failed:', err.message);
            return { error: err.message };
        });
    }

    return {
        save: queue.save,
        drain: queue.drain,
        pendingCount: queue.pendingCount,
        client,
        drafts,
        mirror,
        syncNow,
        pullTree,
        offlineTree,
        overwrites,
        setStatus: view.setStatus,
    };
}
