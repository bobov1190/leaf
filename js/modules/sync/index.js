import { createClient } from './client.js';
import { createDrafts } from './drafts.js';
import { createIdbStore } from './idb-store.js';
import { createQueue } from './queue.js';
import { createView } from './view.js';

export function createSync(host) {
    const client = createClient({ getToken: host.getToken, fetch: host.fetch });
    const view = createView({
        document: host.document,
        toast: host.toast,
        resolve: (key, choice) => queue.resolve(key, choice),
    });

    let warnedAuth = false;
    const queue = createQueue({
        store: createIdbStore(host.indexedDB),
        client,
        getVault: host.getVault,
        getToken: host.getToken,
        isOnline: host.isOnline,
        now: host.now,
        emit: {
            onStatus: view.setStatus,
            onConflict: view.showConflict,
            onSaved: host.onSaved,
            onSynced: host.onSynced,
            onRemoteTaken: host.onRemoteTaken,
            onDrained: n => host.toast(`Synced ${n} file${n > 1 ? 's' : ''} to GitHub ✓`),
            onError: err => {
                if (err.kind !== 'auth' || warnedAuth) return;
                warnedAuth = true;
                host.toast('GitHub refused the save. Check the token and that it can write to this repository', 'error');
            },
        },
    });

    const drafts = createDrafts({
        storage: host.localStorage,
        getVaultId: () => host.getVault()?.id || null,
        now: host.now,
    });

    return { save: queue.save, drain: queue.drain, pendingCount: queue.pendingCount, client, drafts };
}
