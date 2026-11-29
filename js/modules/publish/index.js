// ═══════════════════════════════════════════════════════════════════════════════
// modules/publish — public entry.
//
//   createPublish(host) → { publishCurrent, updateButton, close, copyUrl, openLink }
//
// host: {
//   getToken(), getVault() → {owner, repo} | null, getCurrentFile(),
//   toast(msg, type?), openTokenModal(), fetch? (tests only)
// }
// ═══════════════════════════════════════════════════════════════════════════════

import { canPublish, createPages } from './pages.js';
import { createView } from './view.js';

export function createPublish(host) {
    const pages = createPages(host.fetch);
    const view = createView(host);

    const updateButton = () => view.updateButton(canPublish(host.getCurrentFile()));

    async function publishCurrent() {
        const path = host.getCurrentFile();
        if (!canPublish(path)) return;

        const token = host.getToken();
        if (!token) { host.openTokenModal(); return; }

        const vault = host.getVault();
        if (!vault) { host.toast('No active repository', 'error'); return; }

        view.show('loading');
        try {
            const url = await pages.publish({ owner: vault.owner, repo: vault.repo, path, token });
            view.show('success', { url });
        } catch (err) {
            console.error('[publish]', err);
            view.show('error', { message: err.message });
        }
    }

    return { publishCurrent, updateButton, close: view.close, copyUrl: view.copyUrl, openLink: view.openLink };
}
